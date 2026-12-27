import type {
  AppNotification,
  BuyQuote,
  CashoutQuote,
  Market,
  MarketEvent,
  MarketStatus,
  MarketSuggestion,
  OrderResult,
  PaymentMethod,
  Side,
  SuggestionCategory,
  SuggestionStatus,
  TimeInForce,
} from '../../types';
import { PAYOUT } from '../../engine';
import { ApiError, HttpClient } from '../client/httpClient';
import type {
  ApiResult,
  BackendAdminOverview,
  BackendConfigResponse,
  BackendEvent,
  BackendLiquidityStatus,
  BackendMarketDetail,
  BackendMarketSummary,
  BackendMeResponse,
  ConfigureLiquidityInput,
  CreateEventInput,
  CreateMarketDraftInput,
  ExchangeApiAdapter,
  MarketGovernanceDetail,
  PaginatedResult,
  PaginationParams,
  ProposeDeterminationInput,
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
  // draft / scheduled / paused are not open for public trading yet
  return 'closed';
}

export function mapBackendMarket(m: BackendMarketSummary, historyPoints?: Array<[number, number]>): Market {
  const localized = (text: string, rw?: string, en?: string, fr?: string) => ({
    en: en || text,
    rw: rw || text,
    fr: fr || text,
  });
  const closesMs = Math.round(m.closes_at * 1000);
  const latestDetMs = m.latest_determination_at
    ? Math.round(m.latest_determination_at * 1000)
    : closesMs + 60 * 86400 * 1000;
  const lastPrice = m.last ?? m.ask_yes ?? 50;
  const history =
    historyPoints && historyPoints.length > 0
      ? historyPoints.map(([tsSec, yes]) => ({ ts: Math.round(tsSec * 1000), yes }))
      : [{ ts: closesMs - 86400_000, yes: Math.min(99, Math.max(1, lastPrice)) }];

  return {
    id: String(m.id),
    eventId: m.event_id !== null ? String(m.event_id) : undefined,
    category: m.category,
    title: localized(m.title, m.title_rw, m.title_en, m.title_fr),
    rules: localized(m.rules, m.rules_rw, m.rules_en, m.rules_fr),
    source: m.source,
    closesAt: closesMs,
    latestDeterminationAt: latestDetMs,
    delayPolicy: m.delay_policy || 'Follow the published market rules.',
    revisionPolicy: m.revision_policy || 'Use the first official publication unless rules say otherwise.',
    cancellationPolicy: m.cancellation_policy || 'Void if cancelled unless rules define another outcome.',
    status: toMarketStatus(m.status),
    volumeContracts: m.volume,
    history,
    clarifications: [],
    lastYesPrice: Math.min(99, Math.max(1, lastPrice)),
  };
}

export function mapBackendEvent(e: BackendEvent): MarketEvent {
  const localized = (text: string, rw?: string, en?: string, fr?: string) => ({
    en: en || text,
    rw: rw || text,
    fr: fr || text,
  });
  return {
    id: String(e.id),
    category: e.category,
    title: localized(e.title, e.title_rw, e.title_en, e.title_fr),
    kicker: localized(e.category),
    description: localized(e.description, e.description_rw, e.description_en, e.description_fr),
    mutuallyExclusive: Boolean(e.mutually_exclusive),
    marketIds: e.markets.map((m) => String(m.id)),
  };
}

export function mapBackendGovernance(d: BackendMarketDetail): MarketGovernanceDetail {
  return {
    marketId: String(d.id),
    status: d.status,
    outcome: d.outcome,
    evidence: d.evidence,
    voidDue: Boolean(d.void_due),
    openAt: d.open_at ? Math.round(d.open_at * 1000) : null,
    expectedPublicationAt: d.expected_publication_at
      ? Math.round(d.expected_publication_at * 1000)
      : null,
    latestDeterminationAt: d.latest_determination_at
      ? Math.round(d.latest_determination_at * 1000)
      : null,
    delayPolicy: d.delay_policy,
    revisionPolicy: d.revision_policy,
    cancellationPolicy: d.cancellation_policy,
    determination: d.determination,
    disputes: d.disputes,
    adjustments: d.adjustments,
    clarifications: d.clarifications,
    audit: d.audit,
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

  async listMarkets(): Promise<ApiResult<Market[]>> {
    try {
      const rows = await this.http.get<BackendMarketSummary[]>('/api/markets');
      return ok(rows.map((m) => mapBackendMarket(m)));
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

  async adminLogin(input: { phone: string; password: string; totpCode?: string }) {
    try {
      return ok(await this.http.post<{ ok: true; role: string }>('/api/admin/login', {
        phone: input.phone,
        password: input.password,
        totp_code: input.totpCode,
      }));
    } catch (err) {
      return wrapError(err);
    }
  }

  async logout() {
    try {
      return ok(await this.http.post<{ ok: true }>('/api/logout'));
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

  async quoteBuy(input: { marketId: string; side: Side; amount: number; maxPrice: number }): Promise<ApiResult<BuyQuote>> {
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

  async quoteCashout(input: { marketId: string; side: Side; qty: number }): Promise<ApiResult<CashoutQuote>> {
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

  async placeOrder(input: {
    marketId: string;
    side: Side;
    price: number;
    qty: number;
    tif?: TimeInForce;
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
      });
      const spent = r.fills.reduce((sum, f) => sum + f.qty * f.price, 0);
      return ok({
        ok: true,
        orderId: String(r.order_id),
        filled: r.filled,
        resting: r.resting,
        cancelled: r.cancelled,
        nettedPairs: 0,
        nettedAmount: 0,
        totalSpent: spent,
        totalFees: r.filled,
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

  async cashout(input: { marketId: string; side: Side; qty: number }): Promise<ApiResult<OrderResult>> {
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
    if (input.method !== 'momo') {
      return {
        ok: false,
        error: `Backend currently supports MTN MoMo only. '${input.method}' requires the planned multi-rail API.`,
        status: 501,
        source: 'backend' as const,
      };
    }
    try {
      return ok(
        await this.http.post<{ id: number; status: 'pending' | 'success' | 'failed' }>(
          '/api/deposit',
          { amount: input.amount }
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async withdraw(input: { amount: number; method: PaymentMethod; accountHint?: string }) {
    if (input.method !== 'momo') {
      return {
        ok: false,
        error: `Backend currently supports MTN MoMo only. '${input.method}' requires the planned multi-rail API.`,
        status: 501,
        source: 'backend' as const,
      };
    }
    try {
      return ok(
        await this.http.post<{ id: number; status: 'pending' | 'success' | 'failed' }>(
          '/api/withdraw',
          { amount: input.amount }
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

  async adminOverview() {
    try {
      return ok(await this.http.get<BackendAdminOverview>('/api/admin/overview'));
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminDecideKyc(userId: number, decision: 'approve' | 'reject') {
    try {
      return ok(await this.http.post<{ ok: true }>(`/api/admin/kyc/${userId}/${decision}`));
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
          description: input.description,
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
          rules: input.rules,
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
        await this.http.post<{ status: 'paused' }>(`/api/admin/markets/${toNumericId(marketId)}/pause`)
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminResumeMarket(marketId: string | number) {
    try {
      return ok(
        await this.http.post<{ status: 'open' }>(`/api/admin/markets/${toNumericId(marketId)}/resume`)
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminCloseMarket(marketId: string | number) {
    try {
      return ok(
        await this.http.post<{ status: 'closed' }>(`/api/admin/markets/${toNumericId(marketId)}/close`)
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminAddClarification(marketId: string | number, text: string) {
    try {
      return ok(
        await this.http.post<{ id: number }>(
          `/api/admin/markets/${toNumericId(marketId)}/clarifications`,
          { text }
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminProposeDetermination(marketId: string | number, input: ProposeDeterminationInput) {
    try {
      return ok(
        await this.http.post<{ id: number; status: 'proposed' }>(
          `/api/admin/markets/${toNumericId(marketId)}/determine`,
          {
            outcome: input.outcome,
            observed_value: input.observedValue,
            source_url: input.sourceUrl,
            evidence_copy: input.evidenceCopy,
          }
        )
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async adminRejectDetermination(marketId: string | number, determinationId: number, reason: string) {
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
      return ok(await this.http.post<{ enabled: boolean }>('/api/admin/liquidity/kill', { enabled }));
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
      return ok(
        await this.http.get<PaginatedResult<MarketSuggestion>>('/api/suggestions', {
          query: {
            category: filters?.category,
            status: filters?.status,
            q: filters?.q,
            page: filters?.pagination?.page,
            page_size: filters?.pagination?.pageSize,
          },
        })
      );
    } catch (err) {
      return wrapError(err);
    }
  }

  async listNotifications(): Promise<ApiResult<AppNotification[]>> {
    try {
      return ok(await this.http.get<AppNotification[]>('/api/notifications'));
    } catch (err) {
      return wrapError(err);
    }
  }
}
