import React from 'react';
import {
  Bookmark,
  Briefcase,
  Compass,
  Ellipsis,
  Newspaper,
  PlayCircle,
  Plus,
  Radio,
  Search,
} from 'lucide-react';
import { getDiscoveryCopy } from '../../discovery/predictionMath';
import type { Locale } from '../../i18n';
import type { ActiveRoute } from '../../types';
import { useScrollChrome } from './MobileScrollChrome';

export interface MobileBottomDockProps {
  route: ActiveRoute;
  surface: 'discover' | 'markets';
  locale: Locale;
  isLiveActive?: boolean;
  liveEventCount?: number;
  moreOpen?: boolean;
  searchOpen?: boolean;
  hidden?: boolean;
  onExplore: () => void;
  onLive: () => void;
  onDeposit: () => void;
  onPortfolio: () => void;
  onToday: () => void;
  onFollowing: () => void;
  onWatch: () => void;
  onSearch: () => void;
  onMore: () => void;
}

/**
 * Anchored 5-slot primary mobile navigation dock (<768px):
 * Preserves the exact 5-column raised-center structure while context-switching
 * its destinations between Markets and Discover, always keeping More in slot 5.
 *
 * - Markets:  Explore | Live | + Deposit | Portfolio | More
 * - Discover: Today   | Following | Search | Watch | More
 */
export const MobileBottomDock: React.FC<MobileBottomDockProps> = ({
  route,
  surface,
  locale,
  isLiveActive = false,
  liveEventCount = 0,
  moreOpen = false,
  searchOpen = false,
  hidden = false,
  onExplore,
  onLive,
  onDeposit,
  onPortfolio,
  onToday,
  onFollowing,
  onWatch,
  onSearch,
  onMore,
}) => {
  const { focusedDetailCount, inputFocused, keyboardInset } = useScrollChrome();
  if (hidden || focusedDetailCount > 0 || inputFocused || keyboardInset > 0) return null;

  const copy = getDiscoveryCopy(locale);

  const exploreLabel =
    locale === 'fr' ? 'Explorer' : locale === 'rw' ? 'Shakisha' : 'Explore';
  const liveLabel =
    locale === 'fr' ? 'En direct' : locale === 'rw' ? 'Biriho' : 'Live';
  const portfolioLabel =
    locale === 'fr' ? 'Positions' : locale === 'rw' ? 'Imyanya' : 'Portfolio';
  const followingShort =
    locale === 'fr' ? 'Suivis' : locale === 'rw' ? 'Ibyawe' : copy.following;
  const searchLabel =
    locale === 'fr' ? 'Chercher' : locale === 'rw' ? 'Shakisha' : 'Search';
  const moreLabel =
    locale === 'fr' ? 'Plus' : locale === 'rw' ? 'Ibindi' : 'More';

  const isSecondaryMore =
    moreOpen ||
    route.view === 'social' ||
    route.view === 'help' ||
    route.view === 'legal' ||
    route.view === 'account';

  const isExploreActive =
    !isSecondaryMore && !isLiveActive && (route.view === 'home' || route.view === 'browse');
  const isPortfolioActive =
    !isSecondaryMore && (route.view === 'portfolio' || route.view === 'wallet');

  const isTodayActive =
    !isSecondaryMore && !searchOpen && (route.view === 'today' || route.view === 'story');
  const isFollowingActive = !isSecondaryMore && !searchOpen && route.view === 'following';
  const isWatchActive = !isSecondaryMore && !searchOpen && route.view === 'watch';

  return (
    <nav
      aria-label="Primary"
      data-testid="mobile-bottom-dock"
      data-dock-surface={surface}
      className="glass-dock fixed inset-x-0 bottom-0 z-40 border-t border-[var(--line)] pb-[max(6px,env(safe-area-inset-bottom,6px))] md:hidden"
    >
      <div className="mx-auto grid h-[58px] max-w-[520px] grid-cols-5 items-end px-1">
        {surface === 'markets' ? (
          <>
            {/* 1. Explore */}
            <button
              type="button"
              onClick={onExplore}
              data-testid="mobile-dock-explore"
              aria-current={isExploreActive ? 'page' : undefined}
              className={`flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-1 text-[10px] font-bold transition-colors ${
                isExploreActive ? 'text-[var(--primary)]' : 'text-[var(--muted)]'
              }`}
            >
              <Compass className="h-[20px] w-[20px] shrink-0" strokeWidth={isExploreActive ? 2.3 : 1.9} />
              <span className="max-w-full truncate leading-none">{exploreLabel}</span>
            </button>

            {/* 2. Live */}
            <button
              type="button"
              onClick={onLive}
              data-testid="mobile-dock-live"
              aria-current={isLiveActive ? 'page' : undefined}
              className={`relative flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-1 text-[10px] font-bold transition-colors ${
                isLiveActive ? 'text-[var(--primary)]' : 'text-[var(--muted)]'
              }`}
            >
              <span className="relative inline-flex">
                <Radio className="h-[20px] w-[20px] shrink-0" strokeWidth={isLiveActive ? 2.3 : 1.9} />
                {liveEventCount > 0 && (
                  <span className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-[#EF4444]" />
                )}
              </span>
              <span className="max-w-full truncate leading-none">{liveLabel}</span>
            </button>

            {/* 3. Center Raised Deposit */}
            <button
              type="button"
              onClick={onDeposit}
              data-testid="mobile-dock-deposit"
              className="flex min-h-[56px] min-w-0 flex-col items-center justify-end gap-1 pb-1 text-[10px] font-extrabold text-[var(--primary)]"
            >
              <span className="-mt-5 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--primary)] text-[var(--on-primary)] shadow-lg ring-4 ring-[var(--surface)] transition-transform active:scale-95">
                <Plus className="h-6 w-6" strokeWidth={2.5} />
              </span>
              <span className="max-w-full truncate leading-none">
                {locale === 'fr' ? 'Dépôt' : locale === 'rw' ? 'Kubitsa' : 'Deposit'}
              </span>
            </button>

            {/* 4. Portfolio */}
            <button
              type="button"
              onClick={onPortfolio}
              data-testid="mobile-dock-portfolio"
              aria-current={isPortfolioActive ? 'page' : undefined}
              className={`flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-1 text-[10px] font-bold transition-colors ${
                isPortfolioActive ? 'text-[var(--primary)]' : 'text-[var(--muted)]'
              }`}
            >
              <Briefcase className="h-[20px] w-[20px] shrink-0" strokeWidth={isPortfolioActive ? 2.3 : 1.9} />
              <span className="max-w-full truncate leading-none">{portfolioLabel}</span>
            </button>
          </>
        ) : (
          <>
            {/* 1. Today */}
            <button
              type="button"
              onClick={onToday}
              data-testid="mobile-dock-today"
              aria-current={isTodayActive ? 'page' : undefined}
              className={`flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-1 text-[10px] font-bold transition-colors ${
                isTodayActive ? 'text-[var(--primary)]' : 'text-[var(--muted)]'
              }`}
            >
              <Newspaper className="h-[20px] w-[20px] shrink-0" strokeWidth={isTodayActive ? 2.3 : 1.9} />
              <span className="max-w-full truncate leading-none">{copy.today}</span>
            </button>

            {/* 2. Following */}
            <button
              type="button"
              onClick={onFollowing}
              data-testid="mobile-dock-following"
              aria-current={isFollowingActive ? 'page' : undefined}
              className={`flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-1 text-[10px] font-bold transition-colors ${
                isFollowingActive ? 'text-[var(--primary)]' : 'text-[var(--muted)]'
              }`}
            >
              <Bookmark className="h-[20px] w-[20px] shrink-0" strokeWidth={isFollowingActive ? 2.3 : 1.9} />
              <span className="max-w-full truncate leading-none">{followingShort}</span>
            </button>

            {/* 3. Center Raised Search */}
            <button
              type="button"
              onClick={onSearch}
              data-testid="mobile-dock-search"
              aria-expanded={searchOpen}
              className="flex min-h-[56px] min-w-0 flex-col items-center justify-end gap-1 pb-1 text-[10px] font-extrabold text-[var(--primary)]"
            >
              <span className="-mt-5 flex h-12 w-12 items-center justify-center rounded-full bg-[var(--primary)] text-[var(--on-primary)] shadow-lg ring-4 ring-[var(--surface)] transition-transform active:scale-95">
                <Search className="h-5 w-5" strokeWidth={2.5} />
              </span>
              <span className="max-w-full truncate leading-none">{searchLabel}</span>
            </button>

            {/* 4. Watch */}
            <button
              type="button"
              onClick={onWatch}
              data-testid="mobile-dock-watch"
              aria-current={isWatchActive ? 'page' : undefined}
              className={`flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-1 text-[10px] font-bold transition-colors ${
                isWatchActive ? 'text-[var(--primary)]' : 'text-[var(--muted)]'
              }`}
            >
              <PlayCircle className="h-[20px] w-[20px] shrink-0" strokeWidth={isWatchActive ? 2.3 : 1.9} />
              <span className="max-w-full truncate leading-none">{copy.watch}</span>
            </button>
          </>
        )}

        {/* 5. More (Always present in exact slot 5 across both surfaces) */}
        <button
          type="button"
          onClick={onMore}
          data-testid="mobile-dock-more"
          aria-expanded={moreOpen}
          className={`flex min-h-[52px] min-w-0 flex-col items-center justify-center gap-1 text-[10px] font-bold transition-colors ${
            isSecondaryMore ? 'text-[var(--primary)]' : 'text-[var(--muted)]'
          }`}
        >
          <Ellipsis className="h-[20px] w-[20px] shrink-0" strokeWidth={isSecondaryMore ? 2.4 : 2} />
          <span className="max-w-full truncate leading-none">{moreLabel}</span>
        </button>
      </div>
    </nav>
  );
};
