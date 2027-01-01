import { HttpClient, ApiError } from '../api/client/httpClient';
import { loadApiConfig } from '../api/config/apiConfig';

export interface AdminProfile {
  id: number;
  name: string;
  phone: string;
  role: string;
  totp_enabled: boolean;
  permissions?: string[];
  admin_2fa_verified_at?: number | null;
  step_up_valid?: boolean;
  step_up_expires_at?: number | null;
  step_up_ttl_seconds?: number;
}

export interface StepUpResponse {
  ok: boolean;
  admin_2fa_verified_at: number;
  step_up_valid: boolean;
  step_up_expires_at: number;
  step_up_ttl_seconds: number;
}

export interface AdminRoleDefinition {
  id: string;
  label: string;
  group: string;
  description: string;
  is_legacy: boolean;
  maker_checker: 'maker' | 'checker' | 'dual_legacy' | null;
  pii_access: 'full' | 'masked' | 'none';
}

export interface AdminRolesResponse {
  roles: string[];
  target_roles?: string[];
  legacy_roles?: string[];
  role_definitions?: AdminRoleDefinition[];
  step_up_actions?: string[];
}

export interface AdminLoginPayload {
  phone: string;
  password: string;
  totp_code?: string;
}

export interface AdminLoginResponse {
  ok: boolean;
  role: string;
  totp_setup_required?: boolean;
}

export interface TotpSetupResponse {
  secret: string;
  uri: string;
}

export interface AdminSettings {
  mode: string;
  fee: number;
  dispute_window_seconds: number;
  payment_provider: string;
  emergency_stop: boolean;
  liquidity_enabled: boolean;
  logos_enabled: boolean;
  nba_live_position_limit: number;
}

export interface AutomationGateRow {
  source_key: string;
  auto_propose_enabled: number | boolean;
  manual_confirmations_count: number;
  required_confirmations: number;
  always_manual: number | boolean;
  consecutive_errors: number;
  last_error?: string | null;
}

export interface AdminMetrics {
  health: Record<string, unknown>;
  users_total: number;
  active_sessions: number;
  open_markets: number;
  open_orders: number;
  trades_24h: number;
  pending_payments: number;
  open_disputes: number;
  frozen_disputes: number;
  overdue_publications: number;
  data_sources_healthy: number;
  data_sources_error: number;
  open_suggestions: number;
  automation_gates: AutomationGateRow[];
  feature_flags: {
    bnr_fx: boolean;
    bnr_cbr: boolean;
    api_football: boolean;
  };
}

export interface SearchResultItem {
  entity_type: string;
  id: string | number;
  label: string;
  status: string | null;
  context: Record<string, unknown>;
}

export interface AdminSearchResponse {
  query: string;
  items: SearchResultItem[];
  returned: number;
  limit: number;
  truncated: boolean;
  searched_types: string[];
  excluded_by_permission: string[];
}

export interface WorkerLease {
  job_name: string;
  owner: string;
  lease_expiry: number;
  updated: number;
  expired: boolean;
  age_seconds: number;
}

export interface WorkerStepHealth {
  last_ok_at?: number | null;
  last_error?: string | null;
  last_error_at?: number | null;
  consecutive_failures?: number;
}

export interface HealthWorkersResponse {
  checked_at: number;
  embedded_worker_enabled: boolean;
  worker_status?: 'healthy' | 'degraded' | 'stale' | 'stopped';
  worker_mode?: 'embedded' | 'standalone' | 'unknown';
  heartbeat_owner?: string | null;
  last_heartbeat_at?: number | null;
  heartbeat_age_seconds?: number | null;
  stale_after_seconds?: number;
  step_health?: Record<string, WorkerStepHealth>;
  degraded_steps?: string[];
  worker_errors?: Record<string, { last_error?: string | null; last_error_at?: number | null; consecutive_failures: number }>;
  leases: WorkerLease[];
  due_lifecycle_backlog: {
    overdue_scheduled_opens: number;
    overdue_closes: number;
    pending_settlements_ready: number;
  };
  instrumentation: {
    heartbeat_history: string;
    note: string;
  };
}

export interface HealthPushResponse {
  checked_at: number;
  vapid_configured: boolean;
  subscriptions: { active: number; inactive: number };
  outbox_by_status: Record<string, number>;
  deliveries_by_status: Record<string, number>;
  recent_failures: Array<Record<string, unknown>>;
}

export interface HealthBackupsResponse {
  checked_at: number;
  backup_directory_configured: string;
  directory_exists: boolean;
  backup_count: number;
  latest_backup: {
    filename: string;
    size_bytes: number;
    modified_at: number;
    checksum_sidecar_present: boolean;
    checksum_verified: boolean | null;
    checksum_error: string | null;
  } | null;
  offsite_provider: string;
  backup_interval_seconds: number;
  instrumentation: {
    restore_drill_history: string;
    offsite_upload_ledger: string;
    note: string;
  };
}

export interface HealthSourceItem {
  id: number;
  source_key: string;
  name: string;
  enabled: boolean;
  health: string;
  last_success: number | null;
  last_error: string | null;
  requests_used_today: number;
  request_day: string | null;
  request_limit: number;
  errors_24h: number;
  latest_run: Record<string, unknown> | null;
}

export interface HealthSourcesResponse {
  checked_at: number;
  sources: HealthSourceItem[];
  automation_gates: AutomationGateRow[];
}

export interface HealthPostgresResponse {
  checked_at: number;
  enabled?: boolean;
  configured?: boolean;
  ok?: boolean;
  active_backend?: string;
  driver_available?: boolean;
  pool_available?: boolean;
  pool_initialized?: boolean;
  error?: string;
  capabilities: {
    schema_and_migration_defined: boolean;
    index_parity_defined: boolean;
    sqlite_to_pg_copy_cli_present: boolean;
    request_path_integrated: boolean;
    concurrency_verified_on_pg: boolean;
  };
  note: string;
}

export interface HealthDiagnosticsResponse {
  collected_at: number;
  redacted: boolean;
  environment: Record<string, unknown>;
  worker_heartbeat: number | null;
  sources: Array<Record<string, unknown>>;
  duplicate_source_groups: Array<{ address: string; source_ids: number[] }>;
  closed_markets_awaiting_result: number;
}

export interface PageEnvelope<T = Record<string, unknown>> {
  items: T[];
  page: {
    mode: string;
    limit: number;
    returned: number;
    has_more: boolean;
    next_cursor: string | null;
    total?: number;
    offset?: number;
  };
  sort: string;
  filters: Record<string, unknown>;
  status_counts?: Record<string, number>;
}

export interface MarketCatalogRow {
  id: number;
  event_id: number | null;
  category: string;
  title: string;
  source: string;
  status: string;
  outcome: string | null;
  open_at: number;
  closes_at: number;
  expected_publication_at: number | null;
  latest_determination_at: number | null;
  contract_type: string | null;
  line: number | null;
  game_id: number | null;
  real_money_eligible: boolean;
  open_order_count: number;
  trade_volume_contracts: number;
  created: number;
  wording_complete?: boolean;
  wording_reviewed?: boolean;
  translations_complete?: boolean;
  close_time_valid?: boolean;
  publish_ready?: boolean;
  publish_blockers?: string[];
}

export interface MarketDetailResponse {
  id: number;
  event_id: number | null;
  category: string;
  title: string;
  title_rw?: string;
  title_en?: string;
  title_fr?: string;
  rules: string;
  rules_rw?: string;
  rules_en?: string;
  rules_fr?: string;
  source: string;
  status: string;
  outcome: string | null;
  open_at: number;
  closes_at: number;
  expected_publication_at?: number | null;
  latest_determination_at?: number | null;
  delay_policy?: string;
  revision_policy?: string;
  cancellation_policy?: string;
  yes_price?: number | null;
  volume?: number;
  real_money_eligible?: boolean;
  yes_label?: { en: string; fr: string; rw: string };
  no_label?: { en: string; fr: string; rw: string };
  yes_condition?: { en: string; fr: string; rw: string };
  no_condition?: { en: string; fr: string; rw: string };
  wording_complete?: boolean;
  wording_missing?: string[];
  wording_reviewed?: boolean;
  book: {
    yes: Array<[number, number]>;
    no: Array<[number, number]>;
  };
  recent_trades: Array<{
    id: number;
    yes_price: number;
    qty: number;
    taker_side: string;
    created: number;
  }>;
  determination: Record<string, unknown> | null;
  disputes: Array<Record<string, unknown>>;
  adjustments: Array<Record<string, unknown>>;
  clarifications: Array<{
    id: number;
    author_name?: string;
    text: string;
    text_rw?: string;
    text_en?: string;
    text_fr?: string;
    created: number;
  }>;
  audit: Array<{
    id: number;
    action: string;
    from_status: string | null;
    to_status: string | null;
    actor_name?: string | null;
    details?: string | null;
    created: number;
  }>;
}

export interface BulkMarketLifecycleResponse {
  action: 'publish' | 'pause' | 'resume' | 'close';
  processed: Array<{
    market_id: number;
    from_status: string;
    to_status: string;
    orders_cancelled: number;
  }>;
  skipped: Array<{
    market_id: number;
    status?: string;
    reason: string;
  }>;
}

export interface ControlTelemetrySnapshot {
  ts: number;
  emergency_stop: boolean;
  liquidity_enabled: boolean;
  open_markets: number;
  open_orders: number;
  trades_24h: number;
  open_disputes: number;
  overdue_publications: number;
  pending_payments: number;
  latest_trade_id: number;
  latest_order_id: number;
  latest_audit_id: number;
}

export interface NewMarketPayload {
  category: string;
  title: string;
  rules: string;
  title_rw?: string;
  title_en?: string;
  title_fr?: string;
  rules_rw?: string;
  rules_en?: string;
  rules_fr?: string;
  source: string;
  opens_at?: number;
  closes_at: number;
  event_id?: number | null;
  expected_publication_at?: number | null;
  latest_determination_at?: number | null;
  delay_policy?: string;
  revision_policy?: string;
  cancellation_policy?: string;
  real_money_eligible?: boolean;
}

export interface EventGroupItem {
  id: number;
  category: string;
  title: string;
  title_rw: string;
  title_en: string;
  title_fr: string;
  description: string;
  description_rw: string;
  description_en: string;
  description_fr: string;
  mutually_exclusive: boolean;
  markets: Array<{ id: number; title: string; status: string }>;
}

export interface NewEventPayload {
  category: string;
  title: string;
  title_rw?: string;
  title_en?: string;
  title_fr?: string;
  description?: string;
  description_rw?: string;
  description_en?: string;
  description_fr?: string;
  mutually_exclusive?: boolean;
}

export interface NbaAdminGameRow {
  game_id: number;
  provider_ref: string | null;
  home_team_name: string;
  away_team_name: string;
  home_score: number | null;
  away_score: number | null;
  status: string;
  status_text: string | null;
  live_minute: string | null;
  start_time: string | null;
  last_updated: number | null;
  market_id: number | null;
  market_status: string | null;
  market_title: string | null;
  fair_price: number | null;
  publish_reason: string;
  result_status: string | null;
  result_mismatch: boolean;
  rules_locked_for_review: boolean;
  void_due: boolean;
}

export interface RplMatchRow {
  id: number;
  provider_ref: string | null;
  season: string | null;
  matchweek: number | string | null;
  status: string;
  status_text: string | null;
  start_time: string | null;
  home_team_name: string;
  away_team_name: string;
  home_score: number | null;
  away_score: number | null;
  regulation_only: boolean;
  last_updated: number | null;
  markets: Array<{
    id: number;
    title: string;
    status: string;
    outcome_key: string;
  }>;
}

export interface RplMatchesResponse {
  matches: RplMatchRow[];
  last_updated: number;
  attribution: string;
  official_source: string;
}

export interface SuggestionItem {
  id: number;
  user_id: number;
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
  history: Array<{
    id: number;
    actor_id: number | null;
    from_status: string | null;
    to_status: string;
    note: string;
    created: number;
  }>;
  notes: Array<{
    id: number;
    author_id: number | null;
    author_name: string | null;
    body: string;
    visibility: string;
    created: number;
  }>;
  created: number;
  updated: number;
}

export interface SuggestionListResponse {
  items: SuggestionItem[];
  total: number;
  page: number;
  page_size: number;
}

export interface DeterminationRow {
  id: number;
  market_id: number;
  market_title?: string;
  market_status?: string;
  outcome: string;
  observed_value: string;
  source_url: string;
  evidence_copy?: string;
  evidence_sha256?: string | null;
  raw_payload_id?: number | null;
  cross_check_status?: string | null;
  provider_mismatch?: number | boolean | null;
  secondary_source?: string | null;
  secondary_value?: string | null;
  mismatch_override_reason?: string | null;
  checklist_json?: string | null;
  proposer_id: number;
  proposer_name?: string | null;
  approver_id?: number | null;
  approver_name?: string | null;
  proposed_at?: number | null;
  approved_at?: number | null;
  dispute_until?: number | null;
  status: string;
}

export interface AwaitingDeterminationMarketRow {
  id: number;
  title: string;
  category: string;
  status: string;
  closes_at: number | null;
  latest_determination_at: number | null;
  event_id: number | null;
  outcome_a_label?: string;
  outcome_b_label?: string;
  event_title?: string | null;
  active_positions: number;
  overdue: boolean;
  two_admin_approval_required: boolean;
}

export interface DisputeRow {
  id: number;
  market_id: number;
  market_title?: string;
  market_status?: string;
  determination_id: number;
  determination_outcome?: string;
  determination_status?: string;
  dispute_until?: number | null;
  user_id: number;
  user_name?: string | null;
  reason: string;
  status: string;
  resolved_by?: number | null;
  resolved_by_name?: string | null;
  resolved_at?: number | null;
  created: number;
}

export interface LedgerEntryRow {
  id: number;
  user_id: number | null;
  user_name?: string | null;
  user_is_bot?: boolean;
  account: string;
  amount: number;
  kind: string;
  ref: string | null;
  created: number;
}

export interface LedgerDetailResponse {
  entry: LedgerEntryRow;
  siblings: LedgerEntryRow[];
  ref_net_amount: number | null;
  ref_balanced: boolean | null;
  linked_payment: Record<string, unknown> | null;
  linked_adjustment: Record<string, unknown> | null;
}

export interface PaymentRow {
  id: number;
  user_id: number;
  user_name?: string | null;
  direction: string;
  amount: number;
  reference: string;
  rail: string | null;
  account_hint: string | null;
  status: string;
  created: number;
}

export interface AdjustmentRow {
  id: number;
  market_id: number;
  market_title?: string | null;
  user_id: number;
  user_name?: string | null;
  amount: number;
  reason: string;
  status: string;
  proposer_id: number;
  proposer_name?: string | null;
  approver_id?: number | null;
  approver_name?: string | null;
  created: number;
  approved_at?: number | null;
}

export interface FinanceInvestigationsResponse {
  checked_at: number;
  overall_ok: boolean;
  zero_sum: { ok: boolean; delta: number };
  user_balance_mismatches: {
    count: number;
    truncated: boolean;
    items: Array<{ user_id: number; name: string; is_bot: boolean; balance: number; ledger_sum: number; delta: number }>;
  };
  system_account_mismatches: {
    count: number;
    truncated: boolean;
    items: Array<{ account: string; balance: number; ledger_sum: number; delta: number }>;
  };
  unbalanced_refs: {
    truncated: boolean;
    items: Array<{ ref: string; entry_count: number; net_amount: number }>;
  };
  missing_refs: {
    count: number;
    sample: Array<Record<string, unknown>>;
  };
  payment_inconsistencies: {
    duplicate_references: Array<{ reference: string; cnt: number }>;
    completed_missing_ledger: { truncated: boolean; items: Array<Record<string, unknown>> };
  };
  settlement_adjustments: {
    counts_by_status: Record<string, number>;
    approved_missing_ledger: { truncated: boolean; items: Array<Record<string, unknown>> };
    large_threshold_rwf: number;
    large_adjustments: { truncated: boolean; items: Array<Record<string, unknown>> };
  };
}

export interface FinanceAccountsResponse {
  accounts: Array<{ name: string; balance: number }>;
}

// ---- M4: Users, Trading Supervision, Moderation & Support ----
export interface AdminUserRow {
  id: number;
  phone: string;
  name: string;
  is_admin: boolean;
  admin_role: string | null;
  kyc_status: string;
  nid_last4: string | null;
  balance: number;
  deposit_limit: number;
  excluded_until: number;
  phone_verified: boolean;
  totp_enabled: boolean;
  suspended: boolean;
  created: number;
}

export interface AdminUserDetailResponse {
  user: {
    id: number;
    phone: string;
    name: string;
    is_admin: number | boolean;
    admin_role: string | null;
    kyc_status: string;
    balance: number;
    deposit_limit: number;
    excluded_until: number;
    created: number;
  };
  positions: Array<{
    market_id: number;
    yes: number;
    no: number;
    title: string;
    status: string;
    yes_cost?: number | null;
    no_cost?: number | null;
  }>;
  ledger: Array<{
    id: number;
    amount: number;
    kind: string;
    ref: string | null;
    created: number;
  }>;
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

export interface OrderRow {
  id: number;
  user_id: number;
  user_name: string;
  is_bot: boolean;
  market_id: number;
  market_title: string;
  market_status: string;
  side: string;
  price: number;
  qty: number;
  remaining: number;
  filled: number;
  status: string;
  time_in_force: string | null;
  post_only: boolean;
  created: number;
}

export interface TradeRow {
  id: number;
  market_id: number;
  market_title: string;
  yes_price: number;
  qty: number;
  taker_order: number;
  maker_order: number;
  taker_user: number;
  maker_user: number;
  taker_name: string;
  maker_name: string;
  taker_is_bot: boolean;
  maker_is_bot: boolean;
  has_bot_participant: boolean;
  created: number;
}

export interface AdminRiskResponse {
  trades: Array<{
    id: number;
    market_id: number;
    title: string;
    yes_price: number;
    previous_price: number | null;
    qty: number;
    taker_user: number;
    maker_user: number;
    taker_name: string;
    maker_name: string;
    created: number;
  }>;
  limits: Array<{
    user_id: number;
    market_id: number;
    position_limit: number;
    reason: string;
    actor_id: number | null;
    user_name: string;
    market_title: string;
    created: number;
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

export interface LiquidityStatusResponse {
  enabled: boolean;
  balance: number;
  markets: Array<{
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
  }>;
}

export interface ModerationQueueRow {
  report_id: number;
  target_kind?: 'post' | 'cluster';
  reason: string;
  report_status: string;
  reported_at: number;
  reporter_id: number;
  reporter_handle: string;
  post_id: number | null;
  cluster_id?: number | null;
  cluster_title?: string | null;
  cluster_category?: string | null;
  cluster_status?: string | null;
  target_type: string;
  target_id: string | number;
  body: string;
  gif_url: string | null;
  post_status: string;
  author_id: number | null;
  author_handle: string;
  author_suspended: boolean;
  post_created: number;
}

export interface SupportMessageRow {
  id: number;
  user_id: number;
  user_handle: string;
  phone: string;
  topic: string;
  subject: string;
  body: string;
  locale: string;
  status: string;
  admin_note: string;
  created: number;
  resolved_at: number | null;
}

export interface ModerationAuditRow {
  id: number;
  actor_id: number | null;
  actor_name: string | null;
  action: string;
  target_type: string;
  target_id: number | null;
  details: string;
  details_parsed: Record<string, unknown> | string | null;
  created: number;
}

// ---- M5: Data Sources, Evidence, Automation Gates, Governance ----
export interface DataSourceInstance {
  id: number;
  source_key: string;
  name: string;
  enabled: boolean;
  config: Record<string, unknown>;
  health: string;
  last_success: number | null;
  last_error: string | null;
  requests_used_today: number;
  request_limit: number;
  next_run: number | null;
}

export interface DataSourceSchemaField {
  key: string;
  label: string;
  type: 'text' | 'secret' | 'number' | 'url' | 'select' | string;
  required?: boolean;
  options?: string[];
}

export interface DataSourceRegistryDef {
  key: string;
  name: string;
  version?: string;
  category?: string;
  capabilities?: string[];
  schema: DataSourceSchemaField[];
  secret_fields?: string[];
  request_limits?: { requests_per_day?: number; burst?: number };
  default_refresh_seconds?: number;
}

export interface DataSourcesResponse {
  registry: Record<string, DataSourceRegistryDef>;
  instances: DataSourceInstance[];
}

export interface SourceRunRow {
  id: number;
  source_id: number;
  job_type: string;
  outcome: string | null;
  error: string | null;
  http_status?: number | null;
  requests_used?: number | null;
  records_changed?: number | null;
  records_seen?: number | null;
  records_written?: number | null;
  started?: number | null;
  ended?: number | null;
  finished?: number | null;
  created?: number | null;
}

export interface ObservationRow {
  id: number;
  source: string;
  series_code: string;
  period: string;
  release_type: string;
  value: string | number;
  unit?: string | null;
  raw_payload_id?: number | null;
  observed_at?: number | null;
  created?: number | null;
  linked_markets: Array<{
    market_id: number;
    comparison: string;
    threshold_value: number;
    period?: string | null;
    release_type?: string | null;
    title: string;
    status: string;
  }>;
  rule_match_status?: 'matched' | 'non_numeric' | 'no_rule_link' | 'period_mismatch' | 'market_not_closed' | 'already_proposed';
  rule_match_reason?: string;
  matched_market_ids?: number[];
}

export interface EvidenceRow {
  id: number;
  run_id: number | null;
  url: string;
  hash: string | null;
  sha256: string | null;
  fetched: number | null;
  artifact_path: string | null;
  http_status: number | null;
  content_type: string | null;
  body_bytes: number | null;
}

export interface EvidenceVerifyResponse {
  id: number;
  verified: boolean;
  storage_mode: string;
  artifact_exists: boolean | null;
  expected_sha256: string | null;
  actual_sha256: string | null;
}

export interface AutomationGateItem extends AutomationGateRow {
  eligible_for_auto: boolean;
  updated?: number | null;
}

export interface AutomationStageRow {
  stage: string;
  label: string;
  status: string;
  implemented: boolean;
  manual_only: boolean;
  description: string;
}

export interface AutomationGatesResponse {
  gates: AutomationGateItem[];
  mode?: string;
  stages?: AutomationStageRow[];
  feature_flags: {
    bnr_fx: boolean;
    bnr_cbr: boolean;
    api_football: boolean;
  };
}

export interface SourceCapability {
  ingestion_mode: 'scheduled' | 'operator_manual' | 'manual_only' | 'feature_flagged' | string;
  ingestion_label: string;
  supports_scheduled_sync: boolean;
  supports_manual_run: boolean;
  supports_auto_draft: boolean;
  supports_auto_publish: boolean;
  supports_auto_propose: boolean;
  supports_auto_settle: boolean;
  runner_endpoint: string | null;
  output_type: 'fixtures' | 'observations' | string;
  notes: string;
}

export interface UnifiedSourceItem {
  source_key: string;
  name: string;
  category: string;
  version: string;
  schema: DataSourceSchemaField[];
  attribution: { text?: string; link?: string; required?: boolean };
  default_refresh_seconds: number;
  schedule_mode?: 'manual' | 'scheduled' | string;
  schedule_label?: string;
  capability: SourceCapability;
  feature_blocked: boolean;
  status: string;
  instance_count: number;
  instances: Array<{
    id: number;
    source_key: string;
    name: string;
    enabled: boolean;
    health: string;
    last_success: number | null;
    last_error: string | null;
    requests_used_today: number;
    request_limit: number;
    latest_run: SourceRunRow | null;
  }>;
  primary_instance_id: number | null;
  enabled: boolean;
  health: string | null;
  last_success: number | null;
  last_error: string | null;
  latest_run: SourceRunRow | null;
  observation_count: number;
  event_count: number;
  linked_market_count: number;
  gate: {
    auto_propose_enabled: boolean;
    manual_confirmations_count: number;
    required_confirmations: number;
    always_manual: boolean;
    consecutive_errors: number;
    last_error?: string | null;
  } | null;
}

export interface SourcesOverviewResponse {
  mode: string;
  sources: UnifiedSourceItem[];
  feature_flags: {
    bnr_fx: boolean;
    bnr_cbr: boolean;
    api_football: boolean;
  };
}

export interface MarketTemplateItem {
  template_key: string;
  name: string;
  category: string;
  event_kind: string;
  outcome_mode: string;
  resolution_source: string;
  title_pattern: string;
  rules_pattern: string;
  required_inputs: string[];
  default_open_offset_seconds: number;
  default_close_offset_seconds: number;
  default_real_money_eligible: boolean;
  description: string;
}

export interface UnifiedEventItem {
  event_kind: 'fixture' | 'group';
  entity_id: number;
  external_id: string;
  source_key: string;
  category: string;
  competition: string;
  league: string;
  season: string;
  matchweek: number | null;
  title: string;
  home_team: string | null;
  away_team: string | null;
  home_score: string | null;
  away_score: string | null;
  start_time: number | null;
  status: string;
  status_text: string;
  rescheduled: boolean;
  linked_markets: Array<{
    id: number;
    title: string;
    status: string;
    outcome_key: string;
  }>;
  market_count: number;
  template_key: string;
  eligibility_status: 'ready' | 'has_markets' | 'missing_schedule' | 'finished' | 'cancelled' | string;
  updated: number | null;
}

export interface UnifiedEventsResponse {
  items: UnifiedEventItem[];
  total: number;
  offset?: number;
  limit?: number;
  mode?: string;
  summary?: {
    total: number;
    fixtures: number;
    groups: number;
    ready: number;
    has_markets: number;
    missing_schedule: number;
    finished: number;
  };
  filters: {
    categories: string[];
    competitions: string[];
    sources?: string[];
    matchweeks?: number[];
  };
}

export interface CreateMarketsFromEventResponse {
  event_kind: 'fixture' | 'group';
  entity_id: number;
  template_key: string;
  creation_mode?: 'draft' | 'auto';
  opened?: number;
  created: Array<{ id: number; title: string; status: string; outcome_key: string }>;
  skipped: Array<{ outcome_key: string; reason: string }>;
}

export interface BatchCreateMarketsResponse {
  creation_mode: 'draft' | 'auto';
  mode: string;
  fixtures_processed: number;
  markets_created: number;
  markets_opened: number;
  skipped_fixtures: Array<{ entity_id: number; title: string; reason: string }>;
  created: Array<{ id: number; title: string; status: string; outcome_key: string }>;
}

export interface CreateMarketFromObservationResponse {
  observation_id: number;
  series_code: string;
  period: string;
  event_group_id: number | null;
  created: Array<{
    id: number;
    title: string;
    status: string;
    threshold_value: number;
    event_group_id: number | null;
  }>;
}

export interface WeatherStationInfo {
  key: string;
  name: string;
  short_name: string;
  latitude: number;
  longitude: number;
}

export interface WeatherVariableInfo {
  key: string;
  label_en: string;
  label_rw: string;
  label_fr: string;
  unit: string;
  api_field: string;
  parsed_field: string;
  aggregation: string;
  default_thresholds: number[];
}

export interface WeatherResolvedWindow {
  preset: string;
  period: string;
  start_date: string;
  end_date: string;
  span_days?: number;
  days?: number;
  window_kind: 'forecast_window' | 'live_forecast' | 'scheduled_outlook' | 'historical_observation' | string;
  data_horizon: string;
  forecast_available: boolean;
  api_mode: string;
  note: string;
  closes_at: number;
  expected_publication_at: number;
  latest_determination_at: number;
}

export interface WeatherCapabilitiesResponse {
  today_kigali: string;
  forecast_horizon_days: number;
  max_schedule_horizon_days: number;
  series_code: string;
  station: WeatherStationInfo;
  variable: WeatherVariableInfo;
  stations: WeatherStationInfo[];
  variables: WeatherVariableInfo[];
  presets: Array<{ key: string; label: string }>;
  resolved_window: WeatherResolvedWindow;
  latest_observation: {
    id: number;
    period: string;
    value: string | number;
    unit?: string | null;
    observed_at?: number | null;
    source_url?: string | null;
  } | null;
  forecast_preview: {
    requested: boolean;
    available: boolean;
    api_mode?: string;
    url?: string;
    aggregate_value?: number | null;
    unit?: string;
    reason: string;
    parsed?: Record<string, unknown> | null;
  };
}

export interface ScheduleWeatherMarketsPayload {
  station_key: string;
  variable_key: string;
  preset: 'today' | 'tomorrow' | 'date' | 'next_7_days' | 'month' | 'range';
  date?: string | null;
  month?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  structure: 'thresholds' | 'buckets';
  comparison: '>=' | '>' | '<=' | '<' | '==';
  thresholds?: number[] | null;
  bucket_edges?: number[] | null;
  title_override?: string | null;
  event_group_id?: number | null;
  event_group_title?: string | null;
  mutually_exclusive?: boolean | null;
  open_at?: number | null;
  closes_at?: number | null;
  expected_publication_at?: number | null;
  initial_status: 'draft' | 'open' | 'closed';
  real_money_eligible?: boolean;
  category?: string;
}

export interface ScheduleMarketsResult {
  series_code: string;
  period: string;
  event_group_id: number | null;
  initial_status: string;
  created: Array<{
    id: number;
    title: string;
    short_label: string;
    status: string;
    comparison: string;
    threshold_value: number;
    upper_threshold_value: number | null;
    event_group_id: number | null;
  }>;
  skipped: Array<{
    comparison: string;
    threshold_value: number;
    upper_threshold_value: number | null;
    existing_market_id: number;
    reason: string;
  }>;
}

export interface EconomicIndicatorInfo {
  key: 'nisr_cpi_yoy' | 'nisr_cpi_mom' | 'bnr_cbr' | 'bnr_fx' | 'wb_cpi_yoy';
  series_code: string;
  source_key: string;
  source_label: string;
  category: string;
  label_en: string;
  label_rw: string;
  label_fr: string;
  unit: string;
  cadence: string;
  release_type: string;
  attribution: string;
  default_thresholds: number[];
  default_bucket_edges: number[];
  supports_mpc: boolean;
  note: string;
  latest_observation: {
    id: number;
    period: string;
    value: string | number;
    unit?: string | null;
    observed_at?: number | null;
    source_url?: string | null;
  } | null;
}

export interface EconomicsCapabilitiesResponse {
  today_kigali: string;
  selected_indicator: EconomicIndicatorInfo;
  indicators: EconomicIndicatorInfo[];
  resolved_schedule: {
    period: string;
    open_at: number;
    closes_at: number;
    expected_publication_at: number;
    latest_determination_at: number;
  };
}

export interface ScheduleEconomicMarketsPayload {
  indicator_key: 'nisr_cpi_yoy' | 'nisr_cpi_mom' | 'bnr_cbr' | 'bnr_fx' | 'wb_cpi_yoy';
  period?: string | null;
  structure: 'thresholds' | 'buckets' | 'mpc_decision';
  comparison: '>=' | '>' | '<=' | '<' | '==';
  thresholds?: number[] | null;
  bucket_edges?: number[] | null;
  baseline_rate?: number | null;
  title_override?: string | null;
  event_group_id?: number | null;
  event_group_title?: string | null;
  mutually_exclusive?: boolean | null;
  open_at?: number | null;
  closes_at?: number | null;
  expected_publication_at?: number | null;
  initial_status: 'draft' | 'open' | 'closed';
  real_money_eligible?: boolean;
  category?: string | null;
}

export interface CreateMultiOutcomeEventPayload {
  event_id?: number | null;
  category: string;
  event_title_en?: string;
  event_title_rw?: string;
  event_title_fr?: string;
  event_description_en?: string;
  mutually_exclusive?: boolean;
  source: string;
  open_at?: number;
  closes_at: number;
  expected_publication_at?: number | null;
  latest_determination_at?: number | null;
  delay_policy?: string;
  revision_policy?: string;
  cancellation_policy?: string;
  initial_status: 'draft' | 'open';
  real_money_eligible?: boolean;
  idempotency_key?: string | null;
  outcomes: Array<{
    short_label_en: string;
    short_label_rw?: string;
    short_label_fr?: string;
    title_en: string;
    title_rw?: string;
    title_fr?: string;
    rules_en: string;
    rules_rw?: string;
    rules_fr?: string;
    outcome_key?: string;
  }>;
}

export interface CreateMultiOutcomeEventResponse {
  event_id: number;
  category: string;
  initial_status: string;
  created: Array<{
    id: number;
    title: string;
    short_label: string;
    outcome_key: string;
    status: string;
  }>;
}

export interface EvidenceCaptureResult {
  id: number;
  url?: string;
  sha256: string;
  content_type?: string | null;
  artifact_path?: string | null;
}

export interface ConnectorRegistryDef {
  id: string;
  category?: string;
  name: string;
  description?: string;
  status: string;
  schema?: DataSourceSchemaField[];
  secret_fields?: string[];
}

export interface ConnectorRunRow {
  id: number;
  connector_id: number;
  status: string;
  started_at?: number | null;
  completed_at?: number | null;
  last_error?: string | null;
  result?: string | null;
}

export interface ConnectorProposalRow {
  id: number;
  connector_id: number;
  market_id: number;
  type?: string;
  name?: string;
  proposed_outcome: string;
  observed_value: string;
  raw_response?: string;
  source_url: string;
  status: string;
  promoted_determination_id?: number | null;
  created: number;
}

export interface PublicationCalendarResponse {
  calendar: Array<{
    id: number;
    category: string;
    title: string;
    source: string;
    status: string;
    closes_at: number;
    expected_publication_at: number | null;
    latest_determination_at: number | null;
    void_due: number;
    real_money_eligible: boolean;
    overdue_publication: boolean;
  }>;
  frozen_disputes: Array<{
    determination_id: number;
    market_id: number;
    outcome: string;
    dispute_until: number;
    cross_check_status: string;
    evidence_sha256: string | null;
    market_title: string;
    open_disputes: number;
  }>;
}

export interface ConnectorsResponse {
  registry: ConnectorRegistryDef[];
  instances: Array<{
    id: number;
    type: string;
    name: string;
    enabled: boolean;
    config: Record<string, unknown>;
    health?: string;
    last_error?: string | null;
  }>;
}

export interface AuditV2Row {
  id: number;
  stream: string;
  actor_id: number | null;
  actor_name: string | null;
  action: string;
  target_type?: string | null;
  target_id?: number | null;
  market_id?: number | null;
  outcome?: string | null;
  reason?: string | null;
  request_id?: string | null;
  details?: string | null;
  details_parsed: Record<string, unknown> | string | null;
  before_parsed?: Record<string, unknown> | string | null;
  after_parsed?: Record<string, unknown> | string | null;
  created: number;
}

export interface WebhookRow {
  id: number;
  url: string;
  event_types: string;
  enabled: number | boolean;
  created: number;
}

export interface WebhookDeliveryRow {
  id: number;
  webhook_id: number;
  event: string;
  status: string;
  attempts: number;
  response_code: number | null;
  last_error: string | null;
  created: number;
  completed_at: number | null;
}

export interface ApiKeyRow {
  id: number;
  name: string;
  prefix: string;
  scopes: string;
  rate_limit: number;
  enabled: number | boolean;
  created: number;
  last_used_at: number | null;
}

export interface ApiKeyUsageResponse {
  api_key: ApiKeyRow;
  window_hours: number;
  total_requests: number;
  last_hour_requests: number;
  buckets: Array<{ minute: number; count: number }>;
}

export function createControlHttpClient(): HttpClient {
  return new HttpClient(
    loadApiConfig({
      mode: 'backend',
      csrfEnabled: true,
      sessionStorageKey: 'esekoko_control_tab_session_token',
    })
  );
}

export class ControlApi {
  readonly http: HttpClient;

  constructor(http?: HttpClient) {
    this.http = http ?? createControlHttpClient();
  }

  getAdminMe(signal?: AbortSignal): Promise<AdminProfile> {
    return this.http.get<AdminProfile>('/api/admin/me', { signal, retryAttempts: 0 });
  }

  login(payload: AdminLoginPayload): Promise<AdminLoginResponse> {
    return this.http.post<AdminLoginResponse>('/api/admin/login', payload);
  }

  totpSetup(): Promise<TotpSetupResponse> {
    return this.http.post<TotpSetupResponse>('/api/admin/totp/setup');
  }

  totpEnable(code: string): Promise<{ ok: boolean; already_enabled?: boolean }> {
    return this.http.post('/api/admin/totp/enable', { code, replace: false });
  }

  logout(): Promise<{ ok: boolean }> {
    return this.http.post('/api/logout');
  }

  getSettings(signal?: AbortSignal): Promise<AdminSettings> {
    return this.http.get<AdminSettings>('/api/admin/settings', { signal });
  }

  getMetrics(signal?: AbortSignal): Promise<AdminMetrics> {
    return this.http.get<AdminMetrics>('/api/admin/metrics', { signal });
  }

  search(q: string, limit = 20, signal?: AbortSignal): Promise<AdminSearchResponse> {
    return this.http.get<AdminSearchResponse>('/api/admin/search', {
      query: { q, limit },
      signal,
      retryAttempts: 0,
    });
  }

  getHealthWorkers(signal?: AbortSignal): Promise<HealthWorkersResponse> {
    return this.http.get<HealthWorkersResponse>('/api/admin/health/workers', { signal });
  }

  getHealthPush(signal?: AbortSignal): Promise<HealthPushResponse> {
    return this.http.get<HealthPushResponse>('/api/admin/health/push', { signal });
  }

  getHealthBackups(signal?: AbortSignal): Promise<HealthBackupsResponse> {
    return this.http.get<HealthBackupsResponse>('/api/admin/health/backups', { signal });
  }

  getHealthSources(signal?: AbortSignal): Promise<HealthSourcesResponse> {
    return this.http.get<HealthSourcesResponse>('/api/admin/health/sources', { signal });
  }

  getHealthPostgres(signal?: AbortSignal): Promise<HealthPostgresResponse> {
    return this.http.get<HealthPostgresResponse>('/api/admin/health/postgres', { signal });
  }

  getHealthDiagnostics(signal?: AbortSignal): Promise<HealthDiagnosticsResponse> {
    return this.http.get<HealthDiagnosticsResponse>('/api/admin/health/diagnostics', { signal });
  }

  getPaged<T = Record<string, unknown>>(
    path: string,
    query: Record<string, string | number | boolean | undefined> = { limit: 10 },
    signal?: AbortSignal
  ): Promise<PageEnvelope<T>> {
    return this.http.get<PageEnvelope<T>>(path, { query, signal });
  }

  // ---- M2: Markets & Events ----
  listMarketsV2(
    query: {
      q?: string;
      status?: string;
      category?: string;
      source?: string;
      sort?: 'id_desc' | 'closes_asc' | 'closes_desc';
      limit?: number;
      cursor?: string;
      include_total?: boolean;
    },
    signal?: AbortSignal
  ): Promise<PageEnvelope<MarketCatalogRow>> {
    return this.http.get<PageEnvelope<MarketCatalogRow>>('/api/admin/v2/markets', {
      query,
      signal,
    });
  }

  getMarketDetail(marketId: number, signal?: AbortSignal): Promise<MarketDetailResponse> {
    return this.http.get<MarketDetailResponse>(`/api/markets/${marketId}`, { signal });
  }

  createMarket(body: NewMarketPayload): Promise<{ id: number; status: string }> {
    return this.http.post('/api/admin/markets', body);
  }

  updateMarket(marketId: number, body: NewMarketPayload): Promise<{ status: string }> {
    return this.http.put(`/api/admin/markets/${marketId}`, body);
  }

  cloneMarket(
    marketId: number,
    body: { opens_at: number; closes_at: number }
  ): Promise<{ id: number; status: string }> {
    return this.http.post(`/api/admin/markets/${marketId}/clone`, body);
  }

  importMarketsCsv(csv_text: string): Promise<{ ids: number[] }> {
    return this.http.post('/api/admin/markets/import', { csv_text });
  }

  scheduleMarket(
    marketId: number,
    body: { opens_at: number; closes_at: number }
  ): Promise<{ status: string }> {
    return this.http.post(`/api/admin/markets/${marketId}/schedule`, body);
  }

  publishMarket(
    marketId: number,
    body?: {
      publish_mode?: 'open_now' | 'schedule';
      opens_at?: number;
      closes_at?: number;
      review_wording?: boolean;
    }
  ): Promise<{ status: string; open_at?: number; closes_at?: number }> {
    return this.http.post(`/api/admin/markets/${marketId}/publish`, body ?? { publish_mode: 'open_now' });
  }

  suggestMarketWording(marketId: number): Promise<{ market_id: number; suggestion: Record<string, string> }> {
    return this.http.get(`/api/admin/markets/${marketId}/wording-suggestion`);
  }

  updateMarketWording(
    marketId: number,
    body: {
      yes_label_en: string;
      yes_label_fr: string;
      yes_label_rw: string;
      no_label_en: string;
      no_label_fr: string;
      no_label_rw: string;
      yes_condition_en: string;
      yes_condition_fr: string;
      yes_condition_rw: string;
      no_condition_en: string;
      no_condition_fr: string;
      no_condition_rw: string;
    }
  ): Promise<{ status: string; wording_complete: boolean; wording_reviewed: boolean }> {
    return this.http.post(`/api/admin/markets/${marketId}/wording`, body);
  }

  openMarket(marketId: number): Promise<{ status: string }> {
    return this.http.post(`/api/admin/markets/${marketId}/open`);
  }

  pauseMarket(marketId: number): Promise<{ status: string }> {
    return this.http.post(`/api/admin/markets/${marketId}/pause`);
  }

  resumeMarket(marketId: number): Promise<{ status: string }> {
    return this.http.post(`/api/admin/markets/${marketId}/resume`);
  }

  closeMarket(marketId: number): Promise<{ status: string }> {
    return this.http.post(`/api/admin/markets/${marketId}/close`);
  }

  bulkMarketLifecycle(body: {
    market_ids: number[];
    action: 'publish' | 'pause' | 'resume' | 'close';
    reason?: string;
  }): Promise<BulkMarketLifecycleResponse> {
    return this.http.post<BulkMarketLifecycleResponse>('/api/admin/v2/markets/bulk-lifecycle', body);
  }

  getStreamUrl(): string {
    return `${this.http.getBaseUrl()}/api/admin/v2/stream`;
  }

  addClarification(
    marketId: number,
    body: { text: string; text_rw: string; text_en: string; text_fr: string }
  ): Promise<{ id: number }> {
    return this.http.post(`/api/admin/markets/${marketId}/clarifications`, body);
  }

  listEvents(signal?: AbortSignal): Promise<EventGroupItem[]> {
    return this.http.get<EventGroupItem[]>('/api/events', { signal });
  }

  createEvent(body: NewEventPayload): Promise<{ id: number }> {
    return this.http.post('/api/admin/events', body);
  }

  // ---- M2: NBA & RPL Supply ----
  listNbaMarkets(signal?: AbortSignal): Promise<NbaAdminGameRow[]> {
    return this.http.get<NbaAdminGameRow[]>('/api/admin/nba/markets', { signal });
  }

  publishNbaMarkets(body: {
    game_ids: number[];
    fair_price: number;
    spread: number;
    size: number;
    inventory_cap: number;
    max_loss: number;
  }): Promise<{ published: Array<{ game_id: number; market_id: number }>; updated: Array<{ game_id: number; market_id: number }> }> {
    return this.http.post('/api/admin/nba/markets/publish', body);
  }

  setNbaLiveRisk(position_limit: number): Promise<Record<string, unknown>> {
    return this.http.post('/api/admin/nba/live-risk', { position_limit });
  }

  listRplMatches(signal?: AbortSignal): Promise<RplMatchesResponse> {
    return this.http.get<RplMatchesResponse>('/api/rpl/matches', { signal });
  }

  runRplOperator(body: {
    target: 'fixtures' | 'standings';
    html_text?: string;
    fetch_remote?: boolean;
    sync_kickoffs?: boolean;
    dry_run?: boolean;
  }): Promise<Record<string, unknown>> {
    return this.http.post('/api/admin/sources/rpl/run', body);
  }

  // ---- M2: Suggestions ----
  listSuggestions(
    query: { category?: string; status?: string; q?: string; page?: number; page_size?: number },
    signal?: AbortSignal
  ): Promise<SuggestionListResponse> {
    return this.http.get<SuggestionListResponse>('/api/suggestions', { query, signal });
  }

  updateSuggestion(
    suggestionId: number,
    body: {
      status?: string;
      admin_note?: string;
      note_visibility?: 'internal' | 'public';
      published_market_id?: number;
    }
  ): Promise<SuggestionItem> {
    return this.http.patch<SuggestionItem>(`/api/suggestions/${suggestionId}`, body);
  }

  // ---- M3: Resolutions & Disputes ----
  listDeterminations(
    query: {
      status?: string;
      market_id?: number;
      cross_check_status?: string;
      limit?: number;
      cursor?: string;
      include_total?: boolean;
    },
    signal?: AbortSignal
  ): Promise<PageEnvelope<DeterminationRow>> {
    return this.http.get<PageEnvelope<DeterminationRow>>('/api/admin/determinations', {
      query,
      signal,
    });
  }

  listAwaitingDeterminations(
    query?: { limit?: number; cursor?: string; include_total?: boolean },
    signal?: AbortSignal
  ): Promise<PageEnvelope<AwaitingDeterminationMarketRow>> {
    return this.http.get<PageEnvelope<AwaitingDeterminationMarketRow>>('/api/admin/determinations/awaiting', {
      query,
      signal,
    });
  }

  proposeDetermination(
    marketId: number,
    body: {
      outcome: string;
      observed_value: string;
      source_url: string;
      evidence_copy: string;
      raw_payload_id?: number | null;
      secondary_source?: string;
      secondary_value?: string;
      mismatch_override_reason?: string;
    }
  ): Promise<Record<string, unknown>> {
    return this.http.post(`/api/admin/markets/${marketId}/determine`, body);
  }

  approveDetermination(
    marketId: number,
    determinationId: number
  ): Promise<{ status: string; dispute_until: number }> {
    return this.http.post(`/api/admin/markets/${marketId}/determinations/${determinationId}/approve`);
  }

  rejectDetermination(
    marketId: number,
    determinationId: number,
    reason: string
  ): Promise<{ status: string }> {
    return this.http.post(`/api/admin/markets/${marketId}/determinations/${determinationId}/reject`, {
      reason,
    });
  }

  approveDeterminationsBulk(
    items: Array<{ market_id: number; determination_id: number }>
  ): Promise<{ approved: Array<{ market_id: number; determination_id: number; dispute_until: number }> }> {
    return this.http.post('/api/admin/determinations/approve-bulk', { items });
  }

  listDisputes(
    query: { status?: string; market_id?: number; limit?: number; cursor?: string; include_total?: boolean },
    signal?: AbortSignal
  ): Promise<PageEnvelope<DisputeRow>> {
    return this.http.get<PageEnvelope<DisputeRow>>('/api/admin/disputes', { query, signal });
  }

  decideDispute(
    marketId: number,
    disputeId: number,
    body: { action: 'dismiss' | 'uphold'; reason: string }
  ): Promise<{ status: string }> {
    return this.http.post(`/api/admin/markets/${marketId}/disputes/${disputeId}`, body);
  }

  // ---- M3: Financial Integrity & Ledger ----
  getFinanceInvestigations(
    largeThreshold = 100_000,
    signal?: AbortSignal
  ): Promise<FinanceInvestigationsResponse> {
    return this.http.get<FinanceInvestigationsResponse>('/api/admin/finance/investigations', {
      query: { large_threshold: largeThreshold },
      signal,
    });
  }

  getFinanceOverview(signal?: AbortSignal): Promise<FinanceAccountsResponse> {
    return this.http.get<FinanceAccountsResponse>('/api/admin/finance', { signal });
  }

  runReconcile(): Promise<{ results: Array<Record<string, unknown>> }> {
    return this.http.post('/api/admin/reconcile');
  }

  listLedger(
    query: {
      user_id?: number;
      account?: string;
      kind?: string;
      ref?: string;
      limit?: number;
      cursor?: string;
      include_total?: boolean;
    },
    signal?: AbortSignal
  ): Promise<PageEnvelope<LedgerEntryRow>> {
    return this.http.get<PageEnvelope<LedgerEntryRow>>('/api/admin/ledger', { query, signal });
  }

  getLedgerDetail(entryId: number, signal?: AbortSignal): Promise<LedgerDetailResponse> {
    return this.http.get<LedgerDetailResponse>(`/api/admin/ledger/${entryId}`, { signal });
  }

  listPayments(
    query: {
      status?: string;
      direction?: string;
      rail?: string;
      user_id?: number;
      reference?: string;
      limit?: number;
      cursor?: string;
      include_total?: boolean;
    },
    signal?: AbortSignal
  ): Promise<PageEnvelope<PaymentRow>> {
    return this.http.get<PageEnvelope<PaymentRow>>('/api/admin/payments', { query, signal });
  }

  listAdjustments(
    query: { status?: string; market_id?: number; user_id?: number; limit?: number; cursor?: string; include_total?: boolean },
    signal?: AbortSignal
  ): Promise<PageEnvelope<AdjustmentRow>> {
    return this.http.get<PageEnvelope<AdjustmentRow>>('/api/admin/adjustments', { query, signal });
  }

  proposeAdjustment(
    marketId: number,
    body: { user_id: number; amount: number; reason: string }
  ): Promise<{ id: number; status: string }> {
    return this.http.post(`/api/admin/markets/${marketId}/adjustments`, body);
  }

  approveAdjustment(
    marketId: number,
    adjustmentId: number
  ): Promise<Record<string, unknown>> {
    return this.http.post(`/api/admin/markets/${marketId}/adjustments/${adjustmentId}/approve`);
  }

  // ---- M4: Users & Accounts ----
  listUsersV2(
    query: {
      q?: string;
      kyc_status?: string;
      role?: string;
      is_admin?: 0 | 1;
      suspended?: boolean;
      sort?: 'created_desc' | 'id_desc';
      limit?: number;
      cursor?: string;
      include_total?: boolean;
    },
    signal?: AbortSignal
  ): Promise<PageEnvelope<AdminUserRow>> {
    return this.http.get<PageEnvelope<AdminUserRow>>('/api/admin/v2/users', { query, signal });
  }

  getUserDetail(userId: number, signal?: AbortSignal): Promise<AdminUserDetailResponse> {
    return this.http.get<AdminUserDetailResponse>(`/api/admin/users/${userId}`, { signal });
  }

  decideKyc(
    userId: number,
    decision: 'approve' | 'reject',
    reason = ''
  ): Promise<{ ok: boolean; status: string }> {
    return this.http.post(`/api/admin/kyc/${userId}/${decision}`, { reason });
  }

  setUserDepositLimit(
    userId: number,
    body: { deposit_limit: number; reason: string }
  ): Promise<{ deposit_limit: number }> {
    return this.http.post(`/api/admin/users/${userId}/limits`, body);
  }

  suspendUser(
    userId: number,
    body: { days: number; reason: string }
  ): Promise<{ excluded_until: number }> {
    return this.http.post(`/api/admin/users/${userId}/suspend`, body);
  }

  assignAdminRole(
    userId: number,
    body: { role: string; reason: string }
  ): Promise<{ role: string }> {
    return this.http.post(`/api/admin/users/${userId}/role`, body);
  }

  // ---- M4: Trading Supervision, Risk & Liquidity ----
  listOrders(
    query: {
      market_id?: number;
      user_id?: number;
      status?: string;
      side?: string;
      is_bot?: 0 | 1;
      limit?: number;
      cursor?: string;
      include_total?: boolean;
    },
    signal?: AbortSignal
  ): Promise<PageEnvelope<OrderRow>> {
    return this.http.get<PageEnvelope<OrderRow>>('/api/admin/orders', { query, signal });
  }

  listTrades(
    query: {
      market_id?: number;
      user_id?: number;
      bot_only?: boolean;
      limit?: number;
      cursor?: string;
      include_total?: boolean;
    },
    signal?: AbortSignal
  ): Promise<PageEnvelope<TradeRow>> {
    return this.http.get<PageEnvelope<TradeRow>>('/api/admin/trades', { query, signal });
  }

  getRiskOverview(signal?: AbortSignal): Promise<AdminRiskResponse> {
    return this.http.get<AdminRiskResponse>('/api/admin/risk', { signal });
  }

  setRiskLimit(body: {
    user_id: number;
    market_id: number;
    position_limit: number;
    reason: string;
  }): Promise<{ ok: boolean }> {
    return this.http.post('/api/admin/risk/limits', body);
  }

  setEmergencyStop(body: { enabled: boolean; reason: string }): Promise<{ enabled: boolean }> {
    return this.http.post('/api/admin/risk/emergency-stop', body);
  }

  getLiquidityStatus(signal?: AbortSignal): Promise<LiquidityStatusResponse> {
    return this.http.get<LiquidityStatusResponse>('/api/admin/liquidity', { signal });
  }

  configureLiquidityMarket(body: {
    market_id: number;
    fair_price: number;
    spread: number;
    size: number;
    inventory_cap: number;
    max_loss: number;
  }): Promise<{ ok: boolean }> {
    return this.http.post('/api/admin/liquidity/markets', body);
  }

  setLiquidityEnabled(enabled: boolean): Promise<{ enabled: boolean }> {
    return this.http.post('/api/admin/liquidity/enabled', { enabled });
  }

  // ---- M4: Moderation & Support ----
  listModerationQueue(signal?: AbortSignal): Promise<ModerationQueueRow[]> {
    return this.http.get<ModerationQueueRow[]>('/api/admin/moderation/queue', { signal });
  }

  hideSocialPost(postId: number, reason: string): Promise<{ ok: boolean; status: string }> {
    return this.http.post(`/api/admin/moderation/posts/${postId}/hide`, { reason });
  }

  restoreSocialPost(postId: number, reason: string): Promise<{ ok: boolean; status: string }> {
    return this.http.post(`/api/admin/moderation/posts/${postId}/restore`, { reason });
  }

  dismissSocialReport(reportId: number, reason: string): Promise<{ ok: boolean; status: string }> {
    return this.http.post(`/api/admin/moderation/reports/${reportId}/dismiss`, { reason });
  }

  hideModerationCluster(
    clusterId: number,
    reason: string
  ): Promise<{ ok: boolean; status: string }> {
    return this.http.post(`/api/admin/moderation/clusters/${clusterId}/hide`, { reason });
  }

  restoreModerationCluster(
    clusterId: number,
    reason: string
  ): Promise<{ ok: boolean; status: string }> {
    return this.http.post(`/api/admin/moderation/clusters/${clusterId}/restore`, { reason });
  }

  suspendSocialUser(
    userId: number,
    body: { reason: string; days: number }
  ): Promise<{ ok: boolean; excluded_until: number }> {
    return this.http.post(`/api/admin/moderation/users/${userId}/suspend`, body);
  }

  listSupportMessages(signal?: AbortSignal): Promise<SupportMessageRow[]> {
    return this.http.get<SupportMessageRow[]>('/api/admin/support/messages', { signal });
  }

  resolveSupportMessage(
    messageId: number,
    body: { status: 'in_progress' | 'resolved'; admin_note: string }
  ): Promise<{ ok: boolean; id: number; status: string }> {
    return this.http.post(`/api/admin/support/messages/${messageId}/resolve`, body);
  }

  listModerationAudit(
    query: { limit?: number; cursor?: string },
    signal?: AbortSignal
  ): Promise<PageEnvelope<ModerationAuditRow>> {
    return this.http.get<PageEnvelope<ModerationAuditRow>>('/api/admin/moderation/audit', {
      query,
      signal,
    });
  }

  // ---- M5: Data Sources, Evidence & Automation Gates ----
  getDataSources(signal?: AbortSignal): Promise<DataSourcesResponse> {
    return this.http.get<DataSourcesResponse>('/api/admin/data-sources', { signal });
  }

  createDataSource(body: {
    source_key: string;
    name: string;
    enabled: boolean;
    config: Record<string, unknown>;
    request_limit: number;
  }): Promise<{ id: number }> {
    return this.http.post('/api/admin/data-sources', body);
  }

  updateDataSource(
    sourceId: number,
    body: {
      source_key: string;
      name: string;
      enabled: boolean;
      config: Record<string, unknown>;
      request_limit: number;
    }
  ): Promise<{ ok: boolean }> {
    return this.http.put(`/api/admin/data-sources/${sourceId}`, body);
  }

  testDataSource(sourceId: number): Promise<Record<string, unknown>> {
    return this.http.post(`/api/admin/data-sources/${sourceId}/test`);
  }

  syncDataSource(sourceId: number): Promise<Record<string, unknown>> {
    return this.http.post(`/api/admin/data-sources/${sourceId}/sync`);
  }

  syncDataSourceLive(sourceId: number): Promise<Record<string, unknown>> {
    return this.http.post(`/api/admin/data-sources/${sourceId}/sync/live`);
  }

  listSourceRunsV2(
    sourceId: number,
    query: { outcome?: string; job_type?: string; limit?: number; cursor?: string; include_total?: boolean },
    signal?: AbortSignal
  ): Promise<PageEnvelope<SourceRunRow>> {
    return this.http.get<PageEnvelope<SourceRunRow>>(`/api/admin/v2/data-sources/${sourceId}/runs`, {
      query,
      signal,
    });
  }

  runNisrCpi(body: {
    period: string;
    url?: string;
    html_base64?: string;
    pdf_base64?: string;
    fetch_remote?: boolean;
    dry_run?: boolean;
  }): Promise<Record<string, unknown>> {
    return this.http.post('/api/admin/sources/nisr_cpi/run', body);
  }

  runRwandaSource(
    sourceKey: 'rpl' | 'bnr_fx' | 'bnr_cbr' | 'open_meteo' | 'rse' | 'worldbank' | 'culture',
    body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    return this.http.post(`/api/admin/sources/${sourceKey}/run`, body);
  }

  runCultureSource(body: {
    series_code?: string;
    period?: string;
    url?: string;
    raw_text?: string;
    fetch_remote?: boolean;
    use_test_snapshot?: boolean;
    test_value?: number | string;
    subject?: string;
    dry_run?: boolean;
  }): Promise<Record<string, unknown>> {
    return this.http.post('/api/admin/sources/culture/run', body);
  }

  bnrMpcHalt(body: { market_id?: number; reason?: string }): Promise<{ halted: number[] }> {
    return this.http.post('/api/admin/bnr/mpc-halt', body);
  }

  listObservationsV2(
    query: {
      source?: string;
      series_code?: string;
      period?: string;
      release_type?: string;
      limit?: number;
      cursor?: string;
      include_total?: boolean;
    },
    signal?: AbortSignal
  ): Promise<PageEnvelope<ObservationRow>> {
    return this.http.get<PageEnvelope<ObservationRow>>('/api/admin/v2/observations', {
      query,
      signal,
    });
  }

  createObservation(body: {
    source: string;
    series_code: string;
    period: string;
    value: number;
    unit: string;
    source_url: string;
    raw_payload_id: number;
    mom_value?: number;
  }): Promise<{ id: number }> {
    return this.http.post('/api/admin/observations', body);
  }

  promoteObservation(
    obsId: number,
    body: {
      market_id: number;
      evidence_copy?: string;
      checklist?: Record<string, boolean>;
    }
  ): Promise<{ id: number }> {
    return this.http.post(`/api/admin/observations/${obsId}/promote`, body);
  }

  listEvidence(
    query: {
      run_id?: number;
      url_contains?: string;
      content_type?: string;
      limit?: number;
      cursor?: string;
      include_total?: boolean;
    },
    signal?: AbortSignal
  ): Promise<PageEnvelope<EvidenceRow>> {
    return this.http.get<PageEnvelope<EvidenceRow>>('/api/admin/evidence', { query, signal });
  }

  captureEvidence(body: {
    url?: string;
    content_base64?: string;
    content_type?: string;
    source_url?: string;
  }): Promise<EvidenceCaptureResult> {
    return this.http.post<EvidenceCaptureResult>('/api/admin/evidence/capture', body);
  }

  getEvidenceDownloadUrl(payloadId: number): string {
    return `${this.http.getBaseUrl()}/api/admin/evidence/${payloadId}`;
  }

  verifyEvidence(payloadId: number, reason = 'Operator integrity check'): Promise<EvidenceVerifyResponse> {
    return this.http.post<EvidenceVerifyResponse>(`/api/admin/evidence/${payloadId}/verify`, { reason });
  }

  getAutomationGates(signal?: AbortSignal): Promise<AutomationGatesResponse> {
    return this.http.get<AutomationGatesResponse>('/api/admin/automation-gates', { signal });
  }

  toggleAutomationGate(
    sourceKey: string,
    enabled: boolean
  ): Promise<{ source_key: string; auto_propose_enabled: boolean }> {
    return this.http.post(`/api/admin/automation-gates/${encodeURIComponent(sourceKey)}`, {
      enabled,
    });
  }

  getConnectors(signal?: AbortSignal): Promise<ConnectorsResponse> {
    return this.http.get<ConnectorsResponse>('/api/admin/connectors', { signal });
  }

  createConnector(body: {
    type: string;
    name: string;
    enabled: boolean;
    config: Record<string, unknown>;
  }): Promise<{ id: number }> {
    return this.http.post('/api/admin/connectors', body);
  }

  updateConnector(
    connectorId: number,
    body: { name: string; enabled: boolean; config: Record<string, unknown> }
  ): Promise<{ ok: boolean }> {
    return this.http.put(`/api/admin/connectors/${connectorId}`, body);
  }

  testConnector(connectorId: number): Promise<Record<string, unknown>> {
    return this.http.post(`/api/admin/connectors/${connectorId}/test`);
  }

  runConnector(connectorId: number): Promise<Record<string, unknown>> {
    return this.http.post(`/api/admin/connectors/${connectorId}/run`);
  }

  listConnectorRuns(connectorId: number, signal?: AbortSignal): Promise<ConnectorRunRow[]> {
    return this.http.get<ConnectorRunRow[]>(`/api/admin/connectors/${connectorId}/runs`, { signal });
  }

  listConnectorProposals(signal?: AbortSignal): Promise<ConnectorProposalRow[]> {
    return this.http.get<ConnectorProposalRow[]>('/api/admin/connectors/proposals', { signal });
  }

  promoteConnectorProposal(
    proposalId: number,
    body?: { evidence_copy?: string; checklist?: Record<string, boolean> }
  ): Promise<{ id: number }> {
    return this.http.post(`/api/admin/connectors/proposals/${proposalId}/promote`, body ?? {});
  }

  getPublicationCalendar(signal?: AbortSignal): Promise<PublicationCalendarResponse> {
    return this.http.get<PublicationCalendarResponse>('/api/admin/publication-calendar', { signal });
  }

  editMarket(
    marketId: number,
    body: {
      category: string;
      title: string;
      rules: string;
      source: string;
      closes_at: number;
      title_rw?: string;
      title_en?: string;
      title_fr?: string;
      rules_rw?: string;
      rules_en?: string;
      rules_fr?: string;
      event_id?: number | null;
      opens_at?: number;
      real_money_eligible?: boolean;
    }
  ): Promise<{ ok: boolean }> {
    return this.http.put(`/api/admin/markets/${marketId}`, body);
  }

  // ---- M5: Governance, Audit, Webhooks, API Keys & Settings ----
  listAuditV2(
    query: {
      source?: 'admin' | 'market' | 'all';
      actor_id?: number;
      action?: string;
      target_type?: string;
      target_id?: number;
      market_id?: number;
      outcome?: string;
      limit?: number;
      cursor?: string;
      include_total?: boolean;
    },
    signal?: AbortSignal
  ): Promise<PageEnvelope<AuditV2Row>> {
    return this.http.get<PageEnvelope<AuditV2Row>>('/api/admin/v2/audit', { query, signal });
  }

  listWebhooks(signal?: AbortSignal): Promise<WebhookRow[]> {
    return this.http.get<WebhookRow[]>('/api/admin/webhooks', { signal });
  }

  createWebhook(body: {
    url: string;
    secret: string;
    event_types: string[];
  }): Promise<{ id: number }> {
    return this.http.post('/api/admin/webhooks', body);
  }

  testWebhook(webhookId: number): Promise<WebhookDeliveryRow> {
    return this.http.post<WebhookDeliveryRow>(`/api/admin/webhooks/${webhookId}/test`);
  }

  listWebhookDeliveries(
    webhookId: number,
    query: { status?: string; event?: string; limit?: number; cursor?: string },
    signal?: AbortSignal
  ): Promise<PageEnvelope<WebhookDeliveryRow>> {
    return this.http.get<PageEnvelope<WebhookDeliveryRow>>(
      `/api/admin/webhooks/${webhookId}/deliveries`,
      { query, signal }
    );
  }

  listApiKeys(signal?: AbortSignal): Promise<ApiKeyRow[]> {
    return this.http.get<ApiKeyRow[]>('/api/admin/api-keys', { signal });
  }

  createApiKey(body: {
    name: string;
    scopes: string[];
    rate_limit: number;
  }): Promise<{ id: number; key: string }> {
    return this.http.post('/api/admin/api-keys', body);
  }

  revokeApiKey(keyId: number): Promise<{ ok: boolean }> {
    return this.http.delete(`/api/admin/api-keys/${keyId}`);
  }

  getApiKeyUsage(keyId: number, hours = 24, signal?: AbortSignal): Promise<ApiKeyUsageResponse> {
    return this.http.get<ApiKeyUsageResponse>(`/api/admin/api-keys/${keyId}/usage`, {
      query: { hours },
      signal,
    });
  }

  totpStepUp(code: string): Promise<StepUpResponse> {
    return this.http.post<StepUpResponse>('/api/admin/totp/step-up', { code });
  }

  getAdminRoles(signal?: AbortSignal): Promise<AdminRolesResponse> {
    return this.http.get<AdminRolesResponse>('/api/admin/roles', { signal });
  }

  setLogosEnabled(enabled: boolean): Promise<{ enabled: boolean }> {
    return this.http.post('/api/admin/settings/logos', { enabled });
  }

  // ---- Unified Data-to-Market Operating Model (v2) ----
  getSourcesOverview(signal?: AbortSignal): Promise<SourcesOverviewResponse> {
    return this.http.get<SourcesOverviewResponse>('/api/admin/v2/sources/overview', { signal });
  }

  getMarketTemplates(
    query?: { category?: string; event_kind?: string },
    signal?: AbortSignal
  ): Promise<{ templates: MarketTemplateItem[] }> {
    return this.http.get<{ templates: MarketTemplateItem[] }>('/api/admin/v2/market-templates', {
      query,
      signal,
    });
  }

  listUnifiedEvents(
    query?: {
      q?: string;
      kind?: '' | 'fixture' | 'group';
      category?: string;
      competition?: string;
      source_key?: string;
      status?: string;
      eligibility?: string;
      matchweek?: number;
      sort?: string;
      limit?: number;
      offset?: number;
    },
    signal?: AbortSignal
  ): Promise<UnifiedEventsResponse> {
    return this.http.get<UnifiedEventsResponse>('/api/admin/v2/events', {
      query,
      signal,
    });
  }

  createMarketsFromEvent(
    kind: 'fixture' | 'group',
    entityId: number,
    body: {
      template_key: string;
      open_at?: number | null;
      closes_at?: number | null;
      real_money_eligible?: boolean;
      creation_mode?: 'draft' | 'auto';
    }
  ): Promise<CreateMarketsFromEventResponse> {
    return this.http.post<CreateMarketsFromEventResponse>(
      `/api/admin/v2/events/${kind}/${entityId}/create-markets`,
      body
    );
  }

  batchCreateMarketsFromEvents(body: {
    entity_ids?: number[];
    apply_to_filtered?: boolean;
    q?: string;
    category?: string;
    competition?: string;
    source_key?: string;
    status?: string;
    eligibility?: string;
    matchweek?: number;
    template_key?: string;
    creation_mode: 'draft' | 'auto';
    real_money_eligible?: boolean;
    include_finished?: boolean;
  }): Promise<BatchCreateMarketsResponse> {
    return this.http.post<BatchCreateMarketsResponse>(
      '/api/admin/v2/events/batch-create-markets',
      body
    );
  }

  createMarketFromObservation(
    obsId: number,
    body: {
      category: string;
      comparison: '>=' | '>' | '<=' | '<' | '==';
      thresholds: number[];
      title_override?: string;
      event_group_id?: number | null;
      create_event_group?: boolean;
      event_group_title?: string;
      mutually_exclusive?: boolean;
      initial_status: 'draft' | 'open' | 'closed';
      closes_at?: number | null;
      real_money_eligible?: boolean;
      period_override?: string;
    }
  ): Promise<CreateMarketFromObservationResponse> {
    return this.http.post<CreateMarketFromObservationResponse>(
      `/api/admin/v2/observations/${obsId}/create-market`,
      body
    );
  }

  // ---- Flexible Weather, Economic & Multi-Outcome Market Builder ----
  getWeatherCapabilities(
    query?: {
      station_key?: string;
      variable_key?: string;
      preset?: string;
      date?: string;
      month?: string;
      start_date?: string;
      end_date?: string;
      preview_forecast?: boolean;
    },
    signal?: AbortSignal
  ): Promise<WeatherCapabilitiesResponse> {
    return this.http.get<WeatherCapabilitiesResponse>('/api/admin/v2/weather/capabilities', {
      query,
      signal,
    });
  }

  scheduleWeatherMarkets(
    body: ScheduleWeatherMarketsPayload
  ): Promise<ScheduleMarketsResult & { resolved_window: WeatherResolvedWindow }> {
    return this.http.post('/api/admin/v2/weather/schedule', body);
  }

  getEconomicsCapabilities(
    query?: { indicator_key?: string; period?: string },
    signal?: AbortSignal
  ): Promise<EconomicsCapabilitiesResponse> {
    return this.http.get<EconomicsCapabilitiesResponse>('/api/admin/v2/economics/capabilities', {
      query,
      signal,
    });
  }

  scheduleEconomicsMarkets(
    body: ScheduleEconomicMarketsPayload
  ): Promise<ScheduleMarketsResult & { indicator: EconomicIndicatorInfo }> {
    return this.http.post('/api/admin/v2/economics/schedule', body);
  }

  createMultiOutcomeEvent(
    body: CreateMultiOutcomeEventPayload
  ): Promise<CreateMultiOutcomeEventResponse> {
    return this.http.post<CreateMultiOutcomeEventResponse>(
      '/api/admin/v2/events/create-with-markets',
      body
    );
  }

  // ---- Trading Operations & Exchange-Wide Liquidity Management ----
  getTradingOverview(signal?: AbortSignal): Promise<TradingOverviewResponse> {
    return this.http.get<TradingOverviewResponse>('/api/admin/v2/trading/overview', { signal });
  }

  getOrderDetail(orderId: number): Promise<AdminOrderDetailResponse> {
    return this.http.get<AdminOrderDetailResponse>(`/api/admin/v2/orders/${orderId}`);
  }

  adminCancelOrder(orderId: number, reason: string): Promise<{ ok: boolean; order_id: number; status: string }> {
    return this.http.post(`/api/admin/v2/orders/${orderId}/cancel`, { reason });
  }

  getTradeDetail(tradeId: number): Promise<AdminTradeDetailResponse> {
    return this.http.get<AdminTradeDetailResponse>(`/api/admin/v2/trades/${tradeId}`);
  }

  listLiquidityProfiles(signal?: AbortSignal): Promise<{ profiles: LiquidityProfileRow[] }> {
    return this.http.get<{ profiles: LiquidityProfileRow[] }>('/api/admin/v2/liquidity/profiles', { signal });
  }

  createLiquidityProfile(body: LiquidityProfilePayload): Promise<{ profile: LiquidityProfileRow }> {
    return this.http.post<{ profile: LiquidityProfileRow }>('/api/admin/v2/liquidity/profiles', body);
  }

  updateLiquidityProfile(
    profileId: number,
    body: Partial<LiquidityProfilePayload> & { propagate?: boolean }
  ): Promise<{ profile: LiquidityProfileRow; propagated_markets: number }> {
    return this.http.put(`/api/admin/v2/liquidity/profiles/${profileId}`, body);
  }

  duplicateLiquidityProfile(profileId: number): Promise<{ profile: LiquidityProfileRow }> {
    return this.http.post(`/api/admin/v2/liquidity/profiles/${profileId}/duplicate`, {});
  }

  setLiquidityProfileStatus(
    profileId: number,
    status: 'active' | 'paused' | 'disabled',
    reason: string
  ): Promise<{ profile: LiquidityProfileRow; affected_markets: number }> {
    return this.http.post(`/api/admin/v2/liquidity/profiles/${profileId}/status`, { status, reason });
  }

  deleteLiquidityProfile(profileId: number): Promise<{ ok: boolean }> {
    return this.http.delete(`/api/admin/v2/liquidity/profiles/${profileId}`);
  }

  assignLiquidityProfile(body: LiquidityAssignPayload): Promise<LiquidityAssignResponse> {
    return this.http.post<LiquidityAssignResponse>('/api/admin/v2/liquidity/profiles/assign', body);
  }

  listLiquidityMarkets(
    query?: { category?: string; status?: string; search?: string; limit?: number },
    signal?: AbortSignal
  ): Promise<LiquidityMarketsMatrixResponse> {
    return this.http.get<LiquidityMarketsMatrixResponse>('/api/admin/v2/liquidity/markets', {
      query,
      signal,
    });
  }

  configureMarketLiquidityV2(
    marketId: number,
    body: MarketLiquidityConfigPayload
  ): Promise<{ ok: boolean; config: Record<string, unknown> }> {
    return this.http.post(`/api/admin/v2/liquidity/markets/${marketId}`, body);
  }

  marketLiquidityAction(
    marketId: number,
    action: 'pause' | 'resume' | 'refresh',
    reason?: string
  ): Promise<{ ok: boolean; config: Record<string, unknown> }> {
    return this.http.post(`/api/admin/v2/liquidity/markets/${marketId}/${action}`, {
      reason: reason ?? `Operator ${action} liquidity`,
    });
  }

  previewLiquidityQuotes(
    body: LiquidityQuotePreviewRequest
  ): Promise<LiquidityQuotePreviewResponse> {
    return this.http.post<LiquidityQuotePreviewResponse>('/api/admin/v2/liquidity/preview', body);
  }

  getTradingRiskCapacity(signal?: AbortSignal): Promise<TradingRiskCapacityResponse> {
    return this.http.get<TradingRiskCapacityResponse>('/api/admin/v2/trading/risk', { signal });
  }

  setMarketTradingLimits(
    marketId: number,
    body: { max_order_size: number | null; halt_reason: string; reason: string }
  ): Promise<{ ok: boolean; market: { id: number; max_order_size: number | null; halt_reason: string } }> {
    return this.http.post(`/api/admin/v2/trading/markets/${marketId}/limits`, body);
  }

  getTradingAudit(limit = 50, signal?: AbortSignal): Promise<{ items: TradingAuditItem[] }> {
    return this.http.get<{ items: TradingAuditItem[] }>('/api/admin/v2/trading/audit', {
      query: { limit },
      signal,
    });
  }

  getDiscoveryOverview(signal?: AbortSignal): Promise<DiscoveryOverviewResponse> {
    return this.http.get<DiscoveryOverviewResponse>('/api/admin/v2/discovery/overview', { signal });
  }

  getDiscoveryQueue(
    query?: { bucket?: string; item_type?: string; category?: string; q?: string; limit?: number },
    signal?: AbortSignal
  ): Promise<{ items: DiscoveryQueueCluster[]; bucket: string }> {
    return this.http.get<{ items: DiscoveryQueueCluster[]; bucket: string }>(
      '/api/admin/v2/discovery/queue',
      { query, signal }
    );
  }

  getDiscoveryClusterDetail(clusterId: number, signal?: AbortSignal): Promise<DiscoveryClusterDetailResponse> {
    return this.http.get<DiscoveryClusterDetailResponse>(`/api/admin/v2/discovery/clusters/${clusterId}`, {
      signal,
    });
  }

  updateDiscoveryCluster(
    clusterId: number,
    body: {
      category?: string;
      title_en?: string;
      title_fr?: string;
      title_rw?: string;
      summary_en?: string;
      summary_fr?: string;
      summary_rw?: string;
      world_event_id?: number | null;
      revert_to_excerpt?: boolean;
      reason: string;
    }
  ): Promise<{ cluster: DiscoveryClusterRecord }> {
    return this.http.patch(`/api/admin/v2/discovery/clusters/${clusterId}`, body);
  }

  decideDiscoveryCluster(
    clusterId: number,
    action: 'approve_publish' | 'hold' | 'reject' | 'retract',
    reason: string
  ): Promise<{ cluster: DiscoveryClusterRecord }> {
    return this.http.post(`/api/admin/v2/discovery/clusters/${clusterId}/decision`, { action, reason });
  }

  createDiscoverySoftLink(
    clusterId: number,
    body: {
      target_type: 'entity' | 'world_event' | 'market' | 'event';
      target_id: number;
      link_kind: 'about' | 'official_release' | 'prediction_card';
      approve_immediately?: boolean;
      reason: string;
    }
  ): Promise<{ link: DiscoverySoftLinkRecord }> {
    return this.http.post(`/api/admin/v2/discovery/clusters/${clusterId}/links`, body);
  }

  decideDiscoverySoftLink(
    linkId: number,
    decision: 'approve' | 'reject',
    reason: string
  ): Promise<{ link: DiscoverySoftLinkRecord }> {
    return this.http.post(`/api/admin/v2/discovery/links/${linkId}/decision`, { decision, reason });
  }

  getDiscoveryWatchQueue(batchDate?: string, signal?: AbortSignal): Promise<{ items: DiscoveryWatchQueueRow[] }> {
    return this.http.get<{ items: DiscoveryWatchQueueRow[] }>('/api/admin/v2/discovery/watch-queue', {
      query: batchDate ? { batch_date: batchDate } : undefined,
      signal,
    });
  }

  addDiscoveryWatchQueue(body: {
    content_item_id: number;
    batch_date?: string;
    position?: number;
    status?: 'scheduled' | 'published' | 'archived';
    reason: string;
  }): Promise<{ item: Record<string, unknown> }> {
    return this.http.post('/api/admin/v2/discovery/watch-queue', body);
  }

  removeDiscoveryWatchQueue(itemId: number): Promise<{ ok: boolean; id: number }> {
    return this.http.delete(`/api/admin/v2/discovery/watch-queue/${itemId}`);
  }

  escalateDiscoveryCluster(
    clusterId: number,
    body: { title: string; category: string; notes: string }
  ): Promise<{ ok: boolean; suggestion_id: number; cluster_id: number }> {
    return this.http.post(`/api/admin/v2/discovery/clusters/${clusterId}/escalate`, body);
  }

  listDiscoveryEntities(q = '', signal?: AbortSignal): Promise<{ items: DiscoveryEntityRow[] }> {
    return this.http.get('/api/admin/v2/discovery/entities', {
      query: q ? { q } : undefined,
      signal,
    });
  }

  listDiscoveryLinkableMarkets(q = '', signal?: AbortSignal): Promise<{ items: DiscoveryLinkableMarketRow[] }> {
    return this.http.get('/api/admin/v2/discovery/markets', {
      query: q ? { q } : undefined,
      signal,
    });
  }

  listDiscoverySources(
    includeArchived = true,
    signal?: AbortSignal
  ): Promise<{
    items: DiscoverySourceRow[];
    duplicate_groups?: DiscoverySourceDuplicateGroup[];
  }> {
    return this.http.get('/api/admin/v2/discovery/sources', {
      query: { include_archived: includeArchived },
      signal,
    });
  }

  getDiscoverySourceDetail(sourceId: number, signal?: AbortSignal): Promise<DiscoverySourceDetailResponse> {
    return this.http.get<DiscoverySourceDetailResponse>(`/api/admin/v2/discovery/sources/${sourceId}`, { signal });
  }

  getDiscoverySourceRuns(
    sourceId: number,
    limit = 50,
    signal?: AbortSignal
  ): Promise<{ source_id: number; items: SourceRunRow[] }> {
    return this.http.get(`/api/admin/v2/discovery/sources/${sourceId}/runs`, {
      query: { limit },
      signal,
    });
  }

  addDiscoverySource(body: {
    name: string;
    feed_url?: string;
    channel_ref?: string;
    x_handle?: string;
    feed_kind: 'news_rss' | 'official_rss' | 'youtube_api' | 'youtube_atom' | 'x_api';
    publisher_name?: string;
    default_category: string;
    language: 'en' | 'fr' | 'rw';
    attribution_license?: string;
    poll_interval_seconds?: number;
    max_results?: number;
    request_limit?: number;
    api_key?: string;
    include_replies?: boolean;
    include_retweets?: boolean;
    enabled?: boolean;
    reason: string;
  }): Promise<{
    id: number;
    source_key?: string;
    name: string;
    config: Record<string, unknown>;
    enabled: boolean;
  }> {
    return this.http.post('/api/admin/v2/discovery/sources', body);
  }

  updateDiscoverySource(
    sourceId: number,
    body: {
      name?: string;
      feed_url?: string;
      channel_ref?: string;
      x_handle?: string;
      publisher_name?: string;
      attribution_license?: string;
      request_limit?: number;
      api_key?: string;
      clear_secret?: boolean;
      enabled?: boolean;
      poll_interval_seconds?: number;
      max_results?: number;
      default_category?: string;
      language?: 'en' | 'fr' | 'rw';
      include_replies?: boolean;
      include_retweets?: boolean;
      reason: string;
    }
  ): Promise<{ id: number; name?: string; enabled: boolean; request_limit?: number; config: Record<string, unknown> }> {
    return this.http.patch(`/api/admin/v2/discovery/sources/${sourceId}`, body);
  }

  archiveDiscoverySource(
    sourceId: number,
    reason = 'Archive Discovery source'
  ): Promise<{ ok: boolean; id: number; archived: boolean; enabled: boolean }> {
    return this.http.post(`/api/admin/v2/discovery/sources/${sourceId}/archive`, { reason });
  }

  restoreDiscoverySource(
    sourceId: number,
    enable = false,
    reason = 'Restore archived Discovery source'
  ): Promise<{ ok: boolean; id: number; archived: boolean; enabled: boolean }> {
    return this.http.post(`/api/admin/v2/discovery/sources/${sourceId}/restore`, { enable, reason });
  }

  previewDeleteDiscoverySource(
    sourceId: number,
    signal?: AbortSignal
  ): Promise<DiscoverySourceDeletePreview> {
    return this.http.get<DiscoverySourceDeletePreview>(`/api/admin/v2/discovery/sources/${sourceId}/delete-preview`, {
      signal,
    });
  }

  deleteDiscoverySource(
    sourceId: number,
    reason = 'Delete Discovery feed source'
  ): Promise<{
    ok: boolean;
    id: number;
    deleted_items_count: number;
    preserved_items_count: number;
    sync_jobs_deleted: number;
    sync_runs_deleted: number;
  }> {
    return this.http.delete(`/api/admin/v2/discovery/sources/${sourceId}?reason=${encodeURIComponent(reason)}`);
  }

  uploadDiscoverySourceLogo(
    sourceId: number,
    dataBase64: string,
    filename?: string,
    reason = 'Upload Discovery source logo'
  ): Promise<{
    ok: boolean;
    source_id: number;
    logo_url: string;
    logo_proxy_url: string;
  }> {
    return this.http.post(`/api/admin/v2/discovery/sources/${sourceId}/logo`, {
      data_base64: dataBase64,
      filename: filename || undefined,
      reason,
    });
  }

  deleteDiscoverySourceLogo(
    sourceId: number,
    reason = 'Remove Discovery source logo'
  ): Promise<{ ok: boolean; source_id: number; logo_url: null }> {
    return this.http.delete(
      `/api/admin/v2/discovery/sources/${sourceId}/logo?reason=${encodeURIComponent(reason)}`
    );
  }

  backfillDiscoveryMedia(
    limitItems = 20,
    limitSources = 10
  ): Promise<{
    ok: boolean;
    items_checked: number;
    items_updated: number;
    sources_checked: number;
    sources_updated: number;
  }> {
    return this.http.post('/api/admin/v2/discovery/media/backfill', {
      limit_items: limitItems,
      limit_sources: limitSources,
    });
  }

  withdrawDiscoveryItems(
    itemIds: number[],
    reason = 'Withdraw item from Today feed and Search'
  ): Promise<{ ok: boolean; withdrawn_item_ids: number[]; retracted_cluster_ids: number[] }> {
    return this.http.post('/api/admin/v2/discovery/items/withdraw', { item_ids: itemIds, reason });
  }

  restoreDiscoveryItems(
    itemIds: number[],
    reason = 'Restore withdrawn item'
  ): Promise<{
    ok: boolean;
    restored_item_ids: number[];
    restored_cluster_ids: number[];
    restored_clusters?: { id: number; status: string; bucket: string }[];
  }> {
    return this.http.post('/api/admin/v2/discovery/items/restore', { item_ids: itemIds, reason });
  }

  testDiscoverySource(
    sourceId: number
  ): Promise<{
    ok: boolean;
    has_api_key?: boolean;
    has_bearer_token?: boolean;
    channel_id?: string;
    uploads_playlist_id?: string;
    channel_title?: string;
    sample_video_count?: number;
    user_id?: string;
    username?: string;
    name?: string;
    since_id?: string | null;
    feed_url?: string;
    robots_allowed?: boolean;
    requests_used?: number;
    detail?: string;
  }> {
    return this.http.post(`/api/admin/v2/discovery/sources/${sourceId}/test`, {});
  }

  syncXDeletions(): Promise<{
    job_id: number;
    checked: number;
    deleted_count: number;
    retracted_cluster_ids: number[];
    requests_used: number;
    billed_usd: number;
  }> {
    return this.http.post('/api/admin/v2/discovery/x/sync-deletes', {});
  }

  getXUsage(limit = 30): Promise<DiscoveryXUsageResponse> {
    return this.http.get(`/api/admin/v2/discovery/x/usage?limit=${encodeURIComponent(String(limit))}`);
  }

  runDiscoverySourceIngest(
    sourceId: number,
    body?: { xml_payload?: string; is_test_data?: boolean; robots_text?: string }
  ): Promise<DiscoveryIngestResult> {
    return this.http.post(`/api/admin/v2/discovery/sources/${sourceId}/ingest`, body ?? {});
  }

  ingestDiscoveryPreview(body: {
    feed_url: string;
    feed_kind: 'news_rss' | 'official_rss' | 'youtube_atom';
    publisher_name: string;
    default_category: string;
    language: 'en' | 'fr' | 'rw';
    attribution_license?: string;
    xml_payload: string;
    is_test_data: boolean;
  }): Promise<DiscoveryIngestResult> {
    return this.http.post('/api/admin/v2/discovery/ingest-preview', body);
  }

  // ---- Stage 5: Story Clustering Refinement, Split & Merge ----
  getDiscoveryMergeCandidates(
    clusterId: number,
    limit = 12,
    signal?: AbortSignal
  ): Promise<{ cluster_id: number; candidates: DiscoveryMergeCandidate[] }> {
    return this.http.get(`/api/admin/v2/discovery/clusters/${clusterId}/merge-candidates`, {
      query: { limit },
      signal,
    });
  }

  splitDiscoveryClusterItem(
    clusterId: number,
    body: {
      content_item_id: number;
      title_en?: string;
      category?: string;
      reason: string;
    }
  ): Promise<{
    source_cluster_id: number;
    new_cluster_id: number;
    moved_item_id: number;
    cluster_lock: number;
  }> {
    return this.http.post(`/api/admin/v2/discovery/clusters/${clusterId}/split`, body);
  }

  mergeDiscoveryClusters(
    sourceClusterId: number,
    body: {
      target_cluster_id: number;
      reason: string;
    }
  ): Promise<{
    source_cluster_id: number;
    target_cluster_id: number;
    moved_item_ids: number[];
    links_moved: number;
    cluster_lock: number;
  }> {
    return this.http.post(`/api/admin/v2/discovery/clusters/${sourceClusterId}/merge`, body);
  }

  setDiscoveryItemClusterLock(
    itemId: number,
    body: {
      locked: boolean;
      reason: string;
    }
  ): Promise<{
    content_item_id: number;
    cluster_id: number | null;
    cluster_lock: number;
  }> {
    return this.http.post(`/api/admin/v2/discovery/items/${itemId}/cluster-lock`, body);
  }

  runDiscoveryClustering(reason = 'Manual trigger of deterministic clustering pass'): Promise<{
    moved_count: number;
    locked_skipped: number;
    moved: Array<{
      item_id: number;
      from_cluster_id: number;
      to_cluster_id: number;
      score: number;
    }>;
  }> {
    return this.http.post('/api/admin/v2/discovery/clustering/run', { reason });
  }

  // ---- Stage 7: Easy Pluggable AI / LLM Configuration & Editorial Assistance ----
  getDiscoveryAiConfig(signal?: AbortSignal): Promise<DiscoveryAiConfigResponse> {
    return this.http.get<DiscoveryAiConfigResponse>('/api/admin/v2/discovery/ai/config', { signal });
  }

  saveDiscoveryAiConfig(body: {
    provider: string;
    model: string;
    base_url?: string;
    api_key?: string;
    clear_api_key?: boolean;
    enabled: boolean;
    monthly_cap_usd: number;
  }): Promise<{ ok: boolean; config: DiscoveryOverviewResponse['ai_posture'] }> {
    return this.http.put('/api/admin/v2/discovery/ai/config', body);
  }

  testDiscoveryAiConfig(body?: {
    provider?: string;
    model?: string;
    base_url?: string;
    api_key?: string;
  }): Promise<DiscoveryAiTestResponse> {
    return this.http.post<DiscoveryAiTestResponse>('/api/admin/v2/discovery/ai/test', body ?? {});
  }

  runDiscoveryAiDraft(clusterId: number): Promise<DiscoveryAiJobQueuedResponse> {
    return this.http.post<DiscoveryAiJobQueuedResponse>(
      `/api/admin/v2/discovery/clusters/${clusterId}/ai-draft`,
      {}
    );
  }

  runDiscoveryAiConflictCheck(clusterId: number): Promise<DiscoveryAiJobQueuedResponse> {
    return this.http.post<DiscoveryAiJobQueuedResponse>(
      `/api/admin/v2/discovery/clusters/${clusterId}/ai-conflict-check`,
      {}
    );
  }

  getDiscoveryClusterAiJobs(
    clusterId: number,
    limit = 10,
    signal?: AbortSignal
  ): Promise<DiscoveryAiJobsResponse> {
    return this.http.get<DiscoveryAiJobsResponse>(`/api/admin/v2/discovery/clusters/${clusterId}/ai-jobs`, {
      query: { limit },
      signal,
    });
  }

  runDiscoveryAiBenchmarkRw(limit = 50): Promise<DiscoveryAiBenchmarkResponse> {
    return this.http.post<DiscoveryAiBenchmarkResponse>(
      '/api/admin/v2/discovery/ai/benchmark-rw',
      { limit }
    );
  }
}

export interface TradingOverviewResponse {
  mode: string;
  emergency_stop: boolean;
  liquidity_desk_enabled: boolean;
  liquidity_desk_balance: number;
  open_markets: number;
  paused_markets: number;
  open_orders: number;
  open_trader_orders: number;
  open_lp_orders: number;
  partial_fills: number;
  trades_24h: number;
  contracts_traded_24h: number;
  lp_configured_markets: number;
  lp_quoting_markets: number;
  mm_statuses: Record<string, number>;
  exceptions_count: number;
  categories: Array<{
    category: string;
    open_count: number;
    lp_configured_count: number;
    lp_quoting_count: number;
    trader_resting_count: number;
  }>;
}

export interface AdminOrderDetailResponse {
  order: OrderRow & {
    market_category: string;
    closes_at: number;
    reserved_estimate: number;
  };
  fills: Array<{
    id: number;
    yes_price: number;
    qty: number;
    taker_order: number;
    maker_order: number;
    role: 'taker' | 'maker';
    counterparty_id: number;
    counterparty_name: string;
    counterparty_is_bot: boolean;
    created: number;
  }>;
  ledger: Array<{
    id: number;
    user_id: number | null;
    account: string;
    amount: number;
    kind: string;
    ref: string | null;
    created: number;
  }>;
}

export interface AdminTradeDetailResponse {
  trade: TradeRow & {
    market_category: string;
    market_status: string;
    taker_side: string;
    taker_limit_price: number;
    taker_qty: number;
    maker_side: string;
    maker_limit_price: number;
    maker_qty: number;
  };
  ledger: Array<{
    id: number;
    user_id: number | null;
    account: string;
    amount: number;
    kind: string;
    ref: string | null;
    created: number;
  }>;
}

export type LiquidityMode = 'disabled' | 'manual' | 'automated' | 'hybrid';
export type LiquidityProfileStatus = 'active' | 'paused' | 'disabled';

export interface LiquidityProfileRow {
  id: number;
  profile_key: string;
  name: string;
  description: string;
  category_scope: string;
  mode: LiquidityMode;
  default_fair_price: number;
  spread: number;
  quote_size: number;
  max_order_size: number | null;
  inventory_cap: number;
  max_loss: number;
  replenishment_enabled: boolean;
  is_default: boolean;
  status: LiquidityProfileStatus;
  assigned_markets?: number;
  overridden_markets?: number;
  created_at: number;
  updated_at: number;
}

export interface LiquidityProfilePayload {
  profile_key?: string;
  name: string;
  description?: string;
  category_scope: string;
  mode: LiquidityMode;
  default_fair_price: number;
  spread: number;
  quote_size: number;
  max_order_size: number | null;
  inventory_cap: number;
  max_loss: number;
  replenishment_enabled: boolean;
  is_default: boolean;
  status?: LiquidityProfileStatus;
  reason?: string;
}

export interface LiquidityAssignPayload {
  profile_id: number;
  scope: 'market_ids' | 'category' | 'all_open';
  category?: string;
  market_ids?: number[];
  override_existing: boolean;
  dry_run: boolean;
  reason?: string;
}

export interface LiquidityAssignResponse {
  dry_run: boolean;
  updated_count?: number;
  will_update?: Array<{ market_id: number; title: string; category: string }>;
  skipped_override: Array<{ market_id: number; title: string; reason: string }>;
  skipped_closed: Array<{ market_id: number; title: string; reason: string }>;
}

export interface LiquidityMarketMatrixRow {
  market_id: number;
  title: string;
  category: string;
  status: string;
  closes_at: number;
  max_order_size: number | null;
  halt_reason: string;
  best_yes_bid: number | null;
  best_no_bid: number | null;
  best_yes_ask: number | null;
  live_spread: number | null;
  trader_orders: number;
  trader_depth: number;
  lp_orders: number;
  lp_depth: number;
  configured: boolean;
  profile_id: number | null;
  profile_name: string | null;
  profile_key: string | null;
  mode: LiquidityMode;
  enabled: boolean;
  paused: boolean;
  override_profile: boolean;
  fair_price: number | null;
  spread: number | null;
  size: number | null;
  mm_max_order_size: number | null;
  inventory_cap: number | null;
  inventory_yes: number;
  inventory_no: number;
  max_loss: number | null;
  loss_used: number;
  remaining_headroom: number;
  replenishment_enabled: boolean;
  last_refreshed_at: number | null;
  last_status: string;
  last_reason: string;
}

export interface LiquidityMarketsMatrixResponse {
  enabled: boolean;
  balance: number;
  markets: LiquidityMarketMatrixRow[];
}

export interface MarketLiquidityConfigPayload {
  profile_id: number | null;
  mode: LiquidityMode;
  enabled: boolean;
  paused: boolean;
  override_profile: boolean;
  fair_price: number;
  spread: number;
  size: number;
  max_order_size: number | null;
  inventory_cap: number;
  max_loss: number;
  replenishment_enabled: boolean;
  reason?: string;
}

export interface LiquidityQuotePreviewRequest {
  market_id?: number | null;
  fair_price: number;
  spread: number;
  size: number;
  inventory_cap: number;
  max_loss: number;
}

export interface LiquidityQuotePreviewResponse {
  market_id: number | null;
  fair_price: number;
  spread: number;
  requested_size: number;
  effective_fair_price?: number;
  yes_bid: number;
  no_bid: number;
  ask_yes: number;
  ask_no: number;
  yes_qty: number;
  no_qty: number;
  yes_cost: number;
  no_cost: number;
  projected_yes_loss: number;
  projected_no_loss: number;
  reserved_risk?: number;
  remaining_headroom: number;
  effective_budget: number;
  warning: string | null;
}

export interface TradingRiskCapacityResponse {
  emergency_stop: boolean;
  lp_capital_balance: number;
  lp_collateral_reserved: number;
  lp_total_max_loss: number;
  lp_total_loss_used: number;
  participant_cash_total: number;
  exchange_collateral_pool: number;
  market_limits: Array<{
    id: number;
    title: string;
    category: string;
    status: string;
    max_order_size: number | null;
    halt_reason: string;
  }>;
  participant_limits: Array<{
    user_id: number;
    market_id: number;
    position_limit: number;
    reason: string;
    user_name: string;
    market_title: string;
    created: number;
  }>;
}

export interface TradingAuditItem {
  id: number;
  actor_id: number | null;
  actor_name: string | null;
  action: string;
  target_type: string;
  target_id: number | null;
  reason: string | null;
  outcome: string;
  before: Record<string, unknown> | string | null;
  after: Record<string, unknown> | string | null;
  details_parsed: Record<string, unknown> | string | null;
  created: number;
}

export function isApiStatus(err: unknown, status: number): boolean {
  return err instanceof ApiError && err.status === status;
}

export function isStepUpRequiredError(err: unknown): boolean {
  if (!(err instanceof ApiError) || err.status !== 403) return false;
  if (err.code === 'step_up_required') return true;
  if (err.detail && /step[- ]?up|step_up_required/i.test(err.detail)) return true;
  return false;
}

export function formatApiError(err: unknown): string {
  if (err instanceof ApiError) return err.detail;
  if (err instanceof Error) return err.message;
  return 'Unexpected request failure';
}

export interface DiscoveryOverviewResponse {
  counts: {
    needs_review: number;
    conflicts: number;
    watch_candidates: number;
    watch_queued: number;
    approved: number;
    retracted: number;
    rejected: number;
    entities: number;
  };
  ai_posture: {
    ai_enabled: boolean;
    configured_enabled?: boolean;
    status_label: string;
    provider: string | null;
    provider_label?: string;
    model?: string;
    base_url?: string;
    has_api_key?: boolean;
    api_key_source?: 'ui' | 'env' | 'none' | string;
    api_key_masked?: string | null;
    monthly_spend_usd: number;
    monthly_cap_usd: number;
    remaining_usd?: number;
    budget_exhausted?: boolean;
    kill_switch_reason?: string | null;
    input_tokens_month: number;
    output_tokens_month: number;
    updated_at?: number | null;
  };
  x_posture: {
    x_enabled: boolean;
    bearer_token_configured?: boolean;
    status_label: string;
    monthly_spend_usd?: number;
    monthly_cap_usd?: number;
    remaining_usd?: number;
    budget_exhausted?: boolean;
    posts_read_month?: number;
    profiles_read_month?: number;
    active_x_posts?: number;
    deleted_x_posts?: number;
    ai_training_policy?: string;
    default_poll_interval_seconds?: number;
  };
  youtube_posture?: {
    api_key_configured: boolean;
    default_poll_interval_seconds: number;
  };
  source_caps: {
    news_rss_configured: number;
    news_rss_limit: number;
  };
  sources: DiscoverySourceRow[];
}

export interface DiscoveryClusterRecord {
  id: number;
  world_event_id: number | null;
  category: string;
  title_en: string;
  title_fr: string;
  title_rw: string;
  summary_en: string;
  summary_fr: string;
  summary_rw: string;
  summary_origin: 'editorial' | 'ai_assisted';
  status: string;
  lead_source_id: number | null;
  source_count: number;
  merged_into_cluster_id: number | null;
  first_seen_at: number;
  last_updated_at: number;
  published_at: number | null;
  reviewed_by: number | null;
  reviewed_at: number | null;
  category_lock?: number | boolean;
}

export interface DiscoveryContentItemRecord {
  id: number;
  item_type: 'article' | 'official_data' | 'youtube_video' | 'x_post';
  data_source_id: number | null;
  raw_payload_id: number | null;
  canonical_url: string;
  external_id: string | null;
  content_hash: string;
  title: string;
  excerpt: string;
  language: string;
  publisher_name: string;
  attribution_text: string;
  author: string;
  channel_id: string | null;
  thumbnail_url: string | null;
  published_at: number;
  fetched_at: number;
  cluster_id: number | null;
  cluster_lock: number;
  deleted_upstream: number;
  withdrawn?: number | boolean;
  withdrawn_at?: number | null;
  is_test_data: number;
  status: string;
  payload_sha256?: string | null;
  payload_fetched_at?: number | null;
  payload_http_status?: number | null;
  payload_url?: string | null;
  watch_queue_item?: {
    id: number;
    batch_date: string;
    position: number;
    status: string;
  } | null;
}

export interface DiscoverySoftLinkRecord {
  id: number;
  source_type: string;
  source_id: number;
  target_type: 'entity' | 'world_event' | 'market' | 'event';
  target_id: number;
  link_kind: 'about' | 'official_release' | 'prediction_card';
  confidence: number;
  origin: 'rule' | 'ai_suggested' | 'human';
  status: 'suggested' | 'approved' | 'rejected';
  target_label?: string;
  target_status?: string | null;
  created_at: number;
}

export interface DiscoveryQueueCluster {
  id: number;
  category: string;
  title_en: string;
  title_fr: string;
  title_rw: string;
  summary_en: string;
  summary_fr: string;
  summary_rw: string;
  summary_origin: 'editorial' | 'ai_assisted';
  status: string;
  source_count: number;
  first_seen_at: number;
  last_updated_at: number;
  published_at: number | null;
  item_count: number;
  withdrawn_count?: number;
  lead_item: {
    id: number;
    item_type: 'article' | 'official_data' | 'youtube_video' | 'x_post';
    canonical_url: string;
    publisher_name: string;
    attribution_text: string;
    language: string;
    excerpt: string;
    thumbnail_url: string | null;
    channel_id: string | null;
    published_at: number;
    is_test_data: number;
    raw_payload_id: number | null;
    withdrawn?: number;
  } | null;
  links: Array<{ id: number; target_type: string; target_id: number; link_kind: string; status: string }>;
  watch_queue_item: { id: number; batch_date: string; status: string } | null;
  category_lock?: number | boolean;
}

export interface DiscoveryRevisionRow {
  id: number;
  target_type: string;
  target_id: number;
  action: string;
  actor_type: string;
  actor_id: number | null;
  actor_name: string | null;
  reason: string;
  created_at: number;
}

export interface DiscoveryClusterDetailResponse {
  cluster: DiscoveryClusterRecord;
  items: DiscoveryContentItemRecord[];
  links: DiscoverySoftLinkRecord[];
  revisions: DiscoveryRevisionRow[];
}

export interface DiscoveryWatchQueueRow {
  id: number;
  content_item_id: number;
  batch_date: string;
  position: number;
  status: string;
  title: string;
  canonical_url: string;
  external_id: string | null;
  publisher_name: string;
  thumbnail_url: string | null;
  cluster_id: number | null;
  created_at: number;
}

export interface DiscoveryEntityRow {
  id: number;
  entity_type: string;
  slug: string;
  name_en: string;
  name_fr: string;
  name_rw: string;
  category: string;
}

export interface DiscoveryLinkableMarketRow {
  id: number;
  category: string;
  title: string;
  status: string;
  closes_at: number;
  event_id: number | null;
}

export interface DiscoverySourceDuplicateGroup {
  canonical_address?: string;
  address_key?: string;
  source_ids: number[];
  source_names?: string[];
  sources?: { id: number; name: string; source_key: string; enabled: boolean }[];
}

export interface DiscoverySourceDeletePreview {
  id: number;
  name: string;
  source_key: string;
  total_items: number;
  preserved_items_count: number;
  disposable_items_count: number;
  sync_jobs_count: number;
  sync_runs_count: number;
}

export interface DiscoverySourceRow {
  id: number;
  source_key?: string;
  name: string;
  enabled: boolean;
  archived?: boolean;
  archived_at?: number | null;
  schedule_mode?: 'manual' | 'scheduled' | string;
  health: string;
  last_success: number | null;
  last_error: string | null;
  requests_used_today?: number;
  request_limit?: number;
  next_run?: number | null;
  backoff_until?: number | null;
  schedule_seconds?: number | null;
  latest_run?: SourceRunRow | null;
  duplicate_of_ids?: number[];
  logo_url?: string | null;
  logo_proxy_url?: string | null;
  config: Record<string, unknown>;
}

export interface DiscoverySourceDetailResponse extends DiscoverySourceRow {
  runs: SourceRunRow[];
  impact: {
    total_items: number;
    preserved_items_count: number;
    disposable_items_count: number;
    sync_jobs_count: number;
    sync_runs_count: number;
  };
}

export interface DiscoveryIngestResult {
  source_key: string;
  feed_url: string;
  raw_payload_id: number;
  items_seen: number;
  items_created: number;
  items_deduped: number;
  items_skipped_unavailable?: number;
  requests_used?: number;
  billed_unique_posts?: number;
  billed_usd?: number;
  since_id_used?: string | null;
  newest_since_id?: string | null;
  channel?: {
    channel_id: string;
    uploads_playlist_id: string;
    channel_title: string;
    canonical_url: string;
  };
  account?: {
    user_id: string;
    username: string;
    name: string;
    canonical_url: string;
  };
  created_item_ids: number[];
  cluster_ids: number[];
}

export interface DiscoveryXUsageResponse {
  summary: {
    month_start_ts: number;
    monthly_spend_usd: number;
    monthly_cap_usd: number;
    remaining_usd: number;
    budget_exhausted: boolean;
    posts_read_month: number;
    profiles_read_month: number;
    other_units_month: number;
  };
  ai_training_policy: string;
  bearer_token_configured: boolean;
  ledger: Array<{
    id: number;
    endpoint: string;
    units: number;
    estimated_usd: number;
    job_id: number | null;
    created_at: number;
  }>;
  recent_delete_syncs: Array<{
    id: number;
    status: string;
    payload_json: string | null;
    error: string | null;
    created_at: number;
    updated_at: number;
  }>;
}

export interface DiscoveryMergeCandidate {
  id: number;
  category: string;
  title_en: string;
  status: string;
  source_count: number;
  score: number;
  jaccard: number;
  shared_entity_ids: number[];
  period_conflict: boolean;
  hours_apart: number;
}

export interface AiProviderModelPreset {
  id: string;
  label: string;
  notes?: string;
}

export interface AiProviderPreset {
  id: string;
  label: string;
  tagline?: string;
  default_base_url: string;
  allow_custom_base_url: boolean;
  key_placeholder: string;
  default_models: AiProviderModelPreset[];
}

export interface DiscoveryAiUsageLedgerRow {
  id: number;
  service: string;
  model_or_endpoint: string;
  input_tokens_or_units: number;
  output_tokens: number;
  estimated_usd: number;
  job_id: number | null;
  created_at: number;
}

export interface DiscoveryAiJobRow {
  id: number;
  job_type: string;
  payload_json: string | null;
  status: string;
  attempts: number;
  error: string | null;
  provider: string | null;
  model_version: string | null;
  created_at: number;
  updated_at: number;
}

export interface DiscoveryAiBenchmarkSample {
  item_id: number;
  source_title: string;
  title_rw: string;
  summary_rw: string;
  latency_ms: number;
  valid_json: boolean;
}

export interface DiscoveryAiBenchmarkResponse {
  provider: string;
  model: string;
  items_evaluated: number;
  valid_json_count: number;
  distinct_rw_count: number;
  pass_rate_pct: number;
  avg_latency_ms: number;
  total_input_tokens: number;
  total_output_tokens: number;
  estimated_usd: number;
  evaluated_at: number;
  samples: DiscoveryAiBenchmarkSample[];
}

export interface DiscoveryAiConfigResponse {
  config: DiscoveryOverviewResponse['ai_posture'];
  providers: AiProviderPreset[];
  recent_usage: DiscoveryAiUsageLedgerRow[];
  recent_jobs: DiscoveryAiJobRow[];
  latest_benchmark: DiscoveryAiBenchmarkResponse | null;
}

export interface DiscoveryAiTestResponse {
  ok: boolean;
  provider: string;
  model: string;
  base_url: string;
  latency_ms: number;
  reply: Record<string, unknown>;
  input_tokens: number;
  output_tokens: number;
  estimated_usd: number;
}

export interface DiscoveryAiDraftResponse {
  job_id: number;
  provider: string;
  model: string;
  input_tokens: number;
  output_tokens: number;
  estimated_usd: number;
  x_items_excluded: number;
  suggested_links_created: Array<{
    id: number;
    target_type: string;
    target_id: number;
    link_kind: string;
    confidence: number;
    status: string;
    origin: string;
  }>;
  cluster: DiscoveryClusterRecord;
}

export interface DiscoveryAiConflictResponse {
  job_id: number;
  cluster_id: number;
  provider: string;
  model: string;
  conflict_detected: boolean;
  confidence: number;
  flagged_conflict: boolean;
  summary: string;
  x_items_excluded: number;
  estimated_usd: number;
}

export interface DiscoveryAiJobQueuedResponse {
  job_id: number;
  job_type: 'process' | 'conflict_check' | string;
  cluster_id: number;
  status: 'pending' | 'running' | 'completed' | 'failed';
  deduplicated: boolean;
  attempts: number;
  max_attempts: number;
  provider: string | null;
  model: string | null;
  created_at: number;
  updated_at: number;
}

export interface DiscoveryAiJobRecord {
  job_id: number;
  job_type: 'process' | 'conflict_check' | 'link_suggest' | string;
  cluster_id: number;
  status: 'pending' | 'running' | 'completed' | 'failed';
  attempts: number;
  max_attempts: number;
  error: string | null;
  provider: string | null;
  model: string | null;
  created_at: number;
  updated_at: number;
  estimated_usd: number | null;
  suggested_links_added: number | null;
  flagged_conflict: boolean | null;
  conflict_detected: boolean | null;
  confidence: number | null;
  summary: string | null;
}

export interface DiscoveryAiJobsResponse {
  cluster_id: number;
  jobs: DiscoveryAiJobRecord[];
}
