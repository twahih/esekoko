import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  CheckCircle2,
  MessageCircle,
  RotateCcw,
  SkipForward,
} from 'lucide-react';
import type { ExchangeServices } from '../api/services';
import type { Locale } from '../i18n';
import type { ExchangeState } from '../types';
import { CommentsBottomSheet } from './CommentsBottomSheet';
import {
  fetchDiscoveryWatch,
  postWatchProgress,
  resetWatchQueueProgress,
  toggleStorySave,
} from './discoveryApi';
import { PredictionCard } from './PredictionCard';
import {
  cleanPublisherLabel,
  formatRelativeCat,
  getDiscoveryCopy,
  isPredictionCardRenderable,
} from './predictionMath';
import { SourceLogo } from './SourceLogo';
import type {
  DiscoveryPredictionCard,
  DiscoveryPredictionOption,
  DiscoveryStoryCluster,
  DiscoveryWatchItem,
  DiscoveryWatchResponse,
} from './types';
import { YouTubeEmbedPlayer } from './YouTubeEmbedPlayer';

export interface WatchViewProps {
  services: ExchangeServices;
  locale: Locale;
  focusItemId?: string;
  focusVideoId?: string;
  startSeconds?: number;
  exchangeState?: ExchangeState | null;
  onSelectPredictionOutcome?: (params: {
    card: DiscoveryPredictionCard;
    option: DiscoveryPredictionOption;
    marketId: string;
    side: 'yes' | 'no';
  }) => void;
  onOpenMarketById?: (marketId: number) => void;
  onBackToToday: () => void;
  onOpenMarkets: () => void;
  onOpenFollowing: () => void;
  onOpenStory: (storyId: number) => void;
  onNotify?: (msg: string) => void;
  /** Optional preloaded response (helpful for tests & instant SSR). */
  initialData?: DiscoveryWatchResponse;
}

/**
 * Finite curated Watch feed backed by `watch_queue_items` and `user_watch_progress`.
 * Hard invariant: ends cleanly with "You're all caught up" — NEVER infinite scroll.
 */
export const WatchView: React.FC<WatchViewProps> = ({
  services,
  locale,
  focusItemId,
  focusVideoId,
  startSeconds = 0,
  exchangeState,
  onSelectPredictionOutcome,
  onOpenMarketById,
  onBackToToday,
  onOpenStory,
  onNotify,
  initialData,
}) => {
  const copy = getDiscoveryCopy(locale);
  const [data, setData] = useState<DiscoveryWatchResponse | null>(initialData ?? null);
  const [loading, setLoading] = useState(!initialData);
  const [error, setError] = useState<string | null>(null);
  const [activeCommentsCluster, setActiveCommentsCluster] =
    useState<DiscoveryStoryCluster | null>(null);

  const openWatchComments = (item: DiscoveryWatchItem, storyId: number) => {
    setActiveCommentsCluster({
      id: storyId,
      category: 'Economy',
      title_en: item.linked_story_title_en || item.title,
      title_fr: item.linked_story_title_fr || item.title,
      title_rw: item.linked_story_title_rw || item.title,
      summary_en: item.excerpt || '',
      summary_fr: item.excerpt || '',
      summary_rw: item.excerpt || '',
      summary_origin: 'editorial',
      status: 'published',
      source_count: 1,
      publishers: [item.publisher_name],
      publisher_logo_url: item.source_logo_url ?? null,
      first_seen_at: item.published_at,
      last_updated_at: item.published_at,
      published_at: item.published_at,
      items: [item],
      entities: [],
      prediction_cards: [],
      has_open_market_link: false,
      followed_match: false,
      community_posts: [],
      comments_count: 0,
    });
  };

  useEffect(() => {
    if (initialData) return;
    let active = true;
    if (services.core.kind !== 'backend') {
      setLoading(false);
      setData({
        batch_date: new Date().toISOString().slice(0, 10),
        items: [],
        total_count: 0,
        completed_count: 0,
        all_caught_up: false,
        finite: true,
      });
      return;
    }
    setLoading(true);
    fetchDiscoveryWatch(services.http, focusItemId)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Could not load Watch queue');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [services, initialData, focusItemId]);

  // Combine optional focus_item (when opened from Today via "Watch in full") with the daily batch
  const displayItems = useMemo<DiscoveryWatchItem[]>(() => {
    if (!data) return [];
    const base = data.items ?? [];
    if (data.focus_item && !base.some((it) => it.id === data.focus_item!.id)) {
      return [data.focus_item, ...base];
    }
    return base;
  }, [data]);

  const handleToggleSave = async (item: DiscoveryWatchItem) => {
    const storyId = item.linked_story_id ?? item.cluster_id;
    if (!storyId) return;
    const prevSaved = Boolean(item.saved_by_me);
    const patchSaved = (val: boolean) => {
      setData((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          focus_item:
            prev.focus_item && prev.focus_item.id === item.id
              ? { ...prev.focus_item, saved_by_me: val }
              : prev.focus_item,
          items: prev.items.map((it) =>
            it.id === item.id || (it.linked_story_id ?? it.cluster_id) === storyId
              ? { ...it, saved_by_me: val }
              : it
          ),
        };
      });
    };
    patchSaved(!prevSaved);
    try {
      const res = await toggleStorySave(services.http, storyId);
      patchSaved(res.saved_by_me);
      onNotify?.(res.saved_by_me ? copy.saved : copy.save);
    } catch {
      patchSaved(prevSaved);
    }
  };

  const handleProgress = async (watchQueueItemId: number, skipped: boolean) => {
    if (!data || watchQueueItemId <= 0) return;
    try {
      const res = await postWatchProgress(services.http, watchQueueItemId, {
        completed: !skipped,
        skipped,
      });
      setData({
        ...data,
        completed_count: res.completed_count,
        all_caught_up: res.all_caught_up,
        items: data.items.map((item) =>
          item.watch_queue_item_id === watchQueueItemId
            ? { ...item, completed: res.completed, skipped: res.skipped }
            : item
        ),
      });
    } catch {
      // ignore transient network errors
    }
  };

  const handleReplay = async () => {
    if (!data) return;
    try {
      await resetWatchQueueProgress(services.http);
    } catch {
      // ignore
    }
    setData({
      ...data,
      completed_count: 0,
      all_caught_up: false,
      items: data.items.map((i) => ({ ...i, completed: false, skipped: false })),
    });
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const progressPct =
    data && data.total_count > 0
      ? Math.min(100, Math.round((data.completed_count / data.total_count) * 100))
      : 0;

  return (
    <div
      className="mx-auto w-full max-w-2xl px-0 pb-28 pt-2 sm:px-2 md:pb-12 md:pt-0"
      data-testid="watch-view"
    >
      <div className="mb-4 border-b border-[var(--line)] pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="hidden text-[26px] font-extrabold tracking-[-0.025em] text-[var(--text)] md:block">
              {copy.watch}
            </h1>
            {data && data.total_count > 0 && (
              <p className="text-xs font-medium tabular-nums text-[var(--muted)]">
                {data.completed_count} of {data.total_count} · {data.batch_date}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onBackToToday}
            className="hidden min-h-[44px] items-center gap-1.5 text-xs font-semibold text-[var(--muted)] hover:text-[var(--text)] md:inline-flex"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>{copy.backToToday}</span>
          </button>
        </div>

        {data && data.total_count > 0 && (
          <div
            className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--field)]"
            aria-label={`${data.completed_count} of ${data.total_count} watched`}
          >
            <div
              className="h-full rounded-full bg-[var(--primary)] transition-[width] duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        )}
      </div>

      {loading ? (
        <div className="space-y-4">
          <div className="aspect-video animate-pulse rounded-[14px] bg-[var(--surface)]" />
          <div className="aspect-video animate-pulse rounded-[14px] bg-[var(--surface)]" />
        </div>
      ) : error ? (
        <div className="rounded-[12px] border border-[var(--no)]/35 bg-[var(--surface)] p-5 text-sm text-[var(--no)]">
          {error}
        </div>
      ) : !data || displayItems.length === 0 ? (
        <div
          className="rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-7 text-center"
          data-testid="watch-empty-state"
        >
          <h2 className="text-base font-extrabold text-[var(--text)]">{copy.noWatchTitle}</h2>
          <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-[var(--muted)]">
            {copy.noWatchBody}
          </p>
          <button
            type="button"
            onClick={onBackToToday}
            className="mt-5 inline-flex min-h-[44px] items-center gap-2 rounded-[10px] bg-[var(--primary)] px-4 text-sm font-bold text-[var(--on-primary)]"
          >
            <span>{copy.backToToday}</span>
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {displayItems.map((item) => {
            const isFocus =
              Boolean(
                (focusItemId && String(item.id) === String(focusItemId)) ||
                  (focusVideoId && item.youtube_video_id === focusVideoId)
              );
            const isSaved = Boolean(item.saved_by_me);
            const done = item.completed || item.skipped;
            const storyId = item.linked_story_id ?? item.cluster_id ?? null;
            const isQueueItem = item.watch_queue_item_id > 0;
            const queueIdx = isQueueItem
              ? data.items.findIndex((q) => q.watch_queue_item_id === item.watch_queue_item_id)
              : -1;

            return (
              <article
                key={isQueueItem ? item.watch_queue_item_id : `focus-${item.id}`}
                data-testid={isFocus ? 'watch-focus-item' : 'watch-queue-item'}
                className={`rounded-[14px] border bg-[var(--surface)] p-4 transition-opacity ${
                  isFocus
                    ? 'border-[var(--primary)]/60'
                    : done
                      ? 'border-[var(--line)] opacity-80'
                      : 'border-[var(--line)]'
                }`}
              >
                <div className="mb-2.5 flex items-center justify-between gap-2 text-xs text-[var(--muted)]">
                  <div className="flex min-w-0 items-center gap-2">
                    <SourceLogo
                      name={cleanPublisherLabel(item.publisher_name, item.item_type)}
                      logoUrl={item.source_logo_url}
                      sourceId={item.data_source_id}
                      size="sm"
                    />
                    <div className="min-w-0">
                      <span className="block truncate font-bold text-[var(--text)]">
                        {cleanPublisherLabel(item.publisher_name, item.item_type)}
                      </span>
                      <span className="block truncate text-[11px] tabular-nums">
                        {isQueueItem ? `${queueIdx + 1} of ${data.total_count}` : copy.watchInFull} ·{' '}
                        {formatRelativeCat(item.published_at, locale)}
                      </span>
                    </div>
                  </div>
                </div>

                <YouTubeEmbedPlayer
                  videoId={item.youtube_video_id}
                  title={item.title}
                  channelName={cleanPublisherLabel(item.publisher_name, item.item_type)}
                  canonicalUrl={item.canonical_url}
                  durationSeconds={item.duration_seconds}
                  thumbnailUrl={item.thumbnail_proxy_url || item.thumbnail_url}
                  locale={locale}
                  embeddable={item.embeddable !== false}
                  startSeconds={isFocus ? startSeconds : 0}
                  autoEmbed
                />

                <h2 className="mt-3 text-[16px] font-extrabold leading-snug text-[var(--text)]">
                  {item.title}
                </h2>
                {item.excerpt && (
                  <p className="mt-1 line-clamp-2 text-sm text-[var(--muted)]">{item.excerpt}</p>
                )}

                {(() => {
                  const renderableCard = item.prediction_cards?.find((c) =>
                    isPredictionCardRenderable(c)
                  );
                  if (!renderableCard) return null;
                  return (
                    <div className="mt-3.5">
                      <PredictionCard
                        card={renderableCard}
                        locale={locale}
                        exchangeState={exchangeState}
                        onSelectOutcome={onSelectPredictionOutcome}
                        onOpenMarket={
                          onOpenMarketById
                            ? (card) => {
                                const firstMarketId =
                                  card.options?.[0]?.market_id ?? card.target_id;
                                if (firstMarketId) onOpenMarketById(Number(firstMarketId));
                              }
                            : undefined
                        }
                      />
                    </div>
                  );
                })()}

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  {isQueueItem && (
                    <button
                      type="button"
                      onClick={() => void handleProgress(item.watch_queue_item_id, false)}
                      className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] border px-3 text-xs font-bold transition-colors ${
                        item.completed
                          ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                          : 'border-[var(--line)] text-[var(--text)] hover:bg-[var(--field)]'
                      }`}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>{item.completed ? copy.watched : copy.markWatched}</span>
                    </button>
                  )}

                  {isQueueItem && !done && (
                    <button
                      type="button"
                      onClick={() => void handleProgress(item.watch_queue_item_id, true)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] border border-[var(--line)] px-3 text-xs font-semibold text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
                    >
                      <SkipForward className="h-3.5 w-3.5" />
                      <span>{copy.skip}</span>
                    </button>
                  )}

                  {storyId && (
                    <button
                      type="button"
                      onClick={() => openWatchComments(item, storyId)}
                      className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] border border-[var(--line)] px-3 text-xs font-semibold text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      <span>{copy.comment}</span>
                    </button>
                  )}

                  {storyId && (
                    <button
                      type="button"
                      onClick={() => void handleToggleSave(item)}
                      aria-pressed={isSaved}
                      className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] border px-3 text-xs font-semibold transition-colors ${
                        isSaved
                          ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--primary)]'
                          : 'border-[var(--line)] text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]'
                      }`}
                    >
                      <Bookmark className="h-3.5 w-3.5" fill={isSaved ? 'currentColor' : 'none'} />
                      <span>{isSaved ? copy.saved : copy.save}</span>
                    </button>
                  )}

                  {storyId && (
                    <button
                      type="button"
                      onClick={() => onOpenStory(storyId)}
                      className="ml-auto inline-flex min-h-[44px] items-center gap-1.5 text-xs font-bold text-[var(--primary)] hover:underline"
                    >
                      <span>{copy.openStory}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </article>
            );
          })}

          {/* Hard finite end state — NEVER infinite scroll */}
          <section
            data-testid="watch-caught-up-card"
            className="rounded-[16px] border border-[var(--primary)]/35 bg-[var(--surface)] p-7 text-center"
          >
            <CheckCircle2 className="mx-auto h-9 w-9 text-[var(--primary)]" />
            <h2 className="mt-3 text-[20px] font-extrabold tracking-[-0.02em] text-[var(--text)]">
              {copy.caughtUpTitle}
            </h2>
            <p className="mx-auto mt-1.5 max-w-sm text-sm text-[var(--muted)]">
              {copy.caughtUpBody(data.total_count)}
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                onClick={onBackToToday}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[10px] bg-[var(--primary)] px-5 text-sm font-bold text-[var(--on-primary)]"
              >
                <span>{copy.backToToday}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleReplay()}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-[10px] border border-[var(--line)] px-5 text-sm font-semibold text-[var(--text)] hover:bg-[var(--field)]"
              >
                <RotateCcw className="h-4 w-4" />
                <span>{copy.replayWatch}</span>
              </button>
            </div>
          </section>
        </div>
      )}

      <CommentsBottomSheet
        open={Boolean(activeCommentsCluster)}
        cluster={activeCommentsCluster}
        services={services}
        locale={locale}
        onClose={() => setActiveCommentsCluster(null)}
        onOpenStory={(id) => onOpenStory(id)}
        onNotify={onNotify}
      />
    </div>
  );
};
