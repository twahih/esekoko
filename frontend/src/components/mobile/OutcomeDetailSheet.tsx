import React, { useEffect, useMemo, useState } from 'react';
import { Ban, ChevronDown } from 'lucide-react';
import { PAYOUT } from '../../shared/stateSelectors';
import {
  formatKigaliDate,
  formatKigaliTime,
  formatMoney,
  formatNumber,
  formatPrice,
  formatVolumeContracts,
  translate,
  type Locale,
} from '../../i18n';
import type { ExchangeState, Market, PricePoint, Side } from '../../types';
import { getMarketPrices } from '../../utils/marketPricing';
import { filterHistoryByTimeframe, type ChartTimeframe } from '../StepLineChart';
import { UnifiedMarketChart } from '../market/UnifiedMarketChart';
import { MobileBottomSheet } from './MobileBottomSheet';

export type OutcomeSheetTab = 'rules' | 'book' | 'chart';

export interface OutcomeDetailSheetProps {
  open: boolean;
  onClose: () => void;
  /** Pass state+market for standard marketplace detail, or override fields directly for NBA fixtures */
  state?: ExchangeState;
  market?: Market | null;
  outcomeTitle?: string;
  subtitle?: string;
  source?: string;
  rulesText?: string;
  resolvesYesLine?: string;
  settlementNote?: string;
  closesAt?: number;
  volumeContracts?: number;
  book?: { yes: Array<[number, number]>; no: Array<[number, number]> };
  history?: PricePoint[];
  yesProb?: number | null;
  yesAsk?: number | null;
  noAsk?: number | null;
  yesBid?: number | null;
  noBid?: number | null;
  lastTradedPrice?: number | null;
  isLive?: boolean;
  locale: Locale;
  initialTab?: OutcomeSheetTab;
  zIndexClass?: string;
  onTrade: (side: Side, action?: 'buy' | 'sell', limitPrice?: number) => void;
  onOpenHelp?: () => void;
  onReadFullRules?: () => void;
}

const SHEET_TIMEFRAMES: readonly ChartTimeframe[] = ['1H', '3H', '6H', '1D', '1W', '1M', 'ALL'];

/**
 * Kalshi-parity mobile bottom sheet for any market/matchup outcome.
 * Supports underline tabs: RULES | ORDER BOOK | CHART
 * - ORDER BOOK: YES/NO segmented pill toggle, Bid/Ask | Shares | Total ladder with depth bars,
 *   Last traded divider with RWF/Shares total toggle, pinned Buy/Sell dual pills.
 * - RULES: Collapsible insider-trading banner, bold Resolves Yes / Outcome verified copy,
 *   pinned Help center | Read full rules dual pills.
 * - CHART: Single-outcome probability step chart with timeframe pills.
 */
export const OutcomeDetailSheet: React.FC<OutcomeDetailSheetProps> = ({
  open,
  onClose,
  state,
  market,
  outcomeTitle,
  subtitle,
  source,
  rulesText,
  resolvesYesLine,
  settlementNote,
  closesAt,
  volumeContracts,
  book: propBook,
  history: propHistory,
  yesProb: propYesProb,
  yesAsk: propYesAsk,
  noAsk: propNoAsk,
  yesBid: propYesBid,
  noBid: propNoBid,
  lastTradedPrice: propLastTraded,
  isLive = false,
  locale,
  initialTab = 'book',
  zIndexClass = 'z-[65]',
  onTrade,
  onOpenHelp,
  onReadFullRules,
}) => {
  const [tab, setTab] = useState<OutcomeSheetTab>(initialTab);
  const [bookSide, setBookSide] = useState<Side>('yes');
  const [showCurrencyTotal, setShowCurrencyTotal] = useState(true);
  const [insiderOpen, setInsiderOpen] = useState(false);
  const [timeframe, setTimeframe] = useState<ChartTimeframe>('ALL');

  useEffect(() => {
    if (open) {
      setTab(initialTab);
    }
  }, [open, initialTab]);

  const resolvedTitle =
    outcomeTitle ?? market?.shortLabel?.[locale] ?? market?.title[locale] ?? '';
  const resolvedSource = source ?? market?.source ?? 'Official source';
  const resolvedVolume = volumeContracts ?? market?.volumeContracts ?? 0;
  const resolvedRules = rulesText ?? market?.rules[locale] ?? '';
  const resolvedClosesAt = closesAt ?? market?.closesAt;
  const resolvedHistory = propHistory ?? market?.history ?? [];

  const computedBook = useMemo(() => {
    if (propBook) return propBook;
    if (!market || !state) {
      return { yes: [] as Array<[number, number]>, no: [] as Array<[number, number]> };
    }
    const resting = state.orders.filter((o) => o.marketId === market.id && o.remaining > 0);
    const yesMap = new Map<number, number>();
    const noMap = new Map<number, number>();
    for (const o of resting) {
      if (o.side === 'yes') {
        yesMap.set(o.price, (yesMap.get(o.price) ?? 0) + o.remaining);
      } else {
        noMap.set(o.price, (noMap.get(o.price) ?? 0) + o.remaining);
      }
    }
    return {
      yes: Array.from(yesMap.entries()).sort((a, b) => b[0] - a[0]),
      no: Array.from(noMap.entries()).sort((a, b) => b[0] - a[0]),
    };
  }, [propBook, market, state]);

  const derivedPrices = useMemo(() => {
    if (market && state) {
      return getMarketPrices(state, market, undefined, {
        bestYesBid: computedBook.yes[0]?.[0] ?? null,
        bestNoBid: computedBook.no[0]?.[0] ?? null,
      });
    }
    return null;
  }, [market, state, computedBook]);

  const yesBid = propYesBid !== undefined ? propYesBid : (computedBook.yes[0]?.[0] ?? derivedPrices?.bestYesBid ?? null);
  const noBid = propNoBid !== undefined ? propNoBid : (computedBook.no[0]?.[0] ?? derivedPrices?.bestNoBid ?? null);
  const yesAsk =
    propYesAsk !== undefined
      ? propYesAsk
      : noBid !== null
        ? Math.max(1, Math.min(99, PAYOUT - noBid))
        : (derivedPrices?.bestYesAsk ?? null);
  const noAsk =
    propNoAsk !== undefined
      ? propNoAsk
      : yesBid !== null
        ? Math.max(1, Math.min(99, PAYOUT - yesBid))
        : (derivedPrices?.bestNoAsk ?? null);
  const chancePct =
    propYesProb !== undefined
      ? propYesProb
      : (derivedPrices?.chancePct ?? null);
  const lastPrice =
    propLastTraded !== undefined
      ? propLastTraded
      : (market?.lastYesPrice ?? chancePct);

  // Build Kalshi-aligned vertical depth ladder for the selected side (YES or NO)
  const { asks, bids, maxCumul } = useMemo(() => {
    const bidSource = bookSide === 'yes' ? computedBook.yes : computedBook.no;
    const askOppositeSource = bookSide === 'yes' ? computedBook.no : computedBook.yes;

    const rawAsks = askOppositeSource
      .map(([oppBid, qty]) => ({
        price: Math.max(1, Math.min(99, PAYOUT - oppBid)),
        qty,
      }))
      .sort((a, b) => a.price - b.price);

    let askCumShares = 0;
    let askCumRwf = 0;
    const asksWithTotals = rawAsks
      .map((row) => {
        askCumShares += row.qty;
        askCumRwf += row.qty * row.price;
        return { ...row, cumShares: askCumShares, cumRwf: askCumRwf };
      })
      .reverse()
      .slice(-8);

    const rawBids = bidSource
      .map(([price, qty]) => ({ price, qty }))
      .sort((a, b) => b.price - a.price);

    let bidCumShares = 0;
    let bidCumRwf = 0;
    const bidsWithTotals = rawBids
      .map((row) => {
        bidCumShares += row.qty;
        bidCumRwf += row.qty * row.price;
        return { ...row, cumShares: bidCumShares, cumRwf: bidCumRwf };
      })
      .slice(0, 8);

    const peak = Math.max(
      1,
      ...asksWithTotals.map((r) => (showCurrencyTotal ? r.cumRwf : r.cumShares)),
      ...bidsWithTotals.map((r) => (showCurrencyTotal ? r.cumRwf : r.cumShares))
    );

    return { asks: asksWithTotals, bids: bidsWithTotals, maxCumul: peak };
  }, [bookSide, computedBook, showCurrencyTotal]);

  const chartSeriesPoints = useMemo(
    () =>
      filterHistoryByTimeframe(resolvedHistory, timeframe, {
        currentPrice: chancePct,
      }),
    [resolvedHistory, timeframe, chancePct]
  );

  if (!resolvedTitle && !market) return null;

  const yesWord = translate(locale, 'answer.yes');
  const noWord = translate(locale, 'answer.no');
  const activeBuyPrice = bookSide === 'yes' ? yesAsk : noAsk;
  const activeSellPrice = bookSide === 'yes' ? yesBid : noBid;
  const activeLastPrice =
    lastPrice !== null && lastPrice !== undefined
      ? bookSide === 'yes'
        ? lastPrice
        : Math.max(1, Math.min(99, PAYOUT - lastPrice))
      : null;

  const footer =
    tab === 'rules' ? (
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => {
            onClose();
            onOpenHelp?.();
          }}
          className="flex h-12 items-center justify-center rounded-full border border-[var(--line)] bg-transparent px-4 text-sm font-bold text-[var(--text)] transition-colors active:bg-[var(--field)]"
        >
          {locale === 'fr' ? "Centre d'aide" : locale === 'rw' ? 'Ubufasha' : 'Help center'}
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            onReadFullRules?.();
          }}
          className="flex h-12 items-center justify-center rounded-full border border-[var(--line)] bg-transparent px-4 text-sm font-bold text-[var(--text)] transition-colors active:bg-[var(--field)]"
        >
          {locale === 'fr' ? 'Règles complètes' : locale === 'rw' ? 'Amategeko yose' : 'Read full rules'}
        </button>
      </div>
    ) : (
      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => {
            onClose();
            onTrade(bookSide, 'buy', activeBuyPrice ?? undefined);
          }}
          className="flex h-12 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface-subtle)] px-4 text-sm font-extrabold tabular-nums text-[var(--text)] transition-transform active:scale-95"
        >
          <span>
            {locale === 'fr' ? 'Acheter' : locale === 'rw' ? 'Gura' : 'Buy'}{' '}
            {activeBuyPrice !== null ? formatPrice(activeBuyPrice, locale) : '—'}
          </span>
        </button>
        <button
          type="button"
          onClick={() => {
            onClose();
            onTrade(bookSide, 'sell', activeSellPrice ?? undefined);
          }}
          className="flex h-12 items-center justify-center rounded-full border border-[var(--line)] bg-transparent px-4 text-sm font-extrabold tabular-nums text-[var(--muted)] transition-transform active:scale-95"
        >
          <span>
            {locale === 'fr' ? 'Vendre' : locale === 'rw' ? 'Gurisha' : 'Sell'}{' '}
            {activeSellPrice !== null ? formatPrice(activeSellPrice, locale) : '—'}
          </span>
        </button>
      </div>
    );

  return (
    <MobileBottomSheet
      open={open}
      onClose={onClose}
      title={resolvedTitle}
      subtitle={subtitle}
      snap={tab === 'rules' ? 'half' : 'full'}
      expandable
      zIndexClass={zIndexClass}
      footer={footer}
      bodyClassName="px-4 py-2"
      testId="outcome-detail-sheet"
    >
      {/* Underline tabs: RULES | ORDER BOOK | CHART */}
      <div className="-mx-4 mb-4 flex border-b border-[var(--line)] px-4">
        {(
          [
            ['rules', locale === 'fr' ? 'RÈGLES' : locale === 'rw' ? 'AMATEGEKO' : 'RULES'],
            ['book', locale === 'fr' ? 'CARNET' : locale === 'rw' ? 'URUTONDE' : 'ORDER BOOK'],
            ['chart', locale === 'fr' ? 'GRAPHIQUE' : locale === 'rw' ? 'IMBONERAHAMWE' : 'CHART'],
          ] as const
        ).map(([id, label]) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`relative mr-6 min-h-[44px] pb-2 pt-1 text-[11px] font-extrabold uppercase tracking-[0.06em] transition-colors ${
                active ? 'text-[var(--text)]' : 'text-[var(--muted)]'
              }`}
            >
              <span>{label}</span>
              {active && (
                <span className="absolute bottom-0 left-0 right-0 h-[2px] rounded-full bg-[var(--text)]" />
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: ORDER BOOK (Kalshi mobile vertical depth ladder) */}
      {tab === 'book' && (
        <div className="space-y-3">
          {/* Segmented pill toggle: YES XX RWF | NO YY RWF */}
          <div className="grid grid-cols-2 rounded-full bg-[var(--field)] p-1">
            <button
              type="button"
              onClick={() => setBookSide('yes')}
              className={`flex h-10 items-center justify-center rounded-full text-xs font-extrabold uppercase tracking-[0.03em] tabular-nums transition-all ${
                bookSide === 'yes'
                  ? 'bg-[#00C885] text-[#051B12] shadow-sm'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {yesWord} {yesAsk !== null ? formatPrice(yesAsk, locale) : '—'}
            </button>
            <button
              type="button"
              onClick={() => setBookSide('no')}
              className={`flex h-10 items-center justify-center rounded-full text-xs font-extrabold uppercase tracking-[0.03em] tabular-nums transition-all ${
                bookSide === 'no'
                  ? 'bg-[#D92D20] text-white shadow-sm'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {noWord} {noAsk !== null ? formatPrice(noAsk, locale) : '—'}
            </button>
          </div>

          {/* 3-Column Header: Bid / Ask | Shares | Total */}
          <div className="grid grid-cols-3 border-b border-[var(--line)]/50 px-1 pb-2 text-[11px] font-semibold text-[var(--muted)]">
            <span className="text-left">Bid / Ask</span>
            <span className="text-right">Shares</span>
            <span className="text-right">{showCurrencyTotal ? 'Total' : 'Cumul.'}</span>
          </div>

          {asks.length === 0 && bids.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--muted)]">
              {translate(locale, 'book.empty')}
            </div>
          ) : (
            <div className="space-y-0.5 tabular-nums">
              {/* Ask depth rows (red left-edge bars) */}
              {asks.map((row) => {
                const val = showCurrencyTotal ? row.cumRwf : row.cumShares;
                const barPct = Math.min(100, Math.round((val / maxCumul) * 100));
                return (
                  <button
                    key={`ask-${row.price}`}
                    type="button"
                    onClick={() => {
                      onClose();
                      onTrade(bookSide, 'buy', row.price);
                    }}
                    className="relative grid h-10 w-full grid-cols-3 items-center overflow-hidden rounded-[4px] px-1 text-[13px] transition-colors active:bg-[var(--field)]/60"
                  >
                    <span
                      className="pointer-events-none absolute inset-y-0 left-0 bg-[#EF4444]/18"
                      style={{ width: `${barPct}%` }}
                    />
                    <span className="relative text-left font-bold text-[#EF4444]">
                      {formatPrice(row.price, locale)}
                    </span>
                    <span className="relative text-right font-semibold text-[var(--text)]">
                      {formatNumber(row.qty, locale)}
                    </span>
                    <span className="relative text-right font-medium text-[var(--text)]/90">
                      {showCurrencyTotal
                        ? formatMoney(row.cumRwf, locale)
                        : formatNumber(row.cumShares, locale)}
                    </span>
                  </button>
                );
              })}

              {/* Last traded divider with unit toggle button */}
              <div className="my-2 flex items-center justify-between gap-2 border-y border-[var(--line)]/60 py-2">
                <span className="text-xs font-semibold text-[var(--muted)]">
                  Last traded {bookSide === 'yes' ? yesWord : noWord}{' '}
                  {activeLastPrice !== null ? formatPrice(activeLastPrice, locale) : '—'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowCurrencyTotal((v) => !v)}
                  aria-label="Toggle RWF or contract totals"
                  className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--field)] text-[11px] font-extrabold text-[var(--text)]"
                >
                  {showCurrencyTotal ? '₣' : '#'}
                </button>
              </div>

              {/* Bid depth rows (green left-edge bars) */}
              {bids.map((row) => {
                const val = showCurrencyTotal ? row.cumRwf : row.cumShares;
                const barPct = Math.min(100, Math.round((val / maxCumul) * 100));
                return (
                  <button
                    key={`bid-${row.price}`}
                    type="button"
                    onClick={() => {
                      onClose();
                      onTrade(bookSide, 'sell', row.price);
                    }}
                    className="relative grid h-10 w-full grid-cols-3 items-center overflow-hidden rounded-[4px] px-1 text-[13px] transition-colors active:bg-[var(--field)]/60"
                  >
                    <span
                      className="pointer-events-none absolute inset-y-0 left-0 bg-[#00C885]/18"
                      style={{ width: `${barPct}%` }}
                    />
                    <span className="relative text-left font-bold text-[#00A870] dark:text-[#2EE6A6]">
                      {formatPrice(row.price, locale)}
                    </span>
                    <span className="relative text-right font-semibold text-[var(--text)]">
                      {formatNumber(row.qty, locale)}
                    </span>
                    <span className="relative text-right font-medium text-[var(--text)]/90">
                      {showCurrencyTotal
                        ? formatMoney(row.cumRwf, locale)
                        : formatNumber(row.cumShares, locale)}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: RULES (Kalshi mobile rules sheet layout) */}
      {tab === 'rules' && (
        <div className="space-y-4 pb-2 text-[14px] leading-relaxed text-[var(--text)]">
          {/* Collapsible Insider trading notice */}
          <div className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface-subtle)]">
            <button
              type="button"
              aria-expanded={insiderOpen}
              onClick={() => setInsiderOpen((v) => !v)}
              className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left text-[13px] font-bold text-[var(--text)]"
            >
              <span className="inline-flex items-center gap-2.5">
                <Ban className="h-4 w-4 shrink-0 text-[var(--muted)]" />
                <span>
                  {locale === 'fr'
                    ? "Le délit d'initié est interdit"
                    : locale === 'rw'
                      ? 'Gucuruza ukoresheje amakuru y’ibanga birabujijwe'
                      : 'Insider trading is prohibited'}
                </span>
              </span>
              <ChevronDown
                className={`h-4 w-4 shrink-0 text-[var(--muted)] transition-transform ${
                  insiderOpen ? 'rotate-180' : ''
                }`}
              />
            </button>
            {insiderOpen && (
              <div className="border-t border-[var(--line)]/60 px-4 pb-3.5 pt-2.5 text-xs leading-relaxed text-[var(--muted)]">
                Participants with material non-public information (officials, athletes, league staff, or data stewards) are prohibited from trading this contract.
              </div>
            )}
          </div>

          <p className="text-[14px] leading-relaxed text-[var(--text)]">
            <strong className="font-extrabold">
              {locale === 'fr' ? 'Résout Oui si ' : locale === 'rw' ? 'Yego itsinda niba ' : 'Resolves Yes if '}
            </strong>
            {resolvesYesLine
              ? resolvesYesLine
              : resolvedRules || `${resolvedTitle} occurs under the published contract specification.`}
          </p>

          <p className="text-[14px] leading-relaxed text-[var(--text)]">
            <strong className="font-extrabold">
              {locale === 'fr' ? 'Résultat vérifié via ' : locale === 'rw' ? 'Byemezwa na ' : 'Outcome verified from '}
            </strong>
            <span className="border-b border-dotted border-[var(--muted)] font-semibold">
              {resolvedSource}
            </span>
            .
          </p>

          <p className="text-[13px] leading-relaxed text-[var(--muted)]">
            {settlementNote ??
              (resolvedClosesAt
                ? `Scheduled close: ${formatKigaliDate(resolvedClosesAt, locale)} · ${formatKigaliTime(resolvedClosesAt)} CAT. Delayed events follow the 48-hour void policy.`
                : 'Each winning contract settles at RWF 100. Delayed events follow the 48-hour void policy.')}
          </p>
        </div>
      )}

      {/* TAB 3: CHART */}
      {tab === 'chart' && (
        <div className="space-y-2">
          <div className="text-2xl font-extrabold tabular-nums text-[var(--yes)]">
            {yesWord}{' '}
            {yesAsk !== null ? formatPrice(yesAsk, locale) : chancePct !== null ? `${chancePct}%` : '—'}
          </div>
          <UnifiedMarketChart
            series={[
              {
                id: market?.id ?? resolvedTitle,
                label: yesWord,
                color: 'var(--yes)',
                points: chartSeriesPoints,
              },
            ]}
            legendItems={[
              {
                id: market?.id ?? resolvedTitle,
                label: yesWord,
                value: chancePct,
                color: 'var(--yes)',
              },
            ]}
            locale={locale}
            timeframe={timeframe}
            timeframes={SHEET_TIMEFRAMES}
            onChangeTimeframe={setTimeframe}
            volumeContent={
              <span className="tabular-nums text-[var(--muted)]">
                {formatVolumeContracts(resolvedVolume, locale)}
              </span>
            }
            height={210}
          />
        </div>
      )}
    </MobileBottomSheet>
  );
};
