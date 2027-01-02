import React from 'react';
import { formatVolumeContracts, translate, type Locale } from '../../i18n';
import { NbaTeamBadge } from '../../components/nba/NbaTeamBadge';
import { SportsLogo } from '../../components/sports/SportsLogo';
import { formatMultiplier, type BuilderEventCard, type BuilderOutcomeRow } from './types';

export interface ComboEventCardProps {
  card: BuilderEventCard;
  locale: Locale;
  expanded: boolean;
  isSelected: (row: BuilderOutcomeRow, pickNo: boolean) => boolean;
  onToggleOutcome: (row: BuilderOutcomeRow, pickNo: boolean) => void;
  onExpand: () => void;
}

export const ComboEventCard: React.FC<ComboEventCardProps> = ({
  card,
  locale,
  expanded,
  isSelected,
  onToggleOutcome,
  onExpand,
}) => {
  const visibleRows = expanded ? card.rows : card.rows.slice(0, 5);
  const hiddenCount = Math.max(0, card.rows.length - visibleRows.length);

  return (
    <article className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
      <div className="flex items-start justify-between gap-3 px-4 pt-3.5 pb-2.5">
        <div className="min-w-0">
          <h3 className="text-[14px] font-extrabold leading-snug text-[var(--text)]">
            {card.title}
          </h3>
          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] font-medium text-[var(--muted)]">
            {card.isLiveNow && (
              <span className="inline-flex items-center gap-1 font-extrabold uppercase text-[#EF4444]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#EF4444]" />
                LIVE
              </span>
            )}
            <span>{card.meta}</span>
          </div>
        </div>
        {card.isSampleData && (
          <span className="shrink-0 rounded-[5px] border border-[var(--line)] bg-[var(--field)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--muted)]">
            {translate(locale, 'badge.sampleData')}
          </span>
        )}
      </div>

      <div className="divide-y divide-[var(--line)]/50 px-4">
        {visibleRows.map((row) => {
          const yesActive = isSelected(row, false);
          const noActive = isSelected(row, true);
          return (
            <div
              key={row.selectionId}
              className="flex items-center justify-between gap-3 py-2.5"
            >
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                {row.logoSrc ? (
                  <SportsLogo
                    src={row.logoSrc}
                    alt={row.outcomeLabel}
                    fallbackCode={row.teamCode ?? 'MK'}
                    color={row.color}
                    pad={row.logoPad}
                    size="sm"
                  />
                ) : (
                  <NbaTeamBadge
                    teamCode={row.teamCode}
                    color={row.color}
                    size="sm"
                  />
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-extrabold text-[var(--text)]">
                    {row.outcomeLabel}
                  </div>
                  <div className="mt-1.5 h-[3px] w-full max-w-[260px] overflow-hidden rounded-full bg-[var(--field)]">
                    <div
                      className="h-full rounded-full transition-all"
                      style={{
                        width: `${Math.max(4, row.yesProb)}%`,
                        backgroundColor: '#00A870',
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="flex shrink-0 items-center gap-2">
                <span className="hidden text-[11px] font-medium tabular-nums text-[var(--muted)] sm:inline">
                  {formatMultiplier(row.yesProb)}
                </span>
                <button
                  type="button"
                  aria-pressed={yesActive}
                  onClick={() => onToggleOutcome(row, false)}
                  className={`h-8 min-w-[54px] rounded-[7px] border px-2.5 text-xs font-extrabold tabular-nums transition-all ${
                    yesActive
                      ? 'border-[#00A870] bg-[#00A870] text-white shadow-sm'
                      : 'border-[#00A870]/30 bg-[#00A870]/12 text-[#00875F] hover:bg-[#00A870]/22 dark:text-[#2EE6A6]'
                  }`}
                >
                  {row.yesProb}%
                </button>
                <button
                  type="button"
                  aria-pressed={noActive}
                  onClick={() => onToggleOutcome(row, true)}
                  className={`h-8 min-w-[54px] rounded-[7px] border px-2.5 text-xs font-extrabold tabular-nums transition-all ${
                    noActive
                      ? 'border-[#D92D20] bg-[#D92D20] text-white shadow-sm'
                      : 'border-[#D92D20]/30 bg-[#D92D20]/12 text-[#D92D20] hover:bg-[#D92D20]/22 dark:text-[#F97066]'
                  }`}
                >
                  {row.noProb}%
                </button>
              </div>
            </div>
          );
        })}
      </div>

      {hiddenCount > 0 && (
        <div className="px-4 py-2">
          <button
            type="button"
            onClick={onExpand}
            className="h-8 w-full rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
          >
            Show {hiddenCount} more
          </button>
        </div>
      )}

      <div className="flex items-center justify-between border-t border-[var(--line)]/60 px-4 py-2 text-[11px] font-medium text-[var(--muted)]">
        <span className="tabular-nums">
          {formatVolumeContracts(card.volumeContracts, locale)}
        </span>
        <span>{card.isSampleData ? 'Preview only' : 'Multi-leg eligible'}</span>
      </div>
    </article>
  );
};
