import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Activity,
  Building2,
  Check,
  ChevronRight,
  CloudRain,
  Coins,
  HelpCircle,
  Landmark,
  Search,
  Sparkles,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { useOptionalBackendBridge } from '../api/ExchangeServicesContext';
import { getAvailableCash, getBestAsk } from '../engine';
import { COMPANIES_MARKETS } from '../hubs/companiesData';
import { FINANCE_MARKETS } from '../hubs/financeData';
import { WEATHER_MARKETS } from '../hubs/weatherData';
import { formatMoney, formatNumber, formatVolumeContracts, translate, type Locale } from '../i18n';
import { LEAGUE_BY_ID, LEAGUE_MARKETS } from '../sports/leaguesData';
import { NBA_GAMES, NBA_TEAMS } from '../sports/nbaMockData';
import type { NbaComboLeg, NbaGame } from '../sports/nbaTypes';
import type { ExchangeState, Market, Side } from '../types';
import { ComboDiamondIcon } from './ComboLaunchButton';
import { getReceiptCopy, useOptionalFeedback } from './feedback';
import { NbaTeamBadge } from './nba/NbaTeamBadge';
import { SportsLogo } from './sports/SportsLogo';

interface ComboBuilderModalProps {
  open: boolean;
  onClose: () => void;
  state: ExchangeState;
  locale: Locale;
  comboLegs: NbaComboLeg[];
  backendNbaGames?: NbaGame[];
  onChangeComboLegs: (legs: NbaComboLeg[]) => void;
  onNotify?: (message: string) => void;
}

type BuilderCategoryId =
  | 'all'
  | 'nba'
  | 'football'
  | 'soccer'
  | 'hockey'
  | 'economy'
  | 'finance'
  | 'weather'
  | 'companies';

interface BuilderOutcomeRow {
  selectionId: string;
  marketKey: string; // distinct market identifier for dedupe
  backendMarketId?: string;
  eventTitle: string;
  outcomeLabel: string;
  teamCode?: string;
  logoSrc?: string;
  logoPad?: boolean;
  color: string;
  yesProb: number;
  noProb: number;
  subtitle: string;
  contractType: string;
  isLiveBackend: boolean;
  yesSide: Side; // usually 'yes'; for NBA away binary maps to 'no' on home market
  noSide: Side;  // usually 'no'; for NBA away binary maps to 'yes' on home market
}

interface BuilderEventCard {
  id: string;
  sectionId: Exclude<BuilderCategoryId, 'all'>;
  sectionLabel: string;
  title: string;
  meta: string;
  isLiveNow: boolean;
  isSampleData: boolean;
  volumeContracts: number;
  rows: BuilderOutcomeRow[];
}

const MAX_COMBO_LEGS = 8;
const PRESET_CONTRACTS = [10, 25, 50, 100];

const CATEGORY_TABS: Array<{
  id: BuilderCategoryId;
  label: string;
  icon: React.ElementType;
}> = [
  { id: 'all', label: 'All', icon: Sparkles },
  { id: 'nba', label: 'NBA', icon: Trophy },
  { id: 'football', label: 'Football', icon: Trophy },
  { id: 'soccer', label: 'Soccer', icon: Activity },
  { id: 'hockey', label: 'Hockey', icon: Activity },
  { id: 'economy', label: 'Economy', icon: Landmark },
  { id: 'finance', label: 'Finance', icon: Coins },
  { id: 'weather', label: 'Weather', icon: CloudRain },
  { id: 'companies', label: 'Companies', icon: Building2 },
];

function formatMultiplier(probPct: number): string {
  const p = Math.max(1, Math.min(99, probPct));
  const mult = 100 / p;
  return `${mult >= 10 ? mult.toFixed(1) : mult.toFixed(2)}x`;
}

export const ComboBuilderModal: React.FC<ComboBuilderModalProps> = ({
  open,
  onClose,
  state,
  locale,
  comboLegs,
  backendNbaGames = [],
  onChangeComboLegs,
  onNotify,
}) => {
  const bridge = useOptionalBackendBridge();
  const feedback = useOptionalFeedback();
  const isBackendMode = bridge?.services.core.kind === 'backend';
  const availableCash = useMemo(() => getAvailableCash(state), [state]);
  const feePerContract = state.feePerContract ?? 1;

  const [activeCategory, setActiveCategory] = useState<BuilderCategoryId>('all');
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedCards, setExpandedCards] = useState<Record<string, boolean>>({});
  const [helpOpen, setHelpOpen] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const [qtyStr, setQtyStr] = useState('10');
  const [tif, setTif] = useState<'gtc' | 'ioc' | 'fok'>('gtc');
  const [postOnly, setPostOnly] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const [serverQuote, setServerQuote] = useState<{
    total_cost: number;
    total_fee: number;
    max_payout: number;
  } | null>(null);
  const [recentCombos, setRecentCombos] = useState<Array<Record<string, unknown>>>([]);
  const [showRecent, setShowRecent] = useState(false);

  const catScrollRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);

  // Lock body scroll & handle Escape while modal is open
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (mobileDrawerOpen) setMobileDrawerOpen(false);
        else if (helpOpen) setHelpOpen(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose, mobileDrawerOpen, helpOpen]);

  useEffect(() => {
    if (searchOpen) {
      window.setTimeout(() => searchInputRef.current?.focus(), 40);
    }
  }, [searchOpen]);

  // Fetch recent combos when opened
  useEffect(() => {
    if (!open || !bridge?.services.core.listCombos || !state.user.signedIn) return;
    let active = true;
    void bridge.services.core.listCombos().then((res) => {
      if (active && res.ok && Array.isArray(res.data)) {
        setRecentCombos(res.data.slice(0, 6));
      }
    });
    return () => {
      active = false;
    };
  }, [open, bridge, state.user.signedIn]);

  // Build unified event cards catalog from REAL exchange markets + backend NBA games + honest sample hubs
  const eventCards = useMemo<BuilderEventCard[]>(() => {
    const cards: BuilderEventCard[] = [];

    // 1. Live Backend NBA games (never inject sample NBA games in backend mode)
    const nbaSource = isBackendMode
      ? backendNbaGames
      : backendNbaGames.length > 0
        ? backendNbaGames
        : NBA_GAMES.slice(0, 6);
    for (const g of nbaSource) {
      const away = NBA_TEAMS[g.awayTeam] ?? {
        code: g.awayTeam,
        shortName: g.awayTeam,
        primaryColor: '#475569',
      };
      const home = NBA_TEAMS[g.homeTeam] ?? {
        code: g.homeTeam,
        shortName: g.homeTeam,
        primaryColor: '#00875F',
      };
      const isLiveBackend = Boolean(g.backendMarketId);
      const marketKey = g.backendMarketId ? `be:${g.backendMarketId}` : `sample:nba:${g.id}`;
      const eventTitle = `${away.shortName} vs ${home.shortName}`;

      cards.push({
        id: `nba-${g.id}`,
        sectionId: 'nba',
        sectionLabel: 'NBA',
        title: eventTitle,
        meta: `${g.status === 'live' && g.livePeriod ? `${g.livePeriod} · ` : ''}${g.dateTimeLabel} · NBA`,
        isLiveNow: isLiveBackend && g.status === 'live',
        isSampleData: !isLiveBackend,
        volumeContracts: g.volumeContracts ?? 0,
        rows: [
          {
            selectionId: `${g.id}:${home.code}`,
            marketKey,
            backendMarketId: g.backendMarketId,
            eventTitle,
            outcomeLabel: home.shortName,
            teamCode: home.code,
            logoSrc: `/assets/sports/nba/${home.code}.png`,
            color: home.primaryColor,
            yesProb: Math.max(1, Math.min(99, g.homeProb)),
            noProb: Math.max(1, Math.min(99, 100 - g.homeProb)),
            subtitle: `${g.dateTimeLabel} · NBA`,
            contractType: 'moneyline',
            isLiveBackend,
            yesSide: 'yes',
            noSide: 'no',
          },
          {
            selectionId: `${g.id}:${away.code}`,
            marketKey,
            backendMarketId: g.backendMarketId,
            eventTitle,
            outcomeLabel: away.shortName,
            teamCode: away.code,
            logoSrc: `/assets/sports/nba/${away.code}.png`,
            color: away.primaryColor,
            yesProb: Math.max(1, Math.min(99, g.awayProb)),
            noProb: Math.max(1, Math.min(99, 100 - g.awayProb)),
            subtitle: `${g.dateTimeLabel} · NBA`,
            contractType: 'moneyline',
            isLiveBackend,
            // Away win = NO on the home binary market (matches Round 1 invariant!)
            yesSide: isLiveBackend ? 'no' : 'yes',
            noSide: isLiveBackend ? 'yes' : 'no',
          },
        ],
      });
    }

    // 2. Active Exchange Markets from state.markets (grouped by category)
    const openMarkets = state.markets.filter((m) => m.status === 'open');
    const grouped = new Map<string, Market[]>();
    for (const m of openMarkets) {
      const cat = m.category || 'Economy';
      const arr = grouped.get(cat) ?? [];
      arr.push(m);
      grouped.set(cat, arr);
    }

    for (const [cat, markets] of grouped.entries()) {
      const sectionId: Exclude<BuilderCategoryId, 'all'> =
        cat === 'Sports'
          ? 'soccer'
          : cat === 'Finance'
            ? 'finance'
            : cat === 'Weather & farming'
              ? 'weather'
              : cat === 'Companies'
                ? 'companies'
                : 'economy';

      for (const m of markets) {
        const yAsk = Math.max(1, Math.min(99, getBestAsk(state, m.id, 'yes')));
        const nAsk = Math.max(1, Math.min(99, getBestAsk(state, m.id, 'no')));
        const title = m.title[locale] || m.title.en;
        const canTradeLive = !isBackendMode || /^\d+$/.test(String(m.id));
        cards.push({
          id: `mkt-${m.id}`,
          sectionId,
          sectionLabel: cat,
          title,
          meta: `${m.source} · ${cat}`,
          isLiveNow: false,
          isSampleData: !canTradeLive,
          volumeContracts: m.volumeContracts ?? 0,
          rows: [
            {
              selectionId: `mkt:${m.id}`,
              marketKey: `mkt:${m.id}`,
              backendMarketId: canTradeLive ? String(m.id) : undefined,
              eventTitle: title,
              outcomeLabel: title,
              teamCode: cat.slice(0, 3).toUpperCase(),
              color: '#00875F',
              yesProb: yAsk,
              noProb: nAsk,
              subtitle: `${m.source} · ${cat}`,
              contractType: 'binary',
              isLiveBackend: canTradeLive,
              yesSide: 'yes',
              noSide: 'no',
            },
          ],
        });
      }
    }

    // 3 & 4. Sample preview cards (mock/preview mode only; backend mode shows live markets strictly)
    if (!isBackendMode) {
      const leagueToSection: Record<string, Exclude<BuilderCategoryId, 'all'>> = {
        nfl: 'football',
        ncaaf: 'football',
        epl: 'soccer',
        ucl: 'soccer',
        laliga: 'soccer',
        nhl: 'hockey',
      };
      for (const lm of LEAGUE_MARKETS) {
        const sec = leagueToSection[lm.leagueId];
        if (!sec) continue;
        const league = LEAGUE_BY_ID[lm.leagueId];
        cards.push({
          id: `league-${lm.id}`,
          sectionId: sec,
          sectionLabel: league?.label ?? lm.leagueId.toUpperCase(),
          title: lm.title,
          meta: `${lm.closesLabel} · ${league?.label ?? lm.leagueId.toUpperCase()}`,
          isLiveNow: false,
          isSampleData: true,
          volumeContracts: lm.volumeContracts ?? 0,
          rows: lm.outcomes.map((o) => ({
            selectionId: `sample:lg:${lm.id}:${o.id}`,
            marketKey: `sample:lg:${lm.id}`,
            eventTitle: lm.title,
            outcomeLabel: o.label,
            teamCode: o.fallbackCode,
            logoSrc: o.logoSrc,
            logoPad: o.logoPad,
            color: o.color,
            yesProb: Math.max(1, Math.min(99, o.prob)),
            noProb: Math.max(1, Math.min(99, 100 - o.prob)),
            subtitle: `${lm.closesLabel} · ${league?.label ?? ''}`,
            contractType: 'moneyline',
            isLiveBackend: false,
            yesSide: 'yes',
            noSide: 'no',
          })),
        });
      }

      for (const wm of WEATHER_MARKETS.slice(0, 3)) {
        cards.push({
          id: `wx-${wm.id}`,
          sectionId: 'weather',
          sectionLabel: 'Weather',
          title: wm.title,
          meta: `${wm.cityLabel} · ${wm.closesLabel}`,
          isLiveNow: false,
          isSampleData: true,
          volumeContracts: wm.volumeContracts ?? 0,
          rows: wm.outcomes.map((o) => ({
            selectionId: `sample:wx:${wm.id}:${o.id}`,
            marketKey: `sample:wx:${wm.id}`,
            eventTitle: wm.title,
            outcomeLabel: o.label,
            teamCode: wm.fallbackCode,
            logoSrc: wm.logoSrc,
            logoPad: wm.logoPad,
            color: o.color,
            yesProb: o.prob,
            noProb: Math.max(1, Math.min(99, 100 - o.prob)),
            subtitle: `${wm.cityLabel} · Weather`,
            contractType: 'range',
            isLiveBackend: false,
            yesSide: 'yes',
            noSide: 'no',
          })),
        });
      }
      for (const fm of FINANCE_MARKETS.slice(0, 3)) {
        cards.push({
          id: `fin-${fm.id}`,
          sectionId: 'finance',
          sectionLabel: 'Finance',
          title: fm.title,
          meta: `${fm.subtitle} · ${fm.closesLabel}`,
          isLiveNow: false,
          isSampleData: true,
          volumeContracts: fm.volumeContracts ?? 0,
          rows: fm.outcomes.map((o) => ({
            selectionId: `sample:fin:${fm.id}:${o.id}`,
            marketKey: `sample:fin:${fm.id}`,
            eventTitle: fm.title,
            outcomeLabel: o.label,
            teamCode: fm.fallbackCode,
            logoSrc: fm.logoSrc,
            logoPad: fm.logoPad,
            color: o.color,
            yesProb: o.prob,
            noProb: Math.max(1, Math.min(99, 100 - o.prob)),
            subtitle: `${fm.subtitle} · Finance`,
            contractType: 'range',
            isLiveBackend: false,
            yesSide: 'yes',
            noSide: 'no',
          })),
        });
      }
      for (const cm of COMPANIES_MARKETS.slice(0, 3)) {
        cards.push({
          id: `co-${cm.id}`,
          sectionId: 'companies',
          sectionLabel: 'Companies',
          title: cm.title,
          meta: `${cm.companyName} · ${cm.closesLabel}`,
          isLiveNow: false,
          isSampleData: true,
          volumeContracts: cm.volumeContracts ?? 0,
          rows: cm.outcomes.map((o) => ({
            selectionId: `sample:co:${cm.id}:${o.id}`,
            marketKey: `sample:co:${cm.id}`,
            eventTitle: cm.title,
            outcomeLabel: o.label,
            teamCode: cm.fallbackCode,
            logoSrc: cm.logoSrc,
            logoPad: cm.logoPad,
            color: o.color,
            yesProb: o.prob,
            noProb: Math.max(1, Math.min(99, 100 - o.prob)),
            subtitle: `${cm.companyName} · Companies`,
            contractType: 'binary',
            isLiveBackend: false,
            yesSide: 'yes',
            noSide: 'no',
          })),
        });
      }
    }

    return cards;
  }, [backendNbaGames, state, locale, isBackendMode]);

  // Featured dynamic combo ideas built from genuine open tradable markets
  const featuredCombos = useMemo(() => {
    const tradableCards = eventCards.filter(
      (c) => !c.isSampleData && c.rows[0]?.backendMarketId
    );
    const ideas: Array<{
      id: string;
      label: string;
      stakeRwf: number;
      payoutRwf: number;
      volume: number;
      legs: NbaComboLeg[];
    }> = [];

    const makeLegFromRow = (row: BuilderOutcomeRow): NbaComboLeg => ({
      selectionId: row.selectionId,
      eventTitle: row.eventTitle,
      outcomeLabel: row.outcomeLabel,
      teamCode: row.teamCode,
      logoSrc: row.logoSrc,
      logoPad: row.logoPad,
      color: row.color,
      side: row.yesSide,
      prob: row.yesProb,
      subtitle: row.subtitle,
      contractType: row.contractType,
      backendMarketId: row.backendMarketId,
    });

    if (tradableCards.length >= 2) {
      const pairs = [
        [tradableCards[0], tradableCards[1]],
        ...(tradableCards.length >= 3 ? [[tradableCards[0], tradableCards[2]]] : []),
        ...(tradableCards.length >= 4 ? [[tradableCards[1], tradableCards[3]]] : []),
      ];
      pairs.forEach(([a, b], idx) => {
        const legA = makeLegFromRow(a.rows[0]);
        const legB = makeLegFromRow(b.rows[0]);
        const combinedProb = Math.max(0.01, (legA.prob / 100) * (legB.prob / 100));
        const stakeRwf = 1000;
        ideas.push({
          id: `feat-${idx}`,
          label: `Combo · ${a.sectionLabel === b.sectionLabel ? a.sectionLabel : `${a.sectionLabel} + ${b.sectionLabel}`}`,
          stakeRwf,
          payoutRwf: Math.round(stakeRwf / combinedProb),
          volume: (a.volumeContracts || 0) + (b.volumeContracts || 0),
          legs: [legA, legB],
        });
      });
    }
    return ideas;
  }, [eventCards]);

  // Filter cards by category + search
  const filteredSections = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matched = eventCards.filter((card) => {
      if (activeCategory !== 'all' && card.sectionId !== activeCategory) return false;
      if (!q) return true;
      return (
        card.title.toLowerCase().includes(q) ||
        card.sectionLabel.toLowerCase().includes(q) ||
        card.rows.some((r) => r.outcomeLabel.toLowerCase().includes(q))
      );
    });

    const sectionOrder: Exclude<BuilderCategoryId, 'all'>[] = [
      'nba',
      'economy',
      'finance',
      'weather',
      'companies',
      'football',
      'soccer',
      'hockey',
    ];
    const sectionTitles: Record<Exclude<BuilderCategoryId, 'all'>, string> = {
      nba: 'NBA',
      football: 'Football',
      soccer: 'Soccer & Sports',
      hockey: 'Hockey',
      economy: 'Current events & Economy',
      finance: 'Finance & Markets',
      weather: 'Weather & Farming',
      companies: 'Companies',
    };

    const grouped = new Map<Exclude<BuilderCategoryId, 'all'>, BuilderEventCard[]>();
    for (const c of matched) {
      const list = grouped.get(c.sectionId) ?? [];
      list.push(c);
      grouped.set(c.sectionId, list);
    }

    return sectionOrder
      .filter((id) => (grouped.get(id)?.length ?? 0) > 0)
      .map((id) => ({
        id,
        title: sectionTitles[id],
        cards: grouped.get(id)!,
      }));
  }, [eventCards, activeCategory, searchQuery]);

  const qty = Math.max(1, Math.min(10000, Math.floor(Number(qtyStr.replace(/[^0-9]/g, '')) || 1)));

  // Derived quote calculations
  const tradableLegs = useMemo(
    () => comboLegs.filter((l) => Boolean(l.backendMarketId)),
    [comboLegs]
  );
  const hasSampleLeg = tradableLegs.length < comboLegs.length;

  const localQuote = useMemo(() => {
    const legCostSum = comboLegs.reduce((sum, l) => sum + l.prob * qty, 0);
    const fees = comboLegs.length * qty * feePerContract;
    const totalCost = legCostSum + fees;
    const maxPayout = comboLegs.length * qty * 100;
    const combinedProb =
      comboLegs.length > 0
        ? comboLegs.reduce((prod, l) => prod * Math.max(0.01, l.prob / 100), 1)
        : 0;
    return {
      totalCost,
      fees,
      maxPayout,
      combinedProbPct: combinedProb * 100,
      multiplier: combinedProb > 0 ? 1 / combinedProb : 0,
    };
  }, [comboLegs, qty, feePerContract]);

  // Call backend/mock quoteCombo API whenever tradable legs or qty change
  useEffect(() => {
    if (!open || tradableLegs.length < 2 || tradableLegs.length !== comboLegs.length) {
      setServerQuote(null);
      return;
    }
    const quoteFn = bridge?.services.core.quoteCombo;
    if (!quoteFn || !state.user.signedIn) {
      setServerQuote(null);
      return;
    }
    let active = true;
    const timer = window.setTimeout(() => {
      void quoteFn(
        tradableLegs.map((l) => ({
          marketId: l.backendMarketId!,
          side: l.side,
          price: Math.max(1, Math.min(99, l.prob)),
          qty,
          tif,
          postOnly: tif === 'gtc' ? postOnly : false,
          contractType: l.contractType ?? 'moneyline',
        }))
      ).then((res) => {
        if (active && res.ok && res.data) {
          setServerQuote({
            total_cost: res.data.total_cost,
            total_fee: res.data.total_fee,
            max_payout: res.data.max_payout,
          });
        } else if (active) {
          setServerQuote(null);
        }
      });
    }, 120);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, bridge, state.user.signedIn, tradableLegs, comboLegs.length, qty, tif, postOnly]);

  const effectiveTotalCost = serverQuote
    ? serverQuote.total_cost + serverQuote.total_fee
    : localQuote.totalCost;
  const effectiveFees = serverQuote ? serverQuote.total_fee : localQuote.fees;
  const effectiveMaxPayout = serverQuote ? serverQuote.max_payout : localQuote.maxPayout;
  const insufficientBalance = comboLegs.length >= 2 && effectiveTotalCost > availableCash;

  const toggleOutcome = (row: BuilderOutcomeRow, pickNo: boolean) => {
    setSubmitError(null);
    setSubmitSuccess(null);
    const chosenSide = pickNo ? row.noSide : row.yesSide;
    const chosenProb = pickNo ? row.noProb : row.yesProb;
    const chosenSelectionId = `${row.selectionId}:${pickNo ? 'no' : 'yes'}`;
    const existingExact = comboLegs.find((l) => l.selectionId === chosenSelectionId);

    if (existingExact) {
      onChangeComboLegs(comboLegs.filter((l) => l.selectionId !== chosenSelectionId));
      return;
    }

    // Replace any existing leg targeting the SAME underlying market (distinct-market combo rule)
    const withoutSameMarket = comboLegs.filter((l) => {
      if (row.backendMarketId && l.backendMarketId) {
        return l.backendMarketId !== row.backendMarketId;
      }
      return l.eventTitle !== row.eventTitle;
    });

    if (withoutSameMarket.length >= MAX_COMBO_LEGS) {
      setSubmitError(`Maximum ${MAX_COMBO_LEGS} legs allowed in one combo.`);
      return;
    }

    const nextLeg: NbaComboLeg = {
      selectionId: chosenSelectionId,
      eventTitle: row.eventTitle,
      outcomeLabel: pickNo ? `No · ${row.outcomeLabel}` : row.outcomeLabel,
      teamCode: row.teamCode,
      logoSrc: row.logoSrc,
      logoPad: row.logoPad,
      color: row.color,
      side: chosenSide,
      prob: chosenProb,
      subtitle: row.subtitle,
      contractType: row.contractType,
      backendMarketId: row.backendMarketId,
    };
    onChangeComboLegs([...withoutSameMarket, nextLeg]);
  };

  const isSelected = (row: BuilderOutcomeRow, pickNo: boolean) => {
    const id = `${row.selectionId}:${pickNo ? 'no' : 'yes'}`;
    return comboLegs.some((l) => l.selectionId === id);
  };

  const canPlaceCombo =
    !submitting &&
    state.user.signedIn &&
    comboLegs.length >= 2 &&
    comboLegs.length <= MAX_COMBO_LEGS &&
    !hasSampleLeg &&
    !insufficientBalance &&
    typeof bridge?.services.core.placeCombo === 'function';

  const handlePlaceCombo = async () => {
    const placeComboFn = bridge?.services.core.placeCombo;
    if (!canPlaceCombo || !placeComboFn || !bridge) return;
    setSubmitError(null);
    setSubmitSuccess(null);
    setSubmitting(true);
    const effectiveTif: 'gtc' | 'ioc' | 'fok' = tif === 'gtc' && !postOnly ? 'ioc' : tif;
    const res = await placeComboFn(
      tradableLegs.map((leg) => ({
        marketId: leg.backendMarketId!,
        side: leg.side,
        price: Math.max(1, Math.min(99, leg.prob)),
        qty,
        tif: effectiveTif,
        postOnly: effectiveTif === 'gtc' ? postOnly : false,
        contractType: leg.contractType ?? 'moneyline',
      }))
    );
    setSubmitting(false);

    if (!res.ok) {
      const errMsg = res.error ?? 'Combo order rejected';
      const copy = getReceiptCopy(locale);
      setSubmitError(errMsg);
      feedback?.showResult({
        status: 'error',
        statusLabel: copy.status.error,
        title: copy.orderFailed,
        subtitle: errMsg,
        primaryLabel: copy.tryAgain,
      });
      return;
    }

    await Promise.all([bridge.refreshAccount(), bridge.refreshMarkets()]);
    const comboId = res.data?.combo_id ?? '';
    const copy = getReceiptCopy(locale);
    const msg = `Combo${comboId ? ` #${comboId}` : ''} placed — ${tradableLegs.length} legs (${qty} contracts/leg)`;
    setSubmitSuccess(msg);
    if (feedback) {
      feedback.showResult({
        status: 'success',
        statusLabel: copy.status.success,
        title: 'Combo placed',
        amount: `${tradableLegs.length} legs`,
        subtitle: `${qty} contracts per leg`,
        referenceId: comboId ? `CMB-${comboId}` : undefined,
        referenceLabel: copy.reference,
        copiedLabel: copy.copied,
        primaryLabel: copy.done,
      });
    } else {
      onNotify?.(msg);
    }
    onChangeComboLegs([]);
    setMobileDrawerOpen(false);
    if (bridge.services.core.listCombos) {
      const updated = await bridge.services.core.listCombos();
      if (updated.ok && Array.isArray(updated.data)) {
        setRecentCombos(updated.data.slice(0, 6));
      }
    }
  };

  const renderComboPanel = (inDrawer = false) => (
    <div
      className={`relative rounded-[14px] border bg-[var(--surface)] p-4 ${
        comboLegs.length > 0
          ? 'border-[#00A870]/45 shadow-[0_0_0_1px_rgba(0,168,112,0.12),0_12px_32px_rgba(0,168,112,0.08)]'
          : 'border-[var(--line)]'
      }`}
    >
      {/* Subtle Kalshi emerald top sheen */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-16 rounded-t-[14px] bg-gradient-to-b from-[#00A870]/10 to-transparent"
      />

      <div className="relative space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-[10px] font-extrabold uppercase tracking-[0.07em] text-[var(--muted)]">
              Your Combo
            </div>
            <h2 className="heading-tight mt-0.5 text-[18px] leading-tight text-[var(--text)]">
              {comboLegs.length === 0
                ? 'Pick 2+ markets'
                : `${comboLegs.length} ${comboLegs.length === 1 ? 'selection' : 'selections'}`}
            </h2>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setHelpOpen((v) => !v)}
              aria-label="How combos work"
              className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--muted)] hover:text-[var(--text)]"
            >
              <HelpCircle className="h-3.5 w-3.5" />
            </button>
            {inDrawer && (
              <button
                type="button"
                onClick={() => setMobileDrawerOpen(false)}
                aria-label="Close combo drawer"
                className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--muted)] hover:text-[var(--text)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>

        {helpOpen && (
          <div className="rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] p-3 text-[11px] leading-relaxed text-[var(--muted)]">
            Combine <strong className="text-[var(--text)]">2 to 8 distinct markets</strong> into one atomic basket. Every leg is submitted together inside a single transaction—if any leg fails (such as FOK liquidity or balance limits), the entire combo rolls back with zero partial charges.
          </div>
        )}

        {submitSuccess && (
          <div className="flex items-start gap-2 rounded-[10px] border border-[#00A870]/40 bg-[#00A870]/10 px-3 py-2.5 text-xs font-bold text-[#00875F] dark:text-[#2EE6A6]">
            <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{submitSuccess}</span>
          </div>
        )}

        {comboLegs.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-[10px] border border-dashed border-[var(--line)] py-10 text-center">
            <ComboDiamondIcon className="h-7 w-7 text-[var(--muted)]/55" />
            <div className="mt-2.5 text-xs font-semibold text-[var(--muted)]">
              No selections yet
            </div>
            <div className="mt-1 max-w-[200px] text-[11px] text-[var(--muted)]/80">
              Tap Yes or No on at least 2 different markets to build your combo.
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            {/* Selected Legs List */}
            <div className={inDrawer ? 'max-h-[240px] space-y-2 overflow-y-auto pr-0.5' : 'space-y-2'}>
              {comboLegs.map((leg) => {
                const isSample = !leg.backendMarketId;
                return (
                  <div
                    key={leg.selectionId}
                    className="flex items-start gap-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] p-2.5"
                  >
                    <NbaTeamBadge
                      teamCode={leg.teamCode}
                      logoSrc={leg.logoSrc}
                      logoPad={leg.logoPad}
                      color={leg.color}
                      size="sm"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[10px] font-medium text-[var(--muted)]">
                        {leg.eventTitle}
                      </div>
                      <div className="truncate text-xs font-extrabold text-[var(--text)]">
                        {leg.outcomeLabel}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <span
                          className={`rounded-[4px] px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-[0.04em] ${
                            leg.side === 'yes'
                              ? 'bg-[#00A870]/15 text-[#00875F] dark:text-[#2EE6A6]'
                              : 'bg-[var(--no-bg)] text-[var(--no)]'
                          }`}
                        >
                          {leg.side} · {leg.prob} RWF
                        </span>
                        {isSample && (
                          <span className="rounded-[4px] border border-[var(--line)] bg-[var(--field)] px-1.5 py-0.5 text-[9px] font-bold uppercase text-[var(--muted)]">
                            {translate(locale, 'badge.sampleData')}
                          </span>
                        )}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        onChangeComboLegs(comboLegs.filter((l) => l.selectionId !== leg.selectionId))
                      }
                      aria-label={`Remove ${leg.outcomeLabel}`}
                      className="rounded-[6px] p-1 text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--no)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="flex items-center justify-between text-[11px]">
              <span className="font-semibold text-[var(--muted)]">
                {comboLegs.length} / {MAX_COMBO_LEGS} legs
              </span>
              <button
                type="button"
                onClick={() => {
                  onChangeComboLegs([]);
                  setSubmitError(null);
                }}
                className="font-bold text-[var(--muted)] hover:text-[var(--no)]"
              >
                Clear all
              </button>
            </div>

            {/* Contracts per leg input */}
            <div className="space-y-2 border-t border-[var(--line)]/70 pt-3">
              <div className="flex h-11 items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-transparent px-3 focus-within:border-[var(--muted)]">
                <span className="text-xs font-semibold text-[var(--muted)]">Contracts / leg</span>
                <input
                  type="text"
                  inputMode="numeric"
                  aria-label="Contracts per leg"
                  value={qtyStr}
                  onChange={(e) => setQtyStr(e.target.value.replace(/[^0-9]/g, ''))}
                  className="w-20 bg-transparent text-right text-base font-extrabold tabular-nums text-[var(--text)] focus:outline-none"
                />
              </div>
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1">
                  {PRESET_CONTRACTS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setQtyStr(String(preset))}
                      className={`rounded-[6px] px-2 py-0.5 text-[10px] font-bold tabular-nums transition-colors ${
                        qty === preset
                          ? 'bg-[var(--field)] text-[var(--text)]'
                          : 'text-[var(--muted)] hover:bg-[var(--field)]/60'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
                <span className="text-[10px] font-medium tabular-nums text-[var(--muted)]">
                  {formatMoney(availableCash, locale)} avail
                </span>
              </div>

              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
                <select
                  aria-label="Combo time in force"
                  value={tif}
                  onChange={(e) => setTif(e.target.value as 'gtc' | 'ioc' | 'fok')}
                  className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] px-2.5 text-[11px] font-bold text-[var(--text)] focus:outline-none"
                >
                  <option value="gtc">Good &apos;til canceled</option>
                  <option value="ioc">Immediate or cancel</option>
                  <option value="fok">Fill or kill (FOK)</option>
                </select>
                <label
                  className={`flex h-9 items-center gap-1.5 rounded-[8px] border border-[var(--line)] px-2.5 text-[11px] font-bold ${
                    tif === 'gtc'
                      ? 'cursor-pointer text-[var(--text)]'
                      : 'cursor-not-allowed text-[var(--muted)] opacity-55'
                  }`}
                >
                  <input
                    type="checkbox"
                    disabled={tif !== 'gtc'}
                    checked={tif === 'gtc' && postOnly}
                    onChange={(e) => setPostOnly(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[var(--primary)]"
                  />
                  <span>Post-only</span>
                </label>
              </div>
            </div>

            {/* Quote breakdown */}
            <div className="space-y-1.5 border-t border-[var(--line)]/70 pt-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[var(--muted)]">Combined chance</span>
                <span className="font-bold tabular-nums text-[var(--text)]">
                  {localQuote.combinedProbPct.toFixed(1)}% ({localQuote.multiplier.toFixed(2)}x)
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--muted)]">Est. fees</span>
                <span className="font-semibold tabular-nums text-[var(--text)]">
                  {formatMoney(effectiveFees, locale)}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-[var(--line)]/60 pt-2">
                <span className="text-xs font-bold text-[var(--text)]">Total cost</span>
                <span className="text-base font-extrabold tabular-nums text-[var(--text)]">
                  {formatMoney(effectiveTotalCost, locale)}
                </span>
              </div>
              <div className="flex items-center justify-between pt-0.5">
                <span className="text-[11px] font-medium text-[var(--muted)]">Est. max payout (if all legs win)</span>
                <span className="text-xs font-semibold tabular-nums text-[var(--muted)]">
                  {formatMoney(effectiveMaxPayout, locale)}
                </span>
              </div>
            </div>

            {/* Validation messages */}
            {!state.user.signedIn && (
              <div className="rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 py-2 text-[11px] font-semibold text-[var(--muted)]">
                Sign in to place a combo order.
              </div>
            )}
            {hasSampleLeg && (
              <div className="rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 py-2 text-[11px] font-semibold text-[var(--muted)]">
                Remove Sample data legs to execute on the live orderbook.
              </div>
            )}
            {insufficientBalance && (
              <div className="rounded-[8px] bg-[var(--no-bg)] px-3 py-2 text-[11px] font-semibold text-[var(--no)]">
                Insufficient balance ({formatMoney(availableCash, locale)} available).
              </div>
            )}
            {submitError && (
              <div className="rounded-[8px] bg-[var(--no-bg)] px-3 py-2 text-[11px] font-semibold text-[var(--no)]">
                {submitError}
              </div>
            )}

            <button
              type="button"
              disabled={!canPlaceCombo}
              onClick={() => void handlePlaceCombo()}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#006B47] text-sm font-extrabold text-white transition-colors hover:bg-[#008256] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {submitting ? (
                <span>Submitting combo...</span>
              ) : comboLegs.length < 2 ? (
                <span>Pick {2 - comboLegs.length} more market</span>
              ) : (
                <span>Place {comboLegs.length}-leg Combo</span>
              )}
            </button>
          </div>
        )}

        {/* Recent Placed Combos toggle */}
        {state.user.signedIn && recentCombos.length > 0 && (
          <div className="border-t border-[var(--line)]/70 pt-3">
            <button
              type="button"
              onClick={() => setShowRecent((v) => !v)}
              className="flex w-full items-center justify-between text-[11px] font-bold text-[var(--muted)] hover:text-[var(--text)]"
            >
              <span>Recent combos ({recentCombos.length})</span>
              <ChevronRight
                className={`h-3.5 w-3.5 transition-transform ${showRecent ? 'rotate-90' : ''}`}
              />
            </button>
            {showRecent && (
              <div className="mt-2 space-y-1.5">
                {recentCombos.map((c, idx) => (
                  <div
                    key={String(c.id ?? idx)}
                    className="flex items-center justify-between rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] px-2.5 py-1.5 text-[11px]"
                  >
                    <span className="font-bold text-[var(--text)]">
                      #{String(c.id ?? idx + 1)} · {String(c.leg_count ?? 0)} legs
                    </span>
                    <span className="font-semibold tabular-nums text-[var(--muted)]">
                      {formatMoney(Number(c.total_cost ?? 0) + Number(c.total_fee ?? 0), locale)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label="Combo builder"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          className="fixed inset-0 z-[70] flex flex-col bg-[var(--bg)] text-[var(--text)]"
        >
          {/* STICKY TOP BAR matching Kalshi Combo builder screenshot */}
          <header className="glass-bar sticky top-0 z-20 shrink-0">
            <div className="mx-auto flex h-14 max-w-[1260px] items-center justify-between px-4 sm:px-6">
              <div className="w-20" />
              <h1 className="heading-tight text-base font-extrabold tracking-tight text-[var(--text)] sm:text-[17px]">
                Combo builder
              </h1>
              <div className="flex w-20 items-center justify-end gap-2">
                <button
                  type="button"
                  aria-label="Search markets in combo builder"
                  onClick={() => setSearchOpen((v) => !v)}
                  className={`flex h-9 w-9 items-center justify-center rounded-full border transition-colors ${
                    searchOpen
                      ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--field)]'
                  }`}
                >
                  <Search className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="Close combo builder"
                  onClick={onClose}
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--text)] transition-colors hover:bg-[var(--field)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {searchOpen && (
              <div className="border-t border-[var(--line)] bg-[var(--surface)]/80 px-4 py-2.5">
                <div className="mx-auto flex max-w-[680px] items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--bg)] px-3.5 py-2">
                  <Search className="h-4 w-4 shrink-0 text-[var(--muted)]" />
                  <input
                    ref={searchInputRef}
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search NBA, economy, finance, soccer, weather..."
                    className="w-full bg-transparent text-xs font-medium text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="text-[var(--muted)] hover:text-[var(--text)]"
                      aria-label="Clear search"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            )}
          </header>

          {/* SCROLLABLE MAIN BODY */}
          <div className="min-h-0 flex-1 overflow-y-auto pb-28 lg:pb-12">
            {/* Horizontal Category Icon Strip */}
            <div className="border-b border-[var(--line)]/70">
              <div className="relative mx-auto flex max-w-[1260px] items-center px-4 sm:px-6">
                <div
                  ref={catScrollRef}
                  className="no-scrollbar flex flex-1 items-center gap-1 overflow-x-auto py-3 sm:justify-center sm:gap-2"
                >
                  {CATEGORY_TABS.map((tab) => {
                    const Icon = tab.icon;
                    const active = activeCategory === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveCategory(tab.id)}
                        className={`relative flex min-w-[74px] shrink-0 flex-col items-center gap-1.5 rounded-[10px] px-3 py-2 text-[11px] font-bold transition-colors ${
                          active
                            ? 'bg-[var(--field)] text-[var(--text)]'
                            : 'text-[var(--muted)] hover:bg-[var(--field)]/60 hover:text-[var(--text)]'
                        }`}
                      >
                        <Icon
                          className={`h-4 w-4 ${active ? 'text-[#00A870]' : 'text-current'}`}
                        />
                        <span className="whitespace-nowrap">{tab.label}</span>
                        {active && (
                          <span
                            aria-hidden="true"
                            className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-[#00A870]"
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  aria-label="Scroll categories right"
                  onClick={() => catScrollRef.current?.scrollBy({ left: 220, behavior: 'smooth' })}
                  className="ml-1 hidden h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)] sm:flex lg:hidden"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="mx-auto max-w-[1260px] space-y-6 px-4 pt-5 sm:px-6">
              {/* Featured Combo Ideas Strip (real tradable pairs only) */}
              {featuredCombos.length > 0 && (
                <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1">
                  {featuredCombos.map((idea) => (
                    <button
                      key={idea.id}
                      type="button"
                      onClick={() => {
                        setSubmitError(null);
                        setSubmitSuccess(null);
                        onChangeComboLegs(idea.legs);
                      }}
                      className="min-w-[280px] flex-1 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-3.5 text-left transition-colors hover:border-[#00A870]/60"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="flex h-7 w-7 items-center justify-center rounded-[7px] border border-[var(--line)] bg-[var(--surface-subtle)] text-[#00A870]">
                            <ComboDiamondIcon className="h-3.5 w-3.5" />
                          </span>
                          <div>
                            <div className="text-xs font-extrabold text-[var(--text)]">
                              {formatMoney(idea.stakeRwf, locale)} pays{' '}
                              <span className="text-[#00A870]">
                                {formatMoney(idea.payoutRwf, locale)}
                              </span>
                            </div>
                            <div className="text-[10px] font-medium text-[var(--muted)]">
                              {idea.label}
                            </div>
                          </div>
                        </div>
                      </div>
                      <div className="mt-2.5 space-y-0.5 border-t border-[var(--line)]/60 pt-2 text-[11px] font-semibold text-[var(--text)]/90">
                        {idea.legs.map((l) => (
                          <div key={l.selectionId} className="truncate">
                            <span className="uppercase text-[var(--muted)]">{l.side}</span> ·{' '}
                            {l.outcomeLabel}
                          </div>
                        ))}
                      </div>
                      <div className="mt-2 flex items-center justify-between text-[10px] font-medium text-[var(--muted)]">
                        <span className="tabular-nums">
                          {formatVolumeContracts(idea.volume, locale)}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Users className="h-3 w-3" />
                          {idea.legs.length} legs
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              )}

              {/* 2-Column Main Workspace */}
              <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
                {/* LEFT COLUMN: Grouped Market Sections */}
                <div className="min-w-0 space-y-7">
                  {filteredSections.length === 0 ? (
                    <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-14 text-center">
                      <p className="text-sm font-semibold text-[var(--muted)]">
                        No markets match your filter.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveCategory('all');
                          setSearchQuery('');
                        }}
                        className="mt-3 rounded-full border border-[var(--line)] bg-[var(--surface-subtle)] px-4 py-1.5 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
                      >
                        Show all markets
                      </button>
                    </div>
                  ) : (
                    filteredSections.map((section) => (
                      <section key={section.id} className="space-y-3">
                        <div className="flex items-center justify-between">
                          <h2 className="heading-tight text-[17px] font-extrabold text-[var(--text)]">
                            {section.title}
                          </h2>
                          <button
                            type="button"
                            onClick={() =>
                              setActiveCategory(activeCategory === section.id ? 'all' : section.id)
                            }
                            aria-label={`Filter ${section.title}`}
                            className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="space-y-3">
                          {section.cards.map((card) => {
                            const expanded = Boolean(expandedCards[card.id]);
                            const visibleRows = expanded ? card.rows : card.rows.slice(0, 5);
                            const hiddenCount = Math.max(0, card.rows.length - visibleRows.length);

                            return (
                              <article
                                key={card.id}
                                className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]"
                              >
                                <div className="flex items-start justify-between gap-3 px-4 pt-3.5 pb-2.5">
                                  <div className="min-w-0">
                                    <h3 className="text-[14px] font-extrabold leading-snug text-[var(--text)]">
                                      {card.title}
                                    </h3>
                                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] font-medium text-[var(--muted)]">
                                      {card.isLiveNow && (
                                        <span className="inline-flex items-center gap-1 font-extrabold uppercase text-[#EF4444]">
                                          <span className="h-1.5 w-1.5 rounded-full bg-[#EF4444]" />
                                          LIVE
                                        </span>
                                      )}
                                      <span>{card.meta}</span>
                                    </div>
                                  </div>
                                  {card.isSampleData && (
                                    <span className="shrink-0 rounded-[5px] border border-[var(--line)] bg-[var(--field)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--muted)]">
                                      {translate(locale, 'badge.sampleData')}
                                    </span>
                                  )}
                                </div>

                                <div className="divide-y divide-[var(--line)]/50 px-4">
                                  {visibleRows.map((row) => {
                                    const yesActive = isSelected(row, false);
                                    const noActive = isSelected(row, true);
                                    return (
                                      <div
                                        key={row.selectionId}
                                        className="flex items-center justify-between gap-3 py-2.5"
                                      >
                                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                                          {row.logoSrc ? (
                                            <SportsLogo
                                              src={row.logoSrc}
                                              alt={row.outcomeLabel}
                                              fallbackCode={row.teamCode ?? 'MK'}
                                              color={row.color}
                                              pad={row.logoPad}
                                              size="sm"
                                            />
                                          ) : (
                                            <NbaTeamBadge
                                              teamCode={row.teamCode}
                                              color={row.color}
                                              size="sm"
                                            />
                                          )}
                                          <div className="min-w-0 flex-1">
                                            <div className="truncate text-xs font-extrabold text-[var(--text)]">
                                              {row.outcomeLabel}
                                            </div>
                                            <div className="mt-1.5 h-[3px] w-full max-w-[260px] overflow-hidden rounded-full bg-[var(--field)]">
                                              <div
                                                className="h-full rounded-full transition-all"
                                                style={{
                                                  width: `${Math.max(4, row.yesProb)}%`,
                                                  backgroundColor: '#00A870',
                                                }}
                                              />
                                            </div>
                                          </div>
                                        </div>

                                        <div className="flex shrink-0 items-center gap-2">
                                          <span className="hidden text-[11px] font-medium tabular-nums text-[var(--muted)] sm:inline">
                                            {formatMultiplier(row.yesProb)}
                                          </span>
                                          <button
                                            type="button"
                                            aria-pressed={yesActive}
                                            onClick={() => toggleOutcome(row, false)}
                                            className={`h-8 min-w-[54px] rounded-[7px] border px-2.5 text-xs font-extrabold tabular-nums transition-all ${
                                              yesActive
                                                ? 'border-[#00A870] bg-[#00A870] text-white shadow-sm'
                                                : 'border-[#00A870]/30 bg-[#00A870]/12 text-[#00875F] hover:bg-[#00A870]/22 dark:text-[#2EE6A6]'
                                            }`}
                                          >
                                            {row.yesProb}%
                                          </button>
                                          <button
                                            type="button"
                                            aria-pressed={noActive}
                                            onClick={() => toggleOutcome(row, true)}
                                            className={`h-8 min-w-[54px] rounded-[7px] border px-2.5 text-xs font-extrabold tabular-nums transition-all ${
                                              noActive
                                                ? 'border-[#D92D20] bg-[#D92D20] text-white shadow-sm'
                                                : 'border-[#D92D20]/30 bg-[#D92D20]/12 text-[#D92D20] hover:bg-[#D92D20]/22 dark:text-[#F97066]'
                                            }`}
                                          >
                                            {row.noProb}%
                                          </button>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>

                                {hiddenCount > 0 && (
                                  <div className="px-4 py-2">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedCards((prev) => ({ ...prev, [card.id]: true }))
                                      }
                                      className="h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
                                    >
                                      Show {hiddenCount} more
                                    </button>
                                  </div>
                                )}

                                <div className="flex items-center justify-between border-t border-[var(--line)]/60 px-4 py-2 text-[11px] font-medium text-[var(--muted)]">
                                  <span className="tabular-nums">
                                    {formatVolumeContracts(card.volumeContracts, locale)}
                                  </span>
                                  <span>{card.isSampleData ? 'Preview only' : 'Multi-leg eligible'}</span>
                                </div>
                              </article>
                            );
                          })}
                        </div>
                      </section>
                    ))
                  )}
                </div>

                {/* RIGHT COLUMN: Sticky YOUR COMBO Panel */}
                <aside
                  className={`hidden lg:sticky lg:top-6 lg:block lg:self-start lg:overflow-y-auto lg:overscroll-contain lg:pr-1 lg:pb-4 ${
                    searchOpen
                      ? 'lg:max-h-[calc(100dvh-164px)]'
                      : 'lg:max-h-[calc(100dvh-104px)]'
                  }`}
                >
                  {renderComboPanel(false)}
                </aside>
              </div>
            </div>
          </div>

          {/* MOBILE STICKY BOTTOM BAR */}
          <div className="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--line)] bg-[var(--surface)]/95 px-4 py-3 backdrop-blur-md lg:hidden">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="flex h-11 w-full items-center justify-between rounded-full bg-[#006B47] px-5 text-xs font-extrabold text-white"
            >
              <span className="flex items-center gap-2">
                <ComboDiamondIcon className="h-4 w-4" />
                <span>
                  YOUR COMBO · {comboLegs.length} {comboLegs.length === 1 ? 'leg' : 'legs'}
                </span>
              </span>
              <span className="tabular-nums">
                {comboLegs.length >= 2
                  ? `Payout ${formatMoney(effectiveMaxPayout, locale)}`
                  : 'Pick 2+ markets'}
              </span>
            </button>
          </div>

          {/* MOBILE DRAWER */}
          <AnimatePresence>
            {mobileDrawerOpen && (
              <div className="fixed inset-0 z-40 flex items-end lg:hidden">
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setMobileDrawerOpen(false)}
                  className="glass-backdrop fixed inset-0"
                />
                <motion.div
                  initial={{ y: '100%' }}
                  animate={{ y: 0 }}
                  exit={{ y: '100%' }}
                  transition={{ type: 'spring', stiffness: 360, damping: 34 }}
                  className="relative z-10 max-h-[86vh] w-full overflow-y-auto rounded-t-[20px] bg-[var(--bg)] p-4 pb-8"
                >
                  {renderComboPanel(true)}
                </motion.div>
              </div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
