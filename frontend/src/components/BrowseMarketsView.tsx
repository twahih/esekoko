import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Loader2, SlidersHorizontal, X } from 'lucide-react';
import { useOptionalBackendBridge } from '../api/ExchangeServicesContext';
import type { BrowseMarketsGroup, BrowseMarketsPage } from '../api/contracts';
import { CATEGORY_LABELS, translate, type Locale } from '../i18n';
import type { ExchangeState, Market, Side } from '../types';
import { groupMarketsToDisplayItems, type DisplayEventGroup } from '../utils/eventGrouping';
import { inferMarketFrequency, sortDisplayGroups } from '../utils/marketDiscovery';
import { isMarketOpenForTrading } from '../utils/marketPricing';
import {
  CategoryFilterToolbar,
  type MarketFrequencyFilter,
  type MarketStatusFilter,
  type ToolbarMenuId,
  type UnifiedMarketSort,
} from './category/CategoryFilterToolbar';
import { MarketCard, MarketListRow, type DiscoveryViewMode } from './MarketCard';

export const BROWSE_PAGE_SIZE = 12;

export const BROWSE_CATEGORIES = [
  'Economy',
  'Sports',
  'Culture',
  'Weather & farming',
  'Finance',
  'Companies',
  'Tech & business',
] as const;

export interface BrowseMarketsViewProps {
  state: ExchangeState;
  locale: Locale;
  searchQuery: string;
  viewMode: DiscoveryViewMode;
  watchlist: string[];
  initialPage?: BrowseMarketsPage;
  pageSize?: number;
  onClearSearch: () => void;
  onToggleWatch: (marketId: string) => void;
  onOpenMarket: (market: Market) => void;
  onQuickTrade: (market: Market, side: Side) => void;
}

function toDisplayGroup(item: BrowseMarketsGroup): DisplayEventGroup | null {
  if (!item.markets.length) return null;
  const built = groupMarketsToDisplayItems(item.markets, item.event ? [item.event] : []);
  return built[0] ?? null;
}

function buildLocalPage(
  state: ExchangeState,
  params: {
    q: string;
    category: string;
    status: MarketStatusFilter;
    sort: UnifiedMarketSort;
    reverse: boolean;
    hideSports: boolean;
    frequency: MarketFrequencyFilter;
    limit: number;
    offset: number;
  },
): BrowseMarketsPage {
  const q = params.q.trim().toLowerCase();
  const filtered = state.markets.filter((m) => {
    if (
      params.category !== 'all' &&
      m.category.toLowerCase() !== params.category.toLowerCase()
    ) {
      return false;
    }
    if (params.hideSports && m.category.toLowerCase() === 'sports') return false;
    if (params.status === 'open' && !isMarketOpenForTrading(m)) return false;
    if (params.status === 'closed' && isMarketOpenForTrading(m)) return false;
    if (params.frequency !== 'all' && inferMarketFrequency(m) !== params.frequency) return false;
    if (!q) return true;
    const evTitle = m.eventTitle
      ? `${m.eventTitle.en} ${m.eventTitle.rw} ${m.eventTitle.fr}`.toLowerCase()
      : '';
    return (
      m.title.en.toLowerCase().includes(q) ||
      m.title.rw.toLowerCase().includes(q) ||
      m.title.fr.toLowerCase().includes(q) ||
      evTitle.includes(q) ||
      m.source.toLowerCase().includes(q) ||
      m.category.toLowerCase().includes(q)
    );
  });

  const sorted = sortDisplayGroups(
    groupMarketsToDisplayItems(filtered, state.events),
    params.sort,
    params.reverse,
  );
  const slice = sorted.slice(params.offset, params.offset + params.limit);
  return {
    items: slice.map((g) => ({
      groupKey: g.key,
      event: g.event,
      markets: g.markets,
      primaryMarketId: g.primaryMarket.id,
      totalVolume: g.totalVolume,
    })),
    total: sorted.length,
    limit: params.limit,
    offset: params.offset,
    hasMore: params.offset + slice.length < sorted.length,
  };
}

const BrowseSkeletonCard: React.FC = () => (
  <div
    aria-hidden="true"
    className="surface-crystal flex h-[156px] animate-pulse flex-col justify-between rounded-[12px] p-4"
  >
    <div className="flex items-start gap-3">
      <div className="h-9 w-9 shrink-0 rounded-[8px] bg-[var(--field)]" />
      <div className="flex-1 space-y-2 pt-0.5">
        <div className="h-3.5 w-3/4 rounded bg-[var(--field)]" />
        <div className="h-2.5 w-1/3 rounded bg-[var(--field)]" />
      </div>
    </div>
    <div className="space-y-2">
      <div className="h-7 w-full rounded-[8px] bg-[var(--field)]" />
      <div className="h-7 w-full rounded-[8px] bg-[var(--field)]" />
    </div>
  </div>
);

export const BrowseMarketsView: React.FC<BrowseMarketsViewProps> = ({
  state,
  locale,
  searchQuery,
  viewMode,
  watchlist,
  initialPage,
  pageSize = BROWSE_PAGE_SIZE,
  onClearSearch,
  onToggleWatch,
  onOpenMarket,
  onQuickTrade,
}) => {
  const bridge = useOptionalBackendBridge();
  const isBackendMode = bridge?.services.core.kind === 'backend';
  const services = bridge?.services;

  const [sort, setSort] = useState<UnifiedMarketSort>('trending');
  const [reverseSort, setReverseSort] = useState(false);
  const [frequencyFilter, setFrequencyFilter] = useState<MarketFrequencyFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<MarketStatusFilter>('open');
  const [hideSports, setHideSports] = useState(false);
  const [listView, setListView] = useState(false);
  const [openMenu, setOpenMenu] = useState<ToolbarMenuId>(null);
  const [debouncedQuery, setDebouncedQuery] = useState(searchQuery);

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedQuery(searchQuery), 200);
    return () => window.clearTimeout(t);
  }, [searchQuery]);

  const seedPage = useMemo<BrowseMarketsPage | null>(() => {
    if (initialPage) return initialPage;
    if (!isBackendMode) {
      return buildLocalPage(state, {
        q: searchQuery,
        category: 'all',
        status: 'open',
        sort: 'trending',
        reverse: false,
        hideSports: false,
        frequency: 'all',
        limit: pageSize,
        offset: 0,
      });
    }
    return null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [items, setItems] = useState<BrowseMarketsGroup[]>(() => seedPage?.items ?? []);
  const [total, setTotal] = useState<number>(() => seedPage?.total ?? 0);
  const [hasMore, setHasMore] = useState<boolean>(() => seedPage?.hasMore ?? false);
  const [loading, setLoading] = useState<boolean>(() => !seedPage);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  const reqSeqRef = useRef(0);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const skipFirstFetchRef = useRef<boolean>(Boolean(initialPage));

  const backendSort = useMemo<
    'trending' | 'volatile' | 'new' | 'closing' | 'volume' | 'fifty'
  >(() => {
    if (sort === 'movers') return 'volatile';
    if (sort === 'start_time') return 'closing';
    return sort;
  }, [sort]);

  const fetchPage = useCallback(
    async (offset: number, append: boolean) => {
      const seq = ++reqSeqRef.current;
      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);

      if (services?.core) {
        const res = await services.core.browseMarkets({
          q: debouncedQuery.trim() || undefined,
          category: categoryFilter !== 'all' ? categoryFilter : undefined,
          status: statusFilter,
          sort: backendSort,
          reverse: reverseSort,
          hideSports,
          frequency: frequencyFilter,
          limit: pageSize,
          offset,
        });
        if (seq !== reqSeqRef.current) return;
        if (res.ok && res.data) {
          setItems((prev) => {
            if (!append) return res.data!.items;
            const seen = new Set(prev.map((x) => x.groupKey));
            const next = [...prev];
            for (const g of res.data!.items) {
              if (!seen.has(g.groupKey)) next.push(g);
            }
            return next;
          });
          setTotal(res.data.total);
          setHasMore(res.data.hasMore);
        } else {
          setError(res.error ?? translate(locale, 'state.error'));
        }
      } else {
        const local = buildLocalPage(state, {
          q: debouncedQuery,
          category: categoryFilter,
          status: statusFilter,
          sort,
          reverse: reverseSort,
          hideSports,
          frequency: frequencyFilter,
          limit: pageSize,
          offset,
        });
        if (seq !== reqSeqRef.current) return;
        setItems((prev) => (append ? [...prev, ...local.items] : local.items));
        setTotal(local.total);
        setHasMore(local.hasMore);
      }
      setLoading(false);
      setLoadingMore(false);
    },
    [
      services,
      debouncedQuery,
      categoryFilter,
      statusFilter,
      backendSort,
      sort,
      reverseSort,
      hideSports,
      frequencyFilter,
      pageSize,
      locale,
      state,
    ],
  );

  // Refetch page 0 whenever filters/sort/search change
  useEffect(() => {
    if (skipFirstFetchRef.current) {
      skipFirstFetchRef.current = false;
      return;
    }
    void fetchPage(0, false);
    // Keep dependency list focused on query parameters so live SSE ticks don't reset scroll position
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQuery, categoryFilter, statusFilter, backendSort, reverseSort, hideSports, frequencyFilter, pageSize, services?.core]);

  const handleLoadMore = useCallback(() => {
    if (loading || loadingMore || !hasMore) return;
    void fetchPage(items.length, true);
  }, [loading, loadingMore, hasMore, items.length, fetchPage]);

  // Lazy-load next batch automatically as user scrolls toward the sentinel
  useEffect(() => {
    if (!hasMore || loading || loadingMore || typeof IntersectionObserver === 'undefined') {
      return;
    }
    const el = sentinelRef.current;
    if (!el) return;
    const obs = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          handleLoadMore();
        }
      },
      { rootMargin: '280px 0px' },
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [hasMore, loading, loadingMore, handleLoadMore]);

  // Overlay latest live prices from global state when SSE updates an already-loaded market
  const liveMarketById = useMemo(() => {
    const map = new Map<string, Market>();
    for (const m of state.markets) map.set(m.id, m);
    return map;
  }, [state.markets]);

  const displayGroups = useMemo(() => {
    const out: DisplayEventGroup[] = [];
    for (const raw of items) {
      const mergedMarkets = raw.markets.map((m) => liveMarketById.get(m.id) ?? m);
      const group = toDisplayGroup({ ...raw, markets: mergedMarkets });
      if (group) out.push(group);
    }
    return out;
  }, [items, liveMarketById]);

  const categoryOptions = useMemo(
    () =>
      BROWSE_CATEGORIES.map((cat) => ({
        value: cat,
        label: translate(locale, CATEGORY_LABELS[cat]),
      })),
    [locale],
  );

  const hasActiveFilters =
    categoryFilter !== 'all' ||
    frequencyFilter !== 'all' ||
    statusFilter !== 'open' ||
    hideSports ||
    debouncedQuery.trim() !== '';

  const resetFilters = () => {
    setCategoryFilter('all');
    setFrequencyFilter('all');
    setStatusFilter('open');
    setHideSports(false);
    setSort('trending');
    setReverseSort(false);
    if (searchQuery) onClearSearch();
  };

  return (
    <motion.section
      key="browse-markets"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
      className="pb-24 lg:pb-14"
    >
      {/* Header row: Browse Markets title + Kalshi-style unified pill toolbar */}
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex min-w-0 items-baseline gap-2.5">
          <h1 className="text-[26px] font-extrabold tracking-[-0.025em] text-[var(--text)] sm:text-[30px]">
            {translate(locale, 'browse.title')}
          </h1>
          {!loading && total > 0 && (
            <span className="text-xs font-bold tabular-nums text-[var(--muted)]">
              {total}
            </span>
          )}
        </div>

        <CategoryFilterToolbar
          locale={locale}
          sort={sort}
          reverseSort={reverseSort}
          frequencyFilter={frequencyFilter}
          statusFilter={statusFilter}
          listView={listView}
          openMenu={openMenu}
          extendedFrequency
          categoryFilter={{
            value: categoryFilter,
            allLabel: translate(locale, 'browse.allCategories'),
            options: categoryOptions,
            onChange: (val) => {
              setCategoryFilter(val);
              if (val.toLowerCase() === 'sports' && hideSports) {
                setHideSports(false);
              }
            },
          }}
          hideSports={{
            checked: hideSports,
            onToggle: () => {
              setHideSports((prev) => {
                const next = !prev;
                if (next && categoryFilter.toLowerCase() === 'sports') {
                  setCategoryFilter('all');
                }
                return next;
              });
            },
          }}
          onSetOpenMenu={setOpenMenu}
          onSelectSort={setSort}
          onToggleReverseSort={() => setReverseSort((r) => !r)}
          onSelectFrequency={setFrequencyFilter}
          onSelectStatus={setStatusFilter}
          onToggleListView={() => setListView((v) => !v)}
        />
      </div>

      {/* Active search chip */}
      {debouncedQuery.trim() !== '' && (
        <div className="mb-4 flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 py-1 text-xs font-semibold text-[var(--text)]">
            <span>&ldquo;{debouncedQuery.trim()}&rdquo;</span>
            <button
              type="button"
              onClick={onClearSearch}
              aria-label={translate(locale, 'home.clearSearch')}
              className="text-[var(--muted)] hover:text-[var(--text)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        </div>
      )}

      {/* Error state */}
      {error && (
        <div className="mb-5 rounded-[12px] border border-[#EF4444]/30 bg-[#EF4444]/10 p-4 text-sm font-semibold text-[var(--text)]">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{error}</span>
            <button
              type="button"
              onClick={() => void fetchPage(0, false)}
              className="rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 py-1.5 text-xs font-bold hover:bg-[var(--field)]"
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {/* Initial loading skeletons */}
      {loading ? (
        listView ? (
          <div className="space-y-2.5">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                aria-hidden="true"
                className="surface-crystal h-[72px] animate-pulse rounded-[12px]"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 9 }).map((_, i) => (
              <BrowseSkeletonCard key={i} />
            ))}
          </div>
        )
      ) : displayGroups.length === 0 ? (
        <div className="surface-crystal flex flex-col items-center justify-center rounded-[16px] px-6 py-16 text-center">
          <SlidersHorizontal className="mb-3 h-7 w-7 text-[var(--muted)]" />
          <p className="text-base font-bold text-[var(--text)]">
            {translate(locale, 'browse.emptyTitle')}
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="mt-4 inline-flex h-9 items-center rounded-full bg-[var(--primary)] px-4 text-xs font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
            >
              {translate(locale, 'browse.resetFilters')}
            </button>
          )}
        </div>
      ) : listView ? (
        <div className="space-y-2.5">
          {displayGroups.map((g) => (
            <MarketListRow
              key={g.key}
              state={state}
              market={g.primaryMarket}
              event={g.event}
              eventMarkets={g.markets}
              eventGroup={g}
              locale={locale}
              viewMode={viewMode}
              isWatched={watchlist.includes(g.primaryMarket.id)}
              onToggleWatch={onToggleWatch}
              onOpenMarket={onOpenMarket}
              onQuickTrade={onQuickTrade}
            />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {displayGroups.map((g) => (
            <MarketCard
              key={g.key}
              state={state}
              market={g.primaryMarket}
              event={g.event}
              eventMarkets={g.markets}
              eventGroup={g}
              locale={locale}
              viewMode={viewMode}
              isWatched={watchlist.includes(g.primaryMarket.id)}
              onToggleWatch={onToggleWatch}
              onOpenMarket={onOpenMarket}
              onQuickTrade={onQuickTrade}
            />
          ))}
        </div>
      )}

      {/* Lazy-load skeletons when fetching next batch */}
      {loadingMore && !listView && (
        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 3 }).map((_, i) => (
            <BrowseSkeletonCard key={`more-${i}`} />
          ))}
        </div>
      )}

      {/* Sentinel + Load more fallback */}
      {!loading && displayGroups.length > 0 && (
        <div ref={sentinelRef} className="mt-8 flex flex-col items-center gap-3">
          <p className="text-xs font-semibold tabular-nums text-[var(--muted)]">
            {translate(locale, 'browse.showingCount', {
              shown: displayGroups.length,
              total,
            })}
          </p>
          {hasMore && (
            <button
              type="button"
              disabled={loadingMore}
              onClick={handleLoadMore}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface)] px-5 text-xs font-extrabold text-[var(--text)] transition-colors hover:bg-[var(--field)] disabled:opacity-60"
            >
              {loadingMore && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>
                {loadingMore
                  ? translate(locale, 'browse.loadingMore')
                  : translate(locale, 'browse.loadMore')}
              </span>
            </button>
          )}
        </div>
      )}
    </motion.section>
  );
};
