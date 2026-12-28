import React from 'react';
import { MessageCircle } from 'lucide-react';
import { formatNumber } from '../../i18n';
import { NBA_TEAMS } from '../../sports/nbaMockData';
import type { NbaGame, NbaTicketSelection } from '../../sports/nbaTypes';
import { SportsLogo } from '../sports/SportsLogo';
import { NbaTeamBadge } from './NbaTeamBadge';

interface LiveNbaCardProps {
  game: NbaGame;
  selectedSelectionId?: string;
  onSelectOutcome?: (selection: NbaTicketSelection, openMobileSheet?: boolean) => void;
  onOpenGame: (gameId: string) => void;
}

export function makeNbaGameSelection(
  game: NbaGame,
  teamSide: 'away' | 'home'
): NbaTicketSelection {
  const away = NBA_TEAMS[game.awayTeam];
  const home = NBA_TEAMS[game.homeTeam];
  const team = teamSide === 'away' ? away : home;
  const prob = teamSide === 'away' ? game.awayProb : game.homeProb;
  return {
    id: `${game.id}:${team.code}`,
    kind: 'game',
    eventTitle: `${away.shortName} vs ${home.shortName}`,
    outcomeLabel: team.shortName,
    teamCode: team.code,
    logoSrc: `/assets/sports/nba/${team.code}.png`,
    color: team.primaryColor,
    yesProb: prob,
    subtitle:
      game.status === 'live' && game.livePeriod
        ? `LIVE ${game.livePeriod} · NBA`
        : `${game.dateTimeLabel} · NBA`,
    side: 'yes',
  };
}

export const LiveNbaCard: React.FC<LiveNbaCardProps> = ({
  game,
  selectedSelectionId,
  onSelectOutcome,
  onOpenGame,
}) => {
  const away = NBA_TEAMS[game.awayTeam];
  const home = NBA_TEAMS[game.homeTeam];
  if (!away || !home) return null;

  const awaySel = makeNbaGameSelection(game, 'away');
  const homeSel = makeNbaGameSelection(game, 'home');
  const awayActive = selectedSelectionId === awaySel.id;
  const homeActive = selectedSelectionId === homeSel.id;

  return (
    <article
      onClick={() => onOpenGame(game.id)}
      style={{
        backgroundImage:
          'radial-gradient(280px 130px at 0% 0%, rgba(239, 68, 68, 0.14), transparent 72%)',
      }}
      className="group cursor-pointer overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)] transition-colors hover:border-[#EF4444]/40"
    >
      {/* Card Header: NBA mark + Title + Pulsing LIVE red dot & period clock */}
      <div className="flex items-center gap-3 px-4 pt-3.5 pb-2.5">
        <SportsLogo
          src="/assets/sports/leagues/nba.png"
          alt="NBA"
          fallbackCode="NBA"
          color="#1D428A"
          size="md"
          rounded="square"
        />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-extrabold text-[var(--text)] group-hover:underline">
            {away.shortName} vs {home.shortName}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-bold">
            <span className="relative flex h-2 w-2 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#EF4444] opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-[#EF4444]" />
            </span>
            <span className="tabular-nums text-[#EF4444]">
              {game.livePeriod ?? 'LIVE'}
            </span>
            <span className="font-semibold text-[var(--muted)]">NBA</span>
          </div>
        </div>
      </div>

      {/* Team Rows: Logo + Name + Team Color Bar + Live Score + Probability Pill */}
      <div className="space-y-1 px-4 pb-3">
        {(
          [
            {
              team: away,
              score: game.awayScore ?? 0,
              prob: game.awayProb,
              sel: awaySel,
              active: awayActive,
            },
            {
              team: home,
              score: game.homeScore ?? 0,
              prob: game.homeProb,
              sel: homeSel,
              active: homeActive,
            },
          ] as const
        ).map(({ team, score, prob, sel, active }) => (
          <div
            key={team.code}
            onClick={(e) => {
              e.stopPropagation();
              if (onSelectOutcome) {
                onSelectOutcome(sel, false);
              } else {
                onOpenGame(game.id);
              }
            }}
            className={`flex cursor-pointer items-center gap-3 rounded-[10px] px-2 py-2 transition-colors ${
              active ? 'bg-[var(--field)]/80' : 'hover:bg-[var(--field)]/45'
            }`}
          >
            <NbaTeamBadge teamCode={team.code} size="md" />

            <div className="min-w-0 flex-1">
              <div className="truncate text-xs font-extrabold text-[var(--text)] sm:text-[13px]">
                {team.shortName}
              </div>
              <div className="mt-1.5 h-[3px] w-full max-w-[300px] overflow-hidden rounded-full bg-[var(--field)]">
                <div
                  className="h-full rounded-full transition-all duration-300"
                  style={{
                    width: `${Math.max(4, prob)}%`,
                    backgroundColor: team.primaryColor,
                  }}
                />
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-3">
              <span className="min-w-[24px] text-right text-sm font-extrabold tabular-nums text-[var(--text)]">
                {score}
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  if (onSelectOutcome) {
                    onSelectOutcome(sel, window.innerWidth < 1024);
                  } else {
                    onOpenGame(game.id);
                  }
                }}
                className={`flex h-9 min-w-[64px] items-center justify-center rounded-full border text-xs font-extrabold tabular-nums transition-colors whitespace-nowrap ${
                  active
                    ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]'
                    : 'border-[var(--primary)]/50 bg-[var(--primary)]/8 text-[var(--primary)] hover:bg-[var(--primary)]/18'
                }`}
              >
                {prob}%
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Footer: Volume & Comment Count */}
      <div className="flex items-center justify-between border-t border-[var(--line)]/60 px-4 py-2 text-[11px] font-medium text-[var(--muted)]">
        <span className="tabular-nums">${formatNumber(game.volumeContracts, 'en')} vol</span>
        <span className="inline-flex items-center gap-1 tabular-nums">
          <MessageCircle className="h-3.5 w-3.5" />
          <span>{game.commentsLabel ?? game.tradersLabel ?? '1.2K'}</span>
        </span>
      </div>
    </article>
  );
};
