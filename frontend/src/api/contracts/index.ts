import type {
  AppNotification,
  BuyQuote,
  CashoutQuote,
  Category,
  ExchangeState,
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
import type { MockScenario } from '../config/apiConfig';

/** Exact FastAPI backend payload shapes from /temp_esekoko/app/main.py */
export interface BackendConfigResponse {
  mode: 'play' | 'real';
  fee: number;
  licence: string;
}

export interface BackendMarketSummary {
  id: number;
  event_id: number | null;
  category: Category;
  title: string;
  title_rw?: string;
  title_en?: string;
  title_fr?: string;
  rules: string;
  rules_rw?: string;
  rules_en?: string;
  rules_fr?: string;
  source: string;
  closes_at: number; // unix seconds
  open_at: number; // unix seconds
  expected_publication_at: number | null;
  latest_determination_at: number | null;
  delay_policy: string;
  revision_policy: string;
  cancellation_policy: string;
  void_due: number;
  outcome: 'yes' | 'no' | 'void' | null;
  evidence: string | null;
  event_title: string | null;
  event_mutually_exclusive: boolean;
  status: ExtendedMarketStatus;
  volume: number;
  last: number | null;
  ask_yes: number | null;
  ask_no: number | null;
}

export type ExtendedMarketStatus =
  | MarketStatus
  | 'draft'
  | 'scheduled'
  | 'paused';

export interface BackendDetermination {
  id: number;
  market_id: number;
  outcome: 'yes' | 'no' | 'void';
  observed_value: string;
  source_url: string;
  evidence_copy: string;
  proposer_id: number;
  proposer_name?: string;
  approver_id: number | null;
  approver_name?: string | null;
  status: 'proposed' | 'approved' | 'rejected' | 'disputed' | 'settled';
  proposed_at: number;
  approved_at: number | null;
  dispute_until: number | null;
}

export interface BackendDispute {
  id: number;
  market_id: number;
  determination_id: number;
  user_id: number;
  user_name?: string;
  reason: string;
  status: 'open' | 'upheld' | 'dismissed';
  created: number;
  resolved_by: number | null;
  resolved_at: number | null;
}

export interface BackendAdjustment {
  id: number;
  market_id: number;
  user_id: number;
  amount: number;
  reason: string;
  proposer_id: number;
  approver_id: number | null;
  status: 'proposed' | 'approved';
  created: number;
  approved_at: number | null;
}

export interface BackendAuditEntry {
  id: number;
  action: string;
  from_status: string | null;
  to_status: string | null;
  created: number;
  actor_id?: number | null;
  actor_name?: string | null;
  details?: string;
}

export interface BackendClarification {
  id: number;
  market_id: number;
  author_id: number;
  author_name?: string;
  text: string;
  created: number;
}

export interface BackendMarketDetail extends BackendMarketSummary {
  book: { yes: Array<[number, number]>; no: Array<[number, number]> };
  history: Array<[number, number]>; // [unixSeconds, yesPrice]
  determination: BackendDetermination | null;
  disputes: BackendDispute[];
  adjustments: BackendAdjustment[];
  clarifications: BackendClarification[];
  audit: BackendAuditEntry[];
}

export interface BackendEvent {
  id: number;
  category: Category;
  title: string;
  title_rw?: string;
  title_en?: string;
  title_fr?: string;
  description: string;
  description_rw?: string;
  description_en?: string;
  description_fr?: string;
  mutually_exclusive: boolean;
  markets: BackendMarketSummary[];
}

export interface BackendMeResponse {
  id: number;
  name: string;
  phone: string;
  balance: number;
  available: number;
  kyc_status: 'none' | 'pending' | 'verified';
  deposit_limit: number;
  excluded_until: number;
  is_admin: number | boolean;
  positions: Array<{
    user_id: number;
    market_id: number;
    yes: number;
    no: number;
    title: string;
  }>;
  orders: Array<{
    id: number;
    market_id: number;
    side: Side;
    price: number;
    remaining: number;
    title: string;
  }>;
  history: Array<{
    amount: number;
    kind: string;
    created: number;
  }>;
  payments: Array<{
    id: number;
    direction: 'deposit' | 'withdrawal';
    amount: number;
    status: 'pending' | 'success' | 'failed';
  }>;
}

export interface BackendPaymentRecord {
  id: number;
  direction: 'deposit' | 'withdrawal';
  amount: number;
  status: 'pending' | 'success' | 'failed';
}

export interface BackendAdminOverview {
  kyc: Array<{ id: number; name: string; phone: string; nid_last4: string | null }>;
  accounts: Record<string, number>;
  pending_payments: number;
}

export interface BackendLiquidityMarket {
  market_id: number;
  user_id: number;
  title: string;
  fair_price: number;
  spread: number;
  size: number;
  inventory_cap: number;
  max_loss: number;
  loss_used: number;
  remaining_headroom: number;
}

export interface BackendLiquidityStatus {
  enabled: boolean;
  balance: number;
  markets: BackendLiquidityMarket[];
}

/** Normalized domain view of lifecycle governance data used by the UI */
export interface MarketGovernanceDetail {
  marketId: string;
  status: ExtendedMarketStatus;
  outcome: 'yes' | 'no' | 'void' | null;
  evidence: string | null;
  voidDue: boolean;
  openAt: number | null;
  expectedPublicationAt: number | null;
  latestDeterminationAt: number | null;
  delayPolicy: string;
  revisionPolicy: string;
  cancellationPolicy: string;
  determination: BackendDetermination | null;
  disputes: BackendDispute[];
  adjustments: BackendAdjustment[];
  clarifications: BackendClarification[];
  audit: BackendAuditEntry[];
}

export interface CreateEventInput {
  category: Category;
  title: string;
  description: string;
  mutuallyExclusive: boolean;
}

export interface CreateMarketDraftInput {
  category: Category;
  title: string;
  rules: string;
  source: string;
  closesAtMs: number;
  opensAtMs?: number;
  eventId?: string | number | null;
  expectedPublicationAtMs?: number | null;
  latestDeterminationAtMs?: number | null;
  delayPolicy?: string;
  revisionPolicy?: string;
  cancellationPolicy?: string;
}

export interface ProposeDeterminationInput {
  outcome: 'yes' | 'no' | 'void';
  observedValue: string;
  sourceUrl: string;
  evidenceCopy: string;
}

export interface ConfigureLiquidityInput {
  marketId: string | number;
  fairPrice: number;
  spread: number;
  size: number;
  inventoryCap: number;
  maxLoss: number;
}

export interface PaginationParams {
  page?: number;
  pageSize?: number;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

export interface ApiResult<T> {
  ok: boolean;
  data?: T;
  error?: string;
  status?: number;
  source: 'backend' | 'mock';
  simulated?: boolean;
}

/** Planned webhook ingestion contract (server-to-server only; documented for backend teams). */
export interface WebhookContractSpec {
  id: string;
  provider: 'mtn_momo_collection' | 'mtn_momo_disbursement' | 'airtel_money';
  method: 'POST';
  path: string;
  verification: string;
  idempotencyKey: string;
  publishedEventType: string;
  samplePayload: Record<string, unknown>;
}

/** Full service interface implemented identically by both backendAdapter and mockAdapter */
export interface ExchangeApiAdapter {
  readonly kind: 'backend' | 'mock';
  setScenario?(scenario: MockScenario): void;

  // Config & Health
  getConfig(): Promise<ApiResult<BackendConfigResponse>>;

  // Discovery
  listMarkets(): Promise<ApiResult<Market[]>>;
  listEvents(): Promise<ApiResult<MarketEvent[]>>;
  getMarketDetail(marketId: string): Promise<ApiResult<MarketGovernanceDetail>>;

  // Identity & Account
  register(input: {
    name: string;
    phone: string;
    password: string;
    adult: boolean;
  }): Promise<ApiResult<{ ok: true }>>;
  login(input: { phone: string; password: string }): Promise<ApiResult<{ ok: true }>>;
  adminLogin(input: {
    phone: string;
    password: string;
    totpCode?: string;
  }): Promise<ApiResult<{ ok: true; role: string }>>;
  logout(): Promise<ApiResult<{ ok: true }>>;
  getMe(): Promise<ApiResult<BackendMeResponse>>;
  submitKyc(input: {
    nationalId: string;
    birthDate: string;
  }): Promise<ApiResult<{ status: 'pending' | 'verified' }>>;
  setDepositLimit(amount: number): Promise<ApiResult<{ ok: true }>>;
  selfExclude(days: number): Promise<ApiResult<{ ok: true }>>;

  // Trading
  quoteBuy(input: {
    marketId: string;
    side: Side;
    amount: number;
    maxPrice: number;
  }): Promise<ApiResult<BuyQuote>>;
  quoteCashout(input: {
    marketId: string;
    side: Side;
    qty: number;
  }): Promise<ApiResult<CashoutQuote>>;
  placeOrder(input: {
    marketId: string;
    side: Side;
    price: number;
    qty: number;
    tif?: TimeInForce;
  }): Promise<ApiResult<OrderResult>>;
  quickBet(input: {
    marketId: string;
    side: Side;
    amount: number;
    maxPrice: number;
  }): Promise<ApiResult<OrderResult>>;
  cashout(input: {
    marketId: string;
    side: Side;
    qty: number;
  }): Promise<ApiResult<OrderResult>>;
  cancelOrder(orderId: string): Promise<ApiResult<{ ok: true }>>;

  // Wallet & Payments (play-money only)
  deposit(input: {
    amount: number;
    method: PaymentMethod;
    accountHint?: string;
  }): Promise<ApiResult<{ id: number | string; status: 'pending' | 'success' | 'failed' }>>;
  withdraw(input: {
    amount: number;
    method: PaymentMethod;
    accountHint?: string;
  }): Promise<ApiResult<{ id: number | string; status: 'pending' | 'success' | 'failed' }>>;
  refreshPayment(
    paymentId: number | string
  ): Promise<ApiResult<{ status: 'pending' | 'success' | 'failed' }>>;

  // Disputes (trader)
  fileDispute(marketId: string, reason: string): Promise<ApiResult<{ id: number; status: 'disputed' }>>;

  // Admin Ops & Governance
  adminOverview(): Promise<ApiResult<BackendAdminOverview>>;
  adminDecideKyc(
    userId: number,
    decision: 'approve' | 'reject'
  ): Promise<ApiResult<{ ok: true }>>;
  adminReconcilePayments(): Promise<ApiResult<{ results: string[] }>>;
  adminListMarkets(): Promise<ApiResult<BackendMarketSummary[]>>;
  adminCreateEvent(input: CreateEventInput): Promise<ApiResult<{ id: number }>>;
  adminCreateMarket(
    input: CreateMarketDraftInput
  ): Promise<ApiResult<{ id: number; status: 'draft' }>>;
  adminScheduleMarket(
    marketId: string | number,
    opensAtMs: number,
    closesAtMs: number
  ): Promise<ApiResult<{ status: 'scheduled' }>>;
  adminOpenMarket(marketId: string | number): Promise<ApiResult<{ status: 'open' }>>;
  adminPauseMarket(marketId: string | number): Promise<ApiResult<{ status: 'paused' }>>;
  adminResumeMarket(marketId: string | number): Promise<ApiResult<{ status: 'open' }>>;
  adminCloseMarket(marketId: string | number): Promise<ApiResult<{ status: 'closed' }>>;
  adminAddClarification(
    marketId: string | number,
    text: string
  ): Promise<ApiResult<{ id: number }>>;
  adminProposeDetermination(
    marketId: string | number,
    input: ProposeDeterminationInput
  ): Promise<ApiResult<{ id: number; status: 'proposed' }>>;
  adminRejectDetermination(
    marketId: string | number,
    determinationId: number,
    reason: string
  ): Promise<ApiResult<{ status: 'rejected' }>>;
  adminApproveDetermination(
    marketId: string | number,
    determinationId: number
  ): Promise<ApiResult<{ status: 'determined'; dispute_until: number }>>;
  adminDecideDispute(
    marketId: string | number,
    disputeId: number,
    action: 'dismiss' | 'uphold',
    reason: string
  ): Promise<ApiResult<{ status: 'resolved' }>>;
  adminProposeAdjustment(
    marketId: string | number,
    userId: number,
    amount: number,
    reason: string
  ): Promise<ApiResult<{ id: number; status: 'proposed' }>>;
  adminApproveAdjustment(
    marketId: string | number,
    adjustmentId: number
  ): Promise<ApiResult<{ status: 'approved' }>>;
  adminGetLiquidity(): Promise<ApiResult<BackendLiquidityStatus>>;
  adminConfigureLiquidity(
    input: ConfigureLiquidityInput
  ): Promise<ApiResult<{ ok: true }>>;
  adminSetLiquidityEnabled(enabled: boolean): Promise<ApiResult<{ enabled: boolean }>>;

  // UI-only Planned Endpoints (mock-backed until backend implements)
  listSuggestions(filters?: {
    category?: SuggestionCategory | 'All';
    status?: SuggestionStatus | 'all';
    q?: string;
    pagination?: PaginationParams;
  }): Promise<ApiResult<PaginatedResult<MarketSuggestion>>>;
  listNotifications(): Promise<ApiResult<AppNotification[]>>;
  syncStateSnapshot?(): ExchangeState;
}
