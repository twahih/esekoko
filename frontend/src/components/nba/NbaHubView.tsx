import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { ExchangeApiAdapter } from '../../api/contracts';
import { formatMoney, translate, type Locale } from '../../i18n';
import { NBA_TEAMS } from '../../sports/nbaMockData';
import type { BuyQuote, Side } from '../../types';
import { NbaTeamBadge } from './NbaTeamBadge';

interface NbaMarketRecord {
  id: number;
  status: string;
  ask_yes: number | null;
  ask_no: number | null;
  volume: number;
}

interface NbaGameRecord {
  id: number;
  provider_ref: string;
  status: string;
  status_text: string | null;
  live_minute: string | null;
  start_time: string | null;
  home_score: string | null;
  away_score: string | null;
  home_team_name: string | null;
  away_team_name: string | null;
  freshness: string;
  last_updated: number | null;
  market: NbaMarketRecord | null;
  market_draft: boolean;
}

interface NbaGamesResponse {
  games: NbaGameRecord[];
  last_updated: number | null;
  attribution?: { text: string; link: string };
}

interface NbaHubViewProps {
  locale: Locale;
  api: ExchangeApiAdapter;
  backendEnabled: boolean;
  isAdmin: boolean;
  availableCash: number;
  onRefreshBackendUser: () => Promise<void>;
  onNotify?: (message: string) => void;
}

type GameSection = { key: string; title: string; games: NbaGameRecord[] };

function localizedText(locale: Locale, english: string, french: string, kinyarwanda: string): string {
  if (locale === 'fr') return french;
  if (locale === 'rw') return kinyarwanda;
  return english;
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

function kigaliDateKey(value: string | null): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Kigali',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function currentKigaliDate(): string {
  return kigaliDateKey(new Date().toISOString()) ?? '';
}

function plusOneDay(dateKey: string): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + 1, 12));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')}`;
}

function formatKigaliDateTime(value: string | null, locale: Locale): string {
  if (!value) {
    return localizedText(locale, 'Time unavailable', 'Heure indisponible', 'Igihe ntikiboneka');
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return localizedText(locale, 'Time unavailable', 'Heure indisponible', 'Igihe ntikiboneka');
  }
  return new Intl.DateTimeFormat(locale === 'rw' ? 'rw-RW' : locale === 'fr' ? 'fr-FR' : 'en-US', {
    timeZone: 'Africa/Kigali',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

function formatKigaliDay(dateKey: string, locale: Locale): string {
  const [year, month, day] = dateKey.split('-').map(Number);
  return new Intl.DateTimeFormat(locale === 'rw' ? 'rw-RW' : locale === 'fr' ? 'fr-FR' : 'en-US', {
    timeZone: 'Africa/Kigali',
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

function isFinal(game: NbaGameRecord): boolean {
  return game.status === 'finished' || game.status === 'final';
}

export const NbaHubView: React.FC<NbaHubViewProps> = ({
  locale,
  api,
  backendEnabled,
  isAdmin,
  availableCash,
  onRefreshBackendUser,
  onNotify,
}) => {
  const [games, setGames] = useState<NbaGameRecord[] | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [attribution, setAttribution] = useState({
    text: 'Powered by SportScore',
    link: 'https://sportscore.com/',
  });
  const [loadError, setLoadError] = useState(false);
  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'games' | 'results'>('games');
  const [teamFilter, setTeamFilter] = useState('all');
  const [selected, setSelected] = useState<{ gameId: number; side: Side } | null>(null);
  const [amount, setAmount] = useState('500');
  const [quote, setQuote] = useState<BuyQuote | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [quoteError, setQuoteError] = useState<string | null>(null);
  const [tradeLoading, setTradeLoading] = useState(false);
  const [tradeMessage, setTradeMessage] = useState<string | null>(null);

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
    const timer = window.setInterval(() => void load(), 20_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  const today = currentKigaliDate();
  const tomorrow = plusOneDay(today);
  const filteredGames = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return (games ?? []).filter((game) => {
      if ((activeTab === 'results') !== isFinal(game)) return false;
      const home = game.home_team_name ?? '';
      const away = game.away_team_name ?? '';
      if (normalizedQuery && !`${away} ${home}`.toLowerCase().includes(normalizedQuery)) return false;
      if (teamFilter !== 'all' && teamCode(home) !== teamFilter && teamCode(away) !== teamFilter) {
        return false;
      }
      return true;
    });
  }, [games, query, activeTab, teamFilter]);

  const teamOptions = useMemo(() => {
    const unique = new Map<string, { code: string; name: string }>();
    for (const game of games ?? []) {
      for (const name of [game.away_team_name, game.home_team_name]) {
        if (!name) continue;
        unique.set(teamCode(name), { code: teamCode(name), name });
      }
    }
    return [...unique.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [games]);

  const sections = useMemo<GameSection[]>(() => {
    if (activeTab === 'results') {
      return filteredGames.length
        ? [{ key: 'results', title: localizedText(locale, 'Results', 'Résultats', 'Ibyavuye mu mikino'), games: filteredGames }]
        : [];
    }
    const live = filteredGames.filter((game) => game.status === 'live');
    const upcoming = filteredGames.filter((game) => !isFinal(game) && game.status !== 'live');
    const laterToday = upcoming.filter((game) => kigaliDateKey(game.start_time) === today);
    const nextDay = upcoming.filter((game) => kigaliDateKey(game.start_time) === tomorrow);
    const later = upcoming.filter((game) => {
      const date = kigaliDateKey(game.start_time);
      return date !== today && date !== tomorrow;
    });
    const result: GameSection[] = [];
    if (live.length) result.push({ key: 'live', title: localizedText(locale, 'Happening now', 'En cours', 'Birimo kuba'), games: live });
    if (laterToday.length) result.push({ key: 'today', title: localizedText(locale, 'Later today · Kigali time', 'Plus tard aujourd’hui · heure de Kigali', 'Nyuma y’uyu munsi · isaha ya Kigali'), games: laterToday });
    if (nextDay.length) result.push({ key: 'tomorrow', title: localizedText(locale, 'Tomorrow · Kigali time', 'Demain · heure de Kigali', 'Ejo · isaha ya Kigali'), games: nextDay });
    const byDate = new Map<string, NbaGameRecord[]>();
    for (const game of later) {
      const key = kigaliDateKey(game.start_time) ?? 'unknown';
      byDate.set(key, [...(byDate.get(key) ?? []), game]);
    }
    for (const [key, items] of [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      result.push({ key, title: key === 'unknown'
        ? localizedText(locale, 'Date unavailable', 'Date indisponible', 'Itariki ntizwi')
        : formatKigaliDay(key, locale), games: items });
    }
    return result;
  }, [activeTab, filteredGames, locale, today, tomorrow]);

  const selectedGame = selected
    ? (games ?? []).find((game) => game.id === selected.gameId) ?? null
    : null;
  const selectedMarket = selectedGame?.market ?? null;
  const selectedPrice = selected && selectedMarket
    ? (selected.side === 'yes' ? selectedMarket.ask_yes : selectedMarket.ask_no)
    : null;
  const parsedAmount = Math.max(100, Math.floor(Number(amount.replace(/\D/g, '')) || 100));

  useEffect(() => {
    let cancelled = false;
    setQuote(null);
    setQuoteError(null);
    if (!selected || !selectedMarket || selectedPrice === null || selectedPrice === undefined
        || !backendEnabled || isAdmin) {
      setQuoteLoading(false);
      return () => { cancelled = true; };
    }
    setQuoteLoading(true);
    const timer = window.setTimeout(async () => {
      const result = await api.quoteBuy({
        marketId: String(selectedMarket.id),
        side: selected.side,
        amount: parsedAmount,
        maxPrice: selectedPrice,
      });
      if (cancelled) return;
      if (result.ok && result.data) {
        setQuote(result.data);
        setQuoteError(null);
      } else {
        setQuote(null);
        setQuoteError(result.error ?? localizedText(
          locale, 'Quote unavailable', 'Devis indisponible', 'Igiciro ntikiboneka'
        ));
      }
      setQuoteLoading(false);
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [selected?.gameId, selected?.side, selectedMarket?.id, selectedPrice,
    parsedAmount, api, backendEnabled, isAdmin, locale]);

  const stale = games?.some((game) => game.status === 'live' && game.freshness === 'stale') ?? false;
  const teamLabel = (game: NbaGameRecord, side: Side) => {
    const name = side === 'yes' ? game.home_team_name : game.away_team_name;
    return name ?? localizedText(locale, 'Team unavailable', 'Équipe indisponible', 'Ikipe ntiboneka');
  };
  const ticket = selectedGame && selected && selectedMarket ? (
    <div className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[10px] font-extrabold uppercase tracking-wide text-[var(--muted)]">
            {localizedText(locale, 'Game winner', 'Vainqueur du match', 'Uwatsinze umukino')}
          </div>
          <h2 className="mt-1 text-sm font-extrabold text-[var(--text)]">
            {selectedGame.away_team_name} @ {selectedGame.home_team_name}
          </h2>
        </div>
        <button type="button" onClick={() => setSelected(null)}
          aria-label={localizedText(locale, 'Close ticket', 'Fermer le ticket', 'Funga itike')}
          className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--field)]">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="rounded-[10px] bg-[var(--surface-subtle)] p-3">
        <div className="flex items-center gap-2">
          <NbaTeamBadge teamCode={teamCode(teamLabel(selectedGame, selected.side))} size="sm" />
          <span className="min-w-0 flex-1 truncate text-sm font-extrabold text-[var(--text)]">
            {teamLabel(selectedGame, selected.side)}
          </span>
          <span className="text-sm font-extrabold tabular-nums text-[var(--text)]">
            {selectedPrice == null
              ? localizedText(locale, 'No current ask', 'Aucune offre actuelle', 'Nta giciro gihari')
              : `${formatMoney(selectedPrice, locale)} / ${localizedText(locale, 'contract', 'contrat', 'amasezerano')}`}
          </span>
        </div>
        <div className="mt-1 text-[10px] text-[var(--muted)]">
          {localizedText(locale, 'Real order-book ask · Yes = home team, No = away team',
            'Offre réelle du carnet · Oui = équipe à domicile, Non = équipe extérieure',
            'Igiciro cyo muri order book · Yego = ikipe yakiriye, Oya = ikipe yasuye')}
        </div>
      </div>

      <div className="space-y-2">
        <label htmlFor="nba-bet-amount" className="block text-xs font-bold text-[var(--muted)]">
          {localizedText(locale, 'Amount (RWF)', 'Montant (RWF)', 'Amafaranga (RWF)')}
        </label>
        <input id="nba-bet-amount" inputMode="numeric" min="100" step="100" type="number"
          value={amount} onChange={(event) => setAmount(event.target.value)}
          className="h-11 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm font-bold text-[var(--text)] focus:border-[var(--primary)] focus:outline-none" />
        <div className="grid grid-cols-3 gap-2">
          {[500, 1000, 5000].map((preset) => (
            <button type="button" key={preset} onClick={() => setAmount(String(preset))}
              className="rounded-[7px] border border-[var(--line)] py-1.5 text-xs font-bold text-[var(--muted)] hover:text-[var(--text)]">
              {preset.toLocaleString('en-US')}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1.5 border-t border-[var(--line)] pt-3 text-xs">
        <div className="flex justify-between gap-3"><span className="text-[var(--muted)]">{localizedText(locale, 'Contracts', 'Contrats', 'Amasezerano')}</span><b>{quoteLoading ? '…' : quote?.contracts ?? '—'}</b></div>
        <div className="flex justify-between gap-3"><span className="text-[var(--muted)]">{localizedText(locale, 'Average price', 'Prix moyen', 'Igiciro mpuzandengo')}</span><b>{quote?.averagePrice == null ? '—' : formatMoney(quote.averagePrice, locale)}</b></div>
        <div className="flex justify-between gap-3"><span className="text-[var(--muted)]">{localizedText(locale, 'Fee', 'Frais', 'Amafaranga ya serivisi')}</span><b>{quote ? formatMoney(quote.fee, locale) : '—'}</b></div>
        <div className="flex justify-between gap-3"><span className="text-[var(--muted)]">{localizedText(locale, 'Payout if right', 'Gain si correct', 'Ibyishyurwa nibyo')}</span><b>{quote ? formatMoney(quote.payout, locale) : '—'}</b></div>
        <div className="flex justify-between gap-3 font-extrabold"><span>{localizedText(locale, 'Potential profit', 'Profit potentiel', 'Inyungu ishoboka')}</span><b>{quote ? formatMoney(quote.profit, locale) : '—'}</b></div>
        <div className="flex justify-between gap-3 pt-1 text-[10px] text-[var(--muted)]">
          <span>{localizedText(locale, 'Available balance', 'Solde disponible', 'Amafaranga ahari')}</span>
          <span>{formatMoney(availableCash, locale)}</span>
        </div>
      </div>

      {quoteError && <p role="alert" className="text-xs font-semibold text-[var(--no)]">{quoteError}</p>}
      {tradeMessage && <p role="status" className="text-xs font-semibold text-[var(--primary)]">{tradeMessage}</p>}
      {isAdmin ? (
        <p className="rounded-[8px] bg-[var(--surface-subtle)] p-2 text-xs text-[var(--muted)]">
          {localizedText(locale, 'Admin accounts cannot trade.', 'Les comptes administrateur ne peuvent pas trader.', 'Konti z’abayobozi ntizemerewe gucuruza.')}
        </p>
      ) : !backendEnabled ? (
        <p role="alert" className="text-xs text-[var(--no)]">
          {localizedText(locale, 'Live backend trading is unavailable.', 'Le trading backend est indisponible.', 'Ubucuruzi bwa seriveri ntibuboneka.')}
        </p>
      ) : (
        <button type="button" disabled={!quote || quote.contracts <= 0 || quoteLoading || tradeLoading}
          onClick={async () => {
            if (!quote || !selected || !selectedMarket || selectedPrice == null) return;
            setTradeLoading(true);
            setTradeMessage(null);
            const result = await api.quickBet({
              marketId: String(selectedMarket.id),
              side: selected.side,
              amount: parsedAmount,
              maxPrice: selectedPrice,
            });
            setTradeLoading(false);
            if (!result.ok || !result.data) {
              setQuoteError(result.error ?? localizedText(
                locale, 'Trade failed. Please try again.', 'Échec de l’ordre. Réessayez.',
                'Ubucuruzi ntibwakozwe. Ongera ugerageze.'
              ));
              return;
            }
            await onRefreshBackendUser();
            const message = localizedText(
              locale,
              `Filled ${result.data.filled} contracts.`,
              `${result.data.filled} contrats exécutés.`,
              `Hakozwe amasezerano ${result.data.filled}.`
            );
            setTradeMessage(message);
            onNotify?.(message);
            setQuote(null);
            setSelected(null);
          }}
          className="h-11 w-full rounded-[9px] bg-[var(--primary)] text-sm font-extrabold text-[var(--on-primary)] disabled:cursor-not-allowed disabled:opacity-45">
          {tradeLoading
            ? localizedText(locale, 'Submitting…', 'Envoi…', 'Birimo koherezwa…')
            : localizedText(locale, 'Confirm quick bet', 'Confirmer le pari rapide', 'Emeza itega ryihuse')}
        </button>
      )}
      <p className="text-[10px] leading-relaxed text-[var(--muted)]">
        {localizedText(locale, 'Immediate-or-cancel. The order will not rest on the book.',
          'Exécution immédiate ou annulation. L’ordre ne restera pas dans le carnet.',
          'Bikorwa ako kanya cyangwa bigahagarara. Itegeko ntirisigara muri order book.')}
      </p>
    </div>
  ) : null;

  const staleWarning = localizedText(
    locale,
    'Live scores are stale: trading is paused when the source has not updated for 45 seconds.',
    'Les scores en direct sont obsolètes : le trading est suspendu si la source ne s’actualise pas pendant 45 secondes.',
    'Amanota ariho arashaje: ubucuruzi burahagarara iyo amakuru amaze amasegonda 45 atavugururwa.'
  );

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <div className="text-[10px] font-extrabold uppercase tracking-[0.12em] text-[var(--primary)]">Esekoko · NBA</div>
          <h1 className="heading-tight mt-1 text-2xl tracking-[-0.025em] text-[var(--text)] sm:text-[30px]">
            {localizedText(locale, 'Games & markets', 'Matchs et marchés', 'Imikino n’amasoko')}
          </h1>
        </div>
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
          placeholder={localizedText(locale, 'Search teams', 'Rechercher des équipes', 'Shakisha amakipe')}
          aria-label={localizedText(locale, 'Search teams', 'Rechercher des équipes', 'Shakisha amakipe')}
          className="h-10 w-full rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:border-[var(--primary)] focus:outline-none sm:w-56" />
      </div>

      <div className="flex items-center gap-2 border-b border-[var(--line)]">
        {(['games', 'results'] as const).map((tab) => (
          <button type="button" key={tab} onClick={() => { setActiveTab(tab); setSelected(null); }}
            className={`border-b-2 px-2 py-2 text-xs font-extrabold ${activeTab === tab
              ? 'border-[var(--primary)] text-[var(--text)]'
              : 'border-transparent text-[var(--muted)] hover:text-[var(--text)]'}`}>
            {tab === 'games'
              ? localizedText(locale, 'Games', 'Matchs', 'Imikino')
              : localizedText(locale, 'Results', 'Résultats', 'Ibyavuye mu mikino')}
          </button>
        ))}
        <span className="ml-auto text-[10px] text-[var(--muted)]">
          {localizedText(locale, 'All times Kigali', 'Heure de Kigali', 'Isaha ya Kigali')}
        </span>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar" aria-label={localizedText(
        locale, 'Filter by team', 'Filtrer par équipe', 'Shakisha ukurikije ikipe'
      )}>
        <button type="button" onClick={() => setTeamFilter('all')}
          className={`shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-bold ${teamFilter === 'all'
            ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--primary)]'
            : 'border-[var(--line)] text-[var(--muted)]'}`}>
          {localizedText(locale, 'All teams', 'Toutes les équipes', 'Amakipe yose')}
        </button>
        {teamOptions.map((team) => (
          <button type="button" key={team.code} onClick={() => setTeamFilter(
            teamFilter === team.code ? 'all' : team.code
          )} className={`flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold ${teamFilter === team.code
            ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--primary)]'
            : 'border-[var(--line)] text-[var(--muted)]'}`}>
            <NbaTeamBadge teamCode={team.code} size="xs" />
            {team.code}
          </button>
        ))}
      </div>

      <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
        <main className="min-w-0 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 py-2 text-[10px] text-[var(--muted)]">
            <span>{translate(locale, 'nba.lastUpdated')}: {lastUpdated
              ? new Date(lastUpdated * 1000).toLocaleString(
                locale === 'rw' ? 'rw-RW' : locale === 'fr' ? 'fr-FR' : 'en-US',
                { timeZone: 'Africa/Kigali' }
              )
              : '—'}</span>
            <a href={attribution.link} target="_blank" rel="nofollow noopener noreferrer"
              className="font-bold text-[var(--primary)] underline underline-offset-2">
              {translate(locale, 'nba.attribution')}
            </a>
            {stale && <span role="alert" className="basis-full font-bold text-[var(--no)]">{staleWarning}</span>}
          </div>

          {games === null ? (
            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-12 text-center text-sm text-[var(--muted)]">
              {translate(locale, 'nba.loading')}
            </div>
          ) : loadError ? (
            <div role="alert" className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-12 text-center text-sm text-[var(--muted)]">
              {translate(locale, 'nba.unavailable')}
            </div>
          ) : sections.length === 0 ? (
            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-12 text-center text-sm text-[var(--muted)]">
              {localizedText(locale, 'No connected-source games in this view.',
                'Aucun match provenant de la source connectée dans cette vue.',
                'Nta mikino iva ku makuru ahujwe iri muri uru rutonde.')}
            </div>
          ) : sections.map((section) => (
            <section key={section.key} className="space-y-2.5">
              <h2 className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-[0.07em] text-[var(--text)]">
                {section.key === 'live' && <span className="h-2 w-2 animate-pulse rounded-full bg-[var(--no)]" />}
                {section.title}
              </h2>
              <div className="space-y-2.5">
                {section.games.map((game) => {
                  const teams = providerTeamNames(game.provider_ref);
                  const away = game.away_team_name || teams?.[0] || localizedText(
                    locale, 'Away team', 'Équipe visiteuse', 'Ikipe yasuye'
                  );
                  const home = game.home_team_name || teams?.[1] || localizedText(
                    locale, 'Home team', 'Équipe à domicile', 'Ikipe yakiriye'
                  );
                  const final = isFinal(game);
                  const live = game.status === 'live';
                  const pricesAvailable = Boolean(
                    game.market?.status === 'open' && game.freshness === 'fresh'
                    && (game.status === 'upcoming' || game.status === 'scheduled' || live)
                  );
                  const renderPrice = (side: Side) => {
                    const price = side === 'yes' ? game.market?.ask_yes : game.market?.ask_no;
                    const team = side === 'yes' ? home : away;
                    return (
                      <button type="button" key={side}
                        disabled={!pricesAvailable || price == null || isAdmin || !backendEnabled}
                        onClick={() => {
                          setSelected({ gameId: game.id, side });
                          setTradeMessage(null);
                        }}
                        className={`flex min-w-0 items-center justify-between gap-2 rounded-[8px] border px-2.5 py-2 text-left transition-colors ${
                          selected?.gameId === game.id && selected.side === side
                            ? 'border-[var(--primary)] bg-[var(--primary)]/10'
                            : 'border-[var(--line)] bg-[var(--surface-subtle)] hover:border-[var(--primary)]/60'
                        } disabled:cursor-not-allowed disabled:opacity-55`}>
                        <span className="min-w-0 truncate text-[10px] font-bold text-[var(--muted)]">
                          {side === 'yes' ? localizedText(locale, 'HOME', 'DOM.', 'YAKIRIYE')
                            : localizedText(locale, 'AWAY', 'EXT.', 'YASUYE')} · {team}
                        </span>
                        <span className="shrink-0 text-xs font-extrabold tabular-nums text-[var(--text)]">
                          {price == null ? '—' : formatMoney(price, locale)}
                        </span>
                      </button>
                    );
                  };
                  return (
                    <article key={game.id} className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
                      <div className="flex items-center justify-between gap-3 px-3.5 py-3">
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="flex -space-x-1.5">
                            <NbaTeamBadge teamCode={teamCode(away)} size="sm" />
                            <NbaTeamBadge teamCode={teamCode(home)} size="sm" />
                          </div>
                          <div className="min-w-0">
                            <h3 className="truncate text-[13px] font-extrabold text-[var(--text)]">
                              {away} <span className="text-[var(--muted)]">@</span> {home}
                            </h3>
                            <div className="truncate text-[10px] text-[var(--muted)]">
                              {final ? localizedText(locale, 'Final', 'Final', 'Yarangiye')
                                : live
                                  ? [
                                    game.status_text || localizedText(
                                      locale, 'Live', 'En direct', 'Birakomeje'
                                    ),
                                    game.live_minute || localizedText(
                                      locale, 'Clock unavailable', 'Chronomètre indisponible',
                                      'Isaha y’umukino ntiboneka'
                                    ),
                                  ].join(' · ')
                                  : formatKigaliDateTime(game.start_time, locale)}
                            </div>
                          </div>
                        </div>
                        {(live || final) && (
                          <div className="flex shrink-0 items-center gap-2 text-sm font-extrabold tabular-nums text-[var(--text)]">
                            <span>{game.away_score ?? '—'}</span>
                            <span className="text-[var(--muted)]">–</span>
                            <span>{game.home_score ?? '—'}</span>
                            {live && <span className="rounded-full bg-[var(--no-bg)] px-2 py-1 text-[9px] uppercase text-[var(--no)]">LIVE</span>}
                          </div>
                        )}
                      </div>

                      {final && (
                        <div className="space-y-1 border-t border-[var(--line)] px-3.5 py-2">
                          {[
                            { name: away, score: game.away_score },
                            { name: home, score: game.home_score },
                          ].map((team) => (
                            <div key={team.name} className="flex items-center gap-2">
                              <NbaTeamBadge teamCode={teamCode(team.name)} size="xs" />
                              <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-[var(--text)]">
                                {team.name}
                              </span>
                              <span className="text-sm font-extrabold tabular-nums text-[var(--text)]">
                                {team.score ?? '—'}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {!final && (
                        <div className="grid grid-cols-2 gap-2 border-t border-[var(--line)] px-3.5 py-2.5">
                          {renderPrice('no')}
                          {renderPrice('yes')}
                        </div>
                      )}
                      <div className="flex items-center justify-between border-t border-[var(--line)]/70 px-3.5 py-2 text-[10px] text-[var(--muted)]">
                        <span>{final
                          ? `${localizedText(locale, 'Final score', 'Score final', 'Amanota ya nyuma')}: ${game.away_score ?? '—'}–${game.home_score ?? '—'}`
                          : game.market
                            ? `${localizedText(locale, 'Volume', 'Volume', 'Ingano')}: ${game.market.volume.toLocaleString('en-US')} ${localizedText(locale, 'contracts', 'contrats', 'amasezerano')}`
                            : game.market_draft
                              ? localizedText(locale, 'Market awaiting publication', 'Marché en attente de publication', 'Isoko ritegereje gutangazwa')
                              : localizedText(locale, 'Market not published', 'Marché non publié', 'Isoko ntiratangazwa')}</span>
                        {live && game.freshness === 'stale' && (
                          <span className="font-bold text-[var(--no)]">{localizedText(locale, 'Trading paused · stale', 'Trading suspendu · obsolète', 'Ubucuruzi burahagaze')}</span>
                        )}
                        {live && game.freshness !== 'stale' && game.market?.status === 'paused' && (
                          <span className="font-bold text-[var(--no)]">
                            {/(?:overtime|\bot\b)/i.test(game.status_text ?? '')
                              ? localizedText(locale, 'Trading closed in overtime', 'Trading fermé en prolongation', 'Ubucuruzi bwahagaritswe mu minota y’inyongera')
                              : /(?:4th|q4)/i.test(game.status_text ?? '')
                                ? localizedText(locale, 'Trading paused: source clock unavailable in Q4',
                                  'Trading suspendu : chronomètre absent au 4e quart-temps',
                                  'Ubucuruzi burahagaze: isaha ntiboneka mu gice cya 4')
                                : localizedText(locale, 'Trading paused', 'Trading suspendu', 'Ubucuruzi burahagaze')}
                          </span>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            </section>
          ))}
        </main>
        <aside className="hidden min-w-0 lg:block">
          <div className="sticky top-20">
            {ticket ?? (
              <div className="rounded-[12px] border border-dashed border-[var(--line)] bg-[var(--surface-subtle)] p-5 text-center text-xs text-[var(--muted)]">
                {localizedText(locale, 'Select a real order-book price to open your ticket.',
                  'Sélectionnez un prix du carnet réel pour ouvrir votre ticket.',
                  'Hitamo igiciro kiri muri order book kugira ngo ufungure itike.')}
              </div>
            )}
          </div>
        </aside>
      </div>

      {ticket && (
        <div className="fixed inset-0 z-[70] flex items-end bg-black/45 p-0 lg:hidden"
          role="dialog" aria-modal="true" aria-label={localizedText(
            locale, 'NBA bet ticket', 'Ticket NBA', 'Itike ya NBA'
          )}>
          <div className="max-h-[88vh] w-full overflow-y-auto rounded-t-[18px] bg-[var(--bg)] p-3 pb-safe">
            {ticket}
          </div>
        </div>
      )}
    </div>
  );
};
