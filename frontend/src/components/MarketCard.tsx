import React from 'react';
import { motion } from 'framer-motion';
import { Star } from 'lucide-react';
import { PAYOUT } from '../shared/stateSelectors';
import {
  formatKigaliDate,
  formatPrice,
  formatVolumeContracts,
  translate,
  type Locale,
} from '../i18n';
import { formatNbaMarketDisplayTitle, isNbaGameMarket } from '../sports/nbaBackendBridge';
import type { ExchangeState, Market, MarketEvent, Side } from '../types';
import { sortEventMarkets, type DisplayEventGroup } from '../utils/eventGrouping';
import { getMarketPrices, isMarketOpenForTrading, normalizeGroupChances } from '../utils/marketPricing';
import { CategoryIcon } from './CategoryIcon';
import { getMarketEntityLogo, isDrawOutcome, matchKnownClubLogo } from '../utils/entityLogos';
import { SportsLogo } from './sports/SportsLogo';

export type DiscoveryViewMode = 'prediction' | 'trader';

interface MarketCardProps {
  state: ExchangeState;
  market: Market;
  event?: MarketEvent;
  eventMarkets?: Market[];
  eventGroup?: DisplayEventGroup;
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
  eventGroup,
  locale,
  viewMode,
  isWatched,
  onToggleWatch,
  onOpenMarket,
  onQuickTrade,
}) => {
  const yesWord = translate(locale, 'answer.yes');
  const noWord = translate(locale, 'answer.no');
  const resolvedEvent = eventGroup?.event ?? event;
  const resolvedMarkets = eventGroup?.markets
    ? eventGroup.markets
    : eventMarkets && eventMarkets.length > 0
      ? sortEventMarkets(eventMarkets)
      : [market];
  const primaryMarket = eventGroup?.primaryMarket ?? resolvedMarkets[0] ?? market;
  const isEventCard = resolvedMarkets.length > 1;
  const primaryPrices = getMarketPrices(state, primaryMarket);
  const primaryIsOpen = isMarketOpenForTrading(primaryMarket);
  const yAsk = primaryPrices.bestYesAsk;
  const nAsk = primaryPrices.bestNoAsk;
  const bestYesBid = primaryPrices.bestYesBid;
  const bestNoBid = primaryPrices.bestNoBid;
  const spread = primaryPrices.spreadYes;
  const yesChance = primaryPrices.chancePct;
  const noChance = yesChance !== null ? PAYOUT - yesChance : null;

  const displayTitle = isEventCard && resolvedEvent
    ? resolvedEvent.title[locale]
    : isNbaGameMarket(primaryMarket)
      ? formatNbaMarketDisplayTitle(primaryMarket, locale)
      : resolvedEvent && resolvedEvent.eventKind === 'fixture'
        ? resolvedEvent.title[locale]
        : primaryMarket.title[locale];
  const totalVol = isEventCard
    ? resolvedMarkets.reduce((acc, m) => acc + m.volumeContracts, 0)
    : primaryMarket.volumeContracts;
  const firstHist = primaryMarket.history[0]?.yes ?? primaryMarket.lastYesPrice;
  const delta = primaryMarket.lastYesPrice - firstHist;
  const entityLogo = getMarketEntityLogo(primaryMarket);

  const gameMeta = primaryMarket.game;
  const isLiveGame = gameMeta?.status === 'live';
  const isFinalGame = gameMeta?.status === 'final';
  const hasGameScore =
    gameMeta &&
    gameMeta.homeScore !== undefined &&
    gameMeta.homeScore !== null &&
    gameMeta.awayScore !== undefined &&
    gameMeta.awayScore !== null;
  const visibleOutcomes = resolvedMarkets.slice(0, 4);
  const extraOutcomeCount = Math.max(0, resolvedMarkets.length - visibleOutcomes.length);

  return (
    <motion.article
      layout
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
      onClick={() => onOpenMarket(primaryMarket)}
      className="surface-crystal group flex h-full cursor-pointer flex-col justify-between rounded-[12px] p-4"
    >
      {/* Top: Official Logo (or Category Icon) + Title + Closing + Watch star */}
      <div>
        <div className="flex items-start gap-3">
          {entityLogo ? (
            <SportsLogo
              src={entityLogo.src}
              alt={primaryMarket.source}
              fallbackCode={entityLogo.code}
              color={entityLogo.color}
              pad={entityLogo.pad}
              size="md"
              rounded="square"
            />
          ) : (
            <CategoryIcon category={primaryMarket.category} size="md" />
          )}
          <div className="min-w-0 flex-1">
            <h3 className="line-clamp-2 text-[14px] font-bold leading-snug text-[var(--text)] group-hover:underline">
              {displayTitle}
            </h3>
            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-[var(--muted)]">
              {isLiveGame ? (
                <span className="inline-flex items-center gap-1 font-extrabold text-[#EF4444]">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#EF4444]" />
                  <span>
                    LIVE{hasGameScore ? ` · ${gameMeta!.homeScore}-${gameMeta!.awayScore}` : ''}
                  </span>
                </span>
              ) : isFinalGame && hasGameScore ? (
                <span className="font-bold text-[var(--text)]">
                  Final {gameMeta!.homeScore}-{gameMeta!.awayScore}
                </span>
              ) : (
                <span>{primaryMarket.source}</span>
              )}
              {!primaryIsOpen && (
                <span className="rounded bg-[var(--field)] px-1.5 py-0.5 text-[10px] font-bold uppercase text-[var(--muted)]">
                  {primaryMarket.status}
                </span>
              )}
              {primaryIsOpen && primaryPrices.isOneSided && (
                <span className="rounded bg-[var(--field)] px-1.5 py-0.5 text-[10px] font-bold text-[var(--muted)]">
                  One-sided
                </span>
              )}
              <span aria-hidden="true">·</span>
              <span>{primaryMarket.period ?? formatKigaliDate(primaryMarket.closesAt, locale)}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleWatch(primaryMarket.id);
            }}
            aria-label={isWatched ? translate(locale, 'kalshi.unwatch') : translate(locale, 'kalshi.watch')}
            className={`-mr-2 -mt-2 flex h-11 w-11 shrink-0 items-center justify-center rounded-[10px] transition-colors hover:bg-[var(--field)] sm:-mr-1 sm:-mt-1 sm:h-8 sm:w-8 sm:rounded-[8px] ${
              isWatched ? 'text-[var(--primary)]' : 'text-[var(--muted)]/60 hover:text-[var(--text)]'
            }`}
          >
            <Star className="h-4 w-4" fill={isWatched ? 'currentColor' : 'none'} />
          </button>
        </div>

        {/* Middle: Outcome Rows with progress bar + multiplier + buttons (Kalshi structure) */}
        {isEventCard ? (
          <div className="mt-4 space-y-2.5">
            {(() => {
              const allRowPrices = resolvedMarkets.map((m) => getMarketPrices(state, m));
              const normalizedChances = resolvedEvent?.mutuallyExclusive
                ? normalizeGroupChances(allRowPrices.map((p) => p.chancePct))
                : allRowPrices.map((p) => p.chancePct);
              return visibleOutcomes.map((m, idx) => {
                const rowPrices = allRowPrices[idx];
                const rowOpen = isMarketOpenForTrading(m);
                const rowChance = normalizedChances[idx];
                const rowYesAsk = rowPrices.bestYesAsk;
                const barColor =
                  m.seriesColor ??
                  (idx === 0
                    ? 'var(--series-1)'
                    : idx === 1
                      ? 'var(--series-2)'
                      : idx === 2
                        ? 'var(--series-3)'
                        : 'var(--primary)');
                const outcomeLabel = m.shortLabel ? m.shortLabel[locale] : m.title[locale];
                const outcomeIcon =
                  isDrawOutcome(outcomeLabel, m.outcomeKey) || m.game || m.category === 'Sports'
                    ? matchKnownClubLogo(isDrawOutcome(outcomeLabel, m.outcomeKey) ? 'draw' : outcomeLabel)
                    : null;
                return (
                  <div
                    key={m.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenMarket(m);
                    }}
                    className="flex items-center justify-between gap-2 rounded-[6px] transition-colors hover:bg-[var(--field)]/35"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        {outcomeIcon && (
                          <SportsLogo
                            src={outcomeIcon.src}
                            alt={outcomeLabel}
                            fallbackCode={outcomeIcon.code}
                            color={outcomeIcon.color}
                            pad={outcomeIcon.pad}
                            size="xs"
                            rounded={outcomeIcon.rounded ?? 'full'}
                          />
                        )}
                        <span className="truncate text-[13px] font-bold text-[var(--text)]">
                          {outcomeLabel}
                        </span>
                      </div>
                      <div className="mt-1 h-[3px] w-full overflow-hidden rounded-full bg-[var(--field)]">
                        <div
                          className="h-full rounded-full transition-all duration-200"
                          style={{
                            width: `${rowChance !== null ? Math.max(3, rowChance) : 0}%`,
                            backgroundColor: barColor,
                          }}
                        />
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="text-[11px] font-medium tabular-nums text-[var(--muted)]">
                        {rowYesAsk !== null ? formatMultiplier(rowYesAsk) : '—'}
                      </span>
                      <motion.button
                        whileTap={{ scale: 0.96 }}
                        type="button"
                        disabled={!rowOpen || rowYesAsk === null}
                        onClick={(e) => {
                          e.stopPropagation();
                          onQuickTrade(m, 'yes');
                        }}
                        className="crystal-press flex h-9 min-w-[58px] items-center justify-center rounded-full border border-[var(--primary)]/50 bg-[var(--primary)]/10 px-2.5 text-xs font-extrabold tabular-nums text-[var(--primary)] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] hover:bg-[var(--primary)]/18 disabled:opacity-45 whitespace-nowrap sm:h-8 sm:min-w-[56px]"
                      >
                        {viewMode === 'trader'
                          ? (rowYesAsk !== null ? formatPrice(rowYesAsk, locale) : '—')
                          : rowChance !== null
                            ? `${rowChance}%`
                            : '—'}
                      </motion.button>
                    </div>
                  </div>
                );
              });
            })()}
            {extraOutcomeCount > 0 && (
              <div className="pt-0.5 text-[11px] font-bold text-[var(--primary)]">
                +{extraOutcomeCount} more {translate(locale, 'home.outcomes')}
              </div>
            )}
          </div>
        ) : (
          <div className="mt-4 space-y-2.5">
            {/* Yes row */}
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-bold text-[var(--yes)]">{yesWord}</span>
                  {viewMode === 'trader' && (bestYesBid !== null || yAsk !== null) && (
                    <span className="text-[10px] font-medium tabular-nums text-[var(--muted)]">
                      {translate(locale, 'book.bid')} {bestYesBid ?? '—'} · {yAsk ?? '—'}
                    </span>
                  )}
                </div>
                <div className="mt-1 h-[3px] w-full overflow-hidden rounded-full bg-[var(--field)]">
                  <div
                    className="h-full rounded-full bg-[var(--yes)] transition-all duration-200"
                    style={{ width: `${yesChance !== null ? Math.max(3, yesChance) : 0}%` }}
                  />
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="text-[11px] font-medium tabular-nums text-[var(--muted)]">
                  {yAsk !== null ? formatMultiplier(yAsk) : '—'}
                </span>
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  type="button"
                  disabled={!primaryIsOpen}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (yAsk !== null) onQuickTrade(primaryMarket, 'yes');
                    else onOpenMarket(primaryMarket);
                  }}
                  className="crystal-press flex h-9 min-w-[76px] items-center justify-center gap-1 rounded-full border border-[var(--primary)]/50 bg-[var(--primary)]/8 px-3 text-xs font-extrabold tabular-nums text-[var(--primary)] shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] hover:bg-[var(--primary)]/18 disabled:opacity-45 whitespace-nowrap sm:h-8 sm:min-w-[74px]"
                >
                  <span>{yesWord}</span>
                  <span>
                    {viewMode === 'trader'
                      ? (yAsk !== null ? formatPrice(yAsk, locale) : '—')
                      : yesChance !== null
                        ? `${yesChance}%`
                        : '—'}
                  </span>
                </motion.button>
              </div>
            </div>

            {/* No row */}
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-bold text-[var(--no)]">{noWord}</span>
                  {viewMode === 'trader' && (bestNoBid !== null || nAsk !== null) && (
                    <span className="text-[10px] font-medium tabular-nums text-[var(--muted)]">
                      {translate(locale, 'book.bid')} {bestNoBid ?? '—'} · {nAsk ?? '—'}
                    </span>
                  )}
                </div>
                <div className="mt-1 h-[3px] w-full overflow-hidden rounded-full bg-[var(--field)]">
                  <div
                    className="h-full rounded-full bg-[var(--no)] transition-all duration-200"
                    style={{ width: `${noChance !== null ? Math.max(3, noChance) : 0}%` }}
                  />
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="text-[11px] font-medium tabular-nums text-[var(--muted)]">
                  {nAsk !== null ? formatMultiplier(nAsk) : '—'}
                </span>
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  type="button"
                  disabled={!primaryIsOpen}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (nAsk !== null) onQuickTrade(primaryMarket, 'no');
                    else onOpenMarket(primaryMarket);
                  }}
                  className="crystal-press flex h-9 min-w-[76px] items-center justify-center gap-1 rounded-full border border-[var(--no)]/45 bg-[var(--no)]/8 px-3 text-xs font-extrabold tabular-nums text-[var(--no)] shadow-[inset_0_1px_0_rgba(255,255,255,0.10)] hover:bg-[var(--no)]/16 disabled:opacity-45 whitespace-nowrap sm:h-8 sm:min-w-[74px]"
                >
                  <span>{noWord}</span>
                  <span>
                    {viewMode === 'trader'
                      ? (nAsk !== null ? formatPrice(nAsk, locale) : '—')
                      : noChance !== null
                        ? `${noChance}%`
                        : '—'}
                  </span>
                </motion.button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Footer: real Volume (contracts) + spread (in Trader mode) or outcome count / delta */}
      <div className="mt-4 flex items-center justify-between border-t border-[var(--line)]/70 pt-2.5 text-[11px] font-medium text-[var(--muted)]">
        <span className="tabular-nums">
          {formatVolumeContracts(totalVol, locale)}
        </span>
        {viewMode === 'trader' && spread !== null ? (
          <span className="tabular-nums">
            {translate(locale, 'book.spread')}: {formatPrice(spread, locale)}
          </span>
        ) : isEventCard ? (
          <span className="tabular-nums">
            {resolvedMarkets.length} {translate(locale, 'home.outcomes')}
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
          <span>{primaryMarket.period ?? ''}</span>
        )}
      </div>
    </motion.article>
  );
};

export const MarketListRow: React.FC<MarketCardProps> = ({
  state,
  market,
  event,
  eventMarkets,
  eventGroup,
  locale,
  viewMode,
  isWatched,
  onToggleWatch,
  onOpenMarket,
  onQuickTrade,
}) => {
  const yesWord = translate(locale, 'answer.yes');
  const noWord = translate(locale, 'answer.no');
  const resolvedEvent = eventGroup?.event ?? event;
  const resolvedMarkets = eventGroup?.markets
    ? eventGroup.markets
    : eventMarkets && eventMarkets.length > 0
      ? sortEventMarkets(eventMarkets)
      : [market];
  const primaryMarket = eventGroup?.primaryMarket ?? resolvedMarkets[0] ?? market;
  const isEventCard = resolvedMarkets.length > 1;
  const primaryPrices = getMarketPrices(state, primaryMarket);
  const primaryIsOpen = isMarketOpenForTrading(primaryMarket);
  const yAsk = primaryPrices.bestYesAsk;
  const nAsk = primaryPrices.bestNoAsk;
  const yesChance = primaryPrices.chancePct;
  const noChance = yesChance !== null ? PAYOUT - yesChance : null;
  const entityLogo = getMarketEntityLogo(primaryMarket);

  const displayTitle = isEventCard && resolvedEvent
    ? resolvedEvent.title[locale]
    : isNbaGameMarket(primaryMarket)
      ? formatNbaMarketDisplayTitle(primaryMarket, locale)
      : primaryMarket.title[locale];

  const totalVol = isEventCard
    ? resolvedMarkets.reduce((acc, m) => acc + m.volumeContracts, 0)
    : primaryMarket.volumeContracts;

  return (
    <article
      onClick={() => onOpenMarket(primaryMarket)}
      className="flex cursor-pointer flex-col gap-3 border-b border-[var(--line)]/80 px-2 py-3.5 transition-colors hover:bg-[var(--field)]/35 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
    >
      <div className="flex min-w-0 flex-1 items-center gap-3">
        {entityLogo ? (
          <SportsLogo
            src={entityLogo.src}
            alt={primaryMarket.source}
            fallbackCode={entityLogo.code}
            color={entityLogo.color}
            pad={entityLogo.pad}
            size="sm"
            rounded="square"
          />
        ) : (
          <CategoryIcon category={primaryMarket.category} size="sm" />
        )}
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[14px] font-bold text-[var(--text)] hover:underline">
            {displayTitle}
          </h3>
          <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-[var(--muted)]">
            <span className="truncate max-w-[180px]">{primaryMarket.source}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">{formatVolumeContracts(totalVol, locale)}</span>
            {isEventCard && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">
                  {resolvedMarkets.length} {translate(locale, 'home.outcomes')}
                </span>
              </>
            )}
            {!primaryIsOpen && (
              <span className="rounded bg-[var(--field)] px-1.5 py-0.5 text-[10px] font-bold uppercase text-[var(--muted)]">
                {primaryMarket.status}
              </span>
            )}
          </div>
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-end gap-2">
        {isEventCard ? (
          <motion.button
            whileTap={{ scale: 0.96 }}
            type="button"
            disabled={!primaryIsOpen}
            onClick={(e) => {
              e.stopPropagation();
              onOpenMarket(primaryMarket);
            }}
            className="crystal-press flex h-10 min-w-[96px] items-center justify-center gap-1.5 rounded-full border border-[var(--primary)]/50 bg-[var(--primary)]/10 px-3.5 text-xs font-extrabold tabular-nums text-[var(--primary)] hover:bg-[var(--primary)]/18 disabled:opacity-45 whitespace-nowrap sm:h-8"
          >
            <span className="truncate max-w-[78px]">
              {primaryMarket.shortLabel ? primaryMarket.shortLabel[locale] : yesWord}
            </span>
            <span>
              {viewMode === 'trader'
                ? (yAsk !== null ? formatPrice(yAsk, locale) : '—')
                : yesChance !== null
                  ? `${yesChance}%`
                  : '—'}
            </span>
          </motion.button>
        ) : (
          <>
            <motion.button
              whileTap={{ scale: 0.96 }}
              type="button"
              disabled={!primaryIsOpen}
              onClick={(e) => {
                e.stopPropagation();
                if (yAsk !== null) onQuickTrade(primaryMarket, 'yes');
                else onOpenMarket(primaryMarket);
              }}
              className="crystal-press flex h-10 min-w-[76px] items-center justify-center gap-1 rounded-full border border-[var(--primary)]/50 bg-[var(--primary)]/8 px-3 text-xs font-extrabold tabular-nums text-[var(--primary)] hover:bg-[var(--primary)]/18 disabled:opacity-45 whitespace-nowrap sm:h-8"
            >
              <span>{yesWord}</span>
              <span>
                {viewMode === 'trader'
                  ? (yAsk !== null ? formatPrice(yAsk, locale) : '—')
                  : yesChance !== null
                    ? `${yesChance}%`
                    : '—'}
              </span>
            </motion.button>
            <motion.button
              whileTap={{ scale: 0.96 }}
              type="button"
              disabled={!primaryIsOpen}
              onClick={(e) => {
                e.stopPropagation();
                if (nAsk !== null) onQuickTrade(primaryMarket, 'no');
                else onOpenMarket(primaryMarket);
              }}
              className="crystal-press flex h-10 min-w-[76px] items-center justify-center gap-1 rounded-full border border-[var(--no)]/45 bg-[var(--no)]/8 px-3 text-xs font-extrabold tabular-nums text-[var(--no)] hover:bg-[var(--no)]/16 disabled:opacity-45 whitespace-nowrap sm:h-8"
            >
              <span>{noWord}</span>
              <span>
                {viewMode === 'trader'
                  ? (nAsk !== null ? formatPrice(nAsk, locale) : '—')
                  : noChance !== null
                    ? `${noChance}%`
                    : '—'}
              </span>
            </motion.button>
          </>
        )}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleWatch(primaryMarket.id);
          }}
          aria-label={isWatched ? translate(locale, 'kalshi.unwatch') : translate(locale, 'kalshi.watch')}
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] transition-colors hover:bg-[var(--field)] sm:h-8 sm:w-8 ${
            isWatched ? 'text-[var(--primary)]' : 'text-[var(--muted)]/60 hover:text-[var(--text)]'
          }`}
        >
          <Star className="h-4 w-4" fill={isWatched ? 'currentColor' : 'none'} />
        </button>
      </div>
    </article>
  );
};

