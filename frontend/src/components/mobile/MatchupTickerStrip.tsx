import React from 'react';
import { formatKigaliTime, type Locale } from '../../i18n';
import type { ExchangeState, Market } from '../../types';
import { getMarketPrices } from '../../utils/marketPricing';

export interface MatchupTickerStripProps {
  state: ExchangeState;
  markets: Market[];
  activeMarketId: string;
  locale: Locale;
  onSelectMarket: (market: Market) => void;
}

/**
 * Horizontal scrollable sibling-games strip at the top of Sports Market Detail (<768px).
 */
export const MatchupTickerStrip: React.FC<MatchupTickerStripProps> = ({
  state,
  markets,
  activeMarketId,
  locale,
  onSelectMarket,
}) => {
  if (markets.length < 2) return null;

  return (
    <div
      className="-mx-4 mb-2 overflow-x-auto border-b border-[var(--line)] px-4 pb-2.5 pt-1 no-scrollbar md:hidden"
      data-testid="matchup-ticker-strip"
    >
      <div className="flex gap-2">
        {markets.slice(0, 10).map((m) => {
          const active = m.id === activeMarketId;
          const prices = getMarketPrices(state, m);
          const pct = prices.chancePct;
          const label = m.shortLabel?.[locale] ?? m.title[locale];
          const isLive = m.game?.status === 'live';

          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onSelectMarket(m)}
              className={`flex min-h-[48px] w-[148px] shrink-0 flex-col justify-between rounded-[10px] border px-2.5 py-1.5 text-left transition-colors ${
                active
                  ? 'border-[var(--primary)] bg-[var(--primary)]/10'
                  : 'border-[var(--line)] bg-[var(--surface)]'
              }`}
            >
              <div className="flex items-center justify-between gap-1 text-[10px] font-bold uppercase text-[var(--muted)]">
                {isLive ? (
                  <span className="inline-flex items-center gap-1 text-[#EF4444]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#EF4444]" />
                    LIVE
                  </span>
                ) : (
                  <span className="truncate">{formatKigaliTime(m.closesAt)}</span>
                )}
                {pct !== null && (
                  <span className="tabular-nums text-[var(--yes)]">{pct}%</span>
                )}
              </div>
              <div className="truncate text-xs font-bold text-[var(--text)]">{label}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
