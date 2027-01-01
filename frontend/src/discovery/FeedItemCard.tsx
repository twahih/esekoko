import React, { useMemo, useState } from 'react';
import {
  Bookmark,
  Flag,
  Heart,
  Landmark,
  MessageCircle,
  MoreHorizontal,
  Newspaper,
  Share2,
} from 'lucide-react';
import type { Locale } from '../i18n';
import { PredictionCard } from './PredictionCard';
import { YouTubeEmbedPlayer } from './YouTubeEmbedPlayer';
import {
  cleanPublisherLabel,
  formatFullRelativeTime,
  formatLanguageLabel,
  getDiscoveryCopy,
  getPublisherInitials,
  isPredictionCardVisible,
  pickLocalizedText,
} from './predictionMath';
import type {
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
  onOpenMarket?: (card: DiscoveryPredictionCard) => void;
  requirePhoneVerification?: boolean;
  onVerifyPhone?: () => void;
}

const AVATAR_PALETTES = [
  'bg-[#e8b85c] text-[#1a1405]',
  'bg-[#3ee09c] text-[#052418]',
  'bg-[#7db4ff] text-[#091c36]',
  'bg-[#e69a8d] text-[#2a100c]',
  'bg-[#b99eff] text-[#1c103b]',
  'bg-[#84d9ba] text-[#07261c]',
];

const EDITORIAL_GRADIENTS = [
  'from-[#0b4f3a] via-[#093d2d] to-[#06281e]',
  'from-[#173552] via-[#11283e] to-[#0a1926]',
  'from-[#3b2919] via-[#2b1e12] to-[#1a120a]',
  'from-[#2d2042] via-[#201730] to-[#130d1d]',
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
  onOpenWatch,
  onToggleLike,
  onToggleSave,
  onReportStory,
  onShare,
  onConfirmPrediction,
  onOpenMarket,
  requirePhoneVerification = false,
  onVerifyPhone,
}) => {
  const copy = getDiscoveryCopy(locale);
  const [imgFailed, setImgFailed] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [reportDone, setReportDone] = useState(false);
  const [shareFeedback, setShareFeedback] = useState(false);

  const primaryItem = cluster.items?.[0];
  const ytItem = useMemo(
    () =>
      cluster.items?.find(
        (it) => it.item_type === 'youtube_video' && it.youtube_video_id
      ) ?? null,
    [cluster.items]
  );

  const imageUrl = useMemo(() => {
    const candidate =
      primaryItem?.thumbnail_url ||
      cluster.items?.find((it) => it.thumbnail_url)?.thumbnail_url ||
      null;
    if (!candidate || !/^https:\/\//i.test(candidate)) return null;
    return candidate;
  }, [cluster.items, primaryItem]);

  const rawPublisher =
    primaryItem?.publisher_name || cluster.publishers?.[0] || copy.publisherFallback;
  const publisherName = cleanPublisherLabel(rawPublisher, primaryItem?.item_type);
  const initials = getPublisherInitials(publisherName);
  const avatarTone = AVATAR_PALETTES[hashIndex(publisherName, AVATAR_PALETTES.length)];
  const editorialGradient =
    EDITORIAL_GRADIENTS[hashIndex(`${cluster.id}-${publisherName}`, EDITORIAL_GRADIENTS.length)];

  const relativeTime = formatFullRelativeTime(cluster.published_at || cluster.last_updated_at, locale);
  const langLabel = formatLanguageLabel(primaryItem?.language || locale, locale);
  const isVideo = Boolean(ytItem);
  const isOfficial = primaryItem?.item_type === 'official_data';

  // Clean unboxed single-line subline matching prototype ("YouTube, 3 hours ago, Kinyarwanda")
  const sublineParts = [
    ...(isVideo ? ['YouTube'] : []),
    ...(relativeTime ? [relativeTime] : []),
    langLabel,
  ];
  const subline = sublineParts.join(', ');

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
      cluster.prediction_cards?.find((c) => isPredictionCardVisible(c)) ?? null
    );
  }, [cluster.prediction_cards, cluster.sensitive_blocked]);

  const videoKey = ytItem ? `story-${cluster.id}-yt-${ytItem.id}` : '';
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

  return (
    <article
      className="overflow-hidden rounded-[16px] border border-[var(--line)] bg-[var(--surface)]"
      data-testid={`story-card-${cluster.id}`}
    >
      {/* Header: circular initials avatar + publisher name + unboxed single-line subline */}
      <header className="flex items-center justify-between gap-3 px-4 py-3">
        <div className="flex min-w-0 items-center gap-3">
          <div
            aria-hidden="true"
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-[13px] font-extrabold tracking-tight ${avatarTone}`}
          >
            {initials}
          </div>
          <div className="min-w-0">
            <p className="truncate text-[15px] font-extrabold leading-tight text-[var(--text)]">
              {publisherName}
            </p>
            <p className="mt-0.5 truncate text-[12.5px] leading-tight text-[var(--muted)]">
              {subline}
            </p>
          </div>
        </div>

        <div className="relative shrink-0">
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
            <div className="absolute right-0 top-11 z-20 min-w-[168px] rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-1 shadow-lg">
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
      </header>

      {/* Media Slot: full-bleed 16:9 playable video OR image / tasteful editorial fallback */}
      {ytItem ? (
        <YouTubeEmbedPlayer
          videoId={ytItem.youtube_video_id}
          title={title}
          channelName={publisherName}
          canonicalUrl={ytItem.canonical_url}
          durationSeconds={ytItem.duration_seconds}
          thumbnailUrl={ytItem.thumbnail_url}
          locale={locale}
          embeddable={ytItem.embeddable !== false}
          dataSaver={dataSaver}
          inlineMode
          active={activeVideoKey === videoKey}
          onActivate={() => onActivateVideo?.(videoKey)}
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
      ) : (
        <button
          type="button"
          onClick={() => onOpenStory(String(cluster.id))}
          aria-label={`${copy.openStory}: ${title}`}
          className="relative block aspect-video w-full overflow-hidden bg-[var(--field)] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] focus-visible:ring-inset"
        >
          {imageUrl && !imgFailed && !dataSaver ? (
            <img
              src={imageUrl}
              alt={title}
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover"
            />
          ) : (
            <div
              className={`flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br ${editorialGradient} px-6 text-center text-white/90`}
            >
              {isOfficial ? (
                <Landmark className="h-8 w-8 opacity-80" />
              ) : (
                <Newspaper className="h-8 w-8 opacity-80" />
              )}
              <span className="max-w-xs text-xs font-semibold tracking-wide text-white/80">
                {publisherName}
              </span>
            </div>
          )}
        </button>
      )}

      {/* Content block: bold 2-line headline + clean summary + inline PredictionCard */}
      <div className="px-4 pb-3 pt-3.5">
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
          <p className="mt-1.5 line-clamp-2 text-[14px] leading-relaxed text-[var(--muted)]">
            {cleanSummary}
          </p>
        )}

        {cluster.summary_origin === 'ai_assisted' && (
          <p className="mt-1.5 text-[11px] font-semibold text-[var(--primary)]">
            {copy.aiAssistedBadge}
          </p>
        )}

        {visiblePrediction && (
          <div className="mt-3.5">
            <PredictionCard
              card={visiblePrediction}
              locale={locale}
              inlineFeed
              requirePhoneVerification={requirePhoneVerification}
              onVerifyPhone={onVerifyPhone}
              onConfirmOption={onConfirmPrediction}
              onOpenMarket={onOpenMarket}
            />
          </div>
        )}

        {reportDone && (
          <p className="mt-2.5 text-xs font-semibold text-[var(--primary)]">
            {copy.reportSubmitted}
          </p>
        )}

        {reportOpen && (
          <form
            onSubmit={(e) => void handleReportSubmit(e)}
            className="mt-3 space-y-2 rounded-[12px] border border-[var(--line)] bg-[var(--field)] p-3"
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
          onClick={() => onOpenStory(String(cluster.id))}
          data-testid={`story-comment-${cluster.id}`}
          className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)] sm:flex-row sm:gap-1.5 sm:py-0 sm:text-[13px]"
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
