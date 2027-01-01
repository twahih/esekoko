import React from 'react';
import { MessageCircle } from 'lucide-react';
import { formatVolumeContracts, type Locale } from '../../i18n';
import { getTeamDisplayMeta } from '../../sports/nbaBackendBridge';
import type { NbaGame, NbaTicketSelection } from '../../sports/nbaTypes';
import { SportsLogo } from '../sports/SportsLogo';
import { NbaTeamBadge } from './NbaTeamBadge';

interface LiveNbaCardProps {
  game: NbaGame;
  selectedSelectionId?: string;
  isSampleData?: boolean;
  locale?: Locale;
  onSelectOutcome?: (selection: NbaTicketSelection, openMobileSheet?: boolean) => void;
  onOpenGame: (gameId: string) => void;
}

export function makeNbaGameSelection(
  game: NbaGame,
  teamSide: 'away' | 'home',
  actionSide: 'yes' | 'no' = 'yes'
): NbaTicketSelection {
  const away = getTeamDisplayMeta(game.awayTeam);
  const home = getTeamDisplayMeta(game.homeTeam);
  const team = teamSide === 'away' ? away : home;
  const ticketSide: 'yes' | 'no' =
    teamSide === 'away' ? (actionSide === 'yes' ? 'no' : 'yes') : actionSide;
  const yesProb =
    teamSide === 'away'
      ? Math.max(1, Math.min(99, 100 - game.awayProb))
      : Math.max(1, Math.min(99, game.homeProb));
  const cleanDateTime =
    game.dateTimeLabel && game.dateTimeLabel !== 'Scheduled · NBA'
      ? game.dateTimeLabel
      : 'Schedule TBD';
  return {
    id: `${game.id}:${team.code}`,
    kind: 'game',
    eventTitle: `${away.shortName} vs ${home.shortName}`,
    outcomeLabel: team.shortName,
    teamCode: team.code,
    logoSrc: `/assets/sports/nba/${team.code}.png`,
    color: team.primaryColor,
    yesProb,
    askYes: game.askYes,
    askNo: game.askNo,
    bestYesBid: game.bestYesBid,
    bestNoBid: game.bestNoBid,
    yesLabel: {
      en: home.shortName,
      fr: home.shortName,
      rw: home.shortName,
    },
    noLabel: {
      en: away.shortName,
      fr: away.shortName,
      rw: away.shortName,
    },
    yesCondition: {
      en: `if ${home.shortName} wins`,
      fr: `si ${home.shortName} gagne`,
      rw: `niba ${home.shortName} itsinze`,
    },
    noCondition: {
      en: `if ${away.shortName} wins`,
      fr: `si ${away.shortName} gagne`,
      rw: `niba ${away.shortName} itsinze`,
    },
    subtitle:
      game.status === 'live' && game.livePeriod
        ? `LIVE ${game.livePeriod} · NBA`
        : game.status === 'final'
          ? `FINAL (${game.awayScore ?? 0}–${game.homeScore ?? 0}) · NBA`
          : `${cleanDateTime} · NBA`,
    side: ticketSide,
    backendGameId: game.backendGameId,
    backendMarketId: game.backendMarketId,
  };
}

export const LiveNbaCard: React.FC<LiveNbaCardProps> = ({
  game,
  selectedSelectionId,
  isSampleData = false,
  locale = 'en',
  onSelectOutcome,
  onOpenGame,
}) => {
  const away = getTeamDisplayMeta(game.awayTeam);
  const home = getTeamDisplayMeta(game.homeTeam);

  const awaySel = makeNbaGameSelection(game, 'away');
  const homeSel = makeNbaGameSelection(game, 'home');
  const awayActive = selectedSelectionId === awaySel.id;
  const homeActive = selectedSelectionId === homeSel.id;

  return (
    <article
      onClick={() => onOpenGame(game.id)}
      style={
        isSampleData
          ? undefined
          : {
              backgroundImage:
                'radial-gradient(280px 130px at 0% 0%, rgba(239, 68, 68, 0.14), transparent 72%)',
            }
      }
      className={`group cursor-pointer overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)] transition-colors ${
        isSampleData ? 'hover:border-[var(--muted)]/55' : 'hover:border-[#EF4444]/40'
      }`}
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
            {isSampleData ? (
              <span className="text-[var(--muted)]">Sample data</span>
            ) : (
              <>
                <span className="relative flex h-2 w-2 shrink-0">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#EF4444] opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-[#EF4444]" />
                </span>
                <span className="tabular-nums text-[#EF4444]">
                  {game.livePeriod ?? 'LIVE'}
                </span>
              </>
            )}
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
              score: game.awayScore,
              prob: game.hasLiveQuote || game.status === 'final' ? game.awayProb : null,
              sel: awaySel,
              active: awayActive,
            },
            {
              team: home,
              score: game.homeScore,
              prob: game.hasLiveQuote || game.status === 'final' ? game.homeProb : null,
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
                    width: `${prob !== null ? Math.max(4, prob) : 0}%`,
                    backgroundColor: team.primaryColor,
                  }}
                />
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-3">
              <span className="min-w-[24px] text-right text-sm font-extrabold tabular-nums text-[var(--text)]">
                {score !== undefined ? score : '—'}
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
                {prob !== null ? `${prob}%` : '—'}
              </button>
            </div>
          </div>
        ))}
      </div>

      {/* Footer: Volume & Comment Count */}
      <div className="flex items-center justify-between border-t border-[var(--line)]/60 px-4 py-2 text-[11px] font-medium text-[var(--muted)]">
        <span className="tabular-nums">
          {game.volumeContracts > 0
            ? formatVolumeContracts(game.volumeContracts, locale)
            : game.hasLiveQuote
              ? 'Live book'
              : 'No trades yet'}
        </span>
        {(game.commentsLabel || game.tradersLabel) && (
          <span className="inline-flex items-center gap-1 tabular-nums">
            <MessageCircle className="h-3.5 w-3.5" />
            <span>{game.commentsLabel ?? game.tradersLabel}</span>
          </span>
        )}
      </div>
    </article>
  );
};
