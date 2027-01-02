import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Briefcase,
  ChevronDown,
  ChevronRight,
  Compass,
  FileText,
  Globe,
  HelpCircle,
  LogOut,
  MessageSquarePlus,
  Moon,
  Newspaper,
  PlayCircle,
  Plus,
  Radio,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Star,
  Sun,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import type { LegalPageKey } from './LegalView';
import type { DiscoveryViewMode } from './MarketCard';
import { MobileBottomSheet } from './mobile/MobileBottomSheet';
import { getDiscoveryCopy } from '../discovery/predictionMath';
import { formatMoney, translate, type Locale } from '../i18n';
import type { ActiveRoute } from '../types';

export interface MoreMenuCallbacks {
  surface?: 'discover' | 'markets';
  locale: Locale;
  liveEventCount: number;
  route: ActiveRoute;
  userName?: string;
  userInitials?: string;
  availableCash?: number;
  watchlistCount?: number;
  isDark?: boolean;
  viewMode?: DiscoveryViewMode;
  onToday: () => void;
  onFollowing: () => void;
  onWatch: () => void;
  onSearch: () => void;
  onMarkets: () => void;
  onLive: () => void;
  onDeposit: () => void;
  onPortfolio: () => void;
  onSocial: () => void;
  onWatchlist: () => void;
  onWallet: () => void;
  onAccount?: () => void;
  onToggleTheme?: () => void;
  onCycleLocale?: () => void;
  onToggleViewMode?: () => void;
  onSignOut?: () => void;
  onSuggest: () => void;
  onOpenHelp: () => void;
  onOpenLegal: (page: LegalPageKey) => void;
}

interface MoreMenuItem {
  id: string;
  label: string;
  valueText?: string;
  badge?: string;
  active?: boolean;
  tone?: 'default' | 'danger';
  Icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

interface MoreMenuSection {
  id: string;
  title: string;
  items: MoreMenuItem[];
}

function buildDesktopSections(cb: MoreMenuCallbacks): MoreMenuSection[] {
  const { locale, liveEventCount, route, watchlistCount } = cb;
  const copy = getDiscoveryCopy(locale);

  const searchLabel =
    locale === 'fr' ? 'Rechercher' : locale === 'rw' ? 'Shakisha' : 'Search';
  const liveLabel =
    locale === 'fr' ? 'Sports en direct' : locale === 'rw' ? 'Imikino iri kuba' : 'Live Sports';
  const suggestLabel =
    locale === 'fr' ? 'Proposer un marché' : locale === 'rw' ? 'Saba isoko' : 'Request a market';
  const helpLabel =
    locale === 'fr' ? "Centre d'aide" : locale === 'rw' ? 'Ubufasha' : 'Help Center';
  const socialDescBadge =
    locale === 'fr' ? 'Communauté' : locale === 'rw' ? 'Abandi' : undefined;

  return [
    {
      id: 'discover',
      title: locale === 'fr' ? 'DÉCOUVRIR' : locale === 'rw' ? 'MENYA' : 'DISCOVER',
      items: [
        {
          id: 'more-markets',
          label: copy.markets,
          active: route.view === 'home' || route.view === 'browse',
          Icon: Compass,
          onSelect: cb.onMarkets,
        },
        {
          id: 'more-today',
          label: copy.today,
          active: route.view === 'today' || route.view === 'story',
          Icon: Newspaper,
          onSelect: cb.onToday,
        },
        {
          id: 'more-following',
          label: copy.following,
          active: route.view === 'following',
          Icon: Bookmark,
          onSelect: cb.onFollowing,
        },
        {
          id: 'more-watch',
          label: copy.watch,
          active: route.view === 'watch',
          Icon: PlayCircle,
          onSelect: cb.onWatch,
        },
        {
          id: 'more-search',
          label: searchLabel,
          Icon: Search,
          onSelect: cb.onSearch,
        },
      ],
    },
    {
      id: 'community',
      title: locale === 'fr' ? 'COMMUNAUTÉ' : locale === 'rw' ? 'UMURYANGO' : 'COMMUNITY',
      items: [
        {
          id: 'more-social',
          label: 'Social',
          badge: socialDescBadge,
          active: route.view === 'social',
          Icon: Users,
          onSelect: cb.onSocial,
        },
        {
          id: 'more-live',
          label: liveLabel,
          badge: liveEventCount > 0 ? String(liveEventCount) : undefined,
          Icon: Radio,
          onSelect: cb.onLive,
        },
        {
          id: 'more-suggest',
          label: suggestLabel,
          active: route.view === 'suggestions',
          Icon: MessageSquarePlus,
          onSelect: cb.onSuggest,
        },
      ],
    },
    {
      id: 'exchange',
      title: locale === 'fr' ? 'COMPTE & LISTE' : locale === 'rw' ? 'KONTI' : 'EXCHANGE',
      items: [
        {
          id: 'more-watchlist',
          label: translate(locale, 'kalshi.watchlist'),
          valueText: watchlistCount && watchlistCount > 0 ? String(watchlistCount) : undefined,
          active: route.view === 'watchlist',
          Icon: Star,
          onSelect: cb.onWatchlist,
        },
        {
          id: 'more-portfolio',
          label: translate(locale, 'nav.portfolio'),
          active: route.view === 'portfolio',
          Icon: Briefcase,
          onSelect: cb.onPortfolio,
        },
        {
          id: 'more-wallet',
          label: translate(locale, 'kalshi.transfersLimits'),
          active: route.view === 'wallet',
          Icon: Wallet,
          onSelect: cb.onWallet,
        },
      ],
    },
    {
      id: 'policies',
      title: locale === 'fr' ? 'RÈGLES & AIDE' : locale === 'rw' ? 'AMATEGEKO' : 'POLICIES & HELP',
      items: [
        {
          id: 'more-rules',
          label: translate(locale, 'legal.rulesTitle'),
          active: route.view === 'legal' && route.page === 'rules',
          Icon: ShieldCheck,
          onSelect: () => cb.onOpenLegal('rules'),
        },
        {
          id: 'more-responsible',
          label: translate(locale, 'legal.responsibleTitle'),
          active: route.view === 'legal' && route.page === 'responsible-play',
          Icon: ShieldCheck,
          onSelect: () => cb.onOpenLegal('responsible-play'),
        },
        {
          id: 'more-terms',
          label: translate(locale, 'legal.termsTitle'),
          active: route.view === 'legal' && route.page === 'terms',
          Icon: FileText,
          onSelect: () => cb.onOpenLegal('terms'),
        },
        {
          id: 'more-privacy',
          label: translate(locale, 'legal.privacyTitle'),
          active: route.view === 'legal' && route.page === 'privacy',
          Icon: FileText,
          onSelect: () => cb.onOpenLegal('privacy'),
        },
        {
          id: 'more-help',
          label: helpLabel,
          active: route.view === 'help',
          Icon: HelpCircle,
          onSelect: cb.onOpenHelp,
        },
      ],
    },
  ];
}

function buildMobileSections(cb: MoreMenuCallbacks): MoreMenuSection[] {
  const { locale, liveEventCount, route, watchlistCount, isDark, viewMode } = cb;
  const copy = getDiscoveryCopy(locale);

  const liveLabel =
    locale === 'fr' ? 'Sports en direct' : locale === 'rw' ? 'Imikino iri kuba' : 'Live Sports';
  const suggestLabel =
    locale === 'fr' ? 'Proposer un marché' : locale === 'rw' ? 'Saba isoko' : 'Request a market';
  const helpLabel =
    locale === 'fr' ? "Centre d'aide" : locale === 'rw' ? 'Ubufasha' : 'Help Center';
  const accountLabel =
    locale === 'fr'
      ? 'Compte & vérification'
      : locale === 'rw'
        ? 'Konti n’iyemeza'
        : 'Account & verification';
  const languageLabel =
    locale === 'fr' ? 'Langue' : locale === 'rw' ? 'Ururimi' : 'Language';
  const themeLabel =
    locale === 'fr' ? 'Apparence' : locale === 'rw' ? 'Imigaragarire' : 'Appearance';
  const themeValue = isDark
    ? locale === 'fr'
      ? 'Sombre'
      : locale === 'rw'
        ? 'Umwijima'
        : 'Dark'
    : locale === 'fr'
      ? 'Clair'
      : locale === 'rw'
        ? 'Urumuri'
        : 'Light';
  const modeLabel =
    locale === 'fr' ? 'Mode' : locale === 'rw' ? 'Uburyo' : 'Trade mode';
  const modeValue =
    viewMode === 'trader'
      ? locale === 'fr'
        ? 'Trader Pro'
        : locale === 'rw'
          ? 'Umucuruzi'
          : 'Pro Trader'
      : locale === 'fr'
        ? 'Simple'
        : locale === 'rw'
          ? 'Byoroshye'
          : 'Simple';
  const signOutLabel =
    locale === 'fr' ? 'Déconnexion' : locale === 'rw' ? 'Sohoka' : 'Sign out';

  const discoverItems: MoreMenuItem[] = [
    {
      id: 'more-live',
      label: liveLabel,
      badge: liveEventCount > 0 ? String(liveEventCount) : undefined,
      Icon: Radio,
      onSelect: cb.onLive,
    },
    {
      id: 'more-social',
      label: 'Social',
      active: route.view === 'social',
      Icon: Users,
      onSelect: cb.onSocial,
    },
    {
      id: 'more-following',
      label: copy.following,
      active: route.view === 'following',
      Icon: Bookmark,
      onSelect: cb.onFollowing,
    },
    {
      id: 'more-watch',
      label: copy.watch,
      active: route.view === 'watch',
      Icon: PlayCircle,
      onSelect: cb.onWatch,
    },
    {
      id: 'more-suggest',
      label: suggestLabel,
      active: route.view === 'suggestions',
      Icon: MessageSquarePlus,
      onSelect: cb.onSuggest,
    },
  ];

  const accountItems: MoreMenuItem[] = [
    {
      id: 'more-watchlist',
      label: translate(locale, 'kalshi.watchlist'),
      valueText: watchlistCount && watchlistCount > 0 ? String(watchlistCount) : undefined,
      active: route.view === 'watchlist',
      Icon: Star,
      onSelect: cb.onWatchlist,
    },
    {
      id: 'more-wallet',
      label: translate(locale, 'kalshi.transfersLimits'),
      active: route.view === 'wallet',
      Icon: Wallet,
      onSelect: cb.onWallet,
    },
  ];

  if (cb.onAccount) {
    accountItems.push({
      id: 'more-account',
      label: accountLabel,
      active: route.view === 'account',
      Icon: UserCheck,
      onSelect: cb.onAccount,
    });
  }

  if (cb.onToggleViewMode) {
    accountItems.push({
      id: 'more-view-mode',
      label: modeLabel,
      valueText: modeValue,
      Icon: SlidersHorizontal,
      onSelect: cb.onToggleViewMode,
    });
  }

  if (cb.onCycleLocale) {
    accountItems.push({
      id: 'more-locale',
      label: languageLabel,
      valueText: locale.toUpperCase(),
      Icon: Globe,
      onSelect: cb.onCycleLocale,
    });
  }

  if (cb.onToggleTheme) {
    accountItems.push({
      id: 'more-theme',
      label: themeLabel,
      valueText: themeValue,
      Icon: isDark ? Moon : Sun,
      onSelect: cb.onToggleTheme,
    });
  }

  const sections: MoreMenuSection[] = [
    {
      id: 'discover',
      title:
        locale === 'fr'
          ? 'DÉCOUVRIR & COMMUNAUTÉ'
          : locale === 'rw'
            ? 'MENYA N’UMURYANGO'
            : 'DISCOVER & COMMUNITY',
      items: discoverItems,
    },
    {
      id: 'account',
      title:
        locale === 'fr'
          ? 'COMPTE & PRÉFÉRENCES'
          : locale === 'rw'
            ? 'KONTI N’IGENAMITERERE'
            : 'ACCOUNT & PREFERENCES',
      items: accountItems,
    },
    {
      id: 'policies',
      title: locale === 'fr' ? 'RÈGLES & AIDE' : locale === 'rw' ? 'AMATEGEKO' : 'RULES & HELP',
      items: [
        {
          id: 'more-help',
          label: helpLabel,
          active: route.view === 'help',
          Icon: HelpCircle,
          onSelect: cb.onOpenHelp,
        },
        {
          id: 'more-rules',
          label: translate(locale, 'legal.rulesTitle'),
          active: route.view === 'legal' && route.page === 'rules',
          Icon: ShieldCheck,
          onSelect: () => cb.onOpenLegal('rules'),
        },
        {
          id: 'more-responsible',
          label: translate(locale, 'legal.responsibleTitle'),
          active: route.view === 'legal' && route.page === 'responsible-play',
          Icon: ShieldCheck,
          onSelect: () => cb.onOpenLegal('responsible-play'),
        },
        {
          id: 'more-terms',
          label: translate(locale, 'legal.termsTitle'),
          active: route.view === 'legal' && route.page === 'terms',
          Icon: FileText,
          onSelect: () => cb.onOpenLegal('terms'),
        },
        {
          id: 'more-privacy',
          label: translate(locale, 'legal.privacyTitle'),
          active: route.view === 'legal' && route.page === 'privacy',
          Icon: FileText,
          onSelect: () => cb.onOpenLegal('privacy'),
        },
      ],
    },
  ];

  if (cb.onSignOut) {
    sections.push({
      id: 'session',
      title: locale === 'fr' ? 'SESSION' : locale === 'rw' ? 'UMWIYANDIKO' : 'SESSION',
      items: [
        {
          id: 'more-signout',
          label: signOutLabel,
          tone: 'danger',
          Icon: LogOut,
          onSelect: cb.onSignOut,
        },
      ],
    });
  }

  return sections;
}

export const DesktopMoreMenu: React.FC<MoreMenuCallbacks> = (props) => {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const sections = buildDesktopSections(props);
  const moreLabel =
    props.locale === 'fr' ? 'Plus' : props.locale === 'rw' ? 'Ibindi' : 'More';

  const isSecondaryActive =
    props.route.view === 'social' ||
    props.route.view === 'help' ||
    props.route.view === 'legal' ||
    props.route.view === 'watchlist';

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        data-testid="desktop-more-trigger"
        className={`inline-flex items-center gap-1 whitespace-nowrap text-xs font-bold transition-colors ${
          open || isSecondaryActive
            ? 'text-[var(--primary)]'
            : 'text-[var(--muted)] hover:text-[var(--text)]'
        }`}
      >
        <span>{moreLabel}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 transition-transform duration-150 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label={moreLabel}
          data-testid="desktop-more-popover"
          className="absolute left-0 top-[calc(100%+12px)] z-50 max-h-[76vh] w-[268px] overflow-y-auto rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-2 shadow-2xl"
        >
          {sections.map((section, idx) => (
            <div
              key={section.id}
              className={idx > 0 ? 'mt-2 border-t border-[var(--line)] pt-2' : ''}
            >
              <div className="px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-[0.07em] text-[var(--muted)]">
                {section.title}
              </div>
              <div className="space-y-0.5">
                {section.items.map(({ id, label, badge, valueText, active, Icon, onSelect }) => (
                  <button
                    key={id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpen(false);
                      onSelect();
                    }}
                    className={`flex min-h-[38px] w-full items-center justify-between gap-2.5 rounded-[10px] px-2.5 py-1.5 text-left text-[13px] font-semibold transition-colors ${
                      active
                        ? 'bg-[var(--primary)]/12 font-bold text-[var(--primary)]'
                        : 'text-[var(--text)] hover:bg-[var(--field)]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2.5">
                      <Icon className="h-4 w-4 shrink-0 text-[var(--muted)]" />
                      <span className="truncate">{label}</span>
                    </span>
                    {badge ? (
                      <span className="shrink-0 text-[11px] font-extrabold tabular-nums text-[#EF4444]">
                        {badge}
                      </span>
                    ) : valueText ? (
                      <span className="shrink-0 text-[11px] font-bold tabular-nums text-[var(--muted)]">
                        {valueText}
                      </span>
                    ) : null}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export interface MobileMoreSheetProps extends MoreMenuCallbacks {
  open: boolean;
  onClose: () => void;
}

export const MobileMoreSheet: React.FC<MobileMoreSheetProps> = ({
  open,
  onClose,
  ...callbacks
}) => {
  const sections = buildMobileSections(callbacks);
  const { locale, userName, userInitials, availableCash, watchlistCount, liveEventCount } = callbacks;
  const moreTitle =
    locale === 'fr' ? 'Plus' : locale === 'rw' ? 'Ibindi' : 'More';
  const depositLabel =
    locale === 'fr' ? 'Déposer' : locale === 'rw' ? 'Kubitsa' : 'Deposit';
  const watchlistLabel = translate(locale, 'kalshi.watchlist');
  const liveShortLabel =
    locale === 'fr' ? 'En direct' : locale === 'rw' ? 'Imikino' : 'Live';
  const accountSubLabel =
    locale === 'fr'
      ? 'Profil, vérif. et sécurité'
      : locale === 'rw'
        ? 'Konti n’umutekano'
        : 'Account & verification';

  return (
    <MobileBottomSheet
      open={open}
      onClose={onClose}
      snap="full"
      title={moreTitle}
      bodyClassName="px-4 py-3 space-y-4 pb-8"
      testId="mobile-more-sheet"
    >
      {/* Account summary banner */}
      {callbacks.onAccount && (
        <button
          type="button"
          onClick={() => {
            onClose();
            callbacks.onAccount?.();
          }}
          data-testid="mobile-more-account-card"
          className="flex min-h-[60px] w-full items-center justify-between gap-3 rounded-[14px] border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2.5 text-left transition-colors active:bg-[var(--field)]"
        >
          <span className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--primary)]/15 text-xs font-extrabold text-[var(--primary)]">
              {userInitials || (userName ? userName.slice(0, 2).toUpperCase() : 'ES')}
            </span>
            <span className="min-w-0">
              <span className="block truncate text-sm font-extrabold text-[var(--text)]">
                {userName || 'Trader'}
              </span>
              <span className="block truncate text-xs text-[var(--muted)]">
                {accountSubLabel}
              </span>
            </span>
          </span>
          <span className="flex shrink-0 items-center gap-1.5">
            {availableCash !== undefined && (
              <span className="text-xs font-extrabold tabular-nums text-[var(--primary)]">
                {formatMoney(availableCash, locale)}
              </span>
            )}
            <ChevronRight className="h-4 w-4 text-[var(--muted)]" />
          </span>
        </button>
      )}

      {/* 3 quick action tiles */}
      <div className="grid grid-cols-3 gap-2">
        <button
          type="button"
          onClick={() => {
            onClose();
            callbacks.onDeposit();
          }}
          data-testid="mobile-more-quick-deposit"
          className="flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-[12px] border border-[var(--primary)]/30 bg-[var(--primary)]/10 px-2 py-2 text-center transition-colors active:bg-[var(--primary)]/20"
        >
          <Plus className="h-4 w-4 text-[var(--primary)]" />
          <span className="text-xs font-extrabold text-[var(--primary)]">{depositLabel}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onClose();
            callbacks.onWatchlist();
          }}
          data-testid="mobile-more-quick-watchlist"
          className="flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-2 py-2 text-center transition-colors active:bg-[var(--field)]"
        >
          <span className="relative inline-flex items-center">
            <Star className="h-4 w-4 text-[var(--text)]" />
            {watchlistCount !== undefined && watchlistCount > 0 && (
              <span className="ml-1 text-[10px] font-extrabold tabular-nums text-[var(--primary)]">
                {watchlistCount}
              </span>
            )}
          </span>
          <span className="truncate text-xs font-bold text-[var(--text)]">{watchlistLabel}</span>
        </button>

        <button
          type="button"
          onClick={() => {
            onClose();
            callbacks.onLive();
          }}
          data-testid="mobile-more-quick-live"
          className="flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-2 py-2 text-center transition-colors active:bg-[var(--field)]"
        >
          <span className="relative inline-flex items-center">
            <Radio className="h-4 w-4 text-[#EF4444]" />
            {liveEventCount > 0 && (
              <span className="ml-1 text-[10px] font-extrabold tabular-nums text-[#EF4444]">
                {liveEventCount}
              </span>
            )}
          </span>
          <span className="truncate text-xs font-bold text-[var(--text)]">{liveShortLabel}</span>
        </button>
      </div>

      {/* Grouped navigation sections */}
      {sections.map((section) => (
        <div key={section.id}>
          <div className="mb-1.5 px-1 text-[11px] font-extrabold uppercase tracking-[0.06em] text-[var(--muted)]">
            {section.title}
          </div>
          <div className="divide-y divide-[var(--line)] rounded-[14px] border border-[var(--line)] bg-[var(--surface)]">
            {section.items.map(({ id, label, badge, valueText, active, tone, Icon, onSelect }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  onClose();
                  onSelect();
                }}
                data-testid={id}
                className="flex min-h-[48px] w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors active:bg-[var(--field)]"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      tone === 'danger'
                        ? 'text-[var(--no)]'
                        : active
                          ? 'text-[var(--primary)]'
                          : 'text-[var(--muted)]'
                    }`}
                  />
                  <span
                    className={`truncate text-sm ${
                      tone === 'danger'
                        ? 'font-bold text-[var(--no)]'
                        : active
                          ? 'font-bold text-[var(--primary)]'
                          : 'font-semibold text-[var(--text)]'
                    }`}
                  >
                    {label}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  {badge && (
                    <span className="text-xs font-extrabold tabular-nums text-[#EF4444]">
                      {badge}
                    </span>
                  )}
                  {valueText && (
                    <span className="text-xs font-bold tabular-nums text-[var(--muted)]">
                      {valueText}
                    </span>
                  )}
                  <ChevronRight className="h-4 w-4 text-[var(--muted)]" />
                </span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </MobileBottomSheet>
  );
};
