import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Bookmark, Clock, Newspaper, Search, TrendingUp, X } from 'lucide-react';
import type { ExchangeServices } from '../../api/services';
import { getCategoryLabel } from '../../categoryConfig';
import { addDiscoveryFollow, removeDiscoveryFollow, searchDiscovery } from '../../discovery/discoveryApi';
import { formatRelativeCat, getDiscoveryCopy, pickLocalizedText } from '../../discovery/predictionMath';
import type { DiscoverySearchResponse } from '../../discovery/types';
import { formatPrice, translate, type Locale } from '../../i18n';
import type { Category, ExchangeState, Market } from '../../types';
import { getMarketPrices } from '../../utils/marketPricing';
import { CategoryIcon } from '../CategoryIcon';
import { MobileBottomSheet } from './MobileBottomSheet';

const RECENT_SEARCHES_KEY = 'esekoko_mobile_recent_searches';

function loadRecentSearches(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string').slice(0, 6) : [];
  } catch {
    return [];
  }
}

function saveRecentSearch(term: string): void {
  const clean = term.trim();
  if (!clean) return;
  try {
    const prev = loadRecentSearches().filter((t) => t.toLowerCase() !== clean.toLowerCase());
    window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify([clean, ...prev].slice(0, 6)));
  } catch {
    // Ignore storage errors
  }
}

export interface FloatingSearchPillProps {
  visible?: boolean;
  locale: Locale;
  searchQuery: string;
  onOpenSearch: () => void;
  bottomOffsetClass?: string;
}

/**
 * Search now lives in the integrated bottom dock circular Search control.
 * Retained as a lightweight non-overlapping export for compatibility.
 */
export const FloatingSearchPill: React.FC<FloatingSearchPillProps> = () => null;

export interface SearchOverlaySheetProps {
  open: boolean;
  onClose: () => void;
  services: ExchangeServices;
  state: ExchangeState;
  markets: Market[];
  locale: Locale;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  onSelectStory: (storyId: number) => void;
  onSelectMarket: (market: Market) => void;
  onSelectMarketById: (marketId: string) => void;
  onSelectCategory: (category: string) => void;
  onBrowseAll: (query: string) => void;
}

const QUICK_CATEGORIES: Category[] = [
  'Sports',
  'Economy',
  'Culture',
  'Finance',
  'Companies',
  'Weather & farming',
  'Tech & business',
];

type SearchScope = 'all' | 'stories' | 'topics' | 'markets';

/**
 * Unified Search Sheet: searches across Stories, Events, People/Teams/Publishers, Topics, and Markets.
 */
export const SearchOverlaySheet: React.FC<SearchOverlaySheetProps> = ({
  open,
  onClose,
  services,
  state,
  markets,
  locale,
  searchQuery,
  onSearchChange,
  onSelectStory,
  onSelectMarket,
  onSelectMarketById,
  onSelectCategory,
  onBrowseAll,
}) => {
  const copy = getDiscoveryCopy(locale);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [scope, setScope] = useState<SearchScope>('all');
  const [remote, setRemote] = useState<DiscoverySearchResponse | null>(null);
  const [loadingRemote, setLoadingRemote] = useState(false);

  useEffect(() => {
    if (!open) return;
    setRecentSearches(loadRecentSearches());
    const timer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 90);
    return () => window.clearTimeout(timer);
  }, [open]);

  // Fetch unified backend discovery + markets search cleanly debounced
  useEffect(() => {
    if (!open || services.core.kind !== 'backend') {
      setRemote(null);
      return;
    }
    let active = true;
    setLoadingRemote(true);
    const timer = window.setTimeout(() => {
      searchDiscovery(services.http, searchQuery, 8)
        .then((res) => {
          if (active) setRemote(res);
        })
        .catch(() => {
          if (active) setRemote(null);
        })
        .finally(() => {
          if (active) setLoadingRemote(false);
        });
    }, searchQuery.trim() ? 140 : 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, searchQuery, services]);

  const trimmed = searchQuery.trim().toLowerCase();

  const localMarkets = useMemo(() => {
    if (!trimmed) return markets.slice(0, 6);
    return markets
      .filter((m) => {
        const title = `${m.title.en} ${m.title.fr} ${m.title.rw}`.toLowerCase();
        const cat = (m.category ?? '').toLowerCase();
        const sub = String(m.metadata?.subcategory ?? '').toLowerCase();
        const src = (m.source ?? '').toLowerCase();
        return (
          title.includes(trimmed) ||
          cat.includes(trimmed) ||
          sub.includes(trimmed) ||
          src.includes(trimmed)
        );
      })
      .slice(0, 8);
  }, [markets, trimmed]);

  const stories = remote?.stories ?? [];
  const entities = remote?.entities ?? [];
  const matchedTopics = useMemo(() => {
    if (remote?.topics) return remote.topics;
    return QUICK_CATEGORIES.filter((c) => !trimmed || c.toLowerCase().includes(trimmed)).map(
      (c) => ({ key: c, is_followed: false })
    );
  }, [remote?.topics, trimmed]);

  const toggleEntityFollow = async (entityId: number, current: boolean) => {
    if (services.core.kind !== 'backend') return;
    try {
      if (current) {
        await removeDiscoveryFollow(services.http, 'entity', String(entityId));
      } else {
        await addDiscoveryFollow(services.http, 'entity', String(entityId));
      }
      setRemote((prev) =>
        prev
          ? {
              ...prev,
              entities: prev.entities.map((e) =>
                e.id === entityId ? { ...e, is_followed: !current } : e
              ),
            }
          : prev
      );
    } catch {
      // ignore transient follow error
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      saveRecentSearch(searchQuery);
      setRecentSearches(loadRecentSearches());
    }
    if (stories.length > 0 && scope === 'stories') {
      onSelectStory(stories[0].id);
      onClose();
      return;
    }
    onBrowseAll(searchQuery);
    onClose();
  };

  const placeholderText =
    locale === 'fr'
      ? 'Rechercher articles, sujets, marchés…'
      : locale === 'rw'
        ? 'Shakisha inkuru, ingingo, amasoko…'
        : 'Search stories, people, topics, markets…';

  const scopes: Array<{ id: SearchScope; label: string }> = [
    { id: 'all', label: copy.all },
    { id: 'stories', label: locale === 'fr' ? 'Articles' : locale === 'rw' ? 'Inkuru' : 'Stories' },
    {
      id: 'topics',
      label: locale === 'fr' ? 'Sujets & Profils' : locale === 'rw' ? 'Ingingo & Amakipe' : 'People & Topics',
    },
    { id: 'markets', label: copy.markets },
  ];

  const showStories = scope === 'all' || scope === 'stories';
  const showTopics = scope === 'all' || scope === 'topics';
  const showMarkets = scope === 'all' || scope === 'markets';

  return (
    <MobileBottomSheet
      open={open}
      onClose={onClose}
      snap="full"
      hideHandle
      title={
        <form onSubmit={handleSubmit} className="relative flex items-center">
          <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--muted)]" />
          <input
            ref={inputRef}
            type="text"
            inputMode="search"
            enterKeyHint="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder={placeholderText}
            data-testid="unified-search-input"
            className="h-11 w-full rounded-full bg-[var(--field)] pl-9 pr-9 text-[16px] font-medium text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/40"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearchChange('')}
              aria-label={translate(locale, 'home.clearSearch')}
              className="absolute right-1 flex h-9 w-9 items-center justify-center rounded-full text-[var(--muted)] hover:text-[var(--text)]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </form>
      }
      bodyClassName="px-4 py-3 space-y-5"
      testId="mobile-search-sheet"
    >
      {/* Unified scope switcher */}
      <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar" role="tablist" aria-label="Search filter">
        {scopes.map((s) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            aria-selected={scope === s.id}
            onClick={() => setScope(s.id)}
            className={`min-h-[38px] shrink-0 rounded-full border px-3.5 text-xs font-bold transition-colors ${
              scope === s.id
                ? 'border-[var(--primary)] bg-[var(--primary)]/14 text-[var(--primary)]'
                : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)]'
            }`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {/* Recent searches when input empty */}
      {!trimmed && recentSearches.length > 0 && (
        <div>
          <div className="mb-2 text-[11px] font-extrabold uppercase tracking-[0.05em] text-[var(--muted)]">
            {locale === 'fr' ? 'Recherches récentes' : locale === 'rw' ? 'Ibyashatswe vuba' : 'Recent searches'}
          </div>
          <div className="flex flex-wrap gap-2">
            {recentSearches.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => onSearchChange(term)}
                className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full bg-[var(--field)] px-3 text-xs font-semibold text-[var(--text)]"
              >
                <Clock className="h-3.5 w-3.5 text-[var(--muted)]" />
                <span>{term}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Stories section */}
      {showStories && (stories.length > 0 || loadingRemote) && (
        <section>
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.05em] text-[var(--muted)]">
              <Newspaper className="h-3.5 w-3.5" />
              <span>{locale === 'fr' ? 'Articles' : locale === 'rw' ? 'Inkuru' : 'Stories'}</span>
            </span>
          </div>
          {loadingRemote && stories.length === 0 ? (
            <div className="space-y-2">
              <div className="h-14 animate-pulse rounded-[12px] bg-[var(--field)]" />
              <div className="h-14 animate-pulse rounded-[12px] bg-[var(--field)]" />
            </div>
          ) : (
            <div className="divide-y divide-[var(--line)] rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
              {stories.map((story) => (
                <button
                  key={story.id}
                  type="button"
                  onClick={() => {
                    if (searchQuery.trim()) saveRecentSearch(searchQuery);
                    onSelectStory(story.id);
                    onClose();
                  }}
                  className="flex min-h-[56px] w-full items-center justify-between gap-3 px-3.5 py-2.5 text-left transition-colors active:bg-[var(--field)]"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-bold text-[var(--primary)]">
                      {getCategoryLabel(story.category, locale)} · {formatRelativeCat(story.published_at, locale)}
                    </div>
                    <div className="mt-0.5 line-clamp-2 text-sm font-bold leading-snug text-[var(--text)]">
                      {pickLocalizedText(locale, story.title_en, story.title_fr, story.title_rw)}
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-[var(--muted)]" />
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Topics, People, Teams & Publishers */}
      {showTopics && (
        <section className="space-y-3">
          {matchedTopics.length > 0 && (
            <div>
              <div className="mb-2 text-[11px] font-extrabold uppercase tracking-[0.05em] text-[var(--muted)]">
                {locale === 'fr' ? 'Sujets' : locale === 'rw' ? 'Ingingo' : 'Topics'}
              </div>
              <div className="flex flex-wrap gap-2">
                {matchedTopics.map((topic) => (
                  <button
                    key={topic.key}
                    type="button"
                    onClick={() => {
                      if (searchQuery.trim()) saveRecentSearch(searchQuery);
                      onSelectCategory(topic.key);
                      onClose();
                    }}
                    className="inline-flex min-h-[40px] shrink-0 items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 text-xs font-bold text-[var(--text)] active:scale-95"
                  >
                    <CategoryIcon category={topic.key as Category} size="sm" />
                    <span>{getCategoryLabel(topic.key, locale)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {entities.length > 0 && (
            <div>
              <div className="mb-2 text-[11px] font-extrabold uppercase tracking-[0.05em] text-[var(--muted)]">
                {locale === 'fr'
                  ? 'Personnes, équipes & institutions'
                  : locale === 'rw'
                    ? 'Amakipe, abantu n’ibigo'
                    : 'People, Teams & Publishers'}
              </div>
              <div className="divide-y divide-[var(--line)] rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
                {entities.map((ent) => (
                  <div
                    key={ent.id}
                    className="flex min-h-[52px] items-center justify-between gap-3 px-3.5 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-bold text-[var(--text)]">
                        {pickLocalizedText(locale, ent.name_en, ent.name_fr, ent.name_rw)}
                      </div>
                      <div className="text-[11px] text-[var(--muted)]">
                        {ent.entity_type} · {getCategoryLabel(ent.category, locale)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void toggleEntityFollow(ent.id, ent.is_followed)}
                      className={`inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-full border px-3 text-xs font-bold transition-colors ${
                        ent.is_followed
                          ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                          : 'border-[var(--line)] bg-[var(--field)] text-[var(--text)]'
                      }`}
                    >
                      <Bookmark
                        className="h-3 w-3"
                        fill={ent.is_followed ? 'currentColor' : 'none'}
                      />
                      <span>{ent.is_followed ? copy.followingLabel : copy.follow}</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Markets & Events section */}
      {showMarkets && (
        <section>
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.05em] text-[var(--muted)]">
              <TrendingUp className="h-3.5 w-3.5" />
              <span>
                {trimmed
                  ? `${copy.markets} (${remote?.markets?.length ?? localMarkets.length})`
                  : locale === 'fr'
                    ? 'Marchés actifs'
                    : locale === 'rw'
                      ? 'Amasoko akora'
                      : 'Active Markets'}
              </span>
            </span>
            {trimmed && (
              <button
                type="button"
                onClick={() => {
                  saveRecentSearch(searchQuery);
                  onBrowseAll(searchQuery);
                  onClose();
                }}
                className="text-xs font-bold text-[var(--primary)]"
              >
                {locale === 'fr' ? 'Tout voir' : locale === 'rw' ? 'Reba byose' : 'See all'}
              </button>
            )}
          </div>

          {(remote?.markets && remote.markets.length > 0) ? (
            <div className="divide-y divide-[var(--line)] rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
              {remote.markets.map((m) => (
                <button
                  key={m.market_id}
                  type="button"
                  onClick={() => {
                    if (searchQuery.trim()) saveRecentSearch(searchQuery);
                    onSelectMarketById(String(m.market_id));
                    onClose();
                  }}
                  className="flex min-h-[56px] w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors active:bg-[var(--field)]"
                >
                  <CategoryIcon category={m.category as Category} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-1 text-sm font-bold text-[var(--text)]">
                      {pickLocalizedText(locale, m.title_en, m.title_fr, m.title_rw)}
                    </div>
                    <div className="text-[11px] font-medium text-[var(--muted)]">
                      {getCategoryLabel(m.category, locale)}{m.source ? ` · ${m.source}` : ''}
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <div className="text-xs font-extrabold text-[var(--yes)]">
                      {translate(locale, 'answer.yes')}{' '}
                      {m.ask_yes !== null && m.ask_yes !== undefined
                        ? formatPrice(m.ask_yes, locale)
                        : `${m.probability_pct}%`}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          ) : localMarkets.length === 0 ? (
            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface-subtle)] px-4 py-6 text-center text-sm text-[var(--muted)]">
              {locale === 'fr'
                ? 'Aucun marché trouvé.'
                : locale === 'rw'
                  ? 'Nta soko ribonetse.'
                  : 'No matching markets found.'}
            </div>
          ) : (
            <div className="divide-y divide-[var(--line)] rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
              {localMarkets.map((m) => {
                const prices = getMarketPrices(state, m);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      if (searchQuery.trim()) saveRecentSearch(searchQuery);
                      onSelectMarket(m);
                      onClose();
                    }}
                    className="flex min-h-[56px] w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors active:bg-[var(--field)]"
                  >
                    <CategoryIcon category={m.category} size="sm" />
                    <div className="min-w-0 flex-1">
                      <div className="line-clamp-1 text-sm font-bold text-[var(--text)]">
                        {m.title[locale]}
                      </div>
                      <div className="text-[11px] font-medium text-[var(--muted)]">
                        {m.source}
                      </div>
                    </div>
                    <div className="shrink-0 text-right tabular-nums">
                      <div className="text-xs font-extrabold text-[var(--yes)]">
                        {translate(locale, 'answer.yes')}{' '}
                        {prices.bestYesAsk !== null ? formatPrice(prices.bestYesAsk, locale) : '—'}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}
    </MobileBottomSheet>
  );
};
