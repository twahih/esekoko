import type { SourceRunRow } from './core';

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
