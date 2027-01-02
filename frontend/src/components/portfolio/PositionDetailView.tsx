import React, { useMemo } from 'react';
import { ArrowLeft, ChevronRight, Share2 } from 'lucide-react';
import { formatKigaliDate, formatKigaliTime, formatMoney, type Locale } from '../../i18n';
import type { PortfolioScreenCopy } from './portfolioCopy';
import {
  formatAvgPrice,
  formatSignedRwf,
  getCompactOutcomeLabel,
} from './portfolioMath';
import type { PortfolioPositionRow } from './portfolioTypes';

export interface MarketOrderSnippet {
  id: string;
  side: string;
  price: number;
  qty: number;
  remaining: number;
  status: string;
  created: number;
}

interface PositionDetailViewProps {
  row: PortfolioPositionRow;
  locale: Locale;
  copy: PortfolioScreenCopy;
  hideBalances: boolean;
  ordersInMarket: MarketOrderSnippet[];
  onBack: () => void;
  onShare: () => void;
  onBuyMore: () => void;
  onSell: () => void;
  onCancelOrder: (orderId: string) => void;
  onOpenMarket: () => void;
  inline?: boolean;
}

export const PositionDetailView: React.FC<PositionDetailViewProps> = ({
  row,
  locale,
  copy,
  hideBalances,
  ordersInMarket,
  onBack,
  onShare,
  onBuyMore,
  onSell,
  onCancelOrder,
  onOpenMarket,
  inline = false,
}) => {
  const fmt = (n: number | null | undefined) => {
    if (hideBalances) return '••••';
    if (n === null || n === undefined || !Number.isFinite(n)) return '—';
    return formatMoney(Math.round(n), locale);
  };
  const unavailableLabel = locale === 'fr' ? 'Indisponible' : locale === 'rw' ? 'Ntibiboneka' : 'Unavailable';
  const fmtCost = (n: number | null | undefined) => {
    if (hideBalances) return '••••';
    if (n === null || n === undefined || !Number.isFinite(n)) return unavailableLabel;
    return formatMoney(Math.round(n), locale);
  };
  const fmtSigned = (n: number | null | undefined) => {
    if (hideBalances) return '••••';
    return formatSignedRwf(n, locale);
  };

  const compactSide = getCompactOutcomeLabel(row.outcomeName, row.side, locale);
  const deltaPts =
    row.markPrice !== null && row.avgPrice !== null
      ? Math.round((row.markPrice - row.avgPrice) * 10) / 10
      : null;

  // Build crisp SVG line chart with entry dot marked
  const chart = useMemo(() => {
    const raw = row.market.history;
    const pts =
      raw.length >= 2
        ? raw.map((h) => (row.side === 'yes' ? h.yes : 100 - h.yes))
        : row.markPrice !== null
          ? [row.avgPrice ?? row.markPrice, row.markPrice]
          : [50, 50];
    const w = 340;
    const h = 104;
    const padX = 6;
    const padY = 14;
    let min = Math.min(...pts, row.avgPrice ?? pts[0]);
    let max = Math.max(...pts, row.avgPrice ?? pts[0]);
    if (max - min < 2) {
      min = Math.max(0, min - 2);
      max = Math.min(100, max + 2);
    }
    const coords = pts.map((v, i) => ({
      x: padX + (i / (pts.length - 1)) * (w - padX * 2),
      y: padY + (1 - (v - min) / (max - min)) * (h - padY * 2),
      v,
    }));
    const d = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
      .join(' ');
    // Place entry dot at closest point to avgPrice in first two-thirds of history
    let entryIdx = 0;
    if (row.avgPrice !== null && coords.length > 2) {
      const searchEnd = Math.max(1, Math.floor(coords.length * 0.7));
      let bestDist = Infinity;
      for (let i = 0; i < searchEnd; i += 1) {
        const dist = Math.abs(coords[i].v - row.avgPrice);
        if (dist < bestDist) {
          bestDist = dist;
          entryIdx = i;
        }
      }
    }
    return { d, w, h, entry: coords[entryIdx], isUp: (deltaPts ?? 0) >= 0 };
  }, [row.market.history, row.side, row.avgPrice, row.markPrice, deltaPts]);

  const pnlColor =
    row.unrealizedPnl === null
      ? 'text-[var(--text)]'
      : row.unrealizedPnl > 0
        ? 'text-[#00875F] dark:text-[#2EE6A6]'
        : row.unrealizedPnl < 0
          ? 'text-[#D92D20] dark:text-[#F87171]'
          : 'text-[var(--text)]';

  return (
    <div
      className={`flex flex-col text-[var(--text)] ${inline ? 'pb-1' : 'bg-[var(--bg)] pb-24'}`}
      data-testid="position-detail-view"
    >
      {/* Top action bar: back + single share icon */}
      <div className="flex items-center justify-between py-2">
        <button
          type="button"
          onClick={onBack}
          aria-label={copy.close}
          className="-ml-2 flex h-10 w-10 items-center justify-center rounded-full text-[var(--text)] transition-colors hover:bg-[var(--field)]"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <button
          type="button"
          onClick={onShare}
          aria-label={copy.share}
          data-testid="position-detail-share"
          className="-mr-2 flex h-10 w-10 items-center justify-center rounded-full text-[var(--text)] transition-colors hover:bg-[var(--field)]"
        >
          <Share2 className="h-[18px] w-[18px]" />
        </button>
      </div>

      {/* 1. Full question and status */}
      <div className="mt-1">
        <h2
          className="text-[20px] font-extrabold leading-snug tracking-[-0.02em] text-[var(--text)] sm:text-[22px]"
          style={{ textWrap: 'balance' }}
        >
          {row.market.title[locale]}
        </h2>
        <p className="mt-1 text-xs font-medium text-[var(--muted)]">
          {row.statusLabel} · {compactSide}
        </p>
      </div>

      {/* 2. Current chance, change since entry, chart with entry dot */}
      <div className="mt-4">
        <div className="text-[36px] font-extrabold leading-none tracking-[-0.03em] proportional-nums text-[var(--text)]">
          {row.markPrice !== null ? `${Math.round(row.markPrice)}%` : '—'}
        </div>
        {deltaPts !== null && (
          <div
            className={`mt-1.5 text-xs font-bold proportional-nums ${
              deltaPts > 0
                ? 'text-[#00875F] dark:text-[#2EE6A6]'
                : deltaPts < 0
                  ? 'text-[#D92D20] dark:text-[#F87171]'
                  : 'text-[var(--muted)]'
            }`}
          >
            {deltaPts > 0 ? '▲' : deltaPts < 0 ? '▼' : '•'} {Math.abs(deltaPts).toFixed(1)} {copy.pts}
          </div>
        )}

        <div className="mt-3">
          <svg
            viewBox={`0 0 ${chart.w} ${chart.h}`}
            preserveAspectRatio="none"
            className="h-[96px] w-full"
            aria-hidden="true"
          >
            <path
              d={chart.d}
              fill="none"
              stroke={chart.isUp ? '#00A870' : '#D92D20'}
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
            {chart.entry && (
              <circle
                cx={chart.entry.x}
                cy={chart.entry.y}
                r="4"
                fill={chart.isUp ? '#00A870' : '#D92D20'}
              />
            )}
          </svg>
          <p className="mt-1 text-[11px] text-[var(--muted)]">{copy.entryDotHint}</p>
        </div>
      </div>

      {/* 3-5. My position — 2×2 key grid + crisp hairline ledger */}
      <div className="mt-6">
        <h3 className="text-sm font-extrabold text-[var(--text)]">{copy.myPosition}</h3>

        <div className="mt-3 grid grid-cols-2 gap-x-6 gap-y-4">
          <div>
            <div className="text-xs font-medium text-[var(--muted)]">{copy.marketValue}</div>
            <div className="mt-0.5 text-lg font-extrabold proportional-nums text-[var(--text)]">
              {fmt(row.marketValue)}
            </div>
          </div>
          <div>
            <div className="text-xs font-medium text-[var(--muted)]">{copy.unrealizedPnl}</div>
            <div className={`mt-0.5 text-lg font-extrabold proportional-nums ${pnlColor}`}>
              {fmtSigned(row.unrealizedPnl)}
            </div>
          </div>
          <div>
            <div className="text-xs font-medium text-[var(--muted)]">{copy.totalCost}</div>
            <div className="mt-0.5 text-lg font-extrabold proportional-nums text-[var(--text)]">
              {fmtCost(row.totalCost)}
            </div>
          </div>
          <div>
            <div className="text-xs font-medium text-[var(--muted)]">{copy.payoutIfRight}</div>
            <div className="mt-0.5 text-lg font-extrabold proportional-nums text-[var(--text)]">
              {fmt(row.payoutIfRight)}
            </div>
          </div>
        </div>

        <div className="mt-5 divide-y divide-[var(--line)] border-y border-[var(--line)]">
          <div className="flex items-center justify-between py-3 text-sm">
            <span className="text-[var(--muted)]">{copy.contracts}</span>
            <span className="font-bold proportional-nums text-[var(--text)]">{row.qty}</span>
          </div>
          <div className="flex items-center justify-between py-3 text-sm">
            <span className="text-[var(--muted)]">{copy.averagePrice}</span>
            <span className="font-bold proportional-nums text-[var(--text)]">
              {row.avgPrice !== null ? `RWF ${formatAvgPrice(row.avgPrice)}` : '—'}
            </span>
          </div>
          <div className="flex items-center justify-between py-3 text-sm">
            <span className="text-[var(--muted)]">{copy.feesPaid}</span>
            <span className="font-bold proportional-nums text-[var(--text)]">
              {fmt(row.feesPaid)}
            </span>
          </div>
          <div className="flex items-center justify-between py-3 text-sm">
            <span className="text-[var(--muted)]">{copy.cashOutEstimate}</span>
            <span className="font-bold proportional-nums text-[var(--text)]">
              {fmt(row.cashoutEstimate)}
            </span>
          </div>
          <div className="flex items-center justify-between py-3 text-sm">
            <span className="text-[var(--muted)]">{copy.profitIfRight}</span>
            <span className="font-bold proportional-nums text-[#00875F] dark:text-[#2EE6A6]">
              {fmtSigned(row.profitIfRight)}
            </span>
          </div>
          <div className="flex items-center justify-between py-3 text-sm">
            <span className="text-[var(--muted)]">{copy.mostYouCanLose}</span>
            <span className="font-bold proportional-nums text-[var(--text)]">
              {fmt(row.mostYouCanLose)}
            </span>
          </div>
        </div>
      </div>

      {/* 6. Closing time, resolution rule, result source */}
      <div className="mt-6 space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="text-[var(--muted)]">{copy.closingTime}</span>
          <span className="font-semibold text-[var(--text)]">
            {row.closesAt > 0
              ? `${formatKigaliDate(row.closesAt, locale)} · ${formatKigaliTime(row.closesAt)}`
              : '—'}
          </span>
        </div>
        {row.market.source && (
          <div className="flex items-center justify-between gap-4 text-xs">
            <span className="shrink-0 text-[var(--muted)]">{copy.resultSource}</span>
            <span className="truncate text-right font-semibold text-[var(--text)]">{row.market.source}</span>
          </div>
        )}
        {row.market.rules?.[locale] && (
          <div className="pt-1 text-xs leading-relaxed text-[var(--muted)]">
            <div className="mb-1 font-bold text-[var(--text)]">{copy.resolutionRule}</div>
            <p>{row.market.rules[locale]}</p>
          </div>
        )}
        <button
          type="button"
          onClick={onOpenMarket}
          className="inline-flex items-center gap-1 pt-1 text-xs font-bold text-[var(--primary)] hover:underline"
        >
          <span>{copy.market}</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* 7. Resting orders & fills in this market */}
      <div className="mt-6">
        <h3 className="text-sm font-extrabold text-[var(--text)]">{copy.fillsAndOrders}</h3>
        {ordersInMarket.length === 0 ? (
          <p className="mt-2 text-xs text-[var(--muted)]">{copy.noFillsOrOrders}</p>
        ) : (
          <div className="mt-2 divide-y divide-[var(--line)] border-y border-[var(--line)]">
            {ordersInMarket.map((o) => (
              <div key={o.id} className="flex items-center justify-between gap-3 py-3 text-xs">
                <div className="min-w-0">
                  <div className="font-bold uppercase text-[var(--text)]">
                    {o.side} · {o.remaining} @ {o.price}
                  </div>
                  <div className="mt-0.5 text-[var(--muted)]">
                    {o.qty - o.remaining}/{o.qty} filled · {o.status}
                  </div>
                </div>
                {o.status === 'open' && (
                  <button
                    type="button"
                    onClick={() => onCancelOrder(o.id)}
                    className="rounded-full border border-[var(--line)] px-3 py-1 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
                  >
                    {copy.cancelOrder}
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 8. Actions: Buy more / Sell when open, or clean status line when closed (never greyed out) */}
      <div className="mt-6">
        {row.isOpenForTrading ? (
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={onSell}
              className="h-12 rounded-full border border-[var(--line)] bg-[var(--field)] px-4 text-sm font-extrabold text-[var(--text)] transition-colors hover:bg-[var(--surface-subtle)]"
            >
              {copy.sell}
            </button>
            <button
              type="button"
              onClick={onBuyMore}
              className="btn-crystal-primary h-12 rounded-full bg-[var(--primary)] px-4 text-sm font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
            >
              {copy.buyMore}
            </button>
          </div>
        ) : (
          <div className="rounded-[12px] border border-[var(--line)] bg-[var(--field)]/60 px-4 py-3.5 text-center">
            <div className="text-sm font-extrabold text-[var(--text)]">{copy.awaitingResult}</div>
            {row.closesAt > 0 && (
              <div className="mt-0.5 text-xs text-[var(--muted)]">
                {formatKigaliDate(row.closesAt, locale)} · {formatKigaliTime(row.closesAt)}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
