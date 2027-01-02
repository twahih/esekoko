import type {
  AlertDirection,
  AlertStatus,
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
  PriceAlert,
  Side,
  SuggestionCategory,
  SuggestionStatus,
  TimeInForce,
  Trade,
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
  logos_enabled?: boolean;
}

export interface BackendSmsCapabilities {
  sms_provider: string;
  sms_mode: 'real' | 'demo_on_screen' | 'unconfigured';
  password_reset_enabled: boolean;
  phone_verification_enabled: boolean;
  demo_codes_exposed: boolean;
}

export interface BackendHealthResponse {
  status: 'healthy' | 'degraded';
  database: Record<string, unknown>;
  capabilities?: BackendSmsCapabilities;
}

export interface BackendMarketSummary {
  id: number;
  event_id: number | null;
  category: Category;
  max_order_size?: number | null;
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
  open_at: number | null; // unix seconds (null when unset)
  created?: number | null; // unix seconds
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
  event_description?: string | null;
  event_kind?: string | null;
  event_starts_at?: number | null;
  event_source_key?: string | null;
  event_mutually_exclusive: boolean;
  event_metadata?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  game_id?: number | null;
  contract_type?: string | null;
  outcome_key?: string | null;
  short_label?: string | null;
  short_label_en?: string | null;
  short_label_rw?: string | null;
  short_label_fr?: string | null;
  series_code?: string | null;
  comparison?: string | null;
  threshold_value?: number | null;
  upper_threshold_value?: number | null;
  unit?: string | null;
  period?: string | null;
  release_type?: string | null;
  game?: {
    id: number;
    sport: string;
    league: string;
    status: string;
    status_text: string;
    start_time: number | string | null;
    home_team_name: string;
    away_team_name: string;
    home_score: string | number | null;
    away_score: string | number | null;
    live_minute: string | null;
    matchweek: number | null;
    season: string | null;
    provider_ref: string | null;
    venue?: string | null;
  } | null;
  status: ExtendedMarketStatus;
  volume: number;
  human_volume?: number;
  bot_volume?: number;
  last: number | null;
  history?: Array<[number, number]>;
  book_state?: 'two_sided' | 'one_sided' | 'empty';
  ask_yes: number | null;
  ask_no: number | null;
  best_yes_bid?: number | null;
  best_no_bid?: number | null;
  midpoint_yes?: number | null;
  real_money_eligible?: boolean;
  yes_label?: { en: string; fr: string; rw: string };
  no_label?: { en: string; fr: string; rw: string };
  yes_condition?: { en: string; fr: string; rw: string };
  no_condition?: { en: string; fr: string; rw: string };
  wording_complete?: boolean;
  wording_missing?: string[];
  wording_reviewed?: boolean;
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
  raw_payload_id?: number | null;
  evidence_sha256?: string | null;
  evidence_artifact_path?: string | null;
  retrieved_at?: number | null;
  cross_check_status?: 'unverified' | 'matched' | 'mismatch' | 'single_source' | string | null;
  secondary_source?: string | null;
  secondary_value?: string | null;
  checklist_json?: string | null;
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
  full_book?: { yes: Array<[number, number]>; no: Array<[number, number]> };
  open_interest?: number;
  history: Array<[number, number]>; // [unixSeconds, yesPrice]
  recent_trades?: Array<{
    id: number;
    yes_price: number;
    qty: number;
    taker_side: Side;
    created: number;
  }>;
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
  source_key?: string | null;
  event_kind?: string | null;
  external_ref?: string | null;
  starts_at?: number | null;
  metadata?: Record<string, unknown>;
  markets: BackendMarketSummary[];
}

export interface BackendMeResponse {
  id: number;
  name: string;
  phone: string;
  balance: number;
  available: number;
  deposited_today?: number;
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
    yes_cost_total?: number | null;
    no_cost_total?: number | null;
    yes_fee_total?: number | null;
    no_fee_total?: number | null;
    yes_cost_incl_fee?: number | null;
    no_cost_incl_fee?: number | null;
    title: string;
    title_rw?: string | null;
    title_en?: string | null;
    title_fr?: string | null;
    yes_label?: { en: string; fr: string; rw: string };
    no_label?: { en: string; fr: string; rw: string };
    yes_condition?: { en: string; fr: string; rw: string };
    no_condition?: { en: string; fr: string; rw: string };
  }>;
  orders: Array<{
    id: number;
    market_id: number;
    side: Side;
    price: number;
    remaining: number;
    created?: number;
    title: string;
    title_rw?: string | null;
    title_en?: string | null;
    title_fr?: string | null;
    yes_label?: { en: string; fr: string; rw: string };
    no_label?: { en: string; fr: string; rw: string };
    yes_condition?: { en: string; fr: string; rw: string };
    no_condition?: { en: string; fr: string; rw: string };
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
    rail?: PaymentMethod | string;
    account_hint?: string;
    created?: number;
  }>;
}

export interface BackendActivityItem {
  id: string;
  kind: 'buy' | 'cashout' | 'deposit' | 'withdraw' | 'settlement' | 'fee' | string;
  market_id?: number | null;
  side?: Side | null;
  contracts?: number | null;
  net_receive?: number | null;
  fee?: number | null;
  cost_paid?: number | null;
  pnl?: number | null;
  amount: number;
  created: number;
  text_en: string;
  text_fr: string;
  text_rw: string;
  title?: string | null;
  title_en?: string | null;
  title_fr?: string | null;
  title_rw?: string | null;
  yes_label?: { en: string; fr: string; rw: string } | null;
  no_label?: { en: string; fr: string; rw: string } | null;
}

export interface BackendPortfolioResponse {
  balance: number;
  reserved?: number;
  available: number;
  marked_value?: number;
  cashout_value?: number | null;
  cost_paid_total?: number | null;
  cashout_pnl?: number | null;
  value: number;
  equity?: number;
  total_deposits?: number;
  net_deposits?: number;
  pending_deposits?: number;
  pending_withdrawals?: number;
  equity_change?: number;
  fees_paid?: number;
  profit_loss: number;
  settled_realized_pnl?: number;
  netting_realized_pnl?: number | null;
  realized_pnl?: number;
  unrealized_pnl?: number | null;
  cost_basis_complete?: boolean;
  counts?: {
    open_positions: number;
    open_position_sides: number;
    open_orders: number;
    orders_total: number;
    trades_total: number;
    ledger_total: number;
    settled_total: number;
    activity_total?: number;
  };
  positions: Array<
    BackendMarketSummary & {
      yes: number;
      no: number;
      reserved_yes?: number;
      reserved_no?: number;
      available_yes_to_sell?: number;
      available_no_to_sell?: number;
      yes_cost_total?: number | null;
      no_cost_total?: number | null;
      yes_fee_total?: number | null;
      no_fee_total?: number | null;
      yes_cost_incl_fee?: number | null;
      no_cost_incl_fee?: number | null;
      cost_total?: number | null;
      cost_paid_total?: number | null;
      unrealized_pnl?: number | null;
      chance: number;
      mark_value: number;
      cashout_value?: number | null;
      cashout_pnl?: number | null;
      cashout_partial?: boolean;
      cashout: {
        market_id?: number;
        side?: Side;
        requested?: number;
        contracts: number;
        average_price?: number | null;
        fee?: number;
        receive: number;
        unfilled?: number;
      } | null;
    }
  >;
  orders: Array<{
    id: number;
    market_id: number;
    side: Side;
    price: number;
    qty?: number;
    remaining: number;
    filled?: number;
    status?: string;
    time_in_force?: string;
    post_only?: boolean;
    reserved_estimate?: number;
    created: number;
    title: string;
    title_rw?: string | null;
    title_en?: string | null;
    title_fr?: string | null;
    yes_label?: { en: string; fr: string; rw: string };
    no_label?: { en: string; fr: string; rw: string };
    yes_condition?: { en: string; fr: string; rw: string };
    no_condition?: { en: string; fr: string; rw: string };
    market_status: string;
  }>;
  order_history?: Array<{
    id: number;
    market_id: number;
    side: Side;
    price: number;
    qty: number;
    remaining: number;
    filled: number;
    status: string;
    time_in_force?: string;
    post_only?: boolean;
    created: number;
    title: string;
    title_rw?: string | null;
    title_en?: string | null;
    title_fr?: string | null;
    yes_label?: { en: string; fr: string; rw: string };
    no_label?: { en: string; fr: string; rw: string };
    market_status: string;
  }>;
  trade_history?: Array<{
    id: number;
    market_id: number;
    yes_price: number;
    exec_price: number;
    qty: number;
    role: 'taker' | 'maker';
    side: Side;
    order_id: number;
    created: number;
    title: string;
    title_rw?: string | null;
    title_en?: string | null;
    title_fr?: string | null;
    yes_label?: { en: string; fr: string; rw: string };
    no_label?: { en: string; fr: string; rw: string };
    market_status: string;
  }>;
  settled: Array<
    BackendMarketSummary & {
      profit_loss: number;
      payout?: number;
      adjustments?: number;
      determination: BackendDetermination | null;
    }
  >;
  history?: Array<{
    id: number;
    amount: number;
    kind: string;
    ref?: string | null;
    created: number;
  }>;
  activity?: BackendActivityItem[];
}

export interface BackendNotificationRecord {
  id: string;
  type:
    | 'filled'
    | 'closing_soon'
    | 'settled'
    | 'price_alert'
    | 'comment_reply'
    | 'report_resolved'
    | 'followed_story';
  market_id?: number | null;
  cluster_id?: number | null;
  post_id?: number | null;
  target_type?: string | null;
  target_id?: string | null;
  category?: string | null;
  title: string;
  title_rw?: string;
  title_en?: string;
  title_fr?: string;
  reply_body?: string;
  author_handle?: string;
  created: number;
  quantity?: number;
  price?: number;
  side?: Side;
  direction?: AlertDirection;
  target_probability?: number;
  outcome?: string;
  evidence?: string;
  status?: string;
  read?: boolean;
}

export interface BackendPriceAlert {
  id: number;
  user_id: number;
  market_id: number;
  market_title: string;
  side: Side;
  direction: AlertDirection;
  target_probability: number;
  status: AlertStatus;
  triggered_at?: number | null;
  triggered_price?: number | null;
  push_enabled?: boolean;
  created: number;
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
  human_volume?: number;
  bot_volume?: number;
  open_interest: number;
  fees: number;
  bot_profit_loss: number;
  pending_tasks: {
    kyc?: number;
    closed_markets?: number;
    open_disputes?: number;
    adjustments?: number;
    [key: string]: number | undefined;
  };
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
  logos_enabled?: boolean;
  nba_live_position_limit?: number;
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
  raw_payload_id?: number | null;
  promoted_determination_id?: number | null;
}

export interface BackendEvidenceCaptureResult {
  id: number;
  url: string;
  sha256: string;
  fetched: number;
  artifact_path: string | null;
  http_status: number | null;
  content_type: string | null;
}

export interface BackendObservationLinkedMarket {
  market_id: number;
  comparison: string;
  threshold_value: number;
  upper_threshold_value?: number | null;
  period?: string | null;
  release_type: string;
  title: string;
  status: ExtendedMarketStatus;
}

export interface BackendObservation {
  id: number;
  source: string;
  series_code: string;
  period: string;
  release_type: 'first_published' | 'revised' | string;
  value: number;
  unit: string | null;
  published_at: number | null;
  retrieved_at: number | null;
  source_url: string | null;
  raw_payload_id: number | null;
  linked_markets?: BackendObservationLinkedMarket[];
}

export interface BackendPublicationCalendarItem {
  id: number;
  category: Category;
  title: string;
  source: string;
  status: ExtendedMarketStatus;
  closes_at: number;
  expected_publication_at: number | null;
  latest_determination_at: number | null;
  void_due: number;
  real_money_eligible: boolean;
  overdue_publication: boolean;
}

export interface BackendFrozenDisputeItem {
  determination_id: number;
  market_id: number;
  outcome: 'yes' | 'no' | 'void';
  dispute_until: number;
  cross_check_status: string | null;
  evidence_sha256: string | null;
  market_title: string;
  open_disputes: number;
}

export interface BackendPublicationCalendarResponse {
  calendar: BackendPublicationCalendarItem[];
  frozen_disputes: BackendFrozenDisputeItem[];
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

/** Public NBA data-source contracts (commit 8da59bb) */
export interface BackendNbaGameSummary {
  id: number;
  provider_id: string | null;
  provider_ref: string | null;
  status: string;
  status_text: string | null;
  start_time: string | number | null;
  home_score: string | number | null;
  away_score: string | number | null;
  live_minute: string | null;
  periods: unknown;
  home_team_name: string | null;
  away_team_name: string | null;
  venue: string | null;
  last_updated: number | null;
  freshness: 'fresh' | 'stale' | 'final' | 'unavailable';
  market: BackendMarketSummary | null;
  market_draft: boolean;
  market_fair_price?: number | null;
}

export interface BackendNbaGamesResponse {
  games: BackendNbaGameSummary[];
  last_updated: number;
  attribution: { text?: string; link?: string; [key: string]: unknown } | string;
}

export interface BackendNbaGameDetail extends BackendNbaGameSummary {
  box_score: unknown;
  attribution: { text?: string; link?: string; [key: string]: unknown } | string;
}

export interface BackendNbaStandingsResponse {
  tables: unknown[];
  last_updated: number | null;
  freshness: 'fresh' | 'stale' | 'unavailable';
  attribution: { text?: string; link?: string; [key: string]: unknown } | string;
}

/** Admin Data Sources contracts (commit 8da59bb) */
export interface BackendDataSourceField {
  key: string;
  label: string;
  type: 'text' | 'secret' | 'url' | 'number' | 'select';
  required: boolean;
  options?: string[];
}

export interface BackendDataSourceDefinition {
  key: string;
  name: string;
  version: string;
  category: string;
  capabilities: string[];
  schema: BackendDataSourceField[];
  secret_fields: string[];
  attribution: { text: string; link: string; required: boolean };
  request_limits: { requests_per_day: number; burst: number };
  default_refresh_seconds: number;
}

export interface BackendDataSourceInstance {
  id: number;
  source_key: string;
  name: string;
  enabled: boolean;
  config: Record<string, string | number | boolean | null>;
  health: 'healthy' | 'error' | 'paused' | 'unknown' | string;
  last_success: number | null;
  last_error: string | null;
  requests_used_today: number;
  request_limit: number;
  next_run: number | null;
}

export interface BackendDataSourceSaveInput {
  sourceKey: string;
  name: string;
  enabled: boolean;
  config: Record<string, string | number | boolean | null>;
  requestLimit?: number;
}

export interface BackendDataSourceRun {
  id: number;
  source_id: number;
  job_type: string;
  started: number;
  ended: number | null;
  outcome: string | null;
  http_status: number | null;
  requests_used: number;
  records_changed: number;
  error: string | null;
}

/** Admin pending & bulk determinations (commit 8da59bb) */
export interface BackendPendingDetermination extends BackendDetermination {
  market_title: string;
  market_status: ExtendedMarketStatus;
  provider_ref?: string | null;
  home_team_name?: string | null;
  away_team_name?: string | null;
  home_score?: string | number | null;
  away_score?: string | number | null;
  game_status?: string | null;
}

export interface BulkDeterminationApprovalItem {
  marketId: number;
  determinationId: number;
}

/** Admin NBA Markets & Live Risk (commit 8da59bb) */
export interface BackendAdminNbaMarket {
  game_id: number;
  provider_ref: string | null;
  home_team_name: string | null;
  away_team_name: string | null;
  home_score: string | number | null;
  away_score: string | number | null;
  status: string;
  status_text: string | null;
  live_minute: string | null;
  start_time: string | number | null;
  last_updated: number | null;
  market_id: number | null;
  market_status: ExtendedMarketStatus | null;
  market_title: string | null;
  fair_price: number | null;
  publish_reason: string;
  result_status: 'settled' | 'voided' | 'awaiting-result' | 'result-ready' | null;
  result_mismatch: boolean;
  rules_locked_for_review: boolean;
  void_due: boolean;
}

export interface BulkGamePublishInput {
  gameIds: number[];
  fairPrice: number;
  spread: number;
  size: number;
  inventoryCap: number;
  maxLoss: number;
}

export interface BulkGamePublishResult {
  published: Array<{ game_id: number; market_id: number }>;
  updated: Array<{ game_id: number; market_id: number }>;
}

/** Normalized domain view of lifecycle governance data used by the UI */
export interface MarketGovernanceDetail {
  marketId: string;
  status: ExtendedMarketStatus;
  outcome: 'yes' | 'no' | 'void' | null;
  evidence: string | null;
  voidDue: boolean;
  openAt: number | null;
  createdAt?: number | null;
  expectedPublicationAt: number | null;
  latestDeterminationAt: number | null;
  delayPolicy: string;
  revisionPolicy: string;
  cancellationPolicy: string;
  determination: BackendDetermination | null;
  viewerHasTraded?: boolean;
  viewerDisputed?: boolean;
  canDispute?: boolean;
  disputes: BackendDispute[];
  adjustments: BackendAdjustment[];
  clarifications: BackendClarification[];
  audit: BackendAuditEntry[];
  book?: { yes: Array<[number, number]>; no: Array<[number, number]> };
  fullBook?: { yes: Array<[number, number]>; no: Array<[number, number]> };
  openInterest?: number;
  history?: Array<{ ts: number; yes: number }>;
  recentTrades?: Trade[];
}

export interface CreateEventInput {
  category: Category;
  title: string;
  titleRw?: string;
  titleEn?: string;
  titleFr?: string;
  description: string;
  descriptionRw?: string;
  descriptionEn?: string;
  descriptionFr?: string;
  mutuallyExclusive: boolean;
}

export interface CreateMarketDraftInput {
  category: Category;
  title: string;
  titleRw?: string;
  titleEn?: string;
  titleFr?: string;
  rules: string;
  rulesRw?: string;
  rulesEn?: string;
  rulesFr?: string;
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
  rawPayloadId?: number | null;
  checklist?: Record<string, boolean> | null;
  secondarySource?: string;
  secondaryValue?: string;
  mismatchOverrideReason?: string;
}

export interface ProposeDeterminationResponse {
  id: number;
  status: 'proposed';
  provider_mismatch?: boolean;
  raw_payload_id?: number | null;
  evidence_sha256?: string | null;
  cross_check_status?: string;
}

export interface ManualObservationCreateInput {
  source: string;
  seriesCode: string;
  period: string;
  value: number;
  unit?: string;
  sourceUrl: string;
  rawPayloadId: number;
  momValue?: number;
}

export interface NisrCpiRunInput {
  period: string;
  url?: string;
  htmlBase64?: string;
  pdfBase64?: string;
  fetchRemote?: boolean;
  autoPropose?: boolean;
  marketIds?: number[];
  checklist?: Record<string, boolean>;
  dryRun?: boolean;
}

export interface NisrCpiRunResult {
  ok: boolean;
  dry_run: boolean;
  source: string;
  period: string;
  urban_yoy: string;
  urban_mom: string | null;
  cross_check: { cross_check_status: string; mismatch: boolean; detail: string };
  proposal_blocked: boolean;
  raw_payload?: BackendEvidenceCaptureResult | null;
  html_payload?: BackendEvidenceCaptureResult | null;
  pdf_payload?: BackendEvidenceCaptureResult | null;
  observation_yoy?: Record<string, unknown> | null;
  observation_mom?: Record<string, unknown> | null;
  proposed_determinations?: Array<Record<string, unknown>>;
}

export interface BackendRplMatch {
  id: number;
  provider_ref: string | null;
  season: string | null;
  matchweek: number | null;
  status: string;
  status_text: string | null;
  start_time: number | null;
  home_team_name: string | null;
  away_team_name: string | null;
  home_score: string | number | null;
  away_score: string | number | null;
  regulation_only: boolean;
  last_updated: number | null;
  markets: Array<BackendMarketSummary & { outcome_key?: string }>;
}

export interface BackendRplMatchesResponse {
  matches: BackendRplMatch[];
  last_updated: number;
  attribution: { text?: string; link?: string; [key: string]: unknown } | string;
  official_source: string;
}

export interface BackendAutomationGate {
  source_key: string;
  auto_propose_enabled: boolean;
  manual_confirmations_count: number;
  required_confirmations: number;
  shadow_parity_days: number;
  always_manual: boolean;
  consecutive_errors: number;
  last_error: string | null;
  updated: number;
  eligible_for_auto: boolean;
}

export interface BackendAutomationGatesResponse {
  gates: BackendAutomationGate[];
  feature_flags: {
    bnr_fx: boolean;
    bnr_cbr: boolean;
    api_football: boolean;
  };
}

export interface RwandaSourceRunResponse {
  ok: boolean;
  dry_run: boolean;
  source: string;
  period?: string;
  target?: string;
  parsed?: Record<string, unknown>;
  raw_payload?: BackendEvidenceCaptureResult | null;
  observation?: Record<string, unknown> | null;
  kickoff_updates?: Array<Record<string, unknown>>;
  fixture_drift?: Record<string, unknown> | null;
  three_way_outcome?: string;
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

export interface BackendSessionInfo {
  id: number;
  created: number | null;
  expires: number;
  user_agent: string;
  ip: string;
  admin_2fa_verified: boolean;
  current: boolean;
}

export interface BrowseMarketsParams {
  q?: string;
  category?: string;
  status?: 'all' | 'open' | 'closed';
  sort?: 'trending' | 'volatile' | 'new' | 'closing' | 'volume' | 'fifty';
  reverse?: boolean;
  hideSports?: boolean;
  frequency?: 'all' | '15m' | 'hourly' | 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'annual';
  limit?: number;
  offset?: number;
}

export interface BrowseMarketsGroup {
  groupKey: string;
  event?: MarketEvent;
  markets: Market[];
  primaryMarketId: string;
  totalVolume: number;
}

export interface BrowseMarketsPage {
  items: BrowseMarketsGroup[];
  total: number;
  limit: number;
  offset: number;
  hasMore: boolean;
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
  browseMarkets(params: BrowseMarketsParams): Promise<ApiResult<BrowseMarketsPage>>;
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
  logout(pushEndpoint?: string): Promise<ApiResult<{ ok: true }>>;
  getMe(): Promise<ApiResult<BackendMeResponse>>;
  getPortfolio(): Promise<ApiResult<BackendPortfolioResponse>>;
  startPhoneVerification(): Promise<
    ApiResult<{ ok: boolean; code?: string; provider?: string; simulated?: boolean }>
  >;
  verifyPhone(code: string): Promise<ApiResult<{ ok: boolean }>>;
  requestPasswordReset(
    phone: string
  ): Promise<ApiResult<{ ok: boolean; token?: string; provider?: string; simulated?: boolean }>>;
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
  getOrderConstraints?(input: {
    marketId: string;
    side: Side;
    price: number;
  }): Promise<ApiResult<{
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
  }>>;
  placeOrder(input: {
    marketId: string;
    side: Side;
    price: number;
    qty: number;
    tif?: TimeInForce | 'fok';
    postOnly?: boolean;
    contractType?: string;
    legs?: unknown[];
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
  }): Promise<ApiResult<{ ok: boolean; role: AdminRole }>>;
  getAdminMe(): Promise<ApiResult<BackendAdminAccount>>;
  adminTotpSetup(): Promise<ApiResult<{ secret: string; uri: string }>>;
  adminTotpEnable(
    code: string,
    replace?: boolean
  ): Promise<ApiResult<{ ok: boolean; already_enabled?: boolean; replacement_required?: boolean; secret?: string; uri?: string }>>;
  adminOverview(): Promise<ApiResult<BackendAdminOverview>>;
  adminDashboard(): Promise<ApiResult<BackendAdminDashboard>>;
  adminDecideKyc(
    userId: number,
    decision: 'approve' | 'reject',
    reason?: string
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
    text: string,
    localized?: { textRw?: string; textEn?: string; textFr?: string }
  ): Promise<ApiResult<{ id: number }>>;
  adminProposeDetermination(
    marketId: string | number,
    input: ProposeDeterminationInput
  ): Promise<ApiResult<ProposeDeterminationResponse>>;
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
  adminPromoteConnectorProposal(
    proposalId: number,
    input?: { evidenceCopy?: string; checklist?: Record<string, boolean> }
  ): Promise<ApiResult<ProposeDeterminationResponse>>;
  adminCaptureEvidence(input: {
    url?: string;
    contentBase64?: string;
    contentType?: string;
    sourceUrl?: string;
  }): Promise<ApiResult<BackendEvidenceCaptureResult>>;
  getEvidenceDownloadUrl?(payloadId: number): string;
  adminListObservations(filters?: {
    source?: string;
    seriesCode?: string;
  }): Promise<ApiResult<BackendObservation[]>>;
  adminCreateObservation(
    input: ManualObservationCreateInput
  ): Promise<ApiResult<{ id: number; release_type: string; value: string; changed: boolean; revision_detected: boolean }>>;
  adminRunNisrCpi(input: NisrCpiRunInput): Promise<ApiResult<NisrCpiRunResult>>;
  getRplMatches?(): Promise<ApiResult<BackendRplMatchesResponse>>;
  adminRunRplSource?(input: {
    target?: 'fixtures' | 'standings';
    url?: string;
    htmlText?: string;
    standingsHtmlText?: string;
    fetchRemote?: boolean;
    syncKickoffs?: boolean;
    dryRun?: boolean;
  }): Promise<ApiResult<RwandaSourceRunResponse>>;
  adminRunBnrFx?(input: {
    period?: string;
    url?: string;
    rawText?: string;
    currency?: string;
    fetchRemote?: boolean;
    dryRun?: boolean;
  }): Promise<ApiResult<RwandaSourceRunResponse>>;
  adminRunBnrCbr?(input: {
    period: string;
    url?: string;
    htmlText: string;
    anchorPct?: string;
    dryRun?: boolean;
  }): Promise<ApiResult<RwandaSourceRunResponse>>;
  adminRunOpenMeteo?(input: {
    period?: string;
    url?: string;
    rawText?: string;
    fetchRemote?: boolean;
    dryRun?: boolean;
  }): Promise<ApiResult<RwandaSourceRunResponse>>;
  adminRunRse?(input: {
    period?: string;
    url?: string;
    htmlText?: string;
    fetchRemote?: boolean;
    dryRun?: boolean;
  }): Promise<ApiResult<RwandaSourceRunResponse>>;
  adminRunWorldBank?(input: {
    url?: string;
    rawText?: string;
    fetchRemote?: boolean;
    dryRun?: boolean;
  }): Promise<ApiResult<RwandaSourceRunResponse>>;
  adminBnrMpcHalt?(input?: {
    marketId?: number;
    reason?: string;
  }): Promise<ApiResult<{ halted: Array<{ market_id: number; previous_status: string; status: string; orders_cancelled: number }> }>>;
  adminGetAutomationGates?(): Promise<ApiResult<BackendAutomationGatesResponse>>;
  adminToggleAutomationGate?(
    sourceKey: string,
    enabled: boolean
  ): Promise<ApiResult<{ source_key: string; auto_propose_enabled: boolean }>>;
  adminPromoteObservation(
    obsId: number,
    input: { marketId: number; evidenceCopy?: string; checklist?: Record<string, boolean> }
  ): Promise<ApiResult<ProposeDeterminationResponse>>;
  adminGetPublicationCalendar(): Promise<ApiResult<BackendPublicationCalendarResponse>>;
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

  // Public NBA & Admin Data Sources / Bulk Determinations / Logos / Live Risk (commit 8da59bb)
  getNbaGames(date?: string): Promise<ApiResult<BackendNbaGamesResponse>>;
  getNbaGame(gameId: number): Promise<ApiResult<BackendNbaGameDetail>>;
  getNbaStandings(): Promise<ApiResult<BackendNbaStandingsResponse>>;
  adminGetDataSources(): Promise<
    ApiResult<{
      registry: Record<string, BackendDataSourceDefinition>;
      instances: BackendDataSourceInstance[];
    }>
  >;
  adminCreateDataSource(input: BackendDataSourceSaveInput): Promise<ApiResult<{ id: number }>>;
  adminUpdateDataSource(
    sourceId: number,
    input: BackendDataSourceSaveInput
  ): Promise<ApiResult<{ ok: boolean }>>;
  adminTestDataSource(sourceId: number): Promise<ApiResult<{ ok: boolean; status?: string }>>;
  adminSyncDataSource(
    sourceId: number
  ): Promise<ApiResult<{ ok: boolean; status?: string; requests_used?: number; records_changed?: number }>>;
  adminSyncDataSourceLive(
    sourceId: number
  ): Promise<ApiResult<{ ok: boolean; requests_used?: number; records_changed?: number }>>;
  adminGetDataSourceRuns(sourceId: number): Promise<ApiResult<BackendDataSourceRun[]>>;
  adminSetLogosEnabled(enabled: boolean): Promise<ApiResult<{ enabled: boolean }>>;
  adminGetPendingDeterminations(): Promise<ApiResult<BackendPendingDetermination[]>>;
  adminApproveDeterminationsBulk(
    items: BulkDeterminationApprovalItem[]
  ): Promise<ApiResult<{ approved: Array<{ market_id: number; determination_id: number; dispute_until: number }> }>>;
  adminGetNbaMarkets(): Promise<ApiResult<BackendAdminNbaMarket[]>>;
  adminPublishNbaMarkets(input: BulkGamePublishInput): Promise<ApiResult<BulkGamePublishResult>>;
  adminSetNbaLiveRisk(positionLimit: number): Promise<ApiResult<{ position_limit: number }>>;

  // Live Notifications + Planned Suggestions
  listNotifications(): Promise<ApiResult<AppNotification[]>>;
  markNotificationsRead?(ids?: string[]): Promise<ApiResult<{ ok: boolean; marked: number }>>;
  listSuggestions(filters?: {
    category?: SuggestionCategory | 'All';
    status?: SuggestionStatus | 'all';
    q?: string;
    pagination?: PaginationParams;
  }): Promise<ApiResult<PaginatedResult<MarketSuggestion>>>;
  createSuggestion?(input: {
    question: string;
    description: string;
    category: SuggestionCategory;
    determinationCriteria: string;
    resolutionSource?: string;
    closingDate?: string;
  }): Promise<ApiResult<MarketSuggestion>>;
  toggleSuggestionInterest?(suggestionId: string): Promise<ApiResult<{
    interestedByMe: boolean;
    interestCount: number;
  }>>;
  updateSuggestion?(suggestionId: string, patch: {
    status?: SuggestionStatus;
    adminNote?: string;
    clarificationResponse?: string;
    noteVisibility?: 'internal' | 'public';
    publishedMarketId?: number;
  }): Promise<ApiResult<MarketSuggestion>>;
  listPriceAlerts?(): Promise<ApiResult<PriceAlert[]>>;
  createPriceAlert?(input: {
    marketId: string;
    side: Side;
    direction: AlertDirection;
    targetProbability: number;
    pushEnabled?: boolean;
  }): Promise<ApiResult<PriceAlert>>;
  updatePriceAlert?(
    alertId: string,
    patch: { status?: 'active' | 'paused'; direction?: AlertDirection; targetProbability?: number }
  ): Promise<ApiResult<PriceAlert>>;
  deletePriceAlert?(alertId: string): Promise<ApiResult<{ ok: true }>>;
  listSessions?(): Promise<ApiResult<BackendSessionInfo[]>>;
  revokeSession?(sessionId: number): Promise<ApiResult<{ ok: true }>>;
  revokeAllSessions?(keepCurrent?: boolean): Promise<ApiResult<{ ok: true; revoked: number }>>;
  listWatchlist?(): Promise<ApiResult<number[]>>;
  addWatchlist?(marketId: number): Promise<ApiResult<{ ok: true }>>;
  removeWatchlist?(marketId: number): Promise<ApiResult<{ ok: true }>>;
  getPushConfig?(): Promise<ApiResult<{ enabled: boolean; publicKey: string | null }>>;
  savePushSubscription?(input: {
    endpoint: string;
    keys: { p256dh: string; auth: string };
    expirationTime: number | null;
    locale: 'rw' | 'en' | 'fr';
  }): Promise<ApiResult<{ ok: true }>>;
  removePushSubscription?(endpoint: string): Promise<ApiResult<{ ok: true }>>;
  quoteCombo?(legs: Array<{
    marketId: string;
    side: Side;
    price: number;
    qty: number;
    tif?: TimeInForce | 'fok';
    postOnly?: boolean;
    contractType?: string;
  }>): Promise<ApiResult<{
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
  }>>;
  placeCombo?(legs: Array<{
    marketId: string;
    side: Side;
    price: number;
    qty: number;
    tif?: TimeInForce | 'fok';
    postOnly?: boolean;
    contractType?: string;
  }>): Promise<ApiResult<{ combo_id: number; leg_count: number; total_cost: number; total_fee: number }>>;
  listCombos?(): Promise<ApiResult<Array<Record<string, unknown>>>>;
  getReadiness?(): Promise<ApiResult<Record<string, unknown>>>;
  syncStateSnapshot?(): ExchangeState;
}
