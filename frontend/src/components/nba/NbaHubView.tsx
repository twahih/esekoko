import React, { useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { translate, type Locale } from '../../i18n';
import { NBA_TEAMS } from '../../sports/nbaMockData';
import { NbaTeamBadge } from './NbaTeamBadge';

interface NbaGameRecord {
  id: number;
  provider_ref: string;
  status: string;
  status_text: string | null;
  start_time: string | null;
  home_score: string | null;
  away_score: string | null;
  home_team_name: string | null;
  away_team_name: string | null;
  freshness: string;
}

interface NbaGamesResponse {
  games: NbaGameRecord[];
  last_updated: number | null;
  attribution?: { text: string; link: string };
}

interface NbaHubViewProps {
  locale: Locale;
}

function teamCode(name: string | null): string {
  if (!name) return 'NBA';
  const known = Object.entries(NBA_TEAMS).find(([, team]) =>
    `${team.city} ${team.name}`.toLowerCase() === name.toLowerCase()
      || team.shortName.toLowerCase() === name.toLowerCase()
      || name.toLowerCase().endsWith(team.name.toLowerCase())
  );
  if (known) return known[0];
  return name.split(/\s+/).filter(Boolean).at(-1)?.slice(0, 3).toUpperCase() || 'NBA';
}

function providerTeamNames(providerRef: string): [string, string] | null {
  const slug = providerRef.split('/').filter(Boolean).at(-1);
  const matchup = slug?.replace(/\.[a-z]+$/i, '').split('-vs-');
  if (!matchup || matchup.length !== 2) return null;
  const titleCase = (value: string) =>
    value.split('-').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
  return [titleCase(matchup[0]), titleCase(matchup[1])];
}

function localizedText(locale: Locale, english: string, french: string, kinyarwanda: string): string {
  if (locale === 'fr') return french;
  if (locale === 'rw') return kinyarwanda;
  return english;
}

function gameDateTime(startTime: string | null, locale: Locale): string {
  if (!startTime) {
    return localizedText(locale, 'Time unavailable', 'Heure indisponible', 'Igihe ntikiboneka');
  }
  const date = new Date(startTime);
  if (Number.isNaN(date.getTime())) {
    return localizedText(locale, 'Time unavailable', 'Heure indisponible', 'Igihe ntikiboneka');
  }
  return date.toLocaleString(locale === 'rw' ? 'rw-RW' : locale === 'fr' ? 'fr-FR' : 'en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export const NbaHubView: React.FC<NbaHubViewProps> = ({ locale }) => {
  const [games, setGames] = useState<NbaGameRecord[] | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [attribution, setAttribution] = useState({
    text: 'Powered by SportScore',
    link: 'https://sportscore.com/',
  });
  const [loadError, setLoadError] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState('');

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch('/api/nba/games', { credentials: 'include' });
        if (!response.ok) throw new Error(`NBA data unavailable (${response.status})`);
        const data = await response.json() as NbaGamesResponse;
        if (cancelled) return;
        setGames(Array.isArray(data.games) ? data.games : []);
        setLastUpdated(data.last_updated ? Number(data.last_updated) : null);
        if (data.attribution) setAttribution(data.attribution);
        setLoadError(false);
      } catch {
        if (!cancelled) {
          setGames([]);
          setLastUpdated(null);
          setLoadError(true);
        }
      }
    };

    void load();
    const timer = window.setInterval(() => void load(), 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const filteredGames = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return (games ?? []).filter((game) => {
      if (!normalizedQuery) return true;
      return `${game.away_team_name ?? ''} ${game.home_team_name ?? ''}`
        .toLowerCase()
        .includes(normalizedQuery);
    });
  }, [games, query]);

  const stale = games?.some((game) => game.freshness === 'stale') ?? false;

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex items-center justify-between gap-3">
        <h1 className="heading-tight text-2xl tracking-[-0.025em] text-[var(--text)] sm:text-[30px]">
          NBA
        </h1>
        {searchOpen ? (
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-[var(--muted)]" />
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={localizedText(locale, 'Search teams', 'Rechercher des équipes', 'Shakisha amakipe')}
              className="h-9 w-44 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] pl-8 pr-7 text-xs text-[var(--text)] placeholder:text-[var(--muted)] focus:border-[var(--primary)] focus:outline-none sm:w-56"
            />
            <button
              type="button"
              onClick={() => {
                setQuery('');
                setSearchOpen(false);
              }}
              aria-label={localizedText(locale, 'Close search', 'Fermer la recherche', 'Funga gushakisha')}
              className="absolute right-2 text-[var(--muted)] hover:text-[var(--text)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            aria-label={localizedText(locale, 'Search NBA games', 'Rechercher des matchs NBA', 'Shakisha imikino ya NBA')}
            className="flex h-9 w-9 items-center justify-center rounded-[8px] text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)]"
          >
            <Search className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="border-b border-[var(--line)]">
        <div className="pb-2.5 text-[11px] font-extrabold tracking-[0.05em] text-[var(--text)]">
          {localizedText(locale, 'GAMES', 'MATCHS', 'IMIKINO')}
        </div>
      </div>

      <div className="flex min-w-0 flex-wrap items-start justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 py-2 text-[11px] text-[var(--muted)]">
        <span>
          {translate(locale, 'nba.lastUpdated')}: {
            lastUpdated
              ? new Date(lastUpdated * 1000).toLocaleString(
                locale === 'rw' ? 'rw-RW' : locale === 'fr' ? 'fr-FR' : 'en-US'
              )
              : '—'
          }
        </span>
        {stale && (
          <span className="min-w-0 basis-full break-words font-bold text-[var(--no)]">
            {translate(locale, 'nba.staleWarning')} {translate(locale, 'nba.staleRule')}
          </span>
        )}
        <a
          href={attribution.link}
          target="_blank"
          rel="nofollow noopener noreferrer"
          className="font-bold text-[var(--primary)] underline underline-offset-2"
        >
          {translate(locale, 'nba.attribution')}
        </a>
      </div>

      {games === null ? (
        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-12 text-center">
          <p className="text-sm text-[var(--muted)]">{translate(locale, 'nba.loading')}</p>
        </div>
      ) : loadError ? (
        <div role="alert" className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-12 text-center">
          <p className="text-sm text-[var(--muted)]">{translate(locale, 'nba.unavailable')}</p>
        </div>
      ) : filteredGames.length === 0 ? (
        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-12 text-center">
          <p className="text-sm text-[var(--muted)]">
            {games.length === 0
              ? translate(locale, 'nba.unavailable')
              : localizedText(locale, 'No NBA games match your search.', 'Aucun match NBA ne correspond à la recherche.', 'Nta mukino wa NBA uhuye n’ishakisha.')}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredGames.map((game) => {
            const providerNames = providerTeamNames(game.provider_ref);
            const awayName = game.away_team_name || providerNames?.[0] || 'Team unavailable';
            const homeName = game.home_team_name || providerNames?.[1] || 'Team unavailable';
            const isFinal = game.status === 'finished' || game.status === 'final';
            const isLive = game.status === 'live';

            return (
              <article
                key={game.id}
                className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]"
              >
                <div className="flex items-start justify-between gap-3 px-4 pt-3.5 pb-2.5">
                  <div className="min-w-0">
                    <h2 className="truncate text-sm font-extrabold text-[var(--text)]">
                      {awayName} vs {homeName}
                    </h2>
                    <div className="text-[11px] font-medium text-[var(--muted)]">
                      {gameDateTime(game.start_time, locale)} · NBA
                    </div>
                  </div>
                  {isLive && (
                    <span className="shrink-0 rounded-full bg-[var(--no-bg)] px-2 py-1 text-[10px] font-extrabold uppercase text-[var(--no)]">
                      {game.status_text || localizedText(locale, 'Live', 'En direct', 'Birakomeje')}
                    </span>
                  )}
                </div>

                <div className="space-y-1 px-4 pb-3">
                  {[
                    {
                      name: awayName,
                      score: isFinal ? null : game.away_score,
                      venue: localizedText(locale, 'AWAY', 'EXTÉRIEUR', 'YASUYE'),
                    },
                    {
                      name: homeName,
                      score: isFinal ? null : game.home_score,
                      venue: localizedText(locale, 'HOME', 'DOMICILE', 'YAKIRIYE'),
                    },
                  ].map(({ name, score, venue }) => {
                    const code = teamCode(name);
                    return (
                      <div key={name} className="flex items-center gap-3 rounded-[10px] px-2 py-2">
                        <NbaTeamBadge teamCode={code} color={NBA_TEAMS[code]?.primaryColor} size="sm" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-extrabold text-[var(--text)] sm:text-[13px]">
                            {name}
                          </div>
                          <div className="text-[9px] font-bold uppercase tracking-[0.04em] text-[var(--muted)]">
                            {venue}
                          </div>
                        </div>
                        {score !== null && score !== undefined && (
                          <span className="text-sm font-extrabold tabular-nums text-[var(--text)]">
                            {score}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>

                {isFinal && (
                  <div className="border-t border-[var(--line)]/60 px-4 py-2 text-[11px] font-extrabold uppercase tracking-[0.04em] text-[var(--muted)]">
                    {translate(locale, 'nba.final')} · {game.home_score ?? '—'}–{game.away_score ?? '—'}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
