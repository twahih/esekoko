import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  CloudRain,
  ExternalLink,
  Eye,
  Landmark,
  Layers,
  Lock,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sliders,
  Trash2,
  Trophy,
} from 'lucide-react';
import { MarketCard, type DiscoveryViewMode } from '../../components/MarketCard';
import type { Locale } from '../../i18n';
import type { Category, ExchangeState, Market, MarketEvent } from '../../types';
import { sortEventMarkets, type DisplayEventGroup } from '../../utils/eventGrouping';
import {
  ControlApi,
  formatApiError,
  type EconomicIndicatorInfo,
  type EconomicsCapabilitiesResponse,
  type EventGroupItem,
  type MarketTemplateItem,
  type UnifiedEventItem,
  type WeatherCapabilitiesResponse,
} from '../controlApi';
import { datetimeLocalToEpoch, epochToDatetimeLocal, EXCHANGE_CATEGORIES, formatEpoch } from '../format';

export type BuilderMode = 'weather' | 'economics' | 'fixture' | 'event' | 'binary';

interface MultiOutcomeDraftRow {
  id: string;
  shortLabelEn: string;
  shortLabelRw: string;
  shortLabelFr: string;
  titleEn: string;
  titleRw: string;
  titleFr: string;
  rulesEn: string;
  rulesRw: string;
  rulesFr: string;
}

interface BuilderSubmissionResult {
  outcome: 'created' | 'partial' | 'duplicate_only';
  mode: BuilderMode;
  status: string;
  title: string;
  summary: string;
  eventId?: number | null;
  createdItems: Array<{ id: number; label: string; status: string }>;
  skippedItems: Array<{ id: number; label: string; reason: string }>;
  createdAt: number;
}

function makeIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `mb-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

const MODE_TABS: Array<{ id: BuilderMode; label: string; hint: string }> = [
  { id: 'weather', label: 'Weather Scheduler', hint: 'Multi-station · Daily to Monthly' },
  { id: 'economics', label: 'Economic Scheduler', hint: 'NISR CPI · BNR CBR · FX' },
  { id: 'fixture', label: 'Sports / Fixture', hint: 'RPL 3-way · NBA 2-way' },
  { id: 'event', label: 'Multi-Outcome Event', hint: 'Custom Kalshi group' },
  { id: 'binary', label: 'Custom Binary', hint: 'Single YES / NO contract' },
];

function inferInitialMode(query: URLSearchParams): BuilderMode {
  const rawMode = (query.get('mode') ?? '').toLowerCase();
  if (rawMode === 'weather' || rawMode === 'economics' || rawMode === 'fixture' || rawMode === 'event' || rawMode === 'binary') {
    return rawMode;
  }
  if (query.get('kind') === 'fixture' || query.get('id')) return 'fixture';
  if (query.get('event_id')) return 'event';
  const obsSource = (query.get('source') ?? '').toLowerCase();
  const series = (query.get('series_code') ?? '').toUpperCase();
  if (obsSource === 'open_meteo' || series.startsWith('RWA.WEATHER.')) return 'weather';
  if (['nisr_cpi', 'bnr_cbr', 'bnr_fx', 'worldbank'].includes(obsSource) || series.includes('CPI') || series.includes('BNR') || series.includes('FX')) {
    return 'economics';
  }
  const tpl = (query.get('template') ?? '').toLowerCase();
  if (tpl.includes('weather') || tpl.includes('rain') || tpl.includes('temp')) return 'weather';
  if (tpl.includes('cpi') || tpl.includes('bnr') || tpl.includes('fx') || tpl.includes('econ')) return 'economics';
  if (tpl.includes('rpl') || tpl.includes('football') || tpl.includes('nba')) return 'fixture';
  if (tpl.includes('multi')) return 'event';
  if (!query.get('title')) {
    const cat = query.get('category') ?? '';
    if (cat === 'Weather & farming') return 'weather';
    if (cat === 'Economy' || cat === 'Finance') return 'economics';
  }
  return 'binary';
}

function inferIndicatorFromQuery(query: URLSearchParams): 'nisr_cpi_yoy' | 'nisr_cpi_mom' | 'bnr_cbr' | 'bnr_fx' | 'wb_cpi_yoy' {
  const series = (query.get('series_code') ?? '').toUpperCase();
  const src = (query.get('source') ?? '').toLowerCase();
  const tpl = (query.get('template') ?? '').toLowerCase();
  if (series.includes('MOM') || tpl.includes('mom')) return 'nisr_cpi_mom';
  if (series.includes('CBR') || src === 'bnr_cbr' || tpl.includes('cbr') || tpl.includes('mpc')) return 'bnr_cbr';
  if (series.includes('FX') || src === 'bnr_fx' || tpl.includes('fx')) return 'bnr_fx';
  if (series.includes('WB') || src === 'worldbank') return 'wb_cpi_yoy';
  return 'nisr_cpi_yoy';
}

function inferWeatherVarFromQuery(query: URLSearchParams): string {
  const series = (query.get('series_code') ?? '').toUpperCase();
  if (series.includes('TMAX')) return 'tmax';
  if (series.includes('TMIN')) return 'tmin';
  if (series.includes('WIND')) return 'wind';
  return 'rain';
}

function inferWeatherStationFromQuery(query: URLSearchParams): string {
  const series = (query.get('series_code') ?? '').toUpperCase();
  for (const k of ['HUYE', 'MUSANZE', 'RUBAVU', 'NYAGATARE', 'RUSIZI', 'KIGALI']) {
    if (series.includes(k)) return k.toLowerCase();
  }
  return 'kigali';
}

function parseNumberList(raw: string): { valid: boolean; values: number[]; error?: string } {
  const parts = raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (parts.length === 0) return { valid: false, values: [], error: 'Enter at least one number.' };
  const nums = parts.map((p) => Number(p));
  if (nums.some((n) => !Number.isFinite(n))) {
    return { valid: false, values: [], error: 'All thresholds/boundaries must be valid numbers.' };
  }
  return { valid: true, values: nums };
}

function formatUnitValue(val: number, unit: string): string {
  const clean = Number.isInteger(val) ? String(val) : String(val);
  if (unit === '%' || unit === '°C') return `${clean}${unit}`;
  return unit ? `${clean} ${unit}` : clean;
}

function buildBucketPreviewLabels(edges: number[], unit: string): string[] {
  const sorted = [...new Set(edges)].sort((a, b) => a - b);
  if (sorted.length === 0) return [];
  const out = [`Under ${formatUnitValue(sorted[0], unit)}`];
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const lo = Number.isInteger(sorted[i]) ? String(sorted[i]) : String(sorted[i]);
    out.push(`${lo}–${formatUnitValue(sorted[i + 1], unit)}`);
  }
  out.push(`${formatUnitValue(sorted[sorted.length - 1], unit)}+`);
  return out;
}

function toSafeCategory(cat: string): Category {
  const valid: Category[] = ['Economy', 'Sports', 'Culture', 'Weather & farming', 'Finance', 'Companies', 'Tech & business'];
  return (valid.includes(cat as Category) ? cat : 'Economy') as Category;
}

function buildPreviewExchangeState(event: MarketEvent | undefined, markets: Market[]): ExchangeState {
  const now = Date.now();
  return {
    version: 1,
    user: {
      id: 'preview_operator',
      name: 'Preview',
      phone: '',
      isAdmin: true,
      balance: 0,
      dailyDepositLimit: 0,
      depositedToday: 0,
      onBreak: false,
      signedIn: false,
    },
    accounts: [],
    events: event ? [event] : [],
    markets,
    orders: markets.flatMap((m, i) => [
      {
        id: `prev-yes-${i}`,
        userId: 'maker',
        marketId: m.id,
        side: 'yes',
        price: 50,
        qty: 10,
        remaining: 10,
        status: 'open',
        createdAt: now,
      },
      {
        id: `prev-no-${i}`,
        userId: 'maker',
        marketId: m.id,
        side: 'no',
        price: 50,
        qty: 10,
        remaining: 10,
        status: 'open',
        createdAt: now,
      },
    ]),
    trades: [],
    positions: {},
    ledger: [],
    feePerContract: 1,
    suggestions: [],
    suggestionInterests: [],
    suggestionHistory: [],
    suggestionNotes: [],
    notifications: [],
  };
}

export function MarketBuilderStudio({
  api,
  canMutate,
  query,
  onNavigate,
  onDataChanged,
}: {
  api: ControlApi;
  canMutate: boolean;
  query: URLSearchParams;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}) {
  const defaultOpen = Math.floor(Date.now() / 1000) + 600;
  const defaultClose = defaultOpen + 7 * 86400;

  const [mode, setMode] = useState<BuilderMode>(() => inferInitialMode(query));
  const [previewLocale, setPreviewLocale] = useState<Locale>('en');
  const [previewViewMode, setPreviewViewMode] = useState<DiscoveryViewMode>('prediction');

  const [events, setEvents] = useState<EventGroupItem[]>([]);
  const [templates, setTemplates] = useState<MarketTemplateItem[]>([]);
  const [fixtures, setFixtures] = useState<UnifiedEventItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorIsDuplicate, setErrorIsDuplicate] = useState(false);
  const [result, setResult] = useState<BuilderSubmissionResult | null>(null);
  const submitLockRef = useRef(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => makeIdempotencyKey());
  const [frozenPreview, setFrozenPreview] = useState<{
    group?: DisplayEventGroup;
    market: Market;
    state: ExchangeState;
    rulesSummary: Array<{ label: string; rules: string }>;
    closesEpoch: number;
    pubEpoch: number | null;
    attribution: string;
  } | null>(null);

  // ---------------- Weather Scheduler State ----------------
  const [wStation, setWStation] = useState(() => inferWeatherStationFromQuery(query));
  const [wVariable, setWVariable] = useState(() => inferWeatherVarFromQuery(query));
  const [wPreset, setWPreset] = useState<'today' | 'tomorrow' | 'date' | 'next_7_days' | 'month' | 'range'>('next_7_days');
  const [wDate, setWDate] = useState('');
  const [wMonth, setWMonth] = useState('');
  const [wStartDate, setWStartDate] = useState('');
  const [wEndDate, setWEndDate] = useState('');
  const [wStructure, setWStructure] = useState<'thresholds' | 'buckets'>('buckets');
  const [wComparison, setWComparison] = useState<'>=' | '>' | '<=' | '<' | '=='>('>=');
  const [wThresholdsRaw, setWThresholdsRaw] = useState('10, 25, 50');
  const [wBucketEdgesRaw, setWBucketEdgesRaw] = useState('10, 30');
  const [wGroupTitle, setWGroupTitle] = useState('');
  const [wCustomTimes, setWCustomTimes] = useState(false);
  const [wOpensAt, setWOpensAt] = useState(epochToDatetimeLocal(defaultOpen));
  const [wClosesAt, setWClosesAt] = useState(epochToDatetimeLocal(defaultClose));
  const [wExpectedPub, setWExpectedPub] = useState(epochToDatetimeLocal(defaultClose + 3 * 3600));
  const [wStatus, setWStatus] = useState<'draft' | 'open'>('draft');
  const [wRealMoney, setWRealMoney] = useState(false);
  const [wCap, setWCap] = useState<WeatherCapabilitiesResponse | null>(null);
  const [wCapLoading, setWCapLoading] = useState(false);
  const [wCapError, setWCapError] = useState<string | null>(null);
  const [wForecastPreview, setWForecastPreview] = useState<WeatherCapabilitiesResponse['forecast_preview'] | null>(null);

  // ---------------- Economic Scheduler State ----------------
  const [eIndicator, setEIndicator] = useState<'nisr_cpi_yoy' | 'nisr_cpi_mom' | 'bnr_cbr' | 'bnr_fx' | 'wb_cpi_yoy'>(
    () => inferIndicatorFromQuery(query)
  );
  const [ePeriod, setEPeriod] = useState(() => query.get('period') ?? '');
  const [eStructure, setEStructure] = useState<'thresholds' | 'buckets' | 'mpc_decision'>('buckets');
  const [eComparison, setEComparison] = useState<'>=' | '>' | '<=' | '<' | '=='>('>=');
  const [eThresholdsRaw, setEThresholdsRaw] = useState('5.0, 6.0, 7.0');
  const [eBucketEdgesRaw, setEBucketEdgesRaw] = useState('5.0, 6.5');
  const [eBaselineRate, setEBaselineRate] = useState('6.5');
  const [eGroupTitle, setEGroupTitle] = useState('');
  const [eOpensAt, setEOpensAt] = useState(epochToDatetimeLocal(defaultOpen));
  const [eClosesAt, setEClosesAt] = useState(epochToDatetimeLocal(defaultClose));
  const [eExpectedPub, setEExpectedPub] = useState(epochToDatetimeLocal(defaultClose + 12 * 3600));
  const [eStatus, setEStatus] = useState<'draft' | 'open'>('draft');
  const [eRealMoney, setERealMoney] = useState(false);
  const [eCap, setECap] = useState<EconomicsCapabilitiesResponse | null>(null);
  const [eCapLoading, setECapLoading] = useState(false);
  const [eCapError, setECapError] = useState<string | null>(null);

  // ---------------- Sports / Fixture State ----------------
  const [fSearch, setFSearch] = useState('');
  const [fFixtureId, setFFixtureId] = useState(() => query.get('id') ?? '');
  const [fTemplateKey, setFTemplateKey] = useState(() => query.get('template') ?? '');
  const [fCreationMode, setFCreationMode] = useState<'draft' | 'auto'>('draft');
  const [fRealMoney, setFRealMoney] = useState(false);

  // ---------------- Multi-Outcome Event Group State ----------------
  const [mAttachEventId, setMAttachEventId] = useState(() => query.get('event_id') ?? '');
  const [mCategory, setMCategory] = useState(() => {
    const c = query.get('category') ?? 'Economy';
    return (EXCHANGE_CATEGORIES as readonly string[]).includes(c) ? c : 'Economy';
  });
  const [mEventTitleEn, setMEventTitleEn] = useState('');
  const [mEventTitleRw, setMEventTitleRw] = useState('');
  const [mEventTitleFr, setMEventTitleFr] = useState('');
  const [mEventDescEn, setMEventDescEn] = useState('');
  const [mMutuallyExclusive, setMMutuallyExclusive] = useState(true);
  const [mSource, setMSource] = useState('');
  const [mOpensAt, setMOpensAt] = useState(epochToDatetimeLocal(defaultOpen));
  const [mClosesAt, setMClosesAt] = useState(epochToDatetimeLocal(defaultClose));
  const [mExpectedPub, setMExpectedPub] = useState('');
  const [mLatestDet, setMLatestDet] = useState('');
  const [mInitialStatus, setMInitialStatus] = useState<'draft' | 'open'>('draft');
  const [mRealMoney, setMRealMoney] = useState(false);
  const [mOutcomes, setMOutcomes] = useState<MultiOutcomeDraftRow[]>([
    {
      id: 'o-1',
      shortLabelEn: 'Option A',
      shortLabelRw: '',
      shortLabelFr: '',
      titleEn: '',
      titleRw: '',
      titleFr: '',
      rulesEn: '',
      rulesRw: '',
      rulesFr: '',
    },
    {
      id: 'o-2',
      shortLabelEn: 'Option B',
      shortLabelRw: '',
      shortLabelFr: '',
      titleEn: '',
      titleRw: '',
      titleFr: '',
      rulesEn: '',
      rulesRw: '',
      rulesFr: '',
    },
  ]);

  // ---------------- Custom Binary State (Legacy compatible) ----------------
  const prefillTitle = query.get('title') ?? '';
  const prefillRules = query.get('rules') ?? '';
  const prefillSource = query.get('source') ?? '';
  const prefillCategory = query.get('category') ?? 'Economy';
  const prefillCloseRaw = Number(query.get('closes_at') ?? 0);
  const prefillSuggestionId = query.get('suggestion_id') ?? '';

  const [bCategory, setBCategory] = useState(
    (EXCHANGE_CATEGORIES as readonly string[]).includes(prefillCategory) ? prefillCategory : 'Economy'
  );
  const [bTitleEn, setBTitleEn] = useState(prefillTitle);
  const [bTitleRw, setBTitleRw] = useState('');
  const [bTitleFr, setBTitleFr] = useState('');
  const [bRulesEn, setBRulesEn] = useState(prefillRules);
  const [bRulesRw, setBRulesRw] = useState('');
  const [bRulesFr, setBRulesFr] = useState('');
  const [bSource, setBSource] = useState(prefillSource);
  const [bEventId, setBEventId] = useState('');
  const [bOpensAt, setBOpensAt] = useState(epochToDatetimeLocal(defaultOpen));
  const [bClosesAt, setBClosesAt] = useState(
    epochToDatetimeLocal(prefillCloseRaw > defaultOpen ? prefillCloseRaw : defaultClose)
  );
  const [bExpectedPub, setBExpectedPub] = useState('');
  const [bLatestDet, setBLatestDet] = useState('');
  const [bDelayPolicy, setBDelayPolicy] = useState('Follow the published market rules.');
  const [bRevisionPolicy, setBRevisionPolicy] = useState(
    'Use the first official publication unless the rules say otherwise.'
  );
  const [bCancelPolicy, setBCancelPolicy] = useState(
    'Void if cancelled unless the rules define another outcome.'
  );
  const [bRealEligible, setBRealEligible] = useState(false);

  // Sync mode / query changes if navigated from deep links
  useEffect(() => {
    const nextMode = inferInitialMode(query);
    setMode(nextMode);
    if (query.get('id')) setFFixtureId(query.get('id') ?? '');
    if (query.get('event_id')) setMAttachEventId(query.get('event_id') ?? '');
    if (query.get('period')) setEPeriod(query.get('period') ?? '');
    if (query.get('series_code')) {
      setEIndicator(inferIndicatorFromQuery(query));
      setWStation(inferWeatherStationFromQuery(query));
      setWVariable(inferWeatherVarFromQuery(query));
    }
  }, [query]);

  // Load shared lists (Events, Templates, Fixtures)
  useEffect(() => {
    let active = true;
    api.listEvents().then((res) => active && setEvents(res)).catch(() => active && setEvents([]));
    api.getMarketTemplates().then((res) => active && setTemplates(res.templates)).catch(() => active && setTemplates([]));
    api
      .listUnifiedEvents({ kind: 'fixture', sort: 'schedule_asc', limit: 150 })
      .then((res) => {
        if (!active) return;
        setFixtures(res.items);
        if (!fFixtureId && res.items.length > 0) {
          const firstReady = res.items.find((f) => f.eligibility_status === 'ready') ?? res.items[0];
          setFFixtureId(String(firstReady.entity_id));
        }
      })
      .catch(() => active && setFixtures([]));
    return () => {
      active = false;
    };
  }, [api]);

  // Reset weather default thresholds when variable changes cleanly
  useEffect(() => {
    if (!wCap?.variable) return;
    if (wCap.variable.default_thresholds?.length > 0) {
      setWThresholdsRaw(wCap.variable.default_thresholds.join(', '));
      setWBucketEdgesRaw(wCap.variable.default_thresholds.slice(0, 2).join(', '));
    }
  }, [wCap?.variable.key]);

  // Load Weather Capabilities
  const loadWeatherCapabilities = useCallback(
    async (withPreview = false) => {
      setWCapLoading(true);
      setWCapError(null);
      try {
        const res = await api.getWeatherCapabilities({
          station_key: wStation,
          variable_key: wVariable,
          preset: wPreset,
          date: wPreset === 'date' && wDate ? wDate : undefined,
          month: wPreset === 'month' && wMonth ? wMonth : undefined,
          start_date: wPreset === 'range' && wStartDate ? wStartDate : undefined,
          end_date: wPreset === 'range' && wEndDate ? wEndDate : undefined,
          preview_forecast: withPreview,
        });
        setWCap(res);
        if (withPreview) setWForecastPreview(res.forecast_preview);
        else setWForecastPreview(null);
        if (!wCustomTimes) {
          const nowEp = Math.floor(Date.now() / 1000) + 120;
          setWOpensAt(epochToDatetimeLocal(Math.min(nowEp, res.resolved_window.closes_at - 300)));
          setWClosesAt(epochToDatetimeLocal(res.resolved_window.closes_at));
          setWExpectedPub(epochToDatetimeLocal(res.resolved_window.expected_publication_at));
        }
        if (!wDate) setWDate(res.today_kigali);
        if (!wMonth) setWMonth(res.today_kigali.slice(0, 7));
        if (!wStartDate) setWStartDate(res.resolved_window.start_date);
        if (!wEndDate) setWEndDate(res.resolved_window.end_date);
      } catch (err) {
        setWCapError(formatApiError(err));
      } finally {
        setWCapLoading(false);
      }
    },
    [api, wStation, wVariable, wPreset, wDate, wMonth, wStartDate, wEndDate, wCustomTimes]
  );

  useEffect(() => {
    if (mode !== 'weather') return;
    if (wPreset === 'date' && !wDate) return;
    if (wPreset === 'month' && !wMonth) return;
    if (wPreset === 'range' && (!wStartDate || !wEndDate)) return;
    void loadWeatherCapabilities(false);
  }, [mode, wStation, wVariable, wPreset, wDate, wMonth, wStartDate, wEndDate]);

  // Load Economic Capabilities
  const loadEconomicsCapabilities = useCallback(async () => {
    setECapLoading(true);
    setECapError(null);
    try {
      const res = await api.getEconomicsCapabilities({
        indicator_key: eIndicator,
        period: ePeriod.trim() || undefined,
      });
      setECap(res);
      if (!ePeriod.trim()) setEPeriod(res.resolved_schedule.period);
      setEOpensAt(epochToDatetimeLocal(res.resolved_schedule.open_at));
      setEClosesAt(epochToDatetimeLocal(res.resolved_schedule.closes_at));
      setEExpectedPub(epochToDatetimeLocal(res.resolved_schedule.expected_publication_at));
    } catch (err) {
      setECapError(formatApiError(err));
    } finally {
      setECapLoading(false);
    }
  }, [api, eIndicator, ePeriod]);

  useEffect(() => {
    if (mode !== 'economics') return;
    void loadEconomicsCapabilities();
  }, [mode, eIndicator]);

  // Sync economic defaults when selected indicator changes
  useEffect(() => {
    const ind: EconomicIndicatorInfo | undefined = eCap?.selected_indicator;
    if (!ind) return;
    setEThresholdsRaw(ind.default_thresholds.join(', '));
    setEBucketEdgesRaw(ind.default_bucket_edges.join(', '));
    if (ind.supports_mpc) {
      setEStructure('mpc_decision');
      if (ind.latest_observation?.value != null) {
        const num = Number(String(ind.latest_observation.value).replace('%', '').trim());
        if (Number.isFinite(num)) setEBaselineRate(String(num));
      }
    } else if (eStructure === 'mpc_decision') {
      setEStructure('buckets');
    }
  }, [eCap?.selected_indicator.key]);

  // Auto-select fixture template when fixture changes
  const selectedFixture = useMemo(
    () => fixtures.find((f) => String(f.entity_id) === fFixtureId) ?? null,
    [fixtures, fFixtureId]
  );

  useEffect(() => {
    if (!selectedFixture) return;
    if (selectedFixture.template_key) setFTemplateKey(selectedFixture.template_key);
  }, [selectedFixture?.entity_id]);

  // Auto-select attached group category
  useEffect(() => {
    if (!mAttachEventId) return;
    const ev = events.find((e) => String(e.id) === mAttachEventId);
    if (ev) {
      setMCategory(ev.category);
      setMEventTitleEn(ev.title_en || ev.title);
      setMEventTitleRw(ev.title_rw || '');
      setMEventTitleFr(ev.title_fr || '');
      setMMutuallyExclusive(Boolean(ev.mutually_exclusive));
    }
  }, [mAttachEventId, events]);

  // ---------------- Live Public Preview Construction ----------------
  const preview = useMemo<{
    group?: DisplayEventGroup;
    market: Market;
    state: ExchangeState;
    rulesSummary: Array<{ label: string; rules: string }>;
    closesEpoch: number;
    pubEpoch: number | null;
    attribution: string;
  }>(() => {
    const nowMs = Date.now();
    const defaultCloseMs = (datetimeLocalToEpoch(bClosesAt) ?? defaultClose) * 1000;

    if (mode === 'weather') {
      const stName = wCap?.station.short_name ?? wStation.toUpperCase();
      const varLabelEn = wCap?.variable.label_en ?? 'Total rainfall';
      const varLabelRw = wCap?.variable.label_rw ?? varLabelEn;
      const varLabelFr = wCap?.variable.label_fr ?? varLabelEn;
      const unit = wCap?.variable.unit ?? 'mm';
      const periodStr = wCap?.resolved_window.period ?? wPreset;
      const closeSec = datetimeLocalToEpoch(wClosesAt) ?? wCap?.resolved_window.closes_at ?? defaultClose;
      const pubSec = datetimeLocalToEpoch(wExpectedPub) ?? wCap?.resolved_window.expected_publication_at ?? closeSec + 3 * 3600;
      const evTitle = wGroupTitle.trim() || `${stName} ${varLabelEn} — ${periodStr}`;

      const parsed = wStructure === 'buckets' ? parseNumberList(wBucketEdgesRaw) : parseNumberList(wThresholdsRaw);
      const outcomeLabels =
        wStructure === 'buckets'
          ? buildBucketPreviewLabels(parsed.values, unit)
          : parsed.values.map((v) => `${wComparison} ${formatUnitValue(v, unit)}`);
      const safeLabels = outcomeLabels.length > 0 ? outcomeLabels : [`>= 10 ${unit}`];

      const prevMarkets: Market[] = safeLabels.map((lbl, idx) => ({
        id: `preview-w-${idx}`,
        eventId: 'preview-w-ev',
        outcomeKey: wStructure === 'buckets' ? 'bucket' : 'threshold',
        shortLabel: { en: lbl, rw: lbl, fr: lbl },
        category: 'Weather & farming',
        title: {
          en: `Will ${stName} ${varLabelEn.toLowerCase()} (${periodStr}) be ${lbl}?`,
          rw: `Will ${stName} ${varLabelRw} (${periodStr}) be ${lbl}?`,
          fr: `${stName} ${varLabelFr} (${periodStr}) : ${lbl} ?`,
        },
        rules: {
          en: `Resolves YES if Open-Meteo / Meteo Rwanda ${varLabelEn.toLowerCase()} for ${stName} (${periodStr}) satisfies "${lbl}". First verified post-window archive governs.`,
          rw: `Byemezwa niba Open-Meteo / Meteo Rwanda yerekana ${lbl} i ${stName} (${periodStr}).`,
          fr: `Résolu OUI si les données officielles Open-Meteo / Meteo Rwanda à ${stName} (${periodStr}) satisfont « ${lbl} ».`,
        },
        source: 'Open-Meteo / Meteo Rwanda',
        closesAt: closeSec * 1000,
        openAt: nowMs,
        expectedPublicationAt: pubSec * 1000,
        latestDeterminationAt: (pubSec + 48 * 3600) * 1000,
        delayPolicy: 'Settles after post-window archive consolidation.',
        revisionPolicy: 'First published archive reading governs.',
        cancellationPolicy: 'Void if station records unavailable.',
        status: 'open',
        volumeContracts: 0,
        period: periodStr,
        unit,
        history: [{ ts: nowMs, yes: Math.round(100 / Math.max(2, safeLabels.length)) }],
        clarifications: [],
        lastYesPrice: Math.round(100 / Math.max(2, safeLabels.length)),
      }));

      const evObj: MarketEvent = {
        id: 'preview-w-ev',
        category: 'Weather & farming',
        title: { en: evTitle, rw: evTitle, fr: evTitle },
        kicker: { en: 'Weather & farming', rw: 'Iteganyagihe', fr: 'Météo & agriculture' },
        description: { en: wCap?.resolved_window.note ?? '', rw: '', fr: '' },
        mutuallyExclusive: wStructure === 'buckets',
        marketIds: prevMarkets.map((m) => m.id),
        eventKind: 'indicator',
      };
      return {
        group: {
          key: 'preview-w-ev',
          eventId: 'preview-w-ev',
          kind: prevMarkets.length > 1 ? 'event_multi' : 'single',
          event: evObj,
          markets: sortEventMarkets(prevMarkets),
          primaryMarket: prevMarkets[0],
          totalVolume: 0,
        },
        market: prevMarkets[0],
        state: buildPreviewExchangeState(evObj, prevMarkets),
        rulesSummary: prevMarkets.map((m) => ({ label: m.shortLabel?.en ?? m.title.en, rules: m.rules.en })),
        closesEpoch: closeSec,
        pubEpoch: pubSec,
        attribution: 'Open-Meteo Rwanda / Meteo Rwanda',
      };
    }

    if (mode === 'economics') {
      const ind = eCap?.selected_indicator;
      const indName = ind?.label_en ?? 'Rwanda Urban CPI YoY inflation';
      const unit = ind?.unit ?? '%';
      const periodStr = ePeriod.trim() || eCap?.resolved_schedule.period || 'Upcoming';
      const closeSec = datetimeLocalToEpoch(eClosesAt) ?? eCap?.resolved_schedule.closes_at ?? defaultClose;
      const pubSec = datetimeLocalToEpoch(eExpectedPub) ?? eCap?.resolved_schedule.expected_publication_at ?? closeSec + 43200;
      const cat = toSafeCategory(ind?.category ?? 'Economy');
      const evTitle = eGroupTitle.trim() || `${indName} — ${periodStr}`;

      let outcomeLabels: string[] = [];
      if (eStructure === 'mpc_decision') {
        const b = Number(eBaselineRate) || 6.5;
        outcomeLabels = [`Cut (< ${b}%)`, `Hold (${b}%)`, `Hike (> ${b}%)`];
      } else if (eStructure === 'buckets') {
        outcomeLabels = buildBucketPreviewLabels(parseNumberList(eBucketEdgesRaw).values, unit);
      } else {
        outcomeLabels = parseNumberList(eThresholdsRaw).values.map((v) => `${eComparison} ${formatUnitValue(v, unit)}`);
      }
      if (outcomeLabels.length === 0) outcomeLabels = ['>= 5.0%'];

      const prevMarkets: Market[] = outcomeLabels.map((lbl, idx) => ({
        id: `preview-e-${idx}`,
        eventId: 'preview-e-ev',
        outcomeKey: eStructure === 'mpc_decision' ? ['cut', 'hold', 'hike'][idx] ?? 'threshold' : 'bucket',
        shortLabel: { en: lbl, rw: lbl, fr: lbl },
        category: cat,
        title: {
          en: `Will ${indName} (${periodStr}) be ${lbl}?`,
          rw: `${ind?.label_rw ?? indName} (${periodStr}) — ${lbl}?`,
          fr: `${ind?.label_fr ?? indName} (${periodStr}) : ${lbl} ?`,
        },
        rules: {
          en: `YES if first-published official ${ind?.source_label ?? 'NISR / BNR'} print for ${periodStr} satisfies "${lbl}".`,
          rw: `Byemezwa n'itangazo rya mbere rya ${ind?.source_label ?? 'NISR / BNR'} ku gihembwe cya ${periodStr}.`,
          fr: `Résolu selon la première publication officielle de ${ind?.source_label ?? 'NISR / BNR'} pour ${periodStr}.`,
        },
        source: ind?.source_label ?? 'Official statistical release',
        closesAt: closeSec * 1000,
        openAt: nowMs,
        expectedPublicationAt: pubSec * 1000,
        latestDeterminationAt: (pubSec + 48 * 3600) * 1000,
        delayPolicy: 'Waits up to 7 days if publication shifts.',
        revisionPolicy: 'First published print governs.',
        cancellationPolicy: 'Void if officially cancelled.',
        status: 'open',
        volumeContracts: 0,
        period: periodStr,
        unit,
        history: [{ ts: nowMs, yes: Math.round(100 / Math.max(2, outcomeLabels.length)) }],
        clarifications: [],
        lastYesPrice: Math.round(100 / Math.max(2, outcomeLabels.length)),
      }));

      const evObj: MarketEvent = {
        id: 'preview-e-ev',
        category: cat,
        title: { en: evTitle, rw: evTitle, fr: evTitle },
        kicker: { en: cat, rw: cat, fr: cat },
        description: { en: ind?.attribution ?? '', rw: '', fr: '' },
        mutuallyExclusive: eStructure !== 'thresholds',
        marketIds: prevMarkets.map((m) => m.id),
        eventKind: 'indicator',
      };

      return {
        group: {
          key: 'preview-e-ev',
          eventId: 'preview-e-ev',
          kind: prevMarkets.length > 1 ? 'event_multi' : 'single',
          event: evObj,
          markets: sortEventMarkets(prevMarkets),
          primaryMarket: prevMarkets[0],
          totalVolume: 0,
        },
        market: prevMarkets[0],
        state: buildPreviewExchangeState(evObj, prevMarkets),
        rulesSummary: prevMarkets.map((m) => ({ label: m.shortLabel?.en ?? m.title.en, rules: m.rules.en })),
        closesEpoch: closeSec,
        pubEpoch: pubSec,
        attribution: ind?.attribution ?? 'Official statistical release',
      };
    }

    if (mode === 'fixture') {
      const fx = selectedFixture;
      const is3Way = fTemplateKey.includes('3way') || fx?.source_key === 'rpl_official';
      const home = fx?.home_team || 'Home Club';
      const away = fx?.away_team || 'Away Club';
      const title = fx?.title || `${home} vs ${away}`;
      const kickoffSec = fx?.start_time ?? defaultClose;
      const labels = is3Way
        ? [
            { key: 'home', label: `${home} wins`, pct: 38 },
            { key: 'draw', label: 'Draw (90m)', pct: 28 },
            { key: 'away', label: `${away} wins`, pct: 34 },
          ]
        : [
            { key: 'home', label: `${home} wins`, pct: 52 },
            { key: 'away', label: `${away} wins`, pct: 48 },
          ];
      const prevMarkets: Market[] = labels.map((o, idx) => ({
        id: `preview-fx-${idx}`,
        eventId: 'preview-fx-ev',
        outcomeKey: o.key,
        shortLabel: { en: o.label, rw: o.label, fr: o.label },
        category: 'Sports',
        title: { en: `${title} — ${o.label}`, rw: `${title} — ${o.label}`, fr: `${title} — ${o.label}` },
        rules: {
          en: is3Way
            ? `Resolves YES if ${o.label} stands at the end of 90 minutes plus stoppage time (excluding extra time or penalties).`
            : `Resolves YES if ${o.label} wins the match (including overtime if applicable).`,
          rw: `Byemezwa niba ${o.label} ribayeho nyuma y'umukino.`,
          fr: `Résolu OUI si ${o.label} l'emporte officiellement.`,
        },
        source: fx?.competition || 'Official League Feed',
        closesAt: kickoffSec * 1000,
        openAt: nowMs,
        expectedPublicationAt: (kickoffSec + 10800) * 1000,
        latestDeterminationAt: (kickoffSec + 48 * 3600) * 1000,
        delayPolicy: 'Follows official league rescheduling.',
        revisionPolicy: 'Official final whistle score governs.',
        cancellationPolicy: 'Void if postponed over 72h.',
        status: 'open',
        volumeContracts: 0,
        game: fx
          ? {
              id: String(fx.entity_id),
              sport: is3Way ? 'football' : 'basketball',
              league: fx.competition || 'Sports',
              status: fx.status,
              statusText: fx.status_text || fx.status,
              startTime: fx.start_time,
              homeTeamName: home,
              awayTeamName: away,
              homeScore: fx.home_score,
              awayScore: fx.away_score,
              liveMinute: null,
              matchweek: fx.matchweek,
              season: fx.season || null,
              providerRef: fx.external_id,
            }
          : null,
        history: [{ ts: nowMs, yes: o.pct }],
        clarifications: [],
        lastYesPrice: o.pct,
      }));
      const evObj: MarketEvent = {
        id: 'preview-fx-ev',
        category: 'Sports',
        title: { en: title, rw: title, fr: title },
        kicker: { en: fx?.competition ?? 'Sports', rw: fx?.competition ?? 'Imikino', fr: fx?.competition ?? 'Sports' },
        description: { en: fx?.competition ?? '', rw: '', fr: '' },
        mutuallyExclusive: true,
        marketIds: prevMarkets.map((m) => m.id),
        eventKind: 'fixture',
      };
      return {
        group: {
          key: 'preview-fx-ev',
          eventId: 'preview-fx-ev',
          kind: is3Way ? 'fixture_3way' : 'fixture_binary',
          event: evObj,
          markets: sortEventMarkets(prevMarkets),
          primaryMarket: prevMarkets[0],
          totalVolume: 0,
        },
        market: prevMarkets[0],
        state: buildPreviewExchangeState(evObj, prevMarkets),
        rulesSummary: prevMarkets.map((m) => ({ label: m.shortLabel?.en ?? m.title.en, rules: m.rules.en })),
        closesEpoch: kickoffSec,
        pubEpoch: kickoffSec + 10800,
        attribution: fx?.competition || 'Official League Feed',
      };
    }

    if (mode === 'event') {
      const cat = toSafeCategory(mCategory);
      const closeSec = datetimeLocalToEpoch(mClosesAt) ?? defaultClose;
      const pubSec = datetimeLocalToEpoch(mExpectedPub);
      const evTitleEn = mEventTitleEn.trim() || 'Untitled Event Group';
      const evTitleRw = mEventTitleRw.trim() || evTitleEn;
      const evTitleFr = mEventTitleFr.trim() || evTitleEn;
      const prevMarkets: Market[] = mOutcomes.map((o, idx) => {
        const slEn = o.shortLabelEn.trim() || `Outcome ${idx + 1}`;
        return {
          id: `preview-m-${idx}`,
          eventId: 'preview-m-ev',
          outcomeKey: `outcome_${idx + 1}`,
          shortLabel: {
            en: slEn,
            rw: o.shortLabelRw.trim() || slEn,
            fr: o.shortLabelFr.trim() || slEn,
          },
          category: cat,
          title: {
            en: o.titleEn.trim() || `${evTitleEn} — ${slEn}`,
            rw: o.titleRw.trim() || o.titleEn.trim() || `${evTitleRw} — ${slEn}`,
            fr: o.titleFr.trim() || o.titleEn.trim() || `${evTitleFr} — ${slEn}`,
          },
          rules: {
            en: o.rulesEn.trim() || 'Resolution rules pending.',
            rw: o.rulesRw.trim() || o.rulesEn.trim() || 'Amategeko ategerejwe.',
            fr: o.rulesFr.trim() || o.rulesEn.trim() || 'Règles en attente.',
          },
          source: mSource.trim() || 'Official Source',
          closesAt: closeSec * 1000,
          openAt: (datetimeLocalToEpoch(mOpensAt) ?? defaultOpen) * 1000,
          expectedPublicationAt: pubSec ? pubSec * 1000 : null,
          latestDeterminationAt: (datetimeLocalToEpoch(mLatestDet) ?? closeSec + 48 * 3600) * 1000,
          delayPolicy: 'Follow the published market rules.',
          revisionPolicy: 'First published official reading governs.',
          cancellationPolicy: 'Void if event cancelled.',
          status: 'open',
          volumeContracts: 0,
          history: [{ ts: nowMs, yes: Math.round(100 / Math.max(2, mOutcomes.length)) }],
          clarifications: [],
          lastYesPrice: Math.round(100 / Math.max(2, mOutcomes.length)),
        };
      });
      const evObj: MarketEvent = {
        id: 'preview-m-ev',
        category: cat,
        title: { en: evTitleEn, rw: evTitleRw, fr: evTitleFr },
        kicker: { en: cat, rw: cat, fr: cat },
        description: { en: mEventDescEn.trim(), rw: mEventDescEn.trim(), fr: mEventDescEn.trim() },
        mutuallyExclusive: mMutuallyExclusive,
        marketIds: prevMarkets.map((m) => m.id),
        eventKind: 'multi',
      };
      return {
        group: {
          key: 'preview-m-ev',
          eventId: 'preview-m-ev',
          kind: prevMarkets.length > 1 ? 'event_multi' : 'single',
          event: evObj,
          markets: prevMarkets,
          primaryMarket: prevMarkets[0],
          totalVolume: 0,
        },
        market: prevMarkets[0],
        state: buildPreviewExchangeState(evObj, prevMarkets),
        rulesSummary: prevMarkets.map((m) => ({ label: m.shortLabel?.en ?? m.title.en, rules: m.rules.en })),
        closesEpoch: closeSec,
        pubEpoch: pubSec,
        attribution: mSource.trim() || 'Official Source',
      };
    }

    // Binary mode
    const cat = toSafeCategory(bCategory);
    const closeSec = datetimeLocalToEpoch(bClosesAt) ?? defaultClose;
    const pubSec = datetimeLocalToEpoch(bExpectedPub);
    const tEn = bTitleEn.trim() || 'Untitled Binary Contract';
    const rEn = bRulesEn.trim() || 'Resolves YES when the official resolution condition is met.';
    const binMarket: Market = {
      id: 'preview-bin-0',
      category: cat,
      title: { en: tEn, rw: bTitleRw.trim() || tEn, fr: bTitleFr.trim() || tEn },
      rules: { en: rEn, rw: bRulesRw.trim() || rEn, fr: bRulesFr.trim() || rEn },
      source: bSource.trim() || 'Official Source',
      closesAt: closeSec * 1000,
      openAt: (datetimeLocalToEpoch(bOpensAt) ?? defaultOpen) * 1000,
      expectedPublicationAt: pubSec ? pubSec * 1000 : null,
      latestDeterminationAt: (datetimeLocalToEpoch(bLatestDet) ?? closeSec + 48 * 3600) * 1000,
      delayPolicy: bDelayPolicy,
      revisionPolicy: bRevisionPolicy,
      cancellationPolicy: bCancelPolicy,
      status: 'open',
      volumeContracts: 0,
      history: [{ ts: nowMs, yes: 50 }],
      clarifications: [],
      lastYesPrice: 50,
    };
    return {
      market: binMarket,
      state: buildPreviewExchangeState(undefined, [binMarket]),
      rulesSummary: [{ label: 'YES / NO Contract', rules: rEn }],
      closesEpoch: closeSec,
      pubEpoch: pubSec,
      attribution: bSource.trim() || 'Official Source',
    };
  }, [
    mode,
    wStation,
    wVariable,
    wPreset,
    wStructure,
    wComparison,
    wThresholdsRaw,
    wBucketEdgesRaw,
    wGroupTitle,
    wClosesAt,
    wExpectedPub,
    wCap,
    eCap,
    ePeriod,
    eStructure,
    eComparison,
    eThresholdsRaw,
    eBucketEdgesRaw,
    eBaselineRate,
    eGroupTitle,
    eClosesAt,
    eExpectedPub,
    selectedFixture,
    fTemplateKey,
    mCategory,
    mEventTitleEn,
    mEventTitleRw,
    mEventTitleFr,
    mEventDescEn,
    mMutuallyExclusive,
    mSource,
    mOpensAt,
    mClosesAt,
    mExpectedPub,
    mLatestDet,
    mOutcomes,
    bCategory,
    bTitleEn,
    bTitleRw,
    bTitleFr,
    bRulesEn,
    bRulesRw,
    bRulesFr,
    bSource,
    bOpensAt,
    bClosesAt,
    bExpectedPub,
    bLatestDet,
    bDelayPolicy,
    bRevisionPolicy,
    bCancelPolicy,
  ]);

  // ---------------- Pre-flight Validation Checklist ----------------
  const readinessChecks = useMemo<Array<{ label: string; ok: boolean; warn?: boolean }>>(() => {
    if (mode === 'weather') {
      const parsed = wStructure === 'buckets' ? parseNumberList(wBucketEdgesRaw) : parseNumberList(wThresholdsRaw);
      const isHist = wCap?.resolved_window.window_kind === 'historical_observation';
      return [
        { label: 'Valid station, variable & date window', ok: Boolean(wCap?.resolved_window) && !wCapError },
        {
          label: wStructure === 'buckets' ? 'Valid ascending bucket boundaries' : 'Valid threshold values',
          ok: parsed.valid && (wStructure !== 'buckets' || new Set(parsed.values).size === parsed.values.length),
        },
        {
          label: isHist && wStatus === 'open' ? 'Historical windows must save as draft' : 'Valid trading status & horizon',
          ok: !(isHist && wStatus === 'open'),
        },
      ];
    }
    if (mode === 'economics') {
      const openEp = datetimeLocalToEpoch(eOpensAt) ?? 0;
      const closeEp = datetimeLocalToEpoch(eClosesAt) ?? 0;
      const pubEp = datetimeLocalToEpoch(eExpectedPub) ?? 0;
      const parsed = eStructure === 'buckets' ? parseNumberList(eBucketEdgesRaw) : parseNumberList(eThresholdsRaw);
      return [
        { label: 'Indicator & reporting period set', ok: ePeriod.trim().length >= 4 && !eCapError },
        {
          label: 'Closes strictly before official publication',
          ok: closeEp > openEp && (pubEp === 0 || closeEp < pubEp),
        },
        {
          label: eStructure === 'mpc_decision' ? 'Baseline CBR (%) configured' : 'Thresholds / buckets valid',
          ok: eStructure === 'mpc_decision' ? Number.isFinite(Number(eBaselineRate)) : parsed.valid,
        },
      ];
    }
    if (mode === 'fixture') {
      const finished = selectedFixture && ['finished', 'final', 'ft', 'cancelled'].includes(selectedFixture.status);
      return [
        { label: 'Imported fixture selected', ok: Boolean(selectedFixture) },
        { label: 'Template matches league format', ok: Boolean(fTemplateKey) },
        { label: 'Upcoming schedule ready', ok: Boolean(selectedFixture?.start_time) && !finished, warn: Boolean(finished) },
      ];
    }
    if (mode === 'event') {
      const openEp = datetimeLocalToEpoch(mOpensAt) ?? 0;
      const closeEp = datetimeLocalToEpoch(mClosesAt) ?? 0;
      const allValid = mOutcomes.every(
        (o) => o.shortLabelEn.trim().length >= 1 && o.titleEn.trim().length >= 10 && o.rulesEn.trim().length >= 20
      );
      return [
        { label: 'Event group title (EN) configured', ok: Boolean(mAttachEventId) || mEventTitleEn.trim().length >= 5 },
        { label: 'Official resolution source entered', ok: mSource.trim().length >= 3 },
        { label: `Outcomes valid (${mOutcomes.length} contracts)`, ok: (Boolean(mAttachEventId) || mOutcomes.length >= 2) && allValid },
        { label: 'Valid future close timestamp', ok: closeEp > Math.floor(Date.now() / 1000) && closeEp > openEp },
      ];
    }
    const openEp = datetimeLocalToEpoch(bOpensAt) ?? 0;
    const closeEp = datetimeLocalToEpoch(bClosesAt) ?? 0;
    return [
      { label: 'English title (>= 10 chars) & rules (>= 20 chars)', ok: bTitleEn.trim().length >= 10 && bRulesEn.trim().length >= 20 },
      { label: 'Kinyarwanda translation populated', ok: bTitleRw.trim().length >= 5 && bRulesRw.trim().length >= 10, warn: true },
      { label: 'French translation populated', ok: bTitleFr.trim().length >= 5 && bRulesFr.trim().length >= 10, warn: true },
      { label: 'Official resolution source', ok: bSource.trim().length >= 3 },
      { label: 'Valid future trading window', ok: closeEp > Math.floor(Date.now() / 1000) && closeEp > openEp },
    ];
  }, [
    mode,
    wStructure,
    wBucketEdgesRaw,
    wThresholdsRaw,
    wCap,
    wCapError,
    wStatus,
    eOpensAt,
    eClosesAt,
    eExpectedPub,
    eStructure,
    eBucketEdgesRaw,
    eThresholdsRaw,
    ePeriod,
    eCapError,
    eBaselineRate,
    selectedFixture,
    fTemplateKey,
    mOpensAt,
    mClosesAt,
    mOutcomes,
    mAttachEventId,
    mEventTitleEn,
    mSource,
    bTitleEn,
    bRulesEn,
    bTitleRw,
    bRulesRw,
    bTitleFr,
    bRulesFr,
    bSource,
    bOpensAt,
    bClosesAt,
  ]);

  // ---------------- Form Reset & Submissions ----------------
  const refreshSharedLists = useCallback(() => {
    api.listEvents().then((res) => setEvents(res)).catch(() => {});
    api
      .listUnifiedEvents({ kind: 'fixture', sort: 'schedule_asc', limit: 150 })
      .then((res) => setFixtures(res.items))
      .catch(() => {});
  }, [api]);

  function clearFormForMode(targetMode: BuilderMode) {
    const freshOpen = Math.floor(Date.now() / 1000) + 600;
    const freshClose = freshOpen + 7 * 86400;

    if (targetMode === 'weather') {
      setWStation('kigali');
      setWVariable('rain');
      setWPreset('next_7_days');
      setWDate('');
      setWMonth('');
      setWStartDate('');
      setWEndDate('');
      setWStructure('buckets');
      setWComparison('>=');
      const defaultWThresh =
        wCap?.variable.default_thresholds && wCap.variable.default_thresholds.length > 0
          ? wCap.variable.default_thresholds
          : [10, 25, 50];
      setWThresholdsRaw(defaultWThresh.join(', '));
      setWBucketEdgesRaw(defaultWThresh.slice(0, 2).join(', '));
      setWGroupTitle('');
      setWCustomTimes(false);
      setWOpensAt(epochToDatetimeLocal(freshOpen));
      setWClosesAt(epochToDatetimeLocal(freshClose));
      setWExpectedPub(epochToDatetimeLocal(freshClose + 3 * 3600));
      setWStatus('draft');
      setWRealMoney(false);
      setWForecastPreview(null);
      setWCapError(null);
      return;
    }

    if (targetMode === 'economics') {
      setEPeriod('');
      setEStructure('buckets');
      setEComparison('>=');
      const defaultEThresh =
        eCap?.selected_indicator.default_thresholds && eCap.selected_indicator.default_thresholds.length > 0
          ? eCap.selected_indicator.default_thresholds
          : [5.0, 6.0, 7.0];
      const defaultEEdges =
        eCap?.selected_indicator.default_bucket_edges && eCap.selected_indicator.default_bucket_edges.length > 0
          ? eCap.selected_indicator.default_bucket_edges
          : [5.0, 6.5];
      setEThresholdsRaw(defaultEThresh.join(', '));
      setEBucketEdgesRaw(defaultEEdges.join(', '));
      setEBaselineRate('6.5');
      setEGroupTitle('');
      setEOpensAt(epochToDatetimeLocal(freshOpen));
      setEClosesAt(epochToDatetimeLocal(freshClose));
      setEExpectedPub(epochToDatetimeLocal(freshClose + 12 * 3600));
      setEStatus('draft');
      setERealMoney(false);
      setECapError(null);
      return;
    }

    if (targetMode === 'fixture') {
      setFSearch('');
      setFFixtureId('');
      setFTemplateKey('');
      setFCreationMode('draft');
      setFRealMoney(false);
      return;
    }

    if (targetMode === 'event') {
      setMAttachEventId('');
      setMEventTitleEn('');
      setMEventTitleRw('');
      setMEventTitleFr('');
      setMEventDescEn('');
      setMMutuallyExclusive(true);
      setMSource('');
      setMOpensAt(epochToDatetimeLocal(freshOpen));
      setMClosesAt(epochToDatetimeLocal(freshClose));
      setMExpectedPub('');
      setMLatestDet('');
      setMInitialStatus('draft');
      setMRealMoney(false);
      setMOutcomes([
        {
          id: `o-${Date.now()}-1`,
          shortLabelEn: '',
          shortLabelRw: '',
          shortLabelFr: '',
          titleEn: '',
          titleRw: '',
          titleFr: '',
          rulesEn: '',
          rulesRw: '',
          rulesFr: '',
        },
        {
          id: `o-${Date.now()}-2`,
          shortLabelEn: '',
          shortLabelRw: '',
          shortLabelFr: '',
          titleEn: '',
          titleRw: '',
          titleFr: '',
          rulesEn: '',
          rulesRw: '',
          rulesFr: '',
        },
      ]);
      return;
    }

    // Binary mode
    setBTitleEn('');
    setBTitleRw('');
    setBTitleFr('');
    setBRulesEn('');
    setBRulesRw('');
    setBRulesFr('');
    setBSource('');
    setBEventId('');
    setBOpensAt(epochToDatetimeLocal(freshOpen));
    setBClosesAt(epochToDatetimeLocal(freshClose));
    setBExpectedPub('');
    setBLatestDet('');
    setBDelayPolicy('Follow the published market rules.');
    setBRevisionPolicy('Use the first official publication unless the rules say otherwise.');
    setBCancelPolicy('Void if cancelled unless the rules define another outcome.');
    setBRealEligible(false);
  }

  function startFreshDraft(nextMode?: BuilderMode) {
    const target = nextMode ?? mode;
    setMode(target);
    clearFormForMode(target);
    setResult(null);
    setFrozenPreview(null);
    setError(null);
    setErrorIsDuplicate(false);
    setIdempotencyKey(makeIdempotencyKey());
  }

  function finalizeReceipt(
    snapshot: typeof preview,
    receipt: Omit<BuilderSubmissionResult, 'createdAt'>
  ) {
    setFrozenPreview(snapshot);
    setResult({ ...receipt, createdAt: Math.floor(Date.now() / 1000) });
    clearFormForMode(mode);
    setError(null);
    setErrorIsDuplicate(false);
    onDataChanged();
    refreshSharedLists();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (submitLockRef.current || submitting || result) return;
    submitLockRef.current = true;
    setError(null);
    setErrorIsDuplicate(false);
    setSubmitting(true);

    const snapshot = preview;

    try {
      if (mode === 'weather') {
        const parsed = wStructure === 'buckets' ? parseNumberList(wBucketEdgesRaw) : parseNumberList(wThresholdsRaw);
        if (!parsed.valid) throw new Error(parsed.error || 'Invalid weather thresholds.');
        const res = await api.scheduleWeatherMarkets({
          station_key: wStation,
          variable_key: wVariable,
          preset: wPreset,
          date: wPreset === 'date' ? wDate : undefined,
          month: wPreset === 'month' ? wMonth : undefined,
          start_date: wPreset === 'range' ? wStartDate : undefined,
          end_date: wPreset === 'range' ? wEndDate : undefined,
          structure: wStructure,
          comparison: wComparison,
          thresholds: wStructure === 'thresholds' ? parsed.values : undefined,
          bucket_edges: wStructure === 'buckets' ? parsed.values : undefined,
          event_group_title: wGroupTitle.trim() || undefined,
          mutually_exclusive: wStructure === 'buckets',
          open_at: wCustomTimes ? datetimeLocalToEpoch(wOpensAt) ?? undefined : undefined,
          closes_at: wCustomTimes ? datetimeLocalToEpoch(wClosesAt) ?? undefined : undefined,
          expected_publication_at: wCustomTimes ? datetimeLocalToEpoch(wExpectedPub) ?? undefined : undefined,
          initial_status: wStatus,
          real_money_eligible: wRealMoney,
          category: 'Weather & farming',
        });
        const createdCount = res.created.length;
        const skippedCount = res.skipped.length;
        const outcome: BuilderSubmissionResult['outcome'] =
          createdCount === 0 && skippedCount > 0 ? 'duplicate_only' : skippedCount > 0 ? 'partial' : 'created';
        finalizeReceipt(snapshot, {
          outcome,
          mode: 'weather',
          status: res.initial_status,
          title:
            outcome === 'duplicate_only'
              ? 'Already exists — nothing new created'
              : res.initial_status === 'open'
                ? 'Weather markets created & opened live'
                : 'Weather draft markets saved',
          summary:
            outcome === 'duplicate_only'
              ? `All ${skippedCount} weather contract(s) for ${res.period} already existed and were skipped to prevent duplicates.`
              : `Scheduled ${createdCount} weather contract(s) for ${res.period} (${res.initial_status}).` +
                (skippedCount > 0 ? ` ${skippedCount} duplicate(s) were skipped.` : ''),
          eventId: res.event_group_id,
          createdItems: res.created.map((c) => ({
            id: c.id,
            label: c.short_label || c.title,
            status: c.status,
          })),
          skippedItems: res.skipped.map((s) => ({
            id: s.existing_market_id,
            label:
              s.upper_threshold_value !== null && s.upper_threshold_value !== undefined
                ? `${s.comparison} ${s.threshold_value} – ${s.upper_threshold_value}`
                : `${s.comparison} ${s.threshold_value}`,
            reason: s.reason || 'Duplicate contract already exists',
          })),
        });
        return;
      }

      if (mode === 'economics') {
        const parsed = eStructure === 'buckets' ? parseNumberList(eBucketEdgesRaw) : parseNumberList(eThresholdsRaw);
        if (eStructure !== 'mpc_decision' && !parsed.valid) {
          throw new Error(parsed.error || 'Enter valid economic thresholds/boundaries.');
        }
        const baseVal = eStructure === 'mpc_decision' ? Number(eBaselineRate) : undefined;
        if (eStructure === 'mpc_decision' && (baseVal === undefined || !Number.isFinite(baseVal))) {
          throw new Error('Enter the current BNR CBR (%) baseline rate for MPC Cut/Hold/Hike contracts.');
        }
        const res = await api.scheduleEconomicsMarkets({
          indicator_key: eIndicator,
          period: ePeriod.trim() || undefined,
          structure: eStructure,
          comparison: eComparison,
          thresholds: eStructure === 'thresholds' ? parsed.values : undefined,
          bucket_edges: eStructure === 'buckets' ? parsed.values : undefined,
          baseline_rate: baseVal,
          event_group_title: eGroupTitle.trim() || undefined,
          open_at: datetimeLocalToEpoch(eOpensAt) ?? undefined,
          closes_at: datetimeLocalToEpoch(eClosesAt) ?? undefined,
          expected_publication_at: datetimeLocalToEpoch(eExpectedPub) ?? undefined,
          initial_status: eStatus,
          real_money_eligible: eRealMoney,
        });
        const createdCount = res.created.length;
        const skippedCount = res.skipped.length;
        const outcome: BuilderSubmissionResult['outcome'] =
          createdCount === 0 && skippedCount > 0 ? 'duplicate_only' : skippedCount > 0 ? 'partial' : 'created';
        finalizeReceipt(snapshot, {
          outcome,
          mode: 'economics',
          status: res.initial_status,
          title:
            outcome === 'duplicate_only'
              ? 'Already exists — nothing new created'
              : res.initial_status === 'open'
                ? `${res.indicator.label_en} opened live`
                : `${res.indicator.label_en} drafts saved`,
          summary:
            outcome === 'duplicate_only'
              ? `All ${skippedCount} ${res.indicator.label_en} contract(s) for period ${res.period} already existed and were skipped.`
              : `Scheduled ${createdCount} ${res.indicator.label_en} contract(s) for period ${res.period} (${res.initial_status}).` +
                (skippedCount > 0 ? ` ${skippedCount} duplicate(s) were skipped.` : ''),
          eventId: res.event_group_id,
          createdItems: res.created.map((c) => ({
            id: c.id,
            label: c.short_label || c.title,
            status: c.status,
          })),
          skippedItems: res.skipped.map((s) => ({
            id: s.existing_market_id,
            label:
              s.upper_threshold_value !== null && s.upper_threshold_value !== undefined
                ? `${s.comparison} ${s.threshold_value} – ${s.upper_threshold_value}`
                : `${s.comparison} ${s.threshold_value}`,
            reason: s.reason || 'Duplicate contract already exists',
          })),
        });
        return;
      }

      if (mode === 'fixture') {
        if (!selectedFixture) throw new Error('Select a fixture first.');
        const res = await api.createMarketsFromEvent('fixture', selectedFixture.entity_id, {
          template_key: fTemplateKey || selectedFixture.template_key,
          creation_mode: fCreationMode,
          real_money_eligible: fRealMoney,
        });
        const createdCount = res.created.length;
        const skippedCount = res.skipped.length;
        const outcome: BuilderSubmissionResult['outcome'] =
          createdCount === 0 && skippedCount > 0 ? 'duplicate_only' : skippedCount > 0 ? 'partial' : 'created';
        const effectiveStatus = (res.opened ?? 0) > 0 ? 'open' : 'draft';
        finalizeReceipt(snapshot, {
          outcome,
          mode: 'fixture',
          status: effectiveStatus,
          title:
            outcome === 'duplicate_only'
              ? 'Fixture markets already exist'
              : effectiveStatus === 'open'
                ? 'Fixture markets created & opened live'
                : 'Fixture draft markets saved',
          summary:
            outcome === 'duplicate_only'
              ? `All ${skippedCount} outcome(s) already exist for "${selectedFixture.title}". No duplicate markets were created.`
              : `Created ${createdCount} contract(s) for "${selectedFixture.title}" (${res.opened ? `${res.opened} opened live` : 'saved as drafts'}).` +
                (skippedCount > 0 ? ` ${skippedCount} existing outcome(s) skipped.` : ''),
          createdItems: res.created.map((c) => ({
            id: c.id,
            label: c.title || c.outcome_key,
            status: c.status,
          })),
          skippedItems: res.skipped.map((s) => ({
            id: 0,
            label: s.outcome_key,
            reason: s.reason || 'Outcome already exists',
          })),
        });
        return;
      }

      if (mode === 'event') {
        const openEpoch = datetimeLocalToEpoch(mOpensAt) ?? 0;
        const closeEpoch = datetimeLocalToEpoch(mClosesAt);
        if (!closeEpoch) throw new Error('Enter a valid closing date and time.');
        const res = await api.createMultiOutcomeEvent({
          event_id: mAttachEventId ? Number(mAttachEventId) : null,
          category: mCategory,
          event_title_en: mEventTitleEn.trim(),
          event_title_rw: mEventTitleRw.trim(),
          event_title_fr: mEventTitleFr.trim(),
          event_description_en: mEventDescEn.trim(),
          mutually_exclusive: mMutuallyExclusive,
          source: mSource.trim(),
          open_at: openEpoch,
          closes_at: closeEpoch,
          expected_publication_at: datetimeLocalToEpoch(mExpectedPub),
          latest_determination_at: datetimeLocalToEpoch(mLatestDet),
          initial_status: mInitialStatus,
          real_money_eligible: mRealMoney,
          idempotency_key: idempotencyKey,
          outcomes: mOutcomes.map((o) => ({
            short_label_en: o.shortLabelEn.trim(),
            short_label_rw: o.shortLabelRw.trim(),
            short_label_fr: o.shortLabelFr.trim(),
            title_en: o.titleEn.trim(),
            title_rw: o.titleRw.trim(),
            title_fr: o.titleFr.trim(),
            rules_en: o.rulesEn.trim(),
            rules_rw: o.rulesRw.trim(),
            rules_fr: o.rulesFr.trim(),
          })),
        });
        finalizeReceipt(snapshot, {
          outcome: 'created',
          mode: 'event',
          status: res.initial_status,
          title:
            res.initial_status === 'open'
              ? 'Multi-outcome event created & opened live'
              : 'Multi-outcome event saved as draft',
          summary: `Created Event Group #${res.event_id} with ${res.created.length} outcome contract(s) (${res.initial_status}).`,
          eventId: res.event_id,
          createdItems: res.created.map((c) => ({
            id: c.id,
            label: c.short_label || c.title,
            status: c.status,
          })),
          skippedItems: [],
        });
        return;
      }

      // Binary contract
      const openEpoch = datetimeLocalToEpoch(bOpensAt) ?? 0;
      const closeEpoch = datetimeLocalToEpoch(bClosesAt);
      if (!closeEpoch) throw new Error('Enter a valid closing date and time.');
      const submittedTitle = bTitleEn.trim();
      const submittedEventId = bEventId ? Number(bEventId) : null;
      const res = await api.createMarket({
        category: bCategory,
        title: submittedTitle,
        title_en: submittedTitle,
        title_rw: bTitleRw.trim(),
        title_fr: bTitleFr.trim(),
        rules: bRulesEn.trim(),
        rules_en: bRulesEn.trim(),
        rules_rw: bRulesRw.trim(),
        rules_fr: bRulesFr.trim(),
        source: bSource.trim(),
        event_id: submittedEventId,
        opens_at: openEpoch,
        closes_at: closeEpoch,
        expected_publication_at: datetimeLocalToEpoch(bExpectedPub),
        latest_determination_at: datetimeLocalToEpoch(bLatestDet),
        delay_policy: bDelayPolicy.trim(),
        revision_policy: bRevisionPolicy.trim(),
        cancellation_policy: bCancelPolicy.trim(),
        real_money_eligible: bRealEligible,
      });
      finalizeReceipt(snapshot, {
        outcome: 'created',
        mode: 'binary',
        status: res.status || 'draft',
        title: 'Custom binary draft market saved',
        summary: `Created draft market #${res.id} ("${submittedTitle}"). The form has been cleared and locked to prevent accidental duplicates.`,
        eventId: submittedEventId,
        createdItems: [
          {
            id: res.id,
            label: submittedTitle,
            status: res.status || 'draft',
          },
        ],
        skippedItems: [],
      });
    } catch (err) {
      const msg = formatApiError(err);
      const status = (err as { status?: number } | null)?.status;
      const isDup =
        status === 409 ||
        /already exists|duplicate|idempotency/i.test(msg);
      setError(msg);
      setErrorIsDuplicate(isDup);
    } finally {
      submitLockRef.current = false;
      setSubmitting(false);
    }
  }

  function autoFillMultiOutcomeContracts() {
    const baseEv = mEventTitleEn.trim() || 'this event';
    const src = mSource.trim() || 'official source announcement';
    setMOutcomes((prev) =>
      prev.map((row) => {
        const lbl = row.shortLabelEn.trim() || 'Outcome';
        const tEn = row.titleEn.trim() || `${baseEv} — ${lbl}`;
        const rEn =
          row.rulesEn.trim() ||
          `Resolves YES if "${lbl}" is officially confirmed by ${src} for "${baseEv}". Resolves NO otherwise.`;
        return {
          ...row,
          shortLabelRw: row.shortLabelRw || lbl,
          shortLabelFr: row.shortLabelFr || lbl,
          titleEn: tEn,
          titleRw: row.titleRw || tEn,
          titleFr: row.titleFr || tEn,
          rulesEn: rEn,
          rulesRw: row.rulesRw || rEn,
          rulesFr: row.rulesFr || rEn,
        };
      })
    );
  }

  if (!canMutate) {
    return (
      <div className="cc-card p-6 text-[13px] text-[var(--cc-muted)]">
        Creating markets requires Market Operations or Owner permissions.
      </div>
    );
  }

  const filteredFixtures = useMemo(() => {
    const needle = fSearch.trim().toLowerCase();
    if (!needle) return fixtures;
    return fixtures.filter(
      (f) =>
        f.title.toLowerCase().includes(needle) ||
        f.competition.toLowerCase().includes(needle) ||
        f.external_id.toLowerCase().includes(needle)
    );
  }, [fixtures, fSearch]);

  const fixtureTemplates = templates.filter((t) => t.event_kind === 'fixture');

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-bold tracking-[-0.02em] text-[var(--cc-ink)]">
            Unified Market Builder
          </h1>
          <p className="mt-0.5 text-[13px] text-[var(--cc-muted)]">
            Schedule Weather, Economic, Sports, Multi-Outcome Event Groups, or custom Binary contracts with live public card preview.
            {prefillSuggestionId && (
              <span className="ml-1.5 font-medium text-[var(--cc-primary)]">
                Prefilled from Suggestion #{prefillSuggestionId}.
              </span>
            )}
          </p>
        </div>
      </div>

      {/* Builder Mode Selector */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {MODE_TABS.map((tab) => {
          const active = mode === tab.id;
          const Icon =
            tab.id === 'weather'
              ? CloudRain
              : tab.id === 'economics'
                ? Landmark
                : tab.id === 'fixture'
                  ? Trophy
                  : tab.id === 'event'
                    ? Layers
                    : Sliders;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => startFreshDraft(tab.id)}
              className={`p-3 rounded-[8px] border text-left cursor-pointer cc-transition ${
                active
                  ? 'border-[var(--cc-primary)] bg-[var(--cc-accent-bg)]'
                  : 'border-[var(--cc-border)] bg-[var(--cc-surface)] hover:bg-[var(--cc-surface-subtle)]'
              }`}
            >
              <div className="flex items-center gap-1.5">
                <Icon
                  className={`w-3.5 h-3.5 shrink-0 ${
                    active ? 'text-[var(--cc-primary)]' : 'text-[var(--cc-subtle)]'
                  }`}
                />
                <span
                  className={`text-[12px] font-semibold truncate ${
                    active ? 'text-[var(--cc-ink)]' : 'text-[var(--cc-muted)]'
                  }`}
                >
                  {tab.label}
                </span>
              </div>
              <div className="text-[11px] text-[var(--cc-subtle)] mt-0.5 truncate">{tab.hint}</div>
            </button>
          );
        })}
      </div>

      {error && (
        <div className="px-4 py-3 cc-banner-error text-[12px] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2 min-w-0">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
          {errorIsDuplicate && (
            <button
              type="button"
              onClick={() => onNavigate('/control/markets')}
              className="cc-btn-secondary h-7 px-2.5 text-[11px] cursor-pointer shrink-0 inline-flex items-center gap-1"
            >
              View All markets
              <ExternalLink className="w-3 h-3" />
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* LEFT COLUMN (7/12): RECEIPT CARD (AFTER SUBMIT) OR STRUCTURED WORKSPACE */}
        <div className="lg:col-span-7 space-y-4">
          {result ? (
            <section className="cc-card p-6 space-y-5" data-testid="market-creation-receipt">
              <div className="flex items-start gap-3">
                <div
                  className={`w-10 h-10 rounded-[10px] flex items-center justify-center shrink-0 border ${
                    result.outcome === 'duplicate_only'
                      ? 'bg-[var(--cc-warning-bg)] border-[var(--cc-warning-border)] text-[var(--cc-warning)]'
                      : 'bg-[var(--cc-nominal-bg)] border-[var(--cc-nominal-border)] text-[var(--cc-nominal)]'
                  }`}
                >
                  {result.outcome === 'duplicate_only' ? (
                    <ShieldCheck className="w-5 h-5" />
                  ) : (
                    <CheckCircle2 className="w-5 h-5" />
                  )}
                </div>
                <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                          result.outcome === 'duplicate_only'
                            ? 'bg-[var(--cc-warning-bg)] border-[var(--cc-warning-border)] text-[var(--cc-warning)]'
                            : result.status === 'open'
                              ? 'bg-[var(--cc-nominal-bg)] border-[var(--cc-nominal-border)] text-[var(--cc-nominal)]'
                              : 'bg-[var(--cc-accent-bg)] border-[var(--cc-border)] text-[var(--cc-primary)]'
                        }`}
                      >
                        {result.outcome === 'duplicate_only'
                          ? 'Already Exists'
                          : result.status === 'open'
                            ? 'Opened Live'
                            : 'Saved as Draft'}
                      </span>
                      {result.eventId && (
                        <span className="cc-mono text-[11px] px-2 py-0.5 rounded-full border border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] text-[var(--cc-muted)]">
                          Event Group #{result.eventId}
                        </span>
                      )}
                      <span className="cc-mono text-[11px] text-[var(--cc-subtle)]">
                        {formatEpoch(result.createdAt)}
                      </span>
                    </div>
                    <h2 className="text-[17px] font-bold tracking-[-0.015em] text-[var(--cc-ink)]">
                      {result.title}
                    </h2>
                    <p className="text-[13px] text-[var(--cc-muted)] leading-relaxed">
                      {result.summary}
                    </p>
                  </div>
                </div>

              <div className="px-3.5 py-2.5 rounded-[8px] border border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] flex items-center gap-2 text-[12px] text-[var(--cc-muted)]">
                <Lock className="w-3.5 h-3.5 text-[var(--cc-primary)] shrink-0" />
                <span>
                  Form cleared and creation locked so this market cannot be submitted twice by mistake.
                </span>
              </div>

              {result.createdItems.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-[12px] font-semibold text-[var(--cc-ink)]">
                    Created contracts ({result.createdItems.length})
                  </h3>
                  <div className="rounded-[8px] border border-[var(--cc-border)] divide-y divide-[var(--cc-border)] overflow-hidden">
                    {result.createdItems.map((item) => (
                      <div
                        key={`created-${item.id}`}
                        className="px-3.5 py-2.5 bg-[var(--cc-surface)] flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex items-center gap-2.5">
                          <span className="cc-mono text-[11px] font-semibold text-[var(--cc-primary)] shrink-0">
                            #{item.id}
                          </span>
                          <span className="text-[12.5px] font-medium text-[var(--cc-ink)] truncate">
                            {item.label}
                          </span>
                          <span className="text-[10px] uppercase font-semibold px-1.5 py-0.5 rounded bg-[var(--cc-surface-subtle)] border border-[var(--cc-border)] text-[var(--cc-muted)] shrink-0">
                            {item.status}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onNavigate(`/control/markets/${item.id}`)}
                          className="cc-btn-secondary h-7 px-2.5 text-[11px] inline-flex items-center gap-1 cursor-pointer shrink-0"
                        >
                          Open
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {result.skippedItems.length > 0 && (
                <div className="space-y-2">
                  <h3 className="text-[12px] font-semibold text-[var(--cc-ink)]">
                    Skipped duplicates ({result.skippedItems.length})
                  </h3>
                  <div className="rounded-[8px] border border-[var(--cc-warning-border)] divide-y divide-[var(--cc-border)] overflow-hidden">
                    {result.skippedItems.map((item, idx) => (
                      <div
                        key={`skipped-${item.id}-${idx}`}
                        className="px-3.5 py-2.5 bg-[var(--cc-warning-bg)] flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <div className="text-[12.5px] font-medium text-[var(--cc-ink)] truncate">
                            {item.label}
                          </div>
                          <div className="text-[11px] text-[var(--cc-muted)] truncate">
                            {item.reason}
                          </div>
                        </div>
                        {item.id > 0 && (
                          <button
                            type="button"
                            onClick={() => onNavigate(`/control/markets/${item.id}`)}
                            className="cc-btn-secondary h-7 px-2.5 text-[11px] inline-flex items-center gap-1 cursor-pointer shrink-0"
                          >
                            Open existing #{item.id}
                            <ExternalLink className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="pt-3 border-t border-[var(--cc-border)] flex flex-wrap items-center gap-2.5">
                {result.createdItems[0] ? (
                  <button
                    type="button"
                    onClick={() => onNavigate(`/control/markets/${result.createdItems[0].id}`)}
                    className="cc-btn-primary h-9 px-4 text-[12.5px] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    Open Market #{result.createdItems[0].id}
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                ) : result.skippedItems[0] && result.skippedItems[0].id > 0 ? (
                  <button
                    type="button"
                    onClick={() => onNavigate(`/control/markets/${result.skippedItems[0].id}`)}
                    className="cc-btn-primary h-9 px-4 text-[12.5px] inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    Open existing #{result.skippedItems[0].id}
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => onNavigate('/control/markets/events')}
                  className="cc-btn-secondary h-9 px-3.5 text-[12.5px] cursor-pointer"
                >
                  Open Event Catalogue
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('/control/markets')}
                  className="cc-btn-secondary h-9 px-3.5 text-[12.5px] cursor-pointer"
                >
                  View All markets
                </button>
                <button
                  type="button"
                  onClick={() => startFreshDraft()}
                  className="cc-btn-secondary h-9 px-3.5 text-[12.5px] inline-flex items-center gap-1.5 cursor-pointer ml-auto"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create another market
                </button>
              </div>
            </section>
          ) : (
            <>
          {mode === 'weather' && (
            <section className="cc-card p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-[14px] font-semibold text-[var(--cc-ink)]">
                    Weather Station &amp; Flexible Date Window
                  </h2>
                  <p className="text-[11px] text-[var(--cc-muted)]">
                    Supports daily, weekly, monthly, and custom windows across 6 Rwanda stations. Settles via Open-Meteo Archive / Meteo Rwanda.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadWeatherCapabilities(true)}
                  disabled={wCapLoading || wCap?.resolved_window.window_kind === 'scheduled_outlook'}
                  className="cc-btn-secondary h-8 px-2.5 text-[11px] inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0"
                >
                  <RefreshCw className={`w-3 h-3 ${wCapLoading ? 'animate-spin' : ''}`} />
                  Fetch live forecast
                </button>
              </div>

              {wCapError && <div className="p-2.5 cc-banner-error text-[12px]">{wCapError}</div>}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                    Station
                  </label>
                  <select
                    value={wStation}
                    onChange={(e) => setWStation(e.target.value)}
                    className="w-full h-9 px-2.5 cc-input text-[12px]"
                  >
                    {(wCap?.stations ?? [
                      { key: 'kigali', short_name: 'Kigali', name: 'Kigali (Kanombe)', latitude: -1.9686, longitude: 30.1395 },
                      { key: 'huye', short_name: 'Huye', name: 'Huye (Southern)', latitude: -2.5967, longitude: 29.7394 },
                      { key: 'musanze', short_name: 'Musanze', name: 'Musanze (Northern)', latitude: -1.4998, longitude: 29.635 },
                      { key: 'rubavu', short_name: 'Rubavu', name: 'Rubavu / Gisenyi', latitude: -1.6771, longitude: 29.2564 },
                      { key: 'nyagatare', short_name: 'Nyagatare', name: 'Nyagatare (Eastern)', latitude: -1.2981, longitude: 30.3264 },
                      { key: 'rusizi', short_name: 'Rusizi', name: 'Rusizi / Kamembe', latitude: -2.4828, longitude: 28.9075 },
                    ]).map((st) => (
                      <option key={st.key} value={st.key}>
                        {st.name} ({st.latitude.toFixed(2)}, {st.longitude.toFixed(2)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                    Weather Variable
                  </label>
                  <select
                    value={wVariable}
                    onChange={(e) => setWVariable(e.target.value)}
                    className="w-full h-9 px-2.5 cc-input text-[12px]"
                  >
                    {(wCap?.variables ?? [
                      { key: 'rain', label_en: 'Total rainfall', unit: 'mm', aggregation: 'SUM' },
                      { key: 'tmax', label_en: 'Maximum temperature', unit: '°C', aggregation: 'MAX' },
                      { key: 'tmin', label_en: 'Minimum temperature', unit: '°C', aggregation: 'MIN' },
                      { key: 'wind', label_en: 'Maximum wind gust/speed', unit: 'km/h', aggregation: 'MAX' },
                    ]).map((vr) => (
                      <option key={vr.key} value={vr.key}>
                        {vr.label_en} ({vr.unit})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Date presets */}
              <div>
                <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1.5">
                  Date Preset
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { key: 'today', label: 'Today' },
                    { key: 'tomorrow', label: 'Tomorrow' },
                    { key: 'date', label: 'Specific date' },
                    { key: 'next_7_days', label: 'Next 7 days' },
                    { key: 'month', label: 'Calendar month' },
                    { key: 'range', label: 'Custom range' },
                  ].map((p) => (
                    <button
                      key={p.key}
                      type="button"
                      onClick={() => setWPreset(p.key as typeof wPreset)}
                      className={`h-7 px-2.5 rounded-[6px] text-[11px] cursor-pointer cc-transition ${
                        wPreset === p.key ? 'cc-tab-active' : 'cc-btn-secondary'
                      }`}
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>

              {wPreset === 'date' && (
                <div className="max-w-[220px]">
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                    Date (YYYY-MM-DD, Kigali)
                  </label>
                  <input
                    type="date"
                    value={wDate}
                    onChange={(e) => setWDate(e.target.value)}
                    className="w-full h-9 px-2.5 cc-input text-[12px] cc-mono"
                  />
                </div>
              )}

              {wPreset === 'month' && (
                <div className="max-w-[220px]">
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                    Calendar month (YYYY-MM)
                  </label>
                  <input
                    type="month"
                    value={wMonth}
                    onChange={(e) => setWMonth(e.target.value)}
                    className="w-full h-9 px-2.5 cc-input text-[12px] cc-mono"
                  />
                </div>
              )}

              {wPreset === 'range' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                      Start date (Kigali)
                    </label>
                    <input
                      type="date"
                      value={wStartDate}
                      onChange={(e) => setWStartDate(e.target.value)}
                      className="w-full h-9 px-2.5 cc-input text-[12px] cc-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                      End date (Kigali)
                    </label>
                    <input
                      type="date"
                      value={wEndDate}
                      onChange={(e) => setWEndDate(e.target.value)}
                      className="w-full h-9 px-2.5 cc-input text-[12px] cc-mono"
                    />
                  </div>
                </div>
              )}

              {/* Horizon & Forecast/Observation Status Strip */}
              {wCap?.resolved_window && (
                <div
                  className={`p-3 rounded-[6px] text-[12px] space-y-1 ${
                    wCap.resolved_window.window_kind === 'forecast_window' ||
                    wCap.resolved_window.window_kind === 'live_forecast'
                      ? 'cc-banner-ok'
                      : wCap.resolved_window.window_kind === 'scheduled_outlook'
                        ? 'cc-banner-info'
                        : 'cc-banner-warn'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 font-semibold">
                    <span>
                      Window: {wCap.resolved_window.start_date} → {wCap.resolved_window.end_date} (
                      {wCap.resolved_window.span_days ?? wCap.resolved_window.days ?? '?'}d)
                    </span>
                    <span className="cc-mono text-[11px]">
                      {wCap.resolved_window.window_kind === 'forecast_window' ||
                      wCap.resolved_window.window_kind === 'live_forecast'
                        ? 'Live Forecast Eligible (<= 16d)'
                        : wCap.resolved_window.window_kind === 'scheduled_outlook'
                          ? 'Scheduled Post-16d Outlook'
                          : 'Historical Observation Window'}
                    </span>
                  </div>
                  <div className="text-[11px] opacity-90">{wCap.resolved_window.note}</div>
                  {wCap.latest_observation && (
                    <div className="text-[11px] pt-1 border-t border-current/15 cc-mono">
                      Latest archived observation: {wCap.latest_observation.period} = {String(wCap.latest_observation.value)} {wCap.latest_observation.unit ?? ''}
                    </div>
                  )}
                  {wForecastPreview?.requested && (
                    <div className="text-[11px] pt-1 border-t border-current/15 cc-mono font-semibold">
                      {wForecastPreview.available
                        ? `Live Open-Meteo preview: ${wForecastPreview.aggregate_value ?? '—'} ${wForecastPreview.unit ?? ''} (${wForecastPreview.api_mode})`
                        : wForecastPreview.reason}
                    </div>
                  )}
                </div>
              )}

              {/* Contract Structure: Buckets vs Thresholds */}
              <div className="pt-3 border-t border-[var(--cc-border)] space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setWStructure('buckets')}
                    className={`p-2.5 rounded-[6px] border text-left cursor-pointer ${
                      wStructure === 'buckets'
                        ? 'border-[var(--cc-primary)] bg-[var(--cc-accent-bg)]'
                        : 'border-[var(--cc-border)]'
                    }`}
                  >
                    <div className="text-[12px] font-semibold text-[var(--cc-ink)]">Mutually-exclusive buckets</div>
                    <div className="text-[11px] text-[var(--cc-muted)]">Kalshi-style range partitions (e.g. Under 10 / 10–30 / 30+)</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setWStructure('thresholds')}
                    className={`p-2.5 rounded-[6px] border text-left cursor-pointer ${
                      wStructure === 'thresholds'
                        ? 'border-[var(--cc-primary)] bg-[var(--cc-accent-bg)]'
                        : 'border-[var(--cc-border)]'
                    }`}
                  >
                    <div className="text-[12px] font-semibold text-[var(--cc-ink)]">Threshold ladder</div>
                    <div className="text-[11px] text-[var(--cc-muted)]">Cumulative &gt;= / &lt;= lines grouped under one event</div>
                  </button>
                </div>

                {wStructure === 'buckets' ? (
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                      Ascending bucket cutoffs ({wCap?.variable.unit ?? 'mm'}, comma-separated)
                    </label>
                    <input
                      type="text"
                      value={wBucketEdgesRaw}
                      onChange={(e) => setWBucketEdgesRaw(e.target.value)}
                      placeholder="10, 30"
                      className="w-full h-9 px-3 cc-input cc-mono text-[13px]"
                    />
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                        Comparison
                      </label>
                      <select
                        value={wComparison}
                        onChange={(e) => setWComparison(e.target.value as typeof wComparison)}
                        className="w-full h-9 px-2.5 cc-input text-[12px]"
                      >
                        <option value=">=">&gt;= (At least)</option>
                        <option value=">">&gt; (Above)</option>
                        <option value="<=">&lt;= (At most)</option>
                        <option value="<">&lt; (Below)</option>
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                        Thresholds ({wCap?.variable.unit ?? 'mm'}, comma-separated)
                      </label>
                      <input
                        type="text"
                        value={wThresholdsRaw}
                        onChange={(e) => setWThresholdsRaw(e.target.value)}
                        placeholder="10, 25, 50"
                        className="w-full h-9 px-3 cc-input cc-mono text-[13px]"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                    Event group title override (optional)
                  </label>
                  <input
                    type="text"
                    value={wGroupTitle}
                    onChange={(e) => setWGroupTitle(e.target.value)}
                    placeholder={
                      wCap
                        ? `${wCap.station.short_name} ${wCap.variable.label_en} — ${wCap.resolved_window.period}`
                        : 'Auto-generated from station, variable & window'
                    }
                    className="w-full h-9 px-3 cc-input text-[12px]"
                  />
                </div>

                <label className="inline-flex items-center gap-2 text-[12px] text-[var(--cc-muted)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={wCustomTimes}
                    onChange={(e) => setWCustomTimes(e.target.checked)}
                  />
                  Override default schedule timestamps
                </label>

                {wCustomTimes && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">Opens at</label>
                      <input
                        type="datetime-local"
                        value={wOpensAt}
                        onChange={(e) => setWOpensAt(e.target.value)}
                        className="w-full h-9 px-2 cc-input cc-mono text-[11px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">Closes at</label>
                      <input
                        type="datetime-local"
                        value={wClosesAt}
                        onChange={(e) => setWClosesAt(e.target.value)}
                        className="w-full h-9 px-2 cc-input cc-mono text-[11px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">Archive settlement</label>
                      <input
                        type="datetime-local"
                        value={wExpectedPub}
                        onChange={(e) => setWExpectedPub(e.target.value)}
                        className="w-full h-9 px-2 cc-input cc-mono text-[11px]"
                      />
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--cc-border)]">
                  <div className="flex items-center gap-3 text-[12px]">
                    <span className="font-semibold text-[var(--cc-ink)]">Initial status:</span>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--cc-muted)]">
                      <input type="radio" checked={wStatus === 'draft'} onChange={() => setWStatus('draft')} />
                      Draft
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--cc-muted)]">
                      <input type="radio" checked={wStatus === 'open'} onChange={() => setWStatus('open')} />
                      Open immediately (Play mode)
                    </label>
                  </div>
                  <label className="inline-flex items-center gap-2 text-[12px] text-[var(--cc-muted)] cursor-pointer">
                    <input type="checkbox" checked={wRealMoney} onChange={(e) => setWRealMoney(e.target.checked)} />
                    Real-money eligible
                  </label>
                </div>
              </div>
            </section>
          )}

          {mode === 'economics' && (
            <section className="cc-card p-5 space-y-4">
              <div>
                <h2 className="text-[14px] font-semibold text-[var(--cc-ink)]">
                  Economic Indicator &amp; Release Schedule
                </h2>
                <p className="text-[11px] text-[var(--cc-muted)]">
                  Explicitly separates Reporting Period, Market Close, and Expected Official Publication. Uses official stored observations as baseline context only.
                </p>
              </div>

              {eCapError && <div className="p-2.5 cc-banner-error text-[12px]">{eCapError}</div>}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                    Official Indicator
                  </label>
                  <select
                    value={eIndicator}
                    onChange={(e) => {
                      setEIndicator(e.target.value as typeof eIndicator);
                      setEPeriod('');
                    }}
                    className="w-full h-9 px-2.5 cc-input text-[12px]"
                  >
                    {(eCap?.indicators ?? [
                      { key: 'nisr_cpi_yoy', label_en: 'Rwanda Urban CPI YoY inflation', unit: '%' },
                      { key: 'nisr_cpi_mom', label_en: 'Rwanda Urban CPI MoM inflation', unit: '%' },
                      { key: 'bnr_cbr', label_en: 'BNR Central Bank Rate (CBR)', unit: '%' },
                      { key: 'bnr_fx', label_en: 'BNR official average USD/RWF', unit: 'RWF' },
                      { key: 'wb_cpi_yoy', label_en: 'World Bank Rwanda annual CPI', unit: '%' },
                    ]).map((ind) => (
                      <option key={ind.key} value={ind.key}>
                        {ind.label_en} ({ind.unit})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                    Reporting Period / Decision Date
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      type="text"
                      value={ePeriod}
                      onChange={(e) => setEPeriod(e.target.value)}
                      placeholder="e.g. 2027-01 or 2027-02-15"
                      className="flex-1 h-9 px-3 cc-input cc-mono text-[12px]"
                    />
                    <button
                      type="button"
                      onClick={() => void loadEconomicsCapabilities()}
                      disabled={eCapLoading}
                      className="cc-btn-secondary h-9 px-2.5 text-[11px] cursor-pointer"
                    >
                      Recalc dates
                    </button>
                  </div>
                </div>
              </div>

              {eCap?.selected_indicator && (
                <div className="p-3 rounded-[6px] cc-card-subtle text-[12px] space-y-1">
                  <div className="font-semibold text-[var(--cc-ink)]">
                    {eCap.selected_indicator.attribution}
                  </div>
                  <div className="text-[11px] text-[var(--cc-muted)]">
                    {eCap.selected_indicator.note}
                  </div>
                  {eCap.selected_indicator.latest_observation ? (
                    <div className="text-[11px] pt-1 text-[var(--cc-info)] cc-mono">
                      Latest imported print: {eCap.selected_indicator.latest_observation.period} ={' '}
                      {String(eCap.selected_indicator.latest_observation.value)} {eCap.selected_indicator.latest_observation.unit ?? ''}
                    </div>
                  ) : (
                    <div className="text-[11px] pt-1 text-[var(--cc-subtle)]">
                      No stored observation imported yet for {eCap.selected_indicator.series_code}.
                    </div>
                  )}
                </div>
              )}

              {/* Separated Schedule Timestamps */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[var(--cc-border)]">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                    Market opens at
                  </label>
                  <input
                    type="datetime-local"
                    value={eOpensAt}
                    onChange={(e) => setEOpensAt(e.target.value)}
                    className="w-full h-9 px-2 cc-input cc-mono text-[11px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                    Trading closes at *
                  </label>
                  <input
                    type="datetime-local"
                    value={eClosesAt}
                    onChange={(e) => setEClosesAt(e.target.value)}
                    className="w-full h-9 px-2 cc-input cc-mono text-[11px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                    Expected official publication *
                  </label>
                  <input
                    type="datetime-local"
                    value={eExpectedPub}
                    onChange={(e) => setEExpectedPub(e.target.value)}
                    className="w-full h-9 px-2 cc-input cc-mono text-[11px]"
                  />
                </div>
              </div>

              {/* Contract Structure */}
              <div className="pt-3 border-t border-[var(--cc-border)] space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setEStructure('buckets')}
                    className={`p-2.5 rounded-[6px] border text-left cursor-pointer ${
                      eStructure === 'buckets'
                        ? 'border-[var(--cc-primary)] bg-[var(--cc-accent-bg)]'
                        : 'border-[var(--cc-border)]'
                    }`}
                  >
                    <div className="text-[12px] font-semibold text-[var(--cc-ink)]">Mutually-exclusive buckets</div>
                    <div className="text-[11px] text-[var(--cc-muted)]">Interval partitions</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEStructure('thresholds')}
                    className={`p-2.5 rounded-[6px] border text-left cursor-pointer ${
                      eStructure === 'thresholds'
                        ? 'border-[var(--cc-primary)] bg-[var(--cc-accent-bg)]'
                        : 'border-[var(--cc-border)]'
                    }`}
                  >
                    <div className="text-[12px] font-semibold text-[var(--cc-ink)]">Threshold ladder</div>
                    <div className="text-[11px] text-[var(--cc-muted)]">Above / at least lines</div>
                  </button>
                  <button
                    type="button"
                    disabled={!eCap?.selected_indicator.supports_mpc}
                    onClick={() => setEStructure('mpc_decision')}
                    className={`p-2.5 rounded-[6px] border text-left disabled:opacity-45 cursor-pointer ${
                      eStructure === 'mpc_decision'
                        ? 'border-[var(--cc-primary)] bg-[var(--cc-accent-bg)]'
                        : 'border-[var(--cc-border)]'
                    }`}
                  >
                    <div className="text-[12px] font-semibold text-[var(--cc-ink)]">MPC Cut / Hold / Hike</div>
                    <div className="text-[11px] text-[var(--cc-muted)]">BNR CBR 3-way decision</div>
                  </button>
                </div>

                {eStructure === 'mpc_decision' ? (
                  <div className="max-w-[260px]">
                    <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                      Current baseline CBR (%) *
                    </label>
                    <input
                      type="number"
                      step="0.25"
                      value={eBaselineRate}
                      onChange={(e) => setEBaselineRate(e.target.value)}
                      className="w-full h-9 px-3 cc-input cc-mono text-[13px]"
                    />
                  </div>
                ) : eStructure === 'buckets' ? (
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                      Ascending bucket cutoffs ({eCap?.selected_indicator.unit ?? '%'}, comma-separated)
                    </label>
                    <input
                      type="text"
                      value={eBucketEdgesRaw}
                      onChange={(e) => setEBucketEdgesRaw(e.target.value)}
                      className="w-full h-9 px-3 cc-input cc-mono text-[13px]"
                    />
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">Comparison</label>
                      <select
                        value={eComparison}
                        onChange={(e) => setEComparison(e.target.value as typeof eComparison)}
                        className="w-full h-9 px-2.5 cc-input text-[12px]"
                      >
                        <option value=">=">&gt;= (At least)</option>
                        <option value=">">&gt; (Above)</option>
                        <option value="<=">&lt;= (At most)</option>
                        <option value="<">&lt; (Below)</option>
                      </select>
                    </div>
                    <div className="sm:col-span-3">
                      <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                        Thresholds ({eCap?.selected_indicator.unit ?? '%'}, comma-separated)
                      </label>
                      <input
                        type="text"
                        value={eThresholdsRaw}
                        onChange={(e) => setEThresholdsRaw(e.target.value)}
                        className="w-full h-9 px-3 cc-input cc-mono text-[13px]"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                    Event group title override (optional)
                  </label>
                  <input
                    type="text"
                    value={eGroupTitle}
                    onChange={(e) => setEGroupTitle(e.target.value)}
                    placeholder={
                      eCap?.selected_indicator
                        ? `${eCap.selected_indicator.label_en} — ${ePeriod || eCap.resolved_schedule.period}`
                        : 'Auto-generated from indicator & reporting period'
                    }
                    className="w-full h-9 px-3 cc-input text-[12px]"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--cc-border)]">
                  <div className="flex items-center gap-3 text-[12px]">
                    <span className="font-semibold text-[var(--cc-ink)]">Initial status:</span>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--cc-muted)]">
                      <input type="radio" checked={eStatus === 'draft'} onChange={() => setEStatus('draft')} />
                      Draft
                    </label>
                    <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--cc-muted)]">
                      <input type="radio" checked={eStatus === 'open'} onChange={() => setEStatus('open')} />
                      Open immediately (Play mode)
                    </label>
                  </div>
                  <label className="inline-flex items-center gap-2 text-[12px] text-[var(--cc-muted)] cursor-pointer">
                    <input type="checkbox" checked={eRealMoney} onChange={(e) => setERealMoney(e.target.checked)} />
                    Real-money eligible
                  </label>
                </div>
              </div>
            </section>
          )}

          {mode === 'fixture' && (
            <section className="cc-card p-5 space-y-4">
              <div>
                <h2 className="text-[14px] font-semibold text-[var(--cc-ink)]">
                  Sports Fixture Contract Generator
                </h2>
                <p className="text-[11px] text-[var(--cc-muted)]">
                  Generates canonical Event-linked 3-way (Rwanda Premier League 90m) or 2-way (NBA moneyline) contracts without duplicating cards.
                </p>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                  Filter imported fixtures ({filteredFixtures.length})
                </label>
                <input
                  type="text"
                  value={fSearch}
                  onChange={(e) => setFSearch(e.target.value)}
                  placeholder="Search team, NBA, Rwanda Premier League, or external ID..."
                  className="w-full h-9 px-3 cc-input text-[12px] mb-2"
                />
                <select
                  value={fFixtureId}
                  onChange={(e) => setFFixtureId(e.target.value)}
                  className="w-full h-9 px-2.5 cc-input text-[12px]"
                >
                  {filteredFixtures.length === 0 ? (
                    <option value="">No fixtures imported — run RPL or NBA sync first</option>
                  ) : (
                    filteredFixtures.map((fx) => (
                      <option key={fx.entity_id} value={fx.entity_id}>
                        [{fx.competition}] {fx.title} ({fx.eligibility_status})
                      </option>
                    ))
                  )}
                </select>
              </div>

              {selectedFixture && (
                <div className="p-3 rounded-[6px] cc-card-subtle text-[12px] space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[var(--cc-ink)] flex items-center gap-1.5">
                      <Calendar className="w-3.5 h-3.5 text-[var(--cc-subtle)]" />
                      {selectedFixture.title}
                    </span>
                    <span className="cc-mono text-[11px] text-[var(--cc-subtle)]">{selectedFixture.external_id}</span>
                  </div>
                  <div className="text-[11px] text-[var(--cc-muted)]">
                    Kickoff: {selectedFixture.start_time ? formatEpoch(selectedFixture.start_time) : 'Missing schedule'} · Existing linked markets: {selectedFixture.market_count}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                    Template
                  </label>
                  <select
                    value={fTemplateKey}
                    onChange={(e) => setFTemplateKey(e.target.value)}
                    className="w-full h-9 px-2.5 cc-input text-[12px]"
                  >
                    {fixtureTemplates.map((t) => (
                      <option key={t.template_key} value={t.template_key}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                    Creation mode
                  </label>
                  <select
                    value={fCreationMode}
                    onChange={(e) => setFCreationMode(e.target.value as 'draft' | 'auto')}
                    className="w-full h-9 px-2.5 cc-input text-[12px]"
                  >
                    <option value="draft">Drafts for review</option>
                    <option value="auto">Auto-create &amp; open (Play mode)</option>
                  </select>
                </div>
              </div>

              <label className="inline-flex items-center gap-2 text-[12px] text-[var(--cc-muted)] cursor-pointer">
                <input type="checkbox" checked={fRealMoney} onChange={(e) => setFRealMoney(e.target.checked)} />
                Eligible for real-money trading
              </label>
            </section>
          )}

          {mode === 'event' && (
            <section className="cc-card p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[14px] font-semibold text-[var(--cc-ink)]">
                    Multi-Outcome Event Group Builder
                  </h2>
                  <p className="text-[11px] text-[var(--cc-muted)]">
                    Create a grouped event + multiple linked binary contracts with localized short labels in one atomic step.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={autoFillMultiOutcomeContracts}
                  className="cc-btn-secondary h-7 px-2.5 text-[11px] cursor-pointer"
                >
                  Auto-fill titles &amp; rules
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                    Target Event Group
                  </label>
                  <select
                    value={mAttachEventId}
                    onChange={(e) => setMAttachEventId(e.target.value)}
                    className="w-full h-9 px-2.5 cc-input text-[12px]"
                  >
                    <option value="">+ Create new Event Group</option>
                    {events.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        #{ev.id} — {ev.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                    Category
                  </label>
                  <select
                    value={mCategory}
                    disabled={Boolean(mAttachEventId)}
                    onChange={(e) => setMCategory(e.target.value)}
                    className="w-full h-9 px-2.5 cc-input text-[12px]"
                  >
                    {EXCHANGE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                    Official source *
                  </label>
                  <input
                    type="text"
                    required
                    value={mSource}
                    onChange={(e) => setMSource(e.target.value)}
                    placeholder="e.g. RDB, FERWAFA, CMA"
                    className="w-full h-9 px-3 cc-input text-[12px]"
                  />
                </div>
              </div>

              {!mAttachEventId && (
                <div className="space-y-3 pt-2 border-t border-[var(--cc-border)]">
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                      Event Title (English) *
                    </label>
                    <input
                      type="text"
                      required
                      minLength={5}
                      value={mEventTitleEn}
                      onChange={(e) => setMEventTitleEn(e.target.value)}
                      placeholder="Who will win the 2027 Kigali International Peace Marathon?"
                      className="w-full h-9 px-3 cc-input text-[12px]"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                        Event Title (RW)
                      </label>
                      <input
                        type="text"
                        value={mEventTitleRw}
                        onChange={(e) => setMEventTitleRw(e.target.value)}
                        className="w-full h-9 px-3 cc-input text-[12px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                        Event Title (FR)
                      </label>
                      <input
                        type="text"
                        value={mEventTitleFr}
                        onChange={(e) => setMEventTitleFr(e.target.value)}
                        className="w-full h-9 px-3 cc-input text-[12px]"
                      />
                    </div>
                  </div>
                  <label className="inline-flex items-center gap-2 text-[12px] text-[var(--cc-muted)] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={mMutuallyExclusive}
                      onChange={(e) => setMMutuallyExclusive(e.target.checked)}
                    />
                    Mutually exclusive outcomes (only one outcome settles YES)
                  </label>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-2 border-t border-[var(--cc-border)]">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">Opens at</label>
                  <input
                    type="datetime-local"
                    value={mOpensAt}
                    onChange={(e) => setMOpensAt(e.target.value)}
                    className="w-full h-9 px-2 cc-input cc-mono text-[11px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">Closes at *</label>
                  <input
                    type="datetime-local"
                    required
                    value={mClosesAt}
                    onChange={(e) => setMClosesAt(e.target.value)}
                    className="w-full h-9 px-2 cc-input cc-mono text-[11px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">Expected pub.</label>
                  <input
                    type="datetime-local"
                    value={mExpectedPub}
                    onChange={(e) => setMExpectedPub(e.target.value)}
                    className="w-full h-9 px-2 cc-input cc-mono text-[11px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">Latest det.</label>
                  <input
                    type="datetime-local"
                    value={mLatestDet}
                    onChange={(e) => setMLatestDet(e.target.value)}
                    className="w-full h-9 px-2 cc-input cc-mono text-[11px]"
                  />
                </div>
              </div>

              {/* Dynamic Outcomes List */}
              <div className="space-y-3 pt-2 border-t border-[var(--cc-border)]">
                <div className="flex items-center justify-between">
                  <span className="text-[12px] font-semibold text-[var(--cc-ink)]">
                    Outcome Contracts ({mOutcomes.length})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setMOutcomes((prev) => [
                        ...prev,
                        {
                          id: `o-${Date.now()}`,
                          shortLabelEn: `Option ${String.fromCharCode(65 + prev.length)}`,
                          shortLabelRw: '',
                          shortLabelFr: '',
                          titleEn: '',
                          titleRw: '',
                          titleFr: '',
                          rulesEn: '',
                          rulesRw: '',
                          rulesFr: '',
                        },
                      ])
                    }
                    className="cc-btn-secondary h-7 px-2.5 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    Add outcome
                  </button>
                </div>

                {mOutcomes.map((row, idx) => (
                  <div key={row.id} className="p-3 rounded-[6px] border border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-[var(--cc-muted)] cc-mono">
                        Outcome #{idx + 1}
                      </span>
                      {mOutcomes.length > (mAttachEventId ? 1 : 2) && (
                        <button
                          type="button"
                          onClick={() => setMOutcomes((prev) => prev.filter((r) => r.id !== row.id))}
                          className="text-[11px] text-[var(--cc-critical)] hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" /> Remove
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <input
                        type="text"
                        required
                        placeholder="Short label EN * (shown on card)"
                        value={row.shortLabelEn}
                        onChange={(e) =>
                          setMOutcomes((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, shortLabelEn: e.target.value } : r))
                          )
                        }
                        className="h-8 px-2.5 cc-input text-[12px]"
                      />
                      <input
                        type="text"
                        placeholder="Short label RW"
                        value={row.shortLabelRw}
                        onChange={(e) =>
                          setMOutcomes((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, shortLabelRw: e.target.value } : r))
                          )
                        }
                        className="h-8 px-2.5 cc-input text-[12px]"
                      />
                      <input
                        type="text"
                        placeholder="Short label FR"
                        value={row.shortLabelFr}
                        onChange={(e) =>
                          setMOutcomes((prev) =>
                            prev.map((r) => (r.id === row.id ? { ...r, shortLabelFr: e.target.value } : r))
                          )
                        }
                        className="h-8 px-2.5 cc-input text-[12px]"
                      />
                    </div>
                    <input
                      type="text"
                      required
                      minLength={10}
                      placeholder="Full contract question (EN) *"
                      value={row.titleEn}
                      onChange={(e) =>
                        setMOutcomes((prev) =>
                          prev.map((r) => (r.id === row.id ? { ...r, titleEn: e.target.value } : r))
                        )
                      }
                      className="w-full h-8 px-2.5 cc-input text-[12px]"
                    />
                    <textarea
                      rows={2}
                      required
                      minLength={20}
                      placeholder="Resolution criteria (EN) *"
                      value={row.rulesEn}
                      onChange={(e) =>
                        setMOutcomes((prev) =>
                          prev.map((r) => (r.id === row.id ? { ...r, rulesEn: e.target.value } : r))
                        )
                      }
                      className="w-full p-2 cc-input text-[12px]"
                    />
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[var(--cc-border)]">
                <div className="flex items-center gap-3 text-[12px]">
                  <span className="font-semibold text-[var(--cc-ink)]">Initial status:</span>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--cc-muted)]">
                    <input type="radio" checked={mInitialStatus === 'draft'} onChange={() => setMInitialStatus('draft')} />
                    Draft
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--cc-muted)]">
                    <input type="radio" checked={mInitialStatus === 'open'} onChange={() => setMInitialStatus('open')} />
                    Open live (Play mode)
                  </label>
                </div>
                <label className="inline-flex items-center gap-2 text-[12px] text-[var(--cc-muted)] cursor-pointer">
                  <input type="checkbox" checked={mRealMoney} onChange={(e) => setMRealMoney(e.target.checked)} />
                  Real-money eligible
                </label>
              </div>
            </section>
          )}

          {mode === 'binary' && (
            <section className="cc-card p-5 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                    Category
                  </label>
                  <select
                    value={bCategory}
                    onChange={(e) => setBCategory(e.target.value)}
                    className="w-full h-9 px-2.5 cc-input text-[13px]"
                  >
                    {EXCHANGE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                    Official source *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    value={bSource}
                    onChange={(e) => setBSource(e.target.value)}
                    placeholder="e.g. NISR, BNR, FERWAFA"
                    className="w-full h-9 px-3 cc-input text-[13px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                    Event group (optional)
                  </label>
                  <select
                    value={bEventId}
                    onChange={(e) => setBEventId(e.target.value)}
                    className="w-full h-9 px-2.5 cc-input text-[13px]"
                  >
                    <option value="">Standalone contract</option>
                    {events
                      .filter((ev) => ev.category === bCategory)
                      .map((ev) => (
                        <option key={ev.id} value={ev.id}>
                          #{ev.id} — {ev.title}
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              <div className="space-y-3 pt-3 border-t border-[var(--cc-border)]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[var(--cc-ink)]">
                    Contract wording &amp; resolution rules
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (!bTitleRw) setBTitleRw(bTitleEn);
                      if (!bTitleFr) setBTitleFr(bTitleEn);
                      if (!bRulesRw) setBRulesRw(bRulesEn);
                      if (!bRulesFr) setBRulesFr(bRulesEn);
                    }}
                    className="text-[11px] font-semibold text-[var(--cc-primary)] hover:underline cursor-pointer"
                  >
                    Copy English into blank RW / FR fields
                  </button>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                    Title (English) *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={10}
                    maxLength={160}
                    value={bTitleEn}
                    onChange={(e) => setBTitleEn(e.target.value)}
                    placeholder="Will urban inflation for January 2027 exceed 7.0%?"
                    className="w-full h-9 px-3 cc-input text-[13px]"
                  />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                      Title (Kinyarwanda)
                    </label>
                    <input
                      type="text"
                      maxLength={160}
                      value={bTitleRw}
                      onChange={(e) => setBTitleRw(e.target.value)}
                      className="w-full h-9 px-3 cc-input text-[13px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                      Title (French)
                    </label>
                    <input
                      type="text"
                      maxLength={160}
                      value={bTitleFr}
                      onChange={(e) => setBTitleFr(e.target.value)}
                      className="w-full h-9 px-3 cc-input text-[13px]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                    Rules (English) *
                  </label>
                  <textarea
                    rows={3}
                    required
                    minLength={20}
                    value={bRulesEn}
                    onChange={(e) => setBRulesEn(e.target.value)}
                    placeholder="Resolves YES if the official first-published figure strictly exceeds 7.0%."
                    className="w-full p-2.5 cc-input text-[13px]"
                  />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                      Rules (Kinyarwanda)
                    </label>
                    <textarea
                      rows={2}
                      value={bRulesRw}
                      onChange={(e) => setBRulesRw(e.target.value)}
                      className="w-full p-2.5 cc-input text-[13px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                      Rules (French)
                    </label>
                    <textarea
                      rows={2}
                      value={bRulesFr}
                      onChange={(e) => setBRulesFr(e.target.value)}
                      className="w-full p-2.5 cc-input text-[13px]"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-[var(--cc-border)]">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">Opens at</label>
                  <input
                    type="datetime-local"
                    value={bOpensAt}
                    onChange={(e) => setBOpensAt(e.target.value)}
                    className="w-full h-9 px-2.5 cc-input text-[12px] cc-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">Closes at *</label>
                  <input
                    type="datetime-local"
                    required
                    value={bClosesAt}
                    onChange={(e) => setBClosesAt(e.target.value)}
                    className="w-full h-9 px-2.5 cc-input text-[12px] cc-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">Expected pub.</label>
                  <input
                    type="datetime-local"
                    value={bExpectedPub}
                    onChange={(e) => setBExpectedPub(e.target.value)}
                    className="w-full h-9 px-2.5 cc-input text-[12px] cc-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">Latest det.</label>
                  <input
                    type="datetime-local"
                    value={bLatestDet}
                    onChange={(e) => setBLatestDet(e.target.value)}
                    className="w-full h-9 px-2.5 cc-input text-[12px] cc-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-3 border-t border-[var(--cc-border)]">
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">Delay policy</label>
                  <input
                    type="text"
                    value={bDelayPolicy}
                    onChange={(e) => setBDelayPolicy(e.target.value)}
                    className="w-full h-9 px-3 cc-input text-[12px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">Revision policy</label>
                  <input
                    type="text"
                    value={bRevisionPolicy}
                    onChange={(e) => setBRevisionPolicy(e.target.value)}
                    className="w-full h-9 px-3 cc-input text-[12px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">Cancellation policy</label>
                  <input
                    type="text"
                    value={bCancelPolicy}
                    onChange={(e) => setBCancelPolicy(e.target.value)}
                    className="w-full h-9 px-3 cc-input text-[12px]"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 pt-2 text-[12px] text-[var(--cc-muted)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={bRealEligible}
                  onChange={(e) => setBRealEligible(e.target.checked)}
                />
                Eligible for real-money trading (when exchange mode permits)
              </label>
            </section>
          )}
            </>
          )}
        </div>

        {/* RIGHT COLUMN (5/12, STICKY): LIVE PUBLIC PREVIEW + READINESS */}
        <aside className="lg:col-span-5 space-y-4 lg:sticky lg:top-[76px]">
          {(() => {
            const activePreview = frozenPreview ?? preview;
            return (
              <div className="cc-card p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <Eye className="w-4 h-4 text-[var(--cc-primary)] shrink-0" />
                    <h2 className="text-[13px] font-bold text-[var(--cc-ink)] whitespace-nowrap">
                      {result ? 'Created Card Snapshot' : 'Live Public Preview'}
                    </h2>
                    {result && (
                      <span
                        className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full border shrink-0 ${
                          result.outcome === 'duplicate_only'
                            ? 'bg-[var(--cc-warning-bg)] border-[var(--cc-warning-border)] text-[var(--cc-warning)]'
                            : 'bg-[var(--cc-nominal-bg)] border-[var(--cc-nominal-border)] text-[var(--cc-nominal)]'
                        }`}
                      >
                        {result.outcome === 'duplicate_only' ? 'Already exists' : 'Created'}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <div className="flex items-center rounded-[6px] border border-[var(--cc-border)] p-0.5 text-[10px]">
                      {(['en', 'rw', 'fr'] as Locale[]).map((loc) => (
                        <button
                          key={loc}
                          type="button"
                          onClick={() => setPreviewLocale(loc)}
                          className={`px-1.5 py-0.5 rounded-[4px] uppercase font-bold cursor-pointer ${
                            previewLocale === loc ? 'bg-[var(--cc-primary)] text-[var(--cc-on-primary)]' : 'text-[var(--cc-muted)]'
                          }`}
                        >
                          {loc}
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewViewMode((m) => (m === 'prediction' ? 'trader' : 'prediction'))}
                      className="cc-btn-secondary h-6 px-2 text-[10px] cursor-pointer"
                    >
                      {previewViewMode === 'prediction' ? 'Prediction' : 'Trader'}
                    </button>
                  </div>
                </div>

                {/* Real Public MarketCard Preview */}
                <div className="cc-public-preview rounded-[12px]">
                  <MarketCard
                    state={activePreview.state}
                    market={activePreview.market}
                    event={activePreview.group?.event}
                    eventMarkets={activePreview.group?.markets}
                    eventGroup={activePreview.group}
                    locale={previewLocale}
                    viewMode={previewViewMode}
                    isWatched={false}
                    onToggleWatch={() => {}}
                    onOpenMarket={() => {}}
                    onQuickTrade={() => {}}
                  />
                </div>

                {/* Timeline & Attribution Preview */}
                <div className="p-3 rounded-[6px] cc-card-subtle text-[11px] space-y-1.5">
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--cc-subtle)]">Trading closes</span>
                    <span className="cc-mono font-medium text-[var(--cc-ink)]">{formatEpoch(activePreview.closesEpoch)}</span>
                  </div>
                  {activePreview.pubEpoch && (
                    <div className="flex justify-between gap-2">
                      <span className="text-[var(--cc-subtle)]">Expected publication</span>
                      <span className="cc-mono font-medium text-[var(--cc-ink)]">{formatEpoch(activePreview.pubEpoch)}</span>
                    </div>
                  )}
                  <div className="flex justify-between gap-2">
                    <span className="text-[var(--cc-subtle)]">Resolution source</span>
                    <span className="font-medium text-[var(--cc-ink)] text-right truncate max-w-[220px]">
                      {activePreview.attribution}
                    </span>
                  </div>
                  {activePreview.rulesSummary[0] && (
                    <div className="pt-1.5 border-t border-[var(--cc-border)] text-[var(--cc-muted)] leading-snug">
                      <span className="font-semibold text-[var(--cc-ink)]">{activePreview.rulesSummary[0].label}: </span>
                      {activePreview.rulesSummary[0].rules}
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Pre-flight readiness & Submit */}
          <div className="cc-card p-4 space-y-3">
            <h2 className="text-[13px] font-bold text-[var(--cc-ink)]">
              {result ? 'Creation locked' : 'Publish readiness'}
            </h2>
            {result ? (
              <div className="space-y-2 text-[12px]">
                <div className="flex items-center gap-2">
                  <ShieldCheck
                    className={`h-4 w-4 shrink-0 ${
                      result.outcome === 'duplicate_only'
                        ? 'text-[var(--cc-warning)]'
                        : 'text-[var(--cc-nominal)]'
                    }`}
                  />
                  <span className="text-[var(--cc-ink)] font-medium">
                    {result.outcome === 'duplicate_only'
                      ? 'Duplicate blocked — no new records created'
                      : `${result.createdItems.length} contract(s) saved (${result.status})`}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <Lock className="h-4 w-4 text-[var(--cc-muted)] shrink-0" />
                  <span className="text-[var(--cc-muted)]">
                    Form inputs cleared. Start a fresh draft to create another market.
                  </span>
                </div>
              </div>
            ) : (
              <div className="space-y-2 text-[12px]">
                {readinessChecks.map((item) => (
                  <div key={item.label} className="flex items-center gap-2">
                    {item.ok ? (
                      <CheckCircle2 className="h-4 w-4 text-[var(--cc-nominal)] shrink-0" />
                    ) : item.warn ? (
                      <AlertTriangle className="h-4 w-4 text-[var(--cc-warning)] shrink-0" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-[var(--cc-critical)] shrink-0" />
                    )}
                    <span className={item.ok ? 'text-[var(--cc-ink)] font-medium' : 'text-[var(--cc-muted)]'}>
                      {item.label}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="pt-2 border-t border-[var(--cc-border)] flex flex-col gap-2">
              <button
                type="submit"
                disabled={submitting || Boolean(result)}
                data-testid="market-builder-submit"
                className="w-full h-9 px-4 cc-btn-primary text-[13px] disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer cc-transition inline-flex items-center justify-center gap-1.5"
              >
                {submitting ? (
                  'Scheduling contracts…'
                ) : result ? (
                  <>
                    <Lock className="w-3.5 h-3.5" />
                    {result.outcome === 'duplicate_only'
                      ? 'Locked — Already Exists'
                      : 'Locked — Already Created'}
                  </>
                ) : mode === 'weather' ? (
                  `Schedule Weather ${wStatus === 'open' ? '& Open Live' : 'Drafts'}`
                ) : mode === 'economics' ? (
                  `Schedule Economic ${eStatus === 'open' ? '& Open Live' : 'Drafts'}`
                ) : mode === 'fixture' ? (
                  fCreationMode === 'auto'
                    ? 'Generate & Open Fixture Markets'
                    : 'Generate Fixture Drafts'
                ) : mode === 'event' ? (
                  `Create Multi-Outcome Event (${mOutcomes.length})`
                ) : (
                  'Create draft market'
                )}
              </button>
              {result && (
                <button
                  type="button"
                  onClick={() => startFreshDraft()}
                  data-testid="create-another-market"
                  className="w-full h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer inline-flex items-center justify-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create another market
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('/control/markets')}
                className="w-full h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
              >
                {result ? 'Back to All markets' : 'Cancel'}
              </button>
            </div>
          </div>
        </aside>
      </div>
    </form>
  );
}
