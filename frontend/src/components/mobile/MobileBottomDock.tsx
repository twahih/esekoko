import React from 'react';
import {
  Briefcase,
  Compass,
  Ellipsis,
  Newspaper,
  Wallet,
} from 'lucide-react';
import { getDiscoveryCopy } from '../../discovery/predictionMath';
import type { Locale } from '../../i18n';
import type { ActiveRoute } from '../../types';
import { useScrollChrome } from './MobileScrollChrome';

export interface MobileBottomDockProps {
  route: ActiveRoute;
  locale: Locale;
  liveEventCount?: number;
  openPositionsCount?: number;
  moreOpen?: boolean;
  hidden?: boolean;
  onExplore: () => void;
  onToday: () => void;
  onPortfolio: () => void;
  onWallet: () => void;
  onMore: () => void;
}

/**
 * Consistent 5-tab mobile navigation bar (<768px):
 * News | Explore | Positions | Wallet | More
 *
 * Keeps core destinations accessible from every primary and secondary page
 * without mutating the dock or clipping content with oversized raised buttons.
 */
export const MobileBottomDock: React.FC<MobileBottomDockProps> = ({
  route,
  locale,
  liveEventCount = 0,
  openPositionsCount = 0,
  moreOpen = false,
  hidden = false,
  onExplore,
  onToday,
  onPortfolio,
  onWallet,
  onMore,
}) => {
  const { focusedDetailCount, inputFocused, keyboardInset } = useScrollChrome();
  if (hidden || focusedDetailCount > 0 || inputFocused || keyboardInset > 0) return null;

  const copy = getDiscoveryCopy(locale);

  const exploreLabel =
    locale === 'fr' ? 'Explorer' : locale === 'rw' ? 'Amasoko' : 'Explore';
  const positionsLabel =
    locale === 'fr' ? 'Positions' : locale === 'rw' ? 'Imyanya' : 'Positions';
  const walletLabel =
    locale === 'fr' ? 'Portefeuille' : locale === 'rw' ? 'Ikofi' : 'Wallet';
  const moreLabel =
    locale === 'fr' ? 'Plus' : locale === 'rw' ? 'Ibindi' : 'More';

  const isSecondaryDestination =
    route.view === 'watchlist' ||
    route.view === 'social' ||
    route.view === 'following' ||
    route.view === 'watch' ||
    route.view === 'account' ||
    route.view === 'help' ||
    route.view === 'legal' ||
    route.view === 'suggestions';

  const isMoreActive = moreOpen || isSecondaryDestination;
  const isExploreActive =
    !moreOpen &&
    (route.view === 'home' ||
      route.view === 'browse' ||
      route.view === 'market' ||
      route.view === 'event');
  const isTodayActive =
    !moreOpen && (route.view === 'today' || route.view === 'story');
  const isPortfolioActive = !moreOpen && route.view === 'portfolio';
  const isWalletActive = !moreOpen && route.view === 'wallet';

  const tabs = [
    {
      id: 'today',
      testId: 'mobile-dock-today',
      label: copy.today,
      active: isTodayActive,
      Icon: Newspaper,
      onClick: onToday,
      badgeDot: false,
    },
    {
      id: 'explore',
      testId: 'mobile-dock-explore',
      label: exploreLabel,
      active: isExploreActive,
      Icon: Compass,
      onClick: onExplore,
      badgeDot: false,
    },
    {
      id: 'portfolio',
      testId: 'mobile-dock-portfolio',
      label: positionsLabel,
      active: isPortfolioActive,
      Icon: Briefcase,
      onClick: onPortfolio,
      badgeDot: openPositionsCount > 0 && !isPortfolioActive,
    },
    {
      id: 'wallet',
      testId: 'mobile-dock-wallet',
      label: walletLabel,
      active: isWalletActive,
      Icon: Wallet,
      onClick: onWallet,
      badgeDot: false,
    },
    {
      id: 'more',
      testId: 'mobile-dock-more',
      label: moreLabel,
      active: isMoreActive,
      Icon: Ellipsis,
      onClick: onMore,
      badgeDot: liveEventCount > 0 && !isMoreActive,
    },
  ] as const;

  return (
    <nav
      aria-label="Primary"
      data-testid="mobile-bottom-dock"
      className="glass-dock fixed inset-x-0 bottom-0 z-40 border-t border-[var(--line)] pb-[max(4px,env(safe-area-inset-bottom,4px))] md:hidden"
    >
      <div className="mx-auto grid h-[56px] max-w-[520px] grid-cols-5 items-center px-1">
        {tabs.map(({ id, testId, label, active, Icon, onClick, badgeDot }) => (
          <button
            key={id}
            type="button"
            onClick={onClick}
            data-testid={testId}
            aria-current={active ? 'page' : undefined}
            aria-expanded={id === 'more' ? moreOpen : undefined}
            className={`relative flex min-h-[48px] min-w-0 flex-col items-center justify-center gap-1 rounded-[10px] px-1 text-[10px] transition-colors active:bg-[var(--field)]/60 ${
              active
                ? 'font-extrabold text-[var(--primary)]'
                : 'font-semibold text-[var(--muted)]'
            }`}
          >
            <span className="relative inline-flex">
              <Icon className="h-[20px] w-[20px] shrink-0" strokeWidth={active ? 2.35 : 1.85} />
              {badgeDot && (
                <span
                  aria-hidden="true"
                  className={`absolute -right-1 -top-0.5 h-2 w-2 rounded-full ring-2 ring-[var(--surface)] ${
                    id === 'more' ? 'bg-[#EF4444]' : 'bg-[var(--primary)]'
                  }`}
                />
              )}
            </span>
            <span className="max-w-full truncate leading-none tracking-[-0.01em]">{label}</span>
          </button>
        ))}
      </div>
    </nav>
  );
};
