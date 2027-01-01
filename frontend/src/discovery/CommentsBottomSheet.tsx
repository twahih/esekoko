import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Flag,
  Heart,
  Send,
  Trash2,
  X,
} from 'lucide-react';
import type { ExchangeServices } from '../api/services';
import type { Locale } from '../i18n';
import {
  deleteSocialPost,
  fetchStoryComments,
  postStoryComment,
  reportSocialPost,
  togglePostLike,
} from './discoveryApi';
import { resolveClusterLogoSrc } from './mediaUrl';
import {
  cleanPublisherLabel,
  formatRelativeCat,
  getDiscoveryCopy,
  getPublisherInitials,
  pickLocalizedText,
} from './predictionMath';
import { SourceLogo } from './SourceLogo';
import type { DiscoveryCommunityPost, DiscoveryStoryCluster } from './types';

const QUICK_EMOJIS = ['❤️', '🙌', '🔥', '👏', '😢', '😍', '😮', '😂'];

const USER_AVATAR_TONES = [
  'bg-[#2b6f57] text-[#e9fff5]',
  'bg-[#355070] text-[#ebf4ff]',
  'bg-[#6d597a] text-[#f9efff]',
  'bg-[#b56576] text-[#fff1f4]',
  'bg-[#8f6c3e] text-[#fff7e6]',
  'bg-[#2f667a] text-[#eafaff]',
];

function avatarToneFor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) {
    h = (h * 31 + seed.charCodeAt(i)) | 0;
  }
  return USER_AVATAR_TONES[Math.abs(h) % USER_AVATAR_TONES.length];
}

function compactTimeAgo(epochSeconds: number, locale: Locale): string {
  const diffSec = Math.max(0, Math.floor(Date.now() / 1000 - epochSeconds));
  if (diffSec < 60) {
    return locale === 'fr' ? "à l'instant" : locale === 'rw' ? 'ubu' : 'now';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d`;
  return formatRelativeCat(epochSeconds, locale);
}

export interface CommentsBottomSheetProps {
  open: boolean;
  cluster: DiscoveryStoryCluster | null;
  services: ExchangeServices;
  locale: Locale;
  currentUserId?: number | null;
  currentUserName?: string | null;
  onClose: () => void;
  onCommentCountChange?: (clusterId: number, nextCount: number) => void;
  onOpenStory?: (clusterId: number) => void;
  onNotify?: (msg: string) => void;
  /** 'sheet' = bottom sheet (default for feed); 'drawer' = mobile bottom sheet + desktop right slide-in drawer */
  variant?: 'sheet' | 'drawer';
}

/**
 * Instagram / TikTok-style fly-in bottom-sheet comments drawer for Discover.
 * Opens directly over the feed listing without navigating away to the article page.
 */
export const CommentsBottomSheet: React.FC<CommentsBottomSheetProps> = ({
  open,
  cluster,
  services,
  locale,
  currentUserId = null,
  currentUserName = null,
  onClose,
  onCommentCountChange,
  onOpenStory,
  onNotify,
  variant = 'sheet',
}) => {
  const copy = getDiscoveryCopy(locale);
  const [sort, setSort] = useState<'top' | 'newest'>('top');
  const [comments, setComments] = useState<DiscoveryCommunityPost[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [draft, setDraft] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [replyTarget, setReplyTarget] = useState<{ id: number; author: string } | null>(null);
  const [expandedThreads, setExpandedThreads] = useState<Record<number, boolean>>({});
  const [reportingId, setReportingId] = useState<number | null>(null);
  const [reportReason, setReportReason] = useState('');

  // Slide-up enter state + touch/pointer drag-to-dismiss state
  const [entered, setEntered] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartYRef = useRef<number | null>(null);
  const dragStartTimeRef = useRef<number>(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const prevFocusedRef = useRef<HTMLElement | null>(null);

  const clusterId = cluster?.id ?? null;
  const isDrawer = variant === 'drawer';

  // Trigger compositor slide-in animation + manage keyboard focus on open/close
  useEffect(() => {
    if (!open) {
      setEntered(false);
      setDragOffsetY(0);
      setIsDragging(false);
      const restore = prevFocusedRef.current;
      prevFocusedRef.current = null;
      if (restore && typeof restore.focus === 'function' && document.contains(restore)) {
        restore.focus();
      }
      return;
    }
    prevFocusedRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const raf = window.requestAnimationFrame(() => {
      setEntered(true);
      inputRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  // Lock background scroll while sheet is visible + Escape to close
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKey);
    };
  }, [open, onClose]);

  const loadComments = useCallback(
    async (cid: number, sortOrder: 'top' | 'newest') => {
      if (services.core.kind !== 'backend') {
        setComments(cluster?.community_posts ?? []);
        setTotalCount(cluster?.comments_count ?? cluster?.community_posts?.length ?? 0);
        return;
      }
      setLoading(true);
      setLoadError(null);
      try {
        const res = await fetchStoryComments(services.http, cid, sortOrder, 50);
        const list = res.items ?? [];
        const computedTotal =
          typeof res.total_count === 'number'
            ? res.total_count
            : list.reduce((acc, it) => acc + 1 + (it.replies?.length ?? it.reply_count ?? 0), 0);
        setComments(list);
        setTotalCount(computedTotal);
        onCommentCountChange?.(cid, computedTotal);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'Could not load comments');
      } finally {
        setLoading(false);
      }
    },
    [services, cluster, onCommentCountChange]
  );

  useEffect(() => {
    if (!open || !clusterId) return;
    setDraft('');
    setReplyTarget(null);
    setSubmitError(null);
    setReportingId(null);
    setReportReason('');
    setTotalCount(cluster?.comments_count ?? 0);
    void loadComments(clusterId, sort);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, clusterId, sort]);

  const storyTitle = useMemo(() => {
    if (!cluster) return '';
    return pickLocalizedText(locale, cluster.title_en, cluster.title_fr, cluster.title_rw);
  }, [cluster, locale]);

  const primaryItem = cluster?.items?.[0];
  const publisherName = cluster
    ? cleanPublisherLabel(
        primaryItem?.publisher_name || cluster.publishers?.[0] || copy.publisherFallback,
        primaryItem?.item_type
      )
    : '';
  const publisherLogoUrl = cluster ? resolveClusterLogoSrc(cluster) : null;

  const placeholderText = replyTarget
    ? locale === 'fr'
      ? `Répondre à ${replyTarget.author}...`
      : locale === 'rw'
        ? `Subiza ${replyTarget.author}...`
        : `Reply to ${replyTarget.author}...`
    : locale === 'fr'
      ? "Qu'en pensez-vous ?"
      : locale === 'rw'
        ? 'Urabitekerezaho iki?'
        : 'What do you think of this?';

  const headerLabel = useMemo(() => {
    if (totalCount <= 0) return copy.comments;
    if (locale === 'fr') return `${totalCount} commentaire${totalCount === 1 ? '' : 's'}`;
    if (locale === 'rw') return `Ibitekerezo ${totalCount}`;
    return `${totalCount} comment${totalCount === 1 ? '' : 's'}`;
  }, [totalCount, copy.comments, locale]);

  // Drag-down gesture on handle/header bar (disabled on desktop right-drawer)
  const onHandlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDrawer && typeof window !== 'undefined' && window.innerWidth >= 768) return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dragStartYRef.current = e.clientY;
    dragStartTimeRef.current = Date.now();
    setIsDragging(true);
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  };

  const onHandlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartYRef.current === null) return;
    const delta = e.clientY - dragStartYRef.current;
    setDragOffsetY(delta > 0 ? delta : Math.max(-18, delta * 0.15));
  };

  const onHandlePointerEnd = () => {
    if (dragStartYRef.current === null) return;
    const elapsed = Math.max(1, Date.now() - dragStartTimeRef.current);
    const velocity = dragOffsetY / elapsed;
    const shouldClose = dragOffsetY >= 96 || (dragOffsetY > 42 && velocity > 0.45);
    dragStartYRef.current = null;
    setIsDragging(false);
    if (shouldClose) {
      setDragOffsetY(0);
      onClose();
    } else {
      setDragOffsetY(0);
    }
  };

  const handleInsertEmoji = (emoji: string) => {
    setDraft((prev) => `${prev}${emoji}`);
    inputRef.current?.focus();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!clusterId || !draft.trim() || submitting) return;
    setSubmitting(true);
    setSubmitError(null);
    const body = draft.trim();
    const parentId = replyTarget?.id ?? null;
    try {
      const created = await postStoryComment(services.http, clusterId, body, parentId);
      const normalized: DiscoveryCommunityPost = {
        ...created,
        author_name: created.author_name || created.author_handle || currentUserName || 'You',
        author_handle: created.author_handle || created.author_name || currentUserName || 'You',
        likes_count: created.likes_count ?? 0,
        liked_by_me: false,
        replies: created.replies ?? [],
      };
      if (parentId) {
        setComments((prev) =>
          prev.map((c) =>
            c.id === parentId
              ? {
                  ...c,
                  reply_count: (c.reply_count ?? c.replies?.length ?? 0) + 1,
                  replies: [...(c.replies ?? []), normalized],
                }
              : c
          )
        );
        setExpandedThreads((prev) => ({ ...prev, [parentId]: true }));
      } else {
        setComments((prev) => [normalized, ...prev]);
      }
      const nextTotal = totalCount + 1;
      setTotalCount(nextTotal);
      onCommentCountChange?.(clusterId, nextTotal);
      setDraft('');
      setReplyTarget(null);
    } catch (err) {
      setSubmitError(
        err instanceof Error ? err.message : 'Sign in or try again to post your comment.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleLike = async (postId: number) => {
    const patchPost = (list: DiscoveryCommunityPost[]): DiscoveryCommunityPost[] =>
      list.map((p) => {
        const hit = p.id === postId;
        return {
          ...p,
          ...(hit
            ? {
                liked_by_me: !p.liked_by_me,
                likes_count: Math.max(0, (p.likes_count ?? 0) + (p.liked_by_me ? -1 : 1)),
              }
            : {}),
          replies: p.replies ? patchPost(p.replies) : p.replies,
        };
      });

    const snapshot = comments;
    setComments((prev) => patchPost(prev));
    try {
      const res = await togglePostLike(services.http, postId);
      const syncPost = (list: DiscoveryCommunityPost[]): DiscoveryCommunityPost[] =>
        list.map((p) => ({
          ...p,
          ...(p.id === postId
            ? { liked_by_me: res.liked_by_me, likes_count: res.likes_count }
            : {}),
          replies: p.replies ? syncPost(p.replies) : p.replies,
        }));
      setComments((prev) => syncPost(prev));
    } catch {
      setComments(snapshot);
    }
  };

  const handleDeleteComment = async (postId: number, parentId?: number | null) => {
    if (!clusterId) return;
    try {
      await deleteSocialPost(services.http, postId);
      let removedCount = 1;
      if (parentId) {
        setComments((prev) =>
          prev.map((c) =>
            c.id === parentId
              ? {
                  ...c,
                  replies: (c.replies ?? []).filter((r) => r.id !== postId),
                  reply_count: Math.max(0, (c.reply_count ?? c.replies?.length ?? 1) - 1),
                }
              : c
          )
        );
      } else {
        const target = comments.find((c) => c.id === postId);
        removedCount = 1 + (target?.replies?.length ?? target?.reply_count ?? 0);
        setComments((prev) => prev.filter((c) => c.id !== postId));
      }
      const nextTotal = Math.max(0, totalCount - removedCount);
      setTotalCount(nextTotal);
      onCommentCountChange?.(clusterId, nextTotal);
      onNotify?.(locale === 'fr' ? 'Commentaire supprimé' : 'Comment deleted');
    } catch {
      // ignore
    }
  };

  const handleReportSubmit = async (postId: number) => {
    const trimmed = reportReason.trim();
    if (trimmed.length < 3) return;
    try {
      await reportSocialPost(services.http, postId, trimmed);
      setReportingId(null);
      setReportReason('');
      onNotify?.(copy.reportSubmitted);
    } catch {
      // ignore
    }
  };

  if (!open || !cluster) return null;

  const dragInlineStyle: React.CSSProperties | undefined = isDragging
    ? {
        transform: `translate3d(0, ${dragOffsetY}px, 0)`,
        transition: 'none',
      }
    : undefined;

  const panelTransformClass = isDrawer
    ? entered
      ? 'translate-y-0 md:translate-x-0'
      : 'translate-y-full md:translate-y-0 md:translate-x-full'
    : entered
      ? 'translate-y-0'
      : 'translate-y-full';

  const userInitials = getPublisherInitials(currentUserName || 'You');

  const renderCommentRow = (post: DiscoveryCommunityPost, isReply = false, parentId?: number) => {
    const authorName = post.author_name || post.author_handle || 'Reader';
    const initials = getPublisherInitials(authorName);
    const tone = avatarToneFor(authorName);
    const liked = Boolean(post.liked_by_me);
    const likesCount = post.likes_count ?? 0;
    const canDelete = Boolean(
      currentUserId && post.author_id && Number(post.author_id) === Number(currentUserId)
    );
    const replies = post.replies ?? [];
    const threadExpanded = Boolean(expandedThreads[post.id]);

    return (
      <div
        key={post.id}
        data-testid={`sheet-comment-${post.id}`}
        className={isReply ? 'pt-2.5' : 'py-3'}
      >
        <div className="flex items-start gap-3">
          {/* User Avatar */}
          <span
            aria-hidden="true"
            className={`mt-0.5 flex shrink-0 items-center justify-center rounded-full font-extrabold ${tone} ${
              isReply ? 'h-7 w-7 text-[10px]' : 'h-9 w-9 text-[12px]'
            }`}
          >
            {initials}
          </span>

          {/* Body Column */}
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="truncate text-[13px] font-bold text-[var(--text)]">
                {authorName}
              </span>
              <span className="shrink-0 text-[12px] text-[var(--muted)]">
                {compactTimeAgo(post.created, locale)}
              </span>
            </div>

            <p className="mt-0.5 whitespace-pre-line break-words text-[14px] leading-[1.45] text-[var(--text)]/95">
              {post.body}
            </p>

            {/* Quiet inline actions: Reply, Report, Delete */}
            <div className="mt-1 flex flex-wrap items-center gap-3">
              {!isReply && (
                <button
                  type="button"
                  onClick={() => {
                    setReplyTarget({ id: post.id, author: authorName });
                    inputRef.current?.focus();
                  }}
                  className="min-h-[28px] text-[12px] font-semibold text-[var(--muted)] hover:text-[var(--text)]"
                >
                  {copy.reply}
                </button>
              )}

              {canDelete ? (
                <button
                  type="button"
                  onClick={() => void handleDeleteComment(post.id, parentId)}
                  aria-label="Delete comment"
                  className="inline-flex min-h-[28px] items-center gap-1 text-[12px] font-medium text-[var(--muted)] hover:text-[var(--no)]"
                >
                  <Trash2 className="h-3 w-3" />
                  <span>{locale === 'fr' ? 'Supprimer' : 'Delete'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setReportingId(reportingId === post.id ? null : post.id);
                    setReportReason('');
                  }}
                  className="inline-flex min-h-[28px] items-center gap-1 text-[12px] font-medium text-[var(--muted)] hover:text-[var(--text)]"
                >
                  <Flag className="h-3 w-3" />
                  <span>{copy.report}</span>
                </button>
              )}
            </div>

            {reportingId === post.id && (
              <div className="mt-2 flex items-center gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--field)] p-2">
                <input
                  type="text"
                  value={reportReason}
                  onChange={(e) => setReportReason(e.target.value)}
                  placeholder={copy.reportReasonPlaceholder}
                  className="min-h-[36px] flex-1 bg-transparent px-2 text-xs text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={reportReason.trim().length < 3}
                  onClick={() => void handleReportSubmit(post.id)}
                  className="min-h-[34px] rounded-[8px] bg-[var(--primary)] px-3 text-xs font-bold text-[var(--on-primary)] disabled:opacity-45"
                >
                  {copy.submitReport}
                </button>
              </div>
            )}

            {/* Threaded replies toggle */}
            {!isReply && replies.length > 0 && (
              <div className="mt-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setExpandedThreads((prev) => ({ ...prev, [post.id]: !prev[post.id] }))
                  }
                  className="inline-flex min-h-[28px] items-center gap-1.5 text-[12px] font-semibold text-[var(--muted)] hover:text-[var(--text)]"
                >
                  <span className="inline-block h-[1px] w-5 bg-[var(--line)]" />
                  <span>
                    {threadExpanded
                      ? locale === 'fr'
                        ? 'Masquer les réponses'
                        : 'Hide replies'
                      : locale === 'fr'
                        ? `Voir ${replies.length} réponse${replies.length === 1 ? '' : 's'}`
                        : `View ${replies.length} repl${replies.length === 1 ? 'y' : 'ies'}`}
                  </span>
                  {threadExpanded ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>

                {threadExpanded && (
                  <div className="mt-1 border-l border-[var(--line)]/70 pl-3">
                    {replies.map((rep) => renderCommentRow(rep, true, post.id))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right-aligned Instagram/TikTok heart like trigger + tabular count */}
          <button
            type="button"
            onClick={() => void handleToggleLike(post.id)}
            aria-pressed={liked}
            aria-label={liked ? copy.liked : copy.like}
            className={`flex min-h-[44px] min-w-[44px] shrink-0 flex-col items-center justify-start pt-0.5 transition-transform active:scale-90 ${
              liked ? 'text-[var(--primary)]' : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <Heart className={`h-[18px] w-[18px] ${liked ? 'fill-current' : ''}`} />
            {likesCount > 0 && (
              <span className="mt-0.5 tabular-nums text-[11px] font-semibold">
                {likesCount}
              </span>
            )}
          </button>
        </div>
      </div>
    );
  };

  return (
    <div
      className={
        isDrawer
          ? 'fixed inset-0 z-50 flex items-end justify-center md:items-stretch md:justify-end'
          : 'fixed inset-0 z-50 flex items-end justify-center md:p-4'
      }
      role="dialog"
      aria-modal="true"
      aria-label={copy.comments}
      data-testid="comments-bottom-sheet"
      data-variant={variant}
    >
      {/* Dimmed backdrop */}
      <button
        type="button"
        aria-label={copy.cancel}
        onClick={onClose}
        className={`absolute inset-0 bg-black/60 backdrop-blur-[2px] transition-opacity duration-200 motion-reduce:transition-none ${
          entered ? 'opacity-100' : 'opacity-0'
        }`}
      />

      {/* Rounded-top bottom sheet on mobile; right slide-in drawer on desktop when variant='drawer' */}
      <div
        style={dragInlineStyle}
        className={`relative z-10 flex w-full flex-col overflow-hidden bg-[var(--surface)] shadow-2xl transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none ${panelTransformClass} ${
          isDrawer
            ? 'h-[82dvh] max-h-[720px] rounded-t-[24px] border-t border-white/10 md:h-full md:max-h-none md:w-[440px] md:max-w-[92vw] md:rounded-none md:border-l md:border-t-0 md:border-[var(--line)]'
            : 'h-[78dvh] max-h-[680px] rounded-t-[24px] border-t border-white/10 md:h-[76vh] md:max-w-[520px] md:rounded-[24px] md:border md:border-white/10'
        }`}
      >
        {/* Drag handle & Header */}
        <div
          onPointerDown={onHandlePointerDown}
          onPointerMove={onHandlePointerMove}
          onPointerUp={onHandlePointerEnd}
          onPointerCancel={onHandlePointerEnd}
          className="shrink-0 select-none touch-none border-b border-[var(--line)]/80 bg-[var(--surface)] px-4 pb-2.5 pt-2.5"
        >
          <div
            className={`mx-auto mb-2.5 h-1.5 w-10 rounded-full bg-[var(--muted)]/40 ${
              isDrawer ? 'md:hidden' : ''
            }`}
          />

          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
            {/* Sort toggle (TikTok-inspired) */}
            <div className="flex justify-start">
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => setSort((s) => (s === 'top' ? 'newest' : 'top'))}
                data-testid="comments-sort-toggle"
                className="inline-flex min-h-[36px] items-center rounded-full px-2.5 text-[12px] font-semibold text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
              >
                {sort === 'top'
                  ? locale === 'fr'
                    ? 'Top'
                    : 'Top'
                  : locale === 'fr'
                    ? 'Récents'
                    : 'Newest'}
              </button>
            </div>

            <h2 className="truncate text-center text-[15px] font-extrabold tracking-[-0.01em] tabular-nums text-[var(--text)]">
              {headerLabel}
            </h2>

            <div className="flex justify-end">
              <button
                type="button"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={onClose}
                aria-label="Close comments"
                data-testid="comments-sheet-close"
                className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
        </div>

        {/* Compact Story Context Row */}
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[var(--line)]/60 bg-[var(--field)]/35 px-4 py-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <SourceLogo
              name={publisherName}
              logoUrl={publisherLogoUrl}
              sourceId={primaryItem?.data_source_id}
              size="sm"
            />
            <div className="min-w-0">
              <p className="truncate text-[11px] font-semibold text-[var(--muted)]">
                {publisherName}
              </p>
              <p className="truncate text-[12.5px] font-bold text-[var(--text)]">
                {storyTitle}
              </p>
            </div>
          </div>
          {onOpenStory && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenStory(cluster.id);
              }}
              className="shrink-0 rounded-full px-2.5 py-1.5 text-[11.5px] font-bold text-[var(--primary)] hover:bg-[var(--primary)]/10"
            >
              {locale === 'fr' ? 'Lire' : 'Read'}
            </button>
          )}
        </div>

        {/* Scrollable Comments List */}
        <div className="flex-1 overflow-y-auto overscroll-contain px-4">
          {loading ? (
            <div className="space-y-4 py-4">
              {[1, 2, 3].map((k) => (
                <div key={k} className="flex items-start gap-3">
                  <div className="h-9 w-9 shrink-0 animate-pulse rounded-full bg-[var(--field)]" />
                  <div className="flex-1 space-y-1.5 pt-0.5">
                    <div className="h-3 w-28 animate-pulse rounded bg-[var(--field)]" />
                    <div className="h-3.5 w-4/5 animate-pulse rounded bg-[var(--field)]" />
                  </div>
                </div>
              ))}
            </div>
          ) : loadError ? (
            <div className="py-10 text-center text-sm text-[var(--no)]">{loadError}</div>
          ) : comments.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-14 text-center">
              <p className="text-[15px] font-extrabold text-[var(--text)]">
                {locale === 'fr' ? 'Aucun commentaire' : 'No comments yet'}
              </p>
              <p className="mt-1 text-[13px] text-[var(--muted)]">
                {copy.noCommentsYet}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-[var(--line)]/40 pb-4">
              {comments.map((post) => renderCommentRow(post))}
            </div>
          )}
        </div>

        {/* Pinned Bottom Composer (Instagram-style quick emoji bar + pill input) */}
        <div
          className="shrink-0 border-t border-[var(--line)] bg-[var(--surface)] px-3 pt-2"
          style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
        >
          {replyTarget && (
            <div className="mb-1.5 flex items-center justify-between rounded-[10px] bg-[var(--field)] px-3 py-1.5 text-[12px] text-[var(--muted)]">
              <span className="truncate">
                {locale === 'fr' ? 'Réponse à' : 'Replying to'}{' '}
                <strong className="text-[var(--text)]">{replyTarget.author}</strong>
              </span>
              <button
                type="button"
                onClick={() => setReplyTarget(null)}
                aria-label="Cancel reply"
                className="ml-2 text-[var(--muted)] hover:text-[var(--text)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          {/* Quick emoji reaction row */}
          <div className="mb-2 flex items-center justify-between gap-1 px-1">
            {QUICK_EMOJIS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => handleInsertEmoji(emoji)}
                aria-label={`Insert ${emoji}`}
                className="flex h-9 w-9 items-center justify-center rounded-full text-[20px] transition-transform hover:bg-[var(--field)] active:scale-125"
              >
                {emoji}
              </button>
            ))}
          </div>

          {submitError && (
            <p className="mb-1.5 px-2 text-[12px] font-semibold text-[var(--no)]">
              {submitError}
            </p>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--primary)]/15 text-[12px] font-extrabold text-[var(--primary)] ring-1 ring-[var(--primary)]/25"
            >
              {userInitials}
            </span>

            <div className="flex min-h-[44px] flex-1 items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--field)] pl-4 pr-1.5 focus-within:border-[var(--primary)]/70">
              <input
                ref={inputRef}
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={800}
                placeholder={placeholderText}
                data-testid="comments-sheet-input"
                className="min-w-0 flex-1 bg-transparent py-2 text-[14px] text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
              />

              <button
                type="submit"
                disabled={submitting || !draft.trim()}
                aria-label={copy.postComment}
                data-testid="comments-sheet-submit"
                className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-all active:scale-95 ${
                  draft.trim()
                    ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                    : 'bg-transparent text-[var(--muted)]/60'
                }`}
              >
                <Send className="h-4 w-4" />
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
