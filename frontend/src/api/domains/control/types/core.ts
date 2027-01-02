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
