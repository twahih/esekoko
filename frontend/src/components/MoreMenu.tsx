import React, { useEffect, useRef, useState } from 'react';
import {
  Bookmark,
  Briefcase,
  ChevronDown,
  ChevronRight,
  Compass,
  FileText,
  HelpCircle,
  MessageSquarePlus,
  Newspaper,
  PlayCircle,
  Plus,
  Radio,
  Search,
  ShieldCheck,
  Star,
  Users,
  Wallet,
} from 'lucide-react';
import type { LegalPageKey } from './LegalView';
import { MobileBottomSheet } from './mobile/MobileBottomSheet';
import { getDiscoveryCopy } from '../discovery/predictionMath';
import { translate, type Locale } from '../i18n';
import type { ActiveRoute } from '../types';

export interface MoreMenuCallbacks {
  surface: 'discover' | 'markets';
  locale: Locale;
  liveEventCount: number;
  route: ActiveRoute;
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
  onSuggest: () => void;
  onOpenHelp: () => void;
  onOpenLegal: (page: LegalPageKey) => void;
}

interface MoreMenuItem {
  id: string;
  label: string;
  badge?: string;
  active?: boolean;
  Icon: React.ComponentType<{ className?: string }>;
  onSelect: () => void;
}

interface MoreMenuSection {
  id: string;
  title: string;
  items: MoreMenuItem[];
}

function buildMoreSections(cb: MoreMenuCallbacks): MoreMenuSection[] {
  const { locale, surface, liveEventCount, route } = cb;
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

  const switchSection: MoreMenuSection =
    surface === 'markets'
      ? {
          id: 'discover',
          title: locale === 'fr' ? 'DÉCOUVRIR' : locale === 'rw' ? 'MENYA' : 'DISCOVER',
          items: [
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
        }
      : {
          id: 'markets',
          title: locale === 'fr' ? 'MARCHÉS' : locale === 'rw' ? 'AMASOKO' : 'MARKETS',
          items: [
            {
              id: 'more-markets',
              label: copy.markets,
              active: route.view === 'home' || route.view === 'browse',
              Icon: Compass,
              onSelect: cb.onMarkets,
            },
            {
              id: 'more-live',
              label: liveLabel,
              badge: liveEventCount > 0 ? String(liveEventCount) : undefined,
              Icon: Radio,
              onSelect: cb.onLive,
            },
            {
              id: 'more-deposit',
              label: locale === 'fr' ? 'Dépôt' : locale === 'rw' ? 'Kubitsa' : 'Deposit',
              Icon: Plus,
              onSelect: cb.onDeposit,
            },
            {
              id: 'more-portfolio',
              label: translate(locale, 'nav.portfolio'),
              active: route.view === 'portfolio',
              Icon: Briefcase,
              onSelect: cb.onPortfolio,
            },
          ],
        };

  const communitySection: MoreMenuSection = {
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
        id: 'more-suggest',
        label: suggestLabel,
        Icon: MessageSquarePlus,
        onSelect: cb.onSuggest,
      },
    ],
  };

  const accountSection: MoreMenuSection = {
    id: 'exchange',
    title: locale === 'fr' ? 'COMPTE & LISTE' : locale === 'rw' ? 'KONTI' : 'EXCHANGE',
    items: [
      {
        id: 'more-watchlist',
        label: translate(locale, 'kalshi.watchlist'),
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
    ],
  };

  const policiesSection: MoreMenuSection = {
    id: 'policies',
    title: locale === 'fr' ? 'RÈGLES & AIDE' : locale === 'rw' ? 'AMATEGEKO' : 'POLICIES & HELP',
    items: [
      {
        id: 'more-rules',
        label: translate(locale, 'legal.rulesTitle'),
        Icon: ShieldCheck,
        onSelect: () => cb.onOpenLegal('rules'),
      },
      {
        id: 'more-responsible',
        label: translate(locale, 'legal.responsibleTitle'),
        Icon: ShieldCheck,
        onSelect: () => cb.onOpenLegal('responsible-play'),
      },
      {
        id: 'more-terms',
        label: translate(locale, 'legal.termsTitle'),
        Icon: FileText,
        onSelect: () => cb.onOpenLegal('terms'),
      },
      {
        id: 'more-privacy',
        label: translate(locale, 'legal.privacyTitle'),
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
  };

  return [switchSection, communitySection, accountSection, policiesSection];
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

  const sections = buildMoreSections(props);
  const moreLabel =
    props.locale === 'fr' ? 'Plus' : props.locale === 'rw' ? 'Ibindi' : 'More';

  const isSecondaryActive =
    props.route.view === 'social' ||
    props.route.view === 'help' ||
    props.route.view === 'legal';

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
                {section.items.map(({ id, label, badge, active, Icon, onSelect }) => (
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
                    {badge && (
                      <span className="shrink-0 text-[11px] font-extrabold tabular-nums text-[#EF4444]">
                        {badge}
                      </span>
                    )}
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
  const sections = buildMoreSections(callbacks);
  const moreTitle =
    callbacks.locale === 'fr' ? 'Plus' : callbacks.locale === 'rw' ? 'Ibindi' : 'More';

  return (
    <MobileBottomSheet
      open={open}
      onClose={onClose}
      snap="half"
      title={moreTitle}
      bodyClassName="px-4 py-3 space-y-5"
      testId="mobile-more-sheet"
    >
      {sections.map((section) => (
        <div key={section.id}>
          <div className="mb-1.5 px-1 text-[11px] font-extrabold uppercase tracking-[0.06em] text-[var(--muted)]">
            {section.title}
          </div>
          <div className="divide-y divide-[var(--line)] rounded-[14px] border border-[var(--line)] bg-[var(--surface)]">
            {section.items.map(({ id, label, badge, active, Icon, onSelect }) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  onClose();
                  onSelect();
                }}
                className="flex min-h-[48px] w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors active:bg-[var(--field)]"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-[var(--primary)]' : 'text-[var(--muted)]'
                    }`}
                  />
                  <span
                    className={`truncate text-sm ${
                      active ? 'font-bold text-[var(--primary)]' : 'font-semibold text-[var(--text)]'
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
