export type NbaConference = 'East' | 'West';

export type NbaTab = 'games' | 'futures' | 'awards' | 'player-futures' | 'events';

export type NbaScheduleDayKey =
  | 'today'
  | 'tomorrow'
  | 'tue-dec-29'
  | 'wed-dec-30'
  | 'thu-dec-31';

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
  livePeriod?: string; // e.g. 'Q3 · 4:12'
  awayTeam: string; // team code
  homeTeam: string; // team code
  awayScore?: number;
  homeScore?: number;
  awayProb: number; // 1..99
  homeProb: number; // 1..99
  volumeContracts: number;
  tradersLabel?: string; // e.g. '8.5K'
  isNew?: boolean;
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
  yesProb: number; // 1..99
  subtitle: string;
  side: 'yes' | 'no';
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
  prob: number; // implied probability for chosen side
}

export interface ScoreboardTickerItem {
  id: string;
  league: string;
  groupMeta: string;
  status: 'live' | 'upcoming';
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
