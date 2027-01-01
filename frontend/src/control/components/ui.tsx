import { Moon, Sun, X } from 'lucide-react';
import { useEffect, type ReactNode } from 'react';
import type { ControlTheme } from '../theme';

export function ThemeToggle({
  theme,
  onToggle,
  compact = false,
}: {
  theme: ControlTheme;
  onToggle: () => void;
  compact?: boolean;
}) {
  const isDark = theme === 'dark';
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
      title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
      className="h-8 px-2.5 rounded-[6px] border border-[var(--cc-border)] bg-[var(--cc-surface)] hover:bg-[var(--cc-surface-subtle)] text-[var(--cc-muted)] hover:text-[var(--cc-ink)] inline-flex items-center gap-1.5 text-[12px] font-medium cursor-pointer cc-transition"
    >
      {isDark ? <Sun className="h-3.5 w-3.5 text-[var(--cc-primary)]" /> : <Moon className="h-3.5 w-3.5" />}
      {!compact && <span className="hidden sm:inline">{isDark ? 'Light' : 'Dark'}</span>}
    </button>
  );
}

export function PageHeader({
  title,
  subtitle,
  actions,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-[20px] font-bold tracking-[-0.02em] text-[var(--cc-ink)]">
          {title}
        </h1>
        {subtitle && (
          <p className="mt-0.5 text-[13px] text-[var(--cc-muted)] max-w-[780px]">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function StatusBanner({
  tone,
  children,
}: {
  tone: 'error' | 'ok' | 'warn' | 'info';
  children: ReactNode;
}) {
  const cls =
    tone === 'error'
      ? 'cc-banner-error'
      : tone === 'ok'
        ? 'cc-banner-ok'
        : tone === 'warn'
          ? 'cc-banner-warn'
          : 'cc-banner-info';
  return (
    <div role={tone === 'error' ? 'alert' : undefined} className={`px-3.5 py-2.5 text-[12px] ${cls}`}>
      {children}
    </div>
  );
}

export function ModalShell({
  open,
  title,
  onClose,
  maxWidthClass = 'max-w-[480px]',
  children,
}: {
  open: boolean;
  title: ReactNode;
  onClose: () => void;
  maxWidthClass?: string;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="cc-glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`cc-glass-modal w-full ${maxWidthClass} overflow-hidden rounded-[12px]`}
      >
        <div className="px-5 py-3.5 cc-card-header flex items-center justify-between gap-3">
          <h2 className="text-[15px] font-bold text-[var(--cc-ink)]">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1 text-[var(--cc-subtle)] hover:text-[var(--cc-ink)] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}
