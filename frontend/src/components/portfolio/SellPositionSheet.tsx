import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { AlertTriangle, ArrowLeft, X } from 'lucide-react';
import { quoteCashout } from '../../api/adapters/localExchangeFallback';
import { formatMoney, type Locale } from '../../i18n';
import type { ExchangeState, Market, Side } from '../../types';
import type { PortfolioScreenCopy } from './portfolioCopy';
import {
  formatAvgPrice,
  formatSignedRwf,
  getCompactOutcomeLabel,
} from './portfolioMath';
import type { PortfolioPositionRow } from './portfolioTypes';

interface SellPositionSheetProps {
  open: boolean;
  onClose: () => void;
  state: ExchangeState;
  locale: Locale;
  copy: PortfolioScreenCopy;
  row: PortfolioPositionRow | null;
  onExecuteSellNow: (market: Market, side: Side, qty: number) => Promise<boolean>;
  onOpenLimitSell: (market: Market, side: Side) => void;
}

export const SellPositionSheet: React.FC<SellPositionSheetProps> = ({
  open,
  onClose,
  state,
  locale,
  copy,
  row,
  onExecuteSellNow,
  onOpenLimitSell,
}) => {
  const reduced = useReducedMotion();
  const [mode, setMode] = useState<'now' | 'limit'>('now');
  const [qtyStr, setQtyStr] = useState('0');
  const [submitting, setSubmitting] = useState(false);
  const lockRef = useRef(false);

  const maxQty = row ? Math.max(0, row.availableToSell > 0 ? row.availableToSell : row.qty) : 0;

  useEffect(() => {
    if (open && row) {
      setMode('now');
      setQtyStr(String(maxQty));
      setSubmitting(false);
      lockRef.current = false;
    }
  }, [open, row?.key, maxQty]);

  const qty = Math.min(maxQty, Math.max(0, Math.floor(Number(qtyStr.replace(/[^0-9]/g, '')) || 0)));

  const quote = useMemo(() => {
    if (!row || qty <= 0) {
      return { contracts: 0, gross: 0, fee: 0, receive: 0, avgPrice: null as number | null, unfilled: qty };
    }
    const localQ = quoteCashout(state, row.market.id, row.side, qty);
    if (localQ.contracts > 0) {
      const gross = localQ.receive + localQ.fee;
      const avg = localQ.averagePrice ?? gross / localQ.contracts;
      return {
        contracts: localQ.contracts,
        gross,
        fee: localQ.fee,
        receive: localQ.receive,
        avgPrice: avg,
        unfilled: Math.max(0, qty - localQ.contracts),
      };
    }
    if (row.bestBid !== null && row.bestBid > 0) {
      const gross = qty * row.bestBid;
      const fee = qty * state.feePerContract;
      return {
        contracts: qty,
        gross,
        fee,
        receive: Math.max(0, gross - fee),
        avgPrice: row.bestBid,
        unfilled: 0,
      };
    }
    return { contracts: 0, gross: 0, fee: 0, receive: 0, avgPrice: null, unfilled: qty };
  }, [row, qty, state]);

  if (!row) return null;

  const compactSide = getCompactOutcomeLabel(row.outcomeName, row.side, locale);
  const proportionalCost =
    row.totalCost !== null && row.qty > 0 && quote.contracts > 0
      ? Math.round((row.totalCost * quote.contracts) / row.qty)
      : null;
  const estPnl = proportionalCost !== null ? quote.receive - proportionalCost : null;
  const isLargeLoss = estPnl !== null && proportionalCost !== null && proportionalCost > 0 && estPnl < -Math.max(500, proportionalCost * 0.25);

  const handleConfirm = async () => {
    if (mode === 'limit') {
      onClose();
      onOpenLimitSell(row.market, row.side);
      return;
    }
    if (lockRef.current || submitting || quote.contracts <= 0) return;
    lockRef.current = true;
    setSubmitting(true);
    try {
      const ok = await onExecuteSellNow(row.market, row.side, quote.contracts);
      if (ok) onClose();
    } finally {
      setSubmitting(false);
      lockRef.current = false;
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[110] flex items-end justify-center sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`${copy.sell} · ${compactSide}`}
          data-testid="sell-position-sheet"
        >
          <motion.div
            initial={reduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="glass-backdrop fixed inset-0"
          />
          <motion.div
            initial={reduced ? false : { y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={reduced ? { opacity: 0 } : { y: 24, opacity: 0 }}
            transition={reduced ? { duration: 0.01 } : { type: 'spring', stiffness: 400, damping: 34 }}
            className="relative z-10 w-full max-w-[440px] rounded-t-[24px] border border-[var(--line)] bg-[var(--surface)] px-5 pb-safe pt-3 text-[var(--text)] shadow-2xl sm:rounded-[20px] sm:p-6"
          >
            <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-[var(--muted)]/35 sm:hidden" />

            {/* Header */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={copy.close}
                  className="-ml-1 flex h-9 w-9 items-center justify-center rounded-full text-[var(--text)] hover:bg-[var(--field)] sm:hidden"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <h2 className="text-base font-extrabold">
                  {copy.sell} · {compactSide}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={copy.close}
                className="hidden h-8 w-8 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)] sm:flex"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Segmented mode: Sell now / Set my price */}
            <div className="mt-4 grid grid-cols-2 gap-1 rounded-full bg-[var(--field)] p-1">
              <button
                type="button"
                onClick={() => setMode('now')}
                className={`h-9 rounded-full text-xs font-bold transition-colors ${
                  mode === 'now'
                    ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {copy.sellNow}
              </button>
              <button
                type="button"
                onClick={() => setMode('limit')}
                className={`h-9 rounded-full text-xs font-bold transition-colors ${
                  mode === 'limit'
                    ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {copy.setMyPrice}
              </button>
            </div>

            {mode === 'now' ? (
              <>
                {/* Hero You receive */}
                <div className="mt-5">
                  <div className="text-[34px] font-extrabold leading-none tracking-[-0.025em] proportional-nums text-[var(--text)]">
                    {formatMoney(quote.receive, locale)}
                  </div>
                  <div className="mt-1 text-xs font-medium text-[var(--muted)]">
                    {copy.youReceive}
                  </div>
                </div>

                {/* Quantity input + 25% / 50% / All */}
                <div className="mt-5">
                  <div className="flex items-center justify-between gap-3">
                    <label htmlFor="sell-qty-input" className="text-sm font-medium text-[var(--muted)]">
                      {copy.quantity}
                    </label>
                    <input
                      id="sell-qty-input"
                      type="text"
                      inputMode="numeric"
                      value={qtyStr}
                      onChange={(e) => setQtyStr(e.target.value.replace(/[^0-9]/g, ''))}
                      className="h-11 w-28 rounded-[10px] border border-[var(--line)] bg-[var(--field)] px-3 text-right text-base font-extrabold proportional-nums text-[var(--text)] focus:border-[var(--primary)] focus:outline-none"
                    />
                  </div>
                  <div className="mt-3 grid grid-cols-3 gap-1.5 rounded-full bg-[var(--field)] p-1">
                    {[
                      { label: '25%', val: Math.max(1, Math.floor(maxQty * 0.25)) },
                      { label: '50%', val: Math.max(1, Math.floor(maxQty * 0.5)) },
                      { label: copy.all, val: maxQty },
                    ].map((preset) => {
                      const active = qty === preset.val;
                      return (
                        <button
                          key={preset.label}
                          type="button"
                          onClick={() => setQtyStr(String(preset.val))}
                          className={`h-8 rounded-full text-xs font-bold transition-colors ${
                            active
                              ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
                              : 'text-[var(--muted)] hover:text-[var(--text)]'
                          }`}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Partial liquidity or no bids notice */}
                {quote.contracts === 0 && (
                  <div className="mt-4 rounded-[12px] border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-[var(--text)]">
                    <div className="font-bold">{copy.noBidsTitle}</div>
                    <p className="mt-0.5 text-[var(--muted)]">{copy.noBidsHint}</p>
                  </div>
                )}

                {quote.contracts > 0 && quote.unfilled > 0 && (
                  <div className="mt-4 flex items-start gap-2 rounded-[12px] border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-[var(--text)]">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <div className="min-w-0 flex-1">
                      <div className="font-bold">
                        {copy.partialLiquidity
                          .replace('{fillable}', String(quote.contracts))
                          .replace('{requested}', String(qty))}
                      </div>
                      <button
                        type="button"
                        onClick={() => setMode('limit')}
                        className="mt-1 font-bold text-[var(--primary)] hover:underline"
                      >
                        {copy.sellRestLimit}
                      </button>
                    </div>
                  </div>
                )}

                {/* Hairline breakdown */}
                <div className="mt-5 divide-y divide-[var(--line)] border-y border-[var(--line)]">
                  <div className="flex items-center justify-between py-2.5 text-sm">
                    <span className="text-[var(--muted)]">{copy.fillable}</span>
                    <span className="font-bold proportional-nums text-[var(--text)]">
                      {quote.contracts} / {qty}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2.5 text-sm">
                    <span className="text-[var(--muted)]">{copy.averagePrice}</span>
                    <span className="font-bold proportional-nums text-[var(--text)]">
                      {quote.avgPrice !== null ? `RWF ${formatAvgPrice(quote.avgPrice)}` : '—'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2.5 text-sm">
                    <span className="text-[var(--muted)]">{copy.gross}</span>
                    <span className="font-bold proportional-nums text-[var(--text)]">
                      {formatMoney(quote.gross, locale)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2.5 text-sm">
                    <span className="text-[var(--muted)]">{copy.fee}</span>
                    <span className="font-bold proportional-nums text-[var(--text)]">
                      {formatMoney(quote.fee, locale)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-2.5 text-sm">
                    <span className="text-[var(--muted)]">{copy.profitOrLoss}</span>
                    <span
                      className={`font-extrabold proportional-nums ${
                        estPnl === null
                          ? 'text-[var(--text)]'
                          : estPnl > 0
                            ? 'text-[#00875F] dark:text-[#2EE6A6]'
                            : estPnl < 0
                              ? 'text-[#D92D20] dark:text-[#F87171]'
                              : 'text-[var(--text)]'
                      }`}
                    >
                      {formatSignedRwf(estPnl, locale)}
                    </span>
                  </div>
                </div>

                {isLargeLoss && estPnl !== null && (
                  <div className="mt-3 flex items-center gap-2 rounded-[10px] bg-[#D92D20]/10 px-3 py-2 text-xs font-semibold text-[#D92D20] dark:text-[#F87171]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {copy.largeLossWarning.replace('{loss}', formatMoney(Math.abs(estPnl), locale))}
                    </span>
                  </div>
                )}

                <button
                  type="button"
                  disabled={submitting || quote.contracts <= 0}
                  onClick={() => void handleConfirm()}
                  className="btn-crystal-primary mt-5 h-12 w-full rounded-full bg-[var(--primary)] px-4 text-sm font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                >
                  {submitting
                    ? '…'
                    : `${copy.sell} ${quote.contracts} · ${formatMoney(quote.receive, locale)}`}
                </button>
              </>
            ) : (
              <div className="mt-5 space-y-4">
                <p className="text-sm leading-relaxed text-[var(--muted)]">
                  {copy.noBidsHint}
                </p>
                <button
                  type="button"
                  onClick={() => void handleConfirm()}
                  className="btn-crystal-primary h-12 w-full rounded-full bg-[var(--primary)] px-4 text-sm font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
                >
                  {copy.setMyPrice}
                </button>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
