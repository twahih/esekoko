import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Check, Copy, X } from 'lucide-react';
import { AnimatedStatusMark } from './AnimatedStatusMark';
import type { TransactionResultConfig, TransactionResultStatus } from './types';

interface TransactionResultModalProps {
  open: boolean;
  config: TransactionResultConfig | null;
  onClose: () => void;
}

const STATUS_TEXT_COLOR: Record<TransactionResultStatus, string> = {
  success: 'text-[#00875F] dark:text-[#2EE6A6]',
  pending: 'text-amber-600 dark:text-amber-400',
  error: 'text-[#D92D20] dark:text-[#F87171]',
  info: 'text-sky-600 dark:text-sky-400',
};

const PRIMARY_BTN_CLASS: Record<TransactionResultStatus, string> = {
  success:
    'btn-crystal-primary bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)]',
  pending:
    'bg-[var(--text)] text-[var(--bg)] hover:opacity-90',
  error:
    'bg-[#D92D20] text-white hover:bg-[#B42318]',
  info:
    'bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)]',
};

/**
 * Reusable fintech-grade transaction confirmation receipt.
 * Renders as a centered modal on desktop and a smooth spring bottom sheet on mobile.
 */
export const TransactionResultModal: React.FC<TransactionResultModalProps> = ({
  open,
  config,
  onClose,
}) => {
  const reduced = useReducedMotion();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setCopied(false);
  }, [open, config?.referenceId]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  const handleCopyRef = async () => {
    if (!config?.referenceId) return;
    try {
      await navigator.clipboard?.writeText(config.referenceId);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors in restricted browsers
    }
  };

  return (
    <AnimatePresence>
      {open && config && (
        <div
          className="fixed inset-0 z-[110] flex items-end justify-center sm:items-center sm:p-4"
          role={config.status === 'error' ? 'alertdialog' : 'dialog'}
          aria-modal="true"
          aria-labelledby="esekoko-result-title"
          data-testid="transaction-result-modal"
          data-status={config.status}
        >
          <motion.div
            initial={reduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="glass-backdrop fixed inset-0"
          />

          <motion.div
            initial={reduced ? false : { opacity: 0, y: 32, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduced ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.97 }}
            transition={
              reduced
                ? { duration: 0.01 }
                : { type: 'spring', stiffness: 400, damping: 32 }
            }
            className="glass-modal relative z-10 w-full max-w-[420px] overflow-hidden rounded-t-[24px] px-5 pb-safe pt-3 text-[var(--text)] sm:rounded-[20px] sm:p-6"
          >
            {/* Mobile grab handle */}
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--muted)]/35 sm:hidden" />

            {/* Close button */}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close confirmation"
              className="absolute right-3.5 top-3.5 flex h-9 w-9 items-center justify-center rounded-full text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)]"
            >
              <X className="h-4 w-4" />
            </button>

            {/* Centered animated status mark + hero hierarchy */}
            <div className="flex flex-col items-center pt-2 text-center">
              <AnimatedStatusMark status={config.status} size="lg" />

              <span
                className={`mt-4 text-xs font-extrabold uppercase tracking-[0.06em] ${STATUS_TEXT_COLOR[config.status]}`}
              >
                {config.statusLabel}
              </span>

              <h2
                id="esekoko-result-title"
                className="heading-tight mt-1 text-[20px] font-extrabold leading-tight text-[var(--text)]"
                style={{ textWrap: 'balance' }}
              >
                {config.title}
              </h2>

              {config.amount && (
                <div
                  data-testid="transaction-result-amount"
                  className="mt-2 text-[32px] font-extrabold leading-none tracking-[-0.025em] proportional-nums text-[var(--text)]"
                >
                  {config.amount}
                </div>
              )}

              {config.subtitle && (
                <p className="mt-2 max-w-[34ch] text-xs leading-relaxed text-[var(--muted)] sm:text-[13px]">
                  {config.subtitle}
                </p>
              )}
            </div>

            {/* Key-value receipt ledger */}
            {((config.details && config.details.length > 0) || config.referenceId) && (
              <div className="mt-5 divide-y divide-[var(--line)]/80 border-y border-[var(--line)]">
                {config.details?.map((row, idx) => (
                  <div
                    key={`${row.label}-${idx}`}
                    className="flex items-center justify-between gap-3 py-2.5 text-xs sm:text-[13px]"
                  >
                    <span
                      className={
                        row.emphasis === 'primary'
                          ? 'font-bold text-[var(--text)]'
                          : 'font-medium text-[var(--muted)]'
                      }
                    >
                      {row.label}
                    </span>
                    <span
                      className={`text-right proportional-nums ${
                        row.emphasis === 'primary'
                          ? 'font-extrabold text-[var(--text)]'
                          : row.emphasis === 'warning'
                            ? 'font-bold text-amber-600 dark:text-amber-400'
                            : 'font-semibold text-[var(--text)]'
                      }`}
                    >
                      {row.value}
                    </span>
                  </div>
                ))}

                {config.referenceId && (
                  <div className="flex items-center justify-between gap-3 py-2.5 text-xs">
                    <span className="font-medium text-[var(--muted)]">
                      {config.referenceLabel ?? 'Reference'}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyRef()}
                      className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[var(--text)] transition-colors hover:text-[var(--primary)]"
                    >
                      <span>{copied ? (config.copiedLabel ?? 'Copied') : config.referenceId}</span>
                      {copied ? (
                        <Check className="h-3.5 w-3.5 text-[var(--primary)]" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-[var(--muted)]" />
                      )}
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* Action buttons */}
            <div className="mt-5 flex flex-col gap-2 pb-2 sm:pb-0">
              <button
                type="button"
                data-testid="transaction-result-primary"
                onClick={() => {
                  const action = config.onPrimaryAction;
                  onClose();
                  action?.();
                }}
                className={`flex h-12 w-full items-center justify-center rounded-[12px] px-4 text-sm font-extrabold transition-colors ${PRIMARY_BTN_CLASS[config.status]}`}
              >
                {config.primaryLabel ?? 'Done'}
              </button>

              {config.secondaryAction && (
                <button
                  type="button"
                  data-testid="transaction-result-secondary"
                  onClick={() => {
                    const action = config.secondaryAction?.onClick;
                    onClose();
                    action?.();
                  }}
                  className="flex h-11 w-full items-center justify-center rounded-[12px] border border-[var(--line)] bg-transparent px-4 text-xs font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)]"
                >
                  {config.secondaryAction.label}
                </button>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
