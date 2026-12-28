import React from 'react';
import { motion } from 'framer-motion';
import { Star } from 'lucide-react';
import { getBestAsk, getOrderBook, PAYOUT } from '../engine';
import {
  formatKigaliDate,
  formatNumber,
  translate,
  type Locale,
} from '../i18n';
import type { ExchangeState, Market, MarketEvent, Side } from '../types';
import { CategoryIcon } from './CategoryIcon';
import { getMarketEntityLogo } from './FeaturedCarousel';
import { SportsLogo } from './sports/SportsLogo';

export type DiscoveryViewMode = 'prediction' | 'trader';

interface MarketCardProps {
  state: ExchangeState;
  market: Market;
  event?: MarketEvent;
  eventMarkets?: Market[];
  locale: Locale;
  viewMode: DiscoveryViewMode;
  isWatched: boolean;
  onToggleWatch: (marketId: string) => void;
  onOpenMarket: (market: Market) => void;
  onQuickTrade: (market: Market, side: Side) => void;
}

function formatMultiplier(price: number): string {
  if (price <= 0) return '—';
  const mult = PAYOUT / price;
  return `${mult >= 10 ? mult.toFixed(1) : mult.toFixed(2)}x`;
}

export const MarketCard: React.FC<MarketCardProps> = ({
  state,
  market,
  event,
  eventMarkets,
  locale,
  viewMode,
  isWatched,
  onToggleWatch,
  onOpenMarket,
  onQuickTrade,
}) => {
  const yesWord = translate(locale, 'answer.yes');
  const noWord = translate(locale, 'answer.no');
  const isEventCard = Boolean(event && eventMarkets && eventMarkets.length > 1);
  const yAsk = getBestAsk(state, market.id, 'yes');
  const nAsk = getBestAsk(state, market.id, 'no');
  const book = viewMode === 'trader' ? getOrderBook(state, market.id) : null;
  const bestYesBid = book?.yes[0]?.[0] ?? null;
  const bestNoBid = book?.no[0]?.[0] ?? null;
  const spread = bestYesBid !== null ? Math.max(0, yAsk - bestYesBid) : null;

  const displayTitle = isEventCard ? event!.title[locale] : market.title[locale];
  const totalVol = isEventCard
    ? eventMarkets!.reduce((acc, m) => acc + m.volumeContracts, 0)
    : market.volumeContracts;
  const firstHist = market.history[0]?.yes ?? market.lastYesPrice;
  const delta = market.lastYesPrice - firstHist;
  const entityLogo = getMarketEntityLogo(market);

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
      onClick={() => onOpenMarket(market)}
      className="group flex h-full cursor-pointer flex-col justify-between rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4 transition-colors hover:border-[var(--muted)]/55"
    >
      {/* Top: Official Logo (or Category Icon) + Title + Closing + Watch star */}
      <div>
        <div className="flex items-start gap-3">
          {entityLogo ? (
            <SportsLogo
              src={entityLogo.src}
              alt={market.source}
              fallbackCode={entityLogo.code}
              color={entityLogo.color}
              pad={entityLogo.pad}
              size="md"
              rounded="square"
            />
          ) : (
            <CategoryIcon category={market.category} size="md" />
          )}
          <div className="min-w-0 flex-1">
            <h3 className="line-clamp-2 text-[14px] font-bold leading-snug text-[var(--text)] group-hover:underline">
              {displayTitle}
            </h3>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-[var(--muted)]">
              <span>{market.source}</span>
              <span aria-hidden="true">·</span>
              <span>{formatKigaliDate(market.closesAt, locale)}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleWatch(market.id);
            }}
            aria-label={isWatched ? translate(locale, 'kalshi.unwatch') : translate(locale, 'kalshi.watch')}
            className={`-mr-1 -mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] transition-colors hover:bg-[var(--field)] ${
              isWatched ? 'text-[var(--primary)]' : 'text-[var(--muted)]/60 hover:text-[var(--text)]'
            }`}
          >
            <Star className="h-4 w-4" fill={isWatched ? 'currentColor' : 'none'} />
          </button>
        </div>

        {/* Middle: Outcome Rows with progress bar + multiplier + buttons (Kalshi structure) */}
        {isEventCard ? (
          <div className="mt-4 space-y-2.5">
            {eventMarkets!.slice(0, 3).map((m, idx) => {
              const rowYesAsk = getBestAsk(state, m.id, 'yes');
              const barColor =
                m.seriesColor ??
                (idx === 0
                  ? 'var(--series-1)'
                  : idx === 1
                    ? 'var(--series-2)'
                    : 'var(--series-3)');
              return (
                <div
                  key={m.id}
                  className="flex items-center justify-between gap-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] font-bold text-[var(--text)]">
                        {m.shortLabel ? m.shortLabel[locale] : m.title[locale]}
                      </span>
                    </div>
                    <div className="mt-1 h-[3px] w-full overflow-hidden rounded-full bg-[var(--field)]">
                      <div
                        className="h-full rounded-full transition-all duration-200"
                        style={{
                          width: `${Math.max(3, m.lastYesPrice)}%`,
                          backgroundColor: barColor,
                        }}
                      />
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-[11px] font-medium tabular-nums text-[var(--muted)]">
                      {formatMultiplier(rowYesAsk)}
                    </span>
                    <motion.button
                      whileTap={{ scale: 0.96 }}
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onQuickTrade(m, 'yes');
                      }}
                      className="flex h-8 min-w-[56px] items-center justify-center rounded-full border border-[var(--primary)]/50 bg-[var(--primary)]/10 px-2.5 text-xs font-extrabold tabular-nums text-[var(--primary)] transition-colors hover:bg-[var(--primary)]/18 whitespace-nowrap"
                    >
                      {m.lastYesPrice}%
                    </motion.button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="mt-4 space-y-2.5">
            {/* Yes row */}
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-bold text-[var(--yes)]">{yesWord}</span>
                  {viewMode === 'trader' && bestYesBid !== null && (
                    <span className="text-[10px] font-medium tabular-nums text-[var(--muted)]">
                      {translate(locale, 'book.bid')} {bestYesBid} · {yAsk}
                    </span>
                  )}
                </div>
                <div className="mt-1 h-[3px] w-full overflow-hidden rounded-full bg-[var(--field)]">
                  <div
                    className="h-full rounded-full bg-[var(--yes)] transition-all duration-200"
                    style={{ width: `${Math.max(3, market.lastYesPrice)}%` }}
                  />
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="text-[11px] font-medium tabular-nums text-[var(--muted)]">
                  {formatMultiplier(yAsk)}
                </span>
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onQuickTrade(market, 'yes');
                  }}
                  className="flex h-8 min-w-[74px] items-center justify-center gap-1 rounded-full border border-[var(--primary)]/50 bg-[var(--primary)]/8 px-3 text-xs font-extrabold tabular-nums text-[var(--primary)] transition-colors hover:bg-[var(--primary)]/18 whitespace-nowrap"
                >
                  <span>{yesWord}</span>
                  <span>{viewMode === 'trader' ? yAsk : `${market.lastYesPrice}%`}</span>
                </motion.button>
              </div>
            </div>

            {/* No row */}
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-bold text-[var(--no)]">{noWord}</span>
                  {viewMode === 'trader' && bestNoBid !== null && (
                    <span className="text-[10px] font-medium tabular-nums text-[var(--muted)]">
                      {translate(locale, 'book.bid')} {bestNoBid} · {nAsk}
                    </span>
                  )}
                </div>
                <div className="mt-1 h-[3px] w-full overflow-hidden rounded-full bg-[var(--field)]">
                  <div
                    className="h-full rounded-full bg-[var(--no)] transition-all duration-200"
                    style={{ width: `${Math.max(3, PAYOUT - market.lastYesPrice)}%` }}
                  />
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="text-[11px] font-medium tabular-nums text-[var(--muted)]">
                  {formatMultiplier(nAsk)}
                </span>
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onQuickTrade(market, 'no');
                  }}
                  className="flex h-8 min-w-[74px] items-center justify-center gap-1 rounded-full border border-[var(--no)]/45 bg-[var(--no)]/8 px-3 text-xs font-extrabold tabular-nums text-[var(--no)] transition-colors hover:bg-[var(--no)]/16 whitespace-nowrap"
                >
                  <span>{noWord}</span>
                  <span>{viewMode === 'trader' ? nAsk : `${PAYOUT - market.lastYesPrice}%`}</span>
                </motion.button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Footer: real Volume + spread (in Trader mode) or delta */}
      <div className="mt-4 flex items-center justify-between border-t border-[var(--line)]/70 pt-2.5 text-[11px] font-medium text-[var(--muted)]">
        <span className="tabular-nums">
          {formatNumber(totalVol, locale)} {translate(locale, 'kalshi.volShort')}
        </span>
        {viewMode === 'trader' && spread !== null ? (
          <span className="tabular-nums">
            {translate(locale, 'book.spread')}: {spread} RWF
          </span>
        ) : delta !== 0 ? (
          <span
            className={`font-bold tabular-nums ${
              delta > 0 ? 'text-[var(--yes)]' : 'text-[var(--no)]'
            }`}
          >
            {delta > 0 ? `▲ ${delta}` : `▼ ${Math.abs(delta)}`} pts
          </span>
        ) : (
          <span>{isEventCard ? `${eventMarkets!.length} ${translate(locale, 'home.outcomes')}` : ''}</span>
        )}
      </div>
    </motion.article>
  );
};
