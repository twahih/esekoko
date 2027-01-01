import { cleanPublisherLabel } from './predictionMath';
import type { DiscoveryContentItem, DiscoveryStoryCluster } from './types';

/**
 * Resolve a safe, CSP-compatible image URL for an article or video thumbnail.
 * Prefers the backend's same-origin DB-allowlisted proxy route (`/api/discovery/media/item/{id}`)
 * so strict `img-src 'self' data:` CSP policies never block real article photography.
 */
export function resolveContentImageSrc(
  item?: Partial<DiscoveryContentItem> | null
): string | null {
  if (!item) return null;
  const proxy = item.thumbnail_proxy_url?.trim();
  if (proxy && (proxy.startsWith('/api/discovery/') || proxy.startsWith('data:'))) {
    return proxy;
  }
  const raw = item.thumbnail_url?.trim();
  if (!raw) return null;
  if (raw.startsWith('/api/discovery/') || raw.startsWith('/brand-logo/') || raw.startsWith('data:')) {
    return raw;
  }
  if (item.id && /^https?:\/\//i.test(raw)) {
    return `/api/discovery/media/item/${encodeURIComponent(String(item.id))}`;
  }
  if (/^https:\/\//i.test(raw)) {
    return raw;
  }
  return null;
}

/**
 * Resolve a safe, CSP-compatible publisher/channel logo URL.
 */
export function resolveSourceLogoSrc(
  logoUrl?: string | null,
  sourceId?: number | null
): string | null {
  const raw = String(logoUrl ?? '').trim();
  if (!raw) return null;
  if (
    raw.startsWith('/api/discovery/source-logos/') ||
    raw.startsWith('/api/discovery/media/source/') ||
    raw.startsWith('/brand-logo/') ||
    raw.startsWith('data:image/')
  ) {
    return raw;
  }
  if (sourceId && /^https?:\/\//i.test(raw)) {
    return `/api/discovery/media/source/${encodeURIComponent(String(sourceId))}`;
  }
  if (/^https:\/\//i.test(raw)) {
    return raw;
  }
  return null;
}

/**
 * Resolve the lead publisher logo URL for a story cluster.
 */
export function resolveClusterLogoSrc(cluster?: Partial<DiscoveryStoryCluster> | null): string | null {
  if (!cluster) return null;
  if (cluster.publisher_logo_url) {
    return resolveSourceLogoSrc(cluster.publisher_logo_url, cluster.items?.[0]?.data_source_id);
  }
  for (const it of cluster.items ?? []) {
    const resolved = resolveSourceLogoSrc(it.source_logo_url, it.data_source_id);
    if (resolved) return resolved;
  }
  return null;
}

/**
 * Resolve a crisp lead image for a non-video story cluster.
 */
export function resolveClusterImageSrc(cluster?: Partial<DiscoveryStoryCluster> | null): string | null {
  if (!cluster?.items?.length) return null;
  for (const it of cluster.items) {
    const src = resolveContentImageSrc(it);
    if (src) return src;
  }
  return null;
}

/**
 * Format source attribution cleanly without attaching "YouTube" to non-video articles.
 */
export function formatCleanAttribution(
  publisherName: string,
  attributionText?: string | null,
  itemType?: string
): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  const isVideo = itemType === 'youtube_video';

  const pushPart = (raw: string) => {
    const clean = cleanPublisherLabel(raw, itemType);
    if (!clean) return;
    if (!isVideo && /^youtube$/i.test(clean)) return;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      parts.push(clean);
    }
  };

  pushPart(publisherName);
  if (attributionText) {
    for (const seg of attributionText.split('·')) {
      const s = seg.trim();
      if (!s) continue;
      if (!isVideo && /^youtube$/i.test(s)) continue;
      const normalized = s.replace(/^source\s*:\s*/i, '').trim();
      if (!normalized) continue;
      const key = normalized.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        parts.push(normalized);
      }
    }
  }
  return parts.join(' · ');
}
