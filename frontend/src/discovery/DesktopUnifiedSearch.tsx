import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Bookmark, Newspaper, Search, TrendingUp, X } from 'lucide-react';
import type { ExchangeServices } from '../api/services';
import { getCategoryLabel } from '../categoryConfig';
import { formatPrice, translate, type Locale } from '../i18n';
import type { Category, ExchangeState, Market } from '../types';
import { getMarketPrices } from '../utils/marketPricing';
import { CategoryIcon } from '../components/CategoryIcon';
import { addDiscoveryFollow, removeDiscoveryFollow, searchDiscovery } from './discoveryApi';
import { formatRelativeCat, getDiscoveryCopy, pickLocalizedText } from './predictionMath';
import type { DiscoverySearchResponse } from './types';

export interface DesktopUnifiedSearchProps {
  services: ExchangeServices;
  state: ExchangeState;
  markets: Market[];
  locale: Locale;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSelectStory: (storyId: number) => void;
  onSelectMarket: (market: Market) => void;
  onSelectMarketById: (marketId: string) => void;
  onSelectCategory: (cat: string) => void;
  onBrowseMarkets: (q: string) => void;
}

export const DesktopUnifiedSearch: React.FC<DesktopUnifiedSearchProps> = ({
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
  onBrowseMarkets,
}) => {
  const copy = getDiscoveryCopy(locale);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  const [remote, setRemote] = useState<DiscoverySearchResponse | null>(null);

  useEffect(() => {
    if (!open || services.core.kind !== 'backend') return;
    let active = true;
    const timer = window.setTimeout(() => {
      searchDiscovery(services.http, searchQuery, 6)
        .then((res) => {
          if (active) setRemote(res);
        })
        .catch(() => {
          if (active) setRemote(null);
        });
    }, searchQuery.trim() ? 140 : 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [open, searchQuery, services]);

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

  const trimmed = searchQuery.trim().toLowerCase();
  const localMarkets = useMemo(() => {
    if (!trimmed) return markets.slice(0, 4);
    return markets
      .filter((m) =>
        `${m.title.en} ${m.title.fr} ${m.title.rw} ${m.category} ${m.source}`
          .toLowerCase()
          .includes(trimmed)
      )
      .slice(0, 5);
  }, [markets, trimmed]);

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
      // ignore
    }
  };

  const placeholderText =
    locale === 'fr'
      ? 'Articles, sujets, marchés…'
      : locale === 'rw'
        ? 'Inkuru, ingingo, amasoko…'
        : 'Search stories, topics, markets…';

  return (
    <div ref={containerRef} className="relative min-w-0 max-w-[360px] flex-1">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setOpen(false);
          onBrowseMarkets(searchQuery);
        }}
        className="relative"
      >
        <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
        <input
          type="text"
          inputMode="search"
          enterKeyHint="search"
          value={searchQuery}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            onSearchChange(e.target.value);
            setOpen(true);
          }}
          placeholder={placeholderText}
          aria-label={placeholderText}
          className="h-10 w-full rounded-full bg-[var(--field)] pl-10 pr-8 text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/35"
        />
        {searchQuery && (
          <button
            type="button"
            onClick={() => onSearchChange('')}
            aria-label={translate(locale, 'home.clearSearch')}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--text)]"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </form>

      {open && (
        <div
          role="region"
          aria-label="Search results"
          className="absolute left-0 top-[calc(100%+8px)] z-50 max-h-[70vh] w-[min(420px,calc(100vw-32px))] overflow-y-auto rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-3 shadow-2xl"
        >
          {/* Stories */}
          {remote?.stories && remote.stories.length > 0 && (
            <div className="mb-3">
              <div className="mb-1.5 flex items-center gap-1.5 px-2 text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--muted)]">
                <Newspaper className="h-3 w-3" />
                <span>{locale === 'fr' ? 'Articles' : locale === 'rw' ? 'Inkuru' : 'Stories'}</span>
              </div>
              <div className="space-y-0.5">
                {remote.stories.slice(0, 4).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onSelectStory(s.id);
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-[10px] px-2.5 py-2 text-left transition-colors hover:bg-[var(--field)]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-[10px] font-bold text-[var(--primary)]">
                        {getCategoryLabel(s.category, locale)} · {formatRelativeCat(s.published_at, locale)}
                      </div>
                      <div className="line-clamp-1 text-xs font-bold text-[var(--text)]">
                        {pickLocalizedText(locale, s.title_en, s.title_fr, s.title_rw)}
                      </div>
                    </div>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* People / Entities & Topics */}
          {(remote?.topics?.length || remote?.entities?.length) ? (
            <div className="mb-3 space-y-2">
              {remote.topics.length > 0 && (
                <div className="flex flex-wrap gap-1.5 px-2">
                  {remote.topics.slice(0, 6).map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onSelectCategory(t.key);
                      }}
                      className="inline-flex h-7 items-center gap-1 rounded-full border border-[var(--line)] bg-[var(--surface)] px-2.5 text-[11px] font-bold text-[var(--text)] hover:border-[var(--primary)]/50"
                    >
                      <CategoryIcon category={t.key as Category} size="sm" />
                      <span>{getCategoryLabel(t.key, locale)}</span>
                    </button>
                  ))}
                </div>
              )}

              {remote.entities.length > 0 && (
                <div className="space-y-0.5">
                  {remote.entities.slice(0, 4).map((ent) => (
                    <div
                      key={ent.id}
                      className="flex items-center justify-between gap-2 rounded-[10px] px-2.5 py-1.5 hover:bg-[var(--field)]/60"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-xs font-bold text-[var(--text)]">
                          {pickLocalizedText(locale, ent.name_en, ent.name_fr, ent.name_rw)}
                        </div>
                        <div className="text-[10px] text-[var(--muted)]">
                          {ent.entity_type} · {getCategoryLabel(ent.category, locale)}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void toggleEntityFollow(ent.id, ent.is_followed)}
                        className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-2.5 text-[11px] font-bold ${
                          ent.is_followed
                            ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                            : 'border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        <Bookmark className="h-3 w-3" fill={ent.is_followed ? 'currentColor' : 'none'} />
                        <span>{ent.is_followed ? copy.followingLabel : copy.follow}</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : null}

          {/* Markets */}
          <div>
            <div className="mb-1.5 flex items-center justify-between px-2">
              <span className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--muted)]">
                <TrendingUp className="h-3 w-3" />
                <span>{copy.markets}</span>
              </span>
              {trimmed && (
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    onBrowseMarkets(searchQuery);
                  }}
                  className="text-[11px] font-bold text-[var(--primary)] hover:underline"
                >
                  {locale === 'fr' ? 'Tout voir' : locale === 'rw' ? 'Reba byose' : 'See all'}
                </button>
              )}
            </div>

            {remote?.markets && remote.markets.length > 0 ? (
              <div className="space-y-0.5">
                {remote.markets.slice(0, 5).map((m) => (
                  <button
                    key={m.market_id}
                    type="button"
                    onClick={() => {
                      setOpen(false);
                      onSelectMarketById(String(m.market_id));
                    }}
                    className="flex w-full items-center justify-between gap-2 rounded-[10px] px-2.5 py-2 text-left transition-colors hover:bg-[var(--field)]"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2">
                      <CategoryIcon category={m.category as Category} size="sm" />
                      <span className="truncate text-xs font-bold text-[var(--text)]">
                        {pickLocalizedText(locale, m.title_en, m.title_fr, m.title_rw)}
                      </span>
                    </div>
                    <span className="shrink-0 text-xs font-extrabold tabular-nums text-[var(--yes)]">
                      {translate(locale, 'answer.yes')}{' '}
                      {m.ask_yes !== null && m.ask_yes !== undefined
                        ? formatPrice(m.ask_yes, locale)
                        : `${m.probability_pct}%`}
                    </span>
                  </button>
                ))}
              </div>
            ) : localMarkets.length === 0 ? (
              <p className="px-2 py-3 text-center text-xs text-[var(--muted)]">
                {locale === 'fr'
                  ? 'Aucun résultat.'
                  : locale === 'rw'
                    ? 'Nta bisubizo bibonetse.'
                    : 'No matching items.'}
              </p>
            ) : (
              <div className="space-y-0.5">
                {localMarkets.map((m) => {
                  const prices = getMarketPrices(state, m);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onSelectMarket(m);
                      }}
                      className="flex w-full items-center justify-between gap-2 rounded-[10px] px-2.5 py-2 text-left transition-colors hover:bg-[var(--field)]"
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <CategoryIcon category={m.category} size="sm" />
                        <span className="truncate text-xs font-bold text-[var(--text)]">
                          {m.title[locale]}
                        </span>
                      </div>
                      <span className="shrink-0 text-xs font-extrabold tabular-nums text-[var(--yes)]">
                        {translate(locale, 'answer.yes')}{' '}
                        {prices.bestYesAsk !== null ? formatPrice(prices.bestYesAsk, locale) : '—'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
