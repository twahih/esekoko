import React from 'react';

export interface UnifiedMatchupTeam {
  code: string;
  badge: React.ReactNode;
  score?: number | string | null;
}

export interface UnifiedMatchupStripProps {
  status: 'upcoming' | 'live' | 'final' | string;
  away: UnifiedMatchupTeam;
  home: UnifiedMatchupTeam;
  /** Top eyebrow for scheduled fixtures (e.g. "Thu, Dec 31" or "Matchweek 16") */
  heading?: string;
  /** Bold center readout for scheduled fixtures (e.g. "2:00 AM" or "5 Jan 2027") */
  timeLabel?: string;
  /** Subtitle under timeLabel if desired */
  subLabel?: string;
  /** Live clock / period label (e.g. "Q3 · 4:12") */
  livePeriod?: string;
  /** Final date label */
  finalDateLabel?: string;
  /** Optional period score breakdown pills */
  periods?: Array<{ label: string; away: string | number; home: string | number }>;
  /** Optional live play-by-play note */
  lastPlay?: string;
}

export const UnifiedMatchupStrip: React.FC<UnifiedMatchupStripProps> = ({
  status,
  away,
  home,
  heading,
  timeLabel,
  subLabel,
  livePeriod,
  finalDateLabel,
  periods,
  lastPlay,
}) => {
  const isLive = status === 'live';
  const isFinal = status === 'final' || status === 'finished' || status === 'completed';
  const hasScores =
    away.score !== undefined &&
    away.score !== null &&
    home.score !== undefined &&
    home.score !== null;

  return (
    <div
      className={isLive ? 'pb-3 pt-3' : 'pb-6 pt-3'}
      style={
        isLive
          ? {
              backgroundImage:
                'radial-gradient(420px 140px at 50% 0%, rgba(239, 68, 68, 0.08), transparent 78%)',
            }
          : undefined
      }
    >
      {isLive ? (
        <div className="mb-2.5 flex items-center justify-center gap-2 text-[11px] font-extrabold tracking-[0.04em]">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#EF4444] opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-[#EF4444]" />
          </span>
          <span className="text-[#EF4444]">LIVE</span>
          {livePeriod && <span className="tabular-nums text-[var(--muted)]">{livePeriod}</span>}
        </div>
      ) : isFinal ? (
        <div className="mb-2.5 flex items-center justify-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.05em]">
          <span className="rounded-[5px] border border-[var(--line)] bg-[var(--field)] px-2 py-0.5 text-[var(--text)]">
            FINAL
          </span>
          {finalDateLabel && <span className="text-[var(--muted)]">{finalDateLabel}</span>}
        </div>
      ) : null}

      <div className="mx-auto flex max-w-[400px] items-center justify-center gap-8 sm:gap-12">
        <div className="flex flex-col items-center gap-1.5 text-center">
          {away.badge}
          <span className="text-[11px] font-extrabold tracking-[0.05em] text-[var(--text)]">
            {away.code}
          </span>
        </div>

        {(isLive || isFinal) && hasScores ? (
          <div className="flex items-center gap-3 text-4xl font-extrabold tabular-nums tracking-tight text-[var(--text)] sm:text-[42px]">
            <span
              className={
                isFinal && Number(home.score) > Number(away.score)
                  ? 'text-[var(--muted)]'
                  : 'text-[var(--text)]'
              }
            >
              {away.score}
            </span>
            <span className="text-2xl text-[var(--muted)]">-</span>
            <span
              className={
                isFinal && Number(away.score) > Number(home.score)
                  ? 'text-[var(--muted)]'
                  : 'text-[var(--text)]'
              }
            >
              {home.score}
            </span>
          </div>
        ) : (
          <div className="text-center">
            <div className="text-xs font-bold text-[var(--text)]">
              {heading ?? 'Scheduled'}
            </div>
            <div className="mt-1 text-2xl font-extrabold tabular-nums tracking-tight text-[var(--text)] sm:text-[26px]">
              {timeLabel ?? 'TBD'}
            </div>
            {subLabel && (
              <div className="mt-0.5 text-[11px] font-medium text-[var(--muted)]">
                {subLabel}
              </div>
            )}
          </div>
        )}

        <div className="flex flex-col items-center gap-1.5 text-center">
          {home.badge}
          <span className="text-[11px] font-extrabold tracking-[0.05em] text-[var(--text)]">
            {home.code}
          </span>
        </div>
      </div>

      {periods && periods.length > 0 && (
        <div className="mx-auto mt-3 flex max-w-[360px] items-center justify-center gap-3 text-[11px] tabular-nums text-[var(--muted)]">
          {periods.map((p, idx) => (
            <div
              key={`${p.label}-${idx}`}
              className="rounded-[6px] border border-[var(--line)]/70 bg-[var(--surface-subtle)] px-2 py-1 text-center"
            >
              <div className="text-[9px] font-bold uppercase">{p.label}</div>
              <div className="font-bold text-[var(--text)]">
                {p.away}–{p.home}
              </div>
            </div>
          ))}
        </div>
      )}

      {isLive && lastPlay && (
        <div className="mt-3 text-xs text-[var(--muted)]">
          <strong className="font-bold text-[var(--text)]">Last play</strong> · {lastPlay}
        </div>
      )}
    </div>
  );
};
