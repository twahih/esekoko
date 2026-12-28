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
  withdrawPlayFunds,
} from '../../engine';
import type {
  AppNotification,
  Category,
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
  AdminRole,
  ApiResult,
  BackendAdjustment,
  BackendAdminAccount,
  BackendAdminAudit,
  BackendAdminDashboard,
  BackendAdminFinance,
  BackendAdminOverview,
  BackendAdminRisk,
  BackendAdminSettings,
  BackendAdminUser,
  BackendAdminUserDetail,
  BackendApiKeyRecord,
  BackendAuditEntry,
  BackendClarification,
  BackendConfigResponse,
  BackendConnectorDefinition,
  BackendConnectorInstance,
  BackendConnectorProposal,
  BackendConnectorRun,
  BackendDetermination,
  BackendDispute,
  BackendHealthResponse,
  BackendLiquidityMarket,
  BackendLiquidityStatus,
  BackendMarketSummary,
  BackendMeResponse,
  BackendPortfolioResponse,
  BackendWebhookRecord,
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
  phoneVerifiedByUser: Record<string, boolean>;
  resetTokens: Record<string, { phone: string; expiresAt: number }>;
  excludedUntilByUser: Record<string, number>;
  adminRolesByUser: Record<string, AdminRole>;
  adminTotpEnabledByUser: Record<string, boolean>;
  adminSessionAccountId: string | null;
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
  adminAudit: BackendAdminAudit['admin'];
  liquidityEnabled: boolean;
  liquidityBalance: number;
  liquidityMarkets: BackendLiquidityMarket[];
  emergencyStop: boolean;
  riskLimits: Array<{
    user_id: number;
    market_id: number;
    position_limit: number;
    reason: string;
    user_name: string;
    market_title: string;
  }>;
  connectorRegistry: BackendConnectorDefinition[];
  connectorInstances: BackendConnectorInstance[];
  connectorRuns: BackendConnectorRun[];
  connectorProposals: BackendConnectorProposal[];
  webhooks: BackendWebhookRecord[];
  apiKeys: BackendApiKeyRecord[];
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

  constructor(getState: () => ExchangeState, setState?: (next: ExchangeState) => void) {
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
      phoneVerifiedByUser: {
        demo_trader: true,
        admin_reviewer: true,
      },
      resetTokens: {},
      excludedUntilByUser: {},
      adminRolesByUser: {
        admin_reviewer: 'owner',
      },
      adminTotpEnabledByUser: {
        admin_reviewer: false,
      },
      adminSessionAccountId: null,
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
      adminAudit: [
        {
          id: 1,
          actor_id: 2,
          action: 'system-boot',
          target_type: 'exchange',
          target_id: null,
          details: '{"mode":"play"}',
          created: nowSec - 86400 * 7,
          actor_name: 'System (simulated)',
        },
      ],
      liquidityEnabled: false,
      liquidityBalance: 2_500_000,
      liquidityMarkets: [],
      emergencyStop: false,
      riskLimits: [],
      connectorRegistry: [
        {
          id: 'generic_http_json',
          category: 'Data feed',
          name: 'Generic HTTP JSON Oracle',
          description: 'Fetches public official statistics JSON and extracts a numeric or boolean value via JSONPath.',
          status: 'verified',
          schema: [
            { key: 'url', label: 'Endpoint URL', type: 'url', required: true },
            { key: 'json_path', label: 'JSON path', type: 'text', required: true },
            { key: 'market_id', label: 'Target Market ID', type: 'number', required: true },
            { key: 'threshold', label: 'YES threshold', type: 'number', required: true },
          ],
          secret_fields: [],
        },
        {
          id: 'nisr_cpi',
          category: 'Official Rwanda stats',
          name: 'NISR CPI Feed',
          description: 'Tracks monthly urban Consumer Price Index publications from NISR.',
          status: 'unverified',
          schema: [
            { key: 'url', label: 'Feed URL', type: 'url', required: true },
            { key: 'api_key', label: 'Optional API key', type: 'secret', required: false },
          ],
          secret_fields: ['api_key'],
        },
        {
          id: 'mtn_momo_sandbox',
          category: 'Payments',
          name: 'MTN MoMo Collection',
          description: 'Play-money reference stub for MTN MoMo sandbox collection & disbursement.',
          status: 'planned',
          schema: [
            { key: 'environment', label: 'Environment', type: 'select', required: true, options: ['sandbox'] },
            { key: 'subscription_key', label: 'Subscription key', type: 'secret', required: false },
          ],
          secret_fields: ['subscription_key'],
        },
      ],
      connectorInstances: [
        {
          id: 501,
          type: 'generic_http_json',
          name: 'BNR FX Reference Poll (Demo)',
          enabled: true,
          config: {
            url: 'https://www.bnr.rw/api/exchange-rates/latest.json',
            json_path: 'rates.USD',
            market_id: 1,
            threshold: 1450,
          },
          last_run_at: nowSec - 1800,
          last_error: null,
          next_run_at: nowSec + 1800,
          created: nowSec - 86400 * 3,
          updated: nowSec - 1800,
        },
      ],
      connectorRuns: [
        {
          id: 601,
          connector_id: 501,
          status: 'success',
          started_at: nowSec - 1800,
          completed_at: nowSec - 1799,
          last_error: null,
          result: '{"observed":"1,428.50","proposed":"no"}',
        },
      ],
      connectorProposals: [],
      webhooks: [
        {
          id: 801,
          url: 'https://status.example.rw/hooks/esekoko',
          event_types: 'market.settled,determination.approved',
          enabled: true,
          created: nowSec - 86400 * 5,
        },
      ],
      apiKeys: [
        {
          id: 901,
          name: 'Kigali Research Read-Only (Demo)',
          prefix: 'esekoko_demo',
          scopes: 'markets:read',
          rate_limit: 60,
          enabled: true,
          created: nowSec - 86400 * 4,
          last_used_at: nowSec - 300,
        },
      ],
      nextId: 1200,
    };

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

  private appendAdminAudit(
    action: string,
    targetType: string,
    targetId: number | null,
    details: Record<string, unknown> = {}
  ) {
    const user = this.getState().user;
    this.ops.adminAudit.unshift({
      id: this.next(),
      actor_id: numericIdFromString(user.id, 1),
      action,
      target_type: targetType,
      target_id: targetId,
      details: JSON.stringify(details),
      created: Math.floor(Date.now() / 1000),
      actor_name: user.name,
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
    return this.ok({
      mode: 'play',
      fee: this.getState().feePerContract,
      licence: '',
      brand: {
        name: 'Esekoko',
        default_locale: 'rw',
        locales: ['rw', 'en', 'fr'],
        logo: { light: '/logo/lockup-light.svg', dark: '/logo/lockup-dark.svg' },
      },
    });
  }

  async getHealth(): Promise<ApiResult<BackendHealthResponse>> {
    const blocked = await this.gate<BackendHealthResponse>();
    if (blocked) return blocked;
    return this.ok({
      status: 'healthy',
      database: { ok: true, mode: 'simulated-mock', markets: this.getState().markets.length },
    });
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
    if (!m) {
      const draft = this.ops.draftMarkets.find((d) => String(d.id) === String(marketId));
      if (!draft) return this.fail('No such market', 404);
      return this.ok({
        marketId: String(draft.id),
        status: draft.status,
        outcome: draft.outcome,
        evidence: draft.evidence,
        voidDue: false,
        openAt: draft.open_at || null,
        expectedPublicationAt: draft.expected_publication_at,
        latestDeterminationAt: draft.latest_determination_at,
        delayPolicy: draft.delay_policy,
        revisionPolicy: draft.revision_policy,
        cancellationPolicy: draft.cancellation_policy,
        determination: null,
        disputes: [],
        adjustments: [],
        clarifications: [],
        audit: this.ops.audit[String(draft.id)] ?? [],
      });
    }
    const numId = numericIdFromString(key, 1);
    const status = this.ops.marketStatuses[key] ?? m.status;
    const det =
      this.ops.determinations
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
      viewerHasTraded: true,
      viewerDisputed: this.ops.disputes.some(
        (d) =>
          d.market_id === numId &&
          d.user_id === numericIdFromString(this.getState().user.id, 1)
      ),
      canDispute:
        this.getState().user.signedIn &&
        (status === 'determined' || status === 'disputed') &&
        Boolean(det && (det.status === 'approved' || det.status === 'disputed')),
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
    if (input.password.length < 8) return this.fail('Password must be at least 8 characters');
    const res = registerAccount(this.getState(), input.name, input.phone, input.password);
    if (!res.ok) return this.fail(res.error ?? 'Registration failed');
    this.setState?.(res.state);
    return this.ok({ ok: true as const });
  }

  async login(input: { phone: string; password: string }) {
    const blocked = await this.gate<{ ok: true }>();
    if (blocked) return blocked;
    const normalized = input.phone.replace(/\s+/g, '');
    const targetAcct = this.getState().accounts.find(
      (a) => a.phone.replace(/\s+/g, '') === normalized
    );
    if (targetAcct?.isAdmin && targetAcct.password === input.password) {
      return this.fail('Admin accounts must use the admin login', 403);
    }
    const res = signInAccount(this.getState(), input.phone, input.password);
    if (!res.ok) return this.fail(res.error ?? 'Invalid credentials', 401);
    this.setState?.(res.state);
    return this.ok({ ok: true as const });
  }

  async logout() {
    const blocked = await this.gate<{ ok: true }>();
    if (blocked) return blocked;
    this.ops.adminSessionAccountId = null;
    this.setState?.(signOutAccount(this.getState()));
    return this.ok({ ok: true as const });
  }

  async getMe(): Promise<ApiResult<BackendMeResponse>> {
    const blocked = await this.gate<BackendMeResponse>();
    if (blocked) return blocked;
    const s = this.getState();
    if (!s.user.signedIn) return this.fail('Authentication required', 401);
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
      admin_role: s.user.isAdmin ? (this.ops.adminRolesByUser[s.user.id] ?? 'owner') : undefined,
      phone_verified: Boolean(this.ops.phoneVerifiedByUser[s.user.id]),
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

  async getPortfolio(): Promise<ApiResult<BackendPortfolioResponse>> {
    const blocked = await this.gate<BackendPortfolioResponse>();
    if (blocked) return blocked;
    const s = this.getState();
    if (!s.user.signedIn) return this.fail('Authentication required', 401);
    const available = getAvailableCash(s);
    let markTotal = 0;
    const positions = Object.values(s.positions)
      .filter((p) => p.yes > 0 || p.no > 0)
      .map((p) => {
        const m = s.markets.find((item) => item.id === p.marketId);
        const last = m?.lastYesPrice ?? 50;
        const markValue = p.yes * last + p.no * (100 - last);
        markTotal += markValue;
        const numId = numericIdFromString(p.marketId, 1);
        return {
          id: numId,
          event_id: m?.eventId ? numericIdFromString(m.eventId, 1) : null,
          category: m?.category ?? ('Economy' as Category),
          title: m?.title.en ?? p.marketId,
          rules: m?.rules.en ?? '',
          source: m?.source ?? '',
          closes_at: Math.floor((m?.closesAt ?? Date.now()) / 1000),
          open_at: 0,
          expected_publication_at: null,
          latest_determination_at: Math.floor((m?.latestDeterminationAt ?? Date.now()) / 1000),
          delay_policy: m?.delayPolicy ?? '',
          revision_policy: m?.revisionPolicy ?? '',
          cancellation_policy: m?.cancellationPolicy ?? '',
          void_due: 0,
          outcome: null,
          evidence: null,
          event_title: null,
          event_mutually_exclusive: false,
          status: m?.status ?? ('open' as ExtendedMarketStatus),
          volume: m?.volumeContracts ?? 0,
          last,
          ask_yes: last,
          ask_no: 100 - last,
          yes: p.yes,
          no: p.no,
          chance: last,
          mark_value: markValue,
          cashout:
            p.yes > 0 || p.no > 0
              ? {
                  contracts: Math.max(p.yes, p.no),
                  receive: Math.max(0, markValue - Math.max(p.yes, p.no)),
                }
              : null,
        };
      });

    const orders = s.orders
      .filter((o) => o.userId === s.user.id && o.status === 'open')
      .map((o) => {
        const m = s.markets.find((item) => item.id === o.marketId);
        return {
          id: numericIdFromString(o.id, 1),
          market_id: numericIdFromString(o.marketId, 1),
          side: o.side,
          price: o.price,
          remaining: o.remaining,
          created: Math.floor(o.createdAt / 1000),
          title: m?.title.en ?? o.marketId,
          market_status: m?.status ?? 'open',
        };
      });

    return this.ok({
      balance: s.user.balance,
      available,
      value: s.user.balance + markTotal,
      profit_loss: 0,
      positions,
      orders,
      settled: [],
    });
  }

  async startPhoneVerification() {
    const blocked = await this.gate<{ ok: boolean; code?: string }>();
    if (blocked) return blocked;
    if (!this.getState().user.signedIn) return this.fail('Authentication required', 401);
    return this.ok({ ok: true, code: '123456' });
  }

  async verifyPhone(code: string) {
    const blocked = await this.gate<{ ok: boolean }>();
    if (blocked) return blocked;
    const s = this.getState();
    if (!s.user.signedIn) return this.fail('Authentication required', 401);
    if (code.trim() !== '123456') {
      return this.fail('Invalid verification code (demo uses 123456)', 400);
    }
    this.ops.phoneVerifiedByUser[s.user.id] = true;
    return this.ok({ ok: true });
  }

  async requestPasswordReset(phone: string) {
    const blocked = await this.gate<{ ok: boolean; token?: string }>();
    if (blocked) return blocked;
    const normalized = phone.replace(/\s+/g, '');
    const match = this.getState().accounts.find(
      (a) => a.phone.replace(/\s+/g, '') === normalized
    );
    if (!match) return this.fail('No account found for that phone number', 404);
    const randA = Math.floor(10000000 + Math.random() * 89999999);
    const randB = Math.floor(10000000 + Math.random() * 89999999);
    const token = `RST-${randA}-${randB}`;
    this.ops.resetTokens[token] = {
      phone: match.phone,
      expiresAt: Date.now() + 15 * 60_000,
    };
    return this.ok({ ok: true, token });
  }

  async confirmPasswordReset(token: string, password: string) {
    const blocked = await this.gate<{ ok: boolean }>();
    if (blocked) return blocked;
    if (password.length < 8) return this.fail('Password must be at least 8 characters');
    const record = this.ops.resetTokens[token.trim()];
    if (!record || record.expiresAt < Date.now()) {
      return this.fail('Reset token invalid or expired', 400);
    }
    delete this.ops.resetTokens[token.trim()];
    const s = this.getState();
    const updatedAccounts = s.accounts.map((a) =>
      a.phone === record.phone ? { ...a, password } : a
    );
    this.setState?.({ ...s, accounts: updatedAccounts });
    return this.ok({ ok: true });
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
    return this.ok(
      engineQuoteBuy(this.getState(), input.marketId, input.side, input.amount, input.maxPrice)
    );
  }

  async quoteCashout(input: { marketId: string; side: Side; qty: number }) {
    const blocked = await this.gate<ReturnType<typeof engineQuoteCashout>>();
    if (blocked) return blocked;
    return this.ok(engineQuoteCashout(this.getState(), input.marketId, input.side, input.qty));
  }

  async placeOrder(input: {
    marketId: string;
    side: Side;
    price: number;
    qty: number;
    tif?: TimeInForce;
  }) {
    const blocked = await this.gate<ReturnType<typeof enginePlaceOrder>>();
    if (blocked) return blocked;
    if (!this.getState().user.signedIn) return this.fail('Authentication required', 401);
    if (this.ops.emergencyStop) {
      return this.fail('Trading is temporarily halted by emergency risk control', 503);
    }
    const res = enginePlaceOrder(
      this.getState(),
      input.marketId,
      input.side,
      input.price,
      input.qty,
      input.tif ?? 'gtc'
    );
    if (res.ok) this.setState?.(res.state);
    return res.ok ? this.ok(res) : this.fail(res.error ?? 'Order rejected');
  }

  async quickBet(input: { marketId: string; side: Side; amount: number; maxPrice: number }) {
    const blocked = await this.gate<ReturnType<typeof enginePlaceOrder>>();
    if (blocked) return blocked;
    if (!this.getState().user.signedIn) return this.fail('Authentication required', 401);
    if (this.ops.emergencyStop) {
      return this.fail('Trading is temporarily halted by emergency risk control', 503);
    }
    const q = engineQuoteBuy(
      this.getState(),
      input.marketId,
      input.side,
      input.amount,
      input.maxPrice
    );
    if (q.contracts <= 0) return this.fail('No contracts available at or below your max price');
    const res = enginePlaceOrder(
      this.getState(),
      input.marketId,
      input.side,
      input.maxPrice,
      q.contracts,
      'ioc'
    );
    if (res.ok) this.setState?.(res.state);
    return res.ok ? this.ok(res) : this.fail(res.error ?? 'Quick bet failed');
  }

  async cashout(input: { marketId: string; side: Side; qty: number }) {
    const blocked = await this.gate<ReturnType<typeof enginePlaceOrder>>();
    if (blocked) return blocked;
    if (!this.getState().user.signedIn) return this.fail('Authentication required', 401);
    const other: Side = input.side === 'yes' ? 'no' : 'yes';
    const res = enginePlaceOrder(this.getState(), input.marketId, other, 99, input.qty, 'ioc');
    if (res.ok) this.setState?.(res.state);
    return res.ok ? this.ok(res) : this.fail(res.error ?? 'Cashout failed');
  }

  async cancelOrder(orderId: string) {
    const blocked = await this.gate<{ ok: true }>();
    if (blocked) return blocked;
    if (!this.getState().user.signedIn) return this.fail('Authentication required', 401);
    this.setState?.(cancelUserOrder(this.getState(), orderId));
    return this.ok({ ok: true as const });
  }

  async deposit(input: { amount: number; method: PaymentMethod; accountHint?: string }) {
    const blocked = await this.gate<{ id: number; status: 'pending' | 'success' | 'failed' }>();
    if (blocked) return blocked;
    if (!this.getState().user.signedIn) return this.fail('Authentication required', 401);
    const res = depositPlayFunds(this.getState(), input.amount, input.method, input.accountHint);
    if (!res.ok) return this.fail(res.error ?? 'Deposit failed');
    this.setState?.(res.state);
    return this.ok({ id: this.next(), status: 'success' as const });
  }

  async withdraw(input: { amount: number; method: PaymentMethod; accountHint?: string }) {
    const blocked = await this.gate<{ id: number; status: 'pending' | 'success' | 'failed' }>();
    if (blocked) return blocked;
    if (!this.getState().user.signedIn) return this.fail('Authentication required', 401);
    const res = withdrawPlayFunds(this.getState(), input.amount, input.method, input.accountHint);
    if (!res.ok) return this.fail(res.error ?? 'Withdraw failed');
    this.setState?.(res.state);
    return this.ok({ id: this.next(), status: 'success' as const });
  }

  async refreshPayment(paymentId: number | string) {
    const blocked = await this.gate<{ status: 'pending' | 'success' | 'failed' }>();
    if (blocked) return blocked;
    if (!this.getState().user.signedIn) return this.fail('Authentication required', 401);
    const p = this.ops.pendingPayments.find((item) => item.id === Number(paymentId));
    if (!p) return this.fail('No such payment', 404);
    p.status = 'success';
    return this.ok({ status: 'success' as const });
  }

  async fileDispute(marketId: string, reason: string) {
    const blocked = await this.gate<{ id: number; status: 'disputed' }>();
    if (blocked) return blocked;
    if (!this.getState().user.signedIn) return this.fail('Authentication required', 401);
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
    this.appendAudit(key, 'determination-disputed', 'determined', 'disputed', {
      dispute_id: dispute.id,
    });
    return this.ok({ id: dispute.id, status: 'disputed' as const });
  }

  async adminLogin(input: { phone: string; password: string; totpCode?: string }) {
    const blocked = await this.gate<{ ok: boolean; role: AdminRole }>();
    if (blocked) return blocked;
    const normalized = input.phone.replace(/\s+/g, '');
    const acct = this.getState().accounts.find(
      (a) => a.phone.replace(/\s+/g, '') === normalized && a.isAdmin
    );
    if (!acct || acct.password !== input.password) {
      return this.fail('Invalid admin credentials', 401);
    }
    if (this.ops.adminTotpEnabledByUser[acct.id] && (!input.totpCode || !/^\d{6}$/.test(input.totpCode))) {
      return this.fail('Valid 6-digit TOTP code required', 401);
    }
    const res = signInAccount(this.getState(), input.phone, input.password);
    if (!res.ok) return this.fail(res.error ?? 'Admin sign-in failed', 401);
    this.ops.adminSessionAccountId = acct.id;
    this.setState?.(res.state);
    const role = this.ops.adminRolesByUser[acct.id] ?? 'owner';
    this.appendAdminAudit('admin-login', 'admin', numericIdFromString(acct.id, 1), { role });
    return this.ok({ ok: true, role });
  }

  async getAdminMe(): Promise<ApiResult<BackendAdminAccount>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 401);
    const u = this.getState().user;
    return this.ok({
      id: numericIdFromString(u.id, 1),
      name: u.name,
      phone: u.phone,
      role: this.ops.adminRolesByUser[u.id] ?? 'owner',
      totp_enabled: Boolean(this.ops.adminTotpEnabledByUser[u.id]),
    });
  }

  async adminTotpSetup() {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const u = this.getState().user;
    const secret = 'JBSWY3DPEHPK3PXP';
    return this.ok({
      secret,
      uri: `otpauth://totp/EsekokoAdmin:${encodeURIComponent(u.phone)}?secret=${secret}&issuer=Esekoko`,
    });
  }

  async adminTotpEnable(code: string) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    if (!/^\d{6}$/.test(code.trim())) return this.fail('Enter a 6-digit authenticator code', 400);
    const u = this.getState().user;
    this.ops.adminTotpEnabledByUser[u.id] = true;
    this.appendAdminAudit('totp-enabled', 'admin', numericIdFromString(u.id, 1));
    return this.ok({ ok: true });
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

  async adminDashboard(): Promise<ApiResult<BackendAdminDashboard>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const blocked = await this.gate<BackendAdminDashboard>();
    if (blocked) return blocked;
    const s = this.getState();
    const fees = Math.abs(
      s.ledger.filter((l) => l.kind === 'fee').reduce((acc, l) => acc + l.amount, 0)
    );
    const volume = s.markets.reduce((sum, m) => sum + m.volumeContracts, 0);
    const openInterest = s.orders
      .filter((o) => o.status === 'open')
      .reduce((sum, o) => sum + o.remaining, 0);
    return this.ok({
      active_users: s.accounts.length,
      volume,
      open_interest: openInterest,
      fees,
      bot_profit_loss: 12_400,
      pending_tasks: {
        kyc: this.ops.kycQueue.length,
        closed_markets: s.markets.filter(
          (m) => (this.ops.marketStatuses[m.id] ?? m.status) === 'closed'
        ).length,
        open_disputes: this.ops.disputes.filter((d) => d.status === 'open').length,
        adjustments: this.ops.adjustments.filter((a) => a.status === 'proposed').length,
      },
      integrations: {
        payments: { provider: 'mtn_momo (play)', status: 'healthy' },
        sse_stream: { provider: '/api/markets/stream', status: 'simulated' },
        connectors: {
          provider: `${this.ops.connectorInstances.length} configured`,
          status: 'healthy',
        },
      },
      ledger: {
        zero_sum: true,
        balances_match: true,
        user_mismatches: 0,
        system_mismatches: 0,
      },
    });
  }

  async adminDecideKyc(userId: number, decision: 'approve' | 'reject') {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const idx = this.ops.kycQueue.findIndex((item) => item.id === userId);
    if (idx < 0) return this.fail('KYC record not found', 404);
    const [item] = this.ops.kycQueue.splice(idx, 1);
    this.ops.kycStatusByUser[item.userId] = decision === 'approve' ? 'verified' : 'none';
    this.appendAdminAudit(`kyc-${decision}`, 'user', userId);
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
    this.appendAdminAudit('reconcile-payments', 'payments', null, { count: results.length });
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
      title_rw: m.title.rw,
      title_en: m.title.en,
      title_fr: m.title.fr,
      rules: m.rules.en,
      rules_rw: m.rules.rw,
      rules_en: m.rules.en,
      rules_fr: m.rules.fr,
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
      event_title: m.eventId ? s.events.find((e) => e.id === m.eventId)?.title.en ?? null : null,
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
    const id = this.next();
    this.appendAdminAudit('event-created', 'event', id, { title: input.title });
    return this.ok({ id });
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
    this.appendAudit(String(id), 'market-draft-created', null, 'draft', { title: input.title });
    return this.ok({ id, status: 'draft' as const });
  }

  async adminEditMarket(marketId: string | number, input: CreateMarketDraftInput) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const draft = this.ops.draftMarkets.find((m) => m.id === Number(marketId));
    if (draft) {
      draft.category = input.category;
      draft.title = input.title;
      draft.rules = input.rules;
      draft.source = input.source;
      draft.closes_at = Math.floor(input.closesAtMs / 1000);
      this.appendAudit(String(draft.id), 'market-edited', draft.status, draft.status);
      return this.ok({ status: draft.status });
    }
    const key = this.resolveMarketKey(marketId);
    const status = this.ops.marketStatuses[key] ?? 'draft';
    this.appendAudit(key, 'market-edited', status, status);
    return this.ok({ status });
  }

  async adminCloneMarket(marketId: string | number, opensAtMs: number, closesAtMs: number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const listRes = await this.adminListMarkets();
    const src = listRes.data?.find((m) => m.id === Number(marketId));
    if (!src) return this.fail('Source market not found', 404);
    const id = this.next();
    this.ops.draftMarkets.unshift({
      ...src,
      id,
      title: `${src.title} (Copy)`,
      open_at: Math.floor(opensAtMs / 1000),
      closes_at: Math.floor(closesAtMs / 1000),
      status: 'draft',
      volume: 0,
    });
    this.appendAdminAudit('market-cloned', 'market', id, { source_id: src.id });
    return this.ok({ id, status: 'draft' as const });
  }

  async adminImportMarkets(csvText: string) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length < 2) return this.fail('CSV must include header row and at least one market');
    const ids: number[] = [];
    for (const line of lines.slice(1)) {
      const [categoryRaw, title, rules, source, closesRaw] = line.split(',').map((c) => c.trim());
      if (!title || !rules) continue;
      const category = (['Economy', 'Sports', 'Weather & farming', 'Finance', 'Companies'].includes(
        categoryRaw
      )
        ? categoryRaw
        : 'Economy') as Category;
      const closesMs = closesRaw ? Date.parse(closesRaw) || Date.now() + 30 * 86400_000 : Date.now() + 30 * 86400_000;
      const created = await this.adminCreateMarket({
        category,
        title,
        rules,
        source: source || 'Official publication',
        closesAtMs: closesMs,
      });
      if (created.ok && created.data) ids.push(created.data.id);
    }
    return this.ok({ ids });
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
    this.appendAudit(
      key,
      'clarification-added',
      this.ops.marketStatuses[key] ?? 'open',
      this.ops.marketStatuses[key] ?? 'open'
    );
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

  async adminRejectDetermination(
    marketId: string | number,
    determinationId: number,
    reason: string
  ) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const det = this.ops.determinations.find((d) => d.id === determinationId);
    if (!det || det.status !== 'proposed') return this.fail('No proposed determination found', 409);
    const currentId = numericIdFromString(this.getState().user.id, 1);
    if (det.proposer_id === currentId) {
      return this.fail('A different admin must review this determination', 403);
    }
    det.status = 'rejected';
    this.appendAudit(this.resolveMarketKey(marketId), 'determination-rejected', 'closed', 'closed', {
      reason,
    });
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
    this.appendAudit(key, 'determination-approved', 'closed', 'determined', {
      dispute_until: disputeUntil,
    });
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

  async adminProposeAdjustment(
    marketId: string | number,
    userId: number,
    amount: number,
    reason: string
  ) {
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
    this.appendAudit(this.resolveMarketKey(marketId), 'ledger-adjustment-approved', 'settled', 'settled', {
      amount: adj.amount,
    });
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
    this.appendAdminAudit('liquidity-toggle', 'liquidity', null, { enabled });
    return this.ok({ enabled });
  }

  // Phases 4-6 Admin Operations
  async adminListUsers(query = ''): Promise<ApiResult<BackendAdminUser[]>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const s = this.getState();
    const q = query.trim().toLowerCase();
    const users: BackendAdminUser[] = s.accounts
      .filter((a) => !q || a.name.toLowerCase().includes(q) || a.phone.includes(q))
      .map((a) => {
        const snap = s.accountWallets?.[a.id];
        return {
          id: numericIdFromString(a.id, 1),
          phone: a.phone,
          name: a.name,
          is_admin: a.isAdmin,
          admin_role: a.isAdmin ? (this.ops.adminRolesByUser[a.id] ?? 'owner') : 'read_only',
          kyc_status: this.ops.kycStatusByUser[a.id] ?? 'none',
          balance: a.id === s.user.id ? s.user.balance : (snap?.balance ?? 50_000),
          deposit_limit: a.id === s.user.id ? s.user.dailyDepositLimit : (snap?.dailyDepositLimit ?? 50_000),
          excluded_until: this.ops.excludedUntilByUser[a.id] ?? 0,
          created: Math.floor(a.createdAt / 1000),
        };
      });
    return this.ok(users);
  }

  async adminGetUser(userId: number): Promise<ApiResult<BackendAdminUserDetail>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const list = await this.adminListUsers('');
    const user = list.data?.find((u) => u.id === userId);
    if (!user) return this.fail('User not found', 404);
    const s = this.getState();
    return this.ok({
      user,
      positions: Object.values(s.positions).map((p) => ({
        market_id: numericIdFromString(p.marketId, 1),
        yes: p.yes,
        no: p.no,
        title: s.markets.find((m) => m.id === p.marketId)?.title.en ?? p.marketId,
        status: s.markets.find((m) => m.id === p.marketId)?.status ?? 'open',
      })),
      ledger: s.ledger.slice(0, 20).map((l, idx) => ({
        id: idx + 1,
        amount: l.amount,
        kind: l.kind,
        ref: l.ref,
        created: Math.floor(l.createdAt / 1000),
      })),
      orders: s.orders.slice(0, 10).map((o) => ({
        id: numericIdFromString(o.id, 1),
        market_id: numericIdFromString(o.marketId, 1),
        side: o.side,
        price: o.price,
        remaining: o.remaining,
        status: o.status,
        title: s.markets.find((m) => m.id === o.marketId)?.title.en ?? o.marketId,
      })),
    });
  }

  async adminSetUserLimit(userId: number, depositLimit: number, reason: string) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    if (depositLimit < 100) return this.fail('Limit must be at least RWF 100');
    this.appendAdminAudit('user-limit-set', 'user', userId, { depositLimit, reason });
    return this.ok({ deposit_limit: depositLimit });
  }

  async adminSuspendUser(userId: number, days: number, reason: string) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const excludedUntil = days <= 0 ? 0 : Math.floor(Date.now() / 1000) + days * 86400;
    this.appendAdminAudit('user-suspended', 'user', userId, { days, reason });
    return this.ok({ excluded_until: excludedUntil });
  }

  async adminListRoles() {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok({
      roles: ['owner', 'market_creator', 'resolver', 'support', 'finance', 'read_only'] as AdminRole[],
    });
  }

  async adminAssignRole(userId: number, role: AdminRole, reason: string) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    this.appendAdminAudit('role-assigned', 'user', userId, { role, reason });
    return this.ok({ role });
  }

  async adminGetFinance(): Promise<ApiResult<BackendAdminFinance>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const s = this.getState();
    const fees = Math.abs(
      s.ledger.filter((l) => l.kind === 'fee').reduce((acc, l) => acc + l.amount, 0)
    );
    const collateral = Object.values(s.positions).reduce(
      (acc, p) => acc + (p.yes + p.no) * 50,
      0
    );
    return this.ok({
      accounts: [
        { name: 'collateral', balance: collateral },
        { name: 'fees', balance: fees },
      ],
      ledger: s.ledger.slice(0, 50).map((l, idx) => ({
        id: idx + 1,
        user_id: numericIdFromString(s.user.id, 1),
        account: s.user.name,
        amount: l.amount,
        kind: l.kind,
        ref: l.ref,
        created: Math.floor(l.createdAt / 1000),
        user_name: s.user.name,
      })),
      payments: this.ops.pendingPayments.map((p) => ({
        id: p.id,
        user_id: numericIdFromString(p.userId, 1),
        direction: p.direction,
        amount: p.amount,
        reference: `MOMO-DEMO-${p.id}`,
        status: p.status,
        created: Math.floor(Date.now() / 1000) - 3600,
        user_name: s.accounts.find((a) => a.id === p.userId)?.name ?? p.userId,
      })),
    });
  }

  async adminGetRisk(): Promise<ApiResult<BackendAdminRisk>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const s = this.getState();
    return this.ok({
      trades: s.trades.slice(0, 30).map((t) => {
        const m = s.markets.find((item) => item.id === t.marketId);
        return {
          id: numericIdFromString(t.id, 1),
          market_id: numericIdFromString(t.marketId, 1),
          yes_price: t.yesPrice,
          qty: t.qty,
          created: Math.floor(t.createdAt / 1000),
          previous_price: m?.history[Math.max(0, m.history.length - 2)]?.yes ?? null,
          title: m?.title.en ?? t.marketId,
          closes_at: Math.floor((m?.closesAt ?? Date.now() + 86400_000) / 1000),
          taker_user: 1,
          maker_user: 2,
          taker_name: 'Demo Trader',
          maker_name: 'Liquidity Pool',
        };
      }),
      limits: [...this.ops.riskLimits],
      positions: Object.values(s.positions).map((p) => ({
        user_id: numericIdFromString(s.user.id, 1),
        market_id: numericIdFromString(p.marketId, 1),
        yes: p.yes,
        no: p.no,
        user_name: s.user.name,
        market_title: s.markets.find((m) => m.id === p.marketId)?.title.en ?? p.marketId,
      })),
      emergency_stop: this.ops.emergencyStop,
    });
  }

  async adminSetRiskLimit(input: {
    userId: number;
    marketId: number;
    positionLimit: number;
    reason: string;
  }) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    this.ops.riskLimits.unshift({
      user_id: input.userId,
      market_id: input.marketId,
      position_limit: input.positionLimit,
      reason: input.reason,
      user_name: `User #${input.userId}`,
      market_title: `Market #${input.marketId}`,
    });
    this.appendAdminAudit('risk-limit-set', 'risk', input.marketId, input);
    return this.ok({ ok: true });
  }

  async adminSetEmergencyStop(enabled: boolean, reason: string) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    this.ops.emergencyStop = enabled;
    this.appendAdminAudit('emergency-stop', 'system', null, { enabled, reason });
    return this.ok({ enabled });
  }

  async adminGetSettings(): Promise<ApiResult<BackendAdminSettings>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok({
      mode: 'play',
      fee: this.getState().feePerContract,
      dispute_window_seconds: 86400,
      payment_provider: 'mtn_momo (play-money stub)',
      emergency_stop: this.ops.emergencyStop,
      liquidity_enabled: this.ops.liquidityEnabled,
    });
  }

  async adminGetAudit(): Promise<ApiResult<BackendAdminAudit>> {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const marketEntries = Object.entries(this.ops.audit).flatMap(([key, entries]) =>
      entries.map((entry) => ({
        id: entry.id,
        market_id: numericIdFromString(key, 1),
        action: entry.action,
        from_status: entry.from_status,
        to_status: entry.to_status,
        details: entry.details ?? '{}',
        created: entry.created,
        actor_name: entry.actor_name ?? null,
      }))
    );
    marketEntries.sort((a, b) => b.created - a.created);
    return this.ok({
      admin: [...this.ops.adminAudit],
      market: marketEntries.slice(0, 60),
    });
  }

  async adminGetConnectors() {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok({
      registry: [...this.ops.connectorRegistry],
      instances: [...this.ops.connectorInstances],
    });
  }

  async adminCreateConnector(input: {
    type: string;
    name: string;
    enabled: boolean;
    config: Record<string, string | number | boolean>;
  }) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const id = this.next();
    const nowSec = Math.floor(Date.now() / 1000);
    this.ops.connectorInstances.push({
      id,
      type: input.type,
      name: input.name,
      enabled: input.enabled,
      config: { ...input.config },
      last_run_at: null,
      last_error: null,
      next_run_at: nowSec + 3600,
      created: nowSec,
      updated: nowSec,
    });
    this.appendAdminAudit('connector-created', 'connector', id, { type: input.type, name: input.name });
    return this.ok({ id });
  }

  async adminUpdateConnector(
    connectorId: number,
    input: {
      name: string;
      enabled: boolean;
      config: Record<string, string | number | boolean>;
    }
  ) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const existing = this.ops.connectorInstances.find((c) => c.id === connectorId);
    if (!existing) return this.fail('Connector not found', 404);
    existing.name = input.name;
    existing.enabled = input.enabled;
    existing.config = { ...input.config };
    existing.updated = Math.floor(Date.now() / 1000);
    return this.ok({ ok: true });
  }

  async adminTestConnector(connectorId: number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const existing = this.ops.connectorInstances.find((c) => c.id === connectorId);
    if (!existing) return this.fail('Connector not found', 404);
    return this.ok({
      ok: true,
      status: 'connected',
      value: '1428.50 (simulated)',
      proposed_outcome: 'no',
    });
  }

  async adminRunConnector(connectorId: number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const existing = this.ops.connectorInstances.find((c) => c.id === connectorId);
    if (!existing) return this.fail('Connector not found', 404);
    const nowSec = Math.floor(Date.now() / 1000);
    existing.last_run_at = nowSec;
    this.ops.connectorRuns.unshift({
      id: this.next(),
      connector_id: connectorId,
      status: 'success',
      started_at: nowSec,
      completed_at: nowSec,
      last_error: null,
      result: '{"status":"ok","simulated":true}',
    });
    return this.ok({ ok: true, status: 'success' });
  }

  async adminGetConnectorRuns(connectorId: number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok(this.ops.connectorRuns.filter((r) => r.connector_id === connectorId));
  }

  async adminGetConnectorProposals() {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok([...this.ops.connectorProposals]);
  }

  async adminGetWebhooks() {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok([...this.ops.webhooks]);
  }

  async adminCreateWebhook(input: { url: string; secret: string; eventTypes: string[] }) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    if (!/^https:\/\//i.test(input.url)) return this.fail('Webhook URL must use HTTPS');
    if (input.secret.trim().length < 16) {
      return this.fail('Webhook signing secret must be at least 16 characters');
    }
    const id = this.next();
    this.ops.webhooks.unshift({
      id,
      url: input.url,
      event_types: input.eventTypes.join(','),
      enabled: true,
      created: Math.floor(Date.now() / 1000),
    });
    this.appendAdminAudit('webhook-created', 'webhook', id, { url: input.url });
    return this.ok({ id });
  }

  async adminTestWebhook(webhookId: number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const hook = this.ops.webhooks.find((w) => w.id === webhookId);
    if (!hook) return this.fail('Webhook not found', 404);
    return this.ok({ status: 'delivered (simulated)', attempts: 1, last_error: null });
  }

  async adminGetApiKeys() {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    return this.ok([...this.ops.apiKeys]);
  }

  async adminCreateApiKey(input: { name: string; scopes: string[]; rateLimit: number }) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const id = this.next();
    const rawKey = `esekoko_${Math.random().toString(36).slice(2, 14)}${Math.random().toString(36).slice(2, 14)}`;
    this.ops.apiKeys.unshift({
      id,
      name: input.name,
      prefix: rawKey.slice(0, 12),
      scopes: input.scopes.join(','),
      rate_limit: input.rateLimit,
      enabled: true,
      created: Math.floor(Date.now() / 1000),
      last_used_at: null,
    });
    this.appendAdminAudit('api-key-created', 'api_key', id, { name: input.name });
    return this.ok({ id, key: rawKey });
  }

  async adminRevokeApiKey(keyId: number) {
    const err = this.requireAdmin();
    if (err) return this.fail(err, 403);
    const key = this.ops.apiKeys.find((k) => k.id === keyId);
    if (!key) return this.fail('API key not found', 404);
    key.enabled = false;
    this.appendAdminAudit('api-key-revoked', 'api_key', keyId);
    return this.ok({ ok: true });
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
      return this.ok({
        items: [],
        total: 0,
        page: 1,
        pageSize: filters?.pagination?.pageSize ?? 20,
      });
    }
    const q = filters?.q?.trim().toLowerCase() ?? '';
    const items = this.getState().suggestions.filter((s) => {
      const catOk =
        !filters?.category || filters.category === 'All' || s.category === filters.category;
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
