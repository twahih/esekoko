import React, { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import type { ExchangeApiAdapter } from '../../api/contracts';
import { formatMoney, translate, type Locale } from '../../i18n';
import { NBA_TEAMS } from '../../sports/nbaMockData';
import type { BuyQuote, CashoutQuote, Side } from '../../types';
import { NbaTeamBadge } from './NbaTeamBadge';

interface NbaMarketRecord {
  id: number;
  status: string;
  outcome: string | null;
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

function getGameTeams(game: NbaGameRecord): { away: string; home: string } | null {
  const parsed = providerTeamNames(game.provider_ref);
  const home = game.home_team_name?.trim() || parsed?.[0];
  const away = game.away_team_name?.trim() || parsed?.[1];
  return away && home ? { away, home } : null;
}

function shortTeamName(name: string): string {
  const code = teamCode(name);
  return NBA_TEAMS[code]?.shortName ?? name;
}

function gameProbability(game: NbaGameRecord, side: Side): number | null {
  if (!game.market || game.market.status !== 'open') return null;
  return side === 'yes' ? game.market.ask_yes : game.market.ask_no;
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
  const [settledPayouts, setSettledPayouts] = useState<Record<number, number>>({});
  const [portfolioLoadError, setPortfolioLoadError] = useState(false);
  const [attribution, setAttribution] = useState({
    text: 'Powered by SportScore',
    link: 'https://sportscore.com/',
  });
  const [loadError, setLoadError] = useState(false);
  const [query, setQuery] = useState('');
  const [activeTab, setActiveTab] = useState<'games' | 'results'>('games');
  const [conferenceFilter, setConferenceFilter] = useState<'all' | 'East' | 'West'>('all');
  const [teamFilter, setTeamFilter] = useState('all');
  const [selected, setSelected] = useState<{ gameId: number; side: Side } | null>(null);
  const [amount, setAmount] = useState('500');
  const [limitPrice, setLimitPrice] = useState('50');
  const [sellQuantity, setSellQuantity] = useState('1');
  const [ticketAction, setTicketAction] = useState<'buy' | 'sell'>('buy');
  const [reviewing, setReviewing] = useState(false);
  const [heldQuantity, setHeldQuantity] = useState(0);
  const [quote, setQuote] = useState<BuyQuote | null>(null);
  const [cashoutQuote, setCashoutQuote] = useState<CashoutQuote | null>(null);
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
        if (backendEnabled && !isAdmin) {
          try {
            const portfolioResponse = await fetch('/api/portfolio', { credentials: 'include' });
            if (!portfolioResponse.ok) {
              throw new Error(`Portfolio unavailable (${portfolioResponse.status})`);
            }
            const portfolio = await portfolioResponse.json() as {
              settled?: Array<{ id: number; payout: number }>;
            };
            if (!cancelled) {
              setSettledPayouts(Object.fromEntries(
                (portfolio.settled ?? []).map((market) => [market.id, market.payout])
              ));
              setPortfolioLoadError(false);
            }
          } catch {
            if (!cancelled) setPortfolioLoadError(true);
          }
        }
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
  }, [backendEnabled, isAdmin]);

  const today = currentKigaliDate();
  const tomorrow = plusOneDay(today);
  const filteredGames = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return (games ?? []).filter((game) => {
      if ((activeTab === 'results') !== isFinal(game)) return false;
      const home = game.home_team_name ?? '';
      const away = game.away_team_name ?? '';
      const teams = getGameTeams(game);
      if (!teams || !game.market) return false;
      if (normalizedQuery && !`${teams.away} ${teams.home} ${away} ${home}`.toLowerCase().includes(normalizedQuery)) return false;
      const awayCode = teamCode(teams.away);
      const homeCode = teamCode(teams.home);
      if (conferenceFilter !== 'all'
          && NBA_TEAMS[homeCode]?.conference !== conferenceFilter
          && NBA_TEAMS[awayCode]?.conference !== conferenceFilter) {
        return false;
      }
      if (teamFilter !== 'all' && homeCode !== teamFilter && awayCode !== teamFilter) {
        return false;
      }
      return true;
    });
  }, [games, query, activeTab, conferenceFilter, teamFilter]);

  const teamOptions = useMemo(() => {
    const unique = new Map<string, { code: string; name: string }>();
    for (const game of games ?? []) {
      const teams = getGameTeams(game);
      if (!teams) continue;
      for (const name of [teams.away, teams.home]) {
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
  const selectedPrice = selected && selectedGame ? gameProbability(selectedGame, selected.side) : null;
  const parsedAmount = Math.max(100, Math.floor(Number(amount.replace(/\D/g, '')) || 100));
  const parsedLimitPrice = Math.min(98, Math.max(2, Math.floor(Number(limitPrice) || 50)));
  const parsedSellQuantity = Math.max(1, Math.floor(Number(sellQuantity) || 1));

  useEffect(() => {
    let cancelled = false;
    setQuote(null);
    setCashoutQuote(null);
    setQuoteError(null);
    setReviewing(false);
    if (!selected || !selectedMarket || !backendEnabled || isAdmin
        || selectedMarket.status !== 'open') {
      setQuoteLoading(false);
      return () => { cancelled = true; };
    }
    setQuoteLoading(true);
    const timer = window.setTimeout(async () => {
      if (ticketAction === 'buy') {
        if (selectedPrice === null) {
          setQuoteLoading(false);
          return;
        }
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
        return;
      }

      const me = await api.getMe();
      if (cancelled) return;
      if (!me.ok || !me.data) {
        setHeldQuantity(0);
        setQuoteError(me.error ?? localizedText(
          locale, 'Could not load your position.', 'Impossible de charger votre position.',
          'Ntibyashobotse kubona umwanya wawe.'
        ));
        setQuoteLoading(false);
        return;
      }
      const position = me.data.positions.find(
        (item) => item.market_id === selectedMarket.id
      );
      const held = position ? (selected.side === 'yes' ? position.yes : position.no) : 0;
      setHeldQuantity(held);
      if (held <= 0) {
        setCashoutQuote(null);
        setQuoteLoading(false);
        return;
      }
      const cashout = await api.quoteCashout({
        marketId: String(selectedMarket.id),
        side: selected.side,
        qty: Math.min(parsedSellQuantity, held),
      });
      if (cancelled) return;
      if (cashout.ok && cashout.data) {
        setCashoutQuote(cashout.data);
        setQuoteError(null);
      } else {
        setCashoutQuote(null);
        setQuoteError(cashout.error ?? localizedText(
          locale, 'Cashout quote unavailable', 'Devis de vente indisponible',
          'Igiciro cyo kugurisha ntikiboneka'
        ));
      }
      setQuoteLoading(false);
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [selected?.gameId, selected?.side, selectedMarket?.id, selectedMarket?.status,
    selectedPrice, parsedAmount, parsedSellQuantity, ticketAction, api, backendEnabled,
    isAdmin, locale]);

  const stale = games?.some((game) => game.status === 'live' && game.freshness === 'stale') ?? false;
  const selectedTeams = selectedGame ? getGameTeams(selectedGame) : null;
  const selectedTeamName = selectedTeams
    ? (selected?.side === 'yes' ? selectedTeams.home : selectedTeams.away)
    : '';
  const buyHasLiquidity = Boolean(quote && quote.contracts > 0);
  const sellHasLiquidity = Boolean(cashoutQuote && cashoutQuote.contracts > 0);
  const hasLiquidity = ticketAction === 'buy' ? buyHasLiquidity : sellHasLiquidity;
  const limitQuantity = ticketAction === 'buy'
    ? Math.floor(parsedAmount / (parsedLimitPrice + 1))
    : Math.min(parsedSellQuantity, heldQuantity);

  const submitTicket = async () => {
    if (!selected || !selectedMarket) return;
    setTradeLoading(true);
    setQuoteError(null);
    let result;
    if (ticketAction === 'buy' && buyHasLiquidity && selectedPrice !== null) {
      result = await api.quickBet({
        marketId: String(selectedMarket.id),
        side: selected.side,
        amount: parsedAmount,
        maxPrice: selectedPrice,
      });
    } else if (ticketAction === 'sell' && sellHasLiquidity && cashoutQuote) {
      result = await api.cashout({
        marketId: String(selectedMarket.id),
        side: selected.side,
        qty: cashoutQuote.contracts,
      });
    } else {
      result = await api.placeOrder({
        marketId: String(selectedMarket.id),
        side: ticketAction === 'buy'
          ? selected.side
          : selected.side === 'yes' ? 'no' : 'yes',
        price: parsedLimitPrice,
        qty: limitQuantity,
      });
    }
    setTradeLoading(false);
    if (!result.ok || !result.data) {
      setQuoteError(result.error ?? localizedText(
        locale, 'Order failed. Please try again.', 'Ordre refusé. Réessayez.',
        'Itegeko ntiryakunze. Ongera ugerageze.'
      ));
      return;
    }
    await onRefreshBackendUser();
    const message = localizedText(
      locale,
      `${result.data.filled} filled · ${result.data.resting} resting.`,
      `${result.data.filled} exécutés · ${result.data.resting} en attente.`,
      `${result.data.filled} byakozwe · ${result.data.resting} bitegereje.`
    );
    setTradeMessage(message);
    onNotify?.(message);
    setReviewing(false);
    setQuote(null);
    setCashoutQuote(null);
    const response = await fetch('/api/nba/games', { credentials: 'include' });
    if (response.ok) {
      const data = await response.json() as NbaGamesResponse;
      setGames(Array.isArray(data.games) ? data.games : []);
      setLastUpdated(data.last_updated ? Number(data.last_updated) : null);
    }
  };

  const ticket = selectedGame && selected && selectedMarket ? (
    <div className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="mt-1 text-sm font-extrabold text-[var(--text)]">
            {selectedTeams?.away} vs {selectedTeams?.home}
          </h2>
        </div>
        <button type="button" onClick={() => setSelected(null)}
          aria-label={localizedText(locale, 'Close ticket', 'Fermer le ticket', 'Funga itike')}
          className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--field)]">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex items-center gap-2">
        <button type="button" onClick={() => { setTicketAction('buy'); setReviewing(false); }}
          className={`rounded-md px-3 py-2 text-xs font-extrabold uppercase ${
            ticketAction === 'buy' ? 'bg-[var(--primary)] text-[var(--on-primary)]'
              : 'text-[var(--muted)] hover:bg-[var(--field)]'
          }`}>Buy</button>
        <button type="button" onClick={() => { setTicketAction('sell'); setReviewing(false); }}
          className={`rounded-md px-3 py-2 text-xs font-extrabold uppercase ${
            ticketAction === 'sell' ? 'bg-[var(--primary)] text-[var(--on-primary)]'
              : 'text-[var(--muted)] hover:bg-[var(--field)]'
          }`}>Sell</button>
      </div>

      <div className="flex items-center gap-2 rounded-[10px] bg-[var(--surface-subtle)] p-3">
        <NbaTeamBadge teamCode={teamCode(selectedTeamName)} size="sm" />
        <span className="min-w-0 flex-1 truncate text-sm font-extrabold text-[var(--text)]">
          {shortTeamName(selectedTeamName)}
        </span>
        <span className="text-[10px] text-[var(--muted)]">YES = home · NO = away</span>
      </div>

      <div className="grid grid-cols-2 gap-2">
        {(['yes', 'no'] as const).map((side) => {
          const price = side === 'yes' ? selectedMarket.ask_yes : selectedMarket.ask_no;
          return (
            <button key={side} type="button"
              onClick={() => { setSelected({ gameId: selectedGame.id, side }); setReviewing(false); }}
              className={`rounded-lg border px-3 py-2 text-xs font-extrabold ${
                selected.side === side ? 'border-[var(--primary)] bg-[var(--primary)]/15 text-[var(--primary)]'
                  : 'border-[var(--line)] text-[var(--muted)]'
              }`}>
              {side.toUpperCase()} {price === null ? '—' : `${price}%`}
            </button>
          );
        })}
      </div>

      <div className="space-y-2">
        <label htmlFor="nba-bet-amount" className="block text-xs font-bold text-[var(--muted)]">
          {ticketAction === 'buy'
            ? localizedText(locale, 'Amount (RWF)', 'Montant (RWF)', 'Amafaranga (RWF)')
            : localizedText(locale, 'Contracts to sell', 'Contrats à vendre', 'Amasezerano yo kugurisha')}
        </label>
        <input id="nba-bet-amount" inputMode="numeric" min="1" step="1" type="number"
          value={ticketAction === 'buy' ? amount : sellQuantity}
          onChange={(event) => {
            if (ticketAction === 'buy') setAmount(event.target.value);
            else setSellQuantity(event.target.value);
            setReviewing(false);
          }}
          className="h-11 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm font-bold text-[var(--text)] focus:border-[var(--primary)] focus:outline-none" />
        {ticketAction === 'buy' ? (
          <div className="grid grid-cols-3 gap-2">
            {[500, 1000, 5000].map((preset) => (
              <button type="button" key={preset} onClick={() => { setAmount(String(preset)); setReviewing(false); }}
                className="rounded-[7px] border border-[var(--line)] py-1.5 text-xs font-bold text-[var(--muted)] hover:text-[var(--text)]">
                {preset.toLocaleString('en-US')}
              </button>
            ))}
          </div>
        ) : (
          <p className="text-[10px] text-[var(--muted)]">
            {localizedText(locale, `Position available: ${heldQuantity} contracts.`,
              `Position disponible : ${heldQuantity} contrats.`,
              `Amasezerano ufite: ${heldQuantity}.`)}
          </p>
        )}
        <div className="flex items-center justify-between text-[10px] text-[var(--muted)]">
          <span>{localizedText(locale, 'Available balance', 'Solde disponible', 'Amafaranga ahari')}</span>
          <span>{formatMoney(availableCash, locale)}</span>
        </div>
      </div>

      {ticketAction === 'buy' && !buyHasLiquidity && !quoteLoading && (
        <div className="space-y-2 rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] p-3">
          <p className="text-xs font-bold text-[var(--no)]">
            {localizedText(locale, 'No liquidity at this price. Place a limit order instead.',
              'Aucune liquidité à ce prix. Placez plutôt un ordre limite.',
              'Nta biciro biriho kuri iki giciro. Shyiraho itegeko rigena igiciro.')}
          </p>
          <label htmlFor="nba-limit-price" className="block text-[10px] font-bold text-[var(--muted)]">
            {localizedText(locale, 'Limit price per contract (RWF)', 'Prix limite par contrat (RWF)',
              'Igiciro ntarengwa kuri buri masezerano (RWF)')}
          </label>
          <input id="nba-limit-price" type="number" min="2" max="98" value={limitPrice}
            onChange={(event) => { setLimitPrice(event.target.value); setReviewing(false); }}
            className="h-9 w-full rounded-md border border-[var(--line)] bg-[var(--field)] px-2 text-sm text-[var(--text)]" />
          <p className="text-[10px] text-[var(--muted)]">
            {limitQuantity} contracts · GTC, may rest until matched or cancelled.
          </p>
        </div>
      )}
      <div className="space-y-1.5 border-t border-[var(--line)] pt-3 text-xs">
        <div className="flex justify-between gap-3">
          <span className="text-[var(--muted)]">{localizedText(locale, 'Price per contract',
            'Prix par contrat', 'Igiciro kuri buri masezerano')}</span>
          <b>{ticketAction === 'buy'
            ? (buyHasLiquidity && quote?.averagePrice !== null
              ? formatMoney(quote?.averagePrice ?? 0, locale)
              : !buyHasLiquidity ? formatMoney(parsedLimitPrice, locale) : '—')
            : (cashoutQuote?.averagePrice == null ? '—'
              : formatMoney(Math.round(cashoutQuote.averagePrice), locale))}</b>
        </div>
        <div className="flex justify-between gap-3"><span className="text-[var(--muted)]">
          {localizedText(locale, 'Fee', 'Frais', 'Amafaranga ya serivisi')}</span>
          <b>{ticketAction === 'buy' && quote ? formatMoney(quote.fee, locale)
            : ticketAction === 'sell' && cashoutQuote ? formatMoney(cashoutQuote.fee, locale) : '—'}</b>
        </div>
        <div className="flex justify-between gap-3 font-extrabold">
          <span>{ticketAction === 'buy'
            ? localizedText(locale, 'Max payout', 'Gain maximal', 'Amafaranga ntarengwa')
            : localizedText(locale, 'Cashout receive', 'Montant de vente', 'Amafaranga yakirwa')}</span>
          <b>{ticketAction === 'buy' && quote ? formatMoney(quote.payout, locale)
            : ticketAction === 'sell' && cashoutQuote ? formatMoney(cashoutQuote.receive, locale) : '—'}</b>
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
      ) : selectedMarket.status !== 'open' ? (
        <p role="alert" className="text-xs text-[var(--no)]">
          {localizedText(locale, 'This market is not open for trading.',
            'Ce marché n’est pas ouvert au trading.', 'Iri soko ntiryemera ubucuruzi.')}
        </p>
      ) : reviewing ? (
        <div className="space-y-2">
          <p className="rounded-lg bg-[var(--surface-subtle)] p-3 text-xs text-[var(--text)]">
            {ticketAction === 'buy'
              ? `${quote?.contracts ?? limitQuantity} contracts · ${quote ? formatMoney(quote.estimatedCost, locale) : formatMoney(limitQuantity * (parsedLimitPrice + 1), locale)} total`
              : `${cashoutQuote?.contracts ?? limitQuantity} contracts · ${cashoutQuote ? formatMoney(cashoutQuote.receive, locale) : 'Limit order, not an immediate sale'}`}
          </p>
          <button type="button" disabled={tradeLoading || limitQuantity <= 0
              || (ticketAction === 'sell' && heldQuantity <= 0)}
            onClick={() => void submitTicket()}
            className="h-11 w-full rounded-[9px] bg-[var(--primary)] text-sm font-extrabold text-[var(--on-primary)] disabled:opacity-45">
            {tradeLoading ? localizedText(locale, 'Submitting…', 'Envoi…', 'Birimo koherezwa…')
              : localizedText(locale, ticketAction === 'buy' ? 'Place buy' : 'Place sell',
                ticketAction === 'buy' ? 'Confirmer l’achat' : 'Confirmer la vente',
                ticketAction === 'buy' ? 'Emeza kugura' : 'Emeza kugurisha')}
          </button>
          <button type="button" onClick={() => setReviewing(false)}
            className="h-9 w-full rounded-[9px] border border-[var(--line)] text-xs font-bold text-[var(--muted)]">
            {localizedText(locale, 'Edit order', 'Modifier', 'Hindura')}
          </button>
        </div>
      ) : (
        <button type="button"
          disabled={quoteLoading || tradeLoading || (ticketAction === 'sell' && heldQuantity <= 0)
            || (!hasLiquidity && limitQuantity <= 0)}
          onClick={() => setReviewing(true)}
          className="h-11 w-full rounded-[9px] bg-[var(--primary)] text-sm font-extrabold text-[var(--on-primary)] disabled:cursor-not-allowed disabled:opacity-45">
          {ticketAction === 'buy'
            ? localizedText(locale, buyHasLiquidity ? 'Review Buy' : 'Review limit order',
              buyHasLiquidity ? 'Vérifier l’achat' : 'Vérifier l’ordre limite',
              buyHasLiquidity ? 'Suzuma ibyo ugura' : 'Suzuma itegeko ntarengwa')
            : localizedText(locale, sellHasLiquidity ? 'Review Sell' : 'Review limit sell',
              sellHasLiquidity ? 'Vérifier la vente' : 'Vérifier la vente limite',
              sellHasLiquidity ? 'Suzuma ibyo ugurisha' : 'Suzuma igurisha ntarengwa')}
        </button>
      )}
      {ticketAction === 'sell' && !sellHasLiquidity && !quoteLoading && heldQuantity > 0 && (
        <div className="space-y-2 rounded-lg border border-[var(--line)] bg-[var(--surface-subtle)] p-3">
          <p className="text-xs font-bold text-[var(--no)]">
            {localizedText(locale, 'No liquidity to cash out now. A limit order buys the opposite side.',
              'Aucune liquidité pour vendre maintenant. Un ordre limite achète le côté opposé.',
              'Nta biciro byo kugurisha ubu. Itegeko ntarengwa rigura uruhande rutandukanye.')}
          </p>
          <label htmlFor="nba-limit-price-sell" className="block text-[10px] font-bold text-[var(--muted)]">
            {localizedText(locale, 'Opposite-side limit price (RWF)', 'Prix limite du côté opposé (RWF)',
              'Igiciro ntarengwa cy’uruhande rutandukanye (RWF)')}
          </label>
          <input id="nba-limit-price-sell" type="number" min="2" max="98" value={limitPrice}
            onChange={(event) => { setLimitPrice(event.target.value); setReviewing(false); }}
            className="h-9 w-full rounded-md border border-[var(--line)] bg-[var(--field)] px-2 text-sm text-[var(--text)]" />
        </div>
      )}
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
        <div className="flex items-center gap-3">
          <img src="/assets/sports/leagues/nba.png" alt="NBA" className="h-10 w-10 object-contain" />
          <div>
            <div className="text-[10px] font-extrabold uppercase tracking-[0.12em] text-[var(--primary)]">Esekoko · NBA</div>
            <h1 className="heading-tight mt-1 text-2xl tracking-[-0.025em] text-[var(--text)] sm:text-[30px]">
              {localizedText(locale, 'Games & markets', 'Matchs et marchés', 'Imikino n’amasoko')}
            </h1>
          </div>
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

      <div className="flex gap-2" aria-label={localizedText(
        locale, 'Filter by conference', 'Filtrer par conférence', 'Shakisha ukurikije akarere'
      )}>
        {([
          ['all', localizedText(locale, 'All', 'Tous', 'Byose')],
          ['East', 'East'],
          ['West', 'West'],
        ] as const).map(([conference, label]) => (
          <button type="button" key={conference}
            onClick={() => { setConferenceFilter(conference); setTeamFilter('all'); }}
            className={`rounded-full border px-4 py-2 text-xs font-extrabold ${
              conferenceFilter === conference
                ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--primary)]'
                : 'border-[var(--line)] text-[var(--muted)]'
            }`}>{label}</button>
        ))}
      </div>

      <div className="grid auto-cols-max grid-flow-col grid-rows-2 gap-2 overflow-x-auto pb-1 no-scrollbar"
        aria-label={localizedText(locale, 'Filter by team', 'Filtrer par équipe', 'Shakisha ukurikije ikipe')}>
        {teamOptions.map((team) => (
          <button type="button" key={team.code} onClick={() => setTeamFilter(
            teamFilter === team.code ? 'all' : team.code
          )} className={`flex items-center gap-2 rounded-full border px-3 py-2 text-[11px] font-bold ${
            teamFilter === team.code
              ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--primary)]'
              : 'border-[var(--line)] text-[var(--muted)]'
          }`}>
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
                  const teams = getGameTeams(game);
                  if (!teams || !game.market) return null;
                  const { away, home } = teams;
                  const final = isFinal(game);
                  const live = game.status === 'live';
                  const renderTeamRow = (name: string, side: Side, score: string | null) => {
                    const price = gameProbability(game, side);
                    return (
                      <div key={side} className="grid grid-cols-[28px_minmax(75px,1fr)_minmax(50px,1.3fr)_38px_76px] items-center gap-2.5 px-3 py-2.5">
                        <NbaTeamBadge teamCode={teamCode(name)} size="sm" />
                        <span className="truncate text-xs font-bold text-[var(--text)]">
                          {shortTeamName(name)}
                        </span>
                        {final ? <span aria-hidden="true" /> : (
                          <div className="h-1.5 overflow-hidden rounded-full bg-[var(--line)]"
                            role="meter" aria-label={`${shortTeamName(name)} market price`}
                            aria-valuemin={0} aria-valuemax={100}
                            aria-valuenow={price ?? 0}>
                            <div className="h-full rounded-full bg-[var(--primary)] transition-[width]"
                              style={{ width: `${price ?? 0}%` }} />
                          </div>
                        )}
                        <span className="text-right text-sm font-extrabold tabular-nums text-[var(--text)]">
                          {score ?? '—'}
                        </span>
                        {final ? (
                          <span className="text-center text-[10px] font-bold text-[var(--muted)]">
                            {localizedText(locale, 'Final', 'Final', 'Yarangiye')}
                          </span>
                        ) : (
                          <button type="button"
                            aria-label={`${localizedText(locale, 'Open ticket for', 'Ouvrir le ticket pour',
                              'Fungura itike ya')} ${shortTeamName(name)} · ${price === null ? 'No liquidity' : `${price}%`}`}
                            onClick={() => {
                              setSelected({ gameId: game.id, side });
                              setTicketAction('buy');
                              setReviewing(false);
                              setTradeMessage(null);
                            }}
                            className={`rounded-[8px] border px-2 py-2 text-center text-xs font-extrabold tabular-nums ${
                              selected?.gameId === game.id && selected.side === side
                                ? 'border-[var(--primary)] bg-[var(--primary)]/15 text-[var(--primary)]'
                                : 'border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--text)] hover:border-[var(--primary)]'
                            }`}>
                            {price === null ? '—' : `${price}%`}
                          </button>
                        )}
                      </div>
                    );
                  };
                  return (
                    <article key={game.id} className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
                      <div className="flex items-center gap-3 border-b border-[var(--line)] px-3.5 py-3">
                        <img src="/assets/sports/leagues/nba.png" alt="NBA" className="h-8 w-8 shrink-0 object-contain" />
                        <div className="min-w-0">
                          <h3 className="truncate text-[13px] font-extrabold text-[var(--text)]">
                            {shortTeamName(away)} vs {shortTeamName(home)}
                          </h3>
                          <div className="truncate text-[10px] font-semibold text-[var(--muted)]">
                            {final ? localizedText(locale, 'Final', 'Final', 'Yarangiye')
                              : live
                                ? [game.status_text || localizedText(locale, 'Live', 'En direct', 'Birakomeje'),
                                  game.live_minute].filter(Boolean).join(' · ')
                                : formatKigaliDateTime(game.start_time, locale)}
                          </div>
                        </div>
                      </div>
                      <div className="divide-y divide-[var(--line)]/70">
                        {renderTeamRow(away, 'no', game.away_score)}
                        {renderTeamRow(home, 'yes', game.home_score)}
                      </div>
                      <div className="flex items-center justify-between border-t border-[var(--line)]/70 px-3.5 py-2 text-[10px] text-[var(--muted)]">
                        <span>{localizedText(locale, 'Volume', 'Volume', 'Ingano')}:
                          {' '}{game.market.volume.toLocaleString('en-US')} {localizedText(locale, 'contracts', 'contrats', 'amasezerano')}</span>
                        {final && (
                          <span role="status" className="font-bold text-[var(--text)]">
                            {['settled', 'voided'].includes(game.market.status)
                              ? localizedText(locale, 'Settled', 'Réglé', 'Byarishyuwe')
                              : localizedText(locale, 'Awaiting result', 'En attente du résultat', 'Hategerejwe igisubizo')}
                            {['settled', 'voided'].includes(game.market.status)
                              && Object.prototype.hasOwnProperty.call(settledPayouts, game.market.id)
                              ? ` · ${localizedText(locale, 'Payout', 'Paiement', 'Amafaranga yishyuwe')} ${formatMoney(settledPayouts[game.market.id], locale)}`
                              : ''}
                            {portfolioLoadError && ['settled', 'voided'].includes(game.market.status)
                              ? ` · ${localizedText(locale, 'Payout unavailable', 'Paiement indisponible', 'Amafaranga yishyuwe ntabonetse')}`
                              : ''}
                          </span>
                        )}
                        {live && game.freshness === 'stale' && (
                          <span className="font-bold text-[var(--no)]">
                            {localizedText(locale, 'Trading paused · stale', 'Trading suspendu · obsolète', 'Ubucuruzi burahagaze')}
                          </span>
                        )}
                        {live && game.freshness !== 'stale' && game.market.status === 'paused' && (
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
