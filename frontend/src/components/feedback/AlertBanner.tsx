import React from 'react';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import type { FeedbackTone } from './types';

interface AlertBannerProps {
  tone?: FeedbackTone;
  title?: string;
  children: React.ReactNode;
  onDismiss?: () => void;
  className?: string;
}

const TONE_STYLES: Record<FeedbackTone, string> = {
  success:
    'border-[#00A870]/35 bg-[#00A870]/10 text-[#045C3E] dark:border-[#2EE6A6]/30 dark:bg-[#00A870]/15 dark:text-[#9FF2D3]',
  info:
    'border-sky-500/35 bg-sky-500/10 text-sky-900 dark:border-sky-400/30 dark:bg-sky-500/15 dark:text-sky-200',
  warning:
    'border-amber-500/40 bg-amber-500/10 text-amber-950 dark:border-amber-400/35 dark:bg-amber-500/15 dark:text-amber-200',
  error:
    'border-rose-500/40 bg-rose-500/10 text-rose-900 dark:border-rose-400/35 dark:bg-rose-500/15 dark:text-rose-200',
};

const ICONS: Record<FeedbackTone, React.ComponentType<{ className?: string }>> = {
  success: CheckCircle2,
  info: Info,
  warning: AlertTriangle,
  error: AlertCircle,
};

export const AlertBanner: React.FC<AlertBannerProps> = ({
  tone = 'info',
  title,
  children,
  onDismiss,
  className = '',
}) => {
  const Icon = ICONS[tone];
  const role = tone === 'error' || tone === 'warning' ? 'alert' : 'status';

  return (
    <div
      role={role}
      className={`flex items-start gap-2.5 rounded-[10px] border px-3.5 py-2.5 text-xs leading-snug ${TONE_STYLES[tone]} ${className}`}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0 opacity-90" />
      <div className="min-w-0 flex-1">
        {title && <div className="font-bold">{title}</div>}
        <div className={title ? 'mt-0.5 opacity-95' : 'font-medium'}>{children}</div>
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss message"
          className="shrink-0 rounded-[6px] p-0.5 opacity-70 transition-opacity hover:opacity-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
};
