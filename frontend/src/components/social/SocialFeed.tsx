import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Ban,
  Bookmark,
  ChevronDown,
  Flag,
  Heart,
  MessageCircle,
  MoreHorizontal,
  Plus,
  Radio,
  Share2,
  X,
} from 'lucide-react';
import type {
  AttachablePositionOption,
  SocialActivityItem,
  SocialChatMessage,
  SocialGifItem,
  SocialHubTab,
  SocialPositionBadge,
  SocialPost,
  SocialProfileSummary,
  SocialTargetType,
} from '../../social/socialTypes';
import { SOCIAL_MAX_POST_LEN } from '../../social/socialTypes';
import {
  blockMockUser,
  createMockSocialPost,
  filterMockActivity,
  formatRelativeTime,
  getMockProfile,
  listMockChatMessages,
  listMockSocialPosts,
  reportMockPost,
  searchMockGifs,
  sendMockChatMessage,
  subscribeSocialUpdates,
  toggleMockFollow,
  toggleMockLike,
  toggleMockSave,
} from '../../social/socialStore';
import { formatMoney, formatNumber, type Locale } from '../../i18n';
import { useOptionalBackendBridge } from '../../api/ExchangeServicesContext';
import { GifPicker } from './GifPicker';
import { LiveChatDrawer } from './LiveChatDrawer';
import { PositionsPickerModal } from './PositionsPickerModal';
import { ReplyModal } from './ReplyModal';
import { TraderProfileModal, type TraderProfileTab } from './TraderProfileModal';
import {
  ComboEmbedCard,
  PositionBadgeButton,
  PositionEmbedCard,
  SafeMentionText,
} from './PositionEmbedCard';

export interface SocialFeedProps {
  targetType: SocialTargetType;
  targetId: string;
  targetTitle: string;
  viewerId: string;
  viewerHandle: string;
  isSignedIn: boolean;
  locale?: Locale;
  positions?: AttachablePositionOption[];
  seedPosts?: SocialPost[];
  activityItems?: SocialActivityItem[];
  onNotify?: (message: string) => void;
  onRequireAuth?: () => void;
  onRequestMarket?: () => void;
  onOpenMarket?: (marketId: string, label?: string) => void;
  onOpenSocialHub?: (tab: SocialHubTab) => void;
  /** Externally controlled live chat drawer trigger (e.g. header Live chat pill). */
  liveChatOpenExternal?: boolean;
  onLiveChatOpenChange?: (open: boolean) => void;
  /** Optional ref for focusing composer input from header icon. */
  composerInputRef?: React.RefObject<HTMLInputElement | null>;
}

const MIN_AMOUNT_OPTIONS = [
  { label: 'Minimum amount', value: 0 },
  { label: '1,000+ RWF', value: 1000 },
  { label: '5,000+ RWF', value: 5000 },
  { label: '10,000+ RWF', value: 10000 },
  { label: '50,000+ RWF', value: 50000 },
];

const REPORT_REASONS = [
  'Spam or repetitive promotion',
  'Harassment or hate speech',
  'Misinformation / fake resolution claim',
  'Market manipulation or solicitation',
];

async function copyShareLink(url: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(url);
      return true;
    }
  } catch {
    // Fallback below.
  }
  try {
    const el = document.createElement('textarea');
    el.value = url;
    el.setAttribute('readonly', '');
    el.style.position = 'fixed';
    el.style.opacity = '0';
    document.body.appendChild(el);
    el.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(el);
    return ok;
  } catch {
    return false;
  }
}

function mapBackendPost(raw: Record<string, unknown>): SocialPost {
  const createdRaw = Number(raw.created ?? Date.now() / 1000);
  const createdAt = createdRaw < 1e12 ? createdRaw * 1000 : createdRaw;
  const rawPos = Array.isArray(raw.positions) ? raw.positions : [];
  const rawReps = Array.isArray(raw.replies) ? raw.replies : [];
  return {
    id: String(raw.id),
    targetType: String(raw.target_type ?? 'market') as SocialTargetType,
    targetId: String(raw.target_id ?? 'global'),
    parentId: raw.parent_id != null ? String(raw.parent_id) : null,
    authorId: String(raw.author_id ?? ''),
    authorHandle: String(raw.author_handle ?? 'trader'),
    body: String(raw.body ?? ''),
    gifUrl: raw.gif_url ? String(raw.gif_url) : null,
    gifTitle: raw.gif_title ? String(raw.gif_title) : null,
    positions: rawPos.map((p) => {
      const obj = p as Record<string, unknown>;
      return {
        marketId: String(obj.market_id ?? ''),
        label: String(obj.label ?? ''),
        side: obj.side === 'no' ? 'no' : 'yes',
        contracts: obj.contracts != null ? Number(obj.contracts) : undefined,
        costRwf: obj.cost_rwf != null ? Number(obj.cost_rwf) : null,
        chancePct: typeof obj.chance_pct === 'number' ? Number(obj.chance_pct) : null,
      };
    }),
    status: raw.status === 'hidden' ? 'hidden' : 'active',
    likesCount: Number(raw.likes_count ?? 0),
    replyCount: Number(raw.reply_count ?? rawReps.length),
    likedByMe: Boolean(raw.liked_by_me),
    savedByMe: Boolean(raw.saved_by_me),
    createdAt,
    replies: rawReps.map((r) => mapBackendPost(r as Record<string, unknown>)),
  };
}

/**
 * Reusable Social & Activity section shared across NBA and all other markets/events.
 * Preserves the exact Esekoko/Kalshi mock visual structure and tokens.
 */
export const SocialFeed: React.FC<SocialFeedProps> = ({
  targetType,
  targetId,
  targetTitle,
  viewerId,
  viewerHandle,
  isSignedIn,
  locale = 'en',
  positions = [],
  seedPosts,
  activityItems = [],
  onNotify,
  onRequireAuth,
  onRequestMarket,
  onOpenMarket,
  onOpenSocialHub,
  liveChatOpenExternal,
  onLiveChatOpenChange,
  composerInputRef,
}) => {
  const bridge = useOptionalBackendBridge();
  const isBackend = bridge?.services.core.kind === 'backend';

  const [socialTab, setSocialTab] = useState<'social' | 'activity'>('social');
  const [socialScope, setSocialScope] = useState<'event' | 'all'>('event');
  const [minAmount, setMinAmount] = useState(0);
  const [commentDraft, setCommentDraft] = useState('');
  const [selectedGif, setSelectedGif] = useState<SocialGifItem | null>(null);
  const [gifPickerOpen, setGifPickerOpen] = useState(false);
  const [positionsModalOpen, setPositionsModalOpen] = useState(false);
  const [selectedPosMarketIds, setSelectedPosMarketIds] = useState<string[]>([]);
  const [replyTarget, setReplyTarget] = useState<SocialPost | null>(null);
  const [menuPostId, setMenuPostId] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<SocialPost | null>(null);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportCustom, setReportCustom] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [posts, setPosts] = useState<SocialPost[]>([]);
  const [activity, setActivity] = useState<SocialActivityItem[]>(activityItems);
  const [internalChatOpen, setInternalChatOpen] = useState(false);
  const [chatRoom, setChatRoom] = useState<{ scopeType: SocialTargetType; scopeId: string }>({
    scopeType: targetType,
    scopeId: targetId,
  });
  const [chatMessages, setChatMessages] = useState<SocialChatMessage[]>([]);
  const [chatMembersCount, setChatMembersCount] = useState(12);

  const [profileOpen, setProfileOpen] = useState(false);
  const [profileInitialTab, setProfileInitialTab] = useState<TraderProfileTab>('posts');
  const [profileSummary, setProfileSummary] = useState<SocialProfileSummary | null>(null);
  const [profilePosts, setProfilePosts] = useState<SocialPost[]>([]);
  const [profileReplies, setProfileReplies] = useState<SocialPost[]>([]);
  const [profileLikes, setProfileLikes] = useState<SocialPost[]>([]);

  const chatOpen = liveChatOpenExternal ?? internalChatOpen;
  const setChatOpen = useCallback(
    (next: boolean) => {
      if (onLiveChatOpenChange) onLiveChatOpenChange(next);
      else setInternalChatOpen(next);
    },
    [onLiveChatOpenChange]
  );

  const localInputRef = useRef<HTMLInputElement>(null);
  const inputRef = composerInputRef ?? localInputRef;

  const backendJson = useCallback(
    async (path: string, init?: RequestInit) => {
      if (!bridge?.services.http) {
        throw new Error('Backend HTTP client is unavailable.');
      }
      const method = (init?.method ?? 'GET').toUpperCase() as
        | 'GET'
        | 'POST'
        | 'PUT'
        | 'PATCH'
        | 'DELETE'
        | 'HEAD';
      let parsedBody: unknown = undefined;
      if (typeof init?.body === 'string' && init.body) {
        try {
          parsedBody = JSON.parse(init.body);
        } catch {
          parsedBody = init.body;
        }
      }
      try {
        return await bridge.services.http.request<Record<string, unknown>>(path, {
          method,
          body: parsedBody,
          headers: init?.headers as Record<string, string> | undefined,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Request failed. Please try again.';
        throw new Error(msg);
      }
    },
    [bridge]
  );

  const loadPosts = useCallback(async () => {
    if (isBackend) {
      try {
        const qs = new URLSearchParams({
          scope: socialScope,
          target_type: targetType,
          target_id: targetId,
        });
        const data = await backendJson(`/api/social/posts?${qs.toString()}`);
        const mapped = Array.isArray(data?.items)
          ? data.items.map((r: Record<string, unknown>) => mapBackendPost(r))
          : [];
        setPosts(mapped);
      } catch (err) {
        onNotify?.(err instanceof Error ? err.message : 'Could not load comments.');
      }
      return;
    }
    setPosts(
      listMockSocialPosts({
        viewerId: viewerId || 'guest',
        scope: socialScope,
        targetType,
        targetId,
        seedPosts,
      })
    );
  }, [backendJson, isBackend, onNotify, seedPosts, socialScope, targetId, targetType, viewerId]);

  const loadActivity = useCallback(async () => {
    if (isBackend) {
      try {
        const qs = new URLSearchParams({
          scope: socialScope,
          min_amount: String(minAmount),
        });
        if (/^\d+$/.test(targetId) && targetType === 'market') {
          qs.set('market_id', targetId);
        }
        const data = await backendJson(`/api/social/activity?${qs.toString()}`);
        const items: SocialActivityItem[] = Array.isArray(data?.items)
          ? data.items.map((r: Record<string, unknown>) => ({
              id: String(r.id),
              marketId: String(r.market_id),
              title: String(r.title ?? targetTitle),
              side: r.side === 'no' ? 'no' : 'yes',
              contracts: Number(r.contracts ?? 0),
              priceRwf: Number(r.price_rwf ?? 0),
              amountRwf: Number(r.amount_rwf ?? 0),
              createdAt: Number(r.created ?? Date.now() / 1000) * 1000,
            }))
          : [];
        setActivity(items);
      } catch {
        setActivity(filterMockActivity(activityItems, minAmount));
      }
      return;
    }
    setActivity(filterMockActivity(activityItems, minAmount));
  }, [activityItems, backendJson, isBackend, minAmount, socialScope, targetId, targetTitle, targetType]);

  const loadChat = useCallback(async () => {
    if (isBackend) {
      try {
        const qs = new URLSearchParams({
          scope_type: chatRoom.scopeType,
          scope_id: chatRoom.scopeId,
        });
        const data = await backendJson(`/api/social/chat?${qs.toString()}`);
        const items: SocialChatMessage[] = Array.isArray(data?.items)
          ? data.items.map((r: Record<string, unknown>) => ({
              id: String(r.id),
              scopeType: String(r.scope_type ?? 'global') as SocialTargetType,
              scopeId: String(r.scope_id ?? 'global'),
              authorId: String(r.author_id ?? ''),
              authorHandle: String(r.author_handle ?? 'trader'),
              body: String(r.body ?? ''),
              gifUrl: r.gif_url ? String(r.gif_url) : null,
              gifTitle: r.gif_title ? String(r.gif_title) : null,
              positions: Array.isArray(r.positions)
                ? (r.positions as Array<Record<string, unknown>>).map((p) => ({
                    marketId: String(p.market_id ?? ''),
                    label: String(p.label ?? ''),
                    side: p.side === 'no' ? 'no' : 'yes',
                  }))
                : [],
              createdAt: Number(r.created ?? Date.now() / 1000) * 1000,
            }))
          : [];
        setChatMessages(items);
        setChatMembersCount(Number(data?.members_count ?? 1));
      } catch {
        // Keep current messages on transient error.
      }
      return;
    }
    const res = listMockChatMessages({
      viewerId: viewerId || 'guest',
      scopeType: chatRoom.scopeType,
      scopeId: chatRoom.scopeId,
    });
    setChatMessages(res.items);
    setChatMembersCount(res.membersCount);
  }, [backendJson, chatRoom.scopeId, chatRoom.scopeType, isBackend, viewerId]);

  useEffect(() => {
    setChatRoom({ scopeType: targetType, scopeId: targetId });
  }, [targetId, targetType]);

  useEffect(() => {
    void loadPosts();
  }, [loadPosts]);

  useEffect(() => {
    if (socialTab === 'activity') void loadActivity();
  }, [loadActivity, socialTab]);

  useEffect(() => {
    if (chatOpen) void loadChat();
  }, [chatOpen, loadChat]);

  // Live updates: BroadcastChannel in mock mode; SSE + fallback poll in backend mode (when signed in).
  useEffect(() => {
    if (!isBackend) {
      return subscribeSocialUpdates(() => {
        void loadPosts();
        if (chatOpen) void loadChat();
      });
    }
    if (!isSignedIn) {
      return;
    }
    let es: EventSource | null = null;
    let fallbackPollInterval: number | null = null;
    const poll = () => {
      void loadPosts();
      if (chatOpen) void loadChat();
    };
    const stopFallbackPolling = () => {
      if (fallbackPollInterval === null) return;
      window.clearInterval(fallbackPollInterval);
      fallbackPollInterval = null;
    };
    const startFallbackPolling = () => {
      if (fallbackPollInterval !== null) return;
      fallbackPollInterval = window.setInterval(poll, 10_000);
    };
    try {
      const qs = new URLSearchParams({ target_type: targetType, target_id: targetId });
      es = new EventSource(`/api/social/stream?${qs.toString()}`, { withCredentials: true });
      es.onopen = stopFallbackPolling;
      es.onerror = startFallbackPolling;
      es.addEventListener('social_update', () => {
        void loadPosts();
        if (chatOpen) void loadChat();
      });
    } catch {
      startFallbackPolling();
    }
    return () => {
      es?.close();
      stopFallbackPolling();
    };
  }, [chatOpen, isBackend, isSignedIn, loadChat, loadPosts, targetId, targetType]);

  const searchGifs = useCallback(
    async (query: string): Promise<SocialGifItem[]> => {
      if (isBackend) {
        try {
          const data = await backendJson(`/api/social/gifs?q=${encodeURIComponent(query)}&limit=12`);
          if (Array.isArray(data?.items)) {
            return data.items.map((g: Record<string, unknown>) => ({
              id: String(g.id),
              title: String(g.title ?? 'GIF'),
              url: String(g.url),
              previewUrl: String(g.preview_url ?? g.url),
              width: Number(g.width ?? 320),
              height: Number(g.height ?? 180),
              provider: (g.provider === 'giphy' || g.provider === 'tenor' ? g.provider : 'local') as 'local' | 'giphy' | 'tenor',
            }));
          }
        } catch {
          // Fall back to local catalog.
        }
      }
      return searchMockGifs(query, 12);
    },
    [backendJson, isBackend]
  );

  const selectedBadges: SocialPositionBadge[] = useMemo(() => {
    return selectedPosMarketIds
      .map((mid) => positions.find((p) => p.marketId === mid))
      .filter((p): p is AttachablePositionOption => Boolean(p))
      .map((p) => ({
        marketId: p.marketId,
        label: `${p.side === 'yes' ? 'Yes' : 'No'} · ${p.title.slice(0, 26)}`,
        side: p.side,
        contracts: p.contracts,
        costRwf: p.costRwf ?? null,
      }));
  }, [positions, selectedPosMarketIds]);

  const requireSignedIn = (): boolean => {
    if (!isSignedIn) {
      onRequireAuth?.();
      onNotify?.('Sign in to participate in Social.');
      return false;
    }
    return true;
  };

  const handlePostComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSignedIn()) return;
    if (!commentDraft.trim() && !selectedGif) return;
    setSubmitting(true);
    try {
      if (isBackend) {
        await backendJson('/api/social/posts', {
          method: 'POST',
          body: JSON.stringify({
            target_type: targetType,
            target_id: targetId,
            body: commentDraft,
            gif_url: selectedGif?.url ?? null,
            gif_title: selectedGif?.title ?? null,
            attach_market_ids: selectedPosMarketIds
              .filter((id) => /^\d+$/.test(id))
              .map((id) => Number(id)),
          }),
        });
        await loadPosts();
      } else {
        const res = createMockSocialPost({
          viewerId,
          viewerHandle,
          targetType,
          targetId,
          targetTitle,
          body: commentDraft,
          gif: selectedGif,
          positions: selectedBadges,
        });
        if (!res.ok) {
          onNotify?.(res.error);
          return;
        }
        await loadPosts();
      }
      setCommentDraft('');
      setSelectedGif(null);
      setSelectedPosMarketIds([]);
      setGifPickerOpen(false);
      onNotify?.(isBackend ? 'Comment posted.' : 'Comment saved locally (mock mode).');
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Could not post comment.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReplySubmit = async (body: string, gif: SocialGifItem | null): Promise<boolean> => {
    if (!replyTarget || !requireSignedIn()) return false;
    try {
      if (isBackend) {
        await backendJson('/api/social/posts', {
          method: 'POST',
          body: JSON.stringify({
            target_type: replyTarget.targetType,
            target_id: replyTarget.targetId,
            parent_id: Number(replyTarget.id),
            body,
            gif_url: gif?.url ?? null,
            gif_title: gif?.title ?? null,
          }),
        });
        await loadPosts();
      } else {
        const res = createMockSocialPost({
          viewerId,
          viewerHandle,
          targetType: replyTarget.targetType,
          targetId: replyTarget.targetId,
          targetTitle,
          parentId: replyTarget.id,
          body,
          gif,
        });
        if (!res.ok) {
          onNotify?.(res.error);
          return false;
        }
        await loadPosts();
      }
      onNotify?.(isBackend ? 'Reply posted.' : 'Reply saved locally (mock mode).');
      return true;
    } catch (err) {
      onNotify?.(err instanceof Error ? err.message : 'Could not post reply.');
      return false;
    }
  };

  const handleToggleLike = async (post: SocialPost) => {
    if (!requireSignedIn()) return;
    if (isBackend) {
      try {
        await backendJson(`/api/social/posts/${post.id}/like`, { method: 'POST' });
        await loadPosts();
      } catch (err) {
        onNotify?.(err instanceof Error ? err.message : 'Could not update like.');
      }
      return;
    }
    toggleMockLike(viewerId, post.id);
    await loadPosts();
  };

  const handleToggleSave = async (post: SocialPost) => {
    if (!requireSignedIn()) return;
    if (isBackend) {
      try {
        const res = await backendJson(`/api/social/posts/${post.id}/save`, { method: 'POST' });
        await loadPosts();
        onNotify?.(res?.saved_by_me ? 'Saved to bookmarks.' : 'Removed from bookmarks.');
      } catch (err) {
        onNotify?.(err instanceof Error ? err.message : 'Could not save comment.');
      }
      return;
    }
    const saved = toggleMockSave(viewerId, post.id);
    await loadPosts();
    onNotify?.(saved ? 'Saved locally (mock mode).' : 'Removed from saved.');
  };

  const handleShare = async (post?: SocialPost) => {
    const base = typeof window !== 'undefined' ? window.location.href.split('#')[0] : '';
    const link = post ? `${base}#social-${post.id}` : `${base}#social`;
    const ok = await copyShareLink(link);
    onNotify?.(ok ? 'Link copied to clipboard.' : `Share link: ${link}`);
  };

  const handleBlock = async (post: SocialPost) => {
    if (!requireSignedIn()) return;
    setMenuPostId(null);
    if (post.authorId === viewerId) {
      onNotify?.('You cannot block yourself.');
      return;
    }
    if (isBackend) {
      try {
        await backendJson(`/api/social/blocks/${post.authorId}`, { method: 'POST' });
        await loadPosts();
        onNotify?.(`Blocked @${post.authorHandle}.`);
      } catch (err) {
        onNotify?.(err instanceof Error ? err.message : 'Could not block user.');
      }
      return;
    }
    blockMockUser(viewerId, post.authorId);
    await loadPosts();
    onNotify?.(`Blocked @${post.authorHandle} locally.`);
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTarget || !requireSignedIn()) return;
    const finalReason = reportCustom.trim() ? `${reportReason}: ${reportCustom.trim()}` : reportReason;
    if (isBackend) {
      try {
        await backendJson(`/api/social/posts/${reportTarget.id}/report`, {
          method: 'POST',
          body: JSON.stringify({ reason: finalReason }),
        });
        setReportTarget(null);
        setReportCustom('');
        onNotify?.('Report submitted to moderation queue.');
      } catch (err) {
        onNotify?.(err instanceof Error ? err.message : 'Could not submit report.');
      }
      return;
    }
    const res = reportMockPost({
      post: reportTarget,
      reporterHandle: viewerHandle,
      reason: finalReason,
    });
    if (!res.ok) {
      onNotify?.(res.error);
      return;
    }
    setReportTarget(null);
    setReportCustom('');
    onNotify?.('Report sent to Admin Moderation Queue (mock mode).');
  };

  const handleSendChat = async (input: {
    scopeType: SocialTargetType;
    scopeId: string;
    body: string;
    gif: SocialGifItem | null;
    attachMarketIds: string[];
  }): Promise<boolean> => {
    if (!requireSignedIn()) return false;
    if (isBackend) {
      try {
        await backendJson('/api/social/chat', {
          method: 'POST',
          body: JSON.stringify({
            scope_type: input.scopeType,
            scope_id: input.scopeId,
            body: input.body,
            gif_url: input.gif?.url ?? null,
            gif_title: input.gif?.title ?? null,
            attach_market_ids: input.attachMarketIds
              .filter((id) => /^\d+$/.test(id))
              .map((id) => Number(id)),
          }),
        });
        await loadChat();
        return true;
      } catch (err) {
        onNotify?.(err instanceof Error ? err.message : 'Could not send chat message.');
        return false;
      }
    }
    const badges: SocialPositionBadge[] = input.attachMarketIds
      .map((mid) => positions.find((p) => p.marketId === mid))
      .filter((p): p is AttachablePositionOption => Boolean(p))
      .map((p) => ({
        marketId: p.marketId,
        label: `${p.side === 'yes' ? 'Yes' : 'No'} · ${p.contracts} picks`,
        side: p.side,
      }));
    const res = sendMockChatMessage({
      viewerId,
      viewerHandle,
      scopeType: input.scopeType,
      scopeId: input.scopeId,
      body: input.body,
      gif: input.gif,
      positions: badges,
    });
    if (!res.ok) {
      onNotify?.(res.error);
      return false;
    }
    await loadChat();
    return true;
  };

  const openProfile = async (
    authorId: string,
    handle: string,
    initialTab: TraderProfileTab = 'posts'
  ) => {
    setProfileInitialTab(initialTab);
    if (isBackend && /^\d+$/.test(authorId)) {
      try {
        const p = await backendJson(`/api/social/profiles/${authorId}`);
        setProfileSummary({
          userId: String(p.user_id),
          handle: String(p.handle),
          followers: Number(p.followers ?? 0),
          following: Number(p.following ?? 0),
          postsCount: Number(p.posts_count ?? 0),
          isFollowing: Boolean(p.is_following),
          recommended: Array.isArray(p.recommended)
            ? p.recommended.map((r: Record<string, unknown>) => ({
                userId: String(r.user_id),
                handle: String(r.handle),
                postsCount: Number(r.posts_count ?? 0),
                isFollowing: Boolean(r.is_following),
              }))
            : [],
        });
        setProfilePosts(posts.filter((x) => x.authorId === authorId));
        setProfileReplies([]);
        setProfileLikes([]);
        setProfileOpen(true);
        return;
      } catch {
        // Fall through to local view of visible posts.
      }
    }
    setProfileSummary(getMockProfile(viewerId || 'guest', handle, authorId));
    setProfilePosts(
      listMockSocialPosts({
        viewerId: viewerId || 'guest',
        scope: 'all',
        targetType,
        targetId,
        authorId,
      })
    );
    setProfileReplies(
      listMockSocialPosts({
        viewerId: viewerId || 'guest',
        scope: 'all',
        targetType,
        targetId,
        authorId,
        filter: 'replies',
      })
    );
    setProfileLikes(
      listMockSocialPosts({
        viewerId: viewerId || 'guest',
        scope: 'all',
        targetType,
        targetId,
        authorId,
        filter: 'likes',
      })
    );
    setProfileOpen(true);
  };

  const handleToggleFollow = async (targetUserId: string) => {
    if (!requireSignedIn()) return;
    if (isBackend && /^\d+$/.test(targetUserId)) {
      const currentlyFollowing =
        profileSummary?.userId === targetUserId
          ? profileSummary.isFollowing
          : Boolean(profileSummary?.recommended.find((r) => r.userId === targetUserId)?.isFollowing);
      try {
        await backendJson(`/api/social/follows/${targetUserId}`, {
          method: currentlyFollowing ? 'DELETE' : 'POST',
        });
        if (profileSummary) {
          await openProfile(profileSummary.userId, profileSummary.handle);
        }
      } catch (err) {
        onNotify?.(err instanceof Error ? err.message : 'Could not update follow.');
      }
      return;
    }
    toggleMockFollow(viewerId, targetUserId);
    if (profileSummary) {
      setProfileSummary(getMockProfile(viewerId, profileSummary.handle, profileSummary.userId));
    }
  };

  const remaining = SOCIAL_MAX_POST_LEN - commentDraft.length;

  return (
    <section className="space-y-4 pt-3" aria-label="Social and Activity">
      {/* Header matching existing NbaGameDetailView & Kalshi Screenshots 3 & 5 */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--line)] pb-2.5">
        <div className="flex items-center gap-5">
          {(['social', 'activity'] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => setSocialTab(tab)}
              className={`relative -mb-[11px] pb-2.5 text-[15px] font-extrabold capitalize transition-colors ${
                socialTab === tab ? 'text-[var(--text)]' : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {tab}
              {socialTab === tab && (
                <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--text)]" />
              )}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setChatOpen(true)}
            className="inline-flex h-7 items-center gap-1.5 rounded-full border border-[var(--line)] px-2.5 text-[11px] font-bold text-[var(--text)] hover:bg-[var(--field)]"
          >
            <Radio className="h-3 w-3 text-[#EF4444]" />
            <span>Live chat</span>
          </button>

          <div className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] bg-transparent p-0.5 text-xs font-bold">
            <button
              type="button"
              onClick={() => setSocialScope('event')}
              className={`rounded-full px-3 py-1 transition-colors ${
                socialScope === 'event' ? 'bg-[var(--field)] text-[var(--text)]' : 'text-[var(--muted)]'
              }`}
            >
              This event
            </button>
            <button
              type="button"
              onClick={() => setSocialScope('all')}
              className={`rounded-full px-3 py-1 transition-colors ${
                socialScope === 'all' ? 'bg-[var(--field)] text-[var(--text)]' : 'text-[var(--muted)]'
              }`}
            >
              All
            </button>
          </div>

          {socialTab === 'activity' && (
            <label className="relative inline-flex items-center">
              <select
                value={minAmount}
                onChange={(e) => setMinAmount(Number(e.target.value))}
                className="h-7 appearance-none rounded-full border border-[var(--line)] bg-transparent pl-3 pr-7 text-xs font-bold text-[var(--text)] focus:outline-none"
                aria-label="Minimum amount"
              >
                {MIN_AMOUNT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value} className="bg-[var(--surface)] text-[var(--text)]">
                    {opt.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-[var(--muted)]" />
            </label>
          )}
        </div>
      </div>

      {socialTab === 'social' ? (
        <div className="space-y-4">
          {/* Composer preserving exact mock look & feel */}
          <form
            onSubmit={(e) => void handlePostComment(e)}
            className="relative rounded-[12px] border border-[var(--line)] bg-transparent p-4"
          >
            <input
              ref={inputRef}
              type="text"
              value={commentDraft}
              onChange={(e) => setCommentDraft(e.target.value.slice(0, SOCIAL_MAX_POST_LEN))}
              placeholder="What's on your mind?"
              className="w-full bg-transparent text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
            />

            {selectedGif && (
              <div className="relative mt-3 inline-block overflow-hidden rounded-[10px] border border-[var(--line)]">
                <img
                  src={selectedGif.previewUrl}
                  alt={selectedGif.title}
                  className="h-24 w-auto object-cover"
                />
                <button
                  type="button"
                  onClick={() => setSelectedGif(null)}
                  aria-label="Remove GIF"
                  className="absolute right-1.5 top-1.5 rounded-full bg-black/70 p-1 text-white"
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            )}

            {selectedBadges.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                {selectedBadges.map((b) => (
                  <span
                    key={b.marketId}
                    className={`inline-flex items-center gap-1 rounded-[6px] px-2 py-0.5 text-[10px] font-extrabold ${
                      b.side === 'yes'
                        ? 'bg-[#00A870]/15 text-[#00875F] dark:text-[#2EE6A6]'
                        : 'bg-[#EF4444]/15 text-[#D92D20] dark:text-[#F87171]'
                    }`}
                  >
                    {b.label}
                    <button
                      type="button"
                      onClick={() =>
                        setSelectedPosMarketIds((prev) => prev.filter((id) => id !== b.marketId))
                      }
                      aria-label="Remove position badge"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] tabular-nums text-[var(--muted)]">
                {commentDraft.length > 0 ? `${remaining} left` : ''}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setGifPickerOpen((v) => !v)}
                  className="px-2.5 py-1 text-[11px] font-extrabold text-[var(--muted)] hover:text-[var(--text)]"
                >
                  GIF
                </button>
                <button
                  type="button"
                  onClick={() => setPositionsModalOpen(true)}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-bold transition-colors ${
                    selectedPosMarketIds.length > 0
                      ? 'border-[#00A870] bg-[#00A870]/12 text-[#00875F] dark:text-[#2EE6A6]'
                      : 'border-[var(--line)] text-[var(--text)] hover:bg-[var(--field)]'
                  }`}
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>
                    {selectedPosMarketIds.length > 0
                      ? `${selectedPosMarketIds.length} position${selectedPosMarketIds.length > 1 ? 's' : ''}`
                      : 'Add a position'}
                  </span>
                </button>
                <button
                  type="submit"
                  disabled={(!commentDraft.trim() && !selectedGif) || submitting}
                  className="h-8 rounded-full bg-[var(--field)] px-4 text-xs font-extrabold text-[var(--text)] transition-colors hover:bg-[var(--primary)] hover:text-[var(--on-primary)] disabled:opacity-45"
                >
                  {submitting ? 'Posting…' : 'Post'}
                </button>
              </div>
            </div>

            {gifPickerOpen && (
              <div className="absolute right-4 top-full z-30 mt-2">
                <GifPicker
                  searchEndpoint={searchGifs}
                  onSelect={(gif) => {
                    setSelectedGif(gif);
                    setGifPickerOpen(false);
                  }}
                  onClose={() => setGifPickerOpen(false)}
                />
              </div>
            )}
          </form>

          {/* Comments List */}
          {posts.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--muted)]">
              No comments yet on this market. Start the conversation!
            </div>
          ) : (
            <div className="divide-y divide-[var(--line)]/50">
              {posts.map((c) => (
                <div key={c.id} id={`social-${c.id}`} className="space-y-2 py-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => void openProfile(c.authorId, c.authorHandle)}
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--field)] text-[10px] font-extrabold text-[var(--text)] hover:opacity-80"
                      >
                        {c.authorHandle.slice(0, 2).toUpperCase()}
                      </button>
                      <button
                        type="button"
                        onClick={() => void openProfile(c.authorId, c.authorHandle)}
                        className="font-extrabold text-[var(--text)] hover:underline"
                      >
                        {c.authorHandle}
                      </button>
                      <span className="text-[var(--muted)]">{formatRelativeTime(c.createdAt)}</span>
                      {c.positions.map((pos) => (
                        <PositionBadgeButton
                          key={`${c.id}-${pos.marketId}-${pos.label}`}
                          badge={pos}
                          onClick={() => void openProfile(c.authorId, c.authorHandle, 'positions')}
                        />
                      ))}
                    </div>
                    <div className="relative shrink-0">
                      <button
                        type="button"
                        onClick={() => setMenuPostId((cur) => (cur === c.id ? null : c.id))}
                        aria-label="More options"
                        className="flex h-7 w-7 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
                      >
                        <MoreHorizontal className="h-4 w-4" />
                      </button>
                      {menuPostId === c.id && (
                        <div className="glass-popover absolute right-0 top-8 z-30 w-44 overflow-hidden rounded-[12px] py-1">
                          <button
                            type="button"
                            onClick={() => {
                              setMenuPostId(null);
                              setReportTarget(c);
                            }}
                            className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
                          >
                            <Flag className="h-3.5 w-3.5 text-[var(--muted)]" />
                            <span>Report post</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleBlock(c)}
                            className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
                          >
                            <Ban className="h-3.5 w-3.5 text-[var(--muted)]" />
                            <span>Block user</span>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {c.body && (
                    <SafeMentionText
                      text={c.body}
                      className="pl-9 text-xs leading-relaxed text-[var(--text)]/90 sm:text-[13px]"
                      onMentionClick={(handle) => void openProfile(handle, handle, 'posts')}
                    />
                  )}

                  {c.combo && (
                    <div className="pl-9 pt-1">
                      <ComboEmbedCard
                        combo={c.combo}
                        variant="feed"
                        locale={locale}
                        onOpenLeg={(mid, matchup) => onOpenMarket?.(mid, matchup)}
                        onOpenComboProfile={() => void openProfile(c.authorId, c.authorHandle, 'positions')}
                      />
                    </div>
                  )}

                  {!c.combo && c.positions.length > 0 && c.positions.some((p) => p.costRwf != null || p.payoutRwf != null) && (
                    <div className="pl-9 pt-1">
                      <PositionEmbedCard
                        position={c.positions[0]}
                        targetTitle={c.targetTitle}
                        locale={locale}
                        onOpenMarket={onOpenMarket}
                        onOpenTraderPositions={() => void openProfile(c.authorId, c.authorHandle, 'positions')}
                      />
                    </div>
                  )}

                  {c.gifUrl && (
                    <div className="pl-9">
                      <img
                        src={c.gifUrl}
                        alt={c.gifTitle ?? 'GIF'}
                        className="max-h-48 rounded-[10px] border border-[var(--line)] object-cover"
                      />
                    </div>
                  )}

                  <div className="flex items-center gap-4 pl-9 text-[11px] text-[var(--muted)]">
                    <button
                      type="button"
                      onClick={() => void handleToggleLike(c)}
                      className={`inline-flex items-center gap-1 font-bold transition-colors ${
                        c.likedByMe ? 'text-[#EF4444]' : 'hover:text-[var(--text)]'
                      }`}
                      aria-label="Like comment"
                    >
                      <Heart className="h-3.5 w-3.5" fill={c.likedByMe ? 'currentColor' : 'none'} />
                      <span className="tabular-nums">{c.likesCount}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (requireSignedIn()) setReplyTarget(c);
                      }}
                      className="inline-flex items-center gap-1 font-bold hover:text-[var(--text)]"
                      aria-label="Reply to comment"
                    >
                      <MessageCircle className="h-3.5 w-3.5" />
                      {c.replyCount > 0 && <span className="tabular-nums">{c.replyCount}</span>}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleToggleSave(c)}
                      className={`inline-flex items-center gap-1 font-bold ${
                        c.savedByMe ? 'text-[var(--primary)]' : 'hover:text-[var(--text)]'
                      }`}
                      aria-label="Save comment"
                    >
                      <Bookmark className="h-3.5 w-3.5" fill={c.savedByMe ? 'currentColor' : 'none'} />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleShare(c)}
                      aria-label="Share comment"
                      className="inline-flex items-center gap-1 font-bold hover:text-[var(--text)]"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {/* Nested replies */}
                  {c.replies.length > 0 && (
                    <div className="ml-9 space-y-3 pt-2">
                      {c.replies.map((rep) => (
                        <div key={rep.id} className="space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex min-w-0 items-start gap-2">
                              <button
                                type="button"
                                onClick={() => void openProfile(rep.authorId, rep.authorHandle)}
                                className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--field)] text-[9px] font-extrabold text-[var(--text)]"
                              >
                                {rep.authorHandle.slice(0, 2).toUpperCase()}
                              </button>
                              <div className="min-w-0">
                                <div className="flex items-center gap-2 text-[11px]">
                                  <button
                                    type="button"
                                    onClick={() => void openProfile(rep.authorId, rep.authorHandle)}
                                    className="font-extrabold text-[var(--text)] hover:underline"
                                  >
                                    {rep.authorHandle}
                                  </button>
                                  <span className="text-[var(--muted)]">
                                    {formatRelativeTime(rep.createdAt)}
                                  </span>
                                </div>
                                {rep.body && (
                                  <SafeMentionText
                                    text={rep.body}
                                    className="mt-0.5 text-xs text-[var(--text)]/85"
                                    onMentionClick={(handle) => void openProfile(handle, handle, 'posts')}
                                  />
                                )}
                                {rep.gifUrl && (
                                  <img
                                    src={rep.gifUrl}
                                    alt={rep.gifTitle ?? 'GIF'}
                                    className="mt-1.5 max-h-36 rounded-[8px] border border-[var(--line)] object-cover"
                                  />
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (requireSignedIn()) setReplyTarget(c);
                                  }}
                                  className="mt-1 text-[11px] font-bold text-[var(--muted)] hover:text-[var(--text)]"
                                >
                                  — Reply
                                </button>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => void handleToggleLike(rep)}
                              className={`inline-flex shrink-0 items-center gap-1 text-[11px] font-bold ${
                                rep.likedByMe ? 'text-[#EF4444]' : 'text-[var(--muted)] hover:text-[var(--text)]'
                              }`}
                            >
                              <Heart
                                className="h-3.5 w-3.5"
                                fill={rep.likedByMe ? 'currentColor' : 'none'}
                              />
                              <span className="tabular-nums">{rep.likesCount}</span>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : (
        /* Activity Tab matching Screenshot 5 */
        <div className="divide-y divide-[var(--line)]/50">
          {activity.length === 0 ? (
            <div className="py-8 text-center text-xs text-[var(--muted)]">
              No matching trades for this filter yet.
            </div>
          ) : (
            activity.map((act) => (
              <div key={act.id} className="space-y-0.5 py-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[var(--muted)]">{act.title}</span>
                  <span className="shrink-0 text-[var(--muted)] tabular-nums">
                    {formatRelativeTime(act.createdAt)}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span
                    className={`font-extrabold ${
                      act.side === 'yes'
                        ? 'text-[#00875F] dark:text-[#2EE6A6]'
                        : 'text-[#D92D20] dark:text-[#F87171]'
                    }`}
                  >
                    Bought {act.side === 'yes' ? 'Yes' : 'No'}
                  </span>
                  {act.trader && <span className="font-bold text-[var(--text)]">· {act.trader}</span>}
                </div>
                <div className="text-[11px] tabular-nums text-[var(--muted)]">
                  {formatNumber(act.contracts, locale)} contracts ({formatMoney(act.priceRwf, locale)})
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* Your positions modal (Screenshot 1) */}
      <PositionsPickerModal
        open={positionsModalOpen}
        positions={positions}
        selectedMarketIds={selectedPosMarketIds}
        locale={locale}
        onDone={(ids) => {
          setSelectedPosMarketIds(ids);
          setPositionsModalOpen(false);
        }}
        onClose={() => setPositionsModalOpen(false)}
      />

      {/* Reply modal (Screenshot 4) */}
      <ReplyModal
        open={Boolean(replyTarget)}
        parentPost={replyTarget}
        targetTitle={targetTitle}
        targetBadgeLabel={selectedBadges[0]?.label}
        searchGifs={searchGifs}
        onSubmit={handleReplySubmit}
        onClose={() => setReplyTarget(null)}
      />

      {/* Report post modal */}
      {reportTarget && (
        <div
          className="glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Report post"
          onClick={() => setReportTarget(null)}
        >
          <form
            onSubmit={(e) => void handleSubmitReport(e)}
            onClick={(e) => e.stopPropagation()}
            className="glass-modal w-full max-w-[420px] space-y-4 rounded-[20px] p-5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[var(--text)]">Report post</h3>
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="rounded-full p-1 text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-[var(--muted)]">
              Flagging <span className="font-bold text-[var(--text)]">@{reportTarget.authorHandle}</span>{' '}
              for moderator review.
            </p>
            <div className="space-y-2">
              {REPORT_REASONS.map((r) => (
                <label
                  key={r}
                  className="flex cursor-pointer items-center gap-2.5 rounded-[10px] border border-[var(--line)] px-3 py-2 text-xs text-[var(--text)] hover:bg-[var(--field)]/60"
                >
                  <input
                    type="radio"
                    name="reportReason"
                    checked={reportReason === r}
                    onChange={() => setReportReason(r)}
                    className="accent-[var(--primary)]"
                  />
                  <span>{r}</span>
                </label>
              ))}
            </div>
            <textarea
              value={reportCustom}
              onChange={(e) => setReportCustom(e.target.value.slice(0, 260))}
              placeholder="Optional details for the moderator..."
              rows={2}
              className="w-full rounded-[10px] border border-[var(--line)] bg-[var(--field)] px-3 py-2 text-xs text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="h-9 rounded-full border border-[var(--line)] px-4 text-xs font-bold text-[var(--text)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 rounded-full bg-[#D92D20] px-4 text-xs font-extrabold text-white hover:bg-[#B42318]"
              >
                Submit report
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Live Chat drawer (Screenshot 6) */}
      <LiveChatDrawer
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        title={targetTitle}
        targetType={chatRoom.scopeType}
        targetId={chatRoom.scopeId}
        messages={chatMessages}
        membersCount={chatMembersCount}
        positions={positions}
        onSend={handleSendChat}
        onSwitchRoom={(scopeType, scopeId) => setChatRoom({ scopeType, scopeId })}
        onShare={() => void handleShare()}
        onOpenProfile={(uid, h) => void openProfile(uid, h, 'posts')}
        onOpenPosition={(_mid, _label, authorId, authorHandle) => {
          if (authorId && authorHandle) void openProfile(authorId, authorHandle, 'positions');
        }}
        searchGifs={searchGifs}
      />

      {/* Trader Profile modal (image_2f9d472a.png) */}
      <TraderProfileModal
        open={profileOpen}
        onClose={() => setProfileOpen(false)}
        profile={profileSummary}
        posts={profilePosts}
        replies={profileReplies}
        likes={profileLikes}
        initialTab={profileInitialTab}
        locale={locale}
        onToggleFollow={(uid) => void handleToggleFollow(uid)}
        onShare={() => void handleShare()}
        onRequestMarket={onRequestMarket}
        onOpenMarket={onOpenMarket}
        onOpenSocialHub={onOpenSocialHub}
        onSelectTrader={(uid, h) => void openProfile(uid, h, 'posts')}
      />
    </section>
  );
};
