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

export type AdminRole =
  | 'owner'
  | 'market_creator'
  | 'resolver'
  | 'support'
  | 'finance'
  | 'read_only';

/** Exact FastAPI backend payload shapes from /temp_esekoko/app/main.py */
export interface BackendConfigResponse {
  mode: 'play' | 'real';
  fee: number;
  licence: string;
  brand?: {
    name: string;
    default_locale: 'rw' | 'en' | 'fr';
    locales: Array<'rw' | 'en' | 'fr'>;
    logo: { light: string; dark: string };
  };
}

export interface BackendHealthResponse {
  status: 'healthy' | 'degraded';
  database: Record<string, unknown>;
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
  event_title_rw?: string | null;
  event_title_en?: string | null;
  event_title_fr?: string | null;
  event_mutually_exclusive: boolean;
  status: ExtendedMarketStatus;
  volume: number;
  last: number | null;
  ask_yes: number | null;
  ask_no: number | null;
}

export interface BackendAdminNbaGame {
  game_id: number;
  provider_ref: string;
  home_team_name: string | null;
  away_team_name: string | null;
  home_score: string | null;
  away_score: string | null;
  status: string;
  status_text: string | null;
  live_minute: string | null;
  start_time: string | null;
  last_updated: number | null;
  market_id: number | null;
  market_status: ExtendedMarketStatus | null;
  market_title: string | null;
  fair_price: number | null;
  publish_reason: string;
  result_status?: string | null;
  result_mismatch?: boolean;
  rules_locked_for_review?: boolean;
  void_due?: boolean;
}

export type ExtendedMarketStatus =
  | MarketStatus
  | 'draft'
  | 'scheduled'
  | 'paused';

export interface BackendDetermination {
  id: number;
  market_id: number;
  market_title?: string;
  market_status?: ExtendedMarketStatus;
  outcome: 'yes' | 'no' | 'void';
  observed_value: string;
  source_url: string;
  evidence_copy: string;
  proposer_id: number;
  proposer_name?: string;
  provider_mismatch?: boolean;
  provider_ref?: string | null;
  game_status?: string | null;
  home_team_name?: string | null;
  away_team_name?: string | null;
  home_score?: string | null;
  away_score?: string | null;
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
 text_rw?: string;
 text_en?: string;
 text_fr?: string;
  created: number;
}

export interface BackendMarketDetail extends BackendMarketSummary {
  book: { yes: Array<[number, number]>; no: Array<[number, number]> };
  history: Array<[number, number]>; // [unixSeconds, yesPrice]
  determination: BackendDetermination | null;
  viewer_has_traded?: boolean;
  viewer_disputed?: boolean;
  can_dispute?: boolean;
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
  admin_role?: AdminRole;
  phone_verified?: boolean | number;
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

export interface BackendPortfolioResponse {
  balance: number;
  available: number;
  value: number;
  profit_loss: number;
  positions: Array<
    BackendMarketSummary & {
      yes: number;
      no: number;
      chance: number;
      mark_value: number;
      cashout: { contracts: number; receive: number } | null;
    }
  >;
  orders: Array<{
    id: number;
    market_id: number;
    side: Side;
    price: number;
    remaining: number;
    created: number;
    title: string;
    market_status: string;
  }>;
  settled: Array<
    BackendMarketSummary & {
      profit_loss: number;
      payout: number;
      determination: BackendDetermination | null;
    }
  >;
  history: Array<{ id: number; amount: number; kind: string; created: number }>;
}

export interface BackendNotificationRecord {
  id: string;
  type: 'filled' | 'closing_soon' | 'settled';
  market_id: number;
  title: string;
  title_rw?: string;
  title_en?: string;
  title_fr?: string;
  created: number;
  quantity?: number;
  price?: number;
  outcome?: string;
  evidence?: string;
  status?: string;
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

export interface BackendAdminAccount {
  id: number;
  name: string;
  phone: string;
  role: AdminRole;
  totp_enabled: boolean;
}

export interface BackendAdminDashboard {
  active_users: number;
  volume: number;
  open_interest: number;
  fees: number;
  bot_profit_loss: number;
  pending_tasks: Record<string, number>;
  integrations: Record<string, { provider: string; status: string }>;
  ledger: {
    zero_sum: boolean;
    balances_match: boolean;
    user_mismatches: number;
    system_mismatches: number;
  };
}

export interface BackendAdminUser {
  id: number;
  phone: string;
  name: string;
  is_admin: boolean | number;
  admin_role: AdminRole;
  kyc_status: string;
  balance: number;
  deposit_limit: number;
  excluded_until: number;
  created: number;
}

export interface BackendAdminUserDetail {
  user: BackendAdminUser;
  positions: Array<{ market_id: number; yes: number; no: number; title: string; status: string }>;
  ledger: Array<{ id: number; amount: number; kind: string; ref: string | null; created: number }>;
  orders: Array<{
    id: number;
    market_id: number;
    side: string;
    price: number;
    remaining: number;
    status: string;
    title: string;
  }>;
}

export interface BackendAdminFinance {
  accounts: Array<{ name: string; balance: number }>;
  ledger: Array<{
    id: number;
    user_id: number | null;
    account: string;
    amount: number;
    kind: string;
    ref: string | null;
    created: number;
    user_name: string | null;
  }>;
  payments: Array<{
    id: number;
    user_id: number;
    direction: string;
    amount: number;
    reference?: string;
    status: string;
    created: number;
    user_name: string;
  }>;
}

export interface BackendAdminRisk {
  trades: Array<{
    id: number;
    market_id: number;
    yes_price: number;
    qty: number;
    created: number;
    previous_price: number | null;
    title: string;
    closes_at: number;
    taker_user: number;
    maker_user: number;
    taker_name: string;
    maker_name: string;
  }>;
  limits: Array<{
    user_id: number;
    market_id: number;
    position_limit: number;
    reason: string;
    user_name: string;
    market_title: string;
  }>;
  positions: Array<{
    user_id: number;
    market_id: number;
    yes: number;
    no: number;
    user_name: string;
    market_title: string;
  }>;
  emergency_stop: boolean;
}

export interface BackendAdminSettings {
  mode: 'play' | 'real';
  fee: number;
  dispute_window_seconds: number;
  payment_provider: string;
  emergency_stop: boolean;
  liquidity_enabled: boolean;
  logos_enabled: boolean;
  nba_live_position_limit: number;
}

export interface BackendConnectorField {
  key: string;
  label: string;
  type: 'text' | 'url' | 'secret' | 'number' | 'select';
  required: boolean;
  options?: string[];
}

export interface BackendConnectorDefinition {
  id: string;
  category: string;
  name: string;
  description: string;
  status: 'verified' | 'unverified' | 'planned';
  schema: BackendConnectorField[];
  secret_fields: string[];
}

export interface BackendConnectorInstance {
  id: number;
  type: string;
  name: string;
  enabled: boolean;
  config: Record<string, string | number | boolean>;
  last_run_at: number | null;
  last_error: string | null;
  next_run_at: number;
  created: number;
  updated: number;
}

export interface BackendConnectorRun {
  id: number;
  connector_id: number;
  status: string;
  started_at: number;
  completed_at: number | null;
  last_error: string | null;
  result: string | null;
}

export interface BackendConnectorProposal {
  id: number;
  connector_id: number;
  market_id: number;
  proposed_outcome: 'yes' | 'no';
  observed_value: string;
  raw_response: string;
  source_url: string;
  status: string;
  created: number;
  type: string;
  name: string;
}

export interface BackendWebhookRecord {
  id: number;
  url: string;
  event_types: string;
  enabled: boolean | number;
  created: number;
}

export interface BackendApiKeyRecord {
  id: number;
  name: string;
  prefix: string;
  scopes: string;
  rate_limit: number;
  enabled: boolean | number;
  created: number;
  last_used_at: number | null;
}

export interface BackendAdminAudit {
  admin: Array<{
    id: number;
    actor_id: number;
    action: string;
    target_type: string;
    target_id: number | null;
    details: string;
    created: number;
    actor_name: string | null;
  }>;
  market: Array<{
    id: number;
    market_id: number;
    action: string;
    from_status: string | null;
    to_status: string | null;
    details: string;
    created: number;
    actor_name: string | null;
  }>;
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
  getHealth(): Promise<ApiResult<BackendHealthResponse>>;

  // Discovery
  listMarkets(): Promise<ApiResult<Market[]>>;
  listEvents(): Promise<ApiResult<MarketEvent[]>>;
  getMarketDetail(marketId: string): Promise<ApiResult<MarketGovernanceDetail>>;

  // Identity, Auth & Recovery
  register(input: {
    name: string;
    phone: string;
    password: string;
    adult: boolean;
  }): Promise<ApiResult<{ ok: true }>>;
  login(input: { phone: string; password: string }): Promise<ApiResult<{ ok: true }>>;
  logout(): Promise<ApiResult<{ ok: true }>>;
  getMe(): Promise<ApiResult<BackendMeResponse>>;
  getPortfolio(): Promise<ApiResult<BackendPortfolioResponse>>;
  startPhoneVerification(): Promise<ApiResult<{ ok: boolean; code?: string }>>;
  verifyPhone(code: string): Promise<ApiResult<{ ok: boolean }>>;
  requestPasswordReset(phone: string): Promise<ApiResult<{ ok: boolean; token?: string }>>;
  confirmPasswordReset(token: string, password: string): Promise<ApiResult<{ ok: boolean }>>;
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

  // Admin Auth & Governance
  adminLogin(input: {
    phone: string;
    password: string;
    totpCode?: string;
  }): Promise<ApiResult<{ ok: boolean; role: AdminRole; totp_setup_required?: boolean }>>;
  getAdminMe(): Promise<ApiResult<BackendAdminAccount>>;
  adminTotpSetup(): Promise<ApiResult<{ secret: string; uri: string }>>;
  adminTotpEnable(code: string, replace?: boolean): Promise<ApiResult<{
    ok: boolean;
    replacement_required?: boolean;
    secret?: string;
    uri?: string;
  }>>;
  adminOverview(): Promise<ApiResult<BackendAdminOverview>>;
  adminDashboard(): Promise<ApiResult<BackendAdminDashboard>>;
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
  adminEditMarket(
    marketId: string | number,
    input: CreateMarketDraftInput
  ): Promise<ApiResult<{ status: ExtendedMarketStatus }>>;
  adminCloneMarket(
    marketId: string | number,
    opensAtMs: number,
    closesAtMs: number
  ): Promise<ApiResult<{ id: number; status: 'draft' }>>;
  adminImportMarkets(csvText: string): Promise<ApiResult<{ ids: number[] }>>;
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

  // Admin Users, Finance, Risk, Connectors, Webhooks, API Keys, Audit (Phases 4-6)
  adminListUsers(query?: string): Promise<ApiResult<BackendAdminUser[]>>;
  adminGetUser(userId: number): Promise<ApiResult<BackendAdminUserDetail>>;
  adminSetUserLimit(
    userId: number,
    depositLimit: number,
    reason: string
  ): Promise<ApiResult<{ deposit_limit: number }>>;
  adminSuspendUser(
    userId: number,
    days: number,
    reason: string
  ): Promise<ApiResult<{ excluded_until: number }>>;
  adminListRoles(): Promise<ApiResult<{ roles: AdminRole[] }>>;
  adminAssignRole(
    userId: number,
    role: AdminRole,
    reason: string
  ): Promise<ApiResult<{ role: AdminRole }>>;
  adminGetFinance(): Promise<ApiResult<BackendAdminFinance>>;
  adminGetRisk(): Promise<ApiResult<BackendAdminRisk>>;
  adminSetRiskLimit(input: {
    userId: number;
    marketId: number;
    positionLimit: number;
    reason: string;
  }): Promise<ApiResult<{ ok: boolean }>>;
  adminSetEmergencyStop(
    enabled: boolean,
    reason: string
  ): Promise<ApiResult<{ enabled: boolean }>>;
  adminGetSettings(): Promise<ApiResult<BackendAdminSettings>>;
  adminGetAudit(): Promise<ApiResult<BackendAdminAudit>>;
  adminGetConnectors(): Promise<
    ApiResult<{ registry: BackendConnectorDefinition[]; instances: BackendConnectorInstance[] }>
  >;
  adminCreateConnector(input: {
    type: string;
    name: string;
    enabled: boolean;
    config: Record<string, string | number | boolean>;
  }): Promise<ApiResult<{ id: number }>>;
  adminUpdateConnector(
    connectorId: number,
    input: {
      name: string;
      enabled: boolean;
      config: Record<string, string | number | boolean>;
    }
  ): Promise<ApiResult<{ ok: boolean }>>;
  adminTestConnector(
    connectorId: number
  ): Promise<ApiResult<{ ok: boolean; status?: string; detail?: string; value?: string; proposed_outcome?: string }>>;
  adminRunConnector(connectorId: number): Promise<ApiResult<Record<string, unknown>>>;
  adminGetConnectorRuns(connectorId: number): Promise<ApiResult<BackendConnectorRun[]>>;
  adminGetConnectorProposals(): Promise<ApiResult<BackendConnectorProposal[]>>;
  adminGetWebhooks(): Promise<ApiResult<BackendWebhookRecord[]>>;
  adminCreateWebhook(input: {
    url: string;
    secret: string;
    eventTypes: string[];
  }): Promise<ApiResult<{ id: number }>>;
  adminTestWebhook(
    webhookId: number
  ): Promise<ApiResult<{ status: string; attempts: number; last_error: string | null }>>;
  adminGetApiKeys(): Promise<ApiResult<BackendApiKeyRecord[]>>;
  adminCreateApiKey(input: {
    name: string;
    scopes: string[];
    rateLimit: number;
  }): Promise<ApiResult<{ id: number; key: string }>>;
  adminRevokeApiKey(keyId: number): Promise<ApiResult<{ ok: boolean }>>;

  // Live Notifications + Planned Suggestions
  listNotifications(): Promise<ApiResult<AppNotification[]>>;
  listSuggestions(filters?: {
    category?: SuggestionCategory | 'All';
    status?: SuggestionStatus | 'all';
    q?: string;
    pagination?: PaginationParams;
  }): Promise<ApiResult<PaginatedResult<MarketSuggestion>>>;
  syncStateSnapshot?(): ExchangeState;
}
