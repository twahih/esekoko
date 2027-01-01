import React, { useEffect, useState } from 'react';
import { Award, CheckCircle2, MoreHorizontal, Share2, X } from 'lucide-react';
import { formatMoney, type Locale } from '../../i18n';
import type { SocialHubTab, SocialPost, SocialProfileSummary } from '../../social/socialTypes';
import { formatRelativeTime } from '../../social/socialStore';
import { ComboEmbedCard, PositionEmbedCard, SafeMentionText } from './PositionEmbedCard';

export type TraderProfileTab = 'posts' | 'replies' | 'likes' | 'trades' | 'stats' | 'positions';

interface TraderProfileModalProps {
  open: boolean;
  onClose: () => void;
  profile: SocialProfileSummary | null;
  posts: SocialPost[];
  replies: SocialPost[];
  likes: SocialPost[];
  initialTab?: TraderProfileTab;
  locale?: Locale;
  onToggleFollow: (userId: string) => void;
  onShare?: () => void;
  onRequestMarket?: () => void;
  onOpenMarket?: (marketId: string, label?: string) => void;
  onOpenSocialHub?: (tab: SocialHubTab) => void;
  onSelectTrader?: (userId: string, handle: string) => void;
}

function formatSignedRwf(n: number, locale: Locale = 'en'): string {
  const rounded = Math.round(n);
  if (rounded > 0) return `+${formatMoney(rounded, locale)}`;
  return formatMoney(rounded, locale);
}

/**
 * 3-column Trader Profile Modal matching Kalshi Screenshot (image_2f9d472a.png):
 * Return, Followers, Following, #rank pill, Posts/Replies/Likes/Trades/Stats/Positions tabs,
 * clickable combo cards with leg breakdown & Show N markets, and Recommended for you.
 */
export const TraderProfileModal: React.FC<TraderProfileModalProps> = ({
  open,
  onClose,
  profile,
  posts,
  replies,
  likes,
  initialTab = 'posts',
  locale = 'en',
  onToggleFollow,
  onShare,
  onRequestMarket,
  onOpenMarket,
  onOpenSocialHub,
  onSelectTrader,
}) => {
  const [tab, setTab] = useState<TraderProfileTab>(initialTab);

  useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab, profile?.userId]);

  if (!open || !profile) return null;

  const displayedPosts = tab === 'replies' ? replies : tab === 'likes' ? likes : posts;
  const comboList = profile.comboPositions ?? [];
  const returnVal = profile.returnRwf ?? 0;

  return (
    <div
      className="glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-3"
      role="dialog"
      aria-modal="true"
      aria-label={`${profile.handle} profile`}
      onClick={onClose}
    >
      <div
        className="glass-modal relative grid max-h-[90vh] w-full max-w-[1080px] grid-cols-1 gap-6 overflow-y-auto rounded-[20px] p-6 lg:grid-cols-[190px_1fr_260px]"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close profile"
          className="absolute right-4 top-4 rounded-full p-1.5 text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
        >
          <X className="h-4 w-4" />
        </button>

        {/* Left nav wired to full-page SocialHub */}
        <aside className="hidden space-y-2 lg:block">
          {(
            [
              { label: 'Feed', tab: 'feed' as SocialHubTab },
              { label: 'Chats', tab: 'chats' as SocialHubTab },
              { label: 'Your Profile', tab: 'profile' as SocialHubTab },
              { label: 'Leaderboard', tab: 'leaderboard' as SocialHubTab },
            ]
          ).map((item) => (
            <button
              key={item.tab}
              type="button"
              onClick={() => {
                onClose();
                onOpenSocialHub?.(item.tab);
              }}
              className={`block w-full rounded-[10px] px-3 py-2 text-left text-sm font-bold transition-colors ${
                item.tab === 'profile'
                  ? 'bg-[var(--field)] text-[var(--text)]'
                  : 'text-[var(--muted)] hover:bg-[var(--field)]/60 hover:text-[var(--text)]'
              }`}
            >
              {item.label}
            </button>
          ))}
          <div className="space-y-2 pt-3">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenSocialHub?.('feed');
              }}
              className="h-9 w-full rounded-full border border-[var(--line)] text-xs font-extrabold text-[var(--text)] hover:bg-[var(--field)]"
            >
              + Make a post
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onRequestMarket?.();
              }}
              className="h-9 w-full rounded-full border border-[var(--line)] text-xs font-extrabold text-[var(--text)] hover:bg-[var(--field)]"
            >
              Request market
            </button>
          </div>
        </aside>

        {/* Center profile matching image_2f9d472a.png */}
        <main className="min-w-0 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 pr-8">
            <div className="space-y-2.5">
              <div className="flex h-16 w-16 items-center justify-center rounded-[16px] bg-gradient-to-br from-[#00A870] to-[#0E7490] text-xl font-extrabold text-white shadow-sm">
                {profile.handle.slice(0, 2).toUpperCase()}
              </div>
              <div className="flex items-center gap-2">
                <h2 className="heading-tight text-2xl font-extrabold text-[var(--text)]">
                  {profile.handle}
                </h2>
                {profile.verified && (
                  <CheckCircle2 className="h-4 w-4 text-[#00A870] dark:text-[#2EE6A6]" />
                )}
              </div>
              <div className="flex flex-wrap items-center gap-5 text-xs">
                <div>
                  <div className="text-[11px] text-[var(--muted)]">Return</div>
                  <div
                    className={`font-extrabold tabular-nums ${
                      returnVal > 0
                        ? 'text-[#00875F] dark:text-[#2EE6A6]'
                        : returnVal < 0
                          ? 'text-[#D92D20] dark:text-[#F87171]'
                          : 'text-[var(--text)]'
                    }`}
                  >
                    {formatSignedRwf(returnVal, locale)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--muted)]">Followers</div>
                  <div className="font-extrabold tabular-nums text-[var(--text)]">
                    {profile.followers}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--muted)]">Following</div>
                  <div className="font-extrabold tabular-nums text-[var(--text)]">
                    {profile.following}
                  </div>
                </div>
              </div>

              {profile.rankBadge && (
                <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-bold text-[var(--text)]">
                  <Award className="h-3.5 w-3.5 text-[#F0A342]" />
                  <span>{profile.rankBadge}</span>
                </div>
              )}

              <div className="text-[11px] text-[var(--muted)] tabular-nums">
                {profile.postsCount} posts
                {profile.tradesCount != null ? ` · ${profile.tradesCount} trades` : ''}
                {profile.categories && profile.categories.length > 0
                  ? ` · ${profile.categories.join(', ')}`
                  : ''}
              </div>
              {profile.bio && (
                <p className="max-w-md text-xs text-[var(--text)]/85">{profile.bio}</p>
              )}
            </div>

            <div className="flex items-center gap-2">
              {onShare && (
                <button
                  type="button"
                  onClick={onShare}
                  aria-label="Share profile"
                  className="rounded-full p-2 text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
                >
                  <Share2 className="h-4 w-4" />
                </button>
              )}
              <button
                type="button"
                aria-label="Profile options"
                className="rounded-full p-2 text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
              >
                <MoreHorizontal className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onToggleFollow(profile.userId)}
                className={`h-9 rounded-full px-5 text-xs font-extrabold transition-colors ${
                  profile.isFollowing
                    ? 'border border-[var(--line)] bg-[var(--field)] text-[var(--text)]'
                    : 'bg-[var(--text)] text-[var(--bg)] hover:opacity-90'
                }`}
              >
                {profile.isFollowing ? 'Following' : 'Follow'}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(['posts', 'replies', 'likes', 'trades', 'stats', 'positions'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`rounded-full border px-3.5 py-1.5 text-xs font-bold capitalize transition-colors ${
                  tab === t
                    ? 'border-[var(--text)] text-[var(--text)]'
                    : 'border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="border-t border-[var(--line)] pt-4">
            {tab === 'positions' ? (
              comboList.length > 0 ? (
                <div className="space-y-3.5">
                  {comboList.map((combo) => (
                    <ComboEmbedCard
                      key={combo.id}
                      combo={combo}
                      variant="profile"
                      locale={locale}
                      onOpenLeg={(mid, matchup) => {
                        onClose();
                        onOpenMarket?.(mid, matchup);
                      }}
                    />
                  ))}
                </div>
              ) : (
                <div className="py-8 text-center text-xs text-[var(--muted)]">
                  No public positions shared by this trader yet.
                </div>
              )
            ) : tab === 'stats' ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-3.5">
                  <div className="text-[11px] text-[var(--muted)]">Net Return</div>
                  <div className="mt-1 text-base font-extrabold tabular-nums text-[#00875F] dark:text-[#2EE6A6]">
                    {formatSignedRwf(returnVal, locale)}
                  </div>
                </div>
                <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-3.5">
                  <div className="text-[11px] text-[var(--muted)]">Volume</div>
                  <div className="mt-1 text-base font-extrabold tabular-nums text-[var(--text)]">
                    {formatMoney(profile.volumeRwf ?? 0, locale)}
                  </div>
                </div>
                <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-3.5">
                  <div className="text-[11px] text-[var(--muted)]">Total Trades</div>
                  <div className="mt-1 text-base font-extrabold tabular-nums text-[var(--text)]">
                    {profile.tradesCount ?? 0}
                  </div>
                </div>
              </div>
            ) : tab === 'trades' ? (
              <div className="py-8 text-center text-xs text-[var(--muted)]">
                Recent public trade fills appear here when this trader shares trade history.
              </div>
            ) : displayedPosts.length === 0 ? (
              <div className="py-8 text-center text-xs text-[var(--muted)]">
                No {tab} yet.
              </div>
            ) : (
              <div className="divide-y divide-[var(--line)]/60">
                {displayedPosts.map((p) => (
                  <article key={p.id} className="space-y-2.5 py-4 first:pt-0">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--field)] text-[10px] font-extrabold text-[var(--text)]">
                        {p.authorHandle.slice(0, 2).toUpperCase()}
                      </span>
                      <span className="font-extrabold text-[var(--text)]">{p.authorHandle}</span>
                      <span className="text-[var(--muted)]">{formatRelativeTime(p.createdAt)}</span>
                    </div>
                    {p.body && (
                      <SafeMentionText
                        text={p.body}
                        className="pl-9 text-xs text-[var(--text)]/90"
                      />
                    )}
                    {p.combo && (
                      <div className="ml-9">
                        <ComboEmbedCard
                          combo={p.combo}
                          variant="feed"
                          locale={locale}
                          onOpenLeg={(mid, matchup) => {
                            onClose();
                            onOpenMarket?.(mid, matchup);
                          }}
                          onOpenComboProfile={() => setTab('positions')}
                        />
                      </div>
                    )}
                    {!p.combo && p.positions.length > 0 && (
                      <div className="ml-9">
                        <PositionEmbedCard
                          position={p.positions[0]}
                          targetTitle={p.targetTitle}
                          locale={locale}
                          onOpenMarket={(mid, label) => {
                            onClose();
                            onOpenMarket?.(mid, label);
                          }}
                          onOpenTraderPositions={() => setTab('positions')}
                        />
                      </div>
                    )}
                  </article>
                ))}
              </div>
            )}
          </div>
        </main>

        {/* Right sidebar */}
        <aside className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4 lg:mt-6 lg:self-start">
          <h3 className="text-sm font-extrabold text-[var(--text)]">Recommended for you</h3>
          <p className="mt-1 text-[11px] text-[var(--muted)]">
            Follow traders to see their trades and posts in your feed
          </p>
          <div className="mt-4 space-y-3">
            {profile.recommended.map((rec) => (
              <div key={rec.userId} className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onSelectTrader?.(rec.userId, rec.handle)}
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
                  onClick={() => onToggleFollow(rec.userId)}
                  className={`h-7 shrink-0 rounded-full px-3 text-[11px] font-extrabold transition-colors ${
                    rec.isFollowing
                      ? 'border border-[var(--line)] bg-[var(--field)] text-[var(--text)]'
                      : 'border border-[var(--line)] text-[var(--text)] hover:bg-[var(--field)]'
                  }`}
                >
                  {rec.isFollowing ? 'Following' : 'Follow'}
                </button>
              </div>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
};
