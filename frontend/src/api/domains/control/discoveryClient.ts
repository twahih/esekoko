import { ControlTradingClient } from './tradingClient';
import type {
  SourceRunRow,
} from './types/core';
import type {
  DiscoveryOverviewResponse,
  DiscoveryClusterRecord,
  DiscoverySoftLinkRecord,
  DiscoveryQueueCluster,
  DiscoveryClusterDetailResponse,
  DiscoveryWatchQueueRow,
  DiscoveryEntityRow,
  DiscoveryLinkableMarketRow,
  DiscoverySourceDuplicateGroup,
  DiscoverySourceDeletePreview,
  DiscoverySourceRow,
  DiscoverySourceDetailResponse,
  DiscoveryIngestResult,
  DiscoveryXUsageResponse,
  DiscoveryMergeCandidate,
  DiscoveryAiBenchmarkResponse,
  DiscoveryAiConfigResponse,
  DiscoveryAiTestResponse,
  DiscoveryAiJobQueuedResponse,
  DiscoveryAiJobsResponse,
} from './types/discovery';

export class ControlDiscoveryClient extends ControlTradingClient {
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
    reason = 'Withdraw item from News feed and Search'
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
