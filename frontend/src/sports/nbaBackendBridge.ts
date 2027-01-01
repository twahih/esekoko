import type {
  BackendNbaGameDetail,
  BackendNbaGameSummary,
  BackendNbaStandingsResponse,
} from '../api/contracts';
import type { Locale } from '../i18n';
import type { Market } from '../types';
import { NBA_TEAMS } from './nbaMockData';
import type { NbaGame, NbaScheduleDayKey, NbaTeam, ScoreboardTickerItem } from './nbaTypes';

const TEAMS_LIST = Object.values(NBA_TEAMS);

export function resolveNbaTeamCode(teamNameOrCode: string | null | undefined): string {
  const raw = (teamNameOrCode ?? '').trim();
  if (!raw) return 'NBA';
  const upper = raw.toUpperCase();
  if (NBA_TEAMS[upper]) return upper;

  const lower = raw.toLowerCase();
  const exact = TEAMS_LIST.find(
    (t) =>
      t.shortName.toLowerCase() === lower ||
      `${t.city} ${t.name}`.toLowerCase() === lower ||
      t.name.toLowerCase() === lower
  );
  if (exact) return exact.code;

  const byTeamName = TEAMS_LIST.find(
    (t) =>
      lower.includes(t.name.toLowerCase()) ||
      t.shortName.toLowerCase().includes(lower) ||
      lower.includes(t.shortName.toLowerCase())
  );
  if (byTeamName) return byTeamName.code;

  const byCity = TEAMS_LIST.find((t) => lower.includes(t.city.toLowerCase()));
  if (byCity) return byCity.code;

  return upper.replace(/[^A-Z]/g, '').slice(0, 3) || 'NBA';
}

export function getTeamDisplayMeta(codeOrName: string): NbaTeam {
  const code = resolveNbaTeamCode(codeOrName);
  if (NBA_TEAMS[code]) return NBA_TEAMS[code];
  return {
    code,
    city: codeOrName,
    name: codeOrName,
    shortName: codeOrName,
    conference: 'East',
    division: 'NBA',
    primaryColor: '#1D428A',
    secondaryColor: '#C8102E',
    wins: 0,
    losses: 0,
    streak: '—',
    last10: '—',
  };
}

function toIsoLocalDayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `date-${y}-${m}-${day}`;
}

function parseDayAndTime(startTime: string | number | null | undefined): {
  dayKey: NbaScheduleDayKey;
  dayLabel: string;
  dateTimeLabel: string;
  tipoffHeading: string;
  tipoffTimeLabel: string;
  startTimestampMs?: number;
} {
  if (startTime === null || startTime === undefined || startTime === '') {
    return {
      dayKey: 'today',
      dayLabel: 'Today',
      dateTimeLabel: 'Schedule TBD',
      tipoffHeading: 'Schedule TBD',
      tipoffTimeLabel: 'TBD',
    };
  }
  const asNum = Number(startTime);
  const date =
    Number.isFinite(asNum) && asNum > 1e9
      ? new Date(asNum > 1e12 ? asNum : asNum * 1000)
      : new Date(String(startTime));

  if (Number.isNaN(date.getTime())) {
    return {
      dayKey: 'today',
      dayLabel: 'Today',
      dateTimeLabel: String(startTime),
      tipoffHeading: 'Scheduled',
      tipoffTimeLabel: String(startTime),
    };
  }

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfGame = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const diffDays = Math.round((startOfGame - startOfToday) / 86_400_000);

  const dayKey: NbaScheduleDayKey =
    diffDays === 0 ? 'today' : diffDays === 1 ? 'tomorrow' : toIsoLocalDayKey(date);

  const dayLabel =
    diffDays === 0
      ? 'Later today'
      : diffDays === 1
        ? 'Tomorrow'
        : diffDays === -1
          ? 'Yesterday'
          : date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

  const dateStr = date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const timeStr = date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const tipoffHeading = date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });

  return {
    dayKey,
    dayLabel,
    dateTimeLabel: `${dateStr} @ ${timeStr}`,
    tipoffHeading,
    tipoffTimeLabel: timeStr,
    startTimestampMs: date.getTime(),
  };
}

function mapStatus(rawStatus: string | null | undefined): 'upcoming' | 'live' | 'final' {
  const s = (rawStatus ?? '').toLowerCase();
  if (s === 'live' || s === 'inprogress' || s === 'in_progress') return 'live';
  if (s === 'finished' || s === 'final' || s === 'ended' || s === 'closed') return 'final';
  return 'upcoming';
}

function clampProb(value: number | null | undefined, fallback = 50): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.max(1, Math.min(99, Math.round(value)));
}

export function mapBackendNbaGame(row: BackendNbaGameSummary | BackendNbaGameDetail): NbaGame {
  const awayTeam = resolveNbaTeamCode(row.away_team_name);
  const homeTeam = resolveNbaTeamCode(row.home_team_name);
  const status = mapStatus(row.status);
  const timing = parseDayAndTime(row.start_time);

  const parsedAway =
    row.away_score !== null && row.away_score !== undefined && row.away_score !== ''
      ? Number(row.away_score)
      : undefined;
  const parsedHome =
    row.home_score !== null && row.home_score !== undefined && row.home_score !== ''
      ? Number(row.home_score)
      : undefined;
  const awayScore = Number.isFinite(parsedAway) ? parsedAway : undefined;
  const homeScore = Number.isFinite(parsedHome) ? parsedHome : undefined;

  const askYes = typeof row.market?.ask_yes === 'number' ? row.market.ask_yes : null;
  const askNo = typeof row.market?.ask_no === 'number' ? row.market.ask_no : null;
  const bestYesBid =
    typeof row.market?.best_yes_bid === 'number'
      ? row.market.best_yes_bid
      : askNo !== null
        ? 100 - askNo
        : null;
  const bestNoBid =
    typeof row.market?.best_no_bid === 'number'
      ? row.market.best_no_bid
      : askYes !== null
        ? 100 - askYes
        : null;
  const midpointYes =
    typeof row.market?.midpoint_yes === 'number'
      ? row.market.midpoint_yes
      : askYes !== null && bestYesBid !== null
        ? Math.round((bestYesBid + askYes) / 2)
        : null;

  const hasLiveQuote = Boolean(
    row.market &&
      (askYes !== null || askNo !== null || typeof row.market.last === 'number')
  );

  const fallbackFair = clampProb(row.market_fair_price ?? undefined, 50);

  let homeProb = fallbackFair;
  let awayProb = 100 - homeProb;

  if (
    status === 'final' &&
    awayScore !== undefined &&
    homeScore !== undefined &&
    awayScore !== homeScore
  ) {
    homeProb = homeScore > awayScore ? 99 : 1;
    awayProb = homeScore > awayScore ? 1 : 99;
  } else if (hasLiveQuote && row.market) {
    // Canonical midpoint chance; always totals 100% (never independent asks summing >100%)
    const canonicalHome =
      midpointYes ??
      row.market.last ??
      askYes ??
      (askNo !== null ? 100 - askNo : fallbackFair);
    homeProb = clampProb(canonicalHome, fallbackFair);
    awayProb = 100 - homeProb;
  }

  const volume = row.market?.volume ?? 0;
  let tradersLabel = 'Scheduled';
  if (status === 'final') {
    tradersLabel = volume > 0 ? `${volume} vol · Final` : 'Final · SportScore';
  } else if (row.market) {
    tradersLabel =
      volume > 0 ? `${volume} vol` : hasLiveQuote ? 'Live book' : 'No quotes yet';
  } else if (row.market_draft) {
    tradersLabel = 'Draft · Unpublished';
  }

  const detailRow = row as BackendNbaGameDetail;

  return {
    id: `be-${row.id}`,
    backendGameId: row.id,
    backendMarketId: row.market ? String(row.market.id) : undefined,
    dayKey: status === 'live' ? 'today' : timing.dayKey,
    dayLabel: timing.dayLabel,
    dateTimeLabel: timing.dateTimeLabel,
    tipoffHeading: timing.tipoffHeading,
    tipoffTimeLabel: timing.tipoffTimeLabel,
    startTimestampMs: timing.startTimestampMs,
    status,
    livePeriod:
      status === 'live'
        ? row.live_minute || row.status_text || 'LIVE'
        : row.status_text || undefined,
    venue: row.venue ?? undefined,
    awayTeam,
    homeTeam,
    awayScore,
    homeScore,
    awayProb,
    homeProb,
    askYes,
    askNo,
    bestYesBid,
    bestNoBid,
    midpointYes,
    volumeContracts: volume,
    tradersLabel,
    hasLiveQuote,
    marketFairPrice: row.market_fair_price ?? undefined,
    marketStatus: row.market?.status,
    marketDraft: row.market_draft,
    freshness: row.freshness,
    periods: row.periods ?? null,
    boxScore: detailRow.box_score ?? null,
  };
}

export function buildLiveScoreboardTicker(games: NbaGame[]): ScoreboardTickerItem[] {
  if (games.length === 0) return [];
  const live = games.filter((g) => g.status === 'live');
  const upcoming = games.filter((g) => g.status === 'upcoming');
  const finals = games.filter((g) => g.status === 'final').slice(-4).reverse();

  const ordered = [...live, ...upcoming, ...finals].slice(0, 8);
  return ordered.map((game) => {
    const away = getTeamDisplayMeta(game.awayTeam);
    const home = getTeamDisplayMeta(game.homeTeam);
    const hasScores = game.awayScore !== undefined && game.homeScore !== undefined;
    const isFinal = game.status === 'final';
    const isLive = game.status === 'live';

    const awayValue =
      isLive || isFinal
        ? String(game.awayScore ?? 0)
        : game.hasLiveQuote
          ? `${game.awayProb}%`
          : '—';
    const homeValue =
      isLive || isFinal
        ? String(game.homeScore ?? 0)
        : game.hasLiveQuote
          ? `${game.homeProb}%`
          : '—';

    return {
      id: `tk-${game.id}`,
      league: 'NBA',
      groupMeta: isLive
        ? game.livePeriod || 'LIVE'
        : isFinal
          ? game.tipoffHeading || 'NBA'
          : game.tipoffHeading || 'SCHEDULED',
      status: isLive ? 'live' : isFinal ? 'final' : 'upcoming',
      timeOrStatus: isLive
        ? 'LIVE'
        : isFinal
          ? hasScores
            ? 'FINAL'
            : 'ENDED'
          : game.tipoffTimeLabel || game.dateTimeLabel,
      awayCode: away.code,
      awayLabel: away.shortName,
      awayValue,
      awayColor: away.primaryColor,
      homeCode: home.code,
      homeLabel: home.shortName,
      homeValue,
      homeColor: home.primaryColor,
      nbaGameId: game.id,
    };
  });
}

export function isPublishedNbaGameMarket(game: NbaGame): boolean {
  return Boolean(game.backendMarketId) && !game.marketDraft && game.marketStatus !== 'draft';
}

export function resolveActiveNbaGames(
  isBackendMode: boolean,
  backendGames: NbaGame[],
  sampleGames: NbaGame[]
): NbaGame[] {
  return isBackendMode ? backendGames.filter(isPublishedNbaGameMarket) : sampleGames;
}

export function resolveActiveNbaTickerItems(
  isBackendMode: boolean,
  backendGames: NbaGame[],
  sampleTicker: ScoreboardTickerItem[]
): ScoreboardTickerItem[] {
  return isBackendMode
    ? buildLiveScoreboardTicker(backendGames.filter(isPublishedNbaGameMarket))
    : sampleTicker;
}

export function countLiveSportEvents(params: {
  isBackendMode: boolean;
  backendLiveNbaCount: number;
  sampleGames: NbaGame[];
  sampleLeagues: Array<{ subtitle: string }>;
}): number {
  if (params.isBackendMode) {
    return Math.max(0, params.backendLiveNbaCount);
  }
  const liveNba = params.sampleGames.filter((g) => g.status === 'live').length;
  const liveLeagues = params.sampleLeagues.filter((m) =>
    m.subtitle.toUpperCase().startsWith('LIVE')
  ).length;
  return liveNba + liveLeagues;
}

export interface LiveStandingsRow {
  code: string;
  shortName: string;
  wins: number;
  losses: number;
  streak: string;
  last10: string;
  conference: 'East' | 'West';
}

function parseRecordString(value: unknown): { wins: number; losses: number } | null {
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^(\d+)\s*-\s*(\d+)$/);
  if (!match) return null;
  return { wins: Number(match[1]) || 0, losses: Number(match[2]) || 0 };
}

function readStatValue(item: Record<string, unknown>, keys: string[]): unknown {
  for (const key of keys) {
    if (item[key] !== undefined && item[key] !== null && item[key] !== '') return item[key];
  }
  const stats = item.stats;
  if (Array.isArray(stats)) {
    for (const stat of stats as Array<Record<string, unknown>>) {
      if (!stat || typeof stat !== 'object') continue;
      const statName = String(stat.name ?? stat.key ?? stat.type ?? stat.abbreviation ?? '')
        .trim()
        .toLowerCase();
      if (keys.some((k) => k.toLowerCase() === statName)) {
        return stat.value ?? stat.displayValue ?? stat.val;
      }
    }
  } else if (stats && typeof stats === 'object') {
    const record = stats as Record<string, unknown>;
    for (const key of keys) {
      if (record[key] !== undefined && record[key] !== null && record[key] !== '') {
        return record[key];
      }
    }
  }
  return undefined;
}

function inferConference(label: string): 'East' | 'West' | null {
  const lower = label.toLowerCase();
  if (lower.includes('western') || lower.includes('west')) return 'West';
  if (lower.includes('eastern') || lower.includes('east')) return 'East';
  return null;
}

export function extractBackendStandings(
  payload: BackendNbaStandingsResponse | null | undefined,
  conference: 'East' | 'West'
): LiveStandingsRow[] {
  if (!payload) return [];

  const root = payload as unknown as Record<string, unknown>;
  const dataObj =
    root.data && typeof root.data === 'object' ? (root.data as Record<string, unknown>) : null;
  const rawTables =
    (Array.isArray(payload.tables) ? payload.tables : null) ??
    (dataObj && Array.isArray(dataObj.tables) ? dataObj.tables : null) ??
    (dataObj && Array.isArray(dataObj.standings) ? dataObj.standings : null) ??
    [];

  if (!Array.isArray(rawTables) || rawTables.length === 0) return [];

  const rows: LiveStandingsRow[] = [];
  const seenCodes = new Set<string>();

  const walkTable = (table: Record<string, unknown>, inheritedConf: 'East' | 'West' | null) => {
    const tableLabel = String(
      table.name ?? table.title ?? table.conference ?? table.group ?? ''
    ).trim();
    const detectedConf = inferConference(tableLabel) ?? inheritedConf;

    const nestedTables = table.tables ?? table.groups ?? table.children;
    if (Array.isArray(nestedTables) && nestedTables.length > 0) {
      for (const child of nestedTables) {
        if (child && typeof child === 'object') {
          walkTable(child as Record<string, unknown>, detectedConf);
        }
      }
    }

    const entries =
      table.rows ??
      table.standings ??
      table.teams ??
      table.entries ??
      (table.table && typeof table.table === 'object'
        ? (table.table as Record<string, unknown>).rows
        : null);

    if (!Array.isArray(entries)) return;

    for (const rawItem of entries) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const item = rawItem as Record<string, unknown>;
      const rowConf =
        inferConference(String(item.conference ?? item.group ?? '')) ?? detectedConf;

      if (rowConf && rowConf !== conference) continue;

      const rawTeam = item.team;
      const teamObj =
        typeof rawTeam === 'object' && rawTeam !== null
          ? (rawTeam as Record<string, unknown>)
          : null;
      const teamName = teamObj
        ? String(
            teamObj.name ??
              teamObj.full_name ??
              teamObj.short_name ??
              teamObj.abbreviation ??
              teamObj.code ??
              ''
          ).trim()
        : String(
            item.team_name ??
              rawTeam ??
              item.name ??
              item.short_name ??
              item.abbreviation ??
              item.code ??
              ''
          ).trim();
      if (!teamName) continue;

      const rawCode = teamObj
        ? String(teamObj.abbreviation ?? teamObj.code ?? teamName)
        : String(item.abbreviation ?? item.code ?? teamName);
      const code = resolveNbaTeamCode(rawCode || teamName);
      if (seenCodes.has(code)) continue;

      const parsedRecord = parseRecordString(
        readStatValue(item, ['record', 'overall', 'summary'])
      );
      const winsRaw = readStatValue(item, ['wins', 'w', 'win', 'won']);
      const lossesRaw = readStatValue(item, ['losses', 'l', 'loss', 'lost']);
      const wins = winsRaw !== undefined ? Number(winsRaw) || 0 : (parsedRecord?.wins ?? 0);
      const losses = lossesRaw !== undefined ? Number(lossesRaw) || 0 : (parsedRecord?.losses ?? 0);
      const streakVal = readStatValue(item, ['streak', 'strk', 'form']);
      const last10Val = readStatValue(item, ['last_10', 'last10', 'l10']);

      seenCodes.add(code);
      rows.push({
        code,
        shortName: NBA_TEAMS[code]?.shortName ?? teamName,
        wins,
        losses,
        streak: streakVal !== undefined ? String(streakVal).trim() || '—' : '—',
        last10: last10Val !== undefined ? String(last10Val).trim() || '—' : '—',
        conference: rowConf ?? conference,
      });
    }
  };

  for (const table of rawTables as Array<Record<string, unknown>>) {
    if (table && typeof table === 'object') {
      walkTable(table, null);
    }
  }

  return rows;
}

const NBA_TITLE_PATTERNS = [
  /who will win the nba game:\s*(.+?)\s+vs\.?\s+(.+?)\??$/i,
  /qui gagnera le match nba\s*:\s*(.+?)\s+vs\.?\s+(.+?)\??$/i,
  /ninde uzatsinda umukino wa nba\s*:\s*(.+?)\s+vs\.?\s+(.+?)\??$/i,
];

export function isNbaGameMarket(m: Market): boolean {
  if (m.category !== 'Sports') return false;
  const sourceLower = (m.source ?? '').toLowerCase();
  if (sourceLower.includes('nba.com')) return true;
  const titles = [m.title.en, m.title.fr, m.title.rw];
  return titles.some((t) =>
    typeof t === 'string' &&
    (/who will win the nba game:/i.test(t) ||
      /qui gagnera le match nba/i.test(t) ||
      /ninde uzatsinda umukino wa nba/i.test(t))
  );
}

export function isRplMarket(m: Market): boolean {
  if (m.category !== 'Sports' || isNbaGameMarket(m)) return false;
  const sourceLower = (m.source ?? '').toLowerCase();
  return (
    m.eventId === 'rpl-2026-27' ||
    Boolean(m.eventId?.startsWith('rpl-')) ||
    m.id.startsWith('rpl-') ||
    sourceLower.includes('ferwafa') ||
    sourceLower.includes('rwanda premier league')
  );
}

export function parseNbaTeamsFromTitle(
  title: string | undefined | null
): { awayName: string; homeName: string } | null {
  if (!title) return null;
  const trimmed = title.trim();
  for (const pattern of NBA_TITLE_PATTERNS) {
    const match = trimmed.match(pattern);
    if (match) {
      const awayName = match[1].trim().replace(/\?+$/, '');
      const homeName = match[2].trim().replace(/\?+$/, '');
      if (awayName && homeName) return { awayName, homeName };
    }
  }
  return null;
}

export function formatNbaMarketDisplayTitle(m: Market, locale: Locale): string {
  const localized = m.title[locale] || m.title.en;
  if (!isNbaGameMarket(m)) return localized;
  const parsed = parseNbaTeamsFromTitle(m.title.en) ?? parseNbaTeamsFromTitle(localized);
  if (!parsed) return localized;
  const away = getTeamDisplayMeta(parsed.awayName);
  const home = getTeamDisplayMeta(parsed.homeName);
  return `${away.shortName} vs ${home.shortName}`;
}

export function buildFallbackNbaGameFromMarket(market: Market): NbaGame | null {
  const parsed =
    parseNbaTeamsFromTitle(market.title.en) ??
    parseNbaTeamsFromTitle(market.title.fr) ??
    parseNbaTeamsFromTitle(market.title.rw);
  if (!parsed) return null;

  const awayTeam = resolveNbaTeamCode(parsed.awayName);
  const homeTeam = resolveNbaTeamCode(parsed.homeName);
  const timing = parseDayAndTime(market.closesAt);
  const askYes = typeof market.askYes === 'number' ? market.askYes : null;
  const askNo = typeof market.askNo === 'number' ? market.askNo : null;
  const bestYesBid =
    typeof market.bestYesBid === 'number'
      ? market.bestYesBid
      : askNo !== null
        ? 100 - askNo
        : null;
  const bestNoBid =
    typeof market.bestNoBid === 'number'
      ? market.bestNoBid
      : askYes !== null
        ? 100 - askYes
        : null;
  const midpointYes =
    typeof market.midpointYes === 'number'
      ? market.midpointYes
      : askYes !== null && bestYesBid !== null
        ? Math.round((bestYesBid + askYes) / 2)
        : null;
  const hasQuote =
    askYes !== null || askNo !== null || market.volumeContracts > 0;
  const canonicalHome =
    midpointYes ??
    (hasQuote ? market.lastYesPrice : null) ??
    askYes ??
    (askNo !== null ? 100 - askNo : 50);
  const homeProb = clampProb(canonicalHome, 50);
  const awayProb = 100 - homeProb;
  const status: NbaGame['status'] =
    market.status === 'settled' || market.status === 'determined' ? 'final' : 'upcoming';

  return {
    id: `be-mkt-${market.id}`,
    backendMarketId: market.id,
    dayKey: timing.dayKey,
    dayLabel: timing.dayLabel,
    dateTimeLabel: timing.dateTimeLabel,
    tipoffHeading: timing.tipoffHeading,
    tipoffTimeLabel: timing.tipoffTimeLabel,
    startTimestampMs: timing.startTimestampMs,
    status,
    awayTeam,
    homeTeam,
    awayProb,
    homeProb,
    askYes,
    askNo,
    bestYesBid,
    bestNoBid,
    midpointYes,
    volumeContracts: market.volumeContracts,
    tradersLabel:
      market.volumeContracts > 0
        ? `${market.volumeContracts} vol`
        : hasQuote
          ? 'Live book'
          : 'No quotes yet',
    hasLiveQuote: hasQuote,
    marketStatus: market.status,
  };
}

export function findNbaGameForMarket(market: Market, games: NbaGame[]): NbaGame | null {
  const byMarketId = games.find((g) => g.backendMarketId === market.id);
  if (byMarketId) return byMarketId;

  const parsed =
    parseNbaTeamsFromTitle(market.title.en) ??
    parseNbaTeamsFromTitle(market.title.fr) ??
    parseNbaTeamsFromTitle(market.title.rw);

  if (parsed) {
    const awayCode = resolveNbaTeamCode(parsed.awayName);
    const homeCode = resolveNbaTeamCode(parsed.homeName);
    const candidates = games.filter(
      (g) => g.awayTeam === awayCode && g.homeTeam === homeCode
    );
    if (candidates.length > 0) {
      return (
        candidates.find((g) => g.status === 'live') ??
        candidates.find((g) => g.status === 'upcoming') ??
        candidates[0]
      );
    }
  }

  return buildFallbackNbaGameFromMarket(market);
}

