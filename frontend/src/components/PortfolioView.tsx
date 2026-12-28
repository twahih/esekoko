import React from 'react';
import { motion } from 'framer-motion';
import {
  getAvailableCash,
  getReservedCash,
  PAYOUT,
} from '../engine';
import { mapBackendMarket } from '../api/adapters/backendAdapter';
import type { BackendPortfolioResponse } from '../api/contracts';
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
  backendPortfolio: BackendPortfolioResponse | null;
}

interface PositionRow {
  key: string;
  market: Market;
  side: Side;
  qty: number;
  avgCost: number | null;
  value: number;
  pnl: number | null;
}

export const PortfolioView: React.FC<PortfolioViewProps> = ({
  state,
  locale,
  onOpenMarket,
  onCancelOrder,
  onCashout,
  onBrowseMarkets,
  backendPortfolio,
}) => {
  const available = backendPortfolio?.available ?? getAvailableCash(state);
  const reserved = backendPortfolio
    ? backendPortfolio.balance - backendPortfolio.available
    : getReservedCash(state);

  const positionRows: PositionRow[] = backendPortfolio
    ? backendPortfolio.positions.flatMap((position) => {
      const market = mapBackendMarket(position);
      return [
        { side: 'yes' as const, qty: position.yes, mark: position.chance },
        { side: 'no' as const, qty: position.no, mark: PAYOUT - position.chance },
      ].filter((row) => row.qty > 0).map((row) => ({
        key: `${position.id}_${row.side}`,
        market,
        side: row.side,
        qty: row.qty,
        avgCost: null,
        value: row.qty * row.mark,
        pnl: null,
      }));
    })
    : Object.values(state.positions).flatMap((pos) => {
      const market = state.markets.find((m) => m.id === pos.marketId);
      if (!market) return [];
      const rows: PositionRow[] = [];
      if (pos.yes > 0) {
        const avg = pos.yesCostTotal / pos.yes;
        const value = pos.yes * market.lastYesPrice;
        rows.push({
          key: `${pos.marketId}_yes`,
          market,
          side: 'yes',
          qty: pos.yes,
          avgCost: Math.round(avg),
          value,
          pnl: Math.round(value - pos.yesCostTotal),
        });
      }
      if (pos.no > 0) {
        const avg = pos.noCostTotal / pos.no;
        const value = pos.no * (PAYOUT - market.lastYesPrice);
        rows.push({
          key: `${pos.marketId}_no`,
          market,
          side: 'no',
          qty: pos.no,
          avgCost: Math.round(avg),
          value,
          pnl: Math.round(value - pos.noCostTotal),
        });
      }
      return rows;
    });

  const positionsValue = backendPortfolio
    ? backendPortfolio.positions.reduce((sum, position) => sum + position.mark_value, 0)
    : positionRows.reduce((sum, row) => sum + row.value, 0);
  const totalPnl = backendPortfolio
    ? backendPortfolio.profit_loss
    : positionRows.reduce((sum, row) => sum + (row.pnl ?? 0), 0);
  const openOrders = backendPortfolio
    ? backendPortfolio.orders.map((order) => ({
      id: String(order.id),
      marketId: String(order.market_id),
      side: order.side,
      price: order.price,
      remaining: order.remaining,
      title: order.title,
    }))
    : state.orders.filter((order) =>
      order.userId === state.user.id && order.status === 'open'
    ).map((order) => ({
      id: order.id,
      marketId: order.marketId,
      side: order.side,
      price: order.price,
      remaining: order.remaining,
      title: '',
    }));
  const ledgerRows = backendPortfolio
    ? backendPortfolio.history.map((entry) => ({
      id: String(entry.id),
      amount: entry.amount,
      kind: entry.kind.startsWith('ledger.') ? entry.kind.slice('ledger.'.length) : entry.kind,
      createdAt: entry.created > 1e12 ? entry.created : entry.created * 1000,
      marketTitle: null,
    }))
    : state.ledger;
  const yesWord = translate(locale, 'answer.yes');
  const noWord = translate(locale, 'answer.no');

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
     transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-6 pb-24 lg:pb-12"
    >
      <div>
        <h1 className="heading-tight text-2xl text-[var(--text)] sm:text-[30px]">
          {translate(locale, 'nav.portfolio')}
        </h1>
        <p className="mt-1 text-sm text-[var(--muted)]">
          {translate(locale, 'home.explainer', { amount: formatMoney(PAYOUT, locale) })}
        </p>
      </div>

      {/* Summary metrics */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="text-xs font-medium text-[var(--muted)]">
            {translate(locale, 'wallet.available')}
          </div>
          <div className="heading-tight mt-1 text-xl text-[var(--text)]">
            {formatMoney(available, locale)}
          </div>
        </div>
        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="text-xs font-medium text-[var(--muted)]">
            {translate(locale, 'portfolio.positionsValue')}
          </div>
          <div className="heading-tight mt-1 text-xl text-[var(--text)]">
            {formatMoney(positionsValue, locale)}
          </div>
        </div>
        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="text-xs font-medium text-[var(--muted)]">
            {translate(locale, 'portfolio.reserved')}
          </div>
          <div className="heading-tight mt-1 text-xl text-[var(--text)]">
            {formatMoney(reserved, locale)}
          </div>
        </div>
        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
          <div className="text-xs font-medium text-[var(--muted)]">
            {translate(locale, 'portfolio.pnl')}
          </div>
          <div
            className={`heading-tight mt-1 text-xl ${
              totalPnl > 0
                ? 'text-[var(--yes)]'
                : totalPnl < 0
                  ? 'text-[var(--no)]'
                  : 'text-[var(--text)]'
            }`}
          >
            {totalPnl > 0 ? '+' : ''}
            {formatMoney(totalPnl, locale)}
          </div>
        </div>
      </div>

      {/* Positions list */}
      <section className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
        <div className="border-b border-[var(--line)] px-4 py-3 text-sm font-extrabold tracking-[-0.01em] text-[var(--text)]">
          {translate(locale, 'nav.portfolio')} ({positionRows.length})
        </div>

        {positionRows.length === 0 ? (
          <div className="px-4 py-10 text-center">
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
        ) : (
          <div className="divide-y divide-[var(--line)]">
            {positionRows.map((row) => (
              <div
                key={row.key}
                className="flex flex-col justify-between gap-3 px-4 py-4 sm:flex-row sm:items-center"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs">
                    <span
                      className={`font-bold ${
                        row.side === 'yes' ? 'text-[var(--yes)]' : 'text-[var(--no)]'
                      }`}
                    >
                      {row.side === 'yes' ? yesWord : noWord}
                    </span>
                    <span aria-hidden="true" className="text-[var(--muted)]">
                      ·
                    </span>
                    <span className="text-[var(--muted)]">
                      {formatNumber(row.qty, locale)} {translate(locale, 'trade.contracts').toLowerCase()}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenMarket(row.market)}
                    className="mt-0.5 text-left text-sm font-bold text-[var(--text)] hover:underline"
                  >
                    {row.market.title[locale]}
                  </button>
                </div>

                <div className="flex items-center justify-between gap-5 sm:justify-end">
                  <div className="text-left sm:text-right">
                    <div className="text-[11px] text-[var(--muted)]">
                      {translate(locale, 'portfolio.avgEntry')}
                    </div>
                    <div className="text-xs font-bold text-[var(--text)]">
                      {row.avgCost === null ? '—' : `${row.avgCost} RWF`}
                    </div>
                  </div>
                  <div className="text-left sm:text-right">
                    <div className="text-[11px] text-[var(--muted)]">
                      {translate(locale, 'portfolio.estValue')}
                    </div>
                    <div className="text-xs font-bold text-[var(--text)]">
                      {formatMoney(row.value, locale)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onCashout(row.market, row.side)}
                    className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)] whitespace-nowrap"
                  >
                    {translate(locale, 'trade.cashOut')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Open Limit Orders */}
      <section className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
        <div className="border-b border-[var(--line)] px-4 py-3 text-sm font-extrabold tracking-[-0.01em] text-[var(--text)]">
          {translate(locale, 'portfolio.openOrders')} ({openOrders.length})
        </div>

        {openOrders.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-[var(--muted)]">
            {translate(locale, 'portfolio.noOrders')}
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
                        className={`font-bold ${
                          order.side === 'yes' ? 'text-[var(--yes)]' : 'text-[var(--no)]'
                        }`}
                      >
                        {order.side === 'yes' ? yesWord : noWord}
                      </span>
                      <span className="mx-1.5 text-[var(--muted)]">·</span>
                      <span className="font-medium text-[var(--text)]">
                        {order.remaining} @ {order.price} RWF
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-sm font-bold text-[var(--text)]">
                      {market ? market.title[locale] : order.title || order.marketId}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onCancelOrder(order.id)}
                    className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--no)] transition-colors hover:bg-[var(--no-bg)]"
                  >
                    {translate(locale, 'portfolio.cancelOrder')}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Account Ledger */}
      <section className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
        <div className="border-b border-[var(--line)] px-4 py-3 text-sm font-extrabold tracking-[-0.01em] text-[var(--text)]">
          {translate(locale, 'portfolio.history')}
        </div>
        {ledgerRows.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-[var(--muted)]">
            {translate(locale, 'portfolio.ledgerEmpty')}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--line)] text-[11px] font-bold text-[var(--muted)]">
                  <th className="px-4 py-2">{translate(locale, 'book.time')}</th>
                  <th className="px-4 py-2">{translate(locale, 'book.side')}</th>
                  <th className="px-4 py-2 text-right">{translate(locale, 'trade.amount')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line)]/60">
                {ledgerRows.slice(0, 20).map((entry) => (
                  <tr key={entry.id} className="h-10">
                    <td className="px-4 text-[var(--muted)] whitespace-nowrap">
                      {formatKigaliDate(entry.createdAt, locale)} · {formatKigaliTime(entry.createdAt)}
                    </td>
                    <td className="px-4 font-medium text-[var(--text)]">
                      {translate(locale, `ledger.${entry.kind}` as never)}
                      {entry.marketTitle ? (
                        <span className="ml-1.5 hidden text-[var(--muted)] sm:inline">
                          · {entry.marketTitle.slice(0, 44)}
                        </span>
                      ) : null}
                    </td>
                    <td
                      className={`px-4 text-right font-bold whitespace-nowrap ${
                        entry.amount >= 0 ? 'text-[var(--yes)]' : 'text-[var(--text)]'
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
    </motion.div>
  );
};
