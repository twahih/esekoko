import React, { useMemo, useState } from 'react';
import { Users } from 'lucide-react';
import { formatNumber } from '../../i18n';
import {
  LEAGUE_BY_ID,
  LEAGUE_MARKETS,
  makeLeagueSelection,
} from '../../sports/leaguesData';
import { formatNbaMultiplier } from '../../sports/nbaMockData';
import type { NbaTicketSelection } from '../../sports/nbaTypes';
import { SportsLogo } from './SportsLogo';

interface LeagueHubViewProps {
  leagueId: string;
  selectedSelectionId: string;
  onSelectOutcome: (selection: NbaTicketSelection, openMobileSheet?: boolean) => void;
}

export const LeagueHubView: React.FC<LeagueHubViewProps> = ({
  leagueId,
  selectedSelectionId,
  onSelectOutcome,
}) => {
  const [filterKind, setFilterKind] = useState<'all' | 'game' | 'futures'>('all');
  const [sortBy, setSortBy] = useState<'volume' | 'closing'>('volume');

  const league = LEAGUE_BY_ID[leagueId];

  const cards = useMemo(() => {
    const list = LEAGUE_MARKETS.filter(
      (c) =>
        c.leagueId === leagueId &&
        (filterKind === 'all' || c.kind === filterKind)
    );
    return [...list].sort((a, b) =>
      sortBy === 'volume'
        ? b.volumeContracts - a.volumeContracts
        : a.closesLabel.localeCompare(b.closesLabel)
    );
  }, [leagueId, filterKind, sortBy]);

  if (!league) return null;

  const gameCount = LEAGUE_MARKETS.filter((c) => c.leagueId === leagueId && c.kind === 'game').length;
  const futuresCount = LEAGUE_MARKETS.filter((c) => c.leagueId === leagueId && c.kind === 'futures').length;

  return (
    <div className="min-w-0 space-y-5">
      {/* Header matching screenshot */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <SportsLogo
            src={league.logoSrc}
            alt={league.label}
            fallbackCode={league.fallbackCode}
            color={league.fallbackColor}
            pad={league.logoPad}
            size="lg"
            rounded="square"
          />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="heading-tight truncate text-2xl text-[var(--text)] sm:text-[28px]">
                {league.label}
              </h1>
              <span className="rounded-[6px] border border-[var(--line)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--muted)]">
                UI Preview
              </span>
            </div>
            <div className="text-xs font-medium text-[var(--muted)]">
              {league.region} · {league.sport}
            </div>
          </div>
        </div>

        <select
          aria-label="Sort markets"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as 'volume' | 'closing')}
          className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] focus:outline-none"
        >
          <option value="volume">Sort: Highest volume</option>
          <option value="closing">Sort: Closing soon</option>
        </select>
      </div>

      {/* Category sub-pills matching screenshot */}
      <div className="no-scrollbar flex items-center gap-2 overflow-x-auto pb-1">
        {(
          [
            { id: 'all', label: `All (${gameCount + futuresCount})` },
            ...(gameCount > 0 ? [{ id: 'game' as const, label: `Matches (${gameCount})` }] : []),
            ...(futuresCount > 0 ? [{ id: 'futures' as const, label: `Futures & Titles (${futuresCount})` }] : []),
          ] satisfies Array<{ id: 'all' | 'game' | 'futures'; label: string }>
        ).map((pill) => {
          const active = filterKind === pill.id;
          return (
            <button
              key={pill.id}
              type="button"
              onClick={() => setFilterKind(pill.id)}
              className={`shrink-0 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-xs font-bold transition-colors ${
                active
                  ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                  : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {pill.label}
            </button>
          );
        })}
      </div>

      {/* Cards matching reference Champions League / EPL layout */}
      {cards.length === 0 ? (
        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-12 text-center text-sm text-[var(--muted)]">
          No markets in this filter yet.
        </div>
      ) : (
        <div className="space-y-4">
          {cards.map((card) => {
            const isLive = card.subtitle.toUpperCase().startsWith('LIVE');
            return (
              <article
                key={card.id}
                style={
                  isLive
                    ? {
                        backgroundImage:
                          'radial-gradient(280px 130px at 0% 0%, rgba(239, 68, 68, 0.14), transparent 72%)',
                      }
                    : undefined
                }
                className={`overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)] transition-colors ${
                  isLive ? 'hover:border-[#EF4444]/40' : 'hover:border-[var(--muted)]/50'
                }`}
              >
                <div className="flex items-start justify-between gap-3 border-b border-[var(--line)]/60 px-4 py-3.5">
                  <div className="flex min-w-0 items-center gap-3">
                    <SportsLogo
                      src={league.logoSrc}
                      alt={league.label}
                      fallbackCode={league.fallbackCode}
                      color={league.fallbackColor}
                      pad={league.logoPad}
                      size="md"
                      rounded="square"
                    />
                    <div className="min-w-0">
                      <h2 className="heading-tight truncate text-sm text-[var(--text)] sm:text-base">
                        {card.title}
                      </h2>
                      {isLive ? (
                        <div className="mt-0.5 flex items-center gap-1.5 text-[11px] font-bold">
                          <span className="relative flex h-2 w-2 shrink-0">
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#EF4444] opacity-75" />
                            <span className="relative inline-flex h-2 w-2 rounded-full bg-[#EF4444]" />
                          </span>
                          <span className="text-[#EF4444]">LIVE</span>
                          <span className="text-[var(--muted)]">
                            {card.subtitle.replace(/^LIVE\s*·?\s*/i, '')}
                          </span>
                        </div>
                      ) : (
                        <div className="text-[11px] font-medium text-[var(--muted)]">
                          {card.subtitle}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

              <div className="divide-y divide-[var(--line)]/50 px-4">
                {card.outcomes.map((outcome) => {
                  const sel = makeLeagueSelection(card, outcome);
                  const active = selectedSelectionId === sel.id;
                  return (
                    <div
                      key={outcome.id}
                      onClick={() => onSelectOutcome(sel, false)}
                      className={`-mx-4 flex cursor-pointer items-center gap-3 px-4 py-3 transition-colors ${
                        active ? 'bg-[var(--field)]/80' : 'hover:bg-[var(--field)]/45'
                      }`}
                    >
                      <SportsLogo
                        src={outcome.logoSrc}
                        alt={outcome.label}
                        fallbackCode={outcome.fallbackCode}
                        color={outcome.color}
                        pad={outcome.logoPad}
                        size="md"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2">
                          <span className="truncate text-xs font-extrabold text-[var(--text)] sm:text-sm">
                            {outcome.label}
                          </span>
                          {outcome.subtitle && (
                            <span className="text-[11px] font-medium text-[var(--muted)]">
                              {outcome.subtitle}
                            </span>
                          )}
                        </div>
                        <div className="mt-1.5 h-[3px] w-full max-w-[300px] overflow-hidden rounded-full bg-[var(--field)]">
                          <div
                            className="h-full rounded-full"
                            style={{
                              width: `${Math.max(4, outcome.prob)}%`,
                              backgroundColor: outcome.color,
                            }}
                          />
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
                        {typeof outcome.delta === 'number' && outcome.delta !== 0 && (
                          <span
                            className={`hidden text-[11px] font-bold tabular-nums sm:inline ${
                              outcome.delta > 0 ? 'text-[var(--yes)]' : 'text-[var(--no)]'
                            }`}
                          >
                            {outcome.delta > 0 ? `▲ ${outcome.delta}` : `▼ ${Math.abs(outcome.delta)}`}
                          </span>
                        )}
                        <span className="hidden text-xs font-medium tabular-nums text-[var(--muted)] sm:inline">
                          {formatNbaMultiplier(outcome.prob)}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectOutcome(sel, window.innerWidth < 1024);
                          }}
                          className={`flex h-9 min-w-[66px] items-center justify-center rounded-full border text-xs font-extrabold tabular-nums transition-colors ${
                            active
                              ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]'
                              : 'border-[var(--primary)]/50 bg-[var(--primary)]/8 text-[var(--primary)] hover:bg-[var(--primary)]/18'
                          }`}
                        >
                          {outcome.prob}%
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between border-t border-[var(--line)]/60 px-4 py-2 text-[11px] font-medium text-[var(--muted)]">
                {card.volumeContracts > 0 && !card.isNew ? (
                  <span className="tabular-nums">
                    RWF {formatNumber(card.volumeContracts, 'en')} vol
                  </span>
                ) : (
                  <span className="font-extrabold uppercase tracking-[0.04em] text-[var(--text)]/70">
                    NEW
                  </span>
                )}
                {card.tradersLabel && (
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Users className="h-3 w-3" />
                    {card.tradersLabel}
                  </span>
                )}
              </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
