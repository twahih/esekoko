import React from 'react';
import { Bookmark, PlayCircle } from 'lucide-react';
import type { Locale } from '../i18n';
import { getDiscoveryCopy } from './predictionMath';

export interface DiscoverySwitcherProps {
  active: 'today' | 'markets';
  locale: Locale;
  announcement?: string;
  showSubLinks?: boolean;
  activeSub?: 'today' | 'watch' | 'following';
  onSelectToday: () => void;
  onSelectMarkets: () => void;
  onSelectWatch?: () => void;
  onSelectFollowing?: () => void;
}

/**
 * Dual-affordance Today | Markets segmented switcher (tap-first, keyboard & SR accessible).
 */
export const DiscoverySwitcher: React.FC<DiscoverySwitcherProps> = ({
  active,
  locale,
  announcement = '',
  showSubLinks = false,
  activeSub,
  onSelectToday,
  onSelectMarkets,
  onSelectWatch,
  onSelectFollowing,
}) => {
  const copy = getDiscoveryCopy(locale);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2.5">
      <div
        role="tablist"
        aria-label="Primary view"
        data-testid="today-markets-switcher"
        className="inline-flex min-h-[40px] items-center rounded-[10px] border border-[var(--line)] bg-[var(--field)] p-0.5"
      >
        <button
          type="button"
          role="tab"
          aria-selected={active === 'today'}
          onClick={onSelectToday}
          className={`min-h-[36px] rounded-[8px] px-4 text-xs font-bold transition-colors ${
            active === 'today'
              ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
              : 'text-[var(--muted)] hover:text-[var(--text)]'
          }`}
        >
          {copy.today}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={active === 'markets'}
          onClick={onSelectMarkets}
          className={`min-h-[36px] rounded-[8px] px-4 text-xs font-bold transition-colors ${
            active === 'markets'
              ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
              : 'text-[var(--muted)] hover:text-[var(--text)]'
          }`}
        >
          {copy.markets}
        </button>
      </div>

      {showSubLinks && (
        <div className="flex items-center gap-1.5">
          {onSelectWatch && (
            <button
              type="button"
              onClick={onSelectWatch}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-[8px] border px-3 text-xs font-semibold transition-colors ${
                activeSub === 'watch'
                  ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--primary)]'
                  : 'border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <PlayCircle className="h-3.5 w-3.5" />
              <span>{copy.watch}</span>
            </button>
          )}
          {onSelectFollowing && (
            <button
              type="button"
              onClick={onSelectFollowing}
              className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-[8px] border px-3 text-xs font-semibold transition-colors ${
                activeSub === 'following'
                  ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--primary)]'
                  : 'border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <Bookmark className="h-3.5 w-3.5" />
              <span>{copy.following}</span>
            </button>
          )}
        </div>
      )}

      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>
    </div>
  );
};
