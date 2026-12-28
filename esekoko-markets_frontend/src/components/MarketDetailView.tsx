import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  BellPlus,
  ChevronDown,
  Clock,
  Share2,
  ShieldCheck,
  Star,
} from 'lucide-react';
import {
  getBestAsk,
  getOrderBook,
  getPosition,
  PAYOUT,
} from '../engine';
import {
  CATEGORY_LABELS,
  formatKigaliDate,
  formatKigaliTime,
  formatNumber,
  translate,
  type Locale,
} from '../i18n';
import type { ExchangeServices } from '../api/services';
import type { MarketGovernanceDetail } from '../api/contracts';
import type { ExchangeState, Market, MarketEvent, OrderResult, Side } from '../types';
import { BetTicket } from './BetTicket';
import { CategoryIcon } from './CategoryIcon';
import { StepLineChart, type ChartSeries } from './StepLineChart';

type Timeframe = '1D' | '1W' | '1M' | 'ALL';

interface MarketDetailViewProps {
  state: ExchangeState;
  services?: ExchangeServices;
  market: Market;
  event?: MarketEvent;
  locale: Locale;
  isWatched: boolean;
  activeAlertCount?: number;
  onToggleWatch: (marketId: string) => void;
  onOpenAlertModal?: (market: Market) => void;
  onShare: () => void;
  onSelectMarket: (marketId: string) => void;
  onOpenRelatedMarket: (market: Market) => void;
  onBack: () => void;
  onTrade: (result: OrderResult, side: Side, isCashout?: boolean) => void;
  onOpenMobileTicket: (market: Market, side: Side, mode?: 'buy' | 'cashout') => void;
  onNotify?: (msg: string) => void;
}

const LIFECYCLE_STEPS = [
  'market.state.open',
  'market.state.closed',
  'market.state.determined',
  'market.state.disputed',
  'market.state.settled',
] as const;

function formatMult(ask: number): string {
  if (ask <= 0) return '—';
  const m = PAYOUT / ask;
  return `${m >= 10 ? m.toFixed(1) : m.toFixed(2)}x`;
}

export const MarketDetailView: React.FC<MarketDetailViewProps> = ({
  state,
  services,
  market,
  event,
  locale,
  isWatched,
  activeAlertCount = 0,
  onToggleWatch,
  onOpenAlertModal,
  onShare,
  onSelectMarket,
  onOpenRelatedMarket,
  onBack,
  onTrade,
  onOpenMobileTicket,
  onNotify,
}) => {
  const [timeframe, setTimeframe] = useState<Timeframe>('ALL');
  const [ticketSide, setTicketSide] = useState<Side>('yes');
  const [prefillLimit, setPrefillLimit] = useState<{
    price: number;
    side: Side;
    seq: number;
  } | null>(null);
  const [activityTab, setActivityTab] = useState<'book' | 'trades'>('book');
  const [rulesOpen, setRulesOpen] = useState(true);
  const [timelineOpen, setTimelineOpen] = useState(false);
  const [governance, setGovernance] = useState<MarketGovernanceDetail | null>(null);
  const [disputeReason, setDisputeReason] = useState('');

  const isBackendMode = services?.core.kind === 'backend';

  React.useEffect(() => {
    if (!services || (!timelineOpen && !isBackendMode)) return;
    let active = true;
    void services.core.getMarketDetail(market.id).then((res) => {
      if (active && res.ok && res.data) setGovernance(res.data);
    });
    return () => {
      active = false;
    };
  }, [services, timelineOpen, isBackendMode, market.id]);

  const siblingMarkets = useMemo(() => {
    if (!event) return [];
    return event.marketIds
      .map((id) => state.markets.find((m) => m.id === id))
      .filter((m): m is Market => Boolean(m));
  }, [event, state.markets]);

  const relatedMarkets = useMemo(
    () =>
      state.markets
        .filter((m) => m.id !== market.id && (!event || m.eventId !== event.id))
        .sort((a, b) => {
          const sameCatA = a.category === market.category ? 0 : 1;
          const sameCatB = b.category === market.category ? 0 : 1;
          if (sameCatA !== sameCatB) return sameCatA - sameCatB;
          return b.volumeContracts - a.volumeContracts;
        })
        .slice(0, 4),
    [state.markets, market.id, market.category, event]
  );

  const filterHistory = (points: Market['history']) => {
    if (timeframe === 'ALL' || points.length <= 2) return points;
    const now = points[points.length - 1].ts;
    const windowMs =
      timeframe === '1D'
        ? 24 * 3600_000
        : timeframe === '1W'
          ? 7 * 24 * 3600_000
          : 30 * 24 * 3600_000;
    const filtered = points.filter((p) => p.ts >= now - windowMs);
    return filtered.length >= 2 ? filtered : points.slice(-6);
  };

  const activeHistory =
    isBackendMode && governance?.marketId === market.id && governance.history && governance.history.length > 0
      ? governance.history
      : market.history;

  const chartSeries: ChartSeries[] = useMemo(() => {
    if (event && siblingMarkets.length > 0) {
      return siblingMarkets.map((m, idx) => ({
        id: m.id,
        label: m.shortLabel ? m.shortLabel[locale] : m.title[locale],
        color:
          m.seriesColor ??
          (idx === 0 ? 'var(--series-1)' : idx === 1 ? 'var(--series-2)' : 'var(--series-3)'),
        points: filterHistory(m.id === market.id ? activeHistory : m.history),
      }));
    }
    return [
      {
        id: market.id,
        label: translate(locale, 'answer.yes'),
        color: 'var(--yes)',
        points: filterHistory(activeHistory),
      },
    ];
  }, [event, siblingMarkets, market, activeHistory, timeframe, locale]);

  const book = useMemo(() => {
    if (isBackendMode && governance?.marketId === market.id && governance.book) {
      return governance.book;
    }
    return getOrderBook(state, market.id);
  }, [isBackendMode, governance, state, market.id]);
  const maxBookDepth = useMemo(() => {
    const all = [...book.yes, ...book.no].map(([, q]) => q);
    return Math.max(1, ...all);
  }, [book]);

  const bestYesBid = book.yes[0]?.[0] ?? null;
  const bestNoBid = book.no[0]?.[0] ?? null;
  const yesAsk =
    isBackendMode && bestNoBid !== null
      ? Math.max(1, Math.min(99, 100 - bestNoBid))
      : getBestAsk(state, market.id, 'yes');
  const noAsk =
    isBackendMode && bestYesBid !== null
      ? Math.max(1, Math.min(99, 100 - bestYesBid))
      : getBestAsk(state, market.id, 'no');
  const spread = bestYesBid !== null ? Math.max(0, yesAsk - bestYesBid) : null;

  const recentTrades = useMemo(
    () => state.trades.filter((t) => t.marketId === market.id).slice(0, 12),
    [state.trades, market.id]
  );

  const pos = getPosition(state, market.id);
  const firstPoint = chartSeries[0]?.points[0]?.yes ?? market.lastYesPrice;
  const delta = market.lastYesPrice - firstPoint;

  const catKey = CATEGORY_LABELS[market.category] ?? 'category.all';
  const activeStepIdx =
    market.status === 'open'
      ? 0
      : market.status === 'closed'
        ? 1
        : market.status === 'determined'
          ? 2
          : market.status === 'disputed'
            ? 3
            : 4;

  const yesWord = translate(locale, 'answer.yes');
  const noWord = translate(locale, 'answer.no');
  const outcomeRows = event && siblingMarkets.length > 0 ? siblingMarkets : [market];

  const handleBookClick = (side: Side, price: number) => {
    setTicketSide(side);
    setPrefillLimit({ side, price, seq: Date.now() });
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="pb-36 lg:pb-12"
    >
      {/* Back button */}
      <button
        type="button"
        onClick={onBack}
        className="mb-3 inline-flex min-h-[36px] items-center gap-1.5 text-xs font-bold text-[var(--muted)] transition-colors hover:text-[var(--text)]"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>{translate(locale, 'nav.back')}</span>
      </button>

      {/* Desktop 2-column split matching Kalshi Market Detail */}
      <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
        {/* LEFT COLUMN */}
        <div className="min-w-0 space-y-6">
          {/* Header with icon tile, title, share & star */}
          <div className="flex items-start justify-between gap-4">
            <div className="flex min-w-0 items-start gap-3.5">
              <CategoryIcon category={market.category} size="lg" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-[var(--muted)]">
                  <span>{translate(locale, catKey)}</span>
                  <span aria-hidden="true">·</span>
                  <span>{market.source}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {translate(locale, 'market.closes', {
                      date: formatKigaliDate(market.closesAt, locale),
                    })}
                  </span>
                </div>
                <h1 className="heading-tight mt-1 text-2xl leading-tight text-[var(--text)] sm:text-[30px]">
                  {event ? event.title[locale] : market.title[locale]}
                </h1>
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              {onOpenAlertModal && (
                <button
                  type="button"
                  onClick={() => onOpenAlertModal(market)}
                  aria-label={translate(locale, 'alerts.setAlert')}
                  title={translate(locale, 'alerts.setAlert')}
                  className={`relative flex h-9 w-9 items-center justify-center rounded-[8px] border border-[var(--line)] transition-colors hover:bg-[var(--field)] ${
                    activeAlertCount > 0
                      ? 'text-[var(--primary)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <BellPlus className="h-4 w-4" />
                  {activeAlertCount > 0 && (
                    <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--primary)] px-1 text-[10px] font-bold tabular-nums text-[var(--on-primary)]">
                      {activeAlertCount}
                    </span>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={onShare}
                aria-label="Share market"
                className="flex h-9 w-9 items-center justify-center rounded-[8px] border border-[var(--line)] text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)]"
              >
                <Share2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => onToggleWatch(market.id)}
                aria-label={isWatched ? translate(locale, 'kalshi.unwatch') : translate(locale, 'kalshi.watch')}
                className={`flex h-9 w-9 items-center justify-center rounded-[8px] border border-[var(--line)] transition-colors hover:bg-[var(--field)] ${
                  isWatched ? 'text-[var(--primary)]' : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                <Star className="h-4 w-4" fill={isWatched ? 'currentColor' : 'none'} />
              </button>
            </div>
          </div>

          {/* Headline Odds + Chart Legend */}
          <div>
            <div className="mb-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="heading-tight text-[36px] leading-none tabular-nums text-[var(--text)]">
                {market.lastYesPrice}%
              </span>
              <span className="text-sm font-bold text-[var(--yes)]">
                {event && market.shortLabel ? `${market.shortLabel[locale]} · ` : ''}
                {yesWord}
              </span>
              {delta !== 0 && (
                <span
                  className={`text-xs font-extrabold tabular-nums ${
                    delta > 0 ? 'text-[var(--yes)]' : 'text-[var(--no)]'
                  }`}
                >
                  {delta > 0 ? `▲ ${delta}` : `▼ ${Math.abs(delta)}`} pts
                </span>
              )}
              <span className="ml-auto text-xs font-medium tabular-nums text-[var(--muted)]">
                {formatNumber(market.volumeContracts, locale)} {translate(locale, 'kalshi.volShort')}
              </span>
            </div>

            {event && siblingMarkets.length > 0 && (
              <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1">
                {chartSeries.map((s) => {
                  const lastVal = s.points[s.points.length - 1]?.yes ?? 50;
                  return (
                    <div key={s.id} className="flex items-center gap-1.5 text-xs">
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: s.color }}
                      />
                      <span className="text-[var(--muted)]">{s.label}</span>
                      <span className="font-extrabold tabular-nums text-[var(--text)]">
                        {lastVal}%
                      </span>
                    </div>
                  );
                })}
              </div>
            )}

            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-5">
              <StepLineChart
                series={chartSeries}
                height={240}
                locale={locale}
                activeSeriesId={event ? market.id : undefined}
              />
              <div className="mt-3 flex items-center justify-between border-t border-[var(--line)] pt-3">
                <span className="text-xs font-medium tabular-nums text-[var(--muted)]">
                  {translate(locale, 'chart.chance')}
                </span>
                <div className="flex items-center gap-1">
                  {(['1D', '1W', '1M', 'ALL'] as Timeframe[]).map((tf) => (
                    <button
                      key={tf}
                      type="button"
                      onClick={() => setTimeframe(tf)}
                      className={`rounded-[6px] px-2.5 py-1 text-xs font-bold transition-colors ${
                        timeframe === tf
                          ? 'bg-[var(--field)] text-[var(--text)]'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {tf}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Outcome Rows Table (Kalshi style with chance %, delta, multiplier, Yes/No buttons) */}
          <div className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
            <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-2.5 text-[11px] font-bold text-[var(--muted)]">
              <span>{event ? event.description[locale] : translate(locale, 'kalshi.outcome')}</span>
              <span className="hidden sm:inline">{translate(locale, 'kalshi.odds')}</span>
            </div>
            <div className="divide-y divide-[var(--line)]">
              {outcomeRows.map((m, idx) => {
                const active = m.id === market.id;
                const yAsk = getBestAsk(state, m.id, 'yes');
                const nAsk = getBestAsk(state, m.id, 'no');
                const mDelta = m.lastYesPrice - (m.history[0]?.yes ?? m.lastYesPrice);
                const dotColor = event
                  ? m.seriesColor ??
                    (idx === 0
                      ? 'var(--series-1)'
                      : idx === 1
                        ? 'var(--series-2)'
                        : 'var(--series-3)')
                  : 'var(--yes)';
                return (
                  <div
                    key={m.id}
                    onClick={() => onSelectMarket(m.id)}
                    className={`flex cursor-pointer flex-wrap items-center justify-between gap-3 px-4 py-3.5 transition-colors sm:flex-nowrap ${
                      active ? 'bg-[var(--field)]/55' : 'hover:bg-[var(--field)]/35'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: dotColor }}
                        />
                        <span className="truncate text-sm font-bold text-[var(--text)]">
                          {event && m.shortLabel ? m.shortLabel[locale] : m.title[locale]}
                        </span>
                      </div>
                      <div className="mt-1.5 h-[3px] w-full max-w-[220px] overflow-hidden rounded-full bg-[var(--field)]">
                        <div
                          className="h-full rounded-full"
                          style={{
                            width: `${Math.max(3, m.lastYesPrice)}%`,
                            backgroundColor: dotColor,
                          }}
                        />
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-3">
                      <div className="text-right tabular-nums">
                        <div className="heading-tight text-lg leading-none text-[var(--text)]">
                          {m.lastYesPrice}%
                        </div>
                        {mDelta !== 0 && (
                          <div
                            className={`mt-0.5 text-[10px] font-bold ${
                              mDelta > 0 ? 'text-[var(--yes)]' : 'text-[var(--no)]'
                            }`}
                          >
                            {mDelta > 0 ? `▲ ${mDelta}` : `▼ ${Math.abs(mDelta)}`}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectMarket(m.id);
                            setTicketSide('yes');
                            if (window.innerWidth < 1024) onOpenMobileTicket(m, 'yes', 'buy');
                          }}
                          className="flex h-9 min-w-[82px] items-center justify-center gap-1 rounded-[8px] bg-[var(--yes-bg)] px-2.5 text-xs font-bold tabular-nums text-[var(--yes)] transition-colors hover:bg-[var(--yes-bg-hover)] whitespace-nowrap"
                        >
                          <span>{yesWord}</span>
                          <span>{yAsk}</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectMarket(m.id);
                            setTicketSide('no');
                            if (window.innerWidth < 1024) onOpenMobileTicket(m, 'no', 'buy');
                          }}
                          className="flex h-9 min-w-[82px] items-center justify-center gap-1 rounded-[8px] bg-[var(--no-bg)] px-2.5 text-xs font-bold tabular-nums text-[var(--no)] transition-colors hover:bg-[var(--no-bg-hover)] whitespace-nowrap"
                        >
                          <span>{noWord}</span>
                          <span>{nAsk}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* User holding banner (if any) */}
          {(pos.yes > 0 || pos.no > 0) && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface-subtle)] px-4 py-3.5">
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <span className="font-medium text-[var(--muted)]">
                  {translate(locale, 'trade.holding')}:
                </span>
                {pos.yes > 0 && (
                  <span className="font-bold tabular-nums text-[var(--yes)]">
                    {formatNumber(pos.yes, locale)} {yesWord}
                  </span>
                )}
                {pos.no > 0 && (
                  <span className="font-bold tabular-nums text-[var(--no)]">
                    {formatNumber(pos.no, locale)} {noWord}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() =>
                  onOpenMobileTicket(market, pos.yes > 0 ? 'yes' : 'no', 'cashout')
                }
                className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3.5 text-xs font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)]"
              >
                {translate(locale, 'trade.cashOut')}
              </button>
            </div>
          )}

          {/* Order Book & Recent Trades Tabs (real trading engine depth!) */}
          <section className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
            <div className="flex items-center justify-between border-b border-[var(--line)] px-4">
              <div className="flex items-center gap-5">
                <button
                  type="button"
                  onClick={() => setActivityTab('book')}
                  className={`relative py-3 text-xs font-extrabold transition-colors ${
                    activityTab === 'book'
                      ? 'text-[var(--text)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {translate(locale, 'trade.orderBook')}
                  {activityTab === 'book' && (
                    <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--text)]" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setActivityTab('trades')}
                  className={`relative py-3 text-xs font-extrabold transition-colors ${
                    activityTab === 'trades'
                      ? 'text-[var(--text)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {translate(locale, 'book.recentTrades')} ({recentTrades.length})
                  {activityTab === 'trades' && (
                    <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--text)]" />
                  )}
                </button>
              </div>
              {activityTab === 'book' && spread !== null && (
                <span className="text-[11px] font-medium tabular-nums text-[var(--muted)]">
                  {translate(locale, 'book.spread')}: {spread} RWF
                </span>
              )}
            </div>

            {activityTab === 'book' ? (
              <>
                <div className="grid grid-cols-1 divide-y divide-[var(--line)] sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                  {/* YES bids */}
                  <div>
                    <div className="grid grid-cols-3 border-b border-[var(--line)] px-4 py-2 text-[11px] font-bold text-[var(--muted)]">
                      <span>{yesWord} {translate(locale, 'book.bid')}</span>
                      <span className="text-center">{translate(locale, 'kalshi.paysOut')}</span>
                      <span className="text-right">{translate(locale, 'book.qty')}</span>
                    </div>
                    {book.yes.length === 0 ? (
                      <div className="px-4 py-6 text-center text-xs text-[var(--muted)]">
                        {translate(locale, 'book.empty')}
                      </div>
                    ) : (
                      <div className="divide-y divide-[var(--line)]/60">
                        {book.yes.map(([price, qty]) => {
                          const pct = Math.min(100, Math.round((qty / maxBookDepth) * 100));
                          return (
                            <button
                              key={price}
                              type="button"
                              onClick={() => handleBookClick('yes', price)}
                              title="Click to prefill limit order"
                              className="relative grid h-9 w-full grid-cols-3 items-center px-4 text-left text-xs transition-colors hover:bg-[var(--field)]/50"
                            >
                              <div
                                className="pointer-events-none absolute inset-y-0 right-0 bg-[var(--yes-bg)] opacity-75"
                                style={{ width: `${pct}%` }}
                              />
                              <span className="relative font-bold tabular-nums text-[var(--yes)]">
                                {price} RWF
                              </span>
                              <span className="relative text-center font-medium tabular-nums text-[var(--muted)]">
                                {formatMult(price)}
                              </span>
                              <span className="relative text-right font-medium tabular-nums text-[var(--text)]">
                                {qty}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* NO bids */}
                  <div>
                    <div className="grid grid-cols-3 border-b border-[var(--line)] px-4 py-2 text-[11px] font-bold text-[var(--muted)]">
                      <span>{noWord} {translate(locale, 'book.bid')}</span>
                      <span className="text-center">{translate(locale, 'kalshi.paysOut')}</span>
                      <span className="text-right">{translate(locale, 'book.qty')}</span>
                    </div>
                    {book.no.length === 0 ? (
                      <div className="px-4 py-6 text-center text-xs text-[var(--muted)]">
                        {translate(locale, 'book.empty')}
                      </div>
                    ) : (
                      <div className="divide-y divide-[var(--line)]/60">
                        {book.no.map(([price, qty]) => {
                          const pct = Math.min(100, Math.round((qty / maxBookDepth) * 100));
                          return (
                            <button
                              key={price}
                              type="button"
                              onClick={() => handleBookClick('no', price)}
                              title="Click to prefill limit order"
                              className="relative grid h-9 w-full grid-cols-3 items-center px-4 text-left text-xs transition-colors hover:bg-[var(--field)]/50"
                            >
                              <div
                                className="pointer-events-none absolute inset-y-0 right-0 bg-[var(--no-bg)] opacity-75"
                                style={{ width: `${pct}%` }}
                              />
                              <span className="relative font-bold tabular-nums text-[var(--no)]">
                                {price} RWF
                              </span>
                              <span className="relative text-center font-medium tabular-nums text-[var(--muted)]">
                                {formatMult(price)}
                              </span>
                              <span className="relative text-right font-medium tabular-nums text-[var(--text)]">
                                {qty}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
                {bestNoBid !== null && (
                  <div className="border-t border-[var(--line)] bg-[var(--surface-subtle)] px-4 py-2 text-[11px] text-[var(--muted)]">
                    {yesWord} + {noWord} = {PAYOUT} RWF · {translate(locale, 'wallet.feeNote')} ·{' '}
                    {translate(locale, 'kalshi.tapToPrefill')}
                  </div>
                )}
              </>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--line)] text-[11px] font-bold text-[var(--muted)]">
                      <th className="px-4 py-2">{translate(locale, 'book.time')}</th>
                      <th className="px-4 py-2">{translate(locale, 'book.side')}</th>
                      <th className="px-4 py-2 text-right">{translate(locale, 'book.price')}</th>
                      <th className="px-4 py-2 text-right">{translate(locale, 'book.qty')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--line)]/60">
                    {recentTrades.map((tr) => (
                      <tr key={tr.id} className="h-9">
                        <td className="px-4 tabular-nums text-[var(--muted)]">
                          {formatKigaliTime(tr.createdAt)}
                        </td>
                        <td
                          className={`px-4 font-bold ${
                            tr.takerSide === 'yes' ? 'text-[var(--yes)]' : 'text-[var(--no)]'
                          }`}
                        >
                          {tr.takerSide === 'yes' ? yesWord : noWord}
                        </td>
                        <td className="px-4 text-right font-bold tabular-nums text-[var(--text)]">
                          {tr.takerSide === 'yes' ? tr.yesPrice : PAYOUT - tr.yesPrice} RWF
                        </td>
                        <td className="px-4 text-right tabular-nums text-[var(--text)]">{tr.qty}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Kalshi-style Accordions: Market Rules & Timeline and Payout */}
          <div className="divide-y divide-[var(--line)] overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
            <div>
              <button
                type="button"
                onClick={() => setRulesOpen((o) => !o)}
                className="flex w-full items-center justify-between px-4 py-3.5 text-left"
              >
                <span className="flex items-center gap-2 text-sm font-extrabold text-[var(--text)]">
                  <ShieldCheck className="h-4 w-4 text-[var(--primary)]" />
                  <span>{translate(locale, 'market.rules')}</span>
                </span>
                <ChevronDown
                  className={`h-4 w-4 text-[var(--muted)] transition-transform ${
                    rulesOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
              <AnimatePresence initial={false}>
                {rulesOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.16 }}
                    className="overflow-hidden"
                  >
                    <div className="space-y-3 border-t border-[var(--line)]/60 px-4 pb-4 pt-3 text-sm">
                      <p className="leading-relaxed text-[var(--text)]">{market.rules[locale]}</p>
                      <p className="text-xs leading-relaxed text-[var(--muted)]">
                        {translate(locale, 'market.rulesAuthNote')}
                      </p>
                      <dl className="grid grid-cols-1 gap-3 border-t border-[var(--line)]/60 pt-3 text-xs sm:grid-cols-2">
                        <div>
                          <dt className="font-medium text-[var(--muted)]">
                            {translate(locale, 'market.source')}
                          </dt>
                          <dd className="mt-0.5 font-bold text-[var(--text)]">{market.source}</dd>
                        </div>
                        <div>
                          <dt className="font-medium text-[var(--muted)]">
                            {translate(locale, 'market.revisionPolicy')}
                          </dt>
                          <dd className="mt-0.5 text-[var(--text)]">{market.revisionPolicy}</dd>
                        </div>
                        <div className="sm:col-span-2">
                          <dt className="font-medium text-[var(--muted)]">
                            {translate(locale, 'market.cancelPolicy')}
                          </dt>
                          <dd className="mt-0.5 text-[var(--text)]">{market.cancellationPolicy}</dd>
                        </div>
                      </dl>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            <div>
              <button
                type="button"
                onClick={() => setTimelineOpen((o) => !o)}
                className="flex w-full items-center justify-between px-4 py-3.5 text-left"
              >
                <span className="flex items-center gap-2 text-sm font-extrabold text-[var(--text)]">
                  <Clock className="h-4 w-4 text-[var(--muted)]" />
                  <span>{translate(locale, 'kalshi.timelinePayout')}</span>
                </span>
                <ChevronDown
                  className={`h-4 w-4 text-[var(--muted)] transition-transform ${
                    timelineOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>
              <AnimatePresence initial={false}>
                {timelineOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.16 }}
                    className="overflow-hidden"
                  >
                    <div className="space-y-4 border-t border-[var(--line)]/60 px-4 pb-4 pt-3">
                      <div className="grid grid-cols-5 gap-2">
                        {LIFECYCLE_STEPS.map((key, idx) => {
                          const active = idx === activeStepIdx;
                          const done = idx < activeStepIdx;
                          return (
                            <div key={key} className="space-y-1.5">
                              <div
                                className={`h-1.5 rounded-full ${
                                  active || done ? 'bg-[var(--primary)]' : 'bg-[var(--line)]'
                                }`}
                              />
                              <div
                                className={`text-[11px] leading-tight ${
                                  active
                                    ? 'font-bold text-[var(--text)]'
                                    : 'font-medium text-[var(--muted)]'
                                }`}
                              >
                                {translate(locale, key)}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      <dl className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                        <div>
                          <dt className="font-medium text-[var(--muted)]">
                            {translate(locale, 'market.closes', {
                              date: formatKigaliDate(market.closesAt, locale),
                            })}
                          </dt>
                        </div>
                        <div>
                          <dt className="font-medium text-[var(--muted)]">
                            {translate(locale, 'market.determination')}
                          </dt>
                          <dd className="mt-0.5 font-bold text-[var(--text)]">
                            {formatKigaliDate(market.latestDeterminationAt, locale)}
                          </dd>
                        </div>
                      </dl>

                      {governance?.determination && (
                        <div className="space-y-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--field)]/50 p-3 text-xs">
                          <div className="font-bold text-[var(--text)]">
                            Determination ({governance.determination.outcome.toUpperCase()} ·{' '}
                            {governance.determination.status})
                          </div>
                          <div className="text-[var(--muted)]">
                            {governance.determination.observed_value}
                          </div>
                          {governance.determination.source_url && (
                            <div className="truncate text-[var(--primary)]">
                              {governance.determination.source_url}
                            </div>
                          )}
                        </div>
                      )}

                      {services &&
                        governance &&
                        (governance.status === 'determined' || governance.status === 'disputed') &&
                        (governance.canDispute === false ? (
                          <p className="pt-1 text-xs text-[var(--muted)]">
                            {governance.viewerDisputed
                              ? 'You have already filed a dispute for this market.'
                              : 'Only accounts that traded in this market can file a dispute during the dispute window.'}
                          </p>
                        ) : (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void services.core.fileDispute(market.id, disputeReason).then((res) => {
                                if (!res.ok) {
                                  onNotify?.(res.error ?? 'Could not file dispute');
                                  return;
                                }
                                setDisputeReason('');
                                onNotify?.('Dispute filed for review.');
                                void services.core.getMarketDetail(market.id).then((d) => {
                                  if (d.ok && d.data) setGovernance(d.data);
                                });
                              });
                            }}
                            className="flex gap-2 pt-1"
                          >
                            <input
                              type="text"
                              value={disputeReason}
                              onChange={(e) => setDisputeReason(e.target.value)}
                              placeholder="Dispute reason (min 10 chars)..."
                              className="h-9 flex-1 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs text-[var(--text)]"
                            />
                            <button
                              type="submit"
                              className="h-9 rounded-[8px] border border-[var(--line)] px-3 text-xs font-bold text-[var(--no-text)] hover:bg-[var(--field)]"
                            >
                              Dispute
                            </button>
                          </form>
                        ))}

                      {governance && governance.audit.length > 0 && (
                        <div className="space-y-1 border-t border-[var(--line)] pt-3 text-[11px] text-[var(--muted)]">
                          <div className="font-bold text-[var(--text)]">Audit history</div>
                          {governance.audit.slice(0, 5).map((entry) => (
                            <div key={entry.id} className="flex items-center justify-between gap-2">
                              <span className="truncate">{entry.action}</span>
                              <span className="shrink-0 tabular-nums">
                                {formatKigaliDate(entry.created * 1000, locale)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          {/* People are also trading (related markets) */}
          {relatedMarkets.length > 0 && (
            <section className="space-y-3">
              <h2 className="heading-tight text-base text-[var(--text)]">
                {translate(locale, 'kalshi.relatedMarkets')}
              </h2>
              <div className="divide-y divide-[var(--line)] overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
                {relatedMarkets.map((rm) => (
                  <button
                    key={rm.id}
                    type="button"
                    onClick={() => onOpenRelatedMarket(rm)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--field)]/45"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <CategoryIcon category={rm.category} size="sm" />
                      <div className="min-w-0">
                        <div className="truncate text-sm font-bold text-[var(--text)]">
                          {rm.title[locale]}
                        </div>
                        <div className="text-[11px] text-[var(--muted)]">
                          {rm.source} · {formatNumber(rm.volumeContracts, locale)}{' '}
                          {translate(locale, 'kalshi.volShort')}
                        </div>
                      </div>
                    </div>
                    <span className="heading-tight shrink-0 text-sm tabular-nums text-[var(--text)]">
                      {rm.lastYesPrice}%
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* RIGHT COLUMN: Sticky Bet Ticket (Desktop only) */}
        <aside className="hidden lg:sticky lg:top-[84px] lg:block">
          <BetTicket
            state={state}
            market={market}
            locale={locale}
            initialSide={ticketSide}
            prefillLimit={prefillLimit}
            onTrade={onTrade}
          />
          <p className="mt-3 px-1 text-xs leading-relaxed text-[var(--muted)]">
            {translate(locale, 'footer.rulesNote')}
          </p>
        </aside>
      </div>

      {/* Mobile sticky Buy Yes / Buy No bar above bottom nav */}
      <div className="fixed bottom-16 left-0 right-0 z-30 border-t border-[var(--line)] bg-[var(--surface)]/95 px-4 py-2.5 backdrop-blur-md lg:hidden">
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => onOpenMobileTicket(market, 'yes', 'buy')}
            className="flex h-11 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--yes-bg)] text-sm font-bold tabular-nums text-[var(--yes)] transition-colors active:scale-[0.98]"
          >
            <span>{translate(locale, 'trade.buyYes')}</span>
            <span>{yesAsk}</span>
          </button>
          <button
            type="button"
            onClick={() => onOpenMobileTicket(market, 'no', 'buy')}
            className="flex h-11 items-center justify-center gap-1.5 rounded-[8px] bg-[var(--no-bg)] text-sm font-bold tabular-nums text-[var(--no)] transition-colors active:scale-[0.98]"
          >
            <span>{translate(locale, 'trade.buyNo')}</span>
            <span>{noAsk}</span>
          </button>
        </div>
      </div>
    </motion.div>
  );
};
