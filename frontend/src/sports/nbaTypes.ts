export type NbaConference = 'East' | 'West';

export type NbaTab = 'games' | 'futures' | 'awards' | 'player-futures' | 'events';

export type NbaScheduleDayKey = string;

export interface NbaTeam {
  code: string; // e.g. 'OKC', 'HOU', 'BOS'
  city: string;
  name: string;
  shortName: string; // e.g. 'OKC Thunder'
  conference: NbaConference;
  division: string;
  primaryColor: string;
  secondaryColor: string;
  wins: number;
  losses: number;
  streak: string;
  last10: string;
  featuredFilter?: boolean;
}

export interface NbaGame {
  id: string;
  dayKey: NbaScheduleDayKey;
  dayLabel: string; // e.g. 'Later today'
  dateTimeLabel: string; // e.g. 'Dec 27 @ 10:30PM'
  status: 'upcoming' | 'live' | 'final';
  livePeriod?: string; // e.g. '2ND · 6:52'
  venue?: string;
  tipoffHeading?: string;
  tipoffTimeLabel?: string;
  lastPlay?: string;
  commentsLabel?: string;
  liveChatLabel?: string;
  propCountLabel?: string;
  awayTeam: string; // team code
  homeTeam: string; // team code
  awayScore?: number;
  homeScore?: number;
  awayProb: number; // 1..99 (normalized midpoint chance; awayProb + homeProb === 100)
  homeProb: number; // 1..99 (normalized midpoint chance; awayProb + homeProb === 100)
  askYes?: number | null; // executable ask to buy home (YES)
  askNo?: number | null; // executable ask to buy away (NO)
  bestYesBid?: number | null; // executable bid to sell home (YES)
  bestNoBid?: number | null; // executable bid to sell away (NO)
  midpointYes?: number | null;
  awayDelta?: number;
  homeDelta?: number;
  volumeContracts: number;
  tradersLabel?: string; // e.g. '8.5K'
  isNew?: boolean;
  backendGameId?: number;
  backendMarketId?: string;
  hasLiveQuote?: boolean;
  marketFairPrice?: number;
  marketStatus?: string;
  marketDraft?: boolean;
  freshness?: 'fresh' | 'stale' | 'final' | 'unavailable';
  periods?: unknown;
  boxScore?: unknown;
  startTimestampMs?: number;
}

export interface NbaLineOption {
  line: number;
  prob: number;
  delta?: number;
}

export type NbaPropCategoryId =
  | 'points'
  | 'assists'
  | 'rebounds'
  | 'threes'
  | 'steals'
  | 'blocks'
  | 'double-double'
  | 'triple-double'
  | 'points-leader'
  | 'pra';

export interface NbaPlayerPropRow {
  id: string;
  player: string;
  teamCode: string;
  category: NbaPropCategoryId;
  milestones: Array<{
    threshold: string;
    prob: number;
    delta?: number;
    escalator?: boolean;
  }>;
}

export interface NbaMeetingRecord {
  date: string;
  matchup: string;
  score: string;
  winnerCode: string;
}

export interface NbaSocialReply {
  id: string;
  author: string;
  timeLabel: string;
  body: string;
}

export interface NbaSocialComment {
  id: string;
  author: string;
  timeLabel: string;
  positionTag?: {
    side: 'yes' | 'no';
    label: string;
  };
  body: string;
  likes: number;
  replies?: NbaSocialReply[];
}

export interface NbaActivityEntry {
  id: string;
  trader: string;
  side: 'yes' | 'no';
  outcomeLabel: string;
  contracts: number;
  priceCents: number;
  timeLabel: string;
}

export interface NbaGameDetailData {
  game: NbaGame;
  awayHistory: Array<{ ts: number; yes: number }>;
  homeHistory: Array<{ ts: number; yes: number }>;
  spreadTeamCode: string;
  spreadOptions: NbaLineOption[];
  defaultSpreadIdx: number;
  totalOptions: NbaLineOption[];
  defaultTotalIdx: number;
  totalRangeOptions: Array<{ id: string; label: string; prob: number }>;
  awayTeamTotals: NbaLineOption[];
  homeTeamTotals: NbaLineOption[];
  playerProps: NbaPlayerPropRow[];
  gameLinesExtra: Array<{ id: string; label: string; prob: number; delta?: number }>;
  gamePropsExtra: Array<{ id: string; label: string; prob: number; delta?: number }>;
  recentMeetings: NbaMeetingRecord[];
  oddsSummary: string;
  rulesText: string;
  socialComments: NbaSocialComment[];
  activityTape: NbaActivityEntry[];
}

export interface NbaMarketOutcome {
  id: string;
  label: string;
  subtitle?: string;
  teamCode?: string;
  color: string;
  prob: number; // 1..99
  delta?: number;
}

export interface NbaMarketGroup {
  id: string;
  tab: Exclude<NbaTab, 'games'>;
  category: string;
  title: string;
  subtitle: string;
  volumeContracts: number;
  tradersLabel: string;
  closesLabel: string;
  outcomes: NbaMarketOutcome[];
}

export interface NbaStatLeader {
  rank: number;
  player: string;
  teamCode: string;
  value: string;
  gamesPlayed: number;
}

export interface NbaStatCategory {
  id: 'ppg' | 'rpg' | 'apg' | 'spg' | 'bpg';
  label: string;
  unit: string;
  leaders: NbaStatLeader[];
}

export interface NbaTicketSelection {
  id: string;
  kind: 'game' | 'market';
  eventTitle: string;
  outcomeLabel: string;
  teamCode?: string;
  logoSrc?: string;
  logoPad?: boolean;
  color: string;
  yesProb: number; // 1..99 (midpoint chance)
  askYes?: number | null;
  askNo?: number | null;
  bestYesBid?: number | null;
  bestNoBid?: number | null;
  yesLabel?: Record<'en' | 'fr' | 'rw', string>;
  noLabel?: Record<'en' | 'fr' | 'rw', string>;
  yesCondition?: Record<'en' | 'fr' | 'rw', string>;
  noCondition?: Record<'en' | 'fr' | 'rw', string>;
  subtitle: string;
  side: 'yes' | 'no';
  backendGameId?: number;
  backendMarketId?: string;
  prefillLimit?: {
    price: number;
    side: 'yes' | 'no';
    action?: 'buy' | 'sell';
    seq: number;
  };
}

export interface NbaComboLeg {
  selectionId: string;
  eventTitle: string;
  outcomeLabel: string;
  teamCode?: string;
  logoSrc?: string;
  logoPad?: boolean;
  color: string;
  side: 'yes' | 'no';
  prob: number; // executable ask or implied price for chosen side
  subtitle?: string;
  contractType?: string;
  backendMarketId?: string;
}

export interface ScoreboardTickerItem {
  id: string;
  league: string;
  groupMeta: string;
  status: 'live' | 'upcoming' | 'final';
  timeOrStatus: string;
  awayCode: string;
  awayLabel: string;
  awayValue: string;
  awayColor: string;
  homeCode: string;
  homeLabel: string;
  homeValue: string;
  homeColor: string;
  nbaGameId?: string;
}

/**
 * Planned backend API endpoints for future FastAPI wiring.
 * Keep this contract synced with backend docs when implementing server routes.
 */
export const NBA_PLANNED_ENDPOINTS = {
  games: 'GET /api/sports/nba/games',
  markets: 'GET /api/sports/nba/markets?tab={tab}',
  standings: 'GET /api/sports/nba/standings',
  leaders: 'GET /api/sports/nba/leaders',
  comboQuote: 'POST /api/sports/nba/combo/quote',
  placeOrder: 'POST /api/sports/nba/orders',
} as const;
