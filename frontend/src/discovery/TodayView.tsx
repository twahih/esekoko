import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Bookmark,
  Calendar,
  Database,
  ExternalLink,
  MessageSquare,
  Play,
  SlidersHorizontal,
  WifiOff,
  X,
} from 'lucide-react';
import type { ExchangeServices } from '../api/services';
import { CATEGORY_OPTIONS, getCategoryLabel } from '../categoryConfig';
import type { Locale } from '../i18n';
import type { ExchangeState } from '../types';
import { CommentsBottomSheet } from './CommentsBottomSheet';
import { EdgeSafeSwipe } from './EdgeSafeSwipe';
import { FeedItemCard } from './FeedItemCard';
import {
  addDiscoveryFollow,
  fetchDiscoveryFeed,
  fetchDiscoveryFollows,
  reportStory,
  toggleStoryLike,
  toggleStorySave,
} from './discoveryApi';
import {
  cleanPublisherLabel,
  formatDurationSeconds,
  formatRelativeCat,
  getDiscoveryCopy,
  pickLocalizedText,
} from './predictionMath';
import { TopicPickerSheet } from './TopicPickerSheet';
import type {
  DiscoveryCommunityPost,
  DiscoveryEntity,
  DiscoveryFeedResponse,
  DiscoveryPredictionCard,
  DiscoveryPredictionOption,
  DiscoveryStoryCluster,
  DiscoveryTab,
} from './types';
import { useFeedVideoManager } from './useFeedVideoManager';

export interface TodayViewProps {
  services: ExchangeServices;
  locale: Locale;
  tab: DiscoveryTab;
  selectedCategory: string;
  onChangeTab: (tab: DiscoveryTab) => void;
  onSelectCategory: (category: string) => void;
  onOpenStory: (storyId: number) => void;
  onOpenWatch: (itemId?: string, videoId?: string, startSeconds?: number) => void;
  onOpenFollowing: () => void;
  onOpenMarkets: () => void;
  onOpenMarketById: (marketId: number) => void;
  exchangeState?: ExchangeState | null;
  onSelectPredictionOutcome?: (params: {
    card: DiscoveryPredictionCard;
    option: DiscoveryPredictionOption;
    marketId: string;
    side: 'yes' | 'no';
  }) => void;
  onConfirmPrediction?: (params: {
    card: DiscoveryPredictionCard;
    option: DiscoveryPredictionOption;
    qty: number;
    cost: number;
    possibleReturn: number;
    possibleLoss: number;
  }) => Promise<void> | void;
  requirePhoneVerification?: boolean;
  onVerifyPhone?: () => void;
  onNotify?: (msg: string) => void;
  currentUserId?: number | null;
  currentUserName?: string | null;
}

const TOPIC_PICKER_DISMISSED_KEY = 'esekoko_discovery_topic_picker_dismissed';

export const TodayView: React.FC<TodayViewProps> = ({
  services,
  locale,
  tab,
  selectedCategory,
  onChangeTab,
  onSelectCategory,
  onOpenStory,
  onOpenWatch,
  onOpenFollowing,
  onOpenMarkets,
  onOpenMarketById,
  exchangeState,
  onSelectPredictionOutcome,
  onConfirmPrediction,
  requirePhoneVerification = false,
  onVerifyPhone,
  onNotify,
  currentUserId = null,
  currentUserName = null,
}) => {
  const copy = getDiscoveryCopy(locale);
  const videoManager = useFeedVideoManager();
  const [feed, setFeed] = useState<DiscoveryFeedResponse | null>(null);
  const [followedEntities, setFollowedEntities] = useState<DiscoveryEntity[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [inlineTopicsDismissed, setInlineTopicsDismissed] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && window.localStorage.getItem(TOPIC_PICKER_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [activeCommentsCluster, setActiveCommentsCluster] =
    useState<DiscoveryStoryCluster | null>(null);
  const [announcement, setAnnouncement] = useState('');

  // Keep Today focused cleanly on curated ("for_you") & chronological ("latest") views.
  const activeSortTab: 'for_you' | 'latest' = tab === 'latest' ? 'latest' : 'for_you';

  const loadFeed = async (targetTab: DiscoveryTab, cat: string) => {
    if (services.core.kind !== 'backend') {
      setLoading(false);
      setFeed({
        tab: targetTab,
        category: cat,
        total: 0,
        clusters: [],
        key_dates: [],
        latest_official_data: [],
        latest_watch_clips: [],
        community_highlights: [],
        follows_count: 0,
        followed_categories: [],
        ai_status: 'off',
        ranking_policy: 'neutral_freshness_follows_variety',
      });
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [feedData, followsData] = await Promise.all([
        fetchDiscoveryFeed(services.http, {
          tab: targetTab,
          category: cat === 'All' ? '' : cat,
          limit: 24,
        }),
        fetchDiscoveryFollows(services.http).catch(() => null),
      ]);
      setFeed(feedData);
      if (followsData) {
        setFollowedEntities(followsData.entities ?? []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load News feed');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadFeed(tab, selectedCategory);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [services, tab, selectedCategory]);

  const patchCluster = (
    clusterId: number,
    updater: (cluster: DiscoveryStoryCluster) => DiscoveryStoryCluster
  ) => {
    setFeed((prev) =>
      prev
        ? {
            ...prev,
            clusters: prev.clusters.map((c) => (c.id === clusterId ? updater(c) : c)),
          }
        : prev
    );
  };

  const handleToggleLike = async (clusterId: number) => {
    const current = feed?.clusters.find((c) => c.id === clusterId);
    if (!current) return;
    const prevLiked = Boolean(current.liked_by_me);
    const prevCount = current.likes_count ?? 0;
    patchCluster(clusterId, (c) => ({
      ...c,
      liked_by_me: !prevLiked,
      likes_count: Math.max(0, prevCount + (prevLiked ? -1 : 1)),
    }));
    try {
      const res = await toggleStoryLike(services.http, clusterId);
      patchCluster(clusterId, (c) => ({
        ...c,
        liked_by_me: res.liked_by_me,
        likes_count: res.likes_count,
      }));
    } catch {
      patchCluster(clusterId, (c) => ({
        ...c,
        liked_by_me: prevLiked,
        likes_count: prevCount,
      }));
    }
  };

  const handleToggleSave = async (clusterId: number) => {
    const current = feed?.clusters.find((c) => c.id === clusterId);
    if (!current) return;
    const prevSaved = Boolean(current.saved_by_me);
    const prevCount = current.saves_count ?? 0;
    patchCluster(clusterId, (c) => ({
      ...c,
      saved_by_me: !prevSaved,
      saves_count: Math.max(0, prevCount + (prevSaved ? -1 : 1)),
    }));
    try {
      const res = await toggleStorySave(services.http, clusterId);
      patchCluster(clusterId, (c) => ({
        ...c,
        saved_by_me: res.saved_by_me,
        saves_count: res.saves_count,
      }));
      onNotify?.(res.saved_by_me ? copy.saved : copy.save);
    } catch {
      patchCluster(clusterId, (c) => ({
        ...c,
        saved_by_me: prevSaved,
        saves_count: prevCount,
      }));
    }
  };

  const handleReportStory = async (clusterId: number, reason: string) => {
    await reportStory(services.http, clusterId, reason);
    onNotify?.(copy.reportSubmitted);
  };

  // Interleave community highlights capped strictly at <= 1 in 6 cards
  const feedItems = useMemo(() => {
    const clusters = feed?.clusters ?? [];
    const highlights = feed?.community_highlights ?? [];
    const combined: Array<
      | { kind: 'cluster'; cluster: DiscoveryStoryCluster }
      | { kind: 'community'; post: DiscoveryCommunityPost }
    > = [];
    let hIdx = 0;
    clusters.forEach((cluster, idx) => {
      combined.push({ kind: 'cluster', cluster });
      if ((idx + 1) % 6 === 0 && hIdx < highlights.length) {
        combined.push({ kind: 'community', post: highlights[hIdx] });
        hIdx += 1;
      }
    });
    return combined;
  }, [feed]);

  const handleSaveTopics = async (categories: string[]) => {
    try {
      await Promise.all(
        categories.map((cat) => addDiscoveryFollow(services.http, 'category', cat))
      );
      window.localStorage.setItem(TOPIC_PICKER_DISMISSED_KEY, '1');
    } catch {
      // Allow graceful dismissal even if offline
    }
    setInlineTopicsDismissed(true);
    setPickerOpen(false);
    await loadFeed(tab, selectedCategory);
  };

  const handleSkipTopics = () => {
    try {
      window.localStorage.setItem(TOPIC_PICKER_DISMISSED_KEY, '1');
    } catch {
      // ignore
    }
    setInlineTopicsDismissed(true);
    setPickerOpen(false);
  };

  const handleSwitchToMarkets = () => {
    setAnnouncement(copy.switchedTo(copy.markets));
    onOpenMarkets();
  };

  const dateLabel = useMemo(() => {
    try {
      return new Intl.DateTimeFormat(locale === 'fr' ? 'fr-FR' : 'en-US', {
        timeZone: 'Africa/Kigali',
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      }).format(new Date());
    } catch {
      return '';
    }
  }, [locale]);

  const interestsBtnLabel =
    locale === 'fr' ? 'Thèmes' : locale === 'rw' ? 'Ingingo' : 'Topics';

  return (
    <EdgeSafeSwipe
      enabled
      edgeExclusionPx={24}
      leftHintLabel={copy.markets}
      onSwipeLeft={handleSwitchToMarkets}
      className="mx-auto w-full max-w-[1280px] px-0 pb-28 pt-2 sm:px-2 md:pb-12 md:pt-0"
    >
      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>

      {/* Calm 3-column desktop editorial grid; single fast editorial stream on mobile */}
      <div
        data-testid="today-view"
        className="grid grid-cols-1 gap-6 lg:grid-cols-[204px_minmax(0,1fr)_288px]"
      >
        {/* Left rail: Desktop Categories & Followed entities */}
        <aside className="hidden lg:block">
          <div className="sticky top-20 space-y-6">
            <nav aria-label="Categories" className="space-y-0.5">
              <h2 className="mb-2 px-2.5 text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--muted)]">
                Categories
              </h2>
              {CATEGORY_OPTIONS.map((cat) => {
                const active = selectedCategory === cat;
                return (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => onSelectCategory(cat)}
                    className={`flex min-h-[38px] w-full items-center rounded-[8px] px-2.5 text-left text-sm transition-colors ${
                      active
                        ? 'bg-[var(--primary)]/10 font-bold text-[var(--primary)]'
                        : 'font-medium text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]'
                    }`}
                  >
                    {getCategoryLabel(cat, locale)}
                  </button>
                );
              })}
            </nav>

            <div>
              <div className="mb-2 flex items-center justify-between px-2.5">
                <h2 className="text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--muted)]">
                  {copy.following}
                </h2>
                <button
                  type="button"
                  onClick={onOpenFollowing}
                  className="text-[11px] font-semibold text-[var(--primary)] hover:underline"
                >
                  Edit
                </button>
              </div>
              {followedEntities.length === 0 ? (
                <p className="px-2.5 text-xs leading-relaxed text-[var(--muted)]">
                  Follow teams, institutions, or companies to personalize your feed.
                </p>
              ) : (
                <ul className="space-y-1">
                  {followedEntities.slice(0, 8).map((ent) => (
                    <li
                      key={ent.id}
                      className="flex items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-xs font-semibold text-[var(--text)]"
                    >
                      <Bookmark className="h-3 w-3 shrink-0 text-[var(--primary)]" />
                      <span className="truncate">
                        {pickLocalizedText(locale, ent.name_en, ent.name_fr, ent.name_rw)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </aside>

        {/* Center column: Compact editorial heading + visual feed stream */}
        <main className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] pb-2.5">
            <div className="flex min-w-0 items-baseline gap-2.5">
              <h1 className="text-[22px] font-extrabold tracking-[-0.025em] text-[var(--text)] sm:text-[26px]">
                {copy.today}
              </h1>
              {dateLabel && (
                <span className="truncate text-xs font-semibold text-[var(--muted)]">
                  {dateLabel}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5">
              <div
                className="inline-flex items-center rounded-full border border-[var(--line)] bg-[var(--field)] p-0.5"
                role="tablist"
                aria-label="News sort order"
              >
                {(
                  [
                    { id: 'for_you', label: copy.forYou },
                    { id: 'latest', label: copy.latest },
                  ] as const
                ).map((t) => {
                  const active = activeSortTab === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => onChangeTab(t.id)}
                      className={`min-h-[36px] rounded-full px-3 text-xs font-bold transition-colors ${
                        active
                          ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={videoManager.toggleDataSaver}
                aria-pressed={videoManager.dataSaver}
                aria-label={copy.dataSaver}
                title={copy.dataSaver}
                data-testid="today-data-saver-toggle"
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-2.5 text-xs font-semibold transition-colors ${
                  videoManager.dataSaver
                    ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                    : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]'
                }`}
              >
                <WifiOff className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{copy.dataSaver}</span>
              </button>

              <button
                type="button"
                onClick={() => setPickerOpen(true)}
                aria-label={copy.pickTopicsTitle}
                className="inline-flex min-h-[38px] items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)]"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{interestsBtnLabel}</span>
              </button>
            </div>
          </div>

          {feed && feed.follows_count === 0 && !inlineTopicsDismissed && (
            <div
              data-testid="today-inline-topics-card"
              className="mb-3 flex items-center justify-between gap-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5"
            >
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-[var(--text)]">
                  {copy.pickTopicsTitle}
                </p>
                <p className="truncate text-[11px] text-[var(--muted)]">{copy.pickTopicsBody}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPickerOpen(true)}
                  className="inline-flex min-h-[36px] items-center rounded-[8px] bg-[var(--primary)] px-3 text-xs font-bold text-[var(--on-primary)]"
                >
                  {interestsBtnLabel}
                </button>
                <button
                  type="button"
                  onClick={handleSkipTopics}
                  aria-label={copy.skipForNow}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--field)]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {loading ? (
            <div className="space-y-4">
              {[1, 2, 3].map((k) => (
                <div
                  key={k}
                  className="overflow-hidden rounded-[16px] border border-[var(--line)] bg-[var(--surface)]"
                >
                  <div className="flex items-center gap-3 px-4 py-3">
                    <div className="h-10 w-10 animate-pulse rounded-full bg-[var(--field)]" />
                    <div className="flex-1 space-y-1.5">
                      <div className="h-3.5 w-36 animate-pulse rounded bg-[var(--field)]" />
                      <div className="h-3 w-48 animate-pulse rounded bg-[var(--field)]" />
                    </div>
                  </div>
                  <div className="aspect-video w-full animate-pulse bg-[var(--field)]" />
                  <div className="space-y-2 p-4">
                    <div className="h-5 w-4/5 animate-pulse rounded bg-[var(--field)]" />
                    <div className="h-4 w-full animate-pulse rounded bg-[var(--field)]" />
                  </div>
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="rounded-[12px] border border-[var(--no)]/35 bg-[var(--surface)] p-5 text-sm text-[var(--no)]">
              {error}
            </div>
          ) : feedItems.length === 0 ? (
            <div
              className="rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-7 text-center"
              data-testid="today-empty-state"
            >
              <h2 className="text-base font-extrabold text-[var(--text)]">{copy.noStoriesTitle}</h2>
              <p className="mx-auto mt-2 max-w-md text-sm leading-relaxed text-[var(--muted)]">
                {copy.noStoriesBody}
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                <button
                  type="button"
                  onClick={handleSwitchToMarkets}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-[10px] bg-[var(--primary)] px-4 text-sm font-bold text-[var(--on-primary)]"
                >
                  <span>{copy.markets}</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenWatch()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-[10px] border border-[var(--line)] px-4 text-sm font-semibold text-[var(--text)] hover:bg-[var(--field)]"
                >
                  <Play className="h-4 w-4" />
                  <span>{copy.watch}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {feedItems.map((entry) => {
                if (entry.kind === 'community') {
                  const p = entry.post;
                  return (
                    <article
                      key={`community-${p.id}`}
                      className="rounded-[14px] border border-[var(--line)] bg-[var(--field)]/50 p-4"
                      data-testid="community-highlight-card"
                    >
                      <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.05em] text-[var(--muted)]">
                        <MessageSquare className="h-3.5 w-3.5" />
                        <span>{copy.communityBadge}</span>
                        <span aria-hidden="true">·</span>
                        <span className="normal-case font-medium">{p.author_name}</span>
                      </div>
                      <p className="mt-2 text-sm leading-relaxed text-[var(--text)]">{p.body}</p>
                    </article>
                  );
                }

                const cluster = entry.cluster;
                return (
                  <FeedItemCard
                    key={`cluster-${cluster.id}`}
                    cluster={cluster}
                    locale={locale}
                    activeVideoKey={videoManager.activeVideoKey}
                    onActivateVideo={videoManager.activateVideo}
                    dataSaver={videoManager.dataSaver}
                    onOpenStory={(id) => onOpenStory(Number(id))}
                    onOpenComments={(c) => setActiveCommentsCluster(c)}
                    onOpenWatch={onOpenWatch}
                    onToggleLike={handleToggleLike}
                    onToggleSave={handleToggleSave}
                    onReportStory={handleReportStory}
                    onConfirmPrediction={onConfirmPrediction}
                    exchangeState={exchangeState}
                    onSelectPredictionOutcome={onSelectPredictionOutcome}
                    onOpenMarket={(card) => {
                      const firstMarketId = card.options?.[0]?.market_id ?? card.target_id;
                      if (firstMarketId) onOpenMarketById(Number(firstMarketId));
                    }}
                    requirePhoneVerification={requirePhoneVerification}
                    onVerifyPhone={onVerifyPhone}
                  />
                );
              })}

              <p className="px-1 pt-1 text-[11px] text-[var(--muted)]">
                {copy.neutralRankingNote}
              </p>
            </div>
          )}
        </main>

        {/* Right rail: Quiet contextual blocks (max 3) */}
        <aside className="space-y-4">
          {/* 1. Key Dates */}
          <section className="rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-4">
            <h2 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.05em] text-[var(--muted)]">
              <Calendar className="h-3.5 w-3.5" />
              <span>{copy.keyDates}</span>
            </h2>
            {(feed?.key_dates ?? []).length === 0 ? (
              <p className="mt-2.5 text-xs text-[var(--muted)]">No upcoming deadlines.</p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {feed!.key_dates.slice(0, 4).map((kd) => (
                  <li key={kd.market_id}>
                    <button
                      type="button"
                      onClick={() => onOpenMarketById(kd.market_id)}
                      className="group block w-full text-left"
                    >
                      <div className="text-[11px] font-semibold text-[var(--primary)]">
                        {getCategoryLabel(kd.category, locale)} ·{' '}
                        {formatRelativeCat(kd.closes_at, locale) ||
                          new Date(kd.closes_at * 1000).toLocaleDateString('en-GB', {
                            timeZone: 'Africa/Kigali',
                            month: 'short',
                            day: 'numeric',
                          })}
                      </div>
                      <div className="mt-0.5 line-clamp-2 text-xs font-bold text-[var(--text)] group-hover:underline">
                        {pickLocalizedText(locale, kd.title_en, kd.title_fr, kd.title_rw)}
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* 2. Latest Official Data */}
          <section className="rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-4">
            <h2 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.05em] text-[var(--muted)]">
              <Database className="h-3.5 w-3.5" />
              <span>{copy.latestOfficialData}</span>
            </h2>
            {(feed?.latest_official_data ?? []).length === 0 ? (
              <p className="mt-2.5 text-xs text-[var(--muted)]">
                Verified NISR & BNR observations will appear here as sources run.
              </p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {feed!.latest_official_data.map((obs) => (
                  <li
                    key={obs.id}
                    className="border-b border-[var(--line)]/60 pb-2 last:border-0 last:pb-0"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="min-w-0 truncate text-xs font-bold text-[var(--text)]">
                        {obs.series_code}
                      </span>
                      <span className="shrink-0 whitespace-nowrap text-sm font-extrabold tabular-nums text-[var(--primary)]">
                        {obs.value_num !== null && obs.value_num !== undefined
                          ? `${obs.value_num}${obs.unit ? ` ${obs.unit}` : ''}`
                          : obs.value_text || '—'}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
                      <span className="min-w-0 truncate">
                        {obs.period} · {obs.attribution || copy.officialDataBadge}
                      </span>
                      {obs.source_url && /^https?:\/\//i.test(obs.source_url) && (
                        <a
                          href={obs.source_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex shrink-0 items-center gap-0.5 hover:text-[var(--primary)]"
                        >
                          <ExternalLink className="h-3 w-3" />
                        </a>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {/* 3. Latest Watch Clips */}
          <section className="rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.05em] text-[var(--muted)]">
                <Play className="h-3.5 w-3.5" />
                <span>{copy.latestWatchClips}</span>
              </h2>
              <button
                type="button"
                onClick={() => onOpenWatch()}
                className="text-[11px] font-bold text-[var(--primary)] hover:underline"
              >
                {copy.watch} →
              </button>
            </div>
            {(feed?.latest_watch_clips ?? []).length === 0 ? (
              <p className="mt-2.5 text-xs text-[var(--muted)]">{copy.noWatchTitle}.</p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {feed!.latest_watch_clips.map((clip) => (
                  <li key={clip.id}>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenWatch(String(clip.id), clip.youtube_video_id ?? undefined)
                      }
                      className="group flex w-full items-start gap-2.5 text-left"
                    >
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] bg-[var(--field)] text-[var(--primary)]">
                        <Play className="h-3.5 w-3.5 fill-current" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="line-clamp-2 block text-xs font-bold text-[var(--text)] group-hover:underline">
                          {clip.title}
                        </span>
                        <span className="mt-0.5 block text-[11px] text-[var(--muted)]">
                          {cleanPublisherLabel(clip.publisher_name, clip.item_type)}
                          {formatDurationSeconds(clip.duration_seconds)
                            ? ` · ${formatDurationSeconds(clip.duration_seconds)}`
                            : ''}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </aside>
      </div>

      <TopicPickerSheet
        open={pickerOpen}
        locale={locale}
        initialSelected={feed?.followed_categories ?? []}
        onSave={handleSaveTopics}
        onSkip={handleSkipTopics}
      />

      <CommentsBottomSheet
        open={Boolean(activeCommentsCluster)}
        cluster={activeCommentsCluster}
        services={services}
        locale={locale}
        currentUserId={currentUserId}
        currentUserName={currentUserName}
        onClose={() => setActiveCommentsCluster(null)}
        onOpenStory={(id) => onOpenStory(id)}
        onCommentCountChange={(clusterId, nextCount) => {
          patchCluster(clusterId, (c) => ({ ...c, comments_count: nextCount }));
        }}
        onNotify={onNotify}
      />
    </EdgeSafeSwipe>
  );
};
