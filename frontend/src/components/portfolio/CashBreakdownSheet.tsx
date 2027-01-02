import React from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ArrowLeft, ChevronRight, X } from 'lucide-react';
import { formatMoney, type Locale } from '../../i18n';
import type { PortfolioScreenCopy } from './portfolioCopy';

interface CashBreakdownSheetProps {
  open: boolean;
  onClose: () => void;
  locale: Locale;
  copy: PortfolioScreenCopy;
  hideBalances: boolean;
  availableCash: number;
  reservedCash: number;
  pendingDeposits: number;
  pendingWithdrawals: number;
  withdrawable: number;
  onOpenPendingOrders: () => void;
  onDeposit: () => void;
  onWithdraw: () => void;
}

export const CashBreakdownSheet: React.FC<CashBreakdownSheetProps> = ({
  open,
  onClose,
  locale,
  copy,
  hideBalances,
  availableCash,
  reservedCash,
  pendingDeposits,
  pendingWithdrawals,
  withdrawable,
  onOpenPendingOrders,
  onDeposit,
  onWithdraw,
}) => {
  const reduced = useReducedMotion();
  const fmt = (n: number) => (hideBalances ? '••••' : formatMoney(n, locale));

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[110] flex items-end justify-center sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={copy.cashBreakdownTitle}
          data-testid="cash-breakdown-sheet"
        >
          <motion.div
            initial={reduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="glass-backdrop fixed inset-0"
          />
          <motion.div
            initial={reduced ? false : { y: 36, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={reduced ? { opacity: 0 } : { y: 24, opacity: 0 }}
            transition={reduced ? { duration: 0.01 } : { type: 'spring', stiffness: 400, damping: 34 }}
            className="glass-modal relative z-10 flex w-full max-w-[440px] flex-col rounded-t-[24px] px-5 pb-safe pt-3 text-[var(--text)] sm:rounded-[20px] sm:p-6"
          >
            <div className="mx-auto mb-2 h-1 w-10 rounded-full bg-[var(--muted)]/35 sm:hidden" />

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={copy.close}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--text)] hover:bg-[var(--field)] sm:hidden"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <h2 className="text-base font-extrabold">{copy.cashBreakdownTitle}</h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label={copy.close}
                className="hidden h-9 w-9 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)] sm:flex"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4">
              <div className="text-[32px] font-extrabold leading-none tracking-[-0.025em] proportional-nums text-[var(--text)]">
                {fmt(availableCash)}
              </div>
              <div className="mt-1.5 text-xs font-medium text-[var(--muted)]">
                {copy.availableCash}
              </div>
            </div>

            <div className="mt-6 divide-y divide-[var(--line)] border-y border-[var(--line)]">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenPendingOrders();
                }}
                className="flex w-full items-center justify-between py-3.5 text-left text-sm transition-colors hover:bg-[var(--field)]/40"
              >
                <span className="text-[var(--muted)]">{copy.reservedInOrders}</span>
                <span className="flex items-center gap-1 font-bold proportional-nums text-[var(--text)]">
                  {fmt(reservedCash)}
                  <ChevronRight className="h-4 w-4 text-[var(--muted)]" />
                </span>
              </button>

              <div className="flex items-center justify-between py-3.5 text-sm">
                <span className="text-[var(--muted)]">{copy.pendingDeposits}</span>
                <span className="font-bold proportional-nums text-[var(--text)]">
                  {fmt(pendingDeposits)}
                </span>
              </div>

              <div className="flex items-center justify-between py-3.5 text-sm">
                <span className="text-[var(--muted)]">{copy.pendingWithdrawals}</span>
                <span className="font-bold proportional-nums text-[var(--text)]">
                  {fmt(pendingWithdrawals)}
                </span>
              </div>

              <div className="flex items-center justify-between py-3.5 text-sm">
                <span className="font-bold text-[var(--text)]">{copy.withdrawable}</span>
                <span className="font-extrabold proportional-nums text-[var(--text)]">
                  {fmt(withdrawable)}
                </span>
              </div>
            </div>

            <div className="mt-6 grid grid-cols-2 gap-2.5 pb-2 sm:pb-0">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onWithdraw();
                }}
                className="h-12 rounded-full border border-[var(--line)] bg-[var(--field)] px-4 text-sm font-extrabold text-[var(--text)] transition-colors hover:bg-[var(--surface-subtle)]"
              >
                {copy.withdraw}
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onDeposit();
                }}
                className="btn-crystal-primary h-12 rounded-full bg-[var(--primary)] px-4 text-sm font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
              >
                {copy.deposit}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
