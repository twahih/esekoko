import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Database,
  ExternalLink,
  Flag,
  Heart,
  Landmark,
  MessageCircle,
  MessageSquare,
  Newspaper,
  Share2,
} from 'lucide-react';
import type { ExchangeServices } from '../api/services';
import { getCategoryLabel } from '../categoryConfig';
import { useScrollChrome } from '../components/mobile/MobileScrollChrome';
import type { Locale } from '../i18n';
import type { ExchangeState } from '../types';
import { SwipeableCardCarousel } from './ClusterArticlesCarousel';
import { CommentsBottomSheet } from './CommentsBottomSheet';
import {
  addDiscoveryFollow,
  fetchDiscoveryStory,
  removeDiscoveryFollow,
  reportStory,
  toggleStoryLike,
  toggleStorySave,
} from './discoveryApi';
import {
  formatCleanAttribution,
  resolveClusterImageSrc,
  resolveClusterLogoSrc,
  resolveContentImageSrc,
  resolveSourceLogoSrc,
} from './mediaUrl';
import { PredictionCard } from './PredictionCard';
import {
  cleanPublisherLabel,
  formatFullRelativeTime,
  formatLanguageLabel,
  formatRelativeCat,
  getDiscoveryCopy,
  getPublisherInitials,
  isPredictionCardRenderable,
  pickLocalizedText,
} from './predictionMath';
import { SourceLogo } from './SourceLogo';
import type {
  DiscoveryPredictionCard,
  DiscoveryPredictionOption,
  DiscoveryStoryCluster,
} from './types';
import { YouTubeEmbedPlayer } from './YouTubeEmbedPlayer';

export function formatSourceAttribution(
  publisherName: string,
  attributionText?: string | null,
  itemType?: string
): string {
  return formatCleanAttribution(publisherName, attributionText, itemType);
}

export interface StoryDetailViewProps {
  services: ExchangeServices;
  storyId: string | number;
  locale: Locale;
  currentUserId?: number | null;
  currentUserName?: string | null;
  requirePhoneVerification?: boolean;
  onVerifyPhone?: () => void;
  onBack: () => void;
  onOpenMarket: (card: DiscoveryPredictionCard) => void;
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
  onNotify?: (msg: string) => void;
}

export const StoryDetailView: React.FC<StoryDetailViewProps> = ({
  services,
  storyId,
  locale,
  currentUserId = null,
  currentUserName = null,
  requirePhoneVerification = false,
  onVerifyPhone,
  onBack,
  onOpenMarket,
  onOpenWatch,
  exchangeState,
  onSelectPredictionOutcome,
  onConfirmPrediction,
  onNotify,
}) => {
  const copy = getDiscoveryCopy(locale);
  const { pushFocusedDetail } = useScrollChrome();
  const [story, setStory] = useState<DiscoveryStoryCluster | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [shareFeedback, setShareFeedback] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [reportDone, setReportDone] = useState(false);
  const [reportBusy, setReportBusy] = useState(false);

  const [commentsOpen, setCommentsOpen] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  useEffect(() => pushFocusedDetail(), [pushFocusedDetail]);

  const markImageFailed = (key: string) => {
    setFailedImages((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  const reloadStory = useCallback(async () => {
    try {
      const data = await fetchDiscoveryStory(services.http, storyId);
      setStory(data);
    } catch {
      // keep existing story view on silent refresh
    }
  }, [services, storyId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setFailedImages({});
    setCommentsOpen(false);
    fetchDiscoveryStory(services.http, storyId)
      .then((data) => {
        if (active) setStory(data);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Story not available');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [services, storyId]);

  const toggleEntityFollow = async (entityId: number, currentlyFollowed: boolean) => {
    if (!story) return;
    try {
      if (currentlyFollowed) {
        await removeDiscoveryFollow(services.http, 'entity', String(entityId));
      } else {
        await addDiscoveryFollow(services.http, 'entity', String(entityId));
      }
      setStory({
        ...story,
        entities: story.entities.map((e) =>
          e.id === entityId ? { ...e, is_followed: !currentlyFollowed } : e
        ),
      });
    } catch {
      // ignore transient error
    }
  };

  const handleToggleLike = async () => {
    if (!story) return;
    const prevLiked = Boolean(story.liked_by_me);
    const prevCount = story.likes_count ?? 0;
    setStory({
      ...story,
      liked_by_me: !prevLiked,
      likes_count: Math.max(0, prevCount + (prevLiked ? -1 : 1)),
    });
    try {
      const res = await toggleStoryLike(services.http, story.id);
      setStory((prev) =>
        prev
          ? { ...prev, liked_by_me: res.liked_by_me, likes_count: res.likes_count }
          : prev
      );
    } catch {
      setStory((prev) =>
        prev ? { ...prev, liked_by_me: prevLiked, likes_count: prevCount } : prev
      );
    }
  };

  const handleToggleSave = async () => {
    if (!story) return;
    const prevSaved = Boolean(story.saved_by_me);
    const prevCount = story.saves_count ?? 0;
    setStory({
      ...story,
      saved_by_me: !prevSaved,
      saves_count: Math.max(0, prevCount + (prevSaved ? -1 : 1)),
    });
    try {
      const res = await toggleStorySave(services.http, story.id);
      setStory((prev) =>
        prev
          ? { ...prev, saved_by_me: res.saved_by_me, saves_count: res.saves_count }
          : prev
      );
      onNotify?.(res.saved_by_me ? copy.saved : copy.save);
    } catch {
      setStory((prev) =>
        prev ? { ...prev, saved_by_me: prevSaved, saves_count: prevCount } : prev
      );
    }
  };

  const handleShare = async () => {
    if (!story) return;
    const title = pickLocalizedText(locale, story.title_en, story.title_fr, story.title_rw);
    const url =
      typeof window !== 'undefined'
        ? `${window.location.origin}/story/${encodeURIComponent(String(story.id))}`
        : '';
    try {
      if (navigator.share) {
        await navigator.share({ title, url });
      } else if (navigator.clipboard?.writeText && url) {
        await navigator.clipboard.writeText(url);
      }
    } catch {
      // cancelled or unsupported
    }
    setShareFeedback(true);
    onNotify?.(copy.copiedLink);
    window.setTimeout(() => setShareFeedback(false), 1800);
  };

  const handleStoryReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!story || reportReason.trim().length < 3) return;
    setReportBusy(true);
    try {
      await reportStory(services.http, story.id, reportReason.trim());
      setReportDone(true);
      setReportOpen(false);
      setReportReason('');
      onNotify?.(copy.reportSubmitted);
    } finally {
      setReportBusy(false);
    }
  };

  const handleCommentCountChange = useCallback((cid: number, nextCount: number) => {
    setStory((prev) =>
      prev && prev.id === cid ? { ...prev, comments_count: nextCount } : prev
    );
  }, []);

  const handleCloseComments = useCallback(() => {
    setCommentsOpen(false);
    if (services.core.kind === 'backend') {
      void reloadStory();
    }
  }, [services.core.kind, reloadStory]);

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-6">
        <div className="h-8 w-32 animate-pulse rounded bg-[var(--field)]" />
        <div className="mt-4 h-12 animate-pulse rounded bg-[var(--field)]" />
        <div className="mt-4 h-56 animate-pulse rounded-[14px] bg-[var(--surface)]" />
      </div>
    );
  }

  if (error || !story) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10 text-center">
        <p className="text-sm font-semibold text-[var(--muted)]">{error || 'Story not found.'}</p>
        <button
          type="button"
          onClick={onBack}
          className="mt-4 inline-flex min-h-[44px] items-center gap-2 rounded-[10px] border border-[var(--line)] px-4 text-sm font-semibold text-[var(--text)]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>{copy.back}</span>
        </button>
      </div>
    );
  }

  const xItems = story.items.filter((i) => i.item_type === 'x_post');
  const heroItems = story.items.filter((i) => i.item_type !== 'x_post');
  const hasMultipleHeroSlides = heroItems.length > 1;
  const heroLeadItem = heroItems[0] ?? story.items?.[0];
  const youtubeItems = story.items.filter((i) => i.item_type === 'youtube_video' && i.youtube_video_id);
  const singleSourceItem = heroItems.length === 1 ? heroItems[0] : null;
  const publisherName = cleanPublisherLabel(
    heroLeadItem?.publisher_name || story.publishers?.[0] || copy.publisherFallback,
    heroLeadItem?.item_type
  );
  const publisherLogoUrl = resolveClusterLogoSrc(story);
  const heroImageUrl = resolveClusterImageSrc(story);
  const relativeFull = formatFullRelativeTime(story.published_at, locale);
  const langLabel = formatLanguageLabel(heroLeadItem?.language || locale, locale);
  const leadIsVideo = heroLeadItem?.item_type === 'youtube_video' && Boolean(heroLeadItem?.youtube_video_id);
  const hasAnyVideo = youtubeItems.length > 0;

  const title = pickLocalizedText(locale, story.title_en, story.title_fr, story.title_rw);
  const summary = pickLocalizedText(locale, story.summary_en, story.summary_fr, story.summary_rw);
  const visiblePredictionCards = story.sensitive_blocked
    ? []
    : story.prediction_cards.filter((c) => isPredictionCardRenderable(c));

  const likesCount = story.likes_count ?? 0;
  const commentsCount = story.comments_count ?? story.community_posts.length;

  const renderPlaceholderBanner = (params: {
    name: string;
    logoUrl: string | null;
    sourceId?: number | null;
    official: boolean;
    subtitle: string;
    testId?: string;
    aspectClass?: string;
  }) => (
    <div
      data-testid={params.testId}
      className={`relative flex ${params.aspectClass || 'aspect-video'} w-full flex-col items-center justify-center gap-2.5 overflow-hidden rounded-[14px] ring-1 ring-inset ring-[var(--line)] bg-gradient-to-br from-[#0d3b2d] to-[#071f18] px-6 text-center`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.6) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.6) 1px, transparent 1px)',
          backgroundSize: '28px 28px',
        }}
      />
      <div className="relative z-10 flex h-12 w-12 items-center justify-center rounded-[14px] border border-white/15 bg-white/10">
        {params.logoUrl ? (
          <SourceLogo
            name={params.name}
            logoUrl={params.logoUrl}
            sourceId={params.sourceId}
            size="md"
          />
        ) : params.official ? (
          <Landmark className="h-6 w-6 text-[#2EE6A6]" />
        ) : (
          <Newspaper className="h-6 w-6 text-[#2EE6A6]" />
        )}
      </div>
      <div className="relative z-10 space-y-0.5">
        <p className="text-[13px] font-extrabold text-white">{params.name}</p>
        <p className="text-[11px] font-medium text-white/65">{params.subtitle}</p>
      </div>
    </div>
  );

  const leadSafeUrl =
    heroLeadItem?.canonical_url && /^https?:\/\//i.test(heroLeadItem.canonical_url)
      ? heroLeadItem.canonical_url
      : null;

  const heroSubline = [
    ...(hasAnyVideo ? ['YouTube'] : []),
    getCategoryLabel(story.category, locale),
    ...(relativeFull ? [relativeFull] : []),
    langLabel,
    ...(hasMultipleHeroSlides
      ? [
          locale === 'fr'
            ? `${heroItems.length} sources`
            : locale === 'rw'
              ? `amasoko ${heroItems.length}`
              : `${heroItems.length} sources`,
        ]
      : []),
  ].join(' · ');

  const leadHeroSlide = (
    <div>
      {/* Publisher logo header */}
      <header className="flex h-[68px] items-center gap-3">
        <SourceLogo
          name={publisherName}
          logoUrl={publisherLogoUrl}
          sourceId={heroLeadItem?.data_source_id}
          size="lg"
        />
        <div className="min-w-0">
          <p className="truncate text-[15px] font-extrabold text-[var(--text)]">{publisherName}</p>
          <p className="truncate text-xs text-[var(--muted)]">{heroSubline}</p>
        </div>
      </header>

      {/* Media frame directly below header so swipe overlay aligns cleanly on every width */}
      {leadIsVideo && heroLeadItem ? (
        <div className="overflow-hidden rounded-[14px] bg-black ring-1 ring-inset ring-[var(--line)]">
          <YouTubeEmbedPlayer
            videoId={heroLeadItem.youtube_video_id}
            title={heroLeadItem.title}
            channelName={publisherName}
            canonicalUrl={heroLeadItem.canonical_url}
            durationSeconds={heroLeadItem.duration_seconds}
            thumbnailUrl={heroLeadItem.thumbnail_proxy_url || heroLeadItem.thumbnail_url}
            locale={locale}
            embeddable={heroLeadItem.embeddable !== false}
            autoEmbed
            onWatchInFull={
              onOpenWatch
                ? (sec) =>
                    onOpenWatch(
                      String(heroLeadItem.id),
                      heroLeadItem.youtube_video_id ?? undefined,
                      sec > 0 ? sec : undefined
                    )
                : undefined
            }
          />
        </div>
      ) : heroImageUrl && !failedImages[`lead-${story.id}`] ? (
        <div className="overflow-hidden rounded-[14px] bg-[var(--field)] ring-1 ring-inset ring-[var(--line)]">
          <img
            src={heroImageUrl}
            alt={title}
            loading="eager"
            referrerPolicy="no-referrer"
            onError={() => markImageFailed(`lead-${story.id}`)}
            className="aspect-video w-full object-cover"
          />
        </div>
      ) : (
        renderPlaceholderBanner({
          name: publisherName,
          logoUrl: publisherLogoUrl,
          sourceId: heroLeadItem?.data_source_id,
          official: heroLeadItem?.item_type === 'official_data',
          subtitle: getCategoryLabel(story.category, locale),
          testId: 'detail-editorial-placeholder',
        })
      )}

      <h1 className="mt-4 text-[26px] font-extrabold leading-tight tracking-[-0.03em] text-[var(--text)] sm:text-[30px]">
        {title}
      </h1>

      {summary && (
        <p className="mt-3 text-[16px] leading-relaxed text-[var(--text)]/90">{summary}</p>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5">
        {story.summary_origin === 'ai_assisted' && (
          <p className="text-xs font-semibold text-[var(--primary)]">
            {copy.aiAssistedBadge}
          </p>
        )}
        {leadSafeUrl && (
          <a
            href={leadSafeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[36px] items-center gap-1 text-xs font-bold text-[var(--primary)] hover:underline"
          >
            <span>{copy.readSource}</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>
    </div>
  );

  const renderHeroSourceSlide = (item: DiscoveryStoryCluster['items'][number]) => {
    const itemPublisher = cleanPublisherLabel(
      item.publisher_name || copy.publisherFallback,
      item.item_type
    );
    const itemLogoUrl = resolveSourceLogoSrc(item.source_logo_url, item.data_source_id);
    const itemImgUrl = resolveContentImageSrc(item);
    const itemImgKey = `detail-item-${item.id}`;
    const itemRel = formatFullRelativeTime(item.published_at, locale);
    const itemLang = formatLanguageLabel(item.language || locale, locale);
    const itemIsVideo = item.item_type === 'youtube_video' && Boolean(item.youtube_video_id);
    const safeUrl =
      item.canonical_url && /^https?:\/\//i.test(item.canonical_url) ? item.canonical_url : null;
    const itemSubline = [
      ...(itemIsVideo ? ['YouTube'] : []),
      getCategoryLabel(story.category, locale),
      ...(itemRel ? [itemRel] : []),
      itemLang,
    ].join(' · ');

    return (
      <div>
        <header className="flex h-[68px] items-center gap-3">
          <SourceLogo
            name={itemPublisher}
            logoUrl={itemLogoUrl}
            sourceId={item.data_source_id}
            size="lg"
          />
          <div className="min-w-0">
            <p className="truncate text-[15px] font-extrabold text-[var(--text)]">{itemPublisher}</p>
            <p className="truncate text-xs text-[var(--muted)]">{itemSubline}</p>
          </div>
        </header>

        {itemIsVideo ? (
          <div className="overflow-hidden rounded-[14px] bg-black ring-1 ring-inset ring-[var(--line)]">
            <YouTubeEmbedPlayer
              videoId={item.youtube_video_id}
              title={item.title}
              channelName={itemPublisher}
              canonicalUrl={item.canonical_url}
              durationSeconds={item.duration_seconds}
              thumbnailUrl={item.thumbnail_proxy_url || item.thumbnail_url}
              locale={locale}
              embeddable={item.embeddable !== false}
              autoEmbed
              onWatchInFull={
                onOpenWatch
                  ? (sec) =>
                      onOpenWatch(
                        String(item.id),
                        item.youtube_video_id ?? undefined,
                        sec > 0 ? sec : undefined
                      )
                  : undefined
              }
            />
          </div>
        ) : itemImgUrl && !failedImages[itemImgKey] ? (
          <div className="overflow-hidden rounded-[14px] bg-[var(--field)] ring-1 ring-inset ring-[var(--line)]">
            <img
              src={itemImgUrl}
              alt={item.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => markImageFailed(itemImgKey)}
              className="aspect-video w-full object-cover"
            />
          </div>
        ) : (
          renderPlaceholderBanner({
            name: itemPublisher,
            logoUrl: itemLogoUrl,
            sourceId: item.data_source_id,
            official: item.item_type === 'official_data',
            subtitle:
              item.item_type === 'official_data'
                ? copy.officialDataBadge
                : getCategoryLabel(story.category, locale),
          })
        )}

        <h2 className="mt-4 text-[24px] font-extrabold leading-tight tracking-[-0.03em] text-[var(--text)] sm:text-[28px]">
          {item.title}
        </h2>

        {item.excerpt && (
          <p className="mt-3 text-[16px] leading-relaxed text-[var(--text)]/90">{item.excerpt}</p>
        )}

        {safeUrl && (
          <a
            href={safeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-2.5 inline-flex min-h-[36px] items-center gap-1 text-xs font-bold text-[var(--primary)] hover:underline"
          >
            <span>{copy.readSource}</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>
    );
  };

  return (
    <article
      className="mx-auto w-full max-w-3xl px-0 pb-16 pt-0 sm:px-2 md:pb-12"
      data-testid="story-detail-view"
    >
      <div className="sticky top-0 z-20 -mx-4 mb-4 flex items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--bg)]/95 px-4 py-2 backdrop-blur-md md:static md:mx-0 md:border-0 md:bg-transparent md:px-0 md:py-0 md:backdrop-blur-none">
        <button
          type="button"
          onClick={onBack}
          data-testid="story-back-btn"
          className="inline-flex min-h-[44px] items-center gap-1.5 text-sm font-bold text-[var(--muted)] hover:text-[var(--text)]"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>{copy.back}</span>
        </button>

        {visiblePredictionCards.length > 0 && (
          <button
            type="button"
            onClick={() => onOpenMarket(visiblePredictionCards[0])}
            className="inline-flex min-h-[40px] items-center text-xs font-bold text-[var(--primary)] hover:underline"
          >
            {copy.marketLinked}
          </button>
        )}
      </div>

      {/* Whole-card swipeable hero when multiple attributed sources share the cluster */}
      {hasMultipleHeroSlides ? (
        <SwipeableCardCarousel
          slides={[leadHeroSlide, ...heroItems.slice(1).map((it) => renderHeroSourceSlide(it))]}
          slideKeys={[heroLeadItem?.id ?? `lead-${story.id}`, ...heroItems.slice(1).map((it) => it.id)]}
          locale={locale}
          testId="story-hero-carousel"
          resetKey={story.id}
          mediaOverlayTopClass="top-[68px]"
          mediaOverlayClassName="rounded-[14px]"
          dotsClassName="pt-3.5 pb-1"
          trackClassName="items-start"
        />
      ) : (
        <>
          <header className="flex items-center gap-3">
            <SourceLogo
              name={publisherName}
              logoUrl={publisherLogoUrl}
              sourceId={heroLeadItem?.data_source_id}
              size="lg"
            />
            <div className="min-w-0">
              <p className="truncate text-[15px] font-extrabold text-[var(--text)]">{publisherName}</p>
              <p className="truncate text-xs text-[var(--muted)]">{heroSubline}</p>
            </div>
          </header>

          <h1 className="mt-4 text-[26px] font-extrabold leading-tight tracking-[-0.03em] text-[var(--text)] sm:text-[30px]">
            {title}
          </h1>

          {summary && (
            <p className="mt-3 text-[16px] leading-relaxed text-[var(--text)]/90">{summary}</p>
          )}

          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5">
            {story.summary_origin === 'ai_assisted' && (
              <p className="text-xs font-semibold text-[var(--primary)]">
                {copy.aiAssistedBadge}
              </p>
            )}
            {singleSourceItem?.canonical_url &&
              /^https?:\/\//i.test(singleSourceItem.canonical_url) &&
              singleSourceItem.item_type !== 'youtube_video' && (
                <a
                  href={singleSourceItem.canonical_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex min-h-[36px] items-center gap-1 text-xs font-bold text-[var(--primary)] hover:underline"
                >
                  <span>{copy.readSource}</span>
                  <ExternalLink className="h-3 w-3" />
                </a>
              )}
          </div>

          {youtubeItems.length === 0 && (
            heroImageUrl && !failedImages[`lead-${story.id}`] ? (
              <div className="mt-5 overflow-hidden rounded-[14px] bg-[var(--field)] ring-1 ring-inset ring-[var(--line)]">
                <img
                  src={heroImageUrl}
                  alt={title}
                  loading="eager"
                  referrerPolicy="no-referrer"
                  onError={() => markImageFailed(`lead-${story.id}`)}
                  className="aspect-video w-full object-cover"
                />
              </div>
            ) : (
              <div className="mt-5">
                {renderPlaceholderBanner({
                  name: publisherName,
                  logoUrl: publisherLogoUrl,
                  sourceId: heroLeadItem?.data_source_id,
                  official: heroLeadItem?.item_type === 'official_data',
                  subtitle: getCategoryLabel(story.category, locale),
                  testId: 'detail-editorial-placeholder',
                  aspectClass: 'aspect-[16/7]',
                })}
              </div>
            )
          )}
        </>
      )}

      {/* Action Bar: Like, Comment, Save, Share, Report */}
      <div className="mt-4 flex flex-wrap items-center gap-1 border-y border-[var(--line)] py-1">
        <button
          type="button"
          onClick={() => void handleToggleLike()}
          aria-pressed={Boolean(story.liked_by_me)}
          data-testid="detail-like-btn"
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] px-3 text-xs font-bold hover:bg-[var(--field)] ${
            story.liked_by_me ? 'text-[var(--primary)]' : 'text-[var(--text)]'
          }`}
        >
          <Heart className={`h-4 w-4 ${story.liked_by_me ? 'fill-current' : ''}`} />
          <span>{story.liked_by_me ? copy.liked : copy.like}</span>
          {likesCount > 0 && <span className="tabular-nums text-[var(--muted)]">{likesCount}</span>}
        </button>

        <button
          type="button"
          onClick={() => setCommentsOpen(true)}
          data-testid="detail-comments-btn"
          aria-expanded={commentsOpen}
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] px-3 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)] active:scale-[0.98]"
        >
          <MessageCircle className="h-4 w-4" />
          <span>{copy.comments}</span>
          {commentsCount > 0 && (
            <span className="tabular-nums text-[var(--muted)]">{commentsCount}</span>
          )}
        </button>

        <button
          type="button"
          onClick={() => void handleToggleSave()}
          aria-pressed={Boolean(story.saved_by_me)}
          data-testid="detail-save-btn"
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] px-3 text-xs font-bold hover:bg-[var(--field)] ${
            story.saved_by_me ? 'text-[var(--primary)]' : 'text-[var(--text)]'
          }`}
        >
          <Bookmark className={`h-4 w-4 ${story.saved_by_me ? 'fill-current' : ''}`} />
          <span>{story.saved_by_me ? copy.saved : copy.save}</span>
        </button>

        <button
          type="button"
          onClick={() => void handleShare()}
          data-testid="detail-share-btn"
          className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] px-3 text-xs font-bold hover:bg-[var(--field)] ${
            shareFeedback ? 'text-[var(--primary)]' : 'text-[var(--text)]'
          }`}
        >
          <Share2 className="h-4 w-4" />
          <span>{shareFeedback ? copy.copiedLink : copy.share}</span>
        </button>

        <button
          type="button"
          onClick={() => setReportOpen((o) => !o)}
          data-testid="detail-report-btn"
          className="ml-auto inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] px-3 text-xs font-semibold text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
        >
          <Flag className="h-3.5 w-3.5" />
          <span>{copy.report}</span>
        </button>
      </div>

      {reportDone && (
        <p className="mt-2.5 text-xs font-semibold text-[var(--primary)]">
          {copy.reportSubmitted}
        </p>
      )}

      {reportOpen && (
        <form
          onSubmit={(e) => void handleStoryReport(e)}
          className="mt-3 space-y-2 rounded-[12px] border border-[var(--line)] bg-[var(--field)] p-3"
        >
          <textarea
            value={reportReason}
            onChange={(e) => setReportReason(e.target.value)}
            rows={2}
            minLength={3}
            maxLength={400}
            placeholder={copy.reportReasonPlaceholder}
            className="w-full rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:border-[var(--primary)] focus:outline-none"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setReportOpen(false);
                setReportReason('');
              }}
              className="min-h-[40px] rounded-[8px] px-3 text-xs font-semibold text-[var(--muted)] hover:bg-[var(--surface)]"
            >
              {copy.cancel}
            </button>
            <button
              type="submit"
              disabled={reportBusy || reportReason.trim().length < 3}
              className="min-h-[40px] rounded-[8px] bg-[var(--primary)] px-3.5 text-xs font-bold text-[var(--on-primary)] disabled:opacity-50"
            >
              {copy.submitReport}
            </button>
          </div>
        </form>
      )}

      {/* Entity follow buttons */}
      {story.entities.length > 0 && (
        <div className="mt-4 flex flex-wrap gap-2">
          {story.entities.map((ent) => (
            <button
              key={ent.id}
              type="button"
              onClick={() => void toggleEntityFollow(ent.id, ent.is_followed)}
              className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors ${
                ent.is_followed
                  ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--primary)]'
                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <Bookmark className="h-3 w-3" fill={ent.is_followed ? 'currentColor' : 'none'} />
              <span>{pickLocalizedText(locale, ent.name_en, ent.name_fr, ent.name_rw)}</span>
            </button>
          ))}
        </div>
      )}

      {/* Official data release strip */}
      {(story.official_observations ?? []).length > 0 && (
        <section className="mt-6 rounded-[12px] border border-[var(--line)] bg-[var(--field)]/60 p-4">
          <h2 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.05em] text-[var(--muted)]">
            <Database className="h-3.5 w-3.5 text-[var(--primary)]" />
            <span>{copy.officialDataBadge}</span>
          </h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {story.official_observations!.map((obs) => (
              <div
                key={obs.id}
                className="rounded-[10px] border border-[var(--line)] bg-[var(--surface)] p-3"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-xs font-bold text-[var(--muted)]">{obs.series_code}</span>
                  <span className="text-base font-extrabold tabular-nums text-[var(--text)]">
                    {obs.value_num !== null && obs.value_num !== undefined
                      ? `${obs.value_num}${obs.unit ? ` ${obs.unit}` : ''}`
                      : obs.value_text || '—'}
                  </span>
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--muted)]">
                  <span>
                    {obs.period} · {obs.release_type}
                  </span>
                  {obs.source_url && /^https?:\/\//i.test(obs.source_url) && (
                    <a
                      href={obs.source_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-semibold text-[var(--primary)] hover:underline"
                    >
                      {copy.readSource}
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Official YouTube IFrame Player embeds (single-source stories only; multi-source embeds inside hero carousel) */}
      {!hasMultipleHeroSlides && youtubeItems.length > 0 && (
        <section className="mt-6 space-y-4">
          {youtubeItems.map((yt) => (
            <div key={yt.id}>
              <YouTubeEmbedPlayer
                videoId={yt.youtube_video_id}
                title={yt.title}
                channelName={cleanPublisherLabel(yt.publisher_name, yt.item_type)}
                canonicalUrl={yt.canonical_url}
                durationSeconds={yt.duration_seconds}
                thumbnailUrl={yt.thumbnail_proxy_url || yt.thumbnail_url}
                locale={locale}
                embeddable={yt.embeddable !== false}
                autoEmbed
                onWatchInFull={
                  onOpenWatch
                    ? (sec) =>
                        onOpenWatch(
                          String(yt.id),
                          yt.youtube_video_id ?? undefined,
                          sec > 0 ? sec : undefined
                        )
                    : undefined
                }
              />
            </div>
          ))}
        </section>
      )}

      {/* Official X Post displays */}
      {xItems.length > 0 && (
        <section className="mt-6 space-y-3" data-testid="x-attribution-section">
          {xItems.map((xp) => {
            const safeXUrl =
              xp.canonical_url &&
              /^https:\/\/(www\.|mobile\.)?(x|twitter)\.com\//i.test(xp.canonical_url)
                ? xp.canonical_url
                : null;
            return (
              <div
                key={xp.id}
                data-testid="x-post-attribution-card"
                className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]">
                  <div className="flex items-center gap-2">
                    <span
                      aria-hidden="true"
                      className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-[var(--text)] text-[11px] font-black text-[var(--bg)]"
                    >
                      𝕏
                    </span>
                    <span className="font-bold text-[var(--text)]">
                      {cleanPublisherLabel(xp.publisher_name || xp.author, xp.item_type)}
                    </span>
                    {xp.author && (
                      <span className="font-mono text-[11px] text-[var(--muted)]">{xp.author}</span>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="text-[11px] font-semibold text-[var(--muted)]">
                      {copy.xPostBadge}
                    </span>
                  </div>
                  <span>{formatRelativeCat(xp.published_at, locale)}</span>
                </div>
                <p className="mt-2.5 whitespace-pre-line text-sm leading-relaxed text-[var(--text)]">
                  {xp.excerpt}
                </p>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)]/70 pt-2.5 text-[11px] text-[var(--muted)]">
                  <span>Official X post · Excluded from AI training</span>
                  {safeXUrl && (
                    <a
                      href={safeXUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-bold text-[var(--primary)] hover:underline"
                    >
                      <span>View on X</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
              </div>
            );
          })}
        </section>
      )}


      {/* Strictly gated split-pill Prediction Control(s) */}
      {visiblePredictionCards.length > 0 && (
        <section className="mt-7 space-y-5">
          {visiblePredictionCards.map((card) => (
            <PredictionCard
              key={card.link_id}
              card={card}
              locale={locale}
              exchangeState={exchangeState}
              onSelectOutcome={onSelectPredictionOutcome}
              onOpenMarket={onOpenMarket}
            />
          ))}
        </section>
      )}

      {/* Community Discussion Summary Card — opens integrated fly-in comments panel */}
      <section
        id="story-comments"
        className="mt-8 rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.05em] text-[var(--muted)]">
              <MessageSquare className="h-3.5 w-3.5 text-[var(--primary)]" />
              <span>
                {copy.discussionTitle}
                {commentsCount > 0 ? ` (${commentsCount})` : ''}
              </span>
            </h2>
            <p className="mt-1 text-[13px] text-[var(--muted)]">
              {commentsCount === 0
                ? copy.noCommentsYet
                : locale === 'fr'
                  ? 'Rejoignez la conversation dans le panneau des commentaires.'
                  : locale === 'rw'
                    ? 'Injira mu kiganiro mu idirishya ry’ibitekerezo.'
                    : 'Open the comments panel to read replies and join the conversation.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setCommentsOpen(true)}
            data-testid="detail-open-comments-cta"
            className="inline-flex min-h-[44px] shrink-0 items-center gap-2 rounded-[10px] bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)] transition-transform active:scale-[0.98]"
          >
            <MessageCircle className="h-4 w-4" />
            <span>
              {commentsCount > 0
                ? locale === 'fr'
                  ? `Voir ${commentsCount} commentaire${commentsCount === 1 ? '' : 's'}`
                  : locale === 'rw'
                    ? `Reba ibitekerezo ${commentsCount}`
                    : `View ${commentsCount} comment${commentsCount === 1 ? '' : 's'}`
                : locale === 'fr'
                  ? 'Ajouter un commentaire'
                  : locale === 'rw'
                    ? 'Tanga igitekerezo'
                    : 'Add comment'}
            </span>
          </button>
        </div>

        {story.community_posts.length > 0 && (
          <div className="mt-4 divide-y divide-[var(--line)]/60 border-t border-[var(--line)]/60 pt-2">
            {story.community_posts.slice(0, 2).map((post) => {
              const author = post.author_name || post.author_handle || 'Reader';
              return (
                <button
                  key={post.id}
                  type="button"
                  onClick={() => setCommentsOpen(true)}
                  className="flex w-full items-start gap-3 py-3 text-left transition-colors hover:bg-[var(--field)]/40 rounded-[8px] px-1 -mx-1"
                >
                  <span
                    aria-hidden="true"
                    className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--primary)]/15 text-[11px] font-extrabold text-[var(--primary)]"
                  >
                    {getPublisherInitials(author)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-bold text-[var(--text)]">{author}</span>
                      <span className="shrink-0 text-[var(--muted)]">
                        {formatRelativeCat(post.created, locale)}
                      </span>
                    </div>
                    <p className="mt-0.5 line-clamp-2 text-[13.5px] leading-relaxed text-[var(--text)]/90">
                      {post.body}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <CommentsBottomSheet
        open={commentsOpen}
        cluster={story}
        services={services}
        locale={locale}
        variant="drawer"
        currentUserId={currentUserId}
        currentUserName={currentUserName}
        onClose={handleCloseComments}
        onCommentCountChange={handleCommentCountChange}
        onNotify={onNotify}
      />
    </article>
  );
};
