import {
  cancelUserOrder,
  depositPlayFunds,
  getAvailableCash,
  placeOrder as enginePlaceOrder,
  quoteBuy as engineQuoteBuy,
  quoteCashout as engineQuoteCashout,
  registerAccount,
  signInAccount,
  signOutAccount,
  switchDemoAccount,
  withdrawPlayFunds,
} from '../../engine';
import type {
  AppNotification,
  ExchangeState,
  Market,
  MarketEvent,
  MarketSuggestion,
  PaymentMethod,
  Side,
  SuggestionCategory,
  SuggestionStatus,
  TimeInForce,
} from '../../types';
import type { MockScenario } from '../config/apiConfig';
import type {
  ApiResult,
  BackendAdjustment,
  BackendAdminOverview,
  BackendAuditEntry,
  BackendClarification,
  BackendConfigResponse,
  BackendDetermination,
  BackendDispute,
  BackendLiquidityMarket,
  BackendLiquidityStatus,
  BackendMarketSummary,
  BackendMeResponse,
  ConfigureLiquidityInput,
  CreateEventInput,
  CreateMarketDraftInput,
  ExchangeApiAdapter,
  ExtendedMarketStatus,
  MarketGovernanceDetail,
  PaginatedResult,
  PaginationParams,
  ProposeDeterminationInput,
} from '../contracts';

interface MockOpsStore {
  kycStatusByUser: Record<string, 'none' | 'pending' | 'verified'>;
  kycQueue: Array<{ id: number; userId: string; name: string; phone: string; nid_last4: string }>;
  excludedUntilByUser: Record<string, number>;
  pendingPayments: Array<{
    id: number;
    userId: string;
    direction: 'deposit' | 'withdrawal';
    amount: number;
    status: 'pending' | 'success' | 'failed';
  }>;
  marketStatuses: Record<string, ExtendedMarketStatus>;
  draftMarkets: BackendMarketSummary[];
  determinations: BackendDetermination[];
  disputes: BackendDispute[];
  adjustments: BackendAdjustment[];
  clarifications: BackendClarification[];
  audit: Record<string, BackendAuditEntry[]>;
  liquidityEnabled: boolean;
  liquidityBalance: number;
  liquidityMarkets: BackendLiquidityMarket[];
  nextId: number;
}

function numericIdFromString(s: string, fallback: number): number {
  const digits = s.replace(/\D/g, '');
  if (digits) return Number(digits.slice(-6)) || fallback;
  let hash = 0;
  for (let i = 0; i < s.length; i++) hash = (hash * 31 + s.charCodeAt(i)) % 100_000;
  return hash || fallback;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class MockAdapter implements ExchangeApiAdapter {
  readonly kind = 'mock' as const;
  private getState: () => ExchangeState;
  private setState?: (next: ExchangeState) => void;
  private scenario: MockScenario = 'normal';
  private ops: MockOpsStore;

  constructor(
    getState: () => ExchangeState,
    setState?: (next: ExchangeState) => void
  ) {
    this.getState = getState;
    this.setState = setState;
    const nowSec = Math.floor(Date.now() / 1000);
    this.ops = {
      kycStatusByUser: {
        demo_trader: 'verified',
        admin_reviewer: 'verified',
      },
      kycQueue: [
        {
          id: 901,
          userId: 'sample_applicant_1',
          name: 'Claire Mukamana (Demo)',
          phone: '250788111222',
          nid_last4: '4821',
        },
      ],
      excludedUntilByUser: {},
      pendingPayments: [
        {
          id: 701,
          userId: 'demo_trader',
          direction: 'deposit',
          amount: 2500,
          status: 'pending',
        },
      ],
      marketStatuses: {},
      draftMarkets: [],
      determinations: [],
      disputes: [],
      adjustments: [],
      clarifications: [],
      audit: {},
      liquidityEnabled: false,
      liquidityBalance: 2_500_000,
      liquidityMarkets: [],
      nextId: 1000,
    };

    // Seed initial baseline audit entries for existing markets (clearly simulated)
    const initial = getState();
    for (const m of initial.markets) {
      this.ops.marketStatuses[m.id] = m.status;
      this.ops.audit[m.id] = [
        {
          id: this.next(),
          action: 'created',
          from_status: null,
          to_status: m.status,
          actor_name: 'System (simulated)',
          created: nowSec - 86400 * 14,
          details: '{}',
        },
      ];
    }
    // Seed one demo liquidity config on the first market
    if (initial.markets[0]) {
      const m0 = initial.markets[0];
      this.ops.liquidityMarkets.push({
        market_id: numericIdFromString(m0.id, 1),
        user_id: 999,
        title: m0.title.en,
        fair_price: m0.lastYesPrice,
        spread: 6,
        size: 40,
        inventory_cap: 500,
        max_loss: 25_000,
        loss_used: 1_200,
        remaining_headroom: 23_800,
      });
    }
  }

  private next(): number {
    return ++this.ops.nextId;
  }

  setScenario(scenario: MockScenario): void {
    this.scenario = scenario;
  }

  getScenario(): MockScenario {
    return this.scenario;
  }

  private async gate<T>(): Promise<ApiResult<T> | null> {
    if (this.scenario === 'slow') {
      await delay(650);
    }
    if (this.scenario === 'error') {
      return {
        ok: false,
        error: 'Simulated mock API error (scenario: error). Switch scenario back to normal.',
        status: 503,
        source: 'mock',
        simulated: true,
      };
    }
    return null;
  }

  private ok<T>(data: T): ApiResult<T> {
    return { ok: true, data, source: 'mock', simulated: true };
  }

  private fail<T = never>(error: string, status = 400): ApiResult<T> {
    return { ok: false, error, status, source: 'mock', simulated: true };
  }

  private appendAudit(
    marketKey: string,
    action: string,
    fromStatus: string | null,
    toStatus: string | null,
    details: Record<string, unknown> = {}
  ) {
    const user = this.getState().user;
    if (!this.ops.audit[marketKey]) this.ops.audit[marketKey] = [];
    this.ops.audit[marketKey].unshift({
      id: this.next(),
      action,
      from_status: fromStatus,
      to_status: toStatus,
      actor_name: user.name,
      created: Math.floor(Date.now() / 1000),
      details: JSON.stringify(details),
    });
  }

  private resolveMarketKey(id: string | number): string {
    const str = String(id);
    const state = this.getState();
    const direct = state.markets.find((m) => m.id === str);
    if (direct) return direct.id;
    const byNum = state.markets.find((m) => String(numericIdFromString(m.id, -1)) === str);
    if (byNum) return byNum.id;
    return str;
  }

  private requireAdmin(): string | null {
    const user = this.getState().user;
    if (!user.signedIn || !user.isAdmin) return 'Admins only';
    return null;
  }

  syncStateSnapshot(): ExchangeState {
    return this.getState();
  }

  async getConfig(): Promise<ApiResult<BackendConfigResponse>> {
    const blocked = await this.gate<BackendConfigResponse>();
    if (blocked) return blocked;
    return this.ok({ mode: 'play', fee: this.getState().feePerContract, licence: '' });
  }

  async listMarkets(): Promise<ApiResult<Market[]>> {
    const blocked = await this.gate<Market[]>();
    if (blocked) return blocked;
    if (this.scenario === 'empty') return this.ok([]);
    return this.ok(this.getState().markets);
  }

  async listEvents(): Promise<ApiResult<MarketEvent[]>> {
    const blocked = await this.gate<MarketEvent[]>();
    if (blocked) return blocked;
    if (this.scenario === 'empty') return this.ok([]);
    return this.ok(this.getState().events);
  }

  async getMarketDetail(marketId: string): Promise<ApiResult<MarketGovernanceDetail>> {
    const blocked = await this.gate<MarketGovernanceDetail>();
    if (blocked) return blocked;
    const key = this.resolveMarketKey(marketId);
    const m = this.getState().markets.find((item) => item.id === key);
    if (!m) return this.fail('No such market', 404);
    const numId = numericIdFromString(key, 1);
    const status = this.ops.marketStatuses[key] ?? m.status;
    const det = this.ops.determinations
      .filter((d) => d.market_id === numId)
      .sort((a, b) => b.id - a.id)[0] ?? null;
    return this.ok({
      marketId: key,
      status,
      outcome: det?.status === 'settled' ? det.outcome : null,
      evidence: det?.evidence_copy ?? null,
      voidDue: false,
      openAt: null,
      expectedPublicationAt: m.closesAt + 2 * 86400_000,
      latestDeterminationAt: m.latestDeterminationAt,
      delayPolicy: m.delayPolicy,
      revisionPolicy: m.revisionPolicy,
      cancellationPolicy: m.cancellationPolicy,
      determination: det,
      disputes: this.ops.disputes.filter((d) => d.market_id === numId),
      adjustments: this.ops.adjustments.filter((a) => a.market_id === numId),
      clarifications: this.ops.clarifications.filter((c) => c.market_id === numId),
      audit: this.ops.audit[key] ?? [],
    });
  }

  async register(input: { name: string; phone: string; password: string; adult: boolean }) {
    const blocked = await this.gate<{ ok: true }>();
    if (blocked) return blocked;
    if (!input.adult) return this.fail('You must be 18 or older');
    const res = registerAccount(this.getState(), input.name, input.phone, input.password);
    if (!res.ok) return this.fail(res.error ?? 'Registration failed');
    this.setState?.(res.state);
    return this.ok({ ok: true as const });
  }

  async login(input: { phone: string; password: string }) {
    const blocked = await this.gate<{ ok: true }>();
    if (blocked) return blocked;
    const res = signInAccount(this.getState(), input.phone, input.password);
    if (!res.ok) return this.fail(res.error ?? 'Invalid credentials', 401);
    this.setState?.(res.state);
    return this.ok({ ok: true as const });
  }

  async adminLogin(input: { phone: string; password: string; totpCode?: string }) {
    const blocked = await this.gate<{ ok: true; role: string }>();
    if (blocked) return blocked;
    const res = signInAccount(this.getState(), input.phone, input.password);
    if (!res.ok) return this.fail(res.error ?? 'Invalid credentials', 401);
    this.setState?.(switchDemoAccount(res.state, 'admin_reviewer'));
    return this.ok({ ok: true as const, role: 'owner' });
  }

  async logout() {
    const blocked = await this.gate<{ ok: true }>();
    if (blocked) return blocked;
    this.setState?.(signOutAccount(this.getState()));
    return this.ok({ ok: true as const });
  }

  async getMe(): Promise<ApiResult<BackendMeResponse>> {
    const blocked = await this.gate<BackendMeResponse>();
    if (blocked) return blocked;
    const s = this.getState();
    const uidNum = numericIdFromString(s.user.id, 1);
    return this.ok({
      id: uidNum,
      name: s.user.name,
      phone: s.user.phone,
      balance: s.user.balance,
      available: getAvailableCash(s),
      kyc_status: this.ops.kycStatusByUser[s.user.id] ?? 'none',
      deposit_limit: s.user.dailyDepositLimit,
      excluded_until: this.ops.excludedUntilByUser[s.user.id] ?? 0,
      is_admin: s.user.isAdmin,
      positions: Object.values(s.positions).map((p) => ({
        user_id: uidNum,
        market_id: numericIdFromString(p.marketId, 1),
        yes: p.yes,
        no: p.no,
        title: s.markets.find((m) => m.id === p.marketId)?.title.en ?? p.marketId,
      })),
      orders: s.orders
        .filter((o) => o.userId === s.user.id && o.status === 'open')
        .map((o) => ({
          id: numericIdFromString(o.id, 1),
          market_id: numericIdFromString(o.marketId, 1),
          side: o.side,
          price: o.price,
          remaining: o.remaining,
          title: s.markets.find((m) => m.id === o.marketId)?.title.en ?? o.marketId,
        })),
      history: s.ledger.slice(0, 40).map((l) => ({
        amount: l.amount,
        kind: l.kind,
        created: Math.floor(l.createdAt / 1000),
      })),
      payments: this.ops.pendingPayments
        .filter((p) => p.userId === s.user.id)
        .map(({ id, direction, amount, status }) => ({ id, direction, amount, status })),
    });
  }

  async submitKyc(input: { nationalId: string; birthDate: string }) {
    const blocked = await this.gate<{ status: 'pending' | 'verified' }>();
    if (blocked) return blocked;
    const nid = input.nationalId.replace(/\s+/g, '');
    if (!/^\d{16}$/.test(nid)) {
      return this.fail('Enter a valid 16-digit Rwandan National ID');
    }
    const birthYear = Number(input.birthDate.slice(0, 4));
    if (!birthYear || Number(nid.slice(1, 5)) !== birthYear) {
      return this.fail('ID number and birth date do not match');
    }
    const s = this.getState();
    this.ops.kycStatusByUser[s.user.id] = 'pending';
    this.ops.kycQueue.push({
      id: this.next(),
      userId: s.user.id,
      name: s.user.name,
      phone: s.user.phone,
      nid_last4: nid.slice(-4),
    });
    return this.ok({ status: 'pending' as const });
  }

  async setDepositLimit(amount: number) {
    const blocked = await this.gate<{ ok: true }>();
    if (blocked) return blocked;
    const s = this.getState();
    if (amount > s.user.dailyDepositLimit) {
      return this.fail('You can lower your limit here. Ask support to raise it.');
    }
    this.setState?.({ ...s, user: { ...s.user, dailyDepositLimit: amount } });
    return this.ok({ ok: true as const });
  }

  async selfExclude(days: number) {
    const blocked = await this.gate<{ ok: true }>();
    if (blocked) return blocked;
    if (days < 1 || days > 3650) return this.fail('Choose between 1 and 3650 days');
    const s = this.getState();
    const until = Math.floor(Date.now() / 1000) + days * 86400;
    this.ops.excludedUntilByUser[s.user.id] = Math.max(
      this.ops.excludedUntilByUser[s.user.id] ?? 0,
      until
    );
    this.setState?.({ ...s, user: { ...s.user, onBreak: true } });
    return this.ok({ ok: true as const });
  }

  async quoteBuy(input: { marketId: string; side: Side; amount: number; maxPrice: number }) {
    const blocked = await this.gate<ReturnType<typeof engineQuoteBuy>>();
    if (blocked) return blocked;
    return this.ok(engineQuoteBuy(this.getState(), input.marketId, input.side, input.amount, input.maxPrice));
  }

  async quoteCashout(input: { marketId: string; side: Side; qty: number }) {
    const blocked = await this.gate<ReturnType<typeof engineQuoteCashout>>();
    if (blocked) return blocked;
    return this.ok(engineQuoteCashout(this.getState(), input.marketId, input.side, input.qty));
  }

  async placeOrder(input: { marketId: string; side: Side; price: number; qty: number; tif?: TimeInForce }) {
    const blocked = await this.gate<ReturnType<typeof enginePlaceOrder>>();
    if (blocked) return blocked;
    const res = enginePlaceOrder(this.getState(), input.marketId, input.side, input.price, input.qty, input.tif ?? 'gtc');
    if (res.ok) this.setState?.(res.state);
    return res.ok ? this.ok(res) : this.fail(res.error ?? 'Order rejected');
  }

  async quickBet(input: { marketId: string; side: Side; amount: number; maxPrice: number }) {
    const blocked = await this.gate<ReturnType<typeof enginePlaceOrder>>();
    if (blocked) return blocked;
    const q = engineQuoteBuy(this.getState(), input.marketId, input.side, input.amount, input.maxPrice);
    if (q.contracts <= 0) return this.fail('No contracts available at or below your max price');
    const res = enginePlaceOrder(this.getState(), input.marketId, input.side, input.maxPrice, q.contracts, 'ioc');
    if (res.ok) this.setState?.(res.state);
    return res.ok ? this.ok(res) : this.fail(res.error ?? 'Quick bet failed');
  }

  async cashout(input: { marketId: string; side: Side; qty: number }) {
    const blocked = await this.gate<ReturnType<typeof enginePlaceOrder>>();
    if (blocked) return blocked;
    const other: Side = input.side === 'yes' ? 'no' : 'yes';
    const res = enginePlaceOrder(this.getState(), input.marketId, other, 99, input.qty, 'ioc');
    if (res.ok) this.setState?.(res.state);
    return res.ok ? this.ok(res) : this.fail(res.error ?? 'Cashout failed');
  }

  async cancelOrder(orderId: string) {
    const blocked = await this.gate<{ ok: true }>();
    if (blocked) return blocked;
    this.setState?.(cancelUserOrder(this.getState(), orderId));
    return this.ok({ ok: true as const });
  }

  async deposit(input: { amount: number; method: PaymentMethod; accountHint?: string }) {
    const blocked = await this.gate<{ id: number; status: 'pending' | 'success' | 'failed' }>();
    if (blocked) return blocked;
    const res = depositPlayFunds(this.getState(), input.amount, input.method, input.accountHint);
    if (!res.ok) return this.fail(res.error ?? 'Deposit failed');
    this.setState?.(res.state);
    return this.ok({ id: this.next(), status: 'success' as const });
  }

  async withdraw(input: { amount: number; method: PaymentMethod; accountHint?: string }) {
    const blocked = await this.gate<{ id: number; status: 'pending' | 'success' | 'failed' }>();
    if (blocked) return blocked;
    const res = withdrawPlayFunds(this.getState(), input.amount, input.method, input.accountHint);
    if (!res.ok) return this.fail(res.error ?? 'Withdraw failed');
    this.setState?.(res.state);
    return this.ok({ id: this.next(), status: 'success' as const });
  }

  async refreshPayment(paymentId: number | string) {
    const blocked = await this.gate<{ status: 'pending' | 'success' | 'failed' }>();
    if (blocked) return blocked;
    const p = this.ops.pendingPayments.find((item) => item.id === Number(paymentId));
    if (!p) return this.fail('No such payment', 404);
    p.status = 'success';
    return this.ok({ status: 'success' as const });
  }

  async fileDispute(marketId: string, reason: string) {
    const blocked = await this.gate<{ id: number; status: 'disputed' }>();
    if (blocked) return blocked;
    if (reason.trim().length < 10) return this.fail('Please provide at least 10 characters');
    const key = this.resolveMarketKey(marketId);
    const numId = numericIdFromString(key, 1);
    const det = this.ops.determinations.find(
      (d) => d.market_id === numId && (d.status === 'approved' || d.status === 'disputed')
    );
    if (!det) return this.fail('No determination is open for dispute', 409);
    const dispute: BackendDispute = {
      id: this.next(),
      market_id: numId,
      determination_id: det.id,
      user_id: numericIdFromString(this.getState().user.id, 1),
      user_name: this.getState().user.name,
      reason: reason.trim(),
      status: 'open',
      created: Math.floor(Date.now() / 1000),
      resolved_by: null,
      resolved_at: null,
    };
    this.ops.disputes.unshift(dispute);
    det.status = 'disputed';
    this.ops.marketStatuses[key] = 'disputed';
    this.appendAudit(key, 'determination-disputed', 'determined', 'disputed', { dispute_id: dispute.id });
    return this.ok({ id: dispute.id, status: 'disputed' as const });
  }

  async adminOverview(): Promise<ApiResult<BackendAdminOverview>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const blocked = await this.gate<BackendAdminOverview>();
    if (blocked) return blocked;
    const s = this.getState();
    const fees = Math.abs(
      s.ledger.filter((l) => l.kind === 'fee').reduce((acc, l) => acc + l.amount, 0)
    );
    const collateral = Object.values(s.positions).reduce(
      (acc, p) => acc + (p.yes + p.no) * 50,
      0
    );
    return this.ok({
      kyc: this.ops.kycQueue.map(({ id, name, phone, nid_last4 }) => ({
        id,
        name,
        phone,
        nid_last4,
      })),
      accounts: { collateral, fees },
      pending_payments: this.ops.pendingPayments.filter((p) => p.status === 'pending').length,
    });
  }

  async adminDecideKyc(userId: number, decision: 'approve' | 'reject') {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const idx = this.ops.kycQueue.findIndex((item) => item.id === userId);
    if (idx < 0) return this.fail('KYC record not found', 404);
    const [item] = this.ops.kycQueue.splice(idx, 1);
    this.ops.kycStatusByUser[item.userId] = decision === 'approve' ? 'verified' : 'none';
    return this.ok({ ok: true as const });
  }

  async adminReconcilePayments() {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const results: string[] = [];
    for (const p of this.ops.pendingPayments) {
      if (p.status === 'pending') {
        p.status = 'success';
        results.push('success');
      }
    }
    return this.ok({ results });
  }

  async adminListMarkets(): Promise<ApiResult<BackendMarketSummary[]>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const s = this.getState();
    const mapped: BackendMarketSummary[] = s.markets.map((m) => ({
      id: numericIdFromString(m.id, 1),
      event_id: m.eventId ? numericIdFromString(m.eventId, 1) : null,
      category: m.category,
      title: m.title.en,
      rules: m.rules.en,
      source: m.source,
      closes_at: Math.floor(m.closesAt / 1000),
      open_at: 0,
      expected_publication_at: Math.floor((m.closesAt + 2 * 86400_000) / 1000),
      latest_determination_at: Math.floor(m.latestDeterminationAt / 1000),
      delay_policy: m.delayPolicy,
      revision_policy: m.revisionPolicy,
      cancellation_policy: m.cancellationPolicy,
      void_due: 0,
      outcome: null,
      evidence: null,
      event_title: m.eventId
        ? s.events.find((e) => e.id === m.eventId)?.title.en ?? null
        : null,
      event_mutually_exclusive: m.eventId
        ? Boolean(s.events.find((e) => e.id === m.eventId)?.mutuallyExclusive)
        : false,
      status: this.ops.marketStatuses[m.id] ?? m.status,
      volume: m.volumeContracts,
      last: m.lastYesPrice,
      ask_yes: m.lastYesPrice,
      ask_no: 100 - m.lastYesPrice,
    }));
    return this.ok([...this.ops.draftMarkets, ...mapped]);
  }

  async adminCreateEvent(input: CreateEventInput) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok({ id: this.next() });
  }

  async adminCreateMarket(input: CreateMarketDraftInput) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const id = this.next();
    this.ops.draftMarkets.unshift({
      id,
      event_id: input.eventId ? Number(input.eventId) : null,
      category: input.category,
      title: input.title,
      rules: input.rules,
      source: input.source,
      closes_at: Math.floor(input.closesAtMs / 1000),
      open_at: input.opensAtMs ? Math.floor(input.opensAtMs / 1000) : 0,
      expected_publication_at: null,
      latest_determination_at: Math.floor(input.closesAtMs / 1000) + 60 * 86400,
      delay_policy: input.delayPolicy ?? 'Follow the published market rules.',
      revision_policy: input.revisionPolicy ?? 'Use the first official publication.',
      cancellation_policy: input.cancellationPolicy ?? 'Void if cancelled.',
      void_due: 0,
      outcome: null,
      evidence: null,
      event_title: null,
      event_mutually_exclusive: false,
      status: 'draft',
      volume: 0,
      last: null,
      ask_yes: null,
      ask_no: null,
    });
    return this.ok({ id, status: 'draft' as const });
  }

  async adminScheduleMarket(marketId: string | number, opensAtMs: number, closesAtMs: number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const draft = this.ops.draftMarkets.find((m) => m.id === Number(marketId));
    if (draft) {
      draft.status = 'scheduled';
      draft.open_at = Math.floor(opensAtMs / 1000);
      draft.closes_at = Math.floor(closesAtMs / 1000);
    }
    const key = this.resolveMarketKey(marketId);
    const prev = this.ops.marketStatuses[key] ?? 'draft';
    this.ops.marketStatuses[key] = 'scheduled';
    this.appendAudit(key, 'market-scheduled', prev, 'scheduled');
    return this.ok({ status: 'scheduled' as const });
  }

  async adminOpenMarket(marketId: string | number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const draft = this.ops.draftMarkets.find((m) => m.id === Number(marketId));
    if (draft) draft.status = 'open';
    const key = this.resolveMarketKey(marketId);
    const prev = this.ops.marketStatuses[key] ?? 'scheduled';
    this.ops.marketStatuses[key] = 'open';
    this.appendAudit(key, 'market-opened', prev, 'open');
    return this.ok({ status: 'open' as const });
  }

  async adminPauseMarket(marketId: string | number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const draft = this.ops.draftMarkets.find((m) => m.id === Number(marketId));
    if (draft) draft.status = 'paused';
    const key = this.resolveMarketKey(marketId);
    const prev = this.ops.marketStatuses[key] ?? 'open';
    this.ops.marketStatuses[key] = 'paused';
    this.appendAudit(key, 'market-paused', prev, 'paused');
    return this.ok({ status: 'paused' as const });
  }

  async adminResumeMarket(marketId: string | number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const draft = this.ops.draftMarkets.find((m) => m.id === Number(marketId));
    if (draft) draft.status = 'open';
    const key = this.resolveMarketKey(marketId);
    this.ops.marketStatuses[key] = 'open';
    this.appendAudit(key, 'market-resumed', 'paused', 'open');
    return this.ok({ status: 'open' as const });
  }

  async adminCloseMarket(marketId: string | number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const draft = this.ops.draftMarkets.find((m) => m.id === Number(marketId));
    if (draft) draft.status = 'closed';
    const key = this.resolveMarketKey(marketId);
    const prev = this.ops.marketStatuses[key] ?? 'open';
    this.ops.marketStatuses[key] = 'closed';
    this.appendAudit(key, 'market-closed', prev, 'closed');
    return this.ok({ status: 'closed' as const });
  }

  async adminAddClarification(marketId: string | number, text: string) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    if (text.trim().length < 5) return this.fail('Clarification must be at least 5 characters');
    const key = this.resolveMarketKey(marketId);
    const numId = numericIdFromString(key, 1);
    const id = this.next();
    this.ops.clarifications.push({
      id,
      market_id: numId,
      author_id: numericIdFromString(this.getState().user.id, 1),
      author_name: this.getState().user.name,
      text: text.trim(),
      created: Math.floor(Date.now() / 1000),
    });
    this.appendAudit(key, 'clarification-added', this.ops.marketStatuses[key] ?? 'open', this.ops.marketStatuses[key] ?? 'open');
    return this.ok({ id });
  }

  async adminProposeDetermination(marketId: string | number, input: ProposeDeterminationInput) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    if (!/^https?:\/\//i.test(input.sourceUrl)) {
      return this.fail('Evidence source must be an HTTP(S) URL');
    }
    const key = this.resolveMarketKey(marketId);
    const numId = numericIdFromString(key, 1);
    const user = this.getState().user;
    const id = this.next();
    this.ops.determinations.unshift({
      id,
      market_id: numId,
      outcome: input.outcome,
      observed_value: input.observedValue.trim(),
      source_url: input.sourceUrl.trim(),
      evidence_copy: input.evidenceCopy.trim(),
      proposer_id: numericIdFromString(user.id, 1),
      proposer_name: user.name,
      approver_id: null,
      approver_name: null,
      status: 'proposed',
      proposed_at: Math.floor(Date.now() / 1000),
      approved_at: null,
      dispute_until: null,
    });
    this.appendAudit(key, 'determination-proposed', 'closed', 'closed', { outcome: input.outcome });
    return this.ok({ id, status: 'proposed' as const });
  }

  async adminRejectDetermination(marketId: string | number, determinationId: number, reason: string) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const det = this.ops.determinations.find((d) => d.id === determinationId);
    if (!det || det.status !== 'proposed') return this.fail('No proposed determination found', 409);
    const currentId = numericIdFromString(this.getState().user.id, 1);
    if (det.proposer_id === currentId) {
      return this.fail('A different admin must review this determination', 403);
    }
    det.status = 'rejected';
    this.appendAudit(this.resolveMarketKey(marketId), 'determination-rejected', 'closed', 'closed', { reason });
    return this.ok({ status: 'rejected' as const });
  }

  async adminApproveDetermination(marketId: string | number, determinationId: number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const det = this.ops.determinations.find((d) => d.id === determinationId);
    if (!det || det.status !== 'proposed') return this.fail('No proposed determination found', 409);
    const user = this.getState().user;
    const currentId = numericIdFromString(user.id, 1);
    if (det.proposer_id === currentId) {
      return this.fail('A different admin must approve this determination', 403);
    }
    const nowSec = Math.floor(Date.now() / 1000);
    const disputeUntil = nowSec + 86400;
    det.status = 'approved';
    det.approver_id = currentId;
    det.approver_name = user.name;
    det.approved_at = nowSec;
    det.dispute_until = disputeUntil;
    const key = this.resolveMarketKey(marketId);
    this.ops.marketStatuses[key] = 'determined';
    this.appendAudit(key, 'determination-approved', 'closed', 'determined', { dispute_until: disputeUntil });
    return this.ok({ status: 'determined' as const, dispute_until: disputeUntil });
  }

  async adminDecideDispute(
    marketId: string | number,
    disputeId: number,
    action: 'dismiss' | 'uphold',
    reason: string
  ) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const dispute = this.ops.disputes.find((d) => d.id === disputeId && d.status === 'open');
    if (!dispute) return this.fail('No open dispute found', 409);
    dispute.status = action === 'uphold' ? 'upheld' : 'dismissed';
    dispute.resolved_by = numericIdFromString(this.getState().user.id, 1);
    dispute.resolved_at = Math.floor(Date.now() / 1000);
    const key = this.resolveMarketKey(marketId);
    const det = this.ops.determinations.find((d) => d.id === dispute.determination_id);
    if (action === 'uphold') {
      if (det) det.status = 'rejected';
      this.ops.marketStatuses[key] = 'closed';
      this.appendAudit(key, 'dispute-upheld', 'disputed', 'closed', { reason });
    } else {
      if (det) {
        det.status = 'approved';
        det.dispute_until = Math.floor(Date.now() / 1000) + 86400;
      }
      this.ops.marketStatuses[key] = 'determined';
      this.appendAudit(key, 'dispute-dismissed', 'disputed', 'determined', { reason });
    }
    return this.ok({ status: 'resolved' as const });
  }

  async adminProposeAdjustment(marketId: string | number, userId: number, amount: number, reason: string) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    if (amount === 0) return this.fail('Adjustment cannot be zero');
    const key = this.resolveMarketKey(marketId);
    const adj: BackendAdjustment = {
      id: this.next(),
      market_id: numericIdFromString(key, 1),
      user_id: userId,
      amount,
      reason: reason.trim(),
      proposer_id: numericIdFromString(this.getState().user.id, 1),
      approver_id: null,
      status: 'proposed',
      created: Math.floor(Date.now() / 1000),
      approved_at: null,
    };
    this.ops.adjustments.unshift(adj);
    this.appendAudit(key, 'ledger-adjustment-proposed', 'settled', 'settled', { amount, reason });
    return this.ok({ id: adj.id, status: 'proposed' as const });
  }

  async adminApproveAdjustment(marketId: string | number, adjustmentId: number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const adj = this.ops.adjustments.find((a) => a.id === adjustmentId && a.status === 'proposed');
    if (!adj) return this.fail('No proposed adjustment found', 409);
    const currentId = numericIdFromString(this.getState().user.id, 1);
    if (adj.proposer_id === currentId) {
      return this.fail('A different admin must approve the adjustment', 403);
    }
    adj.status = 'approved';
    adj.approver_id = currentId;
    adj.approved_at = Math.floor(Date.now() / 1000);
    this.appendAudit(this.resolveMarketKey(marketId), 'ledger-adjustment-approved', 'settled', 'settled', { amount: adj.amount });
    return this.ok({ status: 'approved' as const });
  }

  async adminGetLiquidity(): Promise<ApiResult<BackendLiquidityStatus>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok({
      enabled: this.ops.liquidityEnabled,
      balance: this.ops.liquidityBalance,
      markets: [...this.ops.liquidityMarkets],
    });
  }

  async adminConfigureLiquidity(input: ConfigureLiquidityInput) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const yesBid = input.fairPrice - Math.floor(input.spread / 2);
    const noBid = 100 - input.fairPrice - (input.spread - Math.floor(input.spread / 2));
    if (yesBid < 1 || noBid < 1 || yesBid + noBid >= 100) {
      return this.fail('Prices must leave a positive spread');
    }
    const key = this.resolveMarketKey(input.marketId);
    const numId = numericIdFromString(key, 1);
    const market = this.getState().markets.find((m) => m.id === key);
    const existing = this.ops.liquidityMarkets.find((m) => m.market_id === numId);
    if (existing) {
      existing.fair_price = input.fairPrice;
      existing.spread = input.spread;
      existing.size = input.size;
      existing.inventory_cap = input.inventoryCap;
      existing.max_loss = input.maxLoss;
      existing.remaining_headroom = Math.max(0, input.maxLoss - existing.loss_used);
    } else {
      this.ops.liquidityMarkets.push({
        market_id: numId,
        user_id: 999,
        title: market?.title.en ?? key,
        fair_price: input.fairPrice,
        spread: input.spread,
        size: input.size,
        inventory_cap: input.inventoryCap,
        max_loss: input.maxLoss,
        loss_used: 0,
        remaining_headroom: input.maxLoss,
      });
    }
    return this.ok({ ok: true as const });
  }

  async adminSetLiquidityEnabled(enabled: boolean) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    this.ops.liquidityEnabled = enabled;
    return this.ok({ enabled });
  }

  async listSuggestions(filters?: {
    category?: SuggestionCategory | 'All';
    status?: SuggestionStatus | 'all';
    q?: string;
    pagination?: PaginationParams;
  }): Promise<ApiResult<PaginatedResult<MarketSuggestion>>> {
    const blocked = await this.gate<PaginatedResult<MarketSuggestion>>();
    if (blocked) return blocked;
    if (this.scenario === 'empty') {
      return this.ok({ items: [], total: 0, page: 1, pageSize: filters?.pagination?.pageSize ?? 20 });
    }
    const q = filters?.q?.trim().toLowerCase() ?? '';
    const items = this.getState().suggestions.filter((s) => {
      const catOk = !filters?.category || filters.category === 'All' || s.category === filters.category;
      const stOk = !filters?.status || filters.status === 'all' || s.status === filters.status;
      const qOk =
        !q ||
        s.question.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q);
      return catOk && stOk && qOk;
    });
    const page = filters?.pagination?.page ?? 1;
    const pageSize = filters?.pagination?.pageSize ?? 20;
    const start = (page - 1) * pageSize;
    return this.ok({
      items: items.slice(start, start + pageSize),
      total: items.length,
      page,
      pageSize,
    });
  }

  async listNotifications(): Promise<ApiResult<AppNotification[]>> {
    const blocked = await this.gate<AppNotification[]>();
    if (blocked) return blocked;
    if (this.scenario === 'empty') return this.ok([]);
    const uid = this.getState().user.id;
    return this.ok(this.getState().notifications.filter((n) => n.userId === uid));
  }
}
