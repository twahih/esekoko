import type { HttpClient } from '../client/httpClient';
import type {
  DiscoveryCommunityPost,
  DiscoveryContextResponse,
  DiscoveryEntitiesResponse,
  DiscoveryFeedResponse,
  DiscoveryFollowsResponse,
  DiscoverySearchResponse,
  DiscoveryStoryCluster,
  DiscoveryTab,
  DiscoveryWatchResponse,
} from '../../discovery/types';

export const DISCOVERY_STREAM_PATH = '/api/discovery/stream';

export function fetchDiscoveryFeed(
  http: HttpClient,
  params: {
    tab?: DiscoveryTab;
    category?: string;
    q?: string;
    limit?: number;
    offset?: number;
    cursor?: string | null;
  } = {}
): Promise<DiscoveryFeedResponse> {
  const qs = new URLSearchParams();
  if (params.tab) qs.set('tab', params.tab);
  if (params.category && params.category !== 'All') qs.set('category', params.category);
  if (params.q && params.q.trim()) qs.set('q', params.q.trim());
  if (params.limit) qs.set('limit', String(params.limit));
  if (params.offset) qs.set('offset', String(params.offset));
  if (params.cursor) qs.set('cursor', params.cursor);
  const query = qs.toString();
  return http.get<DiscoveryFeedResponse>(`/api/discovery/feed${query ? `?${query}` : ''}`);
}

export function searchDiscovery(
  http: HttpClient,
  q: string,
  limit = 10,
  cursor?: string | null
): Promise<DiscoverySearchResponse> {
  const qs = new URLSearchParams();
  if (q.trim()) qs.set('q', q.trim());
  qs.set('limit', String(limit));
  if (cursor) qs.set('cursor', cursor);
  return http.get<DiscoverySearchResponse>(`/api/discovery/search?${qs.toString()}`);
}

export function fetchDiscoveryStory(
  http: HttpClient,
  clusterId: number | string
): Promise<DiscoveryStoryCluster> {
  return http.get<DiscoveryStoryCluster>(
    `/api/discovery/stories/${encodeURIComponent(String(clusterId))}`
  );
}

export function fetchDiscoveryWatch(
  http: HttpClient,
  itemId?: string | number
): Promise<DiscoveryWatchResponse> {
  const qs = itemId !== undefined && String(itemId).trim()
    ? `?item_id=${encodeURIComponent(String(itemId).trim())}`
    : '';
  return http.get<DiscoveryWatchResponse>(`/api/discovery/watch${qs}`);
}

export function postWatchProgress(
  http: HttpClient,
  watchQueueItemId: number,
  body: { completed?: boolean; skipped?: boolean } = { completed: true, skipped: false }
): Promise<{
  ok: boolean;
  watch_queue_item_id: number;
  completed: boolean;
  skipped: boolean;
  completed_count: number;
  total_count: number;
  all_caught_up: boolean;
}> {
  return http.post(`/api/discovery/watch/${watchQueueItemId}/progress`, body);
}

export function resetWatchQueueProgress(http: HttpClient): Promise<{ ok: boolean }> {
  return http.post('/api/discovery/watch/reset', {});
}

export function fetchDiscoveryFollows(http: HttpClient): Promise<DiscoveryFollowsResponse> {
  return http.get<DiscoveryFollowsResponse>('/api/discovery/follows');
}

export function fetchDiscoveryEntities(
  http: HttpClient,
  params: { category?: string; q?: string } = {}
): Promise<DiscoveryEntitiesResponse> {
  const qs = new URLSearchParams();
  if (params.category && params.category !== 'All') qs.set('category', params.category);
  if (params.q) qs.set('q', params.q);
  const query = qs.toString();
  return http.get<DiscoveryEntitiesResponse>(
    `/api/discovery/entities${query ? `?${query}` : ''}`
  );
}

export function addDiscoveryFollow(
  http: HttpClient,
  targetType: 'entity' | 'category' | 'world_event',
  targetId: string
): Promise<{ ok: boolean; target_type: string; target_id: string }> {
  return http.post('/api/discovery/follows', {
    target_type: targetType,
    target_id: targetId,
  });
}

export function removeDiscoveryFollow(
  http: HttpClient,
  targetType: 'entity' | 'category' | 'world_event',
  targetId: string
): Promise<{ ok: boolean; target_type: string; target_id: string }> {
  const qs = new URLSearchParams({
    target_type: targetType,
    target_id: targetId,
  });
  return http.delete(`/api/discovery/follows?${qs.toString()}`);
}

export function fetchDiscoveryContext(
  http: HttpClient,
  params: { marketId?: number | string; eventId?: number | string }
): Promise<DiscoveryContextResponse> {
  const qs = new URLSearchParams();
  if (params.marketId !== undefined && /^\d+$/.test(String(params.marketId))) {
    qs.set('market_id', String(params.marketId));
  }
  if (params.eventId !== undefined && /^\d+$/.test(String(params.eventId))) {
    qs.set('event_id', String(params.eventId));
  }
  const query = qs.toString();
  if (!query) {
    return Promise.resolve({ stories: [] });
  }
  return http.get<DiscoveryContextResponse>(`/api/discovery/context?${query}`);
}

export function toggleStoryLike(
  http: HttpClient,
  clusterId: number | string
): Promise<{ cluster_id: number; liked_by_me: boolean; likes_count: number }> {
  return http.post(`/api/social/stories/${encodeURIComponent(String(clusterId))}/like`, {});
}

export function toggleStorySave(
  http: HttpClient,
  clusterId: number | string
): Promise<{ cluster_id: number; saved_by_me: boolean; saves_count: number }> {
  return http.post(`/api/social/stories/${encodeURIComponent(String(clusterId))}/save`, {});
}

export function reportStory(
  http: HttpClient,
  clusterId: number | string,
  reason: string
): Promise<{ ok: boolean; report_id?: number; status?: string; already_reported?: boolean }> {
  return http.post(`/api/social/stories/${encodeURIComponent(String(clusterId))}/report`, {
    reason,
  });
}

export function postStoryComment(
  http: HttpClient,
  clusterId: number | string,
  body: string,
  parentId?: number | null
): Promise<DiscoveryCommunityPost & { author_handle?: string }> {
  return http.post('/api/social/posts', {
    target_type: 'cluster',
    target_id: String(clusterId),
    body,
    ...(parentId ? { parent_id: parentId } : {}),
  });
}

export function togglePostLike(
  http: HttpClient,
  postId: number
): Promise<{ post_id: number; liked_by_me: boolean; likes_count: number }> {
  return http.post(`/api/social/posts/${postId}/like`, {});
}

export function fetchStoryComments(
  http: HttpClient,
  clusterId: number | string,
  sort: 'top' | 'newest' = 'top',
  limit = 50
): Promise<{ items: DiscoveryCommunityPost[]; total_count?: number }> {
  const qs = new URLSearchParams({
    target_type: 'cluster',
    target_id: String(clusterId),
    sort,
    limit: String(limit),
  });
  return http.get(`/api/social/posts?${qs.toString()}`);
}

export function deleteSocialPost(
  http: HttpClient,
  postId: number
): Promise<{ ok: boolean; post_id: number; status: string }> {
  return http.delete(`/api/social/posts/${postId}`);
}

export function reportSocialPost(
  http: HttpClient,
  postId: number,
  reason: string
): Promise<{ ok: boolean; report_id?: number; status?: string; already_reported?: boolean }> {
  return http.post(`/api/social/posts/${postId}/report`, { reason });
}
