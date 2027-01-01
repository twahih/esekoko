import React from 'react';
import { ChevronRight, LayoutGrid, Trophy } from 'lucide-react';
import type { Locale } from '../../i18n';
import { MobileBottomSheet } from './MobileBottomSheet';

export interface SportsLeagueOption {
  key: string;
  label: string;
  count: number;
  icon?: React.ReactNode;
  accentColor?: string;
}

export interface SportsLeaguePickerSheetProps {
  open: boolean;
  onClose: () => void;
  locale: Locale;
  leagues: SportsLeagueOption[];
  selectedLeague: string;
  onSelectLeague: (key: string) => void;
}

/**
 * Mobile bottom sheet displaying all configured Sports leagues with fixture counts.
 * Triggered by the circular list button at the end of the mobile Sports league rail.
 */
export const SportsLeaguePickerSheet: React.FC<SportsLeaguePickerSheetProps> = ({
  open,
  onClose,
  locale,
  leagues,
  selectedLeague,
  onSelectLeague,
}) => {
  return (
    <MobileBottomSheet
      open={open}
      onClose={onClose}
      title={locale === 'fr' ? 'Sports' : locale === 'rw' ? 'Imikino' : 'Sports'}
      snap="half"
      bodyClassName="py-1"
      testId="sports-league-picker-sheet"
    >
      <div className="divide-y divide-[var(--line)]">
        {leagues.map((league) => {
          const active = selectedLeague === league.key;
          return (
            <button
              key={league.key}
              type="button"
              onClick={() => {
                onSelectLeague(league.key);
                onClose();
              }}
              className={`flex min-h-[56px] w-full items-center gap-3.5 px-4 py-2.5 text-left transition-colors active:bg-[var(--field)] ${
                active ? 'bg-[var(--primary)]/8' : ''
              }`}
            >
              <span
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] border border-[var(--line)] bg-[var(--field)] text-[var(--text)]"
                style={
                  league.accentColor
                    ? { backgroundColor: `${league.accentColor}1A`, borderColor: `${league.accentColor}38` }
                    : undefined
                }
              >
                {league.icon ??
                  (league.key === 'All' ? (
                    <LayoutGrid className="h-5 w-5 text-[var(--primary)]" />
                  ) : (
                    <Trophy className="h-5 w-5" />
                  ))}
              </span>
              <span className="min-w-0 flex-1">
                <span
                  className={`block truncate text-[15px] font-bold ${
                    active ? 'text-[var(--primary)]' : 'text-[var(--text)]'
                  }`}
                >
                  {league.label}
                </span>
                <span className="block text-xs font-medium tabular-nums text-[var(--muted)]">
                  {league.count}{' '}
                  {locale === 'fr'
                    ? league.count === 1
                      ? 'marché'
                      : 'marchés'
                    : locale === 'rw'
                      ? 'amasoko'
                      : league.count === 1
                        ? 'market'
                        : 'markets'}
                </span>
              </span>
              <ChevronRight className="h-4 w-4 shrink-0 text-[var(--muted)]" />
            </button>
          );
        })}
      </div>
    </MobileBottomSheet>
  );
};
