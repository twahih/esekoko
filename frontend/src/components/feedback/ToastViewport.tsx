import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { AlertTriangle, X } from 'lucide-react';
import { AnimatedStatusMark } from './AnimatedStatusMark';
import type { FeedbackTone, ToastItem } from './types';

interface ToastViewportProps {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}

const ACCENT_MAP: Record<FeedbackTone, string> = {
  success: 'border-l-[#00A870] text-[#00875F] dark:text-[#2EE6A6]',
  info: 'border-l-sky-500 text-sky-600 dark:text-sky-300',
  warning: 'border-l-amber-500 text-amber-600 dark:text-amber-300',
  error: 'border-l-rose-500 text-rose-600 dark:text-rose-300',
};

export const ToastViewport: React.FC<ToastViewportProps> = ({ toasts, onDismiss }) => {
  return (
    <div
      aria-live="polite"
      aria-atomic="false"
      className="pointer-events-none fixed bottom-20 left-1/2 z-[100] flex w-[calc(100%-24px)] max-w-md -translate-x-1/2 flex-col gap-2 md:bottom-6"
    >
      <AnimatePresence initial={false}>
        {toasts.map((item) => {
          return (
            <motion.div
              key={item.id}
              role={item.tone === 'error' || item.tone === 'warning' ? 'alert' : 'status'}
              initial={{ opacity: 0, y: 14, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.98 }}
              transition={{ duration: 0.16 }}
              className={`glass-toast pointer-events-auto flex items-start gap-2.5 rounded-[12px] border-l-[3px] px-3.5 py-2.5 text-[var(--text,var(--cc-text,#edf5f1))] ${ACCENT_MAP[item.tone]}`}
            >
              {item.tone === 'warning' ? (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AnimatedStatusMark
                  status={item.tone}
                  size="sm"
                  className="mt-0.5 h-[18px] w-[18px]"
                />
              )}
              <div className="min-w-0 flex-1 text-left">
                <div className="text-xs font-bold leading-snug text-[var(--text,var(--cc-text,#edf5f1))]">
                  {item.title}
                </div>
                {item.description && (
                  <div className="mt-0.5 text-[11px] leading-snug text-[var(--muted,var(--cc-muted,#9fb1a8))]">
                    {item.description}
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => onDismiss(item.id)}
                aria-label="Dismiss notification"
                className="shrink-0 rounded-[6px] p-0.5 text-[var(--muted,var(--cc-muted,#9fb1a8))] transition-colors hover:bg-[var(--field,var(--cc-field,#16231d))] hover:text-[var(--text,var(--cc-text,#edf5f1))]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
};
