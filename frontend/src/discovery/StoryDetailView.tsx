import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Bookmark,
  Database,
  ExternalLink,
  Flag,
  Heart,
  MessageCircle,
  MessageSquare,
  Send,
  Share2,
} from 'lucide-react';
import type { ExchangeServices } from '../api/services';
import { getCategoryLabel } from '../categoryConfig';
import { useScrollChrome } from '../components/mobile/MobileScrollChrome';
import type { Locale } from '../i18n';
import {
  addDiscoveryFollow,
  fetchDiscoveryStory,
  postStoryComment,
  removeDiscoveryFollow,
  reportSocialPost,
  reportStory,
  togglePostLike,
  toggleStoryLike,
  toggleStorySave,
} from './discoveryApi';
import { PredictionCard } from './PredictionCard';
import {
  cleanPublisherLabel,
  formatFullRelativeTime,
  formatLanguageLabel,
  formatRelativeCat,
  getDiscoveryCopy,
  getPublisherInitials,
  isPredictionCardVisible,
  pickLocalizedText,
} from './predictionMath';
import type {
  DiscoveryCommunityPost,
  DiscoveryPredictionCard,
  DiscoveryPredictionOption,
  DiscoveryStoryCluster,
} from './types';
import { YouTubeEmbedPlayer } from './YouTubeEmbedPlayer';

export function formatSourceAttribution(publisherName: string, attributionText?: string | null): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  const pushPart = (raw: string) => {
    const clean = cleanPublisherLabel(raw);
    if (!clean) return;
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
      const key = s.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        parts.push(s);
      }
    }
  }
  return parts.join(' · ');
}

export interface StoryDetailViewProps {
  services: ExchangeServices;
  storyId: string | number;
  locale: Locale;
  requirePhoneVerification?: boolean;
  onVerifyPhone?: () => void;
  onBack: () => void;
  onOpenMarket: (card: DiscoveryPredictionCard) => void;
  onOpenWatch?: (itemId?: string, videoId?: string, startSeconds?: number) => void;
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
  requirePhoneVerification = false,
  onVerifyPhone,
  onBack,
  onOpenMarket,
  onOpenWatch,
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

  const [commentBody, setCommentBody] = useState('');
  const [commentBusy, setCommentBusy] = useState(false);
  const [commentError, setCommentError] = useState<string | null>(null);
  const [replyingToId, setReplyingToId] = useState<number | null>(null);
  const [replyBody, setReplyBody] = useState('');
  const [reportingPostId, setReportingPostId] = useState<number | null>(null);
  const [postReportReason, setPostReportReason] = useState('');

  useEffect(() => pushFocusedDetail(), [pushFocusedDetail]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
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

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!story || !commentBody.trim()) return;
    setCommentBusy(true);
    setCommentError(null);
    try {
      const created = await postStoryComment(services.http, story.id, commentBody.trim());
      const normalized: DiscoveryCommunityPost = {
        ...created,
        author_name: created.author_name || created.author_handle || 'You',
        replies: created.replies ?? [],
      };
      setStory((prev) =>
        prev
          ? {
              ...prev,
              comments_count: (prev.comments_count ?? prev.community_posts.length) + 1,
              community_posts: [normalized, ...prev.community_posts],
            }
          : prev
      );
      setCommentBody('');
    } catch (err) {
      setCommentError(err instanceof Error ? err.message : 'Could not post comment');
    } finally {
      setCommentBusy(false);
    }
  };

  const handlePostReply = async (parentId: number) => {
    if (!story || !replyBody.trim()) return;
    setCommentBusy(true);
    setCommentError(null);
    try {
      const created = await postStoryComment(
        services.http,
        story.id,
        replyBody.trim(),
        parentId
      );
      const normalized: DiscoveryCommunityPost = {
        ...created,
        author_name: created.author_name || created.author_handle || 'You',
      };
      setStory((prev) =>
        prev
          ? {
              ...prev,
              comments_count: (prev.comments_count ?? prev.community_posts.length) + 1,
              community_posts: prev.community_posts.map((p) =>
                p.id === parentId
                  ? { ...p, replies: [...(p.replies ?? []), normalized] }
                  : p
              ),
            }
          : prev
      );
      setReplyBody('');
      setReplyingToId(null);
    } catch (err) {
      setCommentError(err instanceof Error ? err.message : 'Could not post reply');
    } finally {
      setCommentBusy(false);
    }
  };

  const handleLikePost = async (postId: number) => {
    try {
      const res = await togglePostLike(services.http, postId);
      setStory((prev) => {
        if (!prev) return prev;
        const patchPost = (p: DiscoveryCommunityPost): DiscoveryCommunityPost => ({
          ...p,
          ...(p.id === postId
            ? { liked_by_me: res.liked_by_me, likes_count: res.likes_count }
            : {}),
          replies: p.replies ? p.replies.map(patchPost) : p.replies,
        });
        return { ...prev, community_posts: prev.community_posts.map(patchPost) };
      });
    } catch {
      // ignore transient error
    }
  };

  const handleReportPost = async (postId: number) => {
    if (postReportReason.trim().length < 3) return;
    try {
      await reportSocialPost(services.http, postId, postReportReason.trim());
      setReportingPostId(null);
      setPostReportReason('');
      onNotify?.(copy.reportSubmitted);
    } catch {
      // ignore
    }
  };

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

  const primaryItem = story.items?.[0];
  const publisherName = cleanPublisherLabel(
    primaryItem?.publisher_name || story.publishers?.[0] || copy.publisherFallback,
    primaryItem?.item_type
  );
  const publisherInitials = getPublisherInitials(publisherName);
  const relativeFull = formatFullRelativeTime(story.published_at, locale);
  const langLabel = formatLanguageLabel(primaryItem?.language || locale, locale);
  const isVideo = story.items.some((i) => i.item_type === 'youtube_video');

  const title = pickLocalizedText(locale, story.title_en, story.title_fr, story.title_rw);
  const summary = pickLocalizedText(locale, story.summary_en, story.summary_fr, story.summary_rw);
  const youtubeItems = story.items.filter((i) => i.item_type === 'youtube_video' && i.youtube_video_id);
  const xItems = story.items.filter((i) => i.item_type === 'x_post');
  const articleItems = story.items.filter(
    (i) => i.item_type === 'article' || i.item_type === 'official_data'
  );
  const visiblePredictionCards = story.sensitive_blocked
    ? []
    : story.prediction_cards.filter((c) => isPredictionCardVisible(c));

  const likesCount = story.likes_count ?? 0;
  const commentsCount = story.comments_count ?? story.community_posts.length;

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

      {/* Publisher avatar header matching prototype */}
      <header className="flex items-center gap-3">
        <div
          aria-hidden="true"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#3ee09c] text-sm font-extrabold text-[#052418]"
        >
          {publisherInitials}
        </div>
        <div className="min-w-0">
          <p className="truncate text-[15px] font-extrabold text-[var(--text)]">{publisherName}</p>
          <p className="truncate text-xs text-[var(--muted)]">
            {[
              ...(isVideo ? ['YouTube'] : []),
              getCategoryLabel(story.category, locale),
              ...(relativeFull ? [relativeFull] : []),
              langLabel,
            ].join(', ')}
          </p>
        </div>
      </header>

      <h1 className="mt-4 text-[26px] font-extrabold leading-tight tracking-[-0.03em] text-[var(--text)] sm:text-[30px]">
        {title}
      </h1>

      {summary && (
        <p className="mt-3 text-[16px] leading-relaxed text-[var(--text)]/90">{summary}</p>
      )}

      {story.summary_origin === 'ai_assisted' && (
        <p className="mt-2 text-xs font-semibold text-[var(--primary)]">
          {copy.aiAssistedBadge}
        </p>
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

        <a
          href="#story-comments"
          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[8px] px-3 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
        >
          <MessageCircle className="h-4 w-4" />
          <span>{copy.comments}</span>
          {commentsCount > 0 && (
            <span className="tabular-nums text-[var(--muted)]">{commentsCount}</span>
          )}
        </a>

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

      {/* Official YouTube IFrame Player embeds */}
      {youtubeItems.length > 0 && (
        <section className="mt-6 space-y-4">
          {youtubeItems.map((yt) => (
            <div key={yt.id}>
              <YouTubeEmbedPlayer
                videoId={yt.youtube_video_id}
                title={yt.title}
                channelName={cleanPublisherLabel(yt.publisher_name, yt.item_type)}
                canonicalUrl={yt.canonical_url}
                durationSeconds={yt.duration_seconds}
                thumbnailUrl={yt.thumbnail_url}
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

      {/* Attributed sources */}
      {articleItems.length > 0 && (
        <section className="mt-6">
          <h2 className="mb-3 text-xs font-extrabold uppercase tracking-[0.05em] text-[var(--muted)]">
            {copy.sourcesTitle} ({articleItems.length})
          </h2>
          <div className="space-y-3">
            {articleItems.map((item) => (
              <div
                key={item.id}
                className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]">
                  <span className="font-bold text-[var(--text)]">
                    {formatSourceAttribution(item.publisher_name, item.attribution_text)}
                  </span>
                  <span>{formatRelativeCat(item.published_at, locale)}</span>
                </div>
                <h3 className="mt-1 text-sm font-bold text-[var(--text)]">{item.title}</h3>
                {item.excerpt && (
                  <p className="mt-1 text-sm leading-relaxed text-[var(--muted)]">{item.excerpt}</p>
                )}
                {item.canonical_url && /^https?:\/\//i.test(item.canonical_url) && (
                  <a
                    href={item.canonical_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-2.5 inline-flex min-h-[36px] items-center gap-1 text-xs font-bold text-[var(--primary)] hover:underline"
                  >
                    <span>{copy.readSource}</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Strictly gated Plain-Language Prediction Card(s) */}
      {visiblePredictionCards.length > 0 && (
        <section className="mt-7 space-y-4">
          {visiblePredictionCards.map((card) => (
            <PredictionCard
              key={card.link_id}
              card={card}
              locale={locale}
              requirePhoneVerification={requirePhoneVerification}
              onVerifyPhone={onVerifyPhone}
              onConfirmOption={onConfirmPrediction}
              onOpenMarket={onOpenMarket}
            />
          ))}
        </section>
      )}

      {/* Interactive Community Discussion */}
      <section id="story-comments" className="mt-8 border-t border-[var(--line)] pt-6">
        <h2 className="mb-3 flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.05em] text-[var(--muted)]">
          <MessageSquare className="h-3.5 w-3.5" />
          <span>
            {copy.discussionTitle}
            {commentsCount > 0 ? ` (${commentsCount})` : ''}
          </span>
        </h2>

        <form onSubmit={(e) => void handlePostComment(e)} className="mb-5 space-y-2">
          <label className="sr-only" htmlFor="story-comment-input">
            {copy.writeComment}
          </label>
          <textarea
            id="story-comment-input"
            data-testid="story-comment-input"
            value={commentBody}
            onChange={(e) => setCommentBody(e.target.value)}
            rows={2}
            maxLength={800}
            placeholder={copy.writeComment}
            className="w-full rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:border-[var(--primary)] focus:outline-none"
          />
          <div className="flex items-center justify-between gap-2">
            {commentError ? (
              <p className="text-xs font-semibold text-[var(--no)]">{commentError}</p>
            ) : (
              <span />
            )}
            <button
              type="submit"
              disabled={commentBusy || !commentBody.trim()}
              data-testid="story-comment-submit"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-[10px] bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)] disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
              <span>{copy.postComment}</span>
            </button>
          </div>
        </form>

        {story.community_posts.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">{copy.noCommentsYet}</p>
        ) : (
          <div className="space-y-3">
            {story.community_posts.map((post) => (
              <div
                key={post.id}
                data-testid={`story-comment-item-${post.id}`}
                className="rounded-[12px] border border-[var(--line)] bg-[var(--field)]/45 p-4"
              >
                <div className="flex items-center justify-between text-xs text-[var(--muted)]">
                  <span className="font-bold text-[var(--text)]">
                    {post.author_name || post.author_handle}
                  </span>
                  <span>{formatRelativeCat(post.created, locale)}</span>
                </div>
                <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-[var(--text)]">
                  {post.body}
                </p>

                <div className="mt-2 flex flex-wrap items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void handleLikePost(post.id)}
                    aria-pressed={Boolean(post.liked_by_me)}
                    className={`inline-flex min-h-[38px] items-center gap-1 rounded-[8px] px-2.5 text-xs font-semibold hover:bg-[var(--surface)] ${
                      post.liked_by_me ? 'text-[var(--primary)]' : 'text-[var(--muted)]'
                    }`}
                  >
                    <Heart className={`h-3.5 w-3.5 ${post.liked_by_me ? 'fill-current' : ''}`} />
                    <span className="tabular-nums">{post.likes_count ?? 0}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setReplyingToId(replyingToId === post.id ? null : post.id);
                      setReplyBody('');
                    }}
                    className="inline-flex min-h-[38px] items-center gap-1 rounded-[8px] px-2.5 text-xs font-semibold text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--text)]"
                  >
                    <MessageCircle className="h-3.5 w-3.5" />
                    <span>{copy.reply}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setReportingPostId(reportingPostId === post.id ? null : post.id);
                      setPostReportReason('');
                    }}
                    className="ml-auto inline-flex min-h-[38px] items-center gap-1 rounded-[8px] px-2.5 text-xs font-semibold text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--text)]"
                  >
                    <Flag className="h-3 w-3" />
                    <span>{copy.report}</span>
                  </button>
                </div>

                {reportingPostId === post.id && (
                  <div className="mt-2 flex flex-col gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] p-2.5 sm:flex-row">
                    <input
                      type="text"
                      value={postReportReason}
                      onChange={(e) => setPostReportReason(e.target.value)}
                      placeholder={copy.reportReasonPlaceholder}
                      className="min-h-[40px] flex-1 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs text-[var(--text)] focus:border-[var(--primary)] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={postReportReason.trim().length < 3}
                      onClick={() => void handleReportPost(post.id)}
                      className="min-h-[40px] rounded-[8px] bg-[var(--primary)] px-3 text-xs font-bold text-[var(--on-primary)] disabled:opacity-50"
                    >
                      {copy.submitReport}
                    </button>
                  </div>
                )}

                {replyingToId === post.id && (
                  <div className="mt-2.5 flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      value={replyBody}
                      onChange={(e) => setReplyBody(e.target.value)}
                      placeholder={copy.writeComment}
                      className="min-h-[42px] flex-1 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-sm text-[var(--text)] focus:border-[var(--primary)] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={commentBusy || !replyBody.trim()}
                      onClick={() => void handlePostReply(post.id)}
                      className="min-h-[42px] rounded-[8px] bg-[var(--primary)] px-3.5 text-xs font-bold text-[var(--on-primary)] disabled:opacity-50"
                    >
                      {copy.reply}
                    </button>
                  </div>
                )}

                {(post.replies ?? []).length > 0 && (
                  <div className="mt-3 space-y-2 border-t border-[var(--line)]/60 pl-3 pt-2.5">
                    {post.replies!.map((rep) => (
                      <div key={rep.id} className="text-sm">
                        <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
                          <span className="font-bold text-[var(--text)]">
                            {rep.author_name || rep.author_handle}
                          </span>
                          <span>{formatRelativeCat(rep.created, locale)}</span>
                        </div>
                        <p className="mt-0.5 text-sm text-[var(--text)]">{rep.body}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </article>
  );
};
