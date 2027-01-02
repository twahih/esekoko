import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDownUp,
  BarChart2,
  BookOpen,
  HelpCircle,
  Settings,
  X,
} from 'lucide-react';
import { PAYOUT } from '../../shared/stateSelectors';
import {
  formatKigaliTime,
  formatNumber,
  formatPrice,
  translate,
  type Locale,
} from '../../i18n';
import type { PricePoint, Side, Trade } from '../../types';
import {
  filterHistoryByTimeframe,
  StepLineChart,
  type ChartTimeframe,
} from '../StepLineChart';

export type OrderBookViewMode = 'traditional' | 'two_sided' | 'maker' | 'taker';

export interface KalshiOrderBookDrawerProps {
  outcomeLabel: string;
  locale: Locale;
  /** Resting bids relative to THIS outcome row (yes = bid on this outcome, no = bid against this outcome). */
  book: { yes: Array<[number, number]>; no: Array<[number, number]> };
  /** Full resting book (up to 99 price levels per side) for the "Full order book" toggle. */
  fullBook?: { yes: Array<[number, number]>; no: Array<[number, number]> };
  history: PricePoint[];
  currentProb: number | null;
  lastTradedPrice?: number | null;
  volumeContracts?: number;
  openInterest?: number;
  recentTrades?: Trade[];
  /** Whether the signed-in user holds contracts on this outcome (used by "Prices for Sell" toggle). */
  userYesQty?: number;
  userNoQty?: number;
  /** Show LIVE timeframe pill in Graph tab. */
  isLive?: boolean;
  /** Shared timestamp bounds for continuous Graph tab rendering. */
  anchorStartMs?: number;
  anchorEndMs?: number;
  /** Called when the user clicks a price level to prefill the trade ticket. */
  onSelectPrice?: (side: Side, price: number, action?: 'buy' | 'sell') => void;
  /** Optional override for Yes / No labels. */
  yesWord?: string;
  noWord?: string;
  /** Optional initial drawer tab. */
  initialTab?: 'book' | 'graph' | 'trades';
  /** Optional persistence key / hook so all expanded rows share consistent view settings. */
  defaultViewMode?: OrderBookViewMode;
  loading?: boolean;
}

const GRAPH_TIMEFRAMES: readonly ChartTimeframe[] = ['LIVE', '1H', '3H', '6H', '1D', '1W', '1M', 'ALL'];

function formatMult(price: number): string {
  if (price <= 0) return '—';
  const m = PAYOUT / price;
  return `${m >= 10 ? m.toFixed(1) : m.toFixed(2)}x`;
}

function ToggleSwitch({
  checked,
  onChange,
  label,
  sublabel,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  sublabel?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className="flex w-full items-center justify-between gap-3 py-1.5 text-left"
    >
      <div className="min-w-0">
        <div className="text-[13px] font-semibold text-[var(--text)]">{label}</div>
        {sublabel && (
          <div className="text-[11px] leading-snug text-[var(--muted)]">{sublabel}</div>
        )}
      </div>
      <span
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          checked ? 'bg-[#00A870]' : 'bg-[var(--line)]'
        }`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
            checked ? 'translate-x-[18px]' : 'translate-x-[2px]'
          }`}
        />
      </span>
    </button>
  );
}

/**
 * Inline Kalshi-parity expandable drawer rendered directly beneath an outcome row.
 * Includes Order book (Taker / Maker / Two-sided / Traditional), Settings popover,
 * Order book basics modal, single-outcome Graph tab, and Recent trades tape.
 */
export const KalshiOrderBookDrawer: React.FC<KalshiOrderBookDrawerProps> = ({
  outcomeLabel,
  locale,
  book,
  fullBook,
  history,
  currentProb,
  lastTradedPrice,
  volumeContracts = 0,
  openInterest,
  recentTrades = [],
  userYesQty = 0,
  userNoQty = 0,
  isLive = false,
  anchorStartMs,
  anchorEndMs,
  onSelectPrice,
  yesWord,
  noWord,
  initialTab = 'book',
  defaultViewMode = 'taker',
  loading = false,
}) => {
  const [tab, setTab] = useState<'book' | 'graph' | 'trades'>(initialTab);
  const [viewMode, setViewMode] = useState<OrderBookViewMode>(defaultViewMode);
  const [fullOrderBook, setFullOrderBook] = useState(true);
  const [pricesForSell, setPricesForSell] = useState(false);
  const [hideFractional, setHideFractional] = useState(false);
  const [showIncentives, setShowIncentives] = useState(true);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [basicsOpen, setBasicsOpen] = useState(false);
  const [graphTimeframe, setGraphTimeframe] = useState<ChartTimeframe>(isLive ? 'LIVE' : 'ALL');
  const [graphShowGrid, setGraphShowGrid] = useState(true);

  const settingsRef = useRef<HTMLDivElement>(null);
  const bookScrollRef = useRef<HTMLDivElement>(null);
  const spreadRowRef = useRef<HTMLDivElement>(null);

  const yesText = yesWord ?? translate(locale, 'answer.yes');
  const noText = noWord ?? translate(locale, 'answer.no');
  const hasPosition = userYesQty > 0 || userNoQty > 0;
  const sellActive = pricesForSell && hasPosition;

  useEffect(() => {
    if (!settingsOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (settingsRef.current && !settingsRef.current.contains(e.target as Node)) {
        setSettingsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSettingsOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [settingsOpen]);

  useEffect(() => {
    if (!basicsOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBasicsOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [basicsOpen]);

  const activeBook = useMemo(() => {
    const source = fullOrderBook && fullBook ? fullBook : book;
    const yesRows = [...(source.yes ?? [])].sort((a, b) => b[0] - a[0]);
    const noRows = [...(source.no ?? [])].sort((a, b) => b[0] - a[0]);
    return {
      yes: fullOrderBook ? yesRows : yesRows.slice(0, 8),
      no: fullOrderBook ? noRows : noRows.slice(0, 8),
    };
  }, [book, fullBook, fullOrderBook]);

  // Derived Taker ask levels:
  // Resting NO bid at b => trader can Buy Yes at (100 - b).
  // Resting YES bid at b => trader can Buy No at (100 - b).
  const askLevelsYes = useMemo(
    () =>
      activeBook.no
        .map(([noBid, qty]) => ({
          yesPrice: Math.max(1, Math.min(99, PAYOUT - noBid)),
          noPrice: noBid,
          qty,
        }))
        .sort((a, b) => b.yesPrice - a.yesPrice), // highest ask top -> best ask near spread
    [activeBook.no]
  );

  const bidLevelsYes = useMemo(
    () =>
      activeBook.yes
        .map(([yesBid, qty]) => ({
          yesPrice: yesBid,
          noPrice: Math.max(1, Math.min(99, PAYOUT - yesBid)),
          qty,
        }))
        .sort((a, b) => b.yesPrice - a.yesPrice), // best bid near spread -> lowest bid bottom
    [activeBook.yes]
  );

  const bestYesBid = bidLevelsYes[0]?.yesPrice ?? null;
  const bestYesAsk = askLevelsYes[askLevelsYes.length - 1]?.yesPrice ?? null;
  const spread =
    bestYesBid !== null && bestYesAsk !== null
      ? Math.max(0, bestYesAsk - bestYesBid)
      : null;

  const maxDepth = useMemo(() => {
    const all = [
      ...activeBook.yes.map(([, q]) => q),
      ...activeBook.no.map(([, q]) => q),
    ];
    return Math.max(1, ...all);
  }, [activeBook]);

  const traditionalAsks = useMemo(() => {
    let cumul = 0;
    // Compute cumulative from best ask outward, then reverse for top-down ladder
    const asc = [...askLevelsYes].sort((a, b) => a.yesPrice - b.yesPrice);
    const withCumul = asc.map((lvl) => {
      cumul += lvl.qty;
      return { ...lvl, cumul };
    });
    return withCumul.reverse();
  }, [askLevelsYes]);

  const traditionalBids = useMemo(() => {
    let cumul = 0;
    return bidLevelsYes.map((lvl) => {
      cumul += lvl.qty;
      return { ...lvl, cumul };
    });
  }, [bidLevelsYes]);

  const maxTradCumul = useMemo(() => {
    const all = [
      ...traditionalAsks.map((r) => r.cumul),
      ...traditionalBids.map((r) => r.cumul),
    ];
    return Math.max(1, ...all);
  }, [traditionalAsks, traditionalBids]);

  const recenterToSpread = (smooth = true) => {
    const container = bookScrollRef.current;
    const anchor = spreadRowRef.current;
    if (!container || !anchor) return;
    const top =
      anchor.offsetTop - container.clientHeight / 2 + anchor.clientHeight / 2;
    if (smooth) {
      container.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    } else {
      container.scrollTop = Math.max(0, top);
    }
  };

  useEffect(() => {
    if (tab !== 'book') return;
    if (viewMode !== 'taker' && viewMode !== 'maker' && viewMode !== 'traditional') return;
    const id = window.requestAnimationFrame(() => recenterToSpread(false));
    return () => window.cancelAnimationFrame(id);
  }, [tab, viewMode, fullOrderBook, askLevelsYes.length, bidLevelsYes.length]);

  // Single-outcome Graph tab series
  const graphPoints = useMemo(
    () =>
      filterHistoryByTimeframe(history, graphTimeframe, {
        anchorStartMs,
        anchorEndMs: anchorEndMs ?? Date.now(),
        currentPrice: currentProb,
      }),
    [history, graphTimeframe, anchorStartMs, anchorEndMs, currentProb]
  );

  const graphDelta = useMemo(() => {
    if (graphPoints.length < 2) return 0;
    return Math.round(graphPoints[graphPoints.length - 1].yes - graphPoints[0].yes);
  }, [graphPoints]);

  const displayLastPrice =
    lastTradedPrice ??
    recentTrades[0]?.yesPrice ??
    (graphPoints.length > 0 ? graphPoints[graphPoints.length - 1].yes : currentProb);

  const leftActionLabel = sellActive
    ? `Sell ${noText}`
    : viewMode === 'maker'
      ? `Bid ${yesText}`
      : `Buy ${yesText}`;
  const rightActionLabel = sellActive
    ? `Sell ${yesText}`
    : viewMode === 'maker'
      ? `Bid ${noText}`
      : `Buy ${noText}`;

  const isEmpty = activeBook.yes.length === 0 && activeBook.no.length === 0;

  return (
    <div
      className="relative border-t border-[var(--line)]/60 bg-[var(--bg)]/40 pb-2 pt-1"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Inline Drawer Tabs: Order book | Graph | Recent trades */}
      <div className="flex items-center justify-between gap-2 px-1">
        <div className="flex items-center gap-5">
          <button
            type="button"
            onClick={() => setTab('book')}
            className={`relative py-2.5 text-xs font-extrabold transition-colors ${
              tab === 'book'
                ? 'text-[#00A870] dark:text-[#2EE6A6]'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {translate(locale, 'trade.orderBook')}
            {tab === 'book' && (
              <span className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full bg-[#00A870]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('graph')}
            className={`relative py-2.5 text-xs font-extrabold transition-colors ${
              tab === 'graph'
                ? 'text-[#00A870] dark:text-[#2EE6A6]'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            Graph
            {tab === 'graph' && (
              <span className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full bg-[#00A870]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('trades')}
            className={`relative py-2.5 text-xs font-extrabold transition-colors ${
              tab === 'trades'
                ? 'text-[#00A870] dark:text-[#2EE6A6]'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {translate(locale, 'book.recentTrades')} ({recentTrades.length})
            {tab === 'trades' && (
              <span className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full bg-[#00A870]" />
            )}
          </button>
        </div>

        {tab === 'book' && spread !== null && (
          <span className="hidden text-[11px] font-semibold tabular-nums text-[var(--muted)] sm:inline">
            {translate(locale, 'book.spread')}: {formatPrice(spread, locale)}
          </span>
        )}
      </div>

      {/* TAB 1: ORDER BOOK */}
      {tab === 'book' && (
        <div className="relative mt-0.5 rounded-[10px] border border-[var(--line)]/60 bg-[var(--surface)]/50">
          {loading && isEmpty ? (
            <div className="px-4 py-8 text-center text-xs text-[var(--muted)]">
              Loading live order book…
            </div>
          ) : viewMode === 'two_sided' ? (
            <div className="grid grid-cols-1 divide-y divide-[var(--line)]/60 sm:grid-cols-2 sm:divide-x sm:divide-y-0">
              <div>
                <div className="grid grid-cols-3 border-b border-[var(--line)]/60 px-3 py-2 text-[11px] font-bold text-[var(--muted)]">
                  <span className="text-[#00875F] dark:text-[#2EE6A6]">
                    {yesText} {translate(locale, 'book.bid')}
                  </span>
                  <span className="text-center">{translate(locale, 'kalshi.paysOut')}</span>
                  <span className="text-right">{translate(locale, 'book.qty')}</span>
                </div>
                {activeBook.yes.length === 0 ? (
                  <div className="px-4 py-6 text-center text-xs text-[var(--muted)]">
                    {translate(locale, 'book.empty')}
                  </div>
                ) : (
                  <div className="max-h-[300px] divide-y divide-[var(--line)]/40 overflow-y-auto">
                    {activeBook.yes.map(([price, qty]) => {
                      const pct = Math.min(100, Math.round((qty / maxDepth) * 100));
                      return (
                        <button
                          key={`yes-${price}`}
                          type="button"
                          onClick={() => onSelectPrice?.('yes', price, sellActive ? 'sell' : 'buy')}
                          className="relative grid h-9 w-full grid-cols-3 items-center px-3 text-left text-xs transition-colors hover:bg-[var(--field)]/50"
                        >
                          <div
                            className="pointer-events-none absolute inset-y-0 right-0 bg-[#00A870]/18"
                            style={{ width: `${pct}%` }}
                          />
                          <span className="relative font-extrabold tabular-nums text-[#00875F] dark:text-[#2EE6A6]">
                            {formatPrice(price, locale)}
                          </span>
                          <span className="relative text-center font-medium tabular-nums text-[var(--muted)]">
                            {formatMult(price)}
                          </span>
                          <span className="relative text-right font-semibold tabular-nums text-[var(--text)]">
                            {formatNumber(qty, locale)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div>
                <div className="grid grid-cols-3 border-b border-[var(--line)]/60 px-3 py-2 text-[11px] font-bold text-[var(--muted)]">
                  <span className="text-[#D92D20] dark:text-[#F87171]">
                    {noText} {translate(locale, 'book.bid')}
                  </span>
                  <span className="text-center">{translate(locale, 'kalshi.paysOut')}</span>
                  <span className="text-right">{translate(locale, 'book.qty')}</span>
                </div>
                {activeBook.no.length === 0 ? (
                  <div className="px-4 py-6 text-center text-xs text-[var(--muted)]">
                    {translate(locale, 'book.empty')}
                  </div>
                ) : (
                  <div className="max-h-[300px] divide-y divide-[var(--line)]/40 overflow-y-auto">
                    {activeBook.no.map(([price, qty]) => {
                      const pct = Math.min(100, Math.round((qty / maxDepth) * 100));
                      return (
                        <button
                          key={`no-${price}`}
                          type="button"
                          onClick={() => onSelectPrice?.('no', price, sellActive ? 'sell' : 'buy')}
                          className="relative grid h-9 w-full grid-cols-3 items-center px-3 text-left text-xs transition-colors hover:bg-[var(--field)]/50"
                        >
                          <div
                            className="pointer-events-none absolute inset-y-0 right-0 bg-[#EF4444]/18"
                            style={{ width: `${pct}%` }}
                          />
                          <span className="relative font-extrabold tabular-nums text-[#D92D20] dark:text-[#F87171]">
                            {formatPrice(price, locale)}
                          </span>
                          <span className="relative text-center font-medium tabular-nums text-[var(--muted)]">
                            {formatMult(price)}
                          </span>
                          <span className="relative text-right font-semibold tabular-nums text-[var(--text)]">
                            {formatNumber(qty, locale)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : viewMode === 'traditional' ? (
            <div>
              <div className="grid grid-cols-3 border-b border-[var(--line)]/60 px-4 py-2 text-[11px] font-bold text-[var(--muted)]">
                <span>Price ({yesText})</span>
                <span className="text-right">Contracts</span>
                <span className="text-right">Cumulative</span>
              </div>
              <div ref={bookScrollRef} className="max-h-[320px] overflow-y-auto">
                {isEmpty ? (
                  <div className="px-4 py-8 text-center text-xs text-[var(--muted)]">
                    {translate(locale, 'book.empty')}
                  </div>
                ) : (
                  <>
                    {traditionalAsks.map((lvl) => {
                      const pct = Math.min(100, Math.round((lvl.cumul / maxTradCumul) * 100));
                      return (
                        <button
                          key={`trad-ask-${lvl.yesPrice}`}
                          type="button"
                          onClick={() => onSelectPrice?.('yes', lvl.yesPrice, 'buy')}
                          className="relative grid h-8 w-full grid-cols-3 items-center px-4 text-xs transition-colors hover:bg-[var(--field)]/50"
                        >
                          <div
                            className="pointer-events-none absolute inset-y-0 right-0 bg-[#EF4444]/15"
                            style={{ width: `${pct}%` }}
                          />
                          <span className="relative text-left font-extrabold tabular-nums text-[#D92D20] dark:text-[#F87171]">
                            {formatPrice(lvl.yesPrice, locale)}
                          </span>
                          <span className="relative text-right font-semibold tabular-nums text-[var(--text)]">
                            {formatNumber(lvl.qty, locale)}
                          </span>
                          <span className="relative text-right tabular-nums text-[var(--muted)]">
                            {formatNumber(lvl.cumul, locale)}
                          </span>
                        </button>
                      );
                    })}

                    <div
                      ref={spreadRowRef}
                      className="flex items-center justify-between border-y border-[var(--line)]/60 bg-[var(--surface-subtle)] px-4 py-1.5 text-[11px] font-semibold tabular-nums text-[var(--muted)]"
                    >
                      <span>
                        {spread !== null
                          ? `${translate(locale, 'book.spread')}: ${formatPrice(spread, locale)}`
                          : 'Spread: —'}
                      </span>
                      <span>
                        {displayLastPrice !== null && displayLastPrice !== undefined
                          ? `Last: ${formatPrice(displayLastPrice, locale)}`
                          : ''}
                      </span>
                    </div>

                    {traditionalBids.map((lvl) => {
                      const pct = Math.min(100, Math.round((lvl.cumul / maxTradCumul) * 100));
                      return (
                        <button
                          key={`trad-bid-${lvl.yesPrice}`}
                          type="button"
                          onClick={() => onSelectPrice?.('yes', lvl.yesPrice, sellActive ? 'sell' : 'buy')}
                          className="relative grid h-8 w-full grid-cols-3 items-center px-4 text-xs transition-colors hover:bg-[var(--field)]/50"
                        >
                          <div
                            className="pointer-events-none absolute inset-y-0 right-0 bg-[#00A870]/18"
                            style={{ width: `${pct}%` }}
                          />
                          <span className="relative text-left font-extrabold tabular-nums text-[#00875F] dark:text-[#2EE6A6]">
                            {formatPrice(lvl.yesPrice, locale)}
                          </span>
                          <span className="relative text-right font-semibold tabular-nums text-[var(--text)]">
                            {formatNumber(lvl.qty, locale)}
                          </span>
                          <span className="relative text-right tabular-nums text-[var(--muted)]">
                            {formatNumber(lvl.cumul, locale)}
                          </span>
                        </button>
                      );
                    })}
                  </>
                )}
              </div>
            </div>
          ) : (
            /* KALSHI SPLIT LADDER (Taker only / Maker only) — matches target screenshots 1, 2, 4 */
            <div>
              <div className="grid grid-cols-[1fr_auto_1fr] items-center border-b border-[var(--line)]/60 px-3 py-2 text-[11px] font-bold">
                <span className="pl-1 text-left text-[#00875F] dark:text-[#2EE6A6] sm:pl-6">
                  {leftActionLabel}
                </span>
                <span className="min-w-[60px] text-center text-[var(--muted)]">
                  {viewMode === 'maker' ? 'Maker' : 'Taker'}
                </span>
                <span className="pr-1 text-right text-[#D92D20] dark:text-[#F87171] sm:pr-6">
                  {rightActionLabel}
                </span>
              </div>

              <div ref={bookScrollRef} className="max-h-[340px] overflow-y-auto">
                {isEmpty ? (
                  <div className="px-4 py-8 text-center text-xs text-[var(--muted)]">
                    {translate(locale, 'book.empty')}
                  </div>
                ) : (
                  <div className="divide-y divide-[var(--line)]/30">
                    {/* Upper Ask zone (Buy Yes green depth bars on left / complement No red price on right) */}
                    {askLevelsYes.map((lvl) => {
                      const pct = Math.min(100, Math.round((lvl.qty / maxDepth) * 100));
                      const leftPrice = viewMode === 'maker' ? lvl.yesPrice : lvl.yesPrice;
                      const rightPrice = lvl.noPrice;
                      return (
                        <div
                          key={`ask-${lvl.yesPrice}`}
                          className="grid h-9 grid-cols-[1fr_auto_1fr] items-center text-xs"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              onSelectPrice?.(
                                viewMode === 'maker' ? 'no' : 'yes',
                                viewMode === 'maker' ? rightPrice : leftPrice,
                                sellActive ? 'sell' : 'buy'
                              )
                            }
                            title={`Buy ${yesText} at ${formatPrice(leftPrice, locale)}`}
                            className="relative flex h-full w-full items-center justify-end gap-2.5 pr-3 transition-colors hover:bg-[var(--field)]/45 sm:pr-6"
                          >
                            <div
                              className="pointer-events-none absolute inset-y-[2px] left-0 bg-[#00A870]/22"
                              style={{ width: `${pct}%` }}
                            />
                            <span className="relative font-extrabold tabular-nums text-[#00875F] dark:text-[#2EE6A6]">
                              {formatPrice(leftPrice, locale)}
                            </span>
                            <span className="relative min-w-[44px] text-left font-semibold tabular-nums text-[var(--text)]">
                              {formatNumber(lvl.qty, locale)}
                            </span>
                          </button>
                          <span className="min-w-[16px]" aria-hidden="true" />
                          <button
                            type="button"
                            onClick={() =>
                              onSelectPrice?.('no', rightPrice, sellActive ? 'sell' : 'buy')
                            }
                            title={`Bid ${noText} at ${formatPrice(rightPrice, locale)}`}
                            className="flex h-full w-full items-center justify-start pl-3 transition-colors hover:bg-[var(--field)]/45 sm:pl-6"
                          >
                            <span className="font-extrabold tabular-nums text-[#D92D20] dark:text-[#F87171]">
                              {formatPrice(rightPrice, locale)}
                            </span>
                          </button>
                        </div>
                      );
                    })}

                    {/* Center spread divider */}
                    <div
                      ref={spreadRowRef}
                      className="flex items-center justify-center gap-3 bg-[var(--surface-subtle)]/80 px-4 py-1 text-[10px] font-semibold tabular-nums text-[var(--muted)]"
                    >
                      <span>
                        {spread !== null
                          ? `${translate(locale, 'book.spread')}: ${formatPrice(spread, locale)}`
                          : `${yesText} / ${noText} ladder`}
                      </span>
                      {displayLastPrice !== null && displayLastPrice !== undefined && (
                        <span>· Last {formatPrice(displayLastPrice, locale)}</span>
                      )}
                    </div>

                    {/* Lower Bid zone (Yes green price on left / Buy No red depth bars on right) */}
                    {bidLevelsYes.map((lvl) => {
                      const pct = Math.min(100, Math.round((lvl.qty / maxDepth) * 100));
                      return (
                        <div
                          key={`bid-${lvl.yesPrice}`}
                          className="grid h-9 grid-cols-[1fr_auto_1fr] items-center text-xs"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              onSelectPrice?.('yes', lvl.yesPrice, sellActive ? 'sell' : 'buy')
                            }
                            title={`Bid ${yesText} at ${formatPrice(lvl.yesPrice, locale)}`}
                            className="flex h-full w-full items-center justify-end pr-3 transition-colors hover:bg-[var(--field)]/45 sm:pr-6"
                          >
                            <span className="font-extrabold tabular-nums text-[#00875F] dark:text-[#2EE6A6]">
                              {formatPrice(lvl.yesPrice, locale)}
                            </span>
                          </button>
                          <span className="min-w-[16px]" aria-hidden="true" />
                          <button
                            type="button"
                            onClick={() =>
                              onSelectPrice?.(
                                viewMode === 'maker' ? 'yes' : 'no',
                                viewMode === 'maker' ? lvl.yesPrice : lvl.noPrice,
                                sellActive ? 'sell' : 'buy'
                              )
                            }
                            title={`Buy ${noText} at ${formatPrice(lvl.noPrice, locale)}`}
                            className="relative flex h-full w-full items-center justify-start gap-2.5 pl-3 transition-colors hover:bg-[var(--field)]/45 sm:pl-6"
                          >
                            <div
                              className="pointer-events-none absolute inset-y-[2px] right-0 bg-[#EF4444]/22"
                              style={{ width: `${pct}%` }}
                            />
                            <span className="relative font-extrabold tabular-nums text-[#D92D20] dark:text-[#F87171]">
                              {formatPrice(lvl.noPrice, locale)}
                            </span>
                            <span className="relative font-semibold tabular-nums text-[var(--text)]">
                              {formatNumber(lvl.qty, locale)}
                            </span>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Incentive / fee note row (toggled by "Show incentive details") */}
          {showIncentives && (
            <div className="border-t border-[var(--line)]/50 bg-[var(--surface-subtle)]/60 px-3 py-1.5 text-[11px] text-[var(--muted)]">
              {yesText} + {noText} = {formatPrice(PAYOUT, locale)} · {translate(locale, 'wallet.feeNote')} ·{' '}
              {translate(locale, 'kalshi.tapToPrefill')}
            </div>
          )}

          {/* Bottom-left Kalshi Order Book Toolbar (?, Gear/Settings, Re-center) */}
          <div className="flex items-center justify-between gap-2 border-t border-[var(--line)]/50 px-2 py-1.5">
            <div ref={settingsRef} className="relative flex items-center gap-1">
              <button
                type="button"
                onClick={() => setBasicsOpen(true)}
                aria-label="Order book basics"
                title="Order book basics"
                className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)]"
              >
                <HelpCircle className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setSettingsOpen((o) => !o)}
                aria-label="Order book settings"
                title="Order book settings"
                aria-expanded={settingsOpen}
                className={`flex h-7 w-7 items-center justify-center rounded-[6px] transition-colors ${
                  settingsOpen
                    ? 'bg-[var(--field)] text-[var(--text)]'
                    : 'text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]'
                }`}
              >
                <Settings className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => recenterToSpread(true)}
                aria-label="Center on spread"
                title="Center on spread"
                className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)]"
              >
                <ArrowDownUp className="h-4 w-4" />
              </button>

              {/* Settings Popover (Matches Kalshi screenshot image_1ddb7359.png) */}
              {settingsOpen && (
                <div
                  role="dialog"
                  aria-label="Order book settings"
                  className="glass-popover absolute bottom-full left-0 z-40 mb-2 w-[268px] rounded-[12px] p-3.5"
                >
                  <div className="space-y-2 border-b border-[var(--line)]/60 pb-3">
                    {(
                      [
                        { id: 'traditional', label: 'Traditional view' },
                        { id: 'two_sided', label: 'Two sided view' },
                        { id: 'maker', label: 'Maker only' },
                        { id: 'taker', label: 'Taker only' },
                      ] as Array<{ id: OrderBookViewMode; label: string }>
                    ).map((opt) => {
                      const active = viewMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setViewMode(opt.id)}
                          className="flex w-full items-center gap-2.5 text-left text-[13px] font-semibold transition-colors hover:text-[var(--text)]"
                        >
                          <span
                            className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
                              active ? 'border-[#00A870]' : 'border-[var(--muted)]/70'
                            }`}
                          >
                            {active && <span className="h-2 w-2 rounded-full bg-[#00A870]" />}
                          </span>
                          <span className={active ? 'text-[var(--text)]' : 'text-[var(--muted)]'}>
                            {opt.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <div className="space-y-1 pt-2.5">
                    <ToggleSwitch
                      checked={fullOrderBook}
                      onChange={setFullOrderBook}
                      label="Full order book"
                    />
                    <ToggleSwitch
                      checked={pricesForSell}
                      onChange={setPricesForSell}
                      label="Prices for Sell"
                      sublabel={
                        hasPosition
                          ? 'Showing exit prices for your position'
                          : 'Shown when you have positions'
                      }
                    />
                    <ToggleSwitch
                      checked={hideFractional}
                      onChange={setHideFractional}
                      label="Hide fractional shares"
                      sublabel="Whole contracts only on Esekoko"
                    />
                    <ToggleSwitch
                      checked={showIncentives}
                      onChange={setShowIncentives}
                      label="Show incentive details"
                    />
                  </div>
                </div>
              )}
            </div>

            <span className="truncate pr-1 text-[11px] font-medium text-[var(--muted)]">
              {outcomeLabel}
              {pricesForSell && !hasPosition ? ' · No position to sell' : ''}
            </span>
          </div>
        </div>
      )}

      {/* TAB 2: INLINE SINGLE-OUTCOME GRAPH (Matches Kalshi screenshot image_8543c3d0.png) */}
      {tab === 'graph' && (
        <div className="mt-1 space-y-2 rounded-[10px] border border-[var(--line)]/60 bg-[var(--surface)]/50 p-3.5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="flex flex-wrap items-baseline gap-2 tabular-nums">
                <span className="text-sm font-extrabold text-[#00A870] dark:text-[#2EE6A6]">
                  {yesText}{' '}
                  {displayLastPrice !== null && displayLastPrice !== undefined
                    ? formatPrice(displayLastPrice, locale)
                    : '—'}
                </span>
                <span className="text-xs font-medium text-[var(--muted)]">last traded</span>
                {graphDelta !== 0 && (
                  <span
                    className={`text-xs font-extrabold ${
                      graphDelta > 0
                        ? 'text-[#00875F] dark:text-[#2EE6A6]'
                        : 'text-[#D92D20] dark:text-[#F87171]'
                    }`}
                  >
                    {graphDelta > 0 ? `▲ ${graphDelta}` : `▼ ${Math.abs(graphDelta)}`}
                  </span>
                )}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-3 text-[11px] font-medium tabular-nums text-[var(--muted)]">
                <span>Vol. {formatNumber(volumeContracts, locale)}</span>
                {typeof openInterest === 'number' && (
                  <span>Open int. {formatNumber(openInterest, locale)}</span>
                )}
              </div>
            </div>
            <span className="text-sm font-extrabold tracking-[-0.03em] text-[var(--muted)]/75">
              esekoko
            </span>
          </div>

          <StepLineChart
            series={[
              {
                id: `${outcomeLabel}-graph`,
                label: outcomeLabel,
                color: '#00A870',
                points: graphPoints,
              },
            ]}
            height={170}
            locale={locale}
            showAxes={graphShowGrid}
            timeframe={graphTimeframe}
            strokeWidth={2}
          />

          <div className="flex flex-wrap items-center justify-center gap-1 pt-1">
            {GRAPH_TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => setGraphTimeframe(tf)}
                className={`rounded-[6px] px-2 py-1 text-[11px] font-extrabold transition-colors ${
                  graphTimeframe === tf
                    ? 'bg-[var(--field)] text-[var(--text)]'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {tf}
              </button>
            ))}
            <span className="mx-1 h-3.5 w-px bg-[var(--line)]" aria-hidden="true" />
            <button
              type="button"
              onClick={() => setGraphShowGrid((v) => !v)}
              title="Toggle price axis"
              aria-label="Toggle price axis"
              className="flex h-6 w-6 items-center justify-center rounded-[5px] text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
            >
              <BarChart2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setTab('book')}
              title="Switch to Order book"
              aria-label="Switch to Order book"
              className="flex h-6 w-6 items-center justify-center rounded-[5px] text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
            >
              <BookOpen className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* TAB 3: RECENT TRADES */}
      {tab === 'trades' && (
        <div className="mt-1 overflow-x-auto rounded-[10px] border border-[var(--line)]/60 bg-[var(--surface)]/50">
          {recentTrades.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-[var(--muted)]">
              No executed trades recorded yet.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--line)]/60 text-[11px] font-bold text-[var(--muted)]">
                  <th className="px-3 py-2">{translate(locale, 'book.time')}</th>
                  <th className="px-3 py-2">{translate(locale, 'book.side')}</th>
                  <th className="px-3 py-2 text-right">{translate(locale, 'book.price')}</th>
                  <th className="px-3 py-2 text-right">{translate(locale, 'book.qty')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]/40">
                {recentTrades.slice(0, 20).map((tr) => (
                  <tr key={tr.id} className="h-8">
                    <td className="whitespace-nowrap px-3 tabular-nums text-[var(--muted)]">
                      {formatKigaliTime(tr.createdAt)}
                    </td>
                    <td
                      className={`whitespace-nowrap px-3 font-bold ${
                        tr.takerSide === 'yes'
                          ? 'text-[#00875F] dark:text-[#2EE6A6]'
                          : 'text-[#D92D20] dark:text-[#F87171]'
                      }`}
                    >
                      {tr.takerSide === 'yes' ? yesText : noText}
                    </td>
                    <td className="whitespace-nowrap px-3 text-right font-bold tabular-nums text-[var(--text)]">
                      {formatPrice(
                        tr.takerSide === 'yes' ? tr.yesPrice : PAYOUT - tr.yesPrice,
                        locale
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 text-right tabular-nums text-[var(--text)]">
                      {formatNumber(tr.qty, locale)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* ORDER BOOK BASICS MODAL (Matches Kalshi screenshot image_0ad766a7.png) */}
      {basicsOpen && (
        <div
          className="glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          onClick={() => setBasicsOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Order book basics"
            onClick={(e) => e.stopPropagation()}
            className="glass-modal w-full max-w-[440px] overflow-hidden rounded-[16px]"
          >
            <div className="flex items-center justify-between border-b border-[var(--line)]/60 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setBasicsOpen(false)}
                aria-label="Close"
                className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)]"
              >
                <X className="h-4 w-4" />
              </button>
              <h3 className="text-sm font-extrabold text-[var(--text)]">Order book basics</h3>
              <span className="w-8" aria-hidden="true" />
            </div>

            <div className="space-y-4 p-5 text-[13px] leading-relaxed text-[var(--muted)]">
              <p className="text-[var(--text)]">
                The order book shows a live list of buy orders (bids) and sell orders (asks).
              </p>

              <div>
                <div className="font-extrabold text-[#D92D20] dark:text-[#F87171]">Ask prices</div>
                <p>
                  are what traders are willing to sell for. You may buy contracts from them
                  immediately or place an offer to buy for less.
                </p>
              </div>

              <div>
                <div className="font-extrabold text-[#00875F] dark:text-[#2EE6A6]">Bid prices</div>
                <p>
                  are what traders are willing to buy for. You may sell contracts to them
                  immediately or place an offer to sell for more.
                </p>
              </div>

              <div>
                <div className="font-extrabold text-[var(--text)]">Contracts available</div>
                <p>
                  at each price are listed beside it. A higher number means it is easier to buy or
                  sell without moving the price.
                </p>
              </div>

              {/* Crisp visual example card */}
              <div className="rounded-[12px] border border-[var(--line)] bg-[var(--bg)]/70 p-3.5 text-xs tabular-nums">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between rounded-[6px] bg-[#EF4444]/15 px-3 py-1.5">
                    <span className="font-extrabold text-[#D92D20] dark:text-[#F87171]">53 RWF</span>
                    <span className="text-[var(--text)]">2,000</span>
                    <span className="rounded bg-[#D92D20] px-1.5 py-0.5 text-[10px] font-bold text-white">
                      Ask
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-[6px] bg-[#EF4444]/10 px-3 py-1.5">
                    <span className="font-extrabold text-[#D92D20] dark:text-[#F87171]">52 RWF</span>
                    <span className="text-[var(--text)]">1,000</span>
                    <span className="rounded bg-[#D92D20]/80 px-1.5 py-0.5 text-[10px] font-bold text-white">
                      Ask
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-[6px] bg-[#00A870]/15 px-3 py-1.5">
                    <span className="font-extrabold text-[#00875F] dark:text-[#2EE6A6]">49 RWF</span>
                    <span className="text-[var(--text)]">1,500</span>
                    <span className="rounded bg-[#00875F] px-1.5 py-0.5 text-[10px] font-bold text-white">
                      Bid
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
