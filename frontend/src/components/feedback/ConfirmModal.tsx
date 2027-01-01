import React, { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { AlertBanner } from './AlertBanner';
import type { ConfirmDialogConfig, FeedbackTone } from './types';

interface ConfirmModalProps {
  open: boolean;
  config: ConfirmDialogConfig | null;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

const ICON_MAP: Record<FeedbackTone, React.ComponentType<{ className?: string }>> = {
  success: CheckCircle2,
  info: Info,
  warning: AlertTriangle,
  error: AlertCircle,
};

const ICON_BG: Record<FeedbackTone, string> = {
  success: 'bg-[#00A870]/15 text-[#00875F] dark:text-[#2EE6A6]',
  info: 'bg-sky-500/15 text-sky-600 dark:text-sky-300',
  warning: 'bg-amber-500/15 text-amber-600 dark:text-amber-300',
  error: 'bg-rose-500/15 text-rose-600 dark:text-rose-300',
};

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open,
  config,
  busy = false,
  onConfirm,
  onCancel,
}) => {
  useEffect(() => {
    if (!open || busy) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, busy, onCancel]);

  const tone: FeedbackTone = config?.tone ?? (config?.destructive ? 'error' : 'info');
  const Icon = ICON_MAP[tone];

  return (
    <AnimatePresence>
      {open && config && (
        <div
          className="fixed inset-0 z-[90] flex items-end justify-center sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="esokoko-confirm-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.14 }}
            onClick={busy ? undefined : onCancel}
            className="glass-backdrop fixed inset-0"
          />
          <motion.div
            initial={{ opacity: 0, y: 18, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.98 }}
            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
            className="glass-modal relative z-10 w-full max-w-md overflow-hidden rounded-t-[16px] text-[var(--text,var(--cc-text,#edf5f1))] sm:rounded-[16px]"
          >
            <div className="flex items-start justify-between gap-3 px-5 pt-5 pb-3">
              <div className="flex items-start gap-3">
                <div
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] ${ICON_BG[tone]}`}
                >
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="esokoko-confirm-title"
                    className="text-base font-extrabold leading-tight text-[var(--text,var(--cc-text,#edf5f1))]"
                  >
                    {config.title}
                  </h2>
                  {config.description && (
                    <div className="mt-1 text-xs leading-relaxed text-[var(--muted,var(--cc-muted,#9fb1a8))]">
                      {config.description}
                    </div>
                  )}
                </div>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={onCancel}
                aria-label="Close dialog"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--muted,var(--cc-muted,#9fb1a8))] transition-colors hover:bg-[var(--field,var(--cc-field,#16231d))] hover:text-[var(--text,var(--cc-text,#edf5f1))] disabled:opacity-40"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3 px-5 pb-5">
              {config.details && config.details.length > 0 && (
                <div className="divide-y divide-[var(--line,var(--cc-line,#24352d))]/60 rounded-[12px] border border-[var(--line,var(--cc-line,#24352d))] bg-[var(--surface-subtle,var(--cc-bg,#0b130f))] px-3.5 py-1">
                  {config.details.map((row, idx) => (
                    <div
                      key={`${row.label}-${idx}`}
                      className="flex items-center justify-between gap-3 py-2 text-xs"
                    >
                      <span
                        className={
                          row.emphasis === 'primary'
                            ? 'font-bold text-[var(--text,var(--cc-text,#edf5f1))]'
                            : 'text-[var(--muted,var(--cc-muted,#9fb1a8))]'
                        }
                      >
                        {row.label}
                      </span>
                      <span
                        className={`text-right tabular-nums ${
                          row.emphasis === 'primary'
                            ? 'text-sm font-extrabold text-[var(--text,var(--cc-text,#edf5f1))]'
                            : row.emphasis === 'warning'
                              ? 'font-bold text-amber-600 dark:text-amber-300'
                              : 'font-semibold text-[var(--text,var(--cc-text,#edf5f1))]'
                        }`}
                      >
                        {row.value}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {config.callout && (
                <AlertBanner tone={config.callout.tone}>{config.callout.text}</AlertBanner>
              )}

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={onCancel}
                  className="h-10 flex-1 rounded-full border border-[var(--line,var(--cc-line,#24352d))] bg-[var(--surface,var(--cc-surface,#101915))] px-4 text-xs font-bold text-[var(--text,var(--cc-text,#edf5f1))] transition-colors hover:bg-[var(--field,var(--cc-field,#16231d))] disabled:opacity-45"
                >
                  {config.cancelLabel ?? 'Cancel'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={onConfirm}
                  className={`h-10 flex-[1.4] rounded-full px-4 text-xs font-extrabold text-white transition-colors disabled:opacity-50 ${
                    config.destructive
                      ? 'bg-[#D92D20] hover:bg-[#B42318]'
                      : tone === 'warning'
                        ? 'bg-[#00875F] hover:bg-[#00A870]'
                        : 'bg-[#00875F] hover:bg-[#00A870]'
                  }`}
                >
                  {busy ? 'Processing…' : (config.confirmLabel ?? 'Confirm')}
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
