import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowUpRight, Search } from 'lucide-react';
import {
  getAvailableCash,
  getReservedCash,
  PAYOUT,
} from '../engine';
import {
  formatKigaliDate,
  formatKigaliTime,
  formatMoney,
  formatNumber,
  translate,
  type Locale,
} from '../i18n';
import type { ExchangeState, Market, Side } from '../types';

interface PortfolioViewProps {
  state: ExchangeState;
  locale: Locale;
  onOpenMarket: (market: Market) => void;
  onCancelOrder: (orderId: string) => void;
  onCashout: (market: Market, side: Side) => void;
  onBrowseMarkets: () => void;
}

type PortfolioTab = 'positions' | 'orders' | 'ledger';

export const PortfolioView: React.FC<PortfolioViewProps> = ({
  state,
  locale,
  onOpenMarket,
  onCancelOrder,
  onCashout,
  onBrowseMarkets,
}) => {
  const [activeTab, setActiveTab] = useState<PortfolioTab>('positions');
  const [sideFilter, setSideFilter] = useState<'all' | Side>('all');
  const [query, setQuery] = useState('');

  const available = getAvailableCash(state);
  const reserved = getReservedCash(state);

  const positionRows = useMemo(
    () =>
      Object.values(state.positions).flatMap((pos) => {
        const market = state.markets.find((m) => m.id === pos.marketId);
        if (!market) return [];
        const rows: Array<{
          key: string;
          market: Market;
          side: Side;
          qty: number;
          avgCost: number;
          costTotal: number;
          markPrice: number;
          value: number;
          maxPayout: number;
          pnl: number;
          pnlPct: number;
        }> = [];
        if (pos.yes > 0) {
          const avg = pos.yesCostTotal / pos.yes;
          const mark = market.lastYesPrice;
          const val = pos.yes * mark;
          const pnl = Math.round(val - pos.yesCostTotal);
          const pnlPct = pos.yesCostTotal > 0 ? (pnl / pos.yesCostTotal) * 100 : 0;
          rows.push({
            key: `${pos.marketId}_yes`,
            market,
            side: 'yes',
            qty: pos.yes,
            avgCost: Math.round(avg),
            costTotal: pos.yesCostTotal,
            markPrice: mark,
            value: val,
            maxPayout: pos.yes * PAYOUT,
            pnl,
            pnlPct,
          });
        }
        if (pos.no > 0) {
          const avg = pos.noCostTotal / pos.no;
          const mark = PAYOUT - market.lastYesPrice;
          const val = pos.no * mark;
          const pnl = Math.round(val - pos.noCostTotal);
          const pnlPct = pos.noCostTotal > 0 ? (pnl / pos.noCostTotal) * 100 : 0;
          rows.push({
            key: `${pos.marketId}_no`,
            market,
            side: 'no',
            qty: pos.no,
            avgCost: Math.round(avg),
            costTotal: pos.noCostTotal,
            markPrice: mark,
            value: val,
            maxPayout: pos.no * PAYOUT,
            pnl,
            pnlPct,
          });
        }
        return rows;
      }),
    [state.positions, state.markets]
  );

  const filteredPositions = useMemo(() => {
    const q = query.trim().toLowerCase();
    return positionRows.filter((r) => {
      const matchSide = sideFilter === 'all' || r.side === sideFilter;
      const matchQ =
        !q ||
        r.market.title[locale].toLowerCase().includes(q) ||
        r.market.category.toLowerCase().includes(q);
      return matchSide && matchQ;
    });
  }, [positionRows, sideFilter, query, locale]);

  const positionsValue = positionRows.reduce((sum, r) => sum + r.value, 0);
  const totalCost = positionRows.reduce((sum, r) => sum + r.costTotal, 0);
  const totalPnl = positionRows.reduce((sum, r) => sum + r.pnl, 0);
  const totalPnlPct = totalCost > 0 ? (totalPnl / totalCost) * 100 : 0;
  const totalEquity = available + reserved + positionsValue;
  const openOrders = state.orders.filter(
    (o) => o.userId === state.user.id && o.status === 'open'
  );
  const yesWord = translate(locale, 'answer.yes');
  const noWord = translate(locale, 'answer.no');

  const tabs: Array<{ id: PortfolioTab; label: string; count: number }> = [
    { id: 'positions', label: translate(locale, 'nav.portfolio'), count: positionRows.length },
    { id: 'orders', label: translate(locale, 'portfolio.openOrders'), count: openOrders.length },
    { id: 'ledger', label: translate(locale, 'portfolio.history'), count: state.ledger.length },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-6 pb-24 lg:pb-12"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="heading-tight text-2xl text-[var(--text)] sm:text-[30px]">
            {translate(locale, 'nav.portfolio')}
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {translate(locale, 'home.explainer', { amount: formatMoney(PAYOUT, locale) })}
          </p>
        </div>
        <button
          type="button"
          onClick={onBrowseMarkets}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3.5 text-xs font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)] whitespace-nowrap"
        >
          <span>{translate(locale, 'portfolio.exploreMarkets')}</span>
          <ArrowUpRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Summary metrics */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5 sm:gap-4">
        <div className="col-span-2 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4 sm:col-span-1">
          <div className="text-xs font-medium text-[var(--muted)]">Total equity</div>
          <div className="heading-tight mt-1 text-xl tabular-nums text-[var(--text)]">
            {formatMoney(totalEquity, locale)}
          </div>
        </div>
        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="text-xs font-medium text-[var(--muted)]">
            {translate(locale, 'wallet.available')}
          </div>
          <div className="heading-tight mt-1 text-xl tabular-nums text-[var(--text)]">
            {formatMoney(available, locale)}
          </div>
        </div>
        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="text-xs font-medium text-[var(--muted)]">
            {translate(locale, 'portfolio.positionsValue')}
          </div>
          <div className="heading-tight mt-1 text-xl tabular-nums text-[var(--text)]">
            {formatMoney(positionsValue, locale)}
          </div>
        </div>
        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="text-xs font-medium text-[var(--muted)]">
            {translate(locale, 'portfolio.reserved')}
          </div>
          <div className="heading-tight mt-1 text-xl tabular-nums text-[var(--text)]">
            {formatMoney(reserved, locale)}
          </div>
        </div>
        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="text-xs font-medium text-[var(--muted)]">
            {translate(locale, 'portfolio.pnl')}
          </div>
          <div
            className={`heading-tight mt-1 text-xl tabular-nums ${
              totalPnl > 0
                ? 'text-[var(--primary)]'
                : totalPnl < 0
                  ? 'text-[var(--no)]'
                  : 'text-[var(--text)]'
            }`}
          >
            {totalPnl > 0 ? '+' : ''}
            {formatMoney(totalPnl, locale)}
          </div>
          {totalCost > 0 && (
            <div
              className={`mt-0.5 text-[11px] font-bold tabular-nums ${
                totalPnl > 0
                  ? 'text-[var(--primary)]'
                  : totalPnl < 0
                    ? 'text-[var(--no)]'
                    : 'text-[var(--muted)]'
              }`}
            >
              {totalPnl > 0 ? '+' : ''}
              {totalPnlPct.toFixed(1)}% return
            </div>
          )}
        </div>
      </div>

      {/* Section tabs */}
      <div className="no-scrollbar flex items-center gap-6 overflow-x-auto border-b border-[var(--line)]">
        {tabs.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`relative flex shrink-0 items-center gap-1.5 whitespace-nowrap pb-3 pt-1 text-sm font-bold transition-colors ${
                active ? 'text-[var(--text)]' : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <span>{t.label}</span>
              <span className="tabular-nums text-xs text-[var(--muted)]">{t.count}</span>
              {active && (
                <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--primary)]" />
              )}
            </button>
          );
        })}
      </div>

      {/* Positions list */}
      {activeTab === 'positions' && (
        <section className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
          {positionRows.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--line)] px-4 py-3">
              <div className="relative min-w-[180px] max-w-[320px] flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Filter positions by market..."
                  className="h-8 w-full rounded-[7px] bg-[var(--field)] pl-8 pr-3 text-xs text-[var(--text)] focus:outline-none"
                />
              </div>
              <div className="inline-flex shrink-0 rounded-[7px] border border-[var(--line)] bg-[var(--field)] p-0.5 text-xs font-bold">
                {(['all', 'yes', 'no'] as const).map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSideFilter(s)}
                    className={`h-7 rounded-[5px] px-2.5 transition-colors whitespace-nowrap ${
                      sideFilter === s
                        ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {s === 'all' ? 'All' : s === 'yes' ? yesWord : noWord}
                  </button>
                ))}
              </div>
            </div>
          )}

          {positionRows.length === 0 ? (
            <div className="px-4 py-12 text-center">
              <p className="text-sm text-[var(--muted)]">
                {translate(locale, 'portfolio.noPositions')}
              </p>
              <button
                type="button"
                onClick={onBrowseMarkets}
                className="mt-4 h-10 rounded-[8px] bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
              >
                {translate(locale, 'portfolio.exploreMarkets')}
              </button>
            </div>
          ) : filteredPositions.length === 0 ? (
            <div className="px-4 py-10 text-center text-sm text-[var(--muted)]">
              No positions match your filter.
            </div>
          ) : (
            <div className="divide-y divide-[var(--line)]">
              {filteredPositions.map((row) => {
                const isMarketOpen = row.market.status === 'open';
                return (
                  <div
                    key={row.key}
                    className="flex flex-col justify-between gap-4 px-4 py-4 lg:flex-row lg:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                        <span
                          className={`font-extrabold uppercase ${
                            row.side === 'yes' ? 'text-[var(--yes)]' : 'text-[var(--no)]'
                          }`}
                        >
                          {row.side === 'yes' ? yesWord : noWord}
                        </span>
                        <span aria-hidden="true" className="text-[var(--muted)]">
                          ·
                        </span>
                        <span className="tabular-nums text-[var(--muted)]">
                          {formatNumber(row.qty, locale)}{' '}
                          {translate(locale, 'trade.contracts').toLowerCase()}
                        </span>
                        {!isMarketOpen && (
                          <>
                            <span aria-hidden="true" className="text-[var(--muted)]">
                              ·
                            </span>
                            <span className="text-[11px] font-bold uppercase text-[var(--muted)]">
                              {row.market.status}
                            </span>
                          </>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenMarket(row.market)}
                        className="mt-1 text-left text-sm font-bold leading-snug text-[var(--text)] hover:text-[var(--primary)] hover:underline"
                      >
                        {row.market.title[locale]}
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-x-5 gap-y-2.5 sm:grid-cols-4 lg:flex lg:items-center lg:gap-6">
                      <div className="text-left lg:text-right">
                        <div className="text-[11px] text-[var(--muted)]">
                          {translate(locale, 'portfolio.avgEntry')} / Now
                        </div>
                        <div className="text-xs font-bold tabular-nums text-[var(--text)] whitespace-nowrap">
                          {row.avgCost} → {row.markPrice} RWF
                        </div>
                      </div>
                      <div className="text-left lg:text-right">
                        <div className="text-[11px] text-[var(--muted)]">
                          {translate(locale, 'portfolio.estValue')}
                        </div>
                        <div className="text-xs font-bold tabular-nums text-[var(--text)] whitespace-nowrap">
                          {formatMoney(row.value, locale)}
                        </div>
                      </div>
                      <div className="text-left lg:text-right">
                        <div className="text-[11px] text-[var(--muted)]">Unrealized P/L</div>
                        <div
                          className={`text-xs font-bold tabular-nums whitespace-nowrap ${
                            row.pnl > 0
                              ? 'text-[var(--primary)]'
                              : row.pnl < 0
                                ? 'text-[var(--no)]'
                                : 'text-[var(--text)]'
                          }`}
                        >
                          {row.pnl > 0 ? '+' : ''}
                          {formatMoney(row.pnl, locale)}{' '}
                          <span className="font-semibold">
                            ({row.pnl > 0 ? '+' : ''}
                            {row.pnlPct.toFixed(0)}%)
                          </span>
                        </div>
                      </div>
                      <div className="text-left lg:text-right">
                        <div className="text-[11px] text-[var(--muted)]">Max payout</div>
                        <div className="text-xs font-bold tabular-nums text-[var(--text)] whitespace-nowrap">
                          {formatMoney(row.maxPayout, locale)}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onOpenMarket(row.market)}
                        className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)] whitespace-nowrap"
                      >
                        Trade
                      </button>
                      <button
                        type="button"
                        disabled={!isMarketOpen}
                        onClick={() => onCashout(row.market, row.side)}
                        className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 text-xs font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)] disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
                      >
                        {translate(locale, 'trade.cashOut')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Open Limit Orders */}
      {activeTab === 'orders' && (
        <section className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
          {openOrders.length === 0 ? (
            <div className="px-4 py-12 text-center">
              <p className="text-sm text-[var(--muted)]">
                {translate(locale, 'portfolio.noOrders')}
              </p>
              <button
                type="button"
                onClick={onBrowseMarkets}
                className="mt-4 h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-4 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
              >
                {translate(locale, 'portfolio.exploreMarkets')}
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[var(--line)]">
              {openOrders.map((order) => {
                const market = state.markets.find((m) => m.id === order.marketId);
                return (
                  <div
                    key={order.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs">
                        <span
                          className={`font-extrabold uppercase ${
                            order.side === 'yes' ? 'text-[var(--yes)]' : 'text-[var(--no)]'
                          }`}
                        >
                          {order.side === 'yes' ? yesWord : noWord}
                        </span>
                        <span className="mx-1.5 text-[var(--muted)]">·</span>
                        <span className="font-medium tabular-nums text-[var(--text)]">
                          {formatNumber(order.remaining, locale)} @ {order.price} RWF
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => market && onOpenMarket(market)}
                        className="mt-0.5 block max-w-full truncate text-left text-sm font-bold text-[var(--text)] hover:underline"
                      >
                        {market ? market.title[locale] : order.marketId}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => onCancelOrder(order.id)}
                      className="h-9 shrink-0 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--no)] transition-colors hover:bg-[var(--no-bg)] whitespace-nowrap"
                    >
                      {translate(locale, 'portfolio.cancelOrder')}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Account Ledger */}
      {activeTab === 'ledger' && (
        <section className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
          {state.ledger.length === 0 ? (
            <div className="px-4 py-12 text-center text-sm text-[var(--muted)]">
              {translate(locale, 'portfolio.ledgerEmpty')}
            </div>
          ) : (
            <div className="max-h-[460px] overflow-x-auto overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-[var(--line)] bg-[var(--surface-subtle)] text-[11px] font-bold text-[var(--muted)]">
                  <tr>
                    <th className="px-4 py-2.5 whitespace-nowrap">{translate(locale, 'book.time')}</th>
                    <th className="px-4 py-2.5 whitespace-nowrap">{translate(locale, 'book.side')}</th>
                    <th className="px-4 py-2.5 text-right whitespace-nowrap">{translate(locale, 'trade.amount')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]/60">
                  {state.ledger.slice(0, 50).map((entry) => (
                    <tr key={entry.id} className="h-10">
                      <td className="px-4 tabular-nums text-[var(--muted)] whitespace-nowrap">
                        {formatKigaliDate(entry.createdAt, locale)} · {formatKigaliTime(entry.createdAt)}
                      </td>
                      <td className="min-w-0 px-4 font-medium text-[var(--text)]">
                        <span>{translate(locale, `ledger.${entry.kind}` as never)}</span>
                        {entry.marketTitle ? (
                          <span className="ml-1.5 hidden max-w-[260px] truncate align-bottom text-[var(--muted)] sm:inline-block">
                            · {entry.marketTitle}
                          </span>
                        ) : null}
                      </td>
                      <td
                        className={`px-4 text-right font-bold tabular-nums whitespace-nowrap ${
                          entry.amount > 0
                            ? 'text-[var(--primary)]'
                            : entry.amount < 0
                              ? 'text-[var(--text)]'
                              : 'text-[var(--muted)]'
                        }`}
                      >
                        {entry.amount > 0 ? '+' : ''}
                        {formatMoney(entry.amount, locale)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </motion.div>
  );
};
