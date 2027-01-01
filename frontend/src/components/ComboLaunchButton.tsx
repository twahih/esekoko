import React from 'react';

/** Crisp double-diamond icon matching the Kalshi COMBO mark. */
export const ComboDiamondIcon: React.FC<{ className?: string }> = ({ className = 'h-4 w-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.9"
    strokeLinecap="round"
    strokeLinejoin="round"
    className={className}
    aria-hidden="true"
  >
    <rect x="4" y="6.5" width="9.5" height="9.5" rx="1.6" transform="rotate(-45 4 11.25)" />
    <path d="M12.7 5.3 18.7 11.3a1.5 1.5 0 0 1 0 2.1l-6 6" />
  </svg>
);

interface ComboLaunchButtonProps {
  legCount?: number;
  label?: string;
  onClick: () => void;
  className?: string;
}

/**
 * Standalone pill CTA sitting directly above the right-rail trade ticket,
 * matching Kalshi's `COMBO` button that launches the full-screen Combo builder.
 */
export const ComboLaunchButton: React.FC<ComboLaunchButtonProps> = ({
  legCount = 0,
  label = 'COMBO',
  onClick,
  className = '',
}) => {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={legCount > 0 ? `Open Combo builder (${legCount} legs selected)` : 'Open Combo builder'}
      className={`group flex h-10 w-full items-center justify-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 text-[12px] font-extrabold uppercase tracking-[0.07em] text-[var(--text)] transition-colors hover:border-[var(--primary)]/60 hover:bg-[var(--field)] ${className}`}
    >
      <ComboDiamondIcon className="h-4 w-4 text-[var(--text)] transition-transform group-hover:scale-105" />
      <span>{label}</span>
      {legCount > 0 && (
        <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[var(--primary)] px-1.5 text-[10px] font-extrabold tabular-nums text-[var(--on-primary)]">
          {legCount}
        </span>
      )}
    </button>
  );
};
