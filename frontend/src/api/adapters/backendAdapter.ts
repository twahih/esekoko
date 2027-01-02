import type {
  AlertDirection,
  AppNotification,
  BuyQuote,
  CashoutQuote,
  Market,
  MarketEvent,
  MarketStatus,
  MarketSuggestion,
  OrderResult,
  PaymentMethod,
  PriceAlert,
  Side,
  SuggestionHistoryEntry,
  SuggestionNote,
  SuggestionCategory,
  SuggestionStatus,
  TimeInForce,
} from '../../types';
import { PAYOUT } from '../../shared/stateSelectors';
import { toTimestampMs } from '../../utils/time';
import { ApiError, HttpClient } from '../client/httpClient';
import type {
  AdminRole,
  ApiResult,
  BackendAdminAccount,
  BackendAutomationGatesResponse,
  BackendRplMatchesResponse,
  RwandaSourceRunResponse,
  BackendAdminAudit,
  BackendAdminDashboard,
  BackendAdminFinance,
  BackendAdminNbaMarket,
  BackendAdminOverview,
  BackendAdminRisk,
  BackendAdminSettings,
  BackendAdminUser,
  BackendAdminUserDetail,
  BackendApiKeyRecord,
  BackendConfigResponse,
  BackendConnectorDefinition,
  BackendConnectorInstance,
  BackendConnectorProposal,
  BackendConnectorRun,
  BackendDataSourceDefinition,
  BackendDataSourceInstance,
  BackendDataSourceRun,
  BackendDataSourceSaveInput,
  BackendEvent,
  BackendEvidenceCaptureResult,
  BackendHealthResponse,
  BackendLiquidityStatus,
  BackendMarketDetail,
  BackendMarketSummary,
  BackendMeResponse,
  BackendNbaGameDetail,
  BackendNbaGamesResponse,
  BackendNbaStandingsResponse,
  BackendNotificationRecord,
  BackendObservation,
  BackendPendingDetermination,
  BackendPortfolioResponse,
  BackendPriceAlert,
  BackendPublicationCalendarResponse,
  BackendWebhookRecord,
  BrowseMarketsPage,
  BrowseMarketsParams,
  BulkDeterminationApprovalItem,
  BulkGamePublishInput,
  BulkGamePublishResult,
  ConfigureLiquidityInput,
  CreateEventInput,
  CreateMarketDraftInput,
  ExchangeApiAdapter,
  ExtendedMarketStatus,
  ManualObservationCreateInput,
  MarketGovernanceDetail,
  NisrCpiRunInput,
  NisrCpiRunResult,
  PaginatedResult,
  PaginationParams,
  ProposeDeterminationInput,
  ProposeDeterminationResponse,
} from '../contracts';

function toMarketStatus(status: BackendMarketSummary['status']): MarketStatus {
  if (
    status === 'open' ||
    status === 'closed' ||
    status === 'determined' ||
    status === 'disputed' ||
    status === 'settled' ||
    status === 'voided'
  ) {
    return status;
  }
  return 'closed';
}

function localizedFromParts(
  fallback: string,
  rw?: string | null,
  en?: string | null,
  fr?: string | null
) {
  return {
    en: en || fallback,
    rw: rw || en || fallback,
    fr: fr || en || fallback,
  };
}

function deriveFallbackThresholdLabel(m: BackendMarketSummary): Market['shortLabel'] | undefined {
  if (m.short_label_en || m.short_label) {
    const en = m.short_label_en || m.short_label || '';
    return {
      en,
      rw: m.short_label_rw || en,
      fr: m.short_label_fr || en,
    };
  }
  if (/be 22\.0% or below/i.test(m.title)) {
    return { en: '≤ 22.0%', rw: '≤ 22.0%', fr: '≤ 22,0 %' };
  }
  if (/between 22\.1% and 23\.5%/i.test(m.title)) {
    return { en: '22.1%–23.5%', rw: '22.1%–23.5%', fr: '22,1 %–23,5 %' };
  }
  if (/above 23\.5%/i.test(m.title)) {
    return { en: '> 23.5%', rw: '> 23.5%', fr: '> 23,5 %' };
  }
  if (m.threshold_value !== undefined && m.threshold_value !== null && m.comparison) {
    const u = m.unit ? (m.unit === '%' || m.unit === '°C' ? m.unit : ` ${m.unit}`) : '';
    const comp = m.comparison.toLowerCase();
    const val = Number.isInteger(m.threshold_value)
      ? String(m.threshold_value)
      : String(m.threshold_value);
    if ((comp === 'between' || comp === 'between_oc' || comp === 'range') && m.upper_threshold_value != null) {
      const txt = `${val}${u} – ${m.upper_threshold_value}${u}`;
      return { en: txt, rw: txt, fr: txt };
    }
    const sym =
      comp === 'gt' || comp === '>'
        ? '> '
        : comp === 'gte' || comp === '>='
          ? '≥ '
          : comp === 'lt' || comp === '<'
            ? '< '
            : comp === 'lte' || comp === '<='
              ? '≤ '
              : '';
    const txt = `${sym}${val}${u}`;
    return { en: txt, rw: txt, fr: txt };
  }
  return undefined;
}

function seriesColorForMarket(m: BackendMarketSummary): string | undefined {
  const okey = (m.outcome_key || '').toLowerCase();
  if (okey === 'home' || okey === 'home_win' || okey === 'moneyline') return 'var(--series-1)';
  if (okey === 'draw') return 'var(--series-2)';
  if (okey === 'away' || okey === 'away_win') return 'var(--series-3)';
  if (/be 22\.0% or below/i.test(m.title)) return 'var(--series-1)';
  if (/between 22\.1% and 23\.5%/i.test(m.title)) return 'var(--series-2)';
  if (/above 23\.5%/i.test(m.title)) return 'var(--series-3)';
  return undefined;
}

export function mapBackendMarket(
  m: BackendMarketSummary,
  historyPoints?: Array<[number, number]>
): Market {
  const closesMs = toTimestampMs(m.closes_at) ?? 0;
  const openAtMs = toTimestampMs(m.open_at);
  const createdAtMs = toTimestampMs(m.created);
  const expectedPubMs = toTimestampMs(m.expected_publication_at);
  const latestDetMs = toTimestampMs(m.latest_determination_at) ?? closesMs + 60 * 86400 * 1000;
  const lastPrice = m.last ?? m.midpoint_yes ?? m.ask_yes ?? (m.ask_no != null ? 100 - m.ask_no : 50);
  const rawHistory =
    historyPoints && historyPoints.length > 0
      ? historyPoints
      : Array.isArray(m.history) && m.history.length > 0
        ? m.history
        : null;
  const history = rawHistory
    ? rawHistory
        .map(([tsSec, yes]) => {
          const ts = toTimestampMs(tsSec);
          return ts === null ? null : { ts, yes };
        })
        .filter((p): p is { ts: number; yes: number } => p !== null)
    : [];

  const shortLabel = deriveFallbackThresholdLabel(m);
  const seriesColor = seriesColorForMarket(m);
  const evTitle = m.event_title
    ? localizedFromParts(m.event_title, m.event_title_rw, m.event_title_en, m.event_title_fr)
    : undefined;

  return {
    id: String(m.id),
    eventId: m.event_id !== null ? String(m.event_id) : undefined,
    gameId: m.game_id !== undefined && m.game_id !== null ? String(m.game_id) : undefined,
    contractType: m.contract_type ?? undefined,
    outcomeKey: m.outcome_key ?? undefined,
    shortLabel,
    seriesColor,
    category: m.category,
    title: localizedFromParts(m.title, m.title_rw, m.title_en, m.title_fr),
    rules: localizedFromParts(m.rules, m.rules_rw, m.rules_en, m.rules_fr),
    source: m.source,
    closesAt: closesMs,
    openAt: openAtMs,
    createdAt: createdAtMs,
    expectedPublicationAt: expectedPubMs,
    latestDeterminationAt: latestDetMs,
    delayPolicy: m.delay_policy || 'Follow the published market rules.',
    revisionPolicy: m.revision_policy || 'Use the first official publication unless rules say otherwise.',
    cancellationPolicy: m.cancellation_policy || 'Void if cancelled unless rules define another outcome.',
    status: toMarketStatus(m.status),
    volumeContracts: m.volume,
    humanVolumeContracts: m.human_volume,
    botVolumeContracts: m.bot_volume,
    yesLabel: m.yes_label ? { en: m.yes_label.en, fr: m.yes_label.fr, rw: m.yes_label.rw } : undefined,
    noLabel: m.no_label ? { en: m.no_label.en, fr: m.no_label.fr, rw: m.no_label.rw } : undefined,
    yesCondition: m.yes_condition ? { en: m.yes_condition.en, fr: m.yes_condition.fr, rw: m.yes_condition.rw } : undefined,
    noCondition: m.no_condition ? { en: m.no_condition.en, fr: m.no_condition.fr, rw: m.no_condition.rw } : undefined,
    wordingComplete: m.wording_complete,
    wordingMissing: m.wording_missing,
    wordingReviewed: m.wording_reviewed,
    seriesCode: m.series_code ?? null,
    comparison: m.comparison ?? null,
    thresholdValue: m.threshold_value ?? null,
    upperThresholdValue: m.upper_threshold_value ?? null,
    unit: m.unit ?? null,
    period: m.period ?? null,
    releaseType: m.release_type ?? null,
    eventTitle: evTitle,
    eventKind: m.event_kind ?? null,
    eventStartsAt: toTimestampMs(m.event_starts_at),
    eventSourceKey: m.event_source_key ?? null,
    eventMutuallyExclusive: m.event_mutually_exclusive,
    eventMetadata: m.event_metadata,
    metadata: m.metadata,
    game: m.game
      ? {
          id: String(m.game.id),
          sport: m.game.sport,
          league: m.game.league,
          status: m.game.status,
          statusText: m.game.status_text,
          startTime: m.game.start_time,
          venue: m.game.venue ?? null,
          homeTeamName: m.game.home_team_name,
          awayTeamName: m.game.away_team_name,
          homeScore: m.game.home_score,
          awayScore: m.game.away_score,
          liveMinute: m.game.live_minute,
          matchweek: m.game.matchweek,
          season: m.game.season,
          providerRef: m.game.provider_ref,
        }
      : null,
    history,
    clarifications: [],
    lastYesPrice: Math.min(99, Math.max(1, lastPrice)),
    lastTradeYes: m.last != null ? Math.min(99, Math.max(1, m.last)) : null,
    askYes: m.ask_yes,
    askNo: m.ask_no,
    bestYesBid: m.best_yes_bid ?? null,
    bestNoBid: m.best_no_bid ?? null,
    midpointYes: m.midpoint_yes ?? null,
    bookState: m.book_state,
  };
}

export function mapBackendEvent(e: BackendEvent): MarketEvent {
  return {
    id: String(e.id),
    category: e.category,
    title: localizedFromParts(e.title, e.title_rw, e.title_en, e.title_fr),
    kicker: { en: e.category, rw: e.category, fr: e.category },
    description: localizedFromParts(
      e.description,
      e.description_rw,
      e.description_en,
      e.description_fr
    ),
    mutuallyExclusive: Boolean(e.mutually_exclusive),
    marketIds: e.markets.map((m) => String(m.id)),
    eventKind: e.event_kind ?? undefined,
    externalRef: e.external_ref ?? null,
    startsAt: e.starts_at ? Math.round(e.starts_at * 1000) : null,
    sourceKey: e.source_key ?? null,
    metadata: e.metadata,
  };
}

export function mapBackendGovernance(d: BackendMarketDetail): MarketGovernanceDetail {
  return {
    marketId: String(d.id),
    status: d.status,
    outcome: d.outcome,
    evidence: d.evidence,
    voidDue: Boolean(d.void_due),
    openAt: toTimestampMs(d.open_at),
    createdAt: toTimestampMs(d.created),
    expectedPublicationAt: toTimestampMs(d.expected_publication_at),
    latestDeterminationAt: toTimestampMs(d.latest_determination_at),
    delayPolicy: d.delay_policy,
    revisionPolicy: d.revision_policy,
    cancellationPolicy: d.cancellation_policy,
    determination: d.determination,
    viewerHasTraded: d.viewer_has_traded,
    viewerDisputed: d.viewer_disputed,
    canDispute: d.can_dispute,
    disputes: d.disputes,
    adjustments: d.adjustments,
    clarifications: d.clarifications,
    audit: d.audit,
    book: d.book,
    fullBook: d.full_book,
    openInterest: typeof d.open_interest === 'number' ? d.open_interest : undefined,
    history: Array.isArray(d.history)
      ? d.history
          .map(([tsSec, yes]) => {
            const ts = toTimestampMs(tsSec);
            return ts === null ? null : { ts, yes };
          })
          .filter((p): p is { ts: number; yes: number } => p !== null)
      : undefined,
    recentTrades: Array.isArray(d.recent_trades)
      ? d.recent_trades.map((tr) => ({
          id: String(tr.id),
          marketId: String(d.id),
          yesPrice: tr.yes_price,
          takerSide: tr.taker_side,
          qty: tr.qty,
          createdAt: toTimestampMs(tr.created) ?? 0,
        }))
      : undefined,
  };
}

export function mapBackendNotification(n: BackendNotificationRecord): AppNotification {
  const createdMs = n.created > 1e12 ? n.created : Math.round(n.created * 1000);
  const titleText = n.title_en || n.title;
  let title = 'Market settled';
  let body = titleText;
  if (n.type === 'filled') {
    title = 'Order filled';
    body = `Filled ${n.quantity ?? 0} contracts @ RWF ${n.price ?? 50} · ${titleText}`;
  } else if (n.type === 'closing_soon') {
    title = 'Closing soon';
    body = `Market closes soon: ${titleText}`;
  } else if (n.type === 'settled') {
    title = 'Market settled';
    body = `Settled (${(n.outcome ?? n.status ?? 'resolved').toUpperCase()}): ${titleText}`;
  } else if (n.type === 'price_alert') {
    title = 'Price alert triggered';
    const op = n.direction === 'below' ? '≤' : '≥';
    body = `${(n.side ?? 'yes').toUpperCase()} hit ${n.price ?? n.target_probability ?? 0}% (${op} ${n.target_probability ?? 0}%) · ${titleText}`;
  } else if (n.type === 'comment_reply') {
    title = 'New reply';
    const who = n.author_handle ? `${n.author_handle}: ` : '';
    body = `${who}${n.reply_body || titleText}`;
  } else if (n.type === 'report_resolved') {
    title = n.status === 'dismissed' ? 'Report reviewed' : 'Report resolved';
    body = titleText || `Your report has been ${n.status || 'reviewed'}.`;
  } else if (n.type === 'followed_story') {
    title = 'New in topics you follow';
    body = titleText;
  }

  return {
    id: n.id,
    userId: 'backend',
    ...(n.market_id != null ? { marketId: String(n.market_id) } : {}),
    ...(n.cluster_id != null ? { clusterId: String(n.cluster_id) } : {}),
    title,
    body,
    read: Boolean(n.read),
    createdAt: createdMs,
  };
}

function mapBackendPriceAlert(a: BackendPriceAlert): PriceAlert {
  const createdMs = a.created > 1e12 ? a.created : Math.round(a.created * 1000);
  const triggeredMs =
    a.triggered_at != null
      ? a.triggered_at > 1e12
        ? a.triggered_at
        : Math.round(a.triggered_at * 1000)
      : undefined;
  return {
    id: String(a.id),
    userId: String(a.user_id),
    marketId: String(a.market_id),
    marketTitle: a.market_title,
    side: a.side,
    direction: a.direction,
    targetProbability: a.target_probability,
    status: a.status,
    createdAt: createdMs,
    triggeredAt: triggeredMs,
    pushEnabled: Boolean(a.push_enabled ?? false),
  };
}

interface BackendSuggestionHistory {
  id: number | string;
  actor_id: number | null;
  from_status: string | null;
  to_status: string;
  note: string;
  created: number;
}

interface BackendSuggestionNote {
  id: number | string;
  author_id: number;
  author_name: string;
  body: string;
  visibility: 'internal' | 'public';
  created: number;
}

interface BackendSuggestion {
  id: number | string;
  user_id: number | string;
  author_name: string;
  question: string;
  description: string;
  category: string;
  determination_criteria: string;
  resolution_source: string;
  target_close_at: number | null;
  status: string;
  admin_note: string | null;
  clarification_response: string | null;
  published_market_id: number | null;
  interest_count: number;
  interested_by_me: boolean;
  history: BackendSuggestionHistory[];
  notes: BackendSuggestionNote[];
  created: number;
  updated: number;
}

const SUGGESTION_CATEGORIES: SuggestionCategory[] = [
  'Politics',
  'Economy',
  'Sports',
  'Business',
  'Technology',
  'Society',
  'Other',
];

const SUGGESTION_STATUSES: SuggestionStatus[] = [
  'submitted',
  'under_review',
  'needs_clarification',
  'approved',
  'rejected',
  'listed',
  'withdrawn',
];

function mapSuggestionStatus(status: string): SuggestionStatus {
  const mapped = status === 'published' ? 'listed' : status;
  if (!SUGGESTION_STATUSES.includes(mapped as SuggestionStatus)) {
    throw new Error(`Unsupported backend suggestion status "${status}"`);
  }
  return mapped as SuggestionStatus;
}

function toMilliseconds(timestamp: number): number {
  return timestamp > 1e12 ? timestamp : Math.round(timestamp * 1000);
}

export function mapBackendSuggestion(s: BackendSuggestion): MarketSuggestion {
  if (!SUGGESTION_CATEGORIES.includes(s.category as SuggestionCategory)) {
    throw new Error(`Unsupported backend suggestion category "${s.category}"`);
  }
  const status = mapSuggestionStatus(s.status);
  const history: SuggestionHistoryEntry[] = s.history.map((entry) => ({
    id: String(entry.id),
    suggestionId: String(s.id),
    actorId: entry.actor_id == null ? 'system' : String(entry.actor_id),
    actorName: entry.actor_id == null ? 'System' : `User #${entry.actor_id}`,
    fromStatus: entry.from_status == null ? null : mapSuggestionStatus(entry.from_status),
    toStatus: mapSuggestionStatus(entry.to_status),
    note: entry.note,
    createdAt: toMilliseconds(entry.created),
  }));
  const notes: SuggestionNote[] = s.notes.map((note) => ({
    id: String(note.id),
    suggestionId: String(s.id),
    adminId: String(note.author_id),
    adminName: note.author_name,
    text: note.body,
    createdAt: toMilliseconds(note.created),
  }));

  return {
    id: String(s.id),
    question: s.question,
    description: s.description,
    category: s.category as SuggestionCategory,
    closingDate:
      s.target_close_at == null
        ? undefined
        : new Date(toMilliseconds(s.target_close_at)).toISOString().slice(0, 10),
    resolutionSource: s.resolution_source || undefined,
    determinationCriteria: s.determination_criteria,
    submitterId: String(s.user_id),
    submitterName: s.author_name,
    status,
    rejectionReason: status === 'rejected' ? s.admin_note ?? undefined : undefined,
    clarificationRequest:
      status === 'needs_clarification' ? s.admin_note ?? undefined : undefined,
    submitterResponse: s.clarification_response ?? undefined,
    linkedMarketId:
      s.published_market_id == null ? undefined : String(s.published_market_id),
    interestCount: s.interest_count,
    interestedByMe: s.interested_by_me,
    adminNote: s.admin_note ?? undefined,
    history,
    notes,
    createdAt: toMilliseconds(s.created),
    updatedAt: toMilliseconds(s.updated),
  };
}

function wrapError<T = never>(err: unknown): ApiResult<T> {
  if (err instanceof ApiError) {
    return { ok: false, error: err.detail, status: err.status, source: 'backend' };
  }
  return {
    ok: false,
    error: err instanceof Error ? err.message : 'Unexpected backend error',
    source: 'backend',
  };
}

function ok<T>(data: T): ApiResult<T> {
  return { ok: true, data, source: 'backend', simulated: false };
}

function toNumericId(id: string | number): number {
  const n = typeof id === 'number' ? id : Number(id);
  if (!Number.isFinite(n)) {
    throw new ApiError(`Invalid numeric ID "${String(id)}" for backend request`, 400);
  }
  return n;
}

export class BackendAdapter implements ExchangeApiAdapter {
  readonly kind = 'backend' as const;
  private readonly http: HttpClient;

  constructor(http: HttpClient) {
    this.http = http;
  }

  async getConfig(): Promise<ApiResult<BackendConfigResponse>> {
    try {
      return ok(await this.http.get<BackendConfigResponse>('/api/config'));
    } catch (err) {
      return wrapError(err);
    }
  }

  async getHealth(): Promise<ApiResult<BackendHealthResponse>> {
    try {
      return ok(await this.http.get<BackendHealthResponse>('/api/health'));
    } catch (err) {
      return wrapError(err);
    }
  }

  async listMarkets(): Promise<ApiResult<Market[]>> {
    try {
      const rows = await this.http.get<BackendMarketSummary[]>('/api/markets');
      return ok(rows.map((m) => mapBackendMarket(m)));
    } catch (err) {
      return wrapError(err);
    }
  }

  async browseMarkets(params: BrowseMarketsParams): Promise<ApiResult<BrowseMarketsPage>> {
    try {
      const qs = new URLSearchParams();
      if (params.q?.trim()) qs.set('q', params.q.trim());
      if (params.category && params.category !== 'all') qs.set('category', params.category);
      if (params.status) qs.set('status', params.status);
      if (params.sort) qs.set('sort', params.sort);
      if (params.reverse) qs.set('reverse', 'true');
      if (params.hideSports) qs.set('hide_sports', 'true');
      if (params.frequency && params.frequency !== 'all') qs.set('frequency', params.frequency);
      if (typeof params.limit === 'number') qs.set('limit', String(params.limit));
      if (typeof params.offset === 'number') qs.set('offset', String(params.offset));
      const payload = await this.http.get<{
        items: Array<{
          group_key: string;
          event: BackendEvent | null;
          markets: BackendMarketSummary[];
          primary_market_id: number;
          total_volume: number;
        }>;
        total: number;
        limit: number;
        offset: number;
        has_more: boolean;
      }>(`/api/markets/browse?${qs.toString()}`);
      return ok({
        items: payload.items.map((g) => ({
          groupKey: g.group_key,
          event: g.event ? mapBackendEvent(g.event) : undefined,
          markets: g.markets.map((m) => mapBackendMarket(m)),
          primaryMarketId: String(g.primary_market_id),
          totalVolume: g.total_volume,
        })),
        total: payload.total,
        limit: payload.limit,
        offset: payload.offset,
        hasMore: payload.has_more,
      });
    } catch (err) {
      return wrapError(err);
    }
  }

  async listEvents(): Promise<ApiResult<MarketEvent[]>> {
    try {
      const rows = await this.http.get<BackendEvent[]>('/api/events');
      return ok(rows.map(mapBackendEvent));
    } catch (err) {
      return wrapError(err);
    }
  }

  async getMarketDetail(marketId: string): Promise<ApiResult<MarketGovernanceDetail>> {
    try {
      const detail = await this.http.get<BackendMarketDetail>(`/api/markets/${toNumericId(marketId)}`);
      return ok(mapBackendGovernance(detail));
    } catch (err) {
      return wrapError(err);
    }
  }

  async register(input: { name: string; phone: string; password: string; adult: boolean }) {
    try {
      return ok(await this.http.post<{ ok: true }>('/api/register', input));
    } catch (err) {
      return wrapError(err);
    }
  }

  async login(input: { phone: string; password: string }) {
    try {
      return ok(await this.http.post<{ ok: true }>('/api/login', input));
    } catch (err) {
      return wrapError(err);
    }
  }

  async logout(pushEndpoint?: string) {
    try {
      return ok(await this.http.post<{ ok: true }>(
        '/api/logout',
        pushEndpoint ? { endpoint: pushEndpoint } : undefined
      ));
    } catch (err) {
      return wrapError(err);
    }
  }

  async getMe() {
    try {
      return ok(await this.http.get<BackendMeResponse>('/api/me'));
    } catch (err) {
      return wrapError(err);
    }
  }

  async getPortfolio() {
    try {
      return ok(await this.http.get<BackendPortfolioResponse>('/api/portfolio'));
    } catch (err) {
      return wrapError(err);
    }
  }

  async startPhoneVerification() {
    try {
      return ok(
        await this.http.post<{
          ok: boolean;
          code?: string;
          provider?: string;
          simulated?: boolean;
        }>('/api/phone-verification/start')
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async verifyPhone(code: string) {
    try {
      return ok(await this.http.post<{ ok: boolean }>('/api/phone-verification/verify', { code }));
    } catch (err) {
      return wrapError(err);
    }
  }

  async requestPasswordReset(phone: string) {
    try {
      return ok(
        await this.http.post<{
          ok: boolean;
          token?: string;
          provider?: string;
          simulated?: boolean;
        }>('/api/password-reset/request', {
          phone,
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async confirmPasswordReset(token: string, password: string) {
    try {
      return ok(
        await this.http.post<{ ok: boolean }>('/api/password-reset/confirm', { token, password })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async submitKyc(input: { nationalId: string; birthDate: string }) {
    try {
      return ok(
        await this.http.post<{ status: 'pending' | 'verified' }>('/api/kyc', {
          national_id: input.nationalId,
          birth_date: input.birthDate,
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async setDepositLimit(amount: number) {
    try {
      return ok(await this.http.post<{ ok: true }>('/api/limits/deposit', { amount }));
    } catch (err) {
      return wrapError(err);
    }
  }

  async selfExclude(days: number) {
    try {
      return ok(await this.http.post<{ ok: true }>('/api/limits/exclude', { days }));
    } catch (err) {
      return wrapError(err);
    }
  }

  async quoteBuy(input: {
    marketId: string;
    side: Side;
    amount: number;
    maxPrice: number;
  }): Promise<ApiResult<BuyQuote>> {
    try {
      const q = await this.http.post<{
        market_id: number;
        side: Side;
        amount: number;
        max_price: number;
        contracts: number;
        average_price: number | null;
        estimated_cost: number;
        max_cost: number;
        fee: number;
        payout: number;
        profit: number;
      }>('/api/quote', {
        market_id: toNumericId(input.marketId),
        side: input.side,
        amount: input.amount,
        max_price: input.maxPrice,
      });
      return ok({
        marketId: String(q.market_id),
        side: q.side,
        amount: q.amount,
        maxPrice: q.max_price,
        contracts: q.contracts,
        averagePrice: q.average_price,
        estimatedCost: q.estimated_cost,
        maxCost: q.max_cost,
        fee: q.fee,
        payout: q.payout,
        profit: q.profit,
      });
    } catch (err) {
      return wrapError(err);
    }
  }

  async quoteCashout(input: {
    marketId: string;
    side: Side;
    qty: number;
  }): Promise<ApiResult<CashoutQuote>> {
    try {
      const q = await this.http.post<{
        market_id: number;
        side: Side;
        requested: number;
        contracts: number;
        average_price: number | null;
        fee: number;
        receive: number;
        unfilled: number;
      }>('/api/quote/cashout', {
        market_id: toNumericId(input.marketId),
        side: input.side,
        qty: input.qty,
      });
      return ok({
        marketId: String(q.market_id),
        side: q.side,
        requested: q.requested,
        contracts: q.contracts,
        averagePrice: q.average_price,
        fee: q.fee,
        receive: q.receive,
        unfilled: q.unfilled,
      });
    } catch (err) {
      return wrapError(err);
    }
  }

  async getOrderConstraints(input: {
    marketId: string;
    side: Side;
    price: number;
  }) {
    try {
      const clampedPrice = Math.max(1, Math.min(99, Math.round(input.price)));
      const data = await this.http.get<{
        market_id: number;
        side: Side;
        price: number;
        max_order_size: number | null;
        available_liquidity: number;
        maker_quote_size: number;
        trader_liquidity: number;
        mm_configured_size: number | null;
        mm_max_order_size: number | null;
        total_book_depth: number;
        best_ask: number | null;
      }>(
        `/api/markets/${toNumericId(input.marketId)}/constraints?side=${encodeURIComponent(input.side)}&price=${clampedPrice}`
      );
      return ok(data);
    } catch (err) {
      return wrapError(err);
    }
  }

  async placeOrder(input: {
    marketId: string;
    side: Side;
    price: number;
    qty: number;
    tif?: TimeInForce | 'fok';
    postOnly?: boolean;
    contractType?: string;
    legs?: unknown[];
  }): Promise<ApiResult<OrderResult>> {
    try {
      const r = await this.http.post<{
        order_id: number;
        filled: number;
        resting: number;
        cancelled: number;
        fills: Array<{ qty: number; price: number }>;
      }>('/api/orders', {
        market_id: toNumericId(input.marketId),
        side: input.side,
        price: input.price,
        qty: input.qty,
        tif: input.tif ?? 'gtc',
        post_only: Boolean(input.postOnly),
        contract_type: input.contractType ?? 'moneyline',
        ...(input.legs && input.legs.length > 0 ? { legs: input.legs } : {}),
      });
      const fills = Array.isArray(r.fills) ? r.fills : [];
      const spent = fills.reduce((sum, f) => sum + f.qty * f.price, 0);
      return ok({
        ok: true,
        orderId: String(r.order_id ?? ''),
        filled: r.filled ?? 0,
        resting: r.resting ?? 0,
        cancelled: r.cancelled ?? 0,
        nettedPairs: 0,
        nettedAmount: 0,
        totalSpent: spent,
        totalFees: r.filled ?? 0,
        state: undefined as never,
      });
    } catch (err) {
      return wrapError(err);
    }
  }

  async quickBet(input: {
    marketId: string;
    side: Side;
    amount: number;
    maxPrice: number;
  }): Promise<ApiResult<OrderResult>> {
    try {
      const r = await this.http.post<{
        order_id: number;
        filled: number;
        resting: number;
        cancelled: number;
        cost: number;
        fee: number;
        payout: number;
      }>('/api/quick-bets', {
        market_id: toNumericId(input.marketId),
        side: input.side,
        amount: input.amount,
        max_price: input.maxPrice,
      });
      return ok({
        ok: true,
        orderId: String(r.order_id),
        filled: r.filled,
        resting: r.resting,
        cancelled: r.cancelled,
        nettedPairs: 0,
        nettedAmount: 0,
        totalSpent: Math.max(0, r.cost - r.fee),
        totalFees: r.fee,
        state: undefined as never,
      });
    } catch (err) {
      return wrapError(err);
    }
  }

  async cashout(input: {
    marketId: string;
    side: Side;
    qty: number;
  }): Promise<ApiResult<OrderResult>> {
    try {
      const r = await this.http.post<{
        order_id: number;
        filled: number;
        resting: number;
        cancelled: number;
        receive: number;
      }>('/api/positions/cashout', {
        market_id: toNumericId(input.marketId),
        side: input.side,
        qty: input.qty,
      });
      return ok({
        ok: true,
        orderId: String(r.order_id),
        filled: r.filled,
        resting: r.resting,
        cancelled: r.cancelled,
        nettedPairs: r.filled,
        nettedAmount: r.filled * PAYOUT,
        totalSpent: Math.max(0, r.filled * PAYOUT - r.receive - r.filled),
        totalFees: r.filled,
        state: undefined as never,
      });
    } catch (err) {
      return wrapError(err);
    }
  }

  async cancelOrder(orderId: string) {
    try {
      return ok(await this.http.delete<{ ok: true }>(`/api/orders/${toNumericId(orderId)}`));
    } catch (err) {
      return wrapError(err);
    }
  }

  async deposit(input: { amount: number; method: PaymentMethod; accountHint?: string }) {
    try {
      return ok(
        await this.http.post<{ id: number; status: 'pending' | 'success' | 'failed'; rail?: string }>(
          '/api/deposit',
          {
            amount: input.amount,
            method: input.method,
            rail: input.method,
            account_hint: input.accountHint ?? '',
          }
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async withdraw(input: { amount: number; method: PaymentMethod; accountHint?: string }) {
    try {
      return ok(
        await this.http.post<{ id: number; status: 'pending' | 'success' | 'failed'; rail?: string }>(
          '/api/withdraw',
          {
            amount: input.amount,
            method: input.method,
            rail: input.method,
            account_hint: input.accountHint ?? '',
          }
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async refreshPayment(paymentId: number | string) {
    try {
      return ok(
        await this.http.post<{ status: 'pending' | 'success' | 'failed' }>(
          `/api/payments/${toNumericId(paymentId)}/refresh`
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async fileDispute(marketId: string, reason: string) {
    try {
      return ok(
        await this.http.post<{ id: number; status: 'disputed' }>(
          `/api/markets/${toNumericId(marketId)}/disputes`,
          { reason }
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  // Admin Auth & Governance
  async adminLogin(input: { phone: string; password: string; totpCode?: string }) {
    try {
      return ok(
        await this.http.post<{ ok: boolean; role: AdminRole }>('/api/admin/login', {
          phone: input.phone,
          password: input.password,
          totp_code: input.totpCode,
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async getAdminMe() {
    try {
      return ok(await this.http.get<BackendAdminAccount>('/api/admin/me'));
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminTotpSetup() {
    try {
      return ok(await this.http.post<{ secret: string; uri: string }>('/api/admin/totp/setup'));
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminTotpEnable(code: string, replace = false) {
    try {
      return ok(
        await this.http.post<{
          ok: boolean;
          already_enabled?: boolean;
          replacement_required?: boolean;
          secret?: string;
          uri?: string;
        }>('/api/admin/totp/enable', { code, replace })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminOverview() {
    try {
      return ok(await this.http.get<BackendAdminOverview>('/api/admin/overview'));
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminDashboard() {
    try {
      return ok(await this.http.get<BackendAdminDashboard>('/api/admin/dashboard'));
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminDecideKyc(userId: number, decision: 'approve' | 'reject', reason?: string) {
    try {
      const payload = reason && reason.trim() ? { reason: reason.trim() } : undefined;
      return ok(await this.http.post<{ ok: true }>(`/api/admin/kyc/${userId}/${decision}`, payload));
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminReconcilePayments() {
    try {
      return ok(await this.http.post<{ results: string[] }>('/api/admin/reconcile'));
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminListMarkets() {
    try {
      return ok(await this.http.get<BackendMarketSummary[]>('/api/admin/markets'));
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminCreateEvent(input: CreateEventInput) {
    try {
      return ok(
        await this.http.post<{ id: number }>('/api/admin/events', {
          category: input.category,
          title: input.title,
          title_rw: input.titleRw ?? '',
          title_en: input.titleEn ?? '',
          title_fr: input.titleFr ?? '',
          description: input.description,
          description_rw: input.descriptionRw ?? '',
          description_en: input.descriptionEn ?? '',
          description_fr: input.descriptionFr ?? '',
          mutually_exclusive: input.mutuallyExclusive,
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminCreateMarket(input: CreateMarketDraftInput) {
    try {
      return ok(
        await this.http.post<{ id: number; status: 'draft' }>('/api/admin/markets', {
          category: input.category,
          title: input.title,
          title_rw: input.titleRw ?? '',
          title_en: input.titleEn ?? '',
          title_fr: input.titleFr ?? '',
          rules: input.rules,
          rules_rw: input.rulesRw ?? '',
          rules_en: input.rulesEn ?? '',
          rules_fr: input.rulesFr ?? '',
          source: input.source,
          closes_at: Math.floor(input.closesAtMs / 1000),
          opens_at: input.opensAtMs ? Math.floor(input.opensAtMs / 1000) : 0,
          event_id: input.eventId ? Number(input.eventId) : null,
          expected_publication_at: input.expectedPublicationAtMs
            ? Math.floor(input.expectedPublicationAtMs / 1000)
            : null,
          latest_determination_at: input.latestDeterminationAtMs
            ? Math.floor(input.latestDeterminationAtMs / 1000)
            : null,
          delay_policy: input.delayPolicy,
          revision_policy: input.revisionPolicy,
          cancellation_policy: input.cancellationPolicy,
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminEditMarket(marketId: string | number, input: CreateMarketDraftInput) {
    try {
      return ok(
        await this.http.put<{ status: ExtendedMarketStatus }>(
          `/api/admin/markets/${toNumericId(marketId)}`,
          {
            category: input.category,
            title: input.title,
            title_rw: input.titleRw ?? '',
            title_en: input.titleEn ?? '',
            title_fr: input.titleFr ?? '',
            rules: input.rules,
            rules_rw: input.rulesRw ?? '',
            rules_en: input.rulesEn ?? '',
            rules_fr: input.rulesFr ?? '',
            source: input.source,
            closes_at: Math.floor(input.closesAtMs / 1000),
            opens_at: input.opensAtMs ? Math.floor(input.opensAtMs / 1000) : 0,
            event_id: input.eventId ? Number(input.eventId) : null,
            expected_publication_at: input.expectedPublicationAtMs
              ? Math.floor(input.expectedPublicationAtMs / 1000)
              : null,
            latest_determination_at: input.latestDeterminationAtMs
              ? Math.floor(input.latestDeterminationAtMs / 1000)
              : null,
            delay_policy: input.delayPolicy,
            revision_policy: input.revisionPolicy,
            cancellation_policy: input.cancellationPolicy,
          }
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminCloneMarket(marketId: string | number, opensAtMs: number, closesAtMs: number) {
    try {
      return ok(
        await this.http.post<{ id: number; status: 'draft' }>(
          `/api/admin/markets/${toNumericId(marketId)}/clone`,
          { opens_at: Math.floor(opensAtMs / 1000), closes_at: Math.floor(closesAtMs / 1000) }
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminImportMarkets(csvText: string) {
    try {
      return ok(
        await this.http.post<{ ids: number[] }>('/api/admin/markets/import', {
          csv_text: csvText,
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminScheduleMarket(marketId: string | number, opensAtMs: number, closesAtMs: number) {
    try {
      return ok(
        await this.http.post<{ status: 'scheduled' }>(
          `/api/admin/markets/${toNumericId(marketId)}/schedule`,
          { opens_at: Math.floor(opensAtMs / 1000), closes_at: Math.floor(closesAtMs / 1000) }
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminOpenMarket(marketId: string | number) {
    try {
      return ok(
        await this.http.post<{ status: 'open' }>(`/api/admin/markets/${toNumericId(marketId)}/open`)
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminPauseMarket(marketId: string | number) {
    try {
      return ok(
        await this.http.post<{ status: 'paused' }>(
          `/api/admin/markets/${toNumericId(marketId)}/pause`
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminResumeMarket(marketId: string | number) {
    try {
      return ok(
        await this.http.post<{ status: 'open' }>(
          `/api/admin/markets/${toNumericId(marketId)}/resume`
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminCloseMarket(marketId: string | number) {
    try {
      return ok(
        await this.http.post<{ status: 'closed' }>(
          `/api/admin/markets/${toNumericId(marketId)}/close`
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminAddClarification(
    marketId: string | number,
    text: string,
    localized?: { textRw?: string; textEn?: string; textFr?: string }
  ) {
    try {
      return ok(
        await this.http.post<{ id: number }>(
          `/api/admin/markets/${toNumericId(marketId)}/clarifications`,
          {
            text,
            text_rw: localized?.textRw ?? '',
            text_en: localized?.textEn ?? '',
            text_fr: localized?.textFr ?? '',
          }
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminProposeDetermination(marketId: string | number, input: ProposeDeterminationInput) {
    try {
      return ok(
        await this.http.post<ProposeDeterminationResponse>(
          `/api/admin/markets/${toNumericId(marketId)}/determine`,
          {
            outcome: input.outcome,
            observed_value: input.observedValue,
            source_url: input.sourceUrl,
            evidence_copy: input.evidenceCopy,
            raw_payload_id: input.rawPayloadId ?? null,
            checklist: input.checklist ?? null,
            secondary_source: input.secondarySource?.trim() || null,
            secondary_value: input.secondaryValue?.trim() || null,
            mismatch_override_reason: input.mismatchOverrideReason?.trim() || null,
          }
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminRejectDetermination(
    marketId: string | number,
    determinationId: number,
    reason: string
  ) {
    try {
      return ok(
        await this.http.post<{ status: 'rejected' }>(
          `/api/admin/markets/${toNumericId(marketId)}/determinations/${determinationId}/reject`,
          { reason }
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminApproveDetermination(marketId: string | number, determinationId: number) {
    try {
      return ok(
        await this.http.post<{ status: 'determined'; dispute_until: number }>(
          `/api/admin/markets/${toNumericId(marketId)}/determinations/${determinationId}/approve`
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminDecideDispute(
    marketId: string | number,
    disputeId: number,
    action: 'dismiss' | 'uphold',
    reason: string
  ) {
    try {
      return ok(
        await this.http.post<{ status: 'resolved' }>(
          `/api/admin/markets/${toNumericId(marketId)}/disputes/${disputeId}`,
          { action, reason }
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminProposeAdjustment(
    marketId: string | number,
    userId: number,
    amount: number,
    reason: string
  ) {
    try {
      return ok(
        await this.http.post<{ id: number; status: 'proposed' }>(
          `/api/admin/markets/${toNumericId(marketId)}/adjustments`,
          { user_id: userId, amount, reason }
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminApproveAdjustment(marketId: string | number, adjustmentId: number) {
    try {
      return ok(
        await this.http.post<{ status: 'approved' }>(
          `/api/admin/markets/${toNumericId(marketId)}/adjustments/${adjustmentId}/approve`
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminGetLiquidity() {
    try {
      return ok(await this.http.get<BackendLiquidityStatus>('/api/admin/liquidity'));
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminConfigureLiquidity(input: ConfigureLiquidityInput) {
    try {
      return ok(
        await this.http.post<{ ok: true }>('/api/admin/liquidity/markets', {
          market_id: toNumericId(input.marketId),
          fair_price: input.fairPrice,
          spread: input.spread,
          size: input.size,
          inventory_cap: input.inventoryCap,
          max_loss: input.maxLoss,
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminSetLiquidityEnabled(enabled: boolean) {
    try {
      return ok(
        await this.http.post<{ enabled: boolean }>('/api/admin/liquidity/enabled', { enabled })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  // Admin Users, Finance, Risk, Connectors, Webhooks, API Keys, Audit (Phases 4-6)
  async adminListUsers(query = '') {
    try {
      return ok(
        await this.http.get<BackendAdminUser[]>('/api/admin/users', {
          query: query ? { q: query } : undefined,
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminGetUser(userId: number) {
    try {
      return ok(await this.http.get<BackendAdminUserDetail>(`/api/admin/users/${userId}`));
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminSetUserLimit(userId: number, depositLimit: number, reason: string) {
    try {
      return ok(
        await this.http.post<{ deposit_limit: number }>(`/api/admin/users/${userId}/limits`, {
          deposit_limit: depositLimit,
          reason,
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminSuspendUser(userId: number, days: number, reason: string) {
    try {
      return ok(
        await this.http.post<{ excluded_until: number }>(`/api/admin/users/${userId}/suspend`, {
          days,
          reason,
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminListRoles() {
    try {
      return ok(await this.http.get<{ roles: AdminRole[] }>('/api/admin/roles'));
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminAssignRole(userId: number, role: AdminRole, reason: string) {
    try {
      return ok(
        await this.http.post<{ role: AdminRole }>(`/api/admin/users/${userId}/role`, {
          role,
          reason,
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminGetFinance() {
    try {
      return ok(await this.http.get<BackendAdminFinance>('/api/admin/finance'));
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminGetRisk() {
    try {
      return ok(await this.http.get<BackendAdminRisk>('/api/admin/risk'));
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminSetRiskLimit(input: {
    userId: number;
    marketId: number;
    positionLimit: number;
    reason: string;
  }) {
    try {
      return ok(
        await this.http.post<{ ok: boolean }>('/api/admin/risk/limits', {
          user_id: input.userId,
          market_id: input.marketId,
          position_limit: input.positionLimit,
          reason: input.reason,
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminSetEmergencyStop(enabled: boolean, reason: string) {
    try {
      return ok(
        await this.http.post<{ enabled: boolean }>('/api/admin/risk/emergency-stop', {
          enabled,
          reason,
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminGetSettings() {
    try {
      return ok(await this.http.get<BackendAdminSettings>('/api/admin/settings'));
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminGetAudit() {
    try {
      return ok(await this.http.get<BackendAdminAudit>('/api/admin/audit'));
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminGetConnectors() {
    try {
      return ok(
        await this.http.get<{
          registry: BackendConnectorDefinition[];
          instances: BackendConnectorInstance[];
        }>('/api/admin/connectors')
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminCreateConnector(input: {
    type: string;
    name: string;
    enabled: boolean;
    config: Record<string, string | number | boolean>;
  }) {
    try {
      return ok(await this.http.post<{ id: number }>('/api/admin/connectors', input));
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminUpdateConnector(
    connectorId: number,
    input: {
      name: string;
      enabled: boolean;
      config: Record<string, string | number | boolean>;
    }
  ) {
    try {
      return ok(
        await this.http.put<{ ok: boolean }>(`/api/admin/connectors/${connectorId}`, input)
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminTestConnector(connectorId: number) {
    try {
      return ok(
        await this.http.post<{
          ok: boolean;
          status?: string;
          detail?: string;
          value?: string;
          proposed_outcome?: string;
        }>(`/api/admin/connectors/${connectorId}/test`)
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminRunConnector(connectorId: number) {
    try {
      return ok(
        await this.http.post<Record<string, unknown>>(`/api/admin/connectors/${connectorId}/run`)
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminGetConnectorRuns(connectorId: number) {
    try {
      return ok(
        await this.http.get<BackendConnectorRun[]>(`/api/admin/connectors/${connectorId}/runs`)
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminGetConnectorProposals() {
    try {
      return ok(
        await this.http.get<BackendConnectorProposal[]>('/api/admin/connectors/proposals')
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminPromoteConnectorProposal(
    proposalId: number,
    input?: { evidenceCopy?: string; checklist?: Record<string, boolean> }
  ) {
    try {
      return ok(
        await this.http.post<ProposeDeterminationResponse>(
          `/api/admin/connectors/proposals/${proposalId}/promote`,
          {
            evidence_copy: input?.evidenceCopy ?? null,
            checklist: input?.checklist ?? null,
          }
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminCaptureEvidence(input: {
    url?: string;
    contentBase64?: string;
    contentType?: string;
    sourceUrl?: string;
  }) {
    try {
      return ok(
        await this.http.post<BackendEvidenceCaptureResult>('/api/admin/evidence/capture', {
          url: input.url ?? null,
          content_base64: input.contentBase64 ?? null,
          content_type: input.contentType ?? null,
          source_url: input.sourceUrl ?? null,
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  getEvidenceDownloadUrl(payloadId: number): string {
    return `${this.http.getBaseUrl()}/api/admin/evidence/${payloadId}`;
  }

  async adminListObservations(filters?: { source?: string; seriesCode?: string }) {
    try {
      return ok(
        await this.http.get<BackendObservation[]>('/api/admin/observations', {
          query: {
            source: filters?.source,
            series_code: filters?.seriesCode,
          },
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminCreateObservation(input: ManualObservationCreateInput) {
    try {
      return ok(
        await this.http.post<{
          id: number;
          release_type: string;
          value: string;
          changed: boolean;
          revision_detected: boolean;
        }>('/api/admin/observations', {
          source: input.source,
          series_code: input.seriesCode,
          period: input.period,
          value: input.value,
          unit: input.unit ?? 'pct_yoy',
          source_url: input.sourceUrl,
          raw_payload_id: input.rawPayloadId,
          mom_value: input.momValue ?? null,
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminRunNisrCpi(input: NisrCpiRunInput) {
    try {
      return ok(
        await this.http.post<NisrCpiRunResult>('/api/admin/sources/nisr_cpi/run', {
          period: input.period,
          url: input.url ?? null,
          html_base64: input.htmlBase64 ?? null,
          pdf_base64: input.pdfBase64 ?? null,
          fetch_remote: Boolean(input.fetchRemote),
          auto_propose: Boolean(input.autoPropose),
          market_ids: input.marketIds ?? null,
          checklist: input.checklist ?? null,
          dry_run: Boolean(input.dryRun),
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async getRplMatches() {
    try {
      return ok(await this.http.get<BackendRplMatchesResponse>('/api/rpl/matches'));
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminRunRplSource(input: {
    target?: 'fixtures' | 'standings';
    url?: string;
    htmlText?: string;
    standingsHtmlText?: string;
    fetchRemote?: boolean;
    syncKickoffs?: boolean;
    dryRun?: boolean;
  }) {
    try {
      return ok(
        await this.http.post<RwandaSourceRunResponse>('/api/admin/sources/rpl/run', {
          target: input.target ?? 'fixtures',
          url: input.url ?? null,
          html_text: input.htmlText ?? null,
          standings_html_text: input.standingsHtmlText ?? null,
          fetch_remote: Boolean(input.fetchRemote),
          sync_kickoffs: input.syncKickoffs ?? true,
          dry_run: Boolean(input.dryRun),
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminRunBnrFx(input: {
    period?: string;
    url?: string;
    rawText?: string;
    currency?: string;
    fetchRemote?: boolean;
    dryRun?: boolean;
  }) {
    try {
      return ok(
        await this.http.post<RwandaSourceRunResponse>('/api/admin/sources/bnr_fx/run', {
          period: input.period ?? null,
          url: input.url ?? null,
          raw_text: input.rawText ?? null,
          currency: input.currency ?? 'USD',
          fetch_remote: Boolean(input.fetchRemote),
          dry_run: Boolean(input.dryRun),
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminRunBnrCbr(input: {
    period: string;
    url?: string;
    htmlText: string;
    anchorPct?: string;
    dryRun?: boolean;
  }) {
    try {
      return ok(
        await this.http.post<RwandaSourceRunResponse>('/api/admin/sources/bnr_cbr/run', {
          period: input.period,
          url: input.url ?? null,
          html_text: input.htmlText,
          anchor_pct: input.anchorPct ?? '9.50',
          dry_run: Boolean(input.dryRun),
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminRunOpenMeteo(input: {
    period?: string;
    url?: string;
    rawText?: string;
    fetchRemote?: boolean;
    dryRun?: boolean;
  }) {
    try {
      return ok(
        await this.http.post<RwandaSourceRunResponse>('/api/admin/sources/open_meteo/run', {
          period: input.period ?? null,
          url: input.url ?? null,
          raw_text: input.rawText ?? null,
          fetch_remote: Boolean(input.fetchRemote),
          dry_run: Boolean(input.dryRun),
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminRunRse(input: {
    period?: string;
    url?: string;
    htmlText?: string;
    fetchRemote?: boolean;
    dryRun?: boolean;
  }) {
    try {
      return ok(
        await this.http.post<RwandaSourceRunResponse>('/api/admin/sources/rse/run', {
          period: input.period ?? null,
          url: input.url ?? null,
          html_text: input.htmlText ?? null,
          fetch_remote: Boolean(input.fetchRemote),
          dry_run: Boolean(input.dryRun),
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminRunWorldBank(input: {
    url?: string;
    rawText?: string;
    fetchRemote?: boolean;
    dryRun?: boolean;
  }) {
    try {
      return ok(
        await this.http.post<RwandaSourceRunResponse>('/api/admin/sources/worldbank/run', {
          url: input.url ?? null,
          raw_text: input.rawText ?? null,
          fetch_remote: Boolean(input.fetchRemote),
          dry_run: Boolean(input.dryRun),
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminBnrMpcHalt(input?: { marketId?: number; reason?: string }) {
    try {
      return ok(
        await this.http.post<{
          halted: Array<{
            market_id: number;
            previous_status: string;
            status: string;
            orders_cancelled: number;
          }>;
        }>('/api/admin/bnr/mpc-halt', {
          market_id: input?.marketId ?? null,
          reason: input?.reason ?? 'Scheduled pre-MPC communiqué trading halt (08:00 CAT)',
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminGetAutomationGates() {
    try {
      return ok(
        await this.http.get<BackendAutomationGatesResponse>('/api/admin/automation-gates')
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminToggleAutomationGate(sourceKey: string, enabled: boolean) {
    try {
      return ok(
        await this.http.post<{ source_key: string; auto_propose_enabled: boolean }>(
          `/api/admin/automation-gates/${encodeURIComponent(sourceKey)}`,
          { enabled }
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminPromoteObservation(
    obsId: number,
    input: { marketId: number; evidenceCopy?: string; checklist?: Record<string, boolean> }
  ) {
    try {
      return ok(
        await this.http.post<ProposeDeterminationResponse>(
          `/api/admin/observations/${obsId}/promote`,
          {
            market_id: input.marketId,
            evidence_copy: input.evidenceCopy ?? null,
            checklist: input.checklist ?? null,
          }
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminGetPublicationCalendar() {
    try {
      return ok(
        await this.http.get<BackendPublicationCalendarResponse>('/api/admin/publication-calendar')
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminGetWebhooks() {
    try {
      return ok(await this.http.get<BackendWebhookRecord[]>('/api/admin/webhooks'));
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminCreateWebhook(input: { url: string; secret: string; eventTypes: string[] }) {
    try {
      return ok(
        await this.http.post<{ id: number }>('/api/admin/webhooks', {
          url: input.url,
          secret: input.secret,
          event_types: input.eventTypes,
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminTestWebhook(webhookId: number) {
    try {
      return ok(
        await this.http.post<{ status: string; attempts: number; last_error: string | null }>(
          `/api/admin/webhooks/${webhookId}/test`
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminGetApiKeys() {
    try {
      return ok(await this.http.get<BackendApiKeyRecord[]>('/api/admin/api-keys'));
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminCreateApiKey(input: { name: string; scopes: string[]; rateLimit: number }) {
    try {
      return ok(
        await this.http.post<{ id: number; key: string }>('/api/admin/api-keys', {
          name: input.name,
          scopes: input.scopes,
          rate_limit: input.rateLimit,
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminRevokeApiKey(keyId: number) {
    try {
      return ok(await this.http.delete<{ ok: boolean }>(`/api/admin/api-keys/${keyId}`));
    } catch (err) {
      return wrapError(err);
    }
  }

  // Public NBA & Admin Data Sources / Bulk Determinations / Logos / Live Risk (commit 8da59bb)
  async getNbaGames(date = '') {
    try {
      return ok(
        await this.http.get<BackendNbaGamesResponse>('/api/nba/games', {
          query: date ? { date } : undefined,
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async getNbaGame(gameId: number) {
    try {
      return ok(await this.http.get<BackendNbaGameDetail>(`/api/nba/games/${gameId}`));
    } catch (err) {
      return wrapError(err);
    }
  }

  async getNbaStandings() {
    try {
      return ok(await this.http.get<BackendNbaStandingsResponse>('/api/nba/standings'));
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminGetDataSources() {
    try {
      return ok(
        await this.http.get<{
          registry: Record<string, BackendDataSourceDefinition>;
          instances: BackendDataSourceInstance[];
        }>('/api/admin/data-sources')
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminCreateDataSource(input: BackendDataSourceSaveInput) {
    try {
      return ok(
        await this.http.post<{ id: number }>('/api/admin/data-sources', {
          source_key: input.sourceKey,
          name: input.name,
          enabled: input.enabled,
          config: input.config,
          request_limit: input.requestLimit ?? 3000,
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminUpdateDataSource(sourceId: number, input: BackendDataSourceSaveInput) {
    try {
      return ok(
        await this.http.put<{ ok: boolean }>(`/api/admin/data-sources/${sourceId}`, {
          source_key: input.sourceKey,
          name: input.name,
          enabled: input.enabled,
          config: input.config,
          request_limit: input.requestLimit ?? 3000,
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminTestDataSource(sourceId: number) {
    try {
      return ok(
        await this.http.post<{ ok: boolean; status?: string }>(
          `/api/admin/data-sources/${sourceId}/test`
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminSyncDataSource(sourceId: number) {
    try {
      return ok(
        await this.http.post<{
          ok: boolean;
          status?: string;
          requests_used?: number;
          records_changed?: number;
        }>(`/api/admin/data-sources/${sourceId}/sync`)
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminSyncDataSourceLive(sourceId: number) {
    try {
      return ok(
        await this.http.post<{
          ok: boolean;
          requests_used?: number;
          records_changed?: number;
        }>(`/api/admin/data-sources/${sourceId}/sync/live`)
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminGetDataSourceRuns(sourceId: number) {
    try {
      return ok(
        await this.http.get<BackendDataSourceRun[]>(`/api/admin/data-sources/${sourceId}/runs`)
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminSetLogosEnabled(enabled: boolean) {
    try {
      return ok(
        await this.http.post<{ enabled: boolean }>('/api/admin/settings/logos', { enabled })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminGetPendingDeterminations() {
    try {
      return ok(
        await this.http.get<BackendPendingDetermination[]>('/api/admin/determinations/pending')
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminApproveDeterminationsBulk(items: BulkDeterminationApprovalItem[]) {
    try {
      return ok(
        await this.http.post<{
          approved: Array<{ market_id: number; determination_id: number; dispute_until: number }>;
        }>('/api/admin/determinations/approve-bulk', {
          items: items.map((item) => ({
            market_id: item.marketId,
            determination_id: item.determinationId,
          })),
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminGetNbaMarkets() {
    try {
      return ok(await this.http.get<BackendAdminNbaMarket[]>('/api/admin/nba/markets'));
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminPublishNbaMarkets(input: BulkGamePublishInput) {
    try {
      return ok(
        await this.http.post<BulkGamePublishResult>('/api/admin/nba/markets/publish', {
          game_ids: input.gameIds,
          fair_price: input.fairPrice,
          spread: input.spread,
          size: input.size,
          inventory_cap: input.inventoryCap,
          max_loss: input.maxLoss,
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminSetNbaLiveRisk(positionLimit: number) {
    try {
      return ok(
        await this.http.post<{ position_limit: number }>('/api/admin/nba/live-risk', {
          position_limit: positionLimit,
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async listSuggestions(filters?: {
    category?: SuggestionCategory | 'All';
    status?: SuggestionStatus | 'all';
    q?: string;
    pagination?: PaginationParams;
  }): Promise<ApiResult<PaginatedResult<MarketSuggestion>>> {
    try {
      const response = await this.http.get<{
        items: BackendSuggestion[];
        total: number;
        page: number;
        page_size: number;
      }>('/api/suggestions', {
          query: {
            category: filters?.category,
            status:
              filters?.status === 'listed' ? 'published' : filters?.status,
            q: filters?.q,
            page: filters?.pagination?.page,
            page_size: filters?.pagination?.pageSize,
          },
        });
      return ok({
        items: response.items.map(mapBackendSuggestion),
        total: response.total,
        page: response.page,
        pageSize: response.page_size,
      });
    } catch (err) {
      return wrapError(err);
    }
  }

  async createSuggestion(input: {
    question: string;
    description: string;
    category: SuggestionCategory;
    determinationCriteria: string;
    resolutionSource?: string;
    closingDate?: string;
  }): Promise<ApiResult<MarketSuggestion>> {
    try {
      const response = await this.http.post<BackendSuggestion>('/api/suggestions', {
        question: input.question,
        description: input.description,
        category: input.category,
        determination_criteria: input.determinationCriteria,
        resolution_source: input.resolutionSource ?? '',
        target_close_at: input.closingDate
          ? new Date(`${input.closingDate}T23:59:59.999Z`).getTime() / 1000
          : null,
      });
      return ok(mapBackendSuggestion(response));
    } catch (err) {
      return wrapError(err);
    }
  }

  async toggleSuggestionInterest(
    suggestionId: string
  ): Promise<ApiResult<{ interestedByMe: boolean; interestCount: number }>> {
    try {
      const response = await this.http.post<{
        interested_by_me: boolean;
        interest_count: number;
      }>(`/api/suggestions/${toNumericId(suggestionId)}/interest`);
      return ok({
        interestedByMe: response.interested_by_me,
        interestCount: response.interest_count,
      });
    } catch (err) {
      return wrapError(err);
    }
  }

  async updateSuggestion(
    suggestionId: string,
    patch: {
      status?: SuggestionStatus;
      adminNote?: string;
      clarificationResponse?: string;
      noteVisibility?: 'internal' | 'public';
      publishedMarketId?: number;
    }
  ): Promise<ApiResult<MarketSuggestion>> {
    try {
      const response = await this.http.patch<BackendSuggestion>(
        `/api/suggestions/${toNumericId(suggestionId)}`,
        {
          status: patch.status === 'listed' ? 'published' : patch.status,
          admin_note: patch.adminNote,
          clarification_response: patch.clarificationResponse,
          note_visibility: patch.noteVisibility,
          published_market_id: patch.publishedMarketId,
        }
      );
      return ok(mapBackendSuggestion(response));
    } catch (err) {
      return wrapError(err);
    }
  }

  async listNotifications(): Promise<ApiResult<AppNotification[]>> {
    try {
      const rows = await this.http.get<BackendNotificationRecord[]>('/api/notifications');
      return ok(rows.map(mapBackendNotification));
    } catch (err) {
      return wrapError(err);
    }
  }

  async markNotificationsRead(ids?: string[]): Promise<ApiResult<{ ok: boolean; marked: number }>> {
    try {
      const res = await this.http.post<{ ok: boolean; marked: number }>('/api/notifications/read', {
        notification_ids: ids && ids.length > 0 ? ids : undefined,
        all: !ids || ids.length === 0,
      });
      return ok(res);
    } catch (err) {
      return wrapError(err);
    }
  }

  async listPriceAlerts(): Promise<ApiResult<PriceAlert[]>> {
    try {
      const rows = await this.http.get<BackendPriceAlert[]>('/api/alerts');
      return ok(rows.map(mapBackendPriceAlert));
    } catch (err) {
      return wrapError(err);
    }
  }

  async createPriceAlert(input: {
    marketId: string;
    side: Side;
    direction: AlertDirection;
    targetProbability: number;
    pushEnabled?: boolean;
  }): Promise<ApiResult<PriceAlert>> {
    try {
      const row = await this.http.post<BackendPriceAlert>('/api/alerts', {
        market_id: Number(input.marketId),
        side: input.side,
        direction: input.direction,
        target_probability: input.targetProbability,
        push_enabled: input.pushEnabled ?? false,
      });
      return ok(mapBackendPriceAlert(row));
    } catch (err) {
      return wrapError(err);
    }
  }

  async updatePriceAlert(
    alertId: string,
    patch: { status?: 'active' | 'paused'; direction?: AlertDirection; targetProbability?: number }
  ): Promise<ApiResult<PriceAlert>> {
    try {
      const row = await this.http.patch<BackendPriceAlert>(`/api/alerts/${alertId}`, {
        status: patch.status,
        direction: patch.direction,
        target_probability: patch.targetProbability,
      });
      return ok(mapBackendPriceAlert(row));
    } catch (err) {
      return wrapError(err);
    }
  }

  async deletePriceAlert(alertId: string): Promise<ApiResult<{ ok: true }>> {
    try {
      return ok(await this.http.delete<{ ok: true }>(`/api/alerts/${alertId}`));
    } catch (err) {
      return wrapError(err);
    }
  }

  async listSessions() {
    try {
      return ok(
        await this.http.get<import('../contracts').BackendSessionInfo[]>('/api/sessions')
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async revokeSession(sessionId: number) {
    try {
      return ok(await this.http.delete<{ ok: true }>(`/api/sessions/${sessionId}`));
    } catch (err) {
      return wrapError(err);
    }
  }

  async revokeAllSessions(keepCurrent = true) {
    try {
      return ok(
        await this.http.delete<{ ok: true; revoked: number }>(
          `/api/sessions?keep_current=${keepCurrent ? '1' : '0'}`
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async listWatchlist() {
    try {
      return ok(await this.http.get<number[]>('/api/watchlist'));
    } catch (err) {
      return wrapError(err);
    }
  }

  async addWatchlist(marketId: number) {
    try {
      return ok(await this.http.post<{ ok: true }>(`/api/watchlist/${marketId}`));
    } catch (err) {
      return wrapError(err);
    }
  }

  async removeWatchlist(marketId: number) {
    try {
      return ok(await this.http.delete<{ ok: true }>(`/api/watchlist/${marketId}`));
    } catch (err) {
      return wrapError(err);
    }
  }

  async getPushConfig() {
    try {
      const config = await this.http.get<{ enabled: boolean; public_key: string | null }>(
        '/api/push/config'
      );
      return ok({ enabled: config.enabled, publicKey: config.public_key });
    } catch (err) {
      return wrapError(err);
    }
  }

  async savePushSubscription(input: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
    expirationTime: number | null;
    locale: 'rw' | 'en' | 'fr';
  }) {
    try {
      return ok(await this.http.post<{ ok: true }>('/api/push/subscriptions', {
        endpoint: input.endpoint,
        keys: input.keys,
        expiration_time: input.expirationTime,
        locale: input.locale,
      }));
    } catch (err) {
      return wrapError(err);
    }
  }

  async removePushSubscription(endpoint: string) {
    try {
      return ok(await this.http.delete<{ ok: true }>(
        `/api/push/subscriptions?endpoint=${encodeURIComponent(endpoint)}`
      ));
    } catch (err) {
      return wrapError(err);
    }
  }

  async quoteCombo(legs: Array<{
    marketId: string;
    side: Side;
    price: number;
    qty: number;
    tif?: TimeInForce | 'fok';
    postOnly?: boolean;
    contractType?: string;
  }>) {
    try {
      return ok(
        await this.http.post<{
          leg_count: number;
          total_cost: number;
          total_fee: number;
          max_payout: number;
          legs: Array<{
            market_id: number;
            side: string;
            price: number;
            qty: number;
            contract_type: string;
            estimated_cost: number;
            fee: number;
          }>;
        }>('/api/sports/nba/combo/quote', {
          legs: legs.map((l) => ({
            market_id: toNumericId(l.marketId),
            side: l.side,
            price: l.price,
            qty: l.qty,
            tif: l.tif ?? 'gtc',
            post_only: Boolean(l.postOnly),
            contract_type: l.contractType ?? 'moneyline',
          })),
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async placeCombo(legs: Array<{
    marketId: string;
    side: Side;
    price: number;
    qty: number;
    tif?: TimeInForce | 'fok';
    postOnly?: boolean;
    contractType?: string;
  }>) {
    try {
      return ok(
        await this.http.post<{
          combo_id: number;
          leg_count: number;
          total_cost: number;
          total_fee: number;
        }>('/api/combos', {
          legs: legs.map((l) => ({
            market_id: toNumericId(l.marketId),
            side: l.side,
            price: l.price,
            qty: l.qty,
            tif: l.tif ?? 'gtc',
            post_only: Boolean(l.postOnly),
            contract_type: l.contractType ?? 'moneyline',
          })),
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async listCombos() {
    try {
      return ok(await this.http.get<Array<Record<string, unknown>>>('/api/combos'));
    } catch (err) {
      return wrapError(err);
    }
  }

  async getReadiness() {
    try {
      return ok(await this.http.get<Record<string, unknown>>('/api/admin/readiness'));
    } catch (err) {
      return wrapError(err);
    }
  }
}
