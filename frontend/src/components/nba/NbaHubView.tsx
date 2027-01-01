import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowRight,
  BarChart3,
  Search,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { useOptionalBackendBridge } from '../../api/ExchangeServicesContext';
import { SportsLogo } from '../sports/SportsLogo';
import { formatKigaliDate, formatVolumeContracts, translate, type Locale } from '../../i18n';
import {
  getTeamDisplayMeta,
  isNbaGameMarket,
  isPublishedNbaGameMarket,
  mapBackendNbaGame,
  resolveActiveNbaGames,
} from '../../sports/nbaBackendBridge';
import type { Market, MarketEvent } from '../../types';
import { groupMarketsToDisplayItems } from '../../utils/eventGrouping';
import {
  formatNbaMultiplier,
  getTeamsByConference,
  NBA_DAY_SECTIONS,
  NBA_GAMES,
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
import { LiveNbaCard, makeNbaGameSelection } from './LiveNbaCard';
import { NbaInfoModal } from './NbaInfoModal';
import { NbaTeamBadge } from './NbaTeamBadge';

interface NbaHubViewProps {
  locale?: Locale;
  selectedSelectionId: string;
  onSelectOutcome: (selection: NbaTicketSelection, openMobileSheet?: boolean) => void;
  onOpenGame: (gameId: string) => void;
  onOpenMarket?: (market: Market) => void;
  onNotify?: (msg: string) => void;
  backendGames?: NbaGame[];
  stateMarkets?: Market[];
  stateEvents?: MarketEvent[];
  onBackendGamesLoaded?: (games: NbaGame[]) => void;
}

const NBA_TABS: Array<{ id: NbaTab; label: string }> = [
  { id: 'games', label: 'GAMES' },
  { id: 'futures', label: 'FUTURES' },
  { id: 'awards', label: 'AWARDS' },
  { id: 'player-futures', label: 'PLAYER FUTURES' },
  { id: 'events', label: 'EVENTS' },
];

const ODDS_GUIDES: Array<{ label: string; tab: NbaTab; scrollId?: string }> = [
  { label: 'NBA MVP odds tracker', tab: 'awards', scrollId: 'awd-mvp' },
  { label: 'NBA Rookie of the Year odds tracker', tab: 'awards', scrollId: 'awd-roty' },
  { label: 'NBA championship odds by team', tab: 'futures', scrollId: 'fut-champ' },
  { label: 'NBA playoff odds by team', tab: 'futures', scrollId: 'fut-playoffs' },
  { label: 'NBA play-in tournament odds', tab: 'events', scrollId: 'ev-playin' },
  { label: 'NBA head coaches', tab: 'awards', scrollId: 'awd-coty' },
];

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
  locale = 'en',
  selectedSelectionId,
  onSelectOutcome,
  onOpenGame,
  onOpenMarket,
  backendGames: externalBackendGames,
  stateMarkets = [],
  stateEvents = [],
  onBackendGamesLoaded,
}) => {
  const [activeTab, setActiveTab] = useState<NbaTab>('games');
  const [conference, setConference] = useState<'All' | NbaConference>('All');
  const [selectedTeamCode, setSelectedTeamCode] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [infoModalTab, setInfoModalTab] = useState<'standings' | 'leaders' | null>(null);
  const [localBackendGames, setLocalBackendGames] = useState<NbaGame[]>([]);
  const [backendLoading, setBackendLoading] = useState<boolean>(false);
  const [backendError, setBackendError] = useState<string | null>(null);

  const bridge = useOptionalBackendBridge();
  const isBackendMode = bridge?.services.core.kind === 'backend';

  useEffect(() => {
    if (!isBackendMode || !bridge) return;
    let active = true;
    setBackendLoading(true);
    setBackendError(null);
    void bridge.services.core
      .getNbaGames()
      .then((res) => {
        if (!active) return;
        if (!res.ok || !res.data) {
          setBackendError(res.error || 'Could not load NBA games from the backend.');
          setLocalBackendGames([]);
          onBackendGamesLoaded?.([]);
          return;
        }
        const mapped = res.data.games
          .map(mapBackendNbaGame)
          .filter(isPublishedNbaGameMarket);
        setLocalBackendGames(mapped);
        onBackendGamesLoaded?.(mapped);
      })
      .catch(() => {
        if (!active) return;
        setBackendError('Could not reach the backend NBA feed.');
        setLocalBackendGames([]);
        onBackendGamesLoaded?.([]);
      })
      .finally(() => {
        if (active) setBackendLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isBackendMode, bridge, onBackendGamesLoaded]);

  const resolvedBackendGames =
    externalBackendGames && externalBackendGames.length > 0
      ? externalBackendGames
      : localBackendGames;

  const activeGames = resolveActiveNbaGames(isBackendMode, resolvedBackendGames, NBA_GAMES);
  const usingLiveBackendGames = isBackendMode && activeGames.length > 0;

  const filterTeams = useMemo(() => {
    const list = getTeamsByConference(conference);
    return conference === 'All' ? list.slice(0, 12) : list;
  }, [conference]);

  const matchesFilters = (game: NbaGame) => {
    const q = query.trim().toLowerCase();
    const away = getTeamDisplayMeta(game.awayTeam);
    const home = getTeamDisplayMeta(game.homeTeam);
    if (conference !== 'All' && away.conference !== conference && home.conference !== conference) {
      return false;
    }
    if (selectedTeamCode && game.awayTeam !== selectedTeamCode && game.homeTeam !== selectedTeamCode) {
      return false;
    }
    if (q) {
      const hay = `${away.city} ${away.name} ${away.code} ${home.city} ${home.name} ${home.code}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  };

  const liveGames = useMemo(
    () => activeGames.filter((game) => game.status === 'live' && matchesFilters(game)),
    [activeGames, conference, selectedTeamCode, query]
  );

  const filteredGamesByDay = useMemo(() => {
    const upcoming = activeGames.filter(
      (game) => game.status === 'upcoming' && matchesFilters(game)
    );
    if (!usingLiveBackendGames) {
      return NBA_DAY_SECTIONS.map((day) => ({
        key: day.key,
        label: day.label,
        games: upcoming.filter((g) => g.dayKey === day.key),
      })).filter((d) => d.games.length > 0);
    }

    const groups = new Map<string, { key: string; label: string; sortTs: number; games: NbaGame[] }>();
    for (const game of upcoming) {
      const key = game.dayKey || 'today';
      const existing = groups.get(key);
      const ts = game.startTimestampMs ?? Number.MAX_SAFE_INTEGER;
      if (existing) {
        existing.games.push(game);
        existing.sortTs = Math.min(existing.sortTs, ts);
      } else {
        groups.set(key, {
          key,
          label: game.dayLabel || 'Upcoming',
          sortTs: ts,
          games: [game],
        });
      }
    }
    return Array.from(groups.values()).sort((a, b) => a.sortTs - b.sortTs);
  }, [activeGames, usingLiveBackendGames, conference, selectedTeamCode, query]);

  const finalGames = useMemo(
    () =>
      activeGames
        .filter((game) => game.status === 'final' && matchesFilters(game))
        .sort((a, b) => (b.startTimestampMs ?? 0) - (a.startTimestampMs ?? 0)),
    [activeGames, conference, selectedTeamCode, query]
  );

  const filteredMarketGroups = useMemo(() => {
    if (activeTab === 'games' || isBackendMode) return [];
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
  }, [activeTab, query, isBackendMode]);

  const backendTabEventGroups = useMemo(() => {
    if (!isBackendMode || activeTab === 'games') return [];
    const q = query.trim().toLowerCase();
    const nbaOtherMarkets = stateMarkets.filter((m) => {
      if (m.category !== 'Sports') return false;
      if (isNbaGameMarket(m)) return false;
      const hay = `${m.source} ${m.title.en} ${m.seriesCode ?? ''}`.toLowerCase();
      if (!hay.includes('nba') && !hay.includes('basketball')) return false;
      if (q && !hay.includes(q)) return false;
      return true;
    });
    return groupMarketsToDisplayItems(nbaOtherMarkets, stateEvents);
  }, [isBackendMode, activeTab, stateMarkets, stateEvents, query]);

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
          <SportsLogo
            src="/assets/sports/leagues/nba.png"
            alt="NBA"
            fallbackCode="NBA"
            color="#1D428A"
            size="md"
            rounded="square"
          />
          <h1 className="heading-tight text-2xl tracking-[-0.025em] text-[var(--text)] sm:text-[30px]">
            NBA
          </h1>
          <span className="rounded-[6px] border border-[var(--line)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--muted)]">
            {usingLiveBackendGames
              ? 'Live NBA API'
              : isBackendMode
                ? backendLoading
                  ? 'Loading NBA feed'
                  : backendError
                    ? 'NBA feed unavailable'
                    : 'No live NBA games'
                : translate(locale, 'badge.sampleData')}
          </span>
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

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setInfoModalTab('standings')}
                className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)]"
              >
                <Trophy className="h-3.5 w-3.5 text-[var(--muted)]" />
                <span>Standings</span>
              </button>
              <button
                type="button"
                onClick={() => setInfoModalTab('leaders')}
                className="inline-flex h-8 items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)]"
              >
                <BarChart3 className="h-3.5 w-3.5 text-[var(--muted)]" />
                <span>Stat Leaders</span>
              </button>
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
                  <NbaTeamBadge teamCode={team.code} size="xs" />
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

          {/* Live "Happening now" + Chronological Day-Grouped Game Cards + Recent Finals */}
          {liveGames.length === 0 && filteredGamesByDay.length === 0 && finalGames.length === 0 ? (
            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-12 text-center">
              {isBackendMode && activeGames.length === 0 ? (
                <>
                  <p className="text-sm font-semibold text-[var(--text)]">
                    {backendLoading
                      ? 'Loading published NBA markets…'
                      : backendError
                        ? 'Unable to load NBA markets from the backend.'
                        : 'No NBA markets are published right now.'}
                  </p>
                  <p className="mt-1 text-xs text-[var(--muted)]">
                    {backendError
                      ? backendError
                      : 'Only markets created and published in the Control Centre appear here.'}
                  </p>
                </>
              ) : (
                <>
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
                </>
              )}
            </div>
          ) : (
            <div className="space-y-7">
              {liveGames.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="heading-tight text-lg text-[var(--text)]">Happening now</h2>
                    {usingLiveBackendGames ? (
                      <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.04em] text-[#EF4444]">
                        <span className="relative flex h-2 w-2">
                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#EF4444] opacity-75" />
                          <span className="relative inline-flex h-2 w-2 rounded-full bg-[#EF4444]" />
                        </span>
                        <span>{liveGames.length} Live</span>
                      </span>
                    ) : (
                      <span className="rounded-[6px] border border-[var(--line)] bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--muted)]">
                        {translate(locale, 'badge.sampleData')}
                      </span>
                    )}
                  </div>
                  <div className="space-y-3">
                    {liveGames.map((game) => (
                      <LiveNbaCard
                        key={game.id}
                        game={game}
                        isSampleData={!usingLiveBackendGames}
                        selectedSelectionId={selectedSelectionId}
                        onSelectOutcome={onSelectOutcome}
                        onOpenGame={onOpenGame}
                      />
                    ))}
                  </div>
                </section>
              )}

              {filteredGamesByDay.map((day) => (
                <section key={day.key} className="space-y-3">
                  <h2 className="heading-tight text-lg text-[var(--text)]">{day.label}</h2>
                  <div className="space-y-3">
                    {day.games.map((game) => {
                      const away = getTeamDisplayMeta(game.awayTeam);
                      const home = getTeamDisplayMeta(game.homeTeam);

                      const awaySel = makeNbaGameSelection(game, 'away');
                      const homeSel = makeNbaGameSelection(game, 'home');
                      const awayActive = selectedSelectionId === awaySel.id;
                      const homeActive = selectedSelectionId === homeSel.id;

                      return (
                        <article
                          key={game.id}
                          className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)] transition-colors hover:border-[var(--muted)]/50"
                        >
                          {/* Card Header (click to open full Game Detail view) */}
                          <div
                            onClick={() => onOpenGame(game.id)}
                            className="group/hdr flex cursor-pointer items-center justify-between gap-3 px-4 pt-3.5 pb-2.5"
                          >
                            <div className="flex min-w-0 items-center gap-3">
                              <SportsLogo
                                src="/assets/sports/leagues/nba.png"
                                alt="NBA"
                                fallbackCode="NBA"
                                color="#1D428A"
                                size="md"
                                rounded="square"
                              />
                              <div className="min-w-0">
                                <div className="truncate text-sm font-extrabold text-[var(--text)] group-hover/hdr:underline">
                                  {away.shortName} vs {home.shortName}
                                </div>
                                <div className="text-[11px] font-medium text-[var(--muted)]">
                                  {game.dateTimeLabel} · NBA
                                </div>
                              </div>
                            </div>
                            <span className="shrink-0 text-[11px] font-bold text-[var(--primary)] opacity-85 group-hover/hdr:underline">
                              Lines &amp; props →
                            </span>
                          </div>

                          {/* Team Rows */}
                          <div className="space-y-1 px-4 pb-3">
                            {(
                              [
                                { team: away, prob: game.awayProb, sel: awaySel, active: awayActive },
                                { team: home, prob: game.homeProb, sel: homeSel, active: homeActive },
                              ] as const
                            ).map(({ team, prob, sel, active }) => (
                              <div
                                key={team.code}
                                onClick={() => onSelectOutcome(sel, false)}
                                className={`flex cursor-pointer items-center gap-3 rounded-[10px] px-2 py-2 transition-colors ${
                                  active ? 'bg-[var(--field)]/80' : 'hover:bg-[var(--field)]/45'
                                }`}
                              >
                                <NbaTeamBadge teamCode={team.code} size="md" />

                                <div className="min-w-0 flex-1">
                                  <div className="truncate text-xs font-extrabold text-[var(--text)] sm:text-[13px]">
                                    {team.shortName}
                                  </div>
                                  <div className="mt-1.5 h-[3px] w-full max-w-[340px] overflow-hidden rounded-full bg-[var(--field)]">
                                    <div
                                      className="h-full rounded-full transition-all duration-300"
                                      style={{
                                        width: `${Math.max(4, prob)}%`,
                                        backgroundColor: team.primaryColor,
                                      }}
                                    />
                                  </div>
                                </div>

                                <div className="flex shrink-0 items-center gap-2.5 sm:gap-3">
                                  {usingLiveBackendGames && !game.hasLiveQuote ? (
                                    <span className="hidden text-[11px] font-medium tabular-nums text-[var(--muted)] sm:inline">
                                      {game.marketDraft ? 'Draft' : 'Unquoted'}
                                    </span>
                                  ) : (
                                    <span className="hidden text-xs font-medium tabular-nums text-[var(--muted)] sm:inline">
                                      {formatNbaMultiplier(prob)}
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onSelectOutcome(sel, window.innerWidth < 1024);
                                    }}
                                    className={`flex h-9 min-w-[66px] items-center justify-center rounded-full border text-xs font-extrabold tabular-nums transition-colors ${
                                      active
                                        ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]'
                                        : usingLiveBackendGames && !game.hasLiveQuote
                                          ? 'border-[var(--line)] bg-[var(--field)]/60 text-[var(--muted)] hover:border-[var(--primary)]/50 hover:text-[var(--text)]'
                                          : 'border-[var(--primary)]/50 bg-[var(--primary)]/8 text-[var(--primary)] hover:bg-[var(--primary)]/18'
                                    }`}
                                  >
                                    {usingLiveBackendGames && !game.hasLiveQuote ? 'Quote' : `${prob}%`}
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>

                          {/* Footer: Volume or NEW/Draft tag + Traders/Book status */}
                          <div className="flex items-center justify-between border-t border-[var(--line)]/60 px-4 py-2 text-[11px] font-medium text-[var(--muted)]">
                            {game.volumeContracts > 0 ? (
                              <span className="tabular-nums">
                                {formatVolumeContracts(game.volumeContracts, locale)}
                              </span>
                            ) : (
                              <span className="font-extrabold uppercase tracking-[0.04em] text-[var(--text)]/70">
                                {game.marketDraft ? 'DRAFT' : 'NEW'}
                              </span>
                            )}
                            {game.tradersLabel && (
                              <span className="inline-flex items-center gap-1 tabular-nums">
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

              {finalGames.length > 0 && (
                <section className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="heading-tight text-lg text-[var(--text)]">Final scores</h2>
                    <span className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--muted)]">
                      {finalGames.length} Completed
                    </span>
                  </div>
                  <div className="space-y-3">
                    {finalGames.map((game) => {
                      const away = getTeamDisplayMeta(game.awayTeam);
                      const home = getTeamDisplayMeta(game.homeTeam);
                      const hasScores =
                        game.awayScore !== undefined && game.homeScore !== undefined;
                      const awayWon = hasScores && (game.awayScore ?? 0) > (game.homeScore ?? 0);
                      const homeWon = hasScores && (game.homeScore ?? 0) > (game.awayScore ?? 0);

                      return (
                        <article
                          key={game.id}
                          onClick={() => onOpenGame(game.id)}
                          className="group cursor-pointer overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)] transition-colors hover:border-[var(--muted)]/55"
                        >
                          <div className="flex items-center justify-between gap-3 px-4 pt-3.5 pb-2">
                            <div className="flex min-w-0 items-center gap-3">
                              <SportsLogo
                                src="/assets/sports/leagues/nba.png"
                                alt="NBA"
                                fallbackCode="NBA"
                                color="#1D428A"
                                size="md"
                                rounded="square"
                              />
                              <div className="min-w-0">
                                <div className="truncate text-sm font-extrabold text-[var(--text)] group-hover:underline">
                                  {away.shortName} vs {home.shortName}
                                </div>
                                <div className="text-[11px] font-medium text-[var(--muted)]">
                                  {game.dateTimeLabel} · NBA
                                </div>
                              </div>
                            </div>
                            <span className="shrink-0 rounded-[6px] border border-[var(--line)] bg-[var(--field)] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.05em] text-[var(--text)]">
                              FINAL
                            </span>
                          </div>

                          <div className="space-y-1.5 px-4 pb-3">
                            {[
                              { team: away, score: game.awayScore, won: awayWon },
                              { team: home, score: game.homeScore, won: homeWon },
                            ].map(({ team, score, won }) => (
                              <div
                                key={team.code}
                                className={`flex items-center justify-between gap-3 rounded-[10px] px-2 py-1.5 ${
                                  won ? 'bg-[var(--field)]/60' : ''
                                }`}
                              >
                                <div className="flex min-w-0 items-center gap-3">
                                  <NbaTeamBadge teamCode={team.code} size="md" />
                                  <span
                                    className={`truncate text-xs sm:text-[13px] ${
                                      won
                                        ? 'font-extrabold text-[var(--text)]'
                                        : 'font-semibold text-[var(--muted)]'
                                    }`}
                                  >
                                    {team.shortName}
                                  </span>
                                </div>
                                <span
                                  className={`text-base tabular-nums ${
                                    won
                                      ? 'font-extrabold text-[var(--text)]'
                                      : 'font-semibold text-[var(--muted)]'
                                  }`}
                                >
                                  {score ?? '—'}
                                </span>
                              </div>
                            ))}
                          </div>

                          <div className="flex items-center justify-between border-t border-[var(--line)]/60 px-4 py-2 text-[11px] font-medium text-[var(--muted)]">
                            <span>{game.tradersLabel ?? 'Final · SportScore'}</span>
                            <span className="font-bold text-[var(--primary)] group-hover:underline">
                              Box score & rules →
                            </span>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>
          )}
        </div>
      )}

      {/* FUTURES / AWARDS / PLAYER FUTURES / EVENTS TABS */}
      {activeTab !== 'games' && (
        <div className="space-y-4">
          {isBackendMode ? (
            backendTabEventGroups.length === 0 ? (
              <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-12 text-center">
                <p className="text-sm font-semibold text-[var(--text)]">
                  No live NBA {activeTab.replace('-', ' ')} markets are listed right now.
                </p>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  Operators can create NBA futures, awards, or event groups from the Control Centre.
                </p>
              </div>
            ) : (
              backendTabEventGroups.map((grp) => (
                <section
                  key={grp.key}
                  className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[var(--line)] px-4 py-3.5">
                    <div className="min-w-0">
                      <div className="text-[10px] font-extrabold uppercase tracking-[0.05em] text-[var(--primary)]">
                        {grp.primaryMarket.source} · {formatKigaliDate(grp.primaryMarket.closesAt, locale)}
                      </div>
                      <h2 className="heading-tight mt-0.5 text-base text-[var(--text)]">
                        {grp.event ? grp.event.title[locale] : grp.primaryMarket.title[locale]}
                      </h2>
                    </div>
                    <div className="shrink-0 text-right text-[11px] text-[var(--muted)] tabular-nums">
                      {formatVolumeContracts(grp.totalVolume, locale)}
                    </div>
                  </div>
                  <div className="divide-y divide-[var(--line)]/60">
                    {grp.markets.map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => onOpenMarket?.(m)}
                        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left transition-colors hover:bg-[var(--field)]/45"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-extrabold text-[var(--text)] sm:text-sm">
                            {m.shortLabel ? m.shortLabel[locale] : m.title[locale]}
                          </div>
                          <div className="mt-1.5 h-[3px] w-full max-w-[300px] overflow-hidden rounded-full bg-[var(--field)]">
                            <div
                              className="h-full rounded-full bg-[var(--primary)]"
                              style={{ width: `${Math.max(4, m.lastYesPrice)}%` }}
                            />
                          </div>
                        </div>
                        <span className="flex h-8 min-w-[60px] items-center justify-center rounded-full border border-[var(--primary)]/50 bg-[var(--primary)]/8 px-3 text-xs font-extrabold tabular-nums text-[var(--primary)]">
                          {m.lastYesPrice}%
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              ))
            )
          ) : filteredMarketGroups.length === 0 ? (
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
                  <div className="shrink-0 text-right text-[11px] text-[var(--muted)] tabular-nums">
                    <div>{formatVolumeContracts(group.volumeContracts, locale)}</div>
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
              </section>
            ))
          )}
        </div>
      )}

      {/* NBA odds guides section (sample/preview mode only) */}
      {!isBackendMode && (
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
      )}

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
