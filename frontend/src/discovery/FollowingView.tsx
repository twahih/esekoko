import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Bookmark,
  Check,
  Search,
  SlidersHorizontal,
} from 'lucide-react';
import type { ExchangeServices } from '../api/services';
import { getCategoryLabel } from '../categoryConfig';
import type { Locale } from '../i18n';
import type { ExchangeState } from '../types';
import { CommentsBottomSheet } from './CommentsBottomSheet';
import { FeedItemCard } from './FeedItemCard';
import {
  addDiscoveryFollow,
  fetchDiscoveryEntities,
  fetchDiscoveryFeed,
  removeDiscoveryFollow,
  reportStory,
  toggleStoryLike,
  toggleStorySave,
} from './discoveryApi';
import { getDiscoveryCopy, pickLocalizedText } from './predictionMath';
import type {
  DiscoveryEntity,
  DiscoveryPredictionCard,
  DiscoveryPredictionOption,
  DiscoveryStoryCluster,
} from './types';
import { useFeedVideoManager } from './useFeedVideoManager';

export interface FollowingViewProps {
  services: ExchangeServices;
  locale: Locale;
  onBackToToday: () => void;
  onOpenStory: (storyId: number) => void;
  onOpenMarkets: () => void;
  onOpenMarketById?: (marketId: number) => void;
  onOpenWatch?: (itemId?: string, videoId?: string, startSeconds?: number) => void;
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

export const FollowingView: React.FC<FollowingViewProps> = ({
  services,
  locale,
  onBackToToday,
  onOpenStory,
  onOpenMarketById,
  onOpenWatch,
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
  const [activeTab, setActiveTab] = useState<'following' | 'saved'>('following');
  const [entities, setEntities] = useState<DiscoveryEntity[]>([]);
  const [categories, setCategories] = useState<Array<{ key: string; is_followed: boolean }>>([]);
  const [clusters, setClusters] = useState<DiscoveryStoryCluster[]>([]);
  const [query, setQuery] = useState('');
  const [manageOpen, setManageOpen] = useState(false);
  const [activeCommentsCluster, setActiveCommentsCluster] =
    useState<DiscoveryStoryCluster | null>(null);
  const [loadingFeed, setLoadingFeed] = useState(true);
  const [loadingDir, setLoadingDir] = useState(true);

  const loadDirectory = async (q: string) => {
    if (services.core.kind !== 'backend') {
      setLoadingDir(false);
      return;
    }
    setLoadingDir(true);
    try {
      const res = await fetchDiscoveryEntities(services.http, { q });
      setEntities(res.entities ?? []);
      setCategories(res.categories ?? []);
    } finally {
      setLoadingDir(false);
    }
  };

  const loadTabFeed = async (targetTab: 'following' | 'saved') => {
    if (services.core.kind !== 'backend') {
      setLoadingFeed(false);
      setClusters([]);
      return;
    }
    setLoadingFeed(true);
    try {
      const res = await fetchDiscoveryFeed(services.http, {
        tab: targetTab,
        limit: 24,
      });
      setClusters(res.clusters ?? []);
    } catch {
      setClusters([]);
    } finally {
      setLoadingFeed(false);
    }
  };

  useEffect(() => {
    void loadTabFeed(activeTab);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [services, activeTab]);

  useEffect(() => {
    void loadDirectory(query);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [services, query]);

  const followedTopics = useMemo(
    () => categories.filter((c) => c.is_followed),
    [categories]
  );
  const followedEntities = useMemo(
    () => entities.filter((e) => e.is_followed),
    [entities]
  );
  const totalFollowing = followedTopics.length + followedEntities.length;

  const toggleCategory = async (cat: string, currentlyFollowed: boolean) => {
    try {
      if (currentlyFollowed) {
        await removeDiscoveryFollow(services.http, 'category', cat);
      } else {
        await addDiscoveryFollow(services.http, 'category', cat);
      }
      setCategories((prev) =>
        prev.map((c) => (c.key === cat ? { ...c, is_followed: !currentlyFollowed } : c))
      );
      if (activeTab === 'following') {
        void loadTabFeed('following');
      }
    } catch {
      // ignore
    }
  };

  const toggleEntity = async (entityId: number, currentlyFollowed: boolean) => {
    try {
      if (currentlyFollowed) {
        await removeDiscoveryFollow(services.http, 'entity', String(entityId));
      } else {
        await addDiscoveryFollow(services.http, 'entity', String(entityId));
      }
      setEntities((prev) =>
        prev.map((e) => (e.id === entityId ? { ...e, is_followed: !currentlyFollowed } : e))
      );
      if (activeTab === 'following') {
        void loadTabFeed('following');
      }
    } catch {
      // ignore
    }
  };

  const patchCluster = (
    clusterId: number,
    updater: (cluster: DiscoveryStoryCluster) => DiscoveryStoryCluster
  ) => {
    setClusters((prev) => prev.map((c) => (c.id === clusterId ? updater(c) : c)));
  };

  const handleToggleLike = async (clusterId: number) => {
    const current = clusters.find((c) => c.id === clusterId);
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
    const current = clusters.find((c) => c.id === clusterId);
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
      if (activeTab === 'saved' && !res.saved_by_me) {
        setClusters((prev) => prev.filter((c) => c.id !== clusterId));
      } else {
        patchCluster(clusterId, (c) => ({
          ...c,
          saved_by_me: res.saved_by_me,
          saves_count: res.saves_count,
        }));
      }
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

  const manageLabel = manageOpen
    ? locale === 'fr'
      ? 'Terminer'
      : locale === 'rw'
        ? 'Byarangiye'
        : 'Done'
    : locale === 'fr'
      ? 'Gérer'
      : locale === 'rw'
        ? 'Tunganya'
        : 'Manage';

  const shouldShowDirectory =
    activeTab === 'following' && (manageOpen || (!loadingDir && totalFollowing === 0));

  return (
    <div
      className="mx-auto w-full max-w-3xl overflow-x-clip px-0 pb-28 pt-2 sm:px-2 md:pb-12 md:pt-0"
      data-testid="following-view"
    >
      {/* Header with Following / Saved sub-tabs */}
      <div className="mb-4 border-b border-[var(--line)] pb-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <h1 className="hidden text-[26px] font-extrabold tracking-[-0.025em] text-[var(--text)] md:block">
              {activeTab === 'saved' ? copy.savedTab : copy.following}
            </h1>
            {activeTab === 'following' && (
              <p className="text-xs font-medium text-[var(--muted)]">
                {totalFollowing > 0
                  ? `${followedTopics.length} ${locale === 'fr' ? 'sujets' : locale === 'rw' ? 'ingingo' : 'topics'} · ${followedEntities.length} ${locale === 'fr' ? 'sources' : locale === 'rw' ? 'amakipe n’ibigo' : 'sources'}`
                  : locale === 'fr'
                    ? 'Suivez des sujets, personnes et équipes'
                    : locale === 'rw'
                      ? 'Kurikira ingingo, abantu n’ibigo'
                      : 'Follow topics, people, teams & publishers'}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            <div
              className="inline-flex items-center rounded-full border border-[var(--line)] bg-[var(--field)] p-0.5"
              role="tablist"
              aria-label={copy.following}
            >
              {(
                [
                  { id: 'following', label: copy.following },
                  { id: 'saved', label: copy.savedTab },
                ] as const
              ).map((t) => {
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`following-tab-${t.id}`}
                    onClick={() => setActiveTab(t.id)}
                    className={`min-h-[36px] rounded-full px-3.5 text-xs font-bold transition-colors ${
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

            {activeTab === 'following' && (
              <button
                type="button"
                onClick={() => setManageOpen((o) => !o)}
                className={`inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold transition-colors ${
                  manageOpen
                    ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]'
                    : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--field)]'
                }`}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                <span>{manageLabel}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Compact followed quick-strip */}
      {activeTab === 'following' && totalFollowing > 0 && !shouldShowDirectory && (
        <div
          data-swipe-ignore="true"
          className="mb-4 flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar"
        >
          {followedTopics.map((c) => (
            <span
              key={`ft-${c.key}`}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full bg-[var(--primary)]/12 px-3 text-xs font-bold text-[var(--primary)]"
            >
              <Check className="h-3 w-3" />
              <span>{getCategoryLabel(c.key, locale)}</span>
            </span>
          ))}
          {followedEntities.map((e) => (
            <span
              key={`fe-${e.id}`}
              className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-semibold text-[var(--text)]"
            >
              <Bookmark className="h-3 w-3 text-[var(--primary)]" fill="currentColor" />
              <span>{pickLocalizedText(locale, e.name_en, e.name_fr, e.name_rw)}</span>
            </span>
          ))}
        </div>
      )}

      {/* Topics & Sources Manager */}
      {shouldShowDirectory && (
        <div className="mb-6 space-y-4">
          <section className="overflow-hidden rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-4">
            <h2 className="text-xs font-extrabold uppercase tracking-[0.05em] text-[var(--muted)]">
              {locale === 'fr' ? 'Sujets' : locale === 'rw' ? 'Ingingo' : 'Topics'}
            </h2>
            <div className="mt-3 flex flex-wrap gap-2">
              {categories.map((cat) => (
                <button
                  key={cat.key}
                  type="button"
                  onClick={() => void toggleCategory(cat.key, cat.is_followed)}
                  className={`inline-flex min-h-[40px] items-center gap-1.5 rounded-full border px-3.5 text-xs font-bold transition-colors ${
                    cat.is_followed
                      ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                      : 'border-[var(--line)] bg-[var(--field)] text-[var(--text)] hover:border-[var(--primary)]/40'
                  }`}
                >
                  {cat.is_followed && <Check className="h-3.5 w-3.5" />}
                  <span>{getCategoryLabel(cat.key, locale)}</span>
                </button>
              ))}
            </div>
          </section>

          <section className="overflow-hidden rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <h2 className="text-xs font-extrabold uppercase tracking-[0.05em] text-[var(--muted)]">
                {locale === 'fr'
                  ? 'Équipes, institutions & entreprises'
                  : locale === 'rw'
                    ? 'Amakipe, ibigo n’amasosiyete'
                    : 'Teams, Institutions & Companies'}
              </h2>
              <div className="relative w-full sm:w-60">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search entities…"
                  className="h-10 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] pl-8 pr-3 text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:border-[var(--primary)] focus:outline-none sm:text-xs"
                />
              </div>
            </div>

            {loadingDir ? (
              <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {[1, 2, 3, 4].map((k) => (
                  <div key={k} className="h-14 animate-pulse rounded-[10px] bg-[var(--field)]" />
                ))}
              </div>
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-2">
                {entities.map((ent) => (
                  <div
                    key={ent.id}
                    className="flex min-w-0 items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--field)]/45 px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-bold text-[var(--text)]">
                        {pickLocalizedText(locale, ent.name_en, ent.name_fr, ent.name_rw)}
                      </div>
                      <div className="truncate text-[11px] text-[var(--muted)]">
                        {ent.entity_type} · {getCategoryLabel(ent.category, locale)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void toggleEntity(ent.id, ent.is_followed)}
                      className={`inline-flex min-h-[38px] shrink-0 items-center gap-1 rounded-[8px] border px-3 text-xs font-bold transition-colors ${
                        ent.is_followed
                          ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                          : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--primary)]/50'
                      }`}
                    >
                      <Bookmark
                        className="h-3 w-3"
                        fill={ent.is_followed ? 'currentColor' : 'none'}
                      />
                      <span>{ent.is_followed ? copy.followingLabel : copy.follow}</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {/* Following or Saved Feed Stream */}
      <section aria-label={activeTab === 'saved' ? copy.savedTab : copy.following}>
        {loadingFeed ? (
          <div className="space-y-4">
            {[1, 2, 3].map((k) => (
              <div
                key={k}
                className="h-36 animate-pulse rounded-[16px] border border-[var(--line)] bg-[var(--surface)]"
              />
            ))}
          </div>
        ) : clusters.length === 0 ? (
          <div
            className="rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-6 text-center"
            data-testid={activeTab === 'saved' ? 'saved-empty-feed' : 'following-empty-feed'}
          >
            <h2 className="text-base font-extrabold text-[var(--text)]">
              {activeTab === 'saved'
                ? copy.savedEmptyTitle
                : totalFollowing === 0
                  ? locale === 'fr'
                    ? 'Personnalisez votre fil Abonnements'
                    : locale === 'rw'
                      ? 'Hitamo ibyo ukurikira'
                      : 'Build your Following feed'
                  : copy.noStoriesTitle}
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-[var(--muted)]">
              {activeTab === 'saved'
                ? copy.savedEmptyBody
                : totalFollowing === 0
                  ? locale === 'fr'
                    ? 'Sélectionnez des sujets ou sources ci-dessus pour suivre leurs dernières publications.'
                    : locale === 'rw'
                      ? 'Hitamo ingingo cyangwa amasoko hejuru kugira ngo ubone inkuru zayo hano.'
                      : 'Pick topics, teams, institutions, or companies above to see stories tailored to what you follow.'
                  : locale === 'fr'
                    ? 'Aucun nouvel article correspondant à vos abonnements pour le moment.'
                    : locale === 'rw'
                      ? 'Nta nkuru nshya zijyanye n’ibyo ukurikira ubu.'
                      : 'No published stories match your followed topics and sources yet.'}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {activeTab === 'following' && !manageOpen && totalFollowing > 0 && (
                <button
                  type="button"
                  onClick={() => setManageOpen(true)}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] border border-[var(--line)] px-4 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  <span>{manageLabel}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onBackToToday}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[10px] bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)]"
              >
                <span>{copy.backToToday}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {clusters.map((cluster) => (
              <FeedItemCard
                key={`${activeTab}-${cluster.id}`}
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
                onOpenMarket={
                  onOpenMarketById
                    ? (card) => {
                        const firstMarketId = card.options?.[0]?.market_id ?? card.target_id;
                        if (firstMarketId) onOpenMarketById(Number(firstMarketId));
                      }
                    : undefined
                }
                requirePhoneVerification={requirePhoneVerification}
                onVerifyPhone={onVerifyPhone}
              />
            ))}
          </div>
        )}
      </section>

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
    </div>
  );
};
