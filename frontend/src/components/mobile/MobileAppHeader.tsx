import React, { useEffect, useRef } from 'react';
import { ArrowLeft, Bell, Menu, Search, Wallet } from 'lucide-react';
import { formatMoney, translate, type Locale } from '../../i18n';
import { useScrollChrome } from './MobileScrollChrome';

export interface MobileCategoryStripItem {
  key: string;
  label: string;
  active: boolean;
  onSelect: () => void;
}

export interface MobileAppHeaderProps {
  logoSrc: string;
  signedIn: boolean;
  userInitials?: string;
  unreadCount: number;
  locale: Locale;
  sectionLabel?: string;
  alwaysShowSectionLabel?: boolean;
  showBack?: boolean;
  onBack?: () => void;
  showWalletChip?: boolean;
  showCategoryStrip?: boolean;
  categoryItems?: MobileCategoryStripItem[];
  totalCash?: number;
  onOpenMenu: () => void;
  onLogoClick: () => void;
  onOpenWallet?: () => void;
  onOpenSearch?: () => void;
  onOpenNotifications: () => void;
  onSignInClick?: () => void;
}

/**
 * Compact mobile app bar (<768px):
 * - Root tabs: [Account avatar] [esekoko (+ section title)] ... [Wallet chip] [Search] [Bell]
 * - Secondary / pushed pages: [← Back] [Page title] ... [Search] [Bell]
 * - Optional Row 2 (36px, collapses cleanly on scroll down): category strip
 */
export const MobileAppHeader: React.FC<MobileAppHeaderProps> = ({
  logoSrc,
  signedIn,
  userInitials,
  unreadCount,
  locale,
  sectionLabel,
  alwaysShowSectionLabel = false,
  showBack = false,
  onBack,
  showWalletChip = true,
  showCategoryStrip = false,
  categoryItems = [],
  totalCash = 0,
  onOpenMenu,
  onLogoClick,
  onOpenWallet,
  onOpenSearch,
  onOpenNotifications,
  onSignInClick,
}) => {
  const { chromeVisible, scrollY, focusedDetailCount } = useScrollChrome();
  const stripRef = useRef<HTMLDivElement | null>(null);
  const activeKey = categoryItems.find((c) => c.active)?.key;

  useEffect(() => {
    if (!stripRef.current || !activeKey) return;
    const activeEl = stripRef.current.querySelector<HTMLElement>(`[data-cat-key="${activeKey}"]`);
    if (activeEl && typeof activeEl.scrollIntoView === 'function') {
      activeEl.scrollIntoView({ block: 'nearest', inline: 'center', behavior: 'smooth' });
    }
  }, [activeKey]);

  if (focusedDetailCount > 0) return null;

  const isScrolled = scrollY > 64;
  const searchLabel =
    locale === 'fr' ? 'Rechercher' : locale === 'rw' ? 'Shakisha' : 'Search';
  const totalCashLabel =
    locale === 'fr'
      ? 'Espèces totales'
      : locale === 'rw'
        ? 'Amafaranga yose'
        : 'Total cash';
  const backLabel = translate(locale, 'nav.back');

  const displaySectionTitle = Boolean(
    signedIn && sectionLabel && (showBack || alwaysShowSectionLabel || isScrolled)
  );

  return (
    <header
      className="glass-bar sticky top-0 z-30 overflow-x-clip border-b border-[var(--line)] pt-safe md:hidden"
      data-testid="mobile-app-header"
    >
      {/* Row 1: Compact 48px bar */}
      <div className="flex h-12 items-center justify-between gap-2 px-2">
        <div className="flex min-w-0 items-center gap-1">
          {signedIn && showBack && onBack ? (
            <>
              <button
                type="button"
                onClick={onBack}
                data-testid="mobile-header-back"
                aria-label={backLabel}
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--text)] transition-colors active:bg-[var(--field)]"
              >
                <ArrowLeft className="h-5 w-5" />
              </button>
              <span className="min-w-0 truncate pr-2 text-[16px] font-extrabold tracking-[-0.02em] text-[var(--text)]">
                {sectionLabel || 'esekoko'}
              </span>
            </>
          ) : (
            <>
              {signedIn && (
                <button
                  type="button"
                  onClick={onOpenMenu}
                  aria-label="Open account menu"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-[var(--text)] transition-colors active:bg-[var(--field)]"
                >
                  {userInitials ? (
                    <span className="flex h-8 w-8 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--field)] text-[11px] font-extrabold tracking-tight text-[var(--text)]">
                      {userInitials}
                    </span>
                  ) : (
                    <Menu className="h-5 w-5" />
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={onLogoClick}
                aria-label={sectionLabel ? `esekoko ${sectionLabel}` : 'esekoko'}
                className="flex min-h-[44px] min-w-0 items-center gap-2 px-1 text-left"
              >
                <img src={logoSrc} alt="esekoko" className="h-[19px] w-auto shrink-0" />
                {displaySectionTitle && (
                  <span className="truncate border-l border-[var(--line)] pl-2 text-xs font-extrabold tracking-[-0.01em] text-[var(--text)]">
                    {sectionLabel}
                  </span>
                )}
              </button>
            </>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-0.5">
          {signedIn ? (
            <>
              {showWalletChip && onOpenWallet && (
                <button
                  type="button"
                  onClick={onOpenWallet}
                  data-testid="header-total-cash"
                  aria-label={`${totalCashLabel}: ${formatMoney(totalCash, locale)}`}
                  className="mr-0.5 inline-flex h-9 items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--line)] bg-[var(--field)] px-2.5 text-xs font-extrabold proportional-nums text-[var(--text)] transition-transform active:scale-95"
                >
                  <Wallet className="h-3.5 w-3.5 shrink-0 text-[var(--primary)]" />
                  <span>{formatMoney(totalCash, locale)}</span>
                </button>
              )}

              {onOpenSearch && (
                <button
                  type="button"
                  onClick={onOpenSearch}
                  aria-label={searchLabel}
                  data-testid="header-search-markets"
                  className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--text)] transition-colors active:bg-[var(--field)]"
                >
                  <Search className="h-[19px] w-[19px]" />
                </button>
              )}

              <button
                type="button"
                onClick={onOpenNotifications}
                aria-label={translate(locale, 'nav.notifications')}
                className="relative flex h-11 w-11 items-center justify-center rounded-full text-[var(--text)] transition-colors active:bg-[var(--field)]"
              >
                <Bell className="h-[19px] w-[19px]" />
                {unreadCount > 0 && (
                  <span className="absolute right-2.5 top-2.5 flex h-2.5 w-2.5 rounded-full bg-[var(--primary)] ring-2 ring-[var(--surface)]" />
                )}
              </button>
            </>
          ) : (
            onSignInClick && (
              <button
                type="button"
                onClick={onSignInClick}
                className="inline-flex h-10 items-center rounded-full bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)]"
              >
                {translate(locale, 'nav.signIn')}
              </button>
            )
          )}
        </div>
      </div>

      {/* Row 2: Collapsible contextual category strip */}
      {signedIn && showCategoryStrip && categoryItems.length > 0 && (
        <div
          data-swipe-ignore="true"
          className={`overflow-hidden transition-[max-height,opacity] duration-200 ease-out ${
            chromeVisible ? 'max-h-[38px] opacity-100' : 'max-h-0 opacity-0'
          }`}
          aria-hidden={!chromeVisible}
        >
          <div
            ref={stripRef}
            className="no-scrollbar flex h-[36px] items-stretch gap-5 overflow-x-auto px-4"
          >
            {categoryItems.map((item) => (
              <button
                key={item.key}
                type="button"
                data-cat-key={item.key}
                onClick={item.onSelect}
                className={`relative flex shrink-0 items-center whitespace-nowrap text-[12px] font-extrabold tracking-[0.02em] transition-colors ${
                  item.active ? 'text-[var(--text)]' : 'text-[var(--muted)]'
                }`}
              >
                <span>{item.label}</span>
                {item.active && (
                  <span className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full bg-[var(--primary)]" />
                )}
              </button>
            ))}
          </div>
        </div>
      )}
    </header>
  );
};
