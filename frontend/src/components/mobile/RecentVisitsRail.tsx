import React from 'react';
import { History } from 'lucide-react';
import { formatPrice, translate, type Locale } from '../../i18n';
import type { ExchangeState, Market } from '../../types';
import { getMarketPrices } from '../../utils/marketPricing';
import { CategoryIcon } from '../CategoryIcon';

const RECENT_VISITS_KEY = 'esekoko_recent_market_visits';
const MAX_VISITS = 10;

export function recordMarketVisit(marketId: string): void {
  if (!marketId || typeof window === 'undefined') return;
  try {
    const raw = window.localStorage.getItem(RECENT_VISITS_KEY);
    const prev: string[] = raw ? JSON.parse(raw) : [];
    const next = [marketId, ...prev.filter((id) => id !== marketId)].slice(0, MAX_VISITS);
    window.localStorage.setItem(RECENT_VISITS_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

export function loadRecentMarketVisits(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_VISITS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((id) => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export interface RecentVisitsRailProps {
  state: ExchangeState;
  markets: Market[];
  locale: Locale;
  onOpenMarket: (market: Market) => void;
}

/**
 * Horizontal snap rail showing the user's recently viewed markets on mobile.
 * Hides cleanly when empty (zero blank container).
 */
export const RecentVisitsRail: React.FC<RecentVisitsRailProps> = ({
  state,
  markets,
  locale,
  onOpenMarket,
}) => {
  const visitIds = loadRecentMarketVisits();
  const byId = new Map(markets.map((m) => [m.id, m]));
  const items = visitIds.map((id) => byId.get(id)).filter((m): m is Market => Boolean(m));

  if (items.length === 0) return null;

  return (
    <section className="md:hidden" aria-label="Recent visits" data-testid="recent-visits-rail">
      <div className="mb-2 flex items-center gap-1.5 px-1">
        <History className="h-3.5 w-3.5 text-[var(--muted)]" />
        <h2 className="text-[13px] font-extrabold tracking-[-0.01em] text-[var(--text)]">
          {locale === 'fr' ? 'Vus récemment' : locale === 'rw' ? 'Ibyo uheruka kureba' : 'Recent visits'}
        </h2>
      </div>
      <div className="-mx-4 flex snap-x snap-mandatory gap-2.5 overflow-x-auto px-4 pb-1 no-scrollbar">
        {items.map((m) => {
          const prices = getMarketPrices(state, m);
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => onOpenMarket(m)}
              className="surface-crystal flex w-[68vw] max-w-[248px] shrink-0 snap-start flex-col gap-2 rounded-[12px] p-3 text-left transition-transform active:scale-[0.98]"
            >
              <div className="flex items-start gap-2.5">
                <CategoryIcon category={m.category} size="sm" />
                <span className="line-clamp-2 min-w-0 flex-1 text-xs font-bold leading-snug text-[var(--text)]">
                  {m.title[locale]}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] font-bold tabular-nums">
                <span className="text-[var(--yes)]">
                  {translate(locale, 'answer.yes')}{' '}
                  {prices.bestYesAsk !== null ? formatPrice(prices.bestYesAsk, locale) : '—'}
                </span>
                <span className="text-[var(--no)]">
                  {translate(locale, 'answer.no')}{' '}
                  {prices.bestNoAsk !== null ? formatPrice(prices.bestNoAsk, locale) : '—'}
                </span>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
};
