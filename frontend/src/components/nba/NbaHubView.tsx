import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  Search,
  Users,
  X,
} from 'lucide-react';
import { formatNumber, translate, type Locale } from '../../i18n';
import {
  formatNbaMultiplier,
  getTeamsByConference,
  NBA_MARKET_GROUPS,
  NBA_TEAMS,
} from '../../sports/nbaMockData';
import type {
  NbaConference,
  NbaGame,
  NbaMarketGroup,
  NbaMarketOutcome,
  NbaTab,
  NbaTicketSelection,
} from '../../sports/nbaTypes';
import { NbaInfoModal } from './NbaInfoModal';
import { NbaTeamBadge } from './NbaTeamBadge';

interface NbaHubViewProps {
  selectedSelectionId: string;
  onSelectOutcome: (selection: NbaTicketSelection, openMobileSheet?: boolean) => void;
  onNotify?: (msg: string) => void;
  locale?: Locale;
}

const NBA_TABS: Array<{ id: NbaTab; label: string }> = [
  { id: 'games', label: 'GAMES' },
];

function teamCode(name: string | null): string {
  if (!name) return 'NBA';
  const known = Object.entries(NBA_TEAMS).find(([, team]) =>
    `${team.city} ${team.name}`.toLowerCase() === name.toLowerCase()
    || team.shortName.toLowerCase() === name.toLowerCase()
  );
  if (known) return known[0];
  const words = name.split(/\s+/).filter(Boolean);
  return words.at(-1)?.slice(0, 3).toUpperCase() || 'NBA';
}

const ODDS_GUIDES: Array<{ label: string; tab: NbaTab; scrollId?: string }> = [
  { label: 'NBA MVP odds tracker', tab: 'awards', scrollId: 'awd-mvp' },
  { label: 'NBA Rookie of the Year odds tracker', tab: 'awards', scrollId: 'awd-roty' },
  { label: 'NBA championship odds by team', tab: 'futures', scrollId: 'fut-champ' },
  { label: 'NBA playoff odds by team', tab: 'futures', scrollId: 'fut-playoffs' },
  { label: 'NBA play-in tournament odds', tab: 'events', scrollId: 'ev-playin' },
  { label: 'NBA head coaches', tab: 'awards', scrollId: 'awd-coty' },
];

function makeGameSelection(game: NbaGame, teamSide: 'away' | 'home'): NbaTicketSelection {
  const away = NBA_TEAMS[game.awayTeam];
  const home = NBA_TEAMS[game.homeTeam];
  const team = teamSide === 'away'
    ? (away || {code: game.awayTeam, shortName: game.awayTeam, primaryColor: '#1763D6'})
    : (home || {code: game.homeTeam, shortName: game.homeTeam, primaryColor: '#C22F6B'});
  const prob = teamSide === 'away' ? game.awayProb : game.homeProb;
  const awayName = away?.shortName || game.awayTeam;
  const homeName = home?.shortName || game.homeTeam;
  return {
    id: `${game.id}:${team.code}`,
    kind: 'game',
    eventTitle: `${awayName} vs ${homeName}`,
    outcomeLabel: team.shortName,
    teamCode: team.code,
    color: team.primaryColor,
    yesProb: prob,
    subtitle: `${game.dateTimeLabel} · NBA`,
    side: 'yes',
  };
}

function makeMarketSelection(
  group: NbaMarketGroup,
  outcome: NbaMarketOutcome
): NbaTicketSelection {
  return {
    id: `${group.id}:${outcome.id}`,
    kind: 'market',
    eventTitle: group.title,
    outcomeLabel: outcome.label,
    teamCode: outcome.teamCode,
    color: outcome.color,
    yesProb: outcome.prob,
    subtitle: `${group.category} · ${group.closesLabel}`,
    side: 'yes',
  };
}

export const NbaHubView: React.FC<NbaHubViewProps> = ({
  selectedSelectionId,
  onSelectOutcome,
  locale = 'en',
}) => {
  const [activeTab, setActiveTab] = useState<NbaTab>('games');
  const [conference, setConference] = useState<'All' | NbaConference>('All');
  const [selectedTeamCode, setSelectedTeamCode] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [infoModalTab, setInfoModalTab] = useState<'standings' | 'leaders' | null>(null);
  const [liveGames, setLiveGames] = useState<Array<{
    id: number;
    status: string;
    status_text: string | null;
    start_time: string | null;
    home_score: string | null;
    away_score: string | null;
    home_team_name: string | null;
    away_team_name: string | null;
    last_updated: number | null;
    freshness: string;
  }> | null>(null);
  const [liveMeta, setLiveMeta] = useState<{ last_updated: number; attribution: {text:string;link:string} } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch('/api/nba/games', { credentials: 'include' });
        if (!response.ok) throw new Error(`NBA data unavailable (${response.status})`);
        const data = await response.json();
        if (!cancelled) {
          setLiveGames(Array.isArray(data.games) ? data.games : []);
          setLiveMeta({
            last_updated: Number(data.last_updated || 0),
            attribution: data.attribution || {text:'Powered by SportScore',link:'https://sportscore.com/'},
          });
        }
      } catch {
        if (!cancelled) {
          setLiveGames([]);
          setLiveMeta(null);
        }
      }
    };
    void load();
    const timer = window.setInterval(load, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const liveMappedGames = useMemo<NbaGame[]>(() => {
    if (!liveGames) return [];
    return liveGames.map((game) => {
      const status: NbaGame['status'] =
        game.status === 'live' ? 'live'
          : game.status === 'finished' ? 'final'
            : 'upcoming';
      const start = game.start_time ? new Date(game.start_time) : null;
      const dateLabel = start
        ? start.toLocaleString(locale === 'rw' ? 'rw-RW' : locale === 'fr' ? 'fr-FR' : 'en-US', {
          weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
        })
        : 'Time unavailable';
      return {
        id: String(game.id),
        dayKey: 'today',
        dayLabel: status === 'live'
          ? (locale === 'fr' ? 'En direct' : locale === 'rw' ? 'Birakomeje' : 'Happening now')
          : status === 'final'
            ? (locale === 'fr' ? 'Terminé' : locale === 'rw' ? 'Byarangiye' : 'Final')
            : (locale === 'fr' ? 'Plus tard' : locale === 'rw' ? 'Nyuma y’igihe' : 'Later today'),
        dateTimeLabel: dateLabel,
        status,
        livePeriod: status === 'live' ? (game.status_text || undefined) : undefined,
        awayTeam: teamCode(game.away_team_name),
        homeTeam: teamCode(game.home_team_name),
        awayScore: game.away_score == null ? undefined : Number(game.away_score),
        homeScore: game.home_score == null ? undefined : Number(game.home_score),
        awayProb: 50,
        homeProb: 50,
        volumeContracts: 0,
      };
    });
  }, [liveGames, locale]);

  const filterTeams = useMemo(() => {
    const list = getTeamsByConference(conference);
    return conference === 'All' ? list.slice(0, 12) : list;
  }, [conference]);

  const filteredGamesByDay = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [{ key: 'today', label: 'Games', games: liveMappedGames.filter((game) => {
        const awayName = liveGames?.find((g) => String(g.id) === game.id)?.away_team_name || '';
        const homeName = liveGames?.find((g) => String(g.id) === game.id)?.home_team_name || '';
        if (selectedTeamCode && game.awayTeam !== selectedTeamCode && game.homeTeam !== selectedTeamCode) {
          return false;
        }
        if (q) {
          const hay = `${awayName} ${homeName}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      }) }]
      .filter((d) => d.games.length > 0);
  }, [liveGames, liveMappedGames, selectedTeamCode, query]);

  const filteredMarketGroups = useMemo(() => {
    if (activeTab === 'games') return [];
    const q = query.trim().toLowerCase();
    return NBA_MARKET_GROUPS.filter((g) => {
      if (g.tab !== activeTab) return false;
      if (!q) return true;
      const inTitle = `${g.title} ${g.category} ${g.subtitle}`.toLowerCase().includes(q);
      const inOutcome = g.outcomes.some((o) =>
        `${o.label} ${o.subtitle ?? ''} ${o.teamCode ?? ''}`.toLowerCase().includes(q)
      );
      return inTitle || inOutcome;
    });
  }, [activeTab, query]);

  const handleGuideClick = (guide: (typeof ODDS_GUIDES)[number]) => {
    setActiveTab(guide.tab);
    setSelectedTeamCode(null);
    window.setTimeout(() => {
      if (guide.scrollId) {
        const el = document.getElementById(guide.scrollId);
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }, 80);
  };

  return (
    <div className="min-w-0 space-y-5">
      {/* NBA Header + Search toggle */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <h1 className="heading-tight text-2xl tracking-[-0.025em] text-[var(--text)] sm:text-[30px]">
            NBA
          </h1>
        </div>

        <div className="flex items-center gap-2">
          {searchOpen ? (
            <div className="relative flex items-center">
              <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--muted)]" />
              <input
                type="search"
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search teams or props..."
                className="h-9 w-44 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] pl-8 pr-7 text-xs text-[var(--text)] placeholder:text-[var(--muted)] focus:border-[var(--primary)] focus:outline-none sm:w-56"
              />
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setSearchOpen(false);
                }}
                aria-label="Close search"
                className="absolute right-2 text-[var(--muted)] hover:text-[var(--text)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              aria-label="Search NBA markets"
              className="flex h-9 w-9 items-center justify-center rounded-[8px] text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)]"
            >
              <Search className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Primary NBA Tabs */}
      <div className="border-b border-[var(--line)]">
        <div className="no-scrollbar flex items-center gap-5 overflow-x-auto">
          {NBA_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`relative shrink-0 whitespace-nowrap pb-2.5 text-[11px] font-extrabold tracking-[0.05em] transition-colors ${
                  active
                    ? 'text-[var(--text)]'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {tab.label}
                {active && (
                  <motion.span
                    layoutId="nbaActiveTabLine"
                   transition={{ type: 'spring', stiffness: 450, damping: 36 }}
                    className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--primary)]"
                  />
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 py-2 text-[11px] text-[var(--muted)]">
        <span>
          {translate(locale, 'nba.lastUpdated')}: {
            liveMeta?.last_updated
              ? new Date(liveMeta.last_updated * 1000).toLocaleString(
                locale === 'rw' ? 'rw-RW' : locale === 'fr' ? 'fr-FR' : 'en-US'
              )
              : '—'
          }
        </span>
        {liveGames?.some((game) => game.freshness === 'stale') && (
          <span className="font-bold text-[var(--no)]">
            {translate(locale, 'nba.staleWarning')}
          </span>
        )}
        <a
          href={liveMeta?.attribution.link || 'https://sportscore.com/'}
          target="_blank"
          rel="nofollow noopener noreferrer"
          className="font-bold text-[var(--primary)] underline underline-offset-2"
        >
          {translate(locale, 'nba.attribution')}
        </a>
      </div>

      {/* GAMES TAB */}
      {activeTab === 'games' && (
        <div className="space-y-5">
          {/* Conference Filter + Standings / Stat Leaders buttons */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-4">
              {(['All', 'East', 'West'] as const).map((conf) => {
                const active = conference === conf;
                return (
                  <button
                    key={conf}
                    type="button"
                    onClick={() => {
                      setConference(conf);
                      setSelectedTeamCode(null);
                    }}
                    className={`relative pb-1 text-sm font-extrabold transition-colors ${
                      active
                        ? 'text-[var(--text)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {conf}
                    {active && (
                      <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--text)]" />
                    )}
                  </button>
                );
              })}
            </div>

          </div>

          {/* Clickable Team Filter Grid (matches reference 2-row grid of team chips) */}
          <div className="no-scrollbar grid auto-cols-[minmax(82px,1fr)] grid-flow-col gap-2 overflow-x-auto pb-1 sm:grid-flow-row sm:grid-cols-6 sm:overflow-visible">
            {filterTeams.map((team) => {
              const active = selectedTeamCode === team.code;
              return (
                <button
                  key={team.code}
                  type="button"
                  onClick={() =>
                    setSelectedTeamCode((prev) => (prev === team.code ? null : team.code))
                  }
                  className={`flex h-10 items-center justify-center gap-2 rounded-[10px] border px-2.5 text-xs font-extrabold transition-colors ${
                    active
                      ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--text)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--muted)]/55 hover:bg-[var(--field)]/60'
                  }`}
                >
                  <span>{team.code}</span>
                </button>
              );
            })}
          </div>

          {selectedTeamCode && (
            <div className="flex items-center justify-between rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3.5 py-2 text-xs">
              <span className="font-semibold text-[var(--text)]">
                Filtering games for{' '}
                <strong>{NBA_TEAMS[selectedTeamCode]?.shortName ?? selectedTeamCode}</strong>
              </span>
              <button
                type="button"
                onClick={() => setSelectedTeamCode(null)}
                className="font-bold text-[var(--primary)] hover:underline"
              >
                Clear
              </button>
            </div>
          )}

          {/* Chronological Day-Grouped Game Cards */}
          {liveGames === null ? (
            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-12 text-center">
              <p className="text-sm text-[var(--muted)]">{translate(locale, 'nba.loading')}</p>
            </div>
          ) : liveGames.length === 0 ? (
            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-12 text-center">
              <p className="text-sm text-[var(--muted)]">{translate(locale, 'nba.unavailable')}</p>
              <p className="mt-1 text-[11px] text-[var(--muted)]">
                {translate(locale, 'nba.staleWarning')}
              </p>
            </div>
          ) : filteredGamesByDay.length === 0 ? (
            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-12 text-center">
              <p className="text-sm text-[var(--muted)]">No NBA games match your filters.</p>
              <button
                type="button"
                onClick={() => {
                  setConference('All');
                  setSelectedTeamCode(null);
                  setQuery('');
                }}
                className="mt-3 text-xs font-bold text-[var(--primary)] hover:underline"
              >
                Reset filters
              </button>
            </div>
          ) : (
            <div className="space-y-7">
              {filteredGamesByDay.map((day) => (
                <section key={day.key} className="space-y-3">
                  <h2 className="heading-tight text-lg text-[var(--text)]">{day.label}</h2>
                  <div className="space-y-3">
                    {day.games.map((game) => {
                      const raw = liveGames?.find((g) => String(g.id) === game.id);
                      const awayName = raw?.away_team_name || game.awayTeam;
                      const homeName = raw?.home_team_name || game.homeTeam;

                      const awaySel = makeGameSelection(game, 'away');
                      const homeSel = makeGameSelection(game, 'home');
                      const awayActive = selectedSelectionId === awaySel.id;
                      const homeActive = selectedSelectionId === homeSel.id;

                      return (
                        <article
                          key={game.id}
                          className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)] transition-colors hover:border-[var(--muted)]/50"
                        >
                          {/* Card Header */}
                          <div className="flex items-center gap-3 px-4 pt-3.5 pb-2.5">
                            <div className="min-w-0">
                              <div className="truncate text-sm font-extrabold text-[var(--text)]">
                                {awayName} vs {homeName}
                              </div>
                              <div className="text-[11px] font-medium text-[var(--muted)]">
                                {game.dateTimeLabel} · NBA
                              </div>
                            </div>
                          </div>

                          {/* Team Rows */}
                          <div className="space-y-1 px-4 pb-3">
                            {(
                              [
                                { name: awayName, code: game.awayTeam, prob: game.awayProb, sel: awaySel, active: awayActive, score: game.awayScore },
                                { name: homeName, code: game.homeTeam, prob: game.homeProb, sel: homeSel, active: homeActive, score: game.homeScore },
                              ] as const
                            ).map(({ name, code, prob, sel, active, score }) => (
                              <div
                                key={code}
                                onClick={() => onSelectOutcome(sel, false)}
                                className={`flex cursor-pointer items-center gap-3 rounded-[10px] px-2 py-2 transition-colors ${
                                  active ? 'bg-[var(--field)]/80' : 'hover:bg-[var(--field)]/45'
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="truncate text-xs font-extrabold text-[var(--text)] sm:text-[13px]">
                                    {name}{score !== undefined ? ` · ${score}` : ''}
                                  </div>
                                  <div className="mt-1.5 h-[3px] w-full max-w-[340px] overflow-hidden rounded-full bg-[var(--field)]">
                                    <div
                                      className="h-full rounded-full transition-all duration-300"
                                      style={{
                                        width: `${Math.max(4, prob)}%`,
                                        backgroundColor: 'var(--primary)',
                                      }}
                                    />
                                  </div>
                                </div>

                                <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
                                  <span className="hidden text-xs font-medium text-[var(--muted)] sm:inline">
                                    {formatNbaMultiplier(prob)}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onSelectOutcome(sel, window.innerWidth < 1024);
                                    }}
                                    className={`flex h-9 min-w-[66px] items-center justify-center rounded-full border text-xs font-extrabold transition-colors ${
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

                          {/* Footer: Volume or NEW tag + Traders count */}
                          <div className="flex items-center justify-between border-t border-[var(--line)]/60 px-4 py-2 text-[11px] font-medium text-[var(--muted)]">
                            {game.volumeContracts > 0 ? (
                              <span className="">
                                ${formatNumber(game.volumeContracts, 'en')} vol
                              </span>
                            ) : (
                              <span className="font-extrabold uppercase tracking-[0.04em] text-[var(--text)]/70">
                                NEW
                              </span>
                            )}
                            {game.tradersLabel && (
                              <span className="inline-flex items-center gap-1">
                                <Users className="h-3 w-3" />
                                {game.tradersLabel}
                              </span>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      )}

      {/* FUTURES / AWARDS / PLAYER FUTURES / EVENTS TABS */}
      {activeTab !== 'games' && (
        <div className="space-y-4">
          {filteredMarketGroups.length === 0 ? (
            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-12 text-center text-sm text-[var(--muted)]">
              No markets match your search.
            </div>
          ) : (
            filteredMarketGroups.map((group) => (
              <section
                key={group.id}
                id={group.id}
                className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]"
              >
                <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--line)] px-4 py-3.5">
                  <div className="min-w-0">
                    <div className="text-[10px] font-extrabold uppercase tracking-[0.05em] text-[var(--primary)]">
                      {group.category} · {group.closesLabel}
                    </div>
                    <h2 className="heading-tight mt-0.5 text-base text-[var(--text)]">
                      {group.title}
                    </h2>
                    <p className="mt-0.5 text-xs text-[var(--muted)]">{group.subtitle}</p>
                  </div>
                  <div className="shrink-0 text-right text-[11px] text-[var(--muted)]">
                    <div>${formatNumber(group.volumeContracts, 'en')} vol</div>
                    <div className="mt-0.5 inline-flex items-center gap-1">
                      <Users className="h-3 w-3" />
                      {group.tradersLabel}
                    </div>
                  </div>
                </div>

                <div className="divide-y divide-[var(--line)]/60">
                  {group.outcomes.map((outcome) => {
                    const sel = makeMarketSelection(group, outcome);
                    const active = selectedSelectionId === sel.id;
                    return (
                      <div
                        key={outcome.id}
                        onClick={() => onSelectOutcome(sel, false)}
                        className={`flex cursor-pointer items-center gap-3 px-4 py-3 transition-colors ${
                          active ? 'bg-[var(--field)]/80' : 'hover:bg-[var(--field)]/45'
                        }`}
                      >
                        <NbaTeamBadge teamCode={outcome.teamCode} color={outcome.color} size="md" />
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
                              className={`hidden text-[11px] font-bold sm:inline ${
                                outcome.delta > 0 ? 'text-[var(--yes)]' : 'text-[var(--no)]'
                              }`}
                            >
                              {outcome.delta > 0 ? `â–² ${outcome.delta}` : `â–¼ ${Math.abs(outcome.delta)}`}
                            </span>
                          )}
                          <span className="hidden text-xs font-medium text-[var(--muted)] sm:inline">
                            {formatNbaMultiplier(outcome.prob)}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectOutcome(sel, window.innerWidth < 1024);
                            }}
                            className={`flex h-9 min-w-[66px] items-center justify-center rounded-full border text-xs font-extrabold transition-colors ${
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
              </section>
            ))
          )}
        </div>
      )}

      {/* NBA odds guides section matching reference */}
      <section className="pt-4">
        <h2 className="heading-tight mb-3 text-base text-[var(--text)]">NBA odds guides</h2>
        <div className="flex flex-wrap gap-2">
          {ODDS_GUIDES.map((guide) => (
            <button
              key={guide.label}
              type="button"
              onClick={() => handleGuideClick(guide)}
              className="group inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface)] px-3.5 py-2 text-xs font-bold text-[var(--text)] transition-colors hover:border-[var(--primary)]/55 hover:bg-[var(--field)]/60"
            >
              <span>{guide.label}</span>
              <ArrowRight className="h-3.5 w-3.5 text-[var(--primary)] transition-transform group-hover:translate-x-0.5" />
            </button>
          ))}
        </div>
      </section>

      {/* Standings & Stat Leaders Modal */}
      <AnimatePresence>
        {infoModalTab && (
          <NbaInfoModal
            initialTab={infoModalTab}
            onClose={() => setInfoModalTab(null)}
            onSelectTeam={(teamCode) => {
              setActiveTab('games');
              setSelectedTeamCode(teamCode);
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
};
