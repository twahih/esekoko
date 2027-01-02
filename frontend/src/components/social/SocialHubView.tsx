import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  Award,
  Ban,
  Bookmark,
  CheckCircle2,
  ChevronDown,
  Edit3,
  Flag,
  Heart,
  MessageCircle,
  MessageSquare,
  MoreHorizontal,
  Plus,
  Search,
  Share2,
  Smile,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { formatMoney, formatNumber, type Locale } from '../../i18n';
import type { ExchangeState } from '../../types';
import { useScrollChrome } from '../mobile/MobileScrollChrome';
import type {
  AttachablePositionOption,
  SocialChatMessage,
  SocialChatRoom,
  SocialGifItem,
  SocialHubTab,
  SocialLeaderboardEntry,
  SocialPositionBadge,
  SocialPost,
  SocialProfileSummary,
} from '../../social/socialTypes';
import { SOCIAL_MAX_BIO_LEN, SOCIAL_MAX_CHAT_LEN, SOCIAL_MAX_POST_LEN } from '../../social/socialTypes';
import {
  blockMockUser,
  createMockChatRoom,
  createMockSocialPost,
  formatRelativeTime,
  getMockLeaderboardOptIn,
  getMockProfile,
  getRecommendedTraders,
  listMockChatMessages,
  listMockChatRooms,
  listMockLeaderboard,
  listMockSocialPosts,
  reportMockPost,
  searchMockGifs,
  sendMockChatMessage,
  setMockLeaderboardOptIn,
  subscribeSocialUpdates,
  toggleMockFollow,
  toggleMockJoinRoom,
  toggleMockLike,
  toggleMockSave,
  updateMockProfileBio,
} from '../../social/socialStore';
import { getPosition } from '../../shared/stateSelectors';
import { useOptionalBackendBridge } from '../../api/ExchangeServicesContext';
import { GifPicker } from './GifPicker';
import { PositionsPickerModal } from './PositionsPickerModal';
import { ReplyModal } from './ReplyModal';
import {
  ComboEmbedCard,
  PositionBadgeButton,
  PositionEmbedCard,
  SafeMentionText,
} from './PositionEmbedCard';

const FEED_FILTERS = ['All', 'Following', 'Sports', 'Economy', 'Weather & farming', 'Finance', 'Companies'] as const;
const QUICK_EMOJIS = ['🔥', '🚀', '💎', '😂', '👏', '🏀', '⚽', '🙏'];
const REPORT_REASONS = [
  'Spam or repetitive promotion',
  'Harassment or hate speech',
  'Misinformation / fake resolution claim',
  'Market manipulation or solicitation',
];

type ProfileSubTab = 'posts' | 'replies' | 'likes' | 'bookmarks' | 'trades' | 'stats' | 'positions';

export interface SocialHubViewProps {
  state: ExchangeState;
  locale: 'en' | 'rw' | 'fr';
  initialTab?: SocialHubTab;
  initialProfileUserId?: string;
  initialProfileHandle?: string;
  initialDraft?: string;
  initialAttachMarketIds?: string[];
  prepopulateKey?: number;
  onNotify?: (message: string) => void;
  onRequireAuth?: () => void;
  onRequestMarket?: () => void;
  onOpenMarketById?: (marketId: string, label?: string) => void;
}

function formatSignedRwf(n: number, locale: Locale = 'en'): string {
  const rounded = Math.round(n);
  if (rounded > 0) return `+${formatMoney(rounded, locale)}`;
  return formatMoney(rounded, locale);
}

function formatCompact(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}K`;
  return String(n);
}

/**
 * Full-page integrated Social Hub matching Kalshi screenshots:
 * - Feed (image_21f20621.png)
 * - Chats (image_52ad9846.png)
 * - Your Profile / Trader Profile Positions (image_3ab25e8c.png & image_2f9d472a.png)
 * - Leaderboard (image_45ce77d2.png)
 */
export const SocialHubView: React.FC<SocialHubViewProps> = ({
  state,
  locale,
  initialTab = 'feed',
  initialProfileUserId,
  initialProfileHandle,
  initialDraft,
  initialAttachMarketIds,
  prepopulateKey,
  onNotify,
  onRequireAuth,
  onRequestMarket,
  onOpenMarketById,
}) => {
  const bridge = useOptionalBackendBridge();
  const isBackend = bridge?.services.core.kind === 'backend';

  const viewerId = state.user.id || 'guest';
  const viewerHandle = state.user.name || 'trader';
  const isSignedIn = state.user.signedIn;

  const [activeTab, setActiveTab] = useState<SocialHubTab>(initialTab);
  const { overlayCount, inputFocused, keyboardInset } = useScrollChrome();

  // Floating compose FAB visibility: visible whenever the top compose input is not visible
  const [composerVisible, setComposerVisible] = useState(true);
  const composerContainerRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || activeTab !== 'feed') return;
    const target = composerContainerRef.current;
    if (!target) return;

    const checkVisibility = () => {
      const rect = target.getBoundingClientRect();
      const inView = rect.bottom > 20 && rect.top < window.innerHeight - 20;
      setComposerVisible(inView);
    };

    window.addEventListener('scroll', checkVisibility, { passive: true });
    window.addEventListener('resize', checkVisibility, { passive: true });
    checkVisibility();

    let observer: IntersectionObserver | null = null;
    if ('IntersectionObserver' in window) {
      observer = new IntersectionObserver(
        ([entry]) => {
          setComposerVisible(entry.isIntersecting);
        },
        { threshold: 0.05 }
      );
      observer.observe(target);
    }

    return () => {
      window.removeEventListener('scroll', checkVisibility);
      window.removeEventListener('resize', checkVisibility);
      observer?.disconnect();
    };
  }, [activeTab]);
  const [feedFilter, setFeedFilter] = useState<string>('All');
  const [posts, setPosts] = useState<SocialPost[]>(() =>
    listMockSocialPosts({
      viewerId,
      scope: 'all',
      targetType: 'global',
      targetId: 'global',
      filter: 'all',
      category: 'All',
    })
  );
  const [recommended, setRecommended] = useState<SocialProfileSummary['recommended']>(() =>
    getRecommendedTraders(viewerId)
  );

  // Composer state
  const [draft, setDraft] = useState('');
  const [selectedGif, setSelectedGif] = useState<SocialGifItem | null>(null);
  const [gifPickerOpen, setGifPickerOpen] = useState(false);
  const [posPickerOpen, setPosPickerOpen] = useState(false);
  const [selectedPosMarketIds, setSelectedPosMarketIds] = useState<string[]>([]);
  const [expandedCommentsPostIds, setExpandedCommentsPostIds] = useState<Record<string, boolean>>({});
  const [replyTarget, setReplyTarget] = useState<SocialPost | null>(null);
  const [menuPostId, setMenuPostId] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<SocialPost | null>(null);
  const [reportReason, setReportReason] = useState(REPORT_REASONS[0]);
  const [reportCustom, setReportCustom] = useState('');
  const composerRef = useRef<HTMLInputElement>(null);

  // Chats state
  const [rooms, setRooms] = useState<SocialChatRoom[]>(() => listMockChatRooms(viewerId));
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [roomMessages, setRoomMessages] = useState<SocialChatMessage[]>([]);
  const [roomDraft, setRoomDraft] = useState('');
  const [roomGif, setRoomGif] = useState<SocialGifItem | null>(null);
  const [roomGifOpen, setRoomGifOpen] = useState(false);
  const [roomEmojiOpen, setRoomEmojiOpen] = useState(false);
  const [createRoomOpen, setCreateRoomOpen] = useState(false);
  const [newRoomName, setNewRoomName] = useState('');
  const [newRoomCategory, setNewRoomCategory] = useState('Sports');
  const [newRoomDesc, setNewRoomDesc] = useState('');

  // Profile state
  const [viewedProfile, setViewedProfile] = useState<{ userId: string; handle: string }>({
    userId: initialProfileUserId ?? viewerId,
    handle: initialProfileHandle ?? viewerHandle,
  });
  const [profileSubTab, setProfileSubTab] = useState<ProfileSubTab>('posts');
  const [profileSummary, setProfileSummary] = useState<SocialProfileSummary | null>(null);
  const [profilePosts, setProfilePosts] = useState<SocialPost[]>([]);
  const [profileReplies, setProfileReplies] = useState<SocialPost[]>([]);
  const [profileLikes, setProfileLikes] = useState<SocialPost[]>([]);
  const [profileBookmarks, setProfileBookmarks] = useState<SocialPost[]>([]);
  const [editingBio, setEditingBio] = useState(false);
  const [bioDraft, setBioDraft] = useState('');

  // Leaderboard state
  const [lbTimeframe, setLbTimeframe] = useState<'7d' | '30d' | 'all'>('7d');
  const [lbCategory, setLbCategory] = useState<string>('All categories');
  const [lbSort, setLbSort] = useState<'profit' | 'volume' | 'copied'>('copied');
  const [lbRows, setLbRows] = useState<SocialLeaderboardEntry[]>(() =>
    listMockLeaderboard({
      viewerId,
      viewerHandle,
      timeframe: '7d',
      category: 'All categories',
      sort: 'copied',
    })
  );
  const [lbOptIn, setLbOptIn] = useState<boolean>(() => getMockLeaderboardOptIn(viewerId));

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (initialProfileUserId || initialProfileHandle) {
      setViewedProfile({
        userId: initialProfileUserId ?? viewerId,
        handle: initialProfileHandle ?? viewerHandle,
      });
    }
  }, [initialProfileHandle, initialProfileUserId, viewerHandle, viewerId]);

  useEffect(() => {
    if (!prepopulateKey) return;
    setActiveTab('feed');
    if (typeof initialDraft === 'string') {
      setDraft(initialDraft.slice(0, SOCIAL_MAX_POST_LEN));
    }
    if (Array.isArray(initialAttachMarketIds)) {
      setSelectedPosMarketIds(initialAttachMarketIds.slice(0, 4));
    }
    if (typeof window !== 'undefined') {
      window.setTimeout(() => composerRef.current?.focus(), 80);
    }
  }, [prepopulateKey, initialDraft, initialAttachMarketIds]);

  const userPositions: AttachablePositionOption[] = useMemo(() => {
    return state.markets
      .map((m): AttachablePositionOption | null => {
        const pos = getPosition(state, m.id);
        if (pos.yes <= 0 && pos.no <= 0) return null;
        const side: 'yes' | 'no' = pos.yes > 0 ? 'yes' : 'no';
        return {
          marketId: m.id,
          title: m.title[locale],
          side,
          contracts: side === 'yes' ? pos.yes : pos.no,
          costRwf: (side === 'yes' ? pos.yesCostTotal : pos.noCostTotal) ?? undefined,
          status:
            m.status === 'voided' || m.status === 'determined' || m.status === 'closed'
              ? 'closed'
              : 'open',
        };
      })
      .filter((p): p is AttachablePositionOption => Boolean(p));
  }, [locale, state]);

  const selectedBadges: SocialPositionBadge[] = useMemo(() => {
    return selectedPosMarketIds
      .map((mid) => userPositions.find((p) => p.marketId === mid))
      .filter((p): p is AttachablePositionOption => Boolean(p))
      .map((p) => ({
        marketId: p.marketId,
        label: `${p.side === 'yes' ? 'Yes' : 'No'} · ${p.title.slice(0, 26)}`,
        side: p.side,
        contracts: p.contracts,
        costRwf: p.costRwf ?? null,
        payoutRwf: p.contracts * 100,
      }));
  }, [selectedPosMarketIds, userPositions]);

  const refreshAll = useCallback(() => {
    setPosts(
      listMockSocialPosts({
        viewerId,
        scope: 'all',
        targetType: 'global',
        targetId: 'global',
        filter: feedFilter === 'Following' ? 'following' : 'all',
        category: feedFilter,
      })
    );
    setRecommended(getRecommendedTraders(viewerId));
    setRooms(listMockChatRooms(viewerId));
    if (activeRoomId) {
      setRoomMessages(
        listMockChatMessages({
          viewerId,
          scopeType: 'global',
          scopeId: activeRoomId,
        }).items
      );
    }
    const p = getMockProfile(viewerId, viewedProfile.handle, viewedProfile.userId);
    setProfileSummary(p);
    setProfilePosts(
      listMockSocialPosts({
        viewerId,
        scope: 'all',
        targetType: 'global',
        targetId: 'global',
        authorId: p.userId,
      })
    );
    setProfileReplies(
      listMockSocialPosts({
        viewerId,
        scope: 'all',
        targetType: 'global',
        targetId: 'global',
        authorId: p.userId,
        filter: 'replies',
      })
    );
    setProfileLikes(
      listMockSocialPosts({
        viewerId,
        scope: 'all',
        targetType: 'global',
        targetId: 'global',
        authorId: p.userId,
        filter: 'likes',
      })
    );
    setProfileBookmarks(
      listMockSocialPosts({
        viewerId,
        scope: 'all',
        targetType: 'global',
        targetId: 'global',
        filter: 'saved',
      })
    );
    setLbOptIn(getMockLeaderboardOptIn(viewerId));
    setLbRows(
      listMockLeaderboard({
        viewerId,
        viewerHandle,
        timeframe: lbTimeframe,
        category: lbCategory,
        sort: lbSort,
      })
    );
  }, [activeRoomId, feedFilter, lbCategory, lbSort, lbTimeframe, viewedProfile.handle, viewedProfile.userId, viewerHandle, viewerId]);

  useEffect(() => {
    refreshAll();
    return subscribeSocialUpdates(refreshAll);
  }, [refreshAll]);

  const searchGifs = useCallback(async (q: string): Promise<SocialGifItem[]> => {
    if (isBackend && bridge?.services.http) {
      try {
        const data = await bridge.services.http.get<{ items?: Array<Record<string, unknown>> }>(
          '/api/social/gifs',
          { query: { q, limit: 12 } }
        );
        if (Array.isArray(data?.items)) {
          return data.items.map((g) => ({
            id: String(g.id),
            title: String(g.title ?? 'GIF'),
            url: String(g.url),
            previewUrl: String(g.preview_url ?? g.url),
            width: Number(g.width ?? 320),
            height: Number(g.height ?? 180),
            provider: (g.provider === 'giphy' || g.provider === 'tenor' || g.provider === 'klipy'
              ? g.provider
              : 'local') as SocialGifItem['provider'],
          }));
        }
      } catch {
        // Fallback to local animated GIF catalog.
      }
    }
    return searchMockGifs(q, 12);
  }, [bridge, isBackend]);

  const requireSignedIn = (): boolean => {
    if (!isSignedIn) {
      onRequireAuth?.();
      onNotify?.('Sign in to participate in Social.');
      return false;
    }
    return true;
  };

  const openTraderProfile = (userId: string, handle: string, subTab: ProfileSubTab = 'posts') => {
    setViewedProfile({ userId, handle });
    setProfileSubTab(subTab);
    setActiveTab('profile');
    setEditingBio(false);
  };

  const handleToggleFollow = (targetUserId: string) => {
    if (!requireSignedIn()) return;
    toggleMockFollow(viewerId, targetUserId);
    refreshAll();
  };

  const handlePost = (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSignedIn()) return;
    if (!draft.trim() && !selectedGif) return;
    const res = createMockSocialPost({
      viewerId,
      viewerHandle,
      targetType: 'global',
      targetId: 'global',
      targetTitle: 'Social Feed',
      category: feedFilter !== 'All' && feedFilter !== 'Following' ? feedFilter : 'Sports',
      body: draft,
      gif: selectedGif,
      positions: selectedBadges,
    });
    if (!res.ok) {
      onNotify?.(res.error);
      return;
    }
    setDraft('');
    setSelectedGif(null);
    setSelectedPosMarketIds([]);
    setGifPickerOpen(false);
    refreshAll();
    onNotify?.(isBackend ? 'Posted.' : 'Posted locally (mock mode).');
  };

  const handleReplySubmit = async (body: string, gif: SocialGifItem | null): Promise<boolean> => {
    if (!replyTarget || !requireSignedIn()) return false;
    const res = createMockSocialPost({
      viewerId,
      viewerHandle,
      targetType: replyTarget.targetType,
      targetId: replyTarget.targetId,
      targetTitle: replyTarget.targetTitle,
      parentId: replyTarget.id,
      body,
      gif,
    });
    if (!res.ok) {
      onNotify?.(res.error);
      return false;
    }
    refreshAll();
    onNotify?.(isBackend ? 'Reply posted.' : 'Reply saved locally (mock mode).');
    return true;
  };

  const handleReportSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTarget || !requireSignedIn()) return;
    const finalReason = reportCustom.trim() ? `${reportReason}: ${reportCustom.trim()}` : reportReason;
    const res = reportMockPost({ post: reportTarget, reporterHandle: viewerHandle, reason: finalReason });
    if (!res.ok) {
      onNotify?.(res.error);
      return;
    }
    setReportTarget(null);
    setReportCustom('');
    onNotify?.('Report sent to Admin Moderation Queue.');
  };

  const handleShare = async (suffix = '') => {
    const url = `${window.location.href.split('#')[0]}${suffix}`;
    try {
      await navigator.clipboard?.writeText(url);
      onNotify?.('Link copied to clipboard.');
    } catch {
      onNotify?.('Could not copy link automatically.');
    }
  };

  const handleCreateRoom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!requireSignedIn()) return;
    const res = createMockChatRoom({
      viewerId,
      viewerHandle,
      name: newRoomName,
      category: newRoomCategory,
      description: newRoomDesc,
    });
    if (!res.ok) {
      onNotify?.(res.error);
      return;
    }
    setCreateRoomOpen(false);
    setNewRoomName('');
    setNewRoomDesc('');
    setActiveRoomId(res.room.id);
    refreshAll();
    onNotify?.(`Created #${res.room.name}.`);
  };

  const handleSendRoomMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeRoomId || !requireSignedIn()) return;
    const res = sendMockChatMessage({
      viewerId,
      viewerHandle,
      scopeType: 'global',
      scopeId: activeRoomId,
      body: roomDraft,
      gif: roomGif,
    });
    if (!res.ok) {
      onNotify?.(res.error);
      return;
    }
    setRoomDraft('');
    setRoomGif(null);
    setRoomGifOpen(false);
    setRoomEmojiOpen(false);
    refreshAll();
  };

  const isOwnProfile = viewedProfile.userId === viewerId;
  const activeRoom = rooms.find((r) => r.id === activeRoomId) ?? null;

  const profileDisplayedPosts =
    profileSubTab === 'replies'
      ? profileReplies
      : profileSubTab === 'likes'
        ? profileLikes
        : profileSubTab === 'bookmarks'
          ? profileBookmarks
          : profilePosts;

  const podiumOrder = [lbRows[1], lbRows[0], lbRows[2]].filter(Boolean);
  const tableRows = lbRows.slice(3);

  const renderRecommendedCard = () => (
    <aside className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] p-4 lg:sticky lg:top-20 lg:self-start">
      <h3 className="text-sm font-extrabold text-[var(--text)]">Recommended for you</h3>
      <p className="mt-1 text-[11px] leading-snug text-[var(--muted)]">
        Follow traders to see their trades and posts in your feed
      </p>
      <div className="mt-4 space-y-3.5">
        {recommended.map((rec) => (
          <div key={rec.userId} className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => openTraderProfile(rec.userId, rec.handle, 'positions')}
              className="flex min-w-0 items-center gap-2.5 text-left hover:opacity-85"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--field)] text-[10px] font-extrabold text-[var(--text)]">
                {rec.handle.slice(0, 2).toUpperCase()}
              </span>
              <div className="min-w-0">
                <div className="truncate text-xs font-extrabold text-[var(--text)]">
                  {rec.handle}
                </div>
                {rec.pnlLabel && (
                  <div className="text-[11px] font-bold tabular-nums text-[#00875F] dark:text-[#2EE6A6]">
                    {rec.pnlLabel}
                  </div>
                )}
              </div>
            </button>
            <button
              type="button"
              onClick={() => handleToggleFollow(rec.userId)}
              className={`h-7 shrink-0 rounded-full border border-[var(--line)] px-3 text-[11px] font-extrabold transition-colors ${
                rec.isFollowing
                  ? 'bg-[var(--field)] text-[var(--text)]'
                  : 'text-[var(--text)] hover:bg-[var(--field)]'
              }`}
            >
              {rec.isFollowing ? 'Following' : 'Follow'}
            </button>
          </div>
        ))}
      </div>
    </aside>
  );

  return (
    <div className="mx-auto w-full max-w-[1260px] px-4 pb-28 pt-3 sm:px-6 md:py-6">
      {/* Mobile tab switcher + quick actions */}
      <div className="mb-4 space-y-2.5 lg:hidden">
        <div className="relative">
          <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1 pr-6">
            {(
              [
                { id: 'feed', label: 'Feed' },
                { id: 'chats', label: 'Chats' },
                { id: 'profile', label: 'Your Profile' },
                { id: 'leaderboard', label: 'Leaderboard' },
              ] as Array<{ id: SocialHubTab; label: string }>
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id === 'profile') openTraderProfile(viewerId, viewerHandle, 'posts');
                  else setActiveTab(item.id);
                }}
                className={`min-h-[38px] shrink-0 rounded-full border px-4 py-1.5 text-xs font-extrabold transition-colors ${
                  activeTab === item.id
                    ? 'border-[var(--text)] bg-[var(--field)] text-[var(--text)]'
                    : 'border-[var(--line)] text-[var(--muted)]'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
          <div className="pointer-events-none absolute inset-y-0 right-0 w-7 bg-gradient-to-l from-[var(--bg)] to-transparent" />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => {
              setActiveTab('feed');
              window.setTimeout(() => composerRef.current?.focus(), 60);
            }}
            className="flex h-10 items-center justify-center gap-1.5 rounded-full border border-[var(--line)] text-xs font-extrabold text-[var(--text)] hover:bg-[var(--field)]"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Make a post</span>
          </button>
          <button
            type="button"
            onClick={() => onRequestMarket?.()}
            className="flex h-10 items-center justify-center rounded-full border border-[var(--line)] text-xs font-extrabold text-[var(--text)] hover:bg-[var(--field)]"
          >
            Request market
          </button>
        </div>
      </div>

      {/* Main 3-column layout matching all Kalshi Social screenshots */}
      <div
        className={`grid grid-cols-1 gap-6 ${
          activeTab === 'chats'
            ? 'lg:grid-cols-[190px_minmax(0,1fr)]'
            : 'lg:grid-cols-[190px_minmax(0,1fr)_270px]'
        }`}
      >
        {/* LEFT NAV RAIL */}
        <aside className="hidden space-y-1.5 lg:sticky lg:top-20 lg:block lg:self-start">
          {(
            [
              { id: 'feed', label: 'Feed' },
              { id: 'chats', label: 'Chats' },
              { id: 'profile', label: 'Your Profile' },
              { id: 'leaderboard', label: 'Leaderboard' },
            ] as Array<{ id: SocialHubTab; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (item.id === 'profile') openTraderProfile(viewerId, viewerHandle, 'posts');
                else setActiveTab(item.id);
              }}
              className={`block w-full rounded-[10px] px-3.5 py-2.5 text-left text-sm font-bold transition-colors ${
                activeTab === item.id
                  ? 'bg-[var(--field)] text-[var(--text)]'
                  : 'text-[var(--muted)] hover:bg-[var(--field)]/60 hover:text-[var(--text)]'
              }`}
            >
              {item.label}
            </button>
          ))}

          <div className="space-y-2.5 pt-4">
            <button
              type="button"
              onClick={() => {
                setActiveTab('feed');
                window.setTimeout(() => composerRef.current?.focus(), 60);
              }}
              className="flex h-10 w-full items-center justify-center gap-1.5 rounded-full border border-[var(--line)] text-xs font-extrabold text-[var(--text)] hover:bg-[var(--field)]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Make a post</span>
            </button>
            <button
              type="button"
              onClick={() => onRequestMarket?.()}
              className="flex h-10 w-full items-center justify-center rounded-full border border-[var(--line)] text-xs font-extrabold text-[var(--text)] hover:bg-[var(--field)]"
            >
              Request market
            </button>
          </div>
        </aside>

        {/* CENTER CONTENT */}
        <div className="min-w-0">
          {/* ======================== FEED TAB (image_21f20621.png) ======================== */}
          {activeTab === 'feed' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-3">
                <h1 className="hidden heading-tight text-[32px] font-extrabold text-[var(--text)] md:block">
                  Social
                </h1>
                <button
                  type="button"
                  onClick={() => openTraderProfile(viewerId, viewerHandle, 'posts')}
                  className="ml-auto inline-flex items-center gap-2.5 rounded-full py-1 pl-3 pr-1 text-xs font-extrabold text-[var(--text)] hover:bg-[var(--field)]"
                >
                  <span>{viewerHandle}</span>
                  <span className="flex h-8 w-8 items-center justify-center rounded-full bg-gradient-to-br from-[#F0A342] to-[#B45309] text-[10px] font-extrabold text-white">
                    {viewerHandle.slice(0, 2).toUpperCase()}
                  </span>
                </button>
              </div>

              {/* Composer */}
              <form
                ref={composerContainerRef}
                onSubmit={handlePost}
                className="relative rounded-[14px] border border-[var(--line)] bg-transparent p-4"
              >
                <input
                  ref={composerRef}
                  type="text"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value.slice(0, SOCIAL_MAX_POST_LEN))}
                  placeholder="What's on your mind?"
                  className="w-full bg-transparent text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
                />

                {selectedGif && (
                  <div className="relative mt-3 inline-block overflow-hidden rounded-[10px] border border-[var(--line)]">
                    <img src={selectedGif.previewUrl} alt={selectedGif.title} className="h-24 w-auto object-cover" />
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
                        className="inline-flex items-center gap-1 rounded-[6px] bg-[#00A870]/15 px-2 py-0.5 text-[10px] font-extrabold text-[#00875F] dark:text-[#2EE6A6]"
                      >
                        {b.label}
                        <button
                          type="button"
                          onClick={() => setSelectedPosMarketIds((prev) => prev.filter((id) => id !== b.marketId))}
                        >
                          <X className="h-2.5 w-2.5" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] tabular-nums text-[var(--muted)]">
                    {draft.length > 0 ? `${SOCIAL_MAX_POST_LEN - draft.length} left` : ''}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setGifPickerOpen((v) => !v)}
                      className="px-2.5 py-1 text-[11px] font-extrabold text-[var(--muted)] hover:text-[var(--text)]"
                    >
                      GIF
                    </button>
                    <button
                      type="button"
                      onClick={() => setPosPickerOpen(true)}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] px-3 py-1 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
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
                      disabled={!draft.trim() && !selectedGif}
                      className="h-8 rounded-full bg-[var(--field)] px-4 text-xs font-extrabold text-[var(--text)] hover:bg-[var(--primary)] hover:text-[var(--on-primary)] disabled:opacity-45"
                    >
                      Post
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

              {/* Category chip rail */}
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {FEED_FILTERS.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => setFeedFilter(cat)}
                    className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors ${
                      feedFilter === cat
                        ? 'border-[var(--text)] bg-[var(--field)] text-[var(--text)]'
                        : 'border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>

              {/* Feed stream */}
              {posts.length === 0 ? (
                <div className="surface-crystal-static rounded-[16px] px-6 py-12 text-center">
                  <div className="text-sm font-extrabold text-[var(--text)]">No posts match this filter yet</div>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    {feedFilter === 'Following'
                      ? 'Follow traders from Recommended for you to see their calls here.'
                      : 'Be the first to share a market take in this category.'}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[var(--line)]/60">
                  {posts.map((post) => {
                    const showAllReplies = Boolean(expandedCommentsPostIds[post.id]);
                    const visibleReplies = showAllReplies ? post.replies : post.replies.slice(0, 2);
                    const hiddenRepliesCount = Math.max(0, post.replies.length - visibleReplies.length);

                    return (
                      <article key={post.id} className="space-y-3 py-5 first:pt-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
                            <button
                              type="button"
                              onClick={() => openTraderProfile(post.authorId, post.authorHandle, 'positions')}
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--field)] text-[10px] font-extrabold text-[var(--text)] hover:opacity-80"
                            >
                              {post.authorHandle.slice(0, 2).toUpperCase()}
                            </button>
                            <button
                              type="button"
                              onClick={() => openTraderProfile(post.authorId, post.authorHandle, 'positions')}
                              className="inline-flex items-center gap-1 font-extrabold text-[var(--text)] hover:underline"
                            >
                              <span>{post.authorHandle}</span>
                              {post.authorVerified && (
                                <CheckCircle2 className="h-3.5 w-3.5 text-[#00A870] dark:text-[#2EE6A6]" />
                              )}
                            </button>
                            <span className="text-[var(--muted)]">{formatRelativeTime(post.createdAt)}</span>
                            {!post.combo &&
                              post.positions.map((pos) => (
                                <PositionBadgeButton
                                  key={`${post.id}-${pos.marketId}-${pos.label}`}
                                  badge={pos}
                                  onClick={() => openTraderProfile(post.authorId, post.authorHandle, 'positions')}
                                />
                              ))}
                          </div>
                          <div className="relative shrink-0">
                            <button
                              type="button"
                              onClick={() => setMenuPostId((cur) => (cur === post.id ? null : post.id))}
                              aria-label="More options"
                              className="rounded-full p-1.5 text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </button>
                            {menuPostId === post.id && (
                              <div className="glass-popover absolute right-0 top-8 z-30 w-44 overflow-hidden rounded-[12px] py-1">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMenuPostId(null);
                                    setReportTarget(post);
                                  }}
                                  className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
                                >
                                  <Flag className="h-3.5 w-3.5 text-[var(--muted)]" />
                                  <span>Report post</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMenuPostId(null);
                                    if (!requireSignedIn()) return;
                                    blockMockUser(viewerId, post.authorId);
                                    refreshAll();
                                    onNotify?.(`Blocked @${post.authorHandle}.`);
                                  }}
                                  className="flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
                                >
                                  <Ban className="h-3.5 w-3.5 text-[var(--muted)]" />
                                  <span>Block user</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        {post.body && (
                          <SafeMentionText
                            text={post.body}
                            className="pl-10 text-sm leading-relaxed text-[var(--text)]/92"
                            onMentionClick={(h) => openTraderProfile(h, h, 'positions')}
                          />
                        )}

                        {post.combo && (
                          <div className="max-w-[440px] pl-10">
                            <ComboEmbedCard
                              combo={post.combo}
                              variant="feed"
                              locale={locale}
                              onOpenLeg={(mid, matchup) => {
                                if (onOpenMarketById) onOpenMarketById(mid, matchup);
                                else openTraderProfile(post.authorId, post.authorHandle, 'positions');
                              }}
                              onOpenComboProfile={() => openTraderProfile(post.authorId, post.authorHandle, 'positions')}
                            />
                          </div>
                        )}

                        {!post.combo && post.positions.length > 0 && (
                          <div className="max-w-[440px] pl-10">
                            <PositionEmbedCard
                              position={post.positions[0]}
                              targetTitle={post.targetTitle}
                              locale={locale}
                              onOpenMarket={onOpenMarketById}
                              onOpenTraderPositions={() => openTraderProfile(post.authorId, post.authorHandle, 'positions')}
                            />
                          </div>
                        )}

                        {post.gifUrl && (
                          <div className="pl-10">
                            <img
                              src={post.gifUrl}
                              alt={post.gifTitle ?? 'GIF'}
                              className="max-h-56 rounded-[12px] border border-[var(--line)] object-cover"
                            />
                          </div>
                        )}

                        <div className="flex flex-wrap items-center gap-5 pl-10 text-xs text-[var(--muted)]">
                          <button
                            type="button"
                            onClick={() => {
                              if (!requireSignedIn()) return;
                              toggleMockLike(viewerId, post.id);
                              refreshAll();
                            }}
                            className={`inline-flex items-center gap-1.5 font-bold transition-colors ${
                              post.likedByMe ? 'text-[#EF4444]' : 'hover:text-[var(--text)]'
                            }`}
                          >
                            <Heart className="h-4 w-4" fill={post.likedByMe ? 'currentColor' : 'none'} />
                            <span className="tabular-nums">{post.likesCount}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (requireSignedIn()) setReplyTarget(post);
                            }}
                            className="inline-flex items-center gap-1.5 font-bold hover:text-[var(--text)]"
                          >
                            <MessageCircle className="h-4 w-4" />
                            <span className="tabular-nums">{post.replyCount}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (!requireSignedIn()) return;
                              const saved = toggleMockSave(viewerId, post.id);
                              refreshAll();
                              onNotify?.(saved ? 'Saved to Bookmarks.' : 'Removed from Bookmarks.');
                            }}
                            className={`inline-flex items-center gap-1 font-bold ${
                              post.savedByMe ? 'text-[var(--primary)]' : 'hover:text-[var(--text)]'
                            }`}
                          >
                            <Bookmark className="h-4 w-4" fill={post.savedByMe ? 'currentColor' : 'none'} />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleShare(`#social-${post.id}`)}
                            className="inline-flex items-center gap-1 font-bold hover:text-[var(--text)]"
                          >
                            <Share2 className="h-4 w-4" />
                          </button>
                          {post.reactionsCount && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--line)] px-2 py-0.5 text-[10px] font-bold text-[var(--text)]">
                              <span>🔥🎉</span>
                              <span className="tabular-nums">{post.reactionsCount}+</span>
                            </span>
                          )}
                        </div>

                        {/* Nested replies */}
                        {visibleReplies.length > 0 && (
                          <div className="ml-10 space-y-3.5 pt-2">
                            {visibleReplies.map((rep) => (
                              <div key={rep.id} className="flex items-start justify-between gap-3">
                                <div className="flex min-w-0 items-start gap-2.5">
                                  <button
                                    type="button"
                                    onClick={() => openTraderProfile(rep.authorId, rep.authorHandle, 'positions')}
                                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--field)] text-[9px] font-extrabold text-[var(--text)]"
                                  >
                                    {rep.authorHandle.slice(0, 2).toUpperCase()}
                                  </button>
                                  <div className="min-w-0 space-y-1">
                                    <div className="flex items-center gap-2 text-xs">
                                      <button
                                        type="button"
                                        onClick={() => openTraderProfile(rep.authorId, rep.authorHandle, 'positions')}
                                        className="font-extrabold text-[var(--text)] hover:underline"
                                      >
                                        {rep.authorHandle}
                                      </button>
                                      <span className="text-[11px] text-[var(--muted)]">
                                        {formatRelativeTime(rep.createdAt)}
                                      </span>
                                    </div>
                                    {rep.body && (
                                      <SafeMentionText
                                        text={rep.body}
                                        className="text-xs leading-relaxed text-[var(--text)]/88"
                                        onMentionClick={(h) => openTraderProfile(h, h, 'positions')}
                                      />
                                    )}
                                    {rep.gifUrl && (
                                      <img
                                        src={rep.gifUrl}
                                        alt={rep.gifTitle ?? 'GIF'}
                                        className="mt-1.5 max-h-40 rounded-[10px] border border-[var(--line)] object-cover"
                                      />
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (requireSignedIn()) setReplyTarget(post);
                                      }}
                                      className="text-[11px] font-bold text-[var(--muted)] hover:text-[var(--text)]"
                                    >
                                      — Reply
                                    </button>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (!requireSignedIn()) return;
                                    toggleMockLike(viewerId, rep.id);
                                    refreshAll();
                                  }}
                                  className={`inline-flex shrink-0 items-center gap-1 text-[11px] font-bold ${
                                    rep.likedByMe ? 'text-[#EF4444]' : 'text-[var(--muted)] hover:text-[var(--text)]'
                                  }`}
                                >
                                  <Heart className="h-3.5 w-3.5" fill={rep.likedByMe ? 'currentColor' : 'none'} />
                                  <span className="tabular-nums">{rep.likesCount}</span>
                                </button>
                              </div>
                            ))}

                            {hiddenRepliesCount > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedCommentsPostIds((prev) => ({ ...prev, [post.id]: true }))
                                }
                                className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 py-1.5 text-xs font-extrabold text-[var(--text)] hover:bg-[var(--field)]"
                              >
                                Load {hiddenRepliesCount} more comment{hiddenRepliesCount > 1 ? 's' : ''}
                              </button>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* ======================== CHATS TAB (image_52ad9846.png) ======================== */}
          {activeTab === 'chats' && (
            <div className="grid min-h-[560px] grid-cols-1 gap-4 overflow-hidden rounded-[20px] border border-[var(--line)] bg-[var(--surface)] md:grid-cols-[330px_1fr]">
              {/* Directory column */}
              <div className="flex flex-col border-b border-[var(--line)] md:border-b-0 md:border-r">
                <div className="flex items-center justify-between px-5 pb-3 pt-5">
                  <h1 className="heading-tight text-[28px] font-extrabold text-[var(--text)]">
                    Chats
                  </h1>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-[var(--muted)]">Invites</span>
                    <button
                      type="button"
                      onClick={() => setCreateRoomOpen(true)}
                      aria-label="Create chat room"
                      className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--line)] text-[var(--text)] hover:bg-[var(--field)]"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                </div>
                <div className="px-5 pb-2 text-xs font-bold text-[var(--muted)]">
                  Join a public chat
                </div>
                <div className="max-h-[480px] flex-1 space-y-1 overflow-y-auto px-3 pb-4">
                  {rooms.map((room) => (
                    <div
                      key={room.id}
                      onClick={() => setActiveRoomId(room.id)}
                      className={`flex cursor-pointer items-center justify-between gap-3 rounded-[14px] px-2.5 py-2.5 transition-colors ${
                        activeRoomId === room.id ? 'bg-[var(--field)]' : 'hover:bg-[var(--field)]/60'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#00A870]/30 to-[#0E7490]/30 text-xs font-extrabold text-[var(--text)]">
                          {room.name.slice(0, 2).toUpperCase()}
                        </span>
                        <div className="min-w-0">
                          <div className="truncate text-xs font-extrabold text-[var(--text)]">
                            {room.name}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--muted)]">
                            <span className="tabular-nums">
                              {formatCompact(room.membersCount)} members
                            </span>
                            <span className="rounded-full bg-[var(--bg)] px-2 py-0.5 text-[10px] font-bold text-[var(--muted)]">
                              {room.category}
                            </span>
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!requireSignedIn()) return;
                          const joined = toggleMockJoinRoom(viewerId, room.id);
                          setActiveRoomId(room.id);
                          refreshAll();
                          onNotify?.(joined ? `Joined ${room.name}.` : `Left ${room.name}.`);
                        }}
                        className={`h-8 shrink-0 rounded-full border border-[var(--line)] px-3.5 text-[11px] font-extrabold transition-colors ${
                          room.isJoined
                            ? 'bg-[var(--text)] text-[var(--bg)]'
                            : 'text-[var(--text)] hover:bg-[var(--bg)]'
                        }`}
                      >
                        {room.isJoined ? 'Joined' : 'Join'}
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              {/* Active room pane */}
              <div className="flex flex-col">
                {!activeRoom ? (
                  <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--field)] text-[var(--muted)]">
                      <Search className="h-5 w-5" />
                    </span>
                    <div className="text-sm font-extrabold text-[var(--text)]">Nothing here yet</div>
                    <button
                      type="button"
                      onClick={() => setCreateRoomOpen(true)}
                      className="h-9 rounded-full bg-[var(--text)] px-5 text-xs font-extrabold text-[var(--bg)] hover:opacity-90"
                    >
                      Start a chat
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center justify-between border-b border-[var(--line)] px-5 py-3.5">
                      <div>
                        <div className="text-sm font-extrabold text-[var(--text)]">{activeRoom.name}</div>
                        <div className="text-[11px] text-[var(--muted)] tabular-nums">
                          {formatCompact(activeRoom.membersCount)} members · {activeRoom.category}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleShare(`#chat-${activeRoom.id}`)}
                        className="rounded-full p-2 text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
                      >
                        <Share2 className="h-4 w-4" />
                      </button>
                    </div>

                    <div className="flex-1 space-y-3 overflow-y-auto px-5 py-4">
                      {roomMessages.length === 0 ? (
                        <div className="py-12 text-center text-xs text-[var(--muted)]">
                          No messages in {activeRoom.name} yet. Start the thread!
                        </div>
                      ) : (
                        roomMessages.map((msg) => (
                          <div key={msg.id} className="flex items-start gap-2.5">
                            <button
                              type="button"
                              onClick={() => openTraderProfile(msg.authorId, msg.authorHandle, 'positions')}
                              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[var(--field)] text-[10px] font-extrabold text-[var(--text)]"
                            >
                              {msg.authorHandle.slice(0, 2).toUpperCase()}
                            </button>
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                <button
                                  type="button"
                                  onClick={() => openTraderProfile(msg.authorId, msg.authorHandle, 'positions')}
                                  className="font-extrabold text-[var(--text)] hover:underline"
                                >
                                  {msg.authorHandle}
                                </button>
                                <span className="text-[var(--muted)]">
                                  {formatRelativeTime(msg.createdAt)}
                                </span>
                                {msg.positions.map((pos) => (
                                  <PositionBadgeButton
                                    key={`${msg.id}-${pos.marketId}`}
                                    badge={pos}
                                    compact
                                    onClick={() => openTraderProfile(msg.authorId, msg.authorHandle, 'positions')}
                                  />
                                ))}
                              </div>
                              {msg.body && (
                                <SafeMentionText text={msg.body} className="text-xs text-[var(--text)]/90" />
                              )}
                              {msg.gifUrl && (
                                <img
                                  src={msg.gifUrl}
                                  alt={msg.gifTitle ?? 'GIF'}
                                  className="mt-1 max-h-32 rounded-[8px] border border-[var(--line)] object-cover"
                                />
                              )}
                            </div>
                          </div>
                        ))
                      )}
                    </div>

                    {roomGifOpen && (
                      <div className="border-t border-[var(--line)] p-3">
                        <GifPicker
                          searchEndpoint={searchGifs}
                          onSelect={(gif) => {
                            setRoomGif(gif);
                            setRoomGifOpen(false);
                          }}
                          onClose={() => setRoomGifOpen(false)}
                        />
                      </div>
                    )}
                    {roomEmojiOpen && (
                      <div className="flex flex-wrap gap-1.5 border-t border-[var(--line)] px-4 py-2">
                        {QUICK_EMOJIS.map((em) => (
                          <button
                            key={em}
                            type="button"
                            onClick={() => setRoomDraft((prev) => `${prev}${em}`.slice(0, SOCIAL_MAX_CHAT_LEN))}
                            className="rounded-md p-1 text-base hover:bg-[var(--field)]"
                          >
                            {em}
                          </button>
                        ))}
                      </div>
                    )}
                    {roomGif && (
                      <div className="flex items-center justify-between border-t border-[var(--line)] px-4 py-1.5 text-[11px]">
                        <span className="font-bold text-[var(--primary)]">GIF attached: {roomGif.title}</span>
                        <button type="button" onClick={() => setRoomGif(null)}>
                          <X className="h-3.5 w-3.5 text-[var(--muted)]" />
                        </button>
                      </div>
                    )}

                    <form onSubmit={handleSendRoomMessage} className="border-t border-[var(--line)] p-3">
                      <div className="flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--field)]/60 px-3 py-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setRoomEmojiOpen((v) => !v);
                            setRoomGifOpen(false);
                          }}
                          className="p-1 text-[var(--muted)] hover:text-[var(--text)]"
                        >
                          <Smile className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRoomGifOpen((v) => !v);
                            setRoomEmojiOpen(false);
                          }}
                          className="px-1 text-[10px] font-extrabold text-[var(--muted)] hover:text-[var(--text)]"
                        >
                          GIF
                        </button>
                        <input
                          type="text"
                          value={roomDraft}
                          onChange={(e) => setRoomDraft(e.target.value.slice(0, SOCIAL_MAX_CHAT_LEN))}
                          placeholder={`Message ${activeRoom.name}...`}
                          className="min-w-0 flex-1 bg-transparent text-xs text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
                        />
                        <button
                          type="submit"
                          disabled={!roomDraft.trim() && !roomGif}
                          aria-label="Send message"
                          className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--text)] text-[var(--bg)] disabled:opacity-40"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </form>
                  </>
                )}
              </div>
            </div>
          )}

          {/* ======================== PROFILE TAB (image_3ab25e8c.png & image_2f9d472a.png) ======================== */}
          {activeTab === 'profile' && profileSummary && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-2.5">
                  <div className="flex h-16 w-16 items-center justify-center rounded-full bg-gradient-to-br from-[#F0A342] to-[#B45309] text-xl font-extrabold text-white">
                    {profileSummary.handle.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="flex items-center gap-2">
                    <h1 className="heading-tight text-[28px] font-extrabold text-[var(--text)]">
                      {profileSummary.handle}
                    </h1>
                    {profileSummary.verified && (
                      <CheckCircle2 className="h-4 w-4 text-[#00A870] dark:text-[#2EE6A6]" />
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-5 text-xs">
                    <div>
                      <div className="text-[11px] text-[var(--muted)]">Return</div>
                      <div
                        className={`font-extrabold tabular-nums ${
                          (profileSummary.returnRwf ?? 0) > 0
                            ? 'text-[#00875F] dark:text-[#2EE6A6]'
                            : (profileSummary.returnRwf ?? 0) < 0
                              ? 'text-[#D92D20] dark:text-[#F87171]'
                              : 'text-[var(--text)]'
                        }`}
                      >
                        {formatSignedRwf(profileSummary.returnRwf ?? 0, locale)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--muted)]">Volume</div>
                      <div className="font-extrabold tabular-nums text-[var(--text)]">
                        {formatMoney(profileSummary.volumeRwf ?? 0, locale)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--muted)]">Followers</div>
                      <div className="font-extrabold tabular-nums text-[var(--text)]">
                        {profileSummary.followers}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--muted)]">Following</div>
                      <div className="font-extrabold tabular-nums text-[var(--text)]">
                        {profileSummary.following}
                      </div>
                    </div>
                  </div>
                  {profileSummary.rankBadge && (
                    <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-bold text-[var(--text)]">
                      <Award className="h-3.5 w-3.5 text-[#F0A342]" />
                      <span>{profileSummary.rankBadge}</span>
                    </div>
                  )}
                  <div className="text-[11px] text-[var(--muted)] tabular-nums">
                    {profileSummary.postsCount} posts · {profileSummary.tradesCount ?? 0} trades
                    {profileSummary.categories?.length
                      ? ` · ${profileSummary.categories.join(', ')}`
                      : ''}
                  </div>
                  {profileSummary.bio && !editingBio && (
                    <p className="max-w-md text-xs text-[var(--text)]/85">{profileSummary.bio}</p>
                  )}
                  {editingBio && isOwnProfile && (
                    <div className="flex max-w-md items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={bioDraft}
                        onChange={(e) => setBioDraft(e.target.value.slice(0, SOCIAL_MAX_BIO_LEN))}
                        placeholder="Add a short trader bio..."
                        className="h-9 flex-1 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 text-xs text-[var(--text)] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          updateMockProfileBio(viewerId, bioDraft);
                          setEditingBio(false);
                          refreshAll();
                          onNotify?.('Profile bio updated.');
                        }}
                        className="h-9 rounded-full bg-[var(--primary)] px-4 text-xs font-extrabold text-[var(--on-primary)]"
                      >
                        Save
                      </button>
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleShare(`#profile-${profileSummary.handle}`)}
                    aria-label="Share profile"
                    className="rounded-full p-2 text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
                  >
                    <Share2 className="h-4 w-4" />
                  </button>
                  {isOwnProfile ? (
                    <>
                      <span className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--line)] px-3 text-xs font-bold text-[var(--text)] tabular-nums">
                        <Users className="h-3.5 w-3.5" />
                        <span>{profileSummary.followers}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setBioDraft(profileSummary.bio ?? '');
                          setEditingBio((v) => !v);
                        }}
                        className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[var(--line)] px-4 text-xs font-extrabold text-[var(--text)] hover:bg-[var(--field)]"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>Edit</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleToggleFollow(profileSummary.userId)}
                      className={`h-9 rounded-full px-5 text-xs font-extrabold transition-colors ${
                        profileSummary.isFollowing
                          ? 'border border-[var(--line)] bg-[var(--field)] text-[var(--text)]'
                          : 'bg-[var(--text)] text-[var(--bg)] hover:opacity-90'
                      }`}
                    >
                      {profileSummary.isFollowing ? 'Following' : 'Follow'}
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {(isOwnProfile
                  ? (['posts', 'replies', 'likes', 'bookmarks', 'trades', 'stats', 'positions'] as const)
                  : (['posts', 'replies', 'likes', 'trades', 'stats', 'positions'] as const)
                ).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setProfileSubTab(t)}
                    className={`rounded-full border px-3.5 py-1.5 text-xs font-bold capitalize transition-colors ${
                      profileSubTab === t
                        ? 'border-[var(--text)] text-[var(--text)]'
                        : 'border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {t}
                  </button>
                ))}
              </div>

              {profileSubTab === 'positions' ? (
                (profileSummary.comboPositions?.length ?? 0) > 0 ? (
                  <div className="space-y-4">
                    {profileSummary.comboPositions!.map((combo) => (
                      <ComboEmbedCard
                        key={combo.id}
                        combo={combo}
                        variant="profile"
                        locale={locale}
                        onOpenLeg={(mid, matchup) => onOpenMarketById?.(mid, matchup)}
                      />
                    ))}
                  </div>
                ) : userPositions.length > 0 && isOwnProfile ? (
                  <div className="space-y-3">
                    {userPositions.map((pos) => (
                      <PositionEmbedCard
                        key={pos.marketId}
                        locale={locale}
                        position={{
                          marketId: pos.marketId,
                          label: `${pos.side === 'yes' ? 'Yes' : 'No'} · ${pos.title}`,
                          side: pos.side,
                          contracts: pos.contracts,
                          costRwf: pos.costRwf ?? null,
                          payoutRwf: pos.contracts * 100,
                        }}
                        onOpenMarket={onOpenMarketById}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] px-6 py-16 text-center">
                    <div className="text-sm font-extrabold text-[var(--text)]">No positions yet</div>
                    <p className="mt-1 text-xs text-[var(--muted)]">
                      Open positions and shared combos will appear here.
                    </p>
                  </div>
                )
              ) : profileSubTab === 'stats' ? (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="surface-crystal-static rounded-[14px] p-4">
                    <div className="text-xs text-[var(--muted)]">Return</div>
                    <div className="mt-1 text-lg font-extrabold tabular-nums text-[#00875F] dark:text-[#2EE6A6]">
                      {formatSignedRwf(profileSummary.returnRwf ?? 0, locale)}
                    </div>
                  </div>
                  <div className="surface-crystal-static rounded-[14px] p-4">
                    <div className="text-xs text-[var(--muted)]">Volume</div>
                    <div className="mt-1 text-lg font-extrabold tabular-nums text-[var(--text)]">
                      {formatMoney(profileSummary.volumeRwf ?? 0, locale)}
                    </div>
                  </div>
                  <div className="surface-crystal-static rounded-[14px] p-4">
                    <div className="text-xs text-[var(--muted)]">Total trades</div>
                    <div className="mt-1 text-lg font-extrabold tabular-nums text-[var(--text)]">
                      {profileSummary.tradesCount ?? 0}
                    </div>
                  </div>
                </div>
              ) : profileSubTab === 'trades' ? (
                <div className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] px-6 py-16 text-center text-xs text-[var(--muted)]">
                  No public trade history shared yet.
                </div>
              ) : profileDisplayedPosts.length === 0 ? (
                <div className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] px-6 py-20 text-center">
                  <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[var(--field)] text-[var(--muted)]">
                    <MessageSquare className="h-5 w-5" />
                  </span>
                  <div className="mt-3 text-sm font-extrabold text-[var(--text)]">
                    {profileSubTab === 'bookmarks'
                      ? 'No bookmarks yet'
                      : isOwnProfile
                        ? "You haven't posted yet"
                        : `No ${profileSubTab} yet`}
                  </div>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    {profileSubTab === 'bookmarks'
                      ? 'Bookmark posts from the feed to save them here.'
                      : 'Your posts show up here.'}
                  </p>
                  {isOwnProfile && (
                    <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('feed');
                          window.setTimeout(() => composerRef.current?.focus(), 60);
                        }}
                        className="h-9 rounded-full bg-[var(--text)] px-5 text-xs font-extrabold text-[var(--bg)]"
                      >
                        Write a post
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('feed')}
                        className="h-9 rounded-full border border-[var(--line)] px-5 text-xs font-extrabold text-[var(--text)] hover:bg-[var(--field)]"
                      >
                        Browse the feed
                      </button>
                    </div>
                  )}
                </div>
              ) : (
                <div className="divide-y divide-[var(--line)]/60 rounded-[18px] border border-[var(--line)] bg-[var(--surface)] px-5">
                  {profileDisplayedPosts.map((p) => (
                    <article key={p.id} className="space-y-2.5 py-4">
                      <div className="flex items-center gap-2 text-xs">
                        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--field)] text-[10px] font-extrabold text-[var(--text)]">
                          {p.authorHandle.slice(0, 2).toUpperCase()}
                        </span>
                        <span className="font-extrabold text-[var(--text)]">{p.authorHandle}</span>
                        <span className="text-[var(--muted)]">{formatRelativeTime(p.createdAt)}</span>
                      </div>
                      {p.body && <SafeMentionText text={p.body} className="pl-9 text-xs text-[var(--text)]/90" />}
                      {p.combo && (
                        <div className="pl-9">
                          <ComboEmbedCard
                            combo={p.combo}
                            variant="feed"
                            locale={locale}
                            onOpenLeg={(mid, matchup) => onOpenMarketById?.(mid, matchup)}
                            onOpenComboProfile={() => setProfileSubTab('positions')}
                          />
                        </div>
                      )}
                      {!p.combo && p.positions.length > 0 && (
                        <div className="pl-9">
                          <PositionEmbedCard
                            position={p.positions[0]}
                            locale={locale}
                            onOpenMarket={onOpenMarketById}
                            onOpenTraderPositions={() => setProfileSubTab('positions')}
                          />
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* ======================== LEADERBOARD TAB (image_45ce77d2.png) ======================== */}
          {activeTab === 'leaderboard' && (
            <div className="space-y-6">
              <h1 className="heading-tight text-[32px] font-extrabold text-[var(--text)]">
                Leaderboard
              </h1>

              {/* Filters */}
              <div className="flex flex-wrap items-center gap-2">
                <label className="relative inline-flex items-center">
                  <select
                    value={lbTimeframe}
                    onChange={(e) => setLbTimeframe(e.target.value as '7d' | '30d' | 'all')}
                    className="h-9 appearance-none rounded-full border border-[var(--line)] bg-[var(--surface)] pl-3.5 pr-8 text-xs font-bold text-[var(--text)] focus:outline-none"
                  >
                    <option value="7d">7d</option>
                    <option value="30d">30d</option>
                    <option value="all">All time</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-[var(--muted)]" />
                </label>

                <label className="relative inline-flex items-center">
                  <select
                    value={lbCategory}
                    onChange={(e) => setLbCategory(e.target.value)}
                    className="h-9 appearance-none rounded-full border border-[var(--line)] bg-[var(--surface)] pl-3.5 pr-8 text-xs font-bold text-[var(--text)] focus:outline-none"
                  >
                    <option value="All categories">All categories</option>
                    <option value="Sports">Sports</option>
                    <option value="Economy">Economy</option>
                    <option value="Weather & farming">Weather &amp; farming</option>
                    <option value="Finance">Finance</option>
                    <option value="Companies">Companies</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-[var(--muted)]" />
                </label>

                {(
                  [
                    { id: 'profit', label: 'Profit' },
                    { id: 'volume', label: 'Volume' },
                    { id: 'copied', label: 'Most copied' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setLbSort(s.id)}
                    className={`h-9 rounded-full border px-4 text-xs font-bold transition-colors ${
                      lbSort === s.id
                        ? 'border-[var(--text)] bg-[var(--field)] text-[var(--text)]'
                        : 'border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>

              {/* Top-3 podium */}
              {podiumOrder.length > 0 && (
                <div className="grid grid-cols-3 items-end gap-3 rounded-[20px] border border-[var(--line)] bg-gradient-to-b from-[#F0A342]/10 via-[var(--surface)] to-[var(--surface)] px-4 pb-6 pt-8 text-center">
                  {podiumOrder.map((entry) => {
                    const isFirst = entry.rank === 1;
                    return (
                      <div key={entry.userId} className={`flex flex-col items-center ${isFirst ? 'pb-4' : ''}`}>
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() => openTraderProfile(entry.userId, entry.handle, 'positions')}
                            className={`flex items-center justify-center rounded-full border-2 bg-[var(--field)] font-extrabold text-[var(--text)] shadow-lg ${
                              isFirst
                                ? 'h-20 w-20 border-[#F0A342] text-lg'
                                : entry.rank === 2
                                  ? 'h-16 w-16 border-slate-300 text-sm'
                                  : 'h-16 w-16 border-amber-700 text-sm'
                            }`}
                          >
                            {entry.handle.slice(0, 2).toUpperCase()}
                          </button>
                          <span
                            className={`absolute -bottom-2 left-1/2 flex h-6 w-6 -translate-x-1/2 items-center justify-center rounded-full text-[11px] font-black text-[#121212] ${
                              isFirst
                                ? 'bg-[#F5C542]'
                                : entry.rank === 2
                                  ? 'bg-slate-200'
                                  : 'bg-[#CD7F32] text-white'
                            }`}
                          >
                            {entry.rank}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => openTraderProfile(entry.userId, entry.handle, 'positions')}
                          className="mt-4 max-w-full truncate text-xs font-extrabold text-[var(--text)] hover:underline"
                        >
                          {entry.handle}
                        </button>
                        <div className="mt-0.5 text-xs font-bold tabular-nums text-[var(--text)]/90">
                          {lbSort === 'copied'
                            ? formatNumber(entry.copiedCount, locale)
                            : `${formatCompact(Math.abs(entry.score))} RWF`}
                        </div>
                        <button
                          type="button"
                          onClick={() => handleToggleFollow(entry.userId)}
                          className="mt-2 h-7 rounded-full border border-[var(--line)] bg-[var(--bg)] px-3.5 text-[11px] font-extrabold text-[var(--text)] hover:bg-[var(--field)]"
                        >
                          {entry.isFollowing ? 'Following' : 'Follow'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Ranked cards on mobile */}
              <div className="surface-crystal-static divide-y divide-[var(--line)]/70 overflow-hidden rounded-[16px] sm:hidden">
                {tableRows.map((row) => (
                  <div key={row.userId} className="flex items-start gap-3 px-4 py-3">
                    <span className="mt-1.5 w-5 shrink-0 text-xs font-bold tabular-nums text-[var(--muted)]">
                      {row.rank}
                    </span>
                    <button
                      type="button"
                      onClick={() => openTraderProfile(row.userId, row.handle, 'positions')}
                      className="flex min-w-0 flex-1 items-start gap-2.5 text-left"
                    >
                      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--field)] text-[10px] font-extrabold text-[var(--text)]">
                        {row.handle.slice(0, 2).toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="min-w-0 truncate text-sm font-extrabold text-[var(--text)]">
                            {row.handle}
                          </span>
                          <span
                            className={`shrink-0 text-sm font-extrabold tabular-nums ${
                              (row.profitRwf ?? 0) > 0
                                ? 'text-[#00875F] dark:text-[#2EE6A6]'
                                : (row.profitRwf ?? 0) < 0
                                  ? 'text-[#D92D20] dark:text-[#F87171]'
                                  : 'text-[var(--muted)]'
                            }`}
                          >
                            {row.profitRwf != null ? formatSignedRwf(row.profitRwf, locale) : '—'}
                          </span>
                        </span>
                        <span className="mt-0.5 block truncate text-[11px] font-medium tabular-nums text-[var(--muted)]">
                          {row.volumeRwf != null ? formatMoney(row.volumeRwf, locale) : '—'} vol ·{' '}
                          {formatNumber(row.copiedCount, locale)} copied
                        </span>
                      </span>
                    </button>
                  </div>
                ))}
              </div>

              {/* Ranked table on desktop/tablet */}
              <div className="surface-crystal-static hidden overflow-x-auto rounded-[16px] sm:block">
                <table className="w-full min-w-[520px] text-left text-xs">
                  <thead className="border-b border-[var(--line)] text-[11px] text-[var(--muted)]">
                    <tr>
                      <th className="px-4 py-3 font-bold">#</th>
                      <th className="px-4 py-3 font-bold">Name</th>
                      <th className="px-4 py-3 text-right font-bold">Profit</th>
                      <th className="px-4 py-3 text-right font-bold">Volume</th>
                      <th className="px-4 py-3 text-right font-bold">Copied</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]/50">
                    {tableRows.map((row) => (
                      <tr key={row.userId} className="hover:bg-[var(--field)]/40">
                        <td className="px-4 py-3 font-bold tabular-nums text-[var(--muted)]">
                          {row.rank}
                        </td>
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => openTraderProfile(row.userId, row.handle, 'positions')}
                            className="inline-flex items-center gap-2.5 font-extrabold text-[var(--text)] hover:underline"
                          >
                            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--field)] text-[10px] font-extrabold">
                              {row.handle.slice(0, 2).toUpperCase()}
                            </span>
                            <span>{row.handle}</span>
                          </button>
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-bold tabular-nums ${
                            (row.profitRwf ?? 0) > 0
                              ? 'text-[#00875F] dark:text-[#2EE6A6]'
                              : (row.profitRwf ?? 0) < 0
                                ? 'text-[#D92D20] dark:text-[#F87171]'
                                : 'text-[var(--muted)]'
                          }`}
                        >
                          {row.profitRwf != null ? formatSignedRwf(row.profitRwf, locale) : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-bold tabular-nums text-[var(--text)]">
                          {row.volumeRwf != null ? formatMoney(row.volumeRwf, locale) : '—'}
                        </td>
                        <td className="px-4 py-3 text-right font-extrabold tabular-nums text-[var(--text)]">
                          {formatNumber(row.copiedCount, locale)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-[var(--muted)]">
                {isBackend
                  ? 'Live leaderboard rankings from opted-in traders. Traders only appear publicly after opting in.'
                  : 'Sample leaderboard rankings shown in mock mode. Traders only appear publicly after opting in.'}
              </p>
            </div>
          )}
        </div>

        {/* RIGHT SIDEBAR */}
        {activeTab === 'leaderboard' ? (
          <aside className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] p-4 lg:sticky lg:top-20 lg:self-start">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#F0A342] to-[#B45309] text-xs font-extrabold text-white">
                {viewerHandle.slice(0, 2).toUpperCase()}
              </span>
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-[var(--text)]">
                  {lbOptIn ? 'Your profile is public' : 'Your profile is private'}
                </div>
                <p className="mt-0.5 text-[11px] text-[var(--muted)]">
                  {lbOptIn
                    ? 'You are opted in to appear on the community leaderboard.'
                    : 'Share your stats to climb the ranks'}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                if (!requireSignedIn()) return;
                const next = !lbOptIn;
                setMockLeaderboardOptIn(viewerId, next);
                setLbOptIn(next);
                refreshAll();
                onNotify?.(
                  next ? 'Joined the leaderboard (mock mode).' : 'Hidden from the leaderboard.'
                );
              }}
              className={`mt-4 inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-5 text-xs font-extrabold transition-colors ${
                lbOptIn
                  ? 'border border-[var(--line)] bg-[var(--field)] text-[var(--text)]'
                  : 'bg-[#00C886] text-[#042318] hover:opacity-95'
              }`}
            >
              <Trophy className="h-3.5 w-3.5" />
              <span>{lbOptIn ? 'Leave leaderboard' : 'Join leaderboard'}</span>
            </button>
          </aside>
        ) : activeTab !== 'chats' ? (
          renderRecommendedCard()
        ) : null}
      </div>

      {/* Positions Picker Modal */}
      <PositionsPickerModal
        open={posPickerOpen}
        positions={userPositions}
        selectedMarketIds={selectedPosMarketIds}
        locale={locale}
        onDone={(ids) => {
          setSelectedPosMarketIds(ids);
          setPosPickerOpen(false);
        }}
        onClose={() => setPosPickerOpen(false)}
      />

      {/* Reply Modal */}
      <ReplyModal
        open={Boolean(replyTarget)}
        parentPost={replyTarget}
        targetTitle={replyTarget?.targetTitle ?? 'Social Feed'}
        searchGifs={searchGifs}
        onSubmit={handleReplySubmit}
        onClose={() => setReplyTarget(null)}
      />

      {/* Report Modal */}
      {reportTarget && (
        <div
          className="glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setReportTarget(null)}
        >
          <form
            onSubmit={handleReportSubmit}
            onClick={(e) => e.stopPropagation()}
            className="glass-modal w-full max-w-[420px] space-y-4 rounded-[20px] p-5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[var(--text)]">Report post</h3>
              <button type="button" onClick={() => setReportTarget(null)}>
                <X className="h-4 w-4 text-[var(--muted)]" />
              </button>
            </div>
            <div className="space-y-2">
              {REPORT_REASONS.map((r) => (
                <label
                  key={r}
                  className="flex cursor-pointer items-center gap-2.5 rounded-[10px] border border-[var(--line)] px-3 py-2 text-xs text-[var(--text)]"
                >
                  <input
                    type="radio"
                    name="hubReport"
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
              placeholder="Optional details..."
              rows={2}
              className="w-full rounded-[10px] border border-[var(--line)] bg-[var(--field)] px-3 py-2 text-xs text-[var(--text)] focus:outline-none"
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
                className="h-9 rounded-full bg-[#D92D20] px-4 text-xs font-extrabold text-white"
              >
                Submit report
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Create Public Chat Room Modal */}
      {createRoomOpen && (
        <div
          className="glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setCreateRoomOpen(false)}
        >
          <form
            onSubmit={handleCreateRoom}
            onClick={(e) => e.stopPropagation()}
            className="glass-modal w-full max-w-[420px] space-y-4 rounded-[20px] p-5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[var(--text)]">Start a public chat</h3>
              <button type="button" onClick={() => setCreateRoomOpen(false)}>
                <X className="h-4 w-4 text-[var(--muted)]" />
              </button>
            </div>
            <label className="block space-y-1">
              <span className="text-xs font-bold text-[var(--muted)]">Room name</span>
              <input
                type="text"
                value={newRoomName}
                onChange={(e) => setNewRoomName(e.target.value)}
                placeholder="e.g. Kigali Earnings Watch"
                className="h-10 w-full rounded-[10px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs text-[var(--text)] focus:outline-none"
                autoFocus
              />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-bold text-[var(--muted)]">Category</span>
              <select
                value={newRoomCategory}
                onChange={(e) => setNewRoomCategory(e.target.value)}
                className="h-10 w-full rounded-[10px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs text-[var(--text)] focus:outline-none"
              >
                <option value="Sports">Sports</option>
                <option value="Economy">Economy</option>
                <option value="Weather & farming">Weather &amp; farming</option>
                <option value="Finance">Finance</option>
                <option value="Companies">Companies</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-bold text-[var(--muted)]">Description</span>
              <input
                type="text"
                value={newRoomDesc}
                onChange={(e) => setNewRoomDesc(e.target.value)}
                placeholder="What will traders discuss here?"
                className="h-10 w-full rounded-[10px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs text-[var(--text)] focus:outline-none"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateRoomOpen(false)}
                className="h-9 rounded-full border border-[var(--line)] px-4 text-xs font-bold text-[var(--text)]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="h-9 rounded-full bg-[#00C886] px-4 text-xs font-extrabold text-[#042318]"
              >
                Create room
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Mobile floating green compose FAB: moved further down and to the right, visible when compose is not visible */}
      {activeTab === 'feed' && isSignedIn && (
        <button
          type="button"
          aria-label={locale === 'fr' ? 'Nouveau post' : locale === 'rw' ? 'Andika ubutumwa' : 'New post'}
          data-testid="social-compose-fab"
          onClick={() => {
            window.scrollTo({ top: 0, behavior: 'smooth' });
            window.setTimeout(() => composerRef.current?.focus(), 220);
          }}
          className={`btn-crystal-primary fixed bottom-[calc(58px+env(safe-area-inset-bottom,0px)+12px)] right-3 z-[36] flex h-14 w-14 items-center justify-center rounded-full bg-[var(--primary)] text-[var(--on-primary)] shadow-lg transition-all duration-200 active:scale-95 md:hidden ${
            !composerVisible && overlayCount === 0 && !inputFocused && keyboardInset === 0
              ? 'translate-y-0 opacity-100'
              : 'pointer-events-none translate-y-20 opacity-0'
          }`}
        >
          <Plus className="h-6 w-6" strokeWidth={2.6} />
        </button>
      )}
    </div>
  );
};
