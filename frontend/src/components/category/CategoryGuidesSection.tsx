import React from 'react';
import type { CategoryConfig } from '../../categoryConfig';
import { translate, type Locale } from '../../i18n';
import type { Market, MarketEvent } from '../../types';

interface CategoryGuidesSectionProps {
  categoryLabel: string;
  config: CategoryConfig;
  allCategoryMarkets: Market[];
  events: MarketEvent[];
  subFilterId: string;
  locale: Locale;
  countGroupedEvents: (markets: Market[], events: MarketEvent[]) => number;
  onSelectSubFilter: (id: string) => void;
  onGoToSuggestions: () => void;
}

export const CategoryGuidesSection: React.FC<CategoryGuidesSectionProps> = ({
  categoryLabel,
  config,
  allCategoryMarkets,
  events,
  subFilterId,
  locale,
  countGroupedEvents,
  onSelectSubFilter,
  onGoToSuggestions,
}) => {
  const topics = config.subFilters.filter((f) => f.id !== 'all');
  if (topics.length === 0) return null;

  const heading = translate(locale, 'explorer.oddsAndGuidesFor').replace(
    '{category}',
    categoryLabel
  );

  return (
    <section className="mt-8 border-t border-[var(--line)] pt-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[16px] font-extrabold text-[var(--text)]">{heading}</h2>
        <button
          type="button"
          onClick={onGoToSuggestions}
          className="text-xs font-bold text-[var(--primary)] hover:underline"
        >
          {translate(locale, 'nav.suggest')}
        </button>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {topics.map((f) => {
          const count = countGroupedEvents(allCategoryMarkets.filter(f.match), events);
          const active = subFilterId === f.id;
          return (
            <button
              key={f.id}
              type="button"
              onClick={() => {
                onSelectSubFilter(f.id);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className={`inline-flex h-10 items-center gap-1.5 rounded-[10px] border px-3.5 text-xs font-bold transition-colors sm:h-9 ${
                active
                  ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--field)]'
              }`}
            >
              <span>{f.label[locale]}</span>
              <span className="tabular-nums text-[var(--muted)]">{count}</span>
            </button>
          );
        })}
      </div>
    </section>
  );
};
