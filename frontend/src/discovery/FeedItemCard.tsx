import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  ExternalLink,
  Flag,
  Heart,
  Landmark,
  MessageCircle,
  MoreHorizontal,
  Newspaper,
  Share2,
} from 'lucide-react';
import type { Locale } from '../i18n';
import type { ExchangeState } from '../types';
import { SwipeableCardCarousel } from './ClusterArticlesCarousel';
import {
  resolveClusterImageSrc,
  resolveClusterLogoSrc,
  resolveContentImageSrc,
  resolveSourceLogoSrc,
} from './mediaUrl';
import { PredictionCard } from './PredictionCard';
import { SourceLogo } from './SourceLogo';
import { YouTubeEmbedPlayer } from './YouTubeEmbedPlayer';
import {
  cleanPublisherLabel,
  formatFullRelativeTime,
  formatLanguageLabel,
  getDiscoveryCopy,
  isPredictionCardRenderable,
  pickLocalizedText,
} from './predictionMath';
import type {
  DiscoveryContentItem,
  DiscoveryPredictionCard,
  DiscoveryPredictionOption,
  DiscoveryStoryCluster,
} from './types';

export interface FeedItemCardProps {
  cluster: DiscoveryStoryCluster;
  locale: Locale;
  activeVideoKey?: string | null;
  onActivateVideo?: (key: string) => void;
  dataSaver?: boolean;
  onOpenStory: (clusterId: string) => void;
  onOpenComments?: (cluster: DiscoveryStoryCluster) => void;
  onOpenWatch?: (itemId?: string, videoId?: string, startSeconds?: number) => void;
  onToggleLike: (clusterId: number) => void | Promise<void>;
  onToggleSave: (clusterId: number) => void | Promise<void>;
  onReportStory: (clusterId: number, reason: string) => void | Promise<void>;
  onShare?: (cluster: DiscoveryStoryCluster) => void | Promise<void>;
  onConfirmPrediction?: (params: {
    card: DiscoveryPredictionCard;
    option: DiscoveryPredictionOption;
    qty: number;
    cost: number;
    possibleReturn: number;
    possibleLoss: number;
  }) => void | Promise<void>;
  exchangeState?: ExchangeState | null;
  onSelectPredictionOutcome?: (params: {
    card: DiscoveryPredictionCard;
    option: DiscoveryPredictionOption;
    marketId: string;
    side: 'yes' | 'no';
  }) => void;
  onOpenMarket?: (card: DiscoveryPredictionCard) => void;
  requirePhoneVerification?: boolean;
  onVerifyPhone?: () => void;
}

const EDITORIAL_ACCENTS = [
  'from-[#0d3b2d] to-[#071f18]',
  'from-[#132f3a] to-[#09181e]',
  'from-[#263222] to-[#11180f]',
  'from-[#1a2f2e] to-[#0a1615]',
];

function hashIndex(seed: string, len: number): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) {
    h = (h * 31 + seed.charCodeAt(i)) | 0;
  }
  return Math.abs(h) % len;
}

function stripNoiseSummary(text: string): string {
  return text
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\b(?:www\.)\S+/gi, ' ')
    .replace(/(?:^|\s)@[A-Za-z0-9_]{2,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const FeedItemCard: React.FC<FeedItemCardProps> = ({
  cluster,
  locale,
  activeVideoKey,
  onActivateVideo,
  dataSaver = false,
  onOpenStory,
  onOpenComments,
  onOpenWatch,
  onToggleLike,
  onToggleSave,
  onReportStory,
  onShare,
  onConfirmPrediction,
  exchangeState,
  onSelectPredictionOutcome,
  onOpenMarket,
  requirePhoneVerification = false,
  onVerifyPhone,
}) => {
  const copy = getDiscoveryCopy(locale);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [menuOpen, setMenuOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [reportDone, setReportDone] = useState(false);
  const [shareFeedback, setShareFeedback] = useState(false);

  const items = cluster.items ?? [];
  const primaryItem = items[0];
  const hasMultipleSlides = items.length > 1;

  const ytItem = useMemo(
    () =>
      items.find((it) => it.item_type === 'youtube_video' && it.youtube_video_id) ?? null,
    [items]
  );

  const leadImageUrl = useMemo(() => resolveClusterImageSrc(cluster), [cluster]);
  const leadLogoUrl = useMemo(() => resolveClusterLogoSrc(cluster), [cluster]);

  useEffect(() => {
    setFailedImages({});
  }, [cluster.id]);

  const markImageFailed = (key: string) => {
    setFailedImages((prev) => (prev[key] ? prev : { ...prev, [key]: true }));
  };

  const rawPublisher =
    primaryItem?.publisher_name || cluster.publishers?.[0] || copy.publisherFallback;
  const publisherName = cleanPublisherLabel(rawPublisher, primaryItem?.item_type);
  const leadGradient =
    EDITORIAL_ACCENTS[hashIndex(`${cluster.id}-${publisherName}`, EDITORIAL_ACCENTS.length)];

  const relativeTime = formatFullRelativeTime(cluster.published_at || cluster.last_updated_at, locale);
  const langLabel = formatLanguageLabel(primaryItem?.language || locale, locale);
  const isVideo = Boolean(ytItem);
  const isOfficial = primaryItem?.item_type === 'official_data';
  const multiSourceCount = Number(cluster.source_count || items.length || 0);

  // Clean unboxed single-line subline (no YouTube label on non-video articles)
  const sublineParts = [
    ...(isVideo ? ['YouTube'] : []),
    ...(relativeTime ? [relativeTime] : []),
    langLabel,
    ...(multiSourceCount > 1
      ? [
          locale === 'fr'
            ? `${multiSourceCount} sources`
            : locale === 'rw'
              ? `amasoko ${multiSourceCount}`
              : `${multiSourceCount} sources`,
        ]
      : []),
  ];
  const subline = sublineParts.join(' · ');

  const title = pickLocalizedText(locale, cluster.title_en, cluster.title_fr, cluster.title_rw);
  const rawSummary = pickLocalizedText(
    locale,
    cluster.summary_en,
    cluster.summary_fr,
    cluster.summary_rw
  );
  const cleanSummary = useMemo(() => stripNoiseSummary(rawSummary), [rawSummary]);

  const visiblePrediction = useMemo(() => {
    if (cluster.sensitive_blocked) return null;
    return (
      cluster.prediction_cards?.find((c) => isPredictionCardRenderable(c)) ?? null
    );
  }, [cluster.prediction_cards, cluster.sensitive_blocked]);

  const likesCount = cluster.likes_count ?? 0;
  const commentsCount = cluster.comments_count ?? cluster.community_posts?.length ?? 0;
  const liked = Boolean(cluster.liked_by_me);
  const saved = Boolean(cluster.saved_by_me);

  const handleShareClick = async () => {
    if (onShare) {
      await onShare(cluster);
    } else if (typeof window !== 'undefined') {
      const url = `${window.location.origin}/story/${encodeURIComponent(String(cluster.id))}`;
      try {
        if (navigator.share) {
          await navigator.share({ title, url });
        } else if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(url);
        }
      } catch {
        // User cancelled share or clipboard blocked
      }
    }
    setShareFeedback(true);
    window.setTimeout(() => setShareFeedback(false), 1800);
  };

  const handleReportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = reportReason.trim();
    if (trimmed.length < 3) return;
    setReportBusy(true);
    try {
      await onReportStory(cluster.id, trimmed);
      setReportDone(true);
      setReportOpen(false);
      setReportReason('');
    } finally {
      setReportBusy(false);
    }
  };

  const renderMediaPlaceholder = (params: {
    name: string;
    logoUrl: string | null;
    sourceId?: number | null;
    gradient: string;
    official: boolean;
    xPost?: boolean;
    xHandle?: string | null;
    label: string;
    openLabel: string;
    testId?: string;
    dataSaverNote?: boolean;
  }) => (
    <button
      type="button"
      onClick={() => onOpenStory(String(cluster.id))}
      aria-label={`${copy.openStory}: ${params.openLabel}`}
      data-testid={params.testId}
      className={`group relative flex aspect-video w-full flex-col items-center justify-center gap-3 overflow-hidden border-y border-[var(--line)]/60 bg-gradient-to-br ${params.gradient} px-6 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-inset`}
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
      <div className="relative z-10 flex h-12 w-12 items-center justify-center rounded-[14px] border border-white/15 bg-white/10 shadow-sm transition-transform duration-300 group-hover:scale-[1.04]">
        {params.xPost ? (
          <span className="text-xl font-black text-white" aria-hidden="true">
            𝕏
          </span>
        ) : params.logoUrl ? (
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
        <p className="text-[13.5px] font-extrabold tracking-tight text-white">
          {params.name}
        </p>
        <p className="text-[11px] font-medium text-white/70">
          {params.dataSaverNote
            ? copy.dataSaver
            : params.xHandle
              ? `${params.xHandle} · ${params.label}`
              : params.label}
        </p>
      </div>
    </button>
  );

  // Slide 0: preserves the exact landing article view (cluster title, summary, hero media)
  const leadVideoKey = ytItem ? `story-${cluster.id}-yt-${ytItem.id}` : '';
  const leadImgKey = `lead-${cluster.id}`;
  const leadSlide = (
    <div className="flex h-full flex-col">
      <header className="flex h-[68px] items-center gap-3 px-4 pr-14">
        <SourceLogo
          name={publisherName}
          logoUrl={leadLogoUrl}
          sourceId={primaryItem?.data_source_id}
          size="md"
        />
        <div className="min-w-0">
          <p className="truncate text-[15px] font-extrabold leading-tight text-[var(--text)]">
            {publisherName}
          </p>
          <p className="mt-0.5 truncate text-[12.5px] leading-tight text-[var(--muted)]">
            {subline}
          </p>
        </div>
      </header>

      {ytItem ? (
        <YouTubeEmbedPlayer
          videoId={ytItem.youtube_video_id}
          title={title}
          channelName={publisherName}
          canonicalUrl={ytItem.canonical_url}
          durationSeconds={ytItem.duration_seconds}
          thumbnailUrl={ytItem.thumbnail_proxy_url || ytItem.thumbnail_url}
          locale={locale}
          embeddable={ytItem.embeddable !== false}
          dataSaver={dataSaver}
          inlineMode
          active={activeVideoKey === leadVideoKey}
          onActivate={() => onActivateVideo?.(leadVideoKey)}
          onWatchInFull={
            onOpenWatch
              ? (sec) =>
                  onOpenWatch(
                    String(ytItem.id),
                    ytItem.youtube_video_id ?? undefined,
                    sec > 0 ? sec : undefined
                  )
              : undefined
          }
          testId={`feed-yt-player-${cluster.id}`}
        />
      ) : leadImageUrl && !failedImages[leadImgKey] && !dataSaver ? (
        <button
          type="button"
          onClick={() => onOpenStory(String(cluster.id))}
          aria-label={`${copy.openStory}: ${title}`}
          className="group relative block aspect-video w-full overflow-hidden bg-[var(--field)] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-inset"
        >
          <img
            src={leadImageUrl}
            alt={title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => markImageFailed(leadImgKey)}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.015]"
          />
        </button>
      ) : isOfficial ? (
        renderMediaPlaceholder({
          name: publisherName,
          logoUrl: leadLogoUrl,
          sourceId: primaryItem?.data_source_id,
          gradient: leadGradient,
          official: true,
          label: copy.officialDataBadge,
          openLabel: title,
          testId: `editorial-placeholder-${cluster.id}`,
        })
      ) : (
        renderMediaPlaceholder({
          name: publisherName,
          logoUrl: leadLogoUrl,
          sourceId: primaryItem?.data_source_id,
          gradient: leadGradient,
          official: false,
          label: cluster.category || 'News',
          openLabel: title,
          testId: `editorial-placeholder-${cluster.id}`,
          dataSaverNote: Boolean(dataSaver && leadImageUrl),
        })
      )}

      <div className={`px-4 pt-3.5 ${hasMultipleSlides ? 'pb-2' : 'pb-1'}`}>
        <h2
          className="line-clamp-2 text-[20px] font-extrabold leading-[1.22] tracking-[-0.025em] text-[var(--text)]"
          style={{ textWrap: 'balance' }}
        >
          <button
            type="button"
            onClick={() => onOpenStory(String(cluster.id))}
            className="text-left hover:text-[var(--primary)] focus-visible:outline-none focus-visible:underline"
          >
            {title}
          </button>
        </h2>

        {cleanSummary && (
          <p
            onClick={() => onOpenStory(String(cluster.id))}
            className="mt-1.5 line-clamp-2 cursor-pointer text-[14px] leading-relaxed text-[var(--muted)]"
          >
            {cleanSummary}
          </p>
        )}

        {cluster.summary_origin === 'ai_assisted' && (
          <p className="mt-1.5 text-[11px] font-semibold text-[var(--primary)]">
            {copy.aiAssistedBadge}
          </p>
        )}
      </div>
    </div>
  );

  // Slides 1..N-1: each corresponding attributed article with its own header, image, headline & excerpt
  const renderSourceSlide = (item: DiscoveryContentItem) => {
    const itemPublisher = cleanPublisherLabel(item.publisher_name || copy.publisherFallback, item.item_type);
    const itemLogoUrl = resolveSourceLogoSrc(item.source_logo_url, item.data_source_id);
    const itemImgUrl = resolveContentImageSrc(item);
    const itemImgKey = `item-${item.id}`;
    const itemRel = formatFullRelativeTime(item.published_at, locale);
    const itemLang = formatLanguageLabel(item.language || locale, locale);
    const itemIsVideo = item.item_type === 'youtube_video' && Boolean(item.youtube_video_id);
    const itemIsOfficial = item.item_type === 'official_data';
    const itemIsX = item.item_type === 'x_post';
    const itemVideoKey = itemIsVideo ? `story-${cluster.id}-yt-${item.id}` : '';
    const itemGradient =
      EDITORIAL_ACCENTS[hashIndex(`${item.id}-${itemPublisher}`, EDITORIAL_ACCENTS.length)];
    const itemExcerpt = stripNoiseSummary(item.excerpt || '');
    const safeUrl =
      item.canonical_url &&
      (itemIsX
        ? /^https:\/\/(www\.|mobile\.)?(x|twitter)\.com\//i.test(item.canonical_url)
        : /^https?:\/\//i.test(item.canonical_url))
        ? item.canonical_url
        : null;

    const itemSubline = [
      ...(itemIsVideo ? ['YouTube'] : []),
      ...(itemIsX ? [copy.xPostBadge] : []),
      ...(itemRel ? [itemRel] : []),
      itemLang,
    ].join(' · ');

    return (
      <div className="flex h-full flex-col">
        <header className="flex h-[68px] items-center gap-3 px-4 pr-14">
          <SourceLogo
            name={itemPublisher}
            logoUrl={itemLogoUrl}
            sourceId={item.data_source_id}
            size="md"
          />
          <div className="min-w-0">
            <p className="truncate text-[15px] font-extrabold leading-tight text-[var(--text)]">
              {itemPublisher}
            </p>
            <p className="mt-0.5 truncate text-[12.5px] leading-tight text-[var(--muted)]">
              {itemSubline}
            </p>
          </div>
        </header>

        {itemIsVideo ? (
          <YouTubeEmbedPlayer
            videoId={item.youtube_video_id}
            title={item.title}
            channelName={itemPublisher}
            canonicalUrl={item.canonical_url}
            durationSeconds={item.duration_seconds}
            thumbnailUrl={item.thumbnail_proxy_url || item.thumbnail_url}
            locale={locale}
            embeddable={item.embeddable !== false}
            dataSaver={dataSaver}
            inlineMode
            active={activeVideoKey === itemVideoKey}
            onActivate={() => onActivateVideo?.(itemVideoKey)}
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
            testId={`feed-yt-player-${cluster.id}-${item.id}`}
          />
        ) : itemImgUrl && !failedImages[itemImgKey] && !dataSaver ? (
          <button
            type="button"
            onClick={() => onOpenStory(String(cluster.id))}
            aria-label={`${copy.openStory}: ${item.title}`}
            className="group relative block aspect-video w-full overflow-hidden bg-[var(--field)] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-inset"
          >
            <img
              src={itemImgUrl}
              alt={item.title}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => markImageFailed(itemImgKey)}
              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.015]"
            />
          </button>
        ) : (
          renderMediaPlaceholder({
            name: itemPublisher,
            logoUrl: itemLogoUrl,
            sourceId: item.data_source_id,
            gradient: itemIsX ? 'from-[#181f24] to-[#0a0f12]' : itemGradient,
            official: itemIsOfficial,
            xPost: itemIsX,
            xHandle: itemIsX ? item.author : null,
            label: itemIsOfficial
              ? copy.officialDataBadge
              : itemIsX
                ? copy.xPostBadge
                : cluster.category || 'News',
            openLabel: item.title,
            dataSaverNote: Boolean(dataSaver && itemImgUrl),
          })
        )}

        <div className="flex flex-1 flex-col px-4 pb-2 pt-3.5">
          <h2
            className="line-clamp-2 text-[20px] font-extrabold leading-[1.22] tracking-[-0.025em] text-[var(--text)]"
            style={{ textWrap: 'balance' }}
          >
            <button
              type="button"
              onClick={() => onOpenStory(String(cluster.id))}
              className="text-left hover:text-[var(--primary)] focus-visible:outline-none focus-visible:underline"
            >
              {item.title}
            </button>
          </h2>

          {itemExcerpt && (
            <p
              onClick={() => onOpenStory(String(cluster.id))}
              className="mt-1.5 line-clamp-2 cursor-pointer text-[14px] leading-relaxed text-[var(--muted)]"
            >
              {itemExcerpt}
            </p>
          )}

          {safeUrl && (
            <a
              href={safeUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="mt-auto inline-flex min-h-[32px] w-fit items-center gap-1 pt-1.5 text-[12px] font-bold text-[var(--primary)] hover:underline"
            >
              <span>{itemIsX ? 'View on X' : copy.readSource}</span>
              <ExternalLink className="h-3 w-3" />
            </a>
          )}
        </div>
      </div>
    );
  };

  const slides = hasMultipleSlides
    ? [leadSlide, ...items.slice(1).map((it) => renderSourceSlide(it))]
    : [leadSlide];
  const slideKeys = hasMultipleSlides
    ? [primaryItem?.id ?? `lead-${cluster.id}`, ...items.slice(1).map((it) => it.id)]
    : [primaryItem?.id ?? `lead-${cluster.id}`];

  return (
    <article
      className="relative overflow-hidden rounded-[16px] border border-[var(--line)] bg-[var(--surface)]"
      data-testid={`story-card-${cluster.id}`}
    >
      {/* Pinned more-actions menu button (stays fixed across all swiped slides) */}
      <div className="absolute right-3 top-3 z-30">
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-label={copy.moreActions}
          aria-expanded={menuOpen}
          className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
        >
          <MoreHorizontal className="h-5 w-5" />
        </button>
        {menuOpen && (
          <div className="absolute right-0 top-11 z-30 min-w-[168px] rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-1 shadow-lg">
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                setReportOpen(true);
              }}
              className="flex min-h-[44px] w-full items-center gap-2.5 rounded-[8px] px-3 text-left text-sm font-semibold text-[var(--text)] hover:bg-[var(--field)]"
            >
              <Flag className="h-4 w-4 text-[var(--muted)]" />
              <span>{copy.report}</span>
            </button>
          </div>
        )}
      </div>

      {/* Whole-card horizontal swipe when multiple clustered articles exist; plain slide when single */}
      <SwipeableCardCarousel
        slides={slides}
        slideKeys={slideKeys}
        locale={locale}
        testId={`feed-card-carousel-${cluster.id}`}
        resetKey={cluster.id}
        mediaOverlayTopClass="top-[68px]"
        dotsClassName="pb-2.5 pt-1"
      />

      {/* Stationary card footer extras: PredictionCard + report feedback/form */}
      {(visiblePrediction || reportDone || reportOpen) ? (
        <div className={`px-4 pb-3 ${hasMultipleSlides ? 'pt-0.5' : 'pt-2.5'}`}>
          {visiblePrediction && (
            <PredictionCard
              card={visiblePrediction}
              locale={locale}
              exchangeState={exchangeState}
              onSelectOutcome={onSelectPredictionOutcome}
              onOpenMarket={onOpenMarket}
            />
          )}

          {reportDone && (
            <p className={`${visiblePrediction ? 'mt-2.5' : ''} text-xs font-semibold text-[var(--primary)]`}>
              {copy.reportSubmitted}
            </p>
          )}

          {reportOpen && (
            <form
              onSubmit={(e) => void handleReportSubmit(e)}
              className={`${visiblePrediction ? 'mt-3' : ''} space-y-2 rounded-[12px] border border-[var(--line)] bg-[var(--field)] p-3`}
            >
              <label className="sr-only" htmlFor={`report-story-${cluster.id}`}>
                {copy.reportReasonPlaceholder}
              </label>
              <textarea
                id={`report-story-${cluster.id}`}
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                rows={2}
                minLength={3}
                maxLength={400}
                placeholder={copy.reportReasonPlaceholder}
                className="w-full rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:border-[var(--primary)] focus:outline-none"
              />
              <div className="flex items-center justify-end gap-2">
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
        </div>
      ) : (
        !hasMultipleSlides && <div className="h-2" />
      )}

      {/* Bottom 4-action bar (>= 44px touch targets, tabular-nums, zero overflow at 360px) */}
      <footer className="grid grid-cols-4 border-t border-[var(--line)] px-1">
        <button
          type="button"
          onClick={() => void onToggleLike(cluster.id)}
          aria-pressed={liked}
          data-testid={`story-like-${cluster.id}`}
          className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-bold transition-colors hover:bg-[var(--field)] sm:flex-row sm:gap-1.5 sm:py-0 sm:text-[13px] ${
            liked ? 'text-[var(--primary)]' : 'text-[var(--text)]'
          }`}
        >
          <span className="inline-flex items-center gap-1">
            <Heart className={`h-4 w-4 shrink-0 ${liked ? 'fill-current' : ''}`} />
            {likesCount > 0 && (
              <span className="tabular-nums text-[11px] font-semibold text-[var(--muted)] sm:hidden">
                {likesCount}
              </span>
            )}
          </span>
          <span className="whitespace-nowrap">{copy.like}</span>
          {likesCount > 0 && (
            <span className="hidden tabular-nums text-[12px] font-semibold text-[var(--muted)] sm:inline">
              {likesCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => (onOpenComments ? onOpenComments(cluster) : onOpenStory(String(cluster.id)))}
          data-testid={`story-comment-${cluster.id}`}
          aria-label={copy.comments}
          className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)] active:scale-[0.97] sm:flex-row sm:gap-1.5 sm:py-0 sm:text-[13px]"
        >
          <span className="inline-flex items-center gap-1">
            <MessageCircle className="h-4 w-4 shrink-0" />
            {commentsCount > 0 && (
              <span className="tabular-nums text-[11px] font-semibold text-[var(--muted)] sm:hidden">
                {commentsCount}
              </span>
            )}
          </span>
          <span className="whitespace-nowrap">{copy.comment}</span>
          {commentsCount > 0 && (
            <span className="hidden tabular-nums text-[12px] font-semibold text-[var(--muted)] sm:inline">
              {commentsCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => void onToggleSave(cluster.id)}
          aria-pressed={saved}
          data-testid={`story-save-${cluster.id}`}
          className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-bold transition-colors hover:bg-[var(--field)] sm:flex-row sm:gap-1.5 sm:py-0 sm:text-[13px] ${
            saved ? 'text-[var(--primary)]' : 'text-[var(--text)]'
          }`}
        >
          <Bookmark className={`h-4 w-4 shrink-0 ${saved ? 'fill-current' : ''}`} />
          <span className="whitespace-nowrap">{saved ? copy.saved : copy.save}</span>
        </button>

        <button
          type="button"
          onClick={() => void handleShareClick()}
          data-testid={`story-share-${cluster.id}`}
          className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-bold transition-colors hover:bg-[var(--field)] sm:flex-row sm:gap-1.5 sm:py-0 sm:text-[13px] ${
            shareFeedback ? 'text-[var(--primary)]' : 'text-[var(--text)]'
          }`}
        >
          <Share2 className="h-4 w-4 shrink-0" />
          <span className="whitespace-nowrap">{shareFeedback ? copy.copiedLink : copy.share}</span>
        </button>
      </footer>
    </article>
  );
};
