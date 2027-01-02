import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Download,
  FileText,
  X,
} from 'lucide-react';
import { formatKigaliDate, formatKigaliTime, formatMoney, type Locale } from '../../i18n';
import type { PortfolioScreenCopy } from './portfolioCopy';
import { buildActivityCsv, downloadCsv, printStatementPdf } from './portfolioMath';
import type { ActivityFilter, PortfolioActivityEntry } from './portfolioTypes';

interface ActivityDrawerProps {
  open: boolean;
  onClose: () => void;
  locale: Locale;
  copy: PortfolioScreenCopy;
  hideBalances: boolean;
  entries: PortfolioActivityEntry[];
  closingBalance: number;
}

export const ActivityDrawer: React.FC<ActivityDrawerProps> = ({
  open,
  onClose,
  locale,
  copy,
  hideBalances,
  entries,
  closingBalance,
}) => {
  const reduced = useReducedMotion();
  const [filter, setFilter] = useState<ActivityFilter>('all');
  const [selected, setSelected] = useState<PortfolioActivityEntry | null>(null);

  const filtered = useMemo(() => {
    return entries.filter((e) => {
      if (filter === 'trades') return e.category === 'trade';
      if (filter === 'cash') return e.category === 'cash';
      return true;
    });
  }, [entries, filter]);

  const grouped = useMemo(() => {
    const map = new Map<string, PortfolioActivityEntry[]>();
    for (const item of filtered) {
      const dayKey = item.ts > 0 ? formatKigaliDate(item.ts, locale) : '—';
      const arr = map.get(dayKey);
      if (arr) arr.push(item);
      else map.set(dayKey, [item]);
    }
    return Array.from(map.entries());
  }, [filtered, locale]);

  const openingBalance = useMemo(() => {
    const delta = filtered.reduce((sum, e) => sum + e.amount, 0);
    return Math.max(0, closingBalance - delta);
  }, [filtered, closingBalance]);

  const handleExportCsv = () => {
    const csv = buildActivityCsv(filtered);
    downloadCsv('esekoko-activity.csv', csv);
  };

  const handleExportPdf = () => {
    printStatementPdf({
      title: copy.activityTitle,
      openingBalance,
      closingBalance,
      entries: filtered,
      locale,
    });
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[110] flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label={copy.activityTitle}
          data-testid="activity-drawer"
        >
          <motion.div
            initial={reduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="glass-backdrop fixed inset-0"
          />
          <motion.div
            initial={reduced ? false : { x: '100%' }}
            animate={{ x: 0 }}
            exit={reduced ? { opacity: 0 } : { x: '100%' }}
            transition={reduced ? { duration: 0.01 } : { type: 'spring', stiffness: 400, damping: 36 }}
            className="relative z-10 flex h-full w-full max-w-[460px] flex-col bg-[var(--bg)] text-[var(--text)] shadow-2xl sm:border-l sm:border-[var(--line)]"
          >
            {/* Header matching mockup #5 */}
            <div className="flex items-center justify-between px-4 py-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  aria-label={copy.close}
                  className="-ml-1 flex h-9 w-9 items-center justify-center rounded-full text-[var(--text)] hover:bg-[var(--field)]"
                >
                  <ArrowLeft className="h-5 w-5" />
                </button>
                <h2 className="text-base font-extrabold">{copy.activityTitle}</h2>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleExportCsv}
                  aria-label={copy.exportCsv}
                  title={copy.exportCsv}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--text)] hover:bg-[var(--field)]"
                >
                  <Download className="h-[18px] w-[18px]" />
                </button>
                <button
                  type="button"
                  onClick={handleExportPdf}
                  aria-label={copy.exportPdf}
                  title={copy.exportPdf}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--text)] hover:bg-[var(--field)]"
                >
                  <FileText className="h-[18px] w-[18px]" />
                </button>
              </div>
            </div>

            {/* Underline filter tabs */}
            <div className="flex gap-5 border-b border-[var(--line)] px-5">
              {(['all', 'trades', 'cash'] as ActivityFilter[]).map((tab) => {
                const active = filter === tab;
                const label =
                  tab === 'all'
                    ? copy.filterAll
                    : tab === 'trades'
                      ? copy.filterTrades
                      : copy.filterCash;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setFilter(tab)}
                    className={`relative pb-2.5 text-sm font-bold transition-colors ${
                      active ? 'text-[var(--text)]' : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {label}
                    {active && (
                      <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[var(--text)]" />
                    )}
                  </button>
                );
              })}
            </div>

            {/* Day-grouped ledger rows */}
            <div className="flex-1 overflow-y-auto px-5 pb-safe">
              {grouped.length === 0 ? (
                <div className="py-16 text-center text-sm text-[var(--muted)]">
                  {copy.emptyActivity}
                </div>
              ) : (
                grouped.map(([day, rows]) => (
                  <div key={day} className="mt-5">
                    <div className="mb-1.5 text-xs font-semibold text-[var(--muted)]">{day}</div>
                    <div className="divide-y divide-[var(--line)]">
                      {rows.map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => setSelected(item)}
                          className="flex w-full items-center gap-3 py-3 text-left transition-colors hover:bg-[var(--field)]/35"
                        >
                          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[var(--field)] text-[var(--text)]">
                            {item.positive ? (
                              <ArrowDown className="h-4 w-4" />
                            ) : (
                              <ArrowUp className="h-4 w-4" />
                            )}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-bold text-[var(--text)]">
                              {item.title}
                            </div>
                            <div className="truncate text-xs text-[var(--muted)]">
                              {item.detail}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 text-sm font-extrabold proportional-nums ${
                              item.positive
                                ? 'text-[#00875F] dark:text-[#2EE6A6]'
                                : 'text-[var(--text)]'
                            }`}
                          >
                            {hideBalances ? '••••' : item.amountLabel}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </motion.div>

          {/* Receipt detail sheet when tapping any activity row */}
          <AnimatePresence>
            {selected && (
              <div
                className="fixed inset-0 z-[115] flex items-end justify-center sm:items-center sm:p-4"
                role="dialog"
                aria-modal="true"
                aria-label={copy.receiptTitle}
              >
                <motion.div
                  initial={reduced ? false : { opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setSelected(null)}
                  className="glass-backdrop fixed inset-0"
                />
                <motion.div
                  initial={reduced ? false : { y: 24, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={reduced ? { opacity: 0 } : { y: 16, opacity: 0 }}
                  className="relative z-10 w-full max-w-[400px] rounded-t-[20px] border border-[var(--line)] bg-[var(--surface)] p-5 pb-safe text-[var(--text)] shadow-2xl sm:rounded-[18px]"
                >
                  <div className="flex items-center justify-between">
                    <h3 className="text-base font-extrabold">{copy.receiptTitle}</h3>
                    <button
                      type="button"
                      onClick={() => setSelected(null)}
                      aria-label={copy.close}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--field)]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="mt-3 text-2xl font-extrabold proportional-nums">
                    {hideBalances ? '••••' : selected.amountLabel}
                  </div>
                  <div className="mt-1 text-xs font-semibold text-[var(--muted)]">
                    {selected.title}
                  </div>
                  <div className="mt-4 divide-y divide-[var(--line)] border-y border-[var(--line)] text-xs">
                    {selected.referenceId && (
                      <div className="flex justify-between py-2.5">
                        <span className="text-[var(--muted)]">{copy.reference}</span>
                        <span className="font-mono font-semibold">{selected.referenceId}</span>
                      </div>
                    )}
                    <div className="flex justify-between py-2.5">
                      <span className="text-[var(--muted)]">{copy.time}</span>
                      <span className="font-semibold">
                        {formatKigaliDate(selected.ts, locale)} · {formatKigaliTime(selected.ts)}
                      </span>
                    </div>
                    {selected.marketTitle && (
                      <div className="flex justify-between gap-4 py-2.5">
                        <span className="shrink-0 text-[var(--muted)]">{copy.market}</span>
                        <span className="text-right font-semibold">{selected.marketTitle}</span>
                      </div>
                    )}
                    {selected.qty !== undefined && (
                      <div className="flex justify-between py-2.5">
                        <span className="text-[var(--muted)]">{copy.quantity}</span>
                        <span className="font-semibold proportional-nums">{selected.qty}</span>
                      </div>
                    )}
                    {selected.price !== undefined && (
                      <div className="flex justify-between py-2.5">
                        <span className="text-[var(--muted)]">{copy.price}</span>
                        <span className="font-semibold proportional-nums">
                          {formatMoney(selected.price, locale)}
                        </span>
                      </div>
                    )}
                    {selected.fee !== undefined && (
                      <div className="flex justify-between py-2.5">
                        <span className="text-[var(--muted)]">{copy.fee}</span>
                        <span className="font-semibold proportional-nums">
                          {formatMoney(selected.fee, locale)}
                        </span>
                      </div>
                    )}
                    {selected.balanceBefore !== undefined && (
                      <div className="flex justify-between py-2.5">
                        <span className="text-[var(--muted)]">{copy.balanceBefore}</span>
                        <span className="font-semibold proportional-nums">
                          {hideBalances ? '••••' : formatMoney(selected.balanceBefore, locale)}
                        </span>
                      </div>
                    )}
                    {selected.balanceAfter !== undefined && (
                      <div className="flex justify-between py-2.5">
                        <span className="text-[var(--muted)]">{copy.balanceAfter}</span>
                        <span className="font-semibold proportional-nums">
                          {hideBalances ? '••••' : formatMoney(selected.balanceAfter, locale)}
                        </span>
                      </div>
                    )}
                    {selected.status && (
                      <div className="flex justify-between py-2.5">
                        <span className="text-[var(--muted)]">{copy.status}</span>
                        <span className="font-semibold capitalize">{selected.status}</span>
                      </div>
                    )}
                  </div>
                </motion.div>
              </div>
            )}
          </AnimatePresence>
        </div>
      )}
    </AnimatePresence>
  );
};
