import React from 'react';
import { ChevronDown, MessageSquarePlus, Star } from 'lucide-react';
import { groupSubFilters, type CategoryConfig, type CategorySubFilter } from '../../categoryConfig';
import { translate, type Locale } from '../../i18n';
import type { Market, MarketEvent } from '../../types';

interface CategoryLeftRailProps {
  config: CategoryConfig;
  allCategoryMarkets: Market[];
  events: MarketEvent[];
  subFilterId: string;
  expandedSubParents: Record<string, boolean>;
  watchlistCount: number;
  locale: Locale;
  countGroupedEvents: (markets: Market[], events: MarketEvent[]) => number;
  onSelectSubFilter: (id: string) => void;
  onToggleParent: (id: string) => void;
  onGoToSuggestions: () => void;
  onOpenWatchlist: () => void;
}

export const CategoryLeftRail: React.FC<CategoryLeftRailProps> = ({
  config,
  allCategoryMarkets,
  events,
  subFilterId,
  expandedSubParents,
  watchlistCount,
  locale,
  countGroupedEvents,
  onSelectSubFilter,
  onToggleParent,
  onGoToSuggestions,
  onOpenWatchlist,
}) => {
  const groupedFilters = groupSubFilters(config.subFilters);

  const renderItem = (item: CategorySubFilter, groupItems: CategorySubFilter[]) => {
    const Icon = item.icon;
    const children = groupItems.filter((c) => c.parentId === item.id);
    const hasChildren = children.length > 0;
    const isExpanded =
      Boolean(expandedSubParents[item.id]) || children.some((c) => c.id === subFilterId);
    const count = countGroupedEvents(allCategoryMarkets.filter(item.match), events);
    const active = subFilterId === item.id;

    return (
      <div key={item.id}>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              onSelectSubFilter(item.id);
              if (hasChildren && !expandedSubParents[item.id]) {
                onToggleParent(item.id);
              }
            }}
            className={`flex min-w-0 flex-1 items-center justify-between gap-2 rounded-[8px] px-3 py-2 text-left text-xs transition-colors ${
              active
                ? 'bg-[var(--field)] font-extrabold text-[var(--primary)]'
                : 'font-bold text-[var(--text)]/80 hover:bg-[var(--field)]/60 hover:text-[var(--text)]'
            }`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{item.label[locale]}</span>
            </span>
            <span className="text-[11px] tabular-nums text-[var(--muted)]">{count}</span>
          </button>
          {hasChildren && (
            <button
              type="button"
              aria-label={`Toggle ${item.label[locale]}`}
              aria-expanded={isExpanded}
              onClick={() => onToggleParent(item.id)}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
            >
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${
                  isExpanded ? 'rotate-0' : '-rotate-90'
                }`}
              />
            </button>
          )}
        </div>
        {hasChildren && isExpanded && (
          <div className="ml-5 mt-0.5 space-y-0.5 border-l border-[var(--line)] pl-2">
            {children.map((child) => {
              const childCount = countGroupedEvents(
                allCategoryMarkets.filter(child.match),
                events
              );
              const childActive = subFilterId === child.id;
              return (
                <button
                  key={child.id}
                  type="button"
                  onClick={() => onSelectSubFilter(child.id)}
                  className={`flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-xs transition-colors ${
                    childActive
                      ? 'bg-[var(--field)] font-extrabold text-[var(--primary)]'
                      : 'font-semibold text-[var(--muted)] hover:bg-[var(--field)]/60 hover:text-[var(--text)]'
                  }`}
                >
                  <span className="truncate">{child.label[locale]}</span>
                  <span className="text-[11px] tabular-nums text-[var(--muted)]">
                    {childCount}
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    );
  };

  return (
    <>
      {groupedFilters.map((grp) => {
        const topItems = grp.items.filter((i) => !i.parentId);
        return (
          <div key={grp.title.en}>
            <div className="px-3 text-[11px] font-extrabold uppercase tracking-[0.05em] text-[var(--muted)]">
              {grp.title[locale]}
            </div>
            <div className="mt-1.5 space-y-0.5">
              {topItems.map((item) => renderItem(item, grp.items))}
            </div>
          </div>
        );
      })}

      <div className="border-t border-[var(--line)] pt-4">
        <button
          type="button"
          onClick={onGoToSuggestions}
          className="flex w-full items-center gap-2 rounded-[8px] px-3 py-2 text-left text-xs font-bold text-[var(--primary)] transition-colors hover:bg-[var(--field)]/60"
        >
          <MessageSquarePlus className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">{translate(locale, 'nav.suggest')}</span>
        </button>
        <button
          type="button"
          onClick={onOpenWatchlist}
          className="mt-0.5 flex w-full items-center justify-between rounded-[8px] px-3 py-2 text-xs font-bold text-[var(--muted)] hover:bg-[var(--field)]/60 hover:text-[var(--text)]"
        >
          <span className="flex items-center gap-2">
            <Star className="h-3.5 w-3.5" />
            <span>{translate(locale, 'kalshi.watchlist')}</span>
          </span>
          <span className="tabular-nums">{watchlistCount}</span>
        </button>
      </div>
    </>
  );
};
