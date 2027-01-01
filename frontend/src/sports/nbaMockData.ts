import type {
  NbaGame,
  NbaGameDetailData,
  NbaMarketGroup,
  NbaScheduleDayKey,
  NbaStatCategory,
  NbaTeam,
  ScoreboardTickerItem,
} from './nbaTypes';

export const NBA_DAY_SECTIONS: Array<{ key: NbaScheduleDayKey; label: string }> = [
  { key: 'today', label: 'Later today' },
  { key: 'tomorrow', label: 'Tomorrow' },
  { key: 'tue-dec-29', label: 'Tue, Dec 29' },
  { key: 'wed-dec-30', label: 'Wed, Dec 30' },
  { key: 'thu-dec-31', label: 'Thu, Dec 31' },
];

export const NBA_TEAMS: Record<string, NbaTeam> = {
  // East
  BKN: { code: 'BKN', city: 'Brooklyn', name: 'Nets', shortName: 'BKN Nets', conference: 'East', division: 'Atlantic', primaryColor: '#1E2429', secondaryColor: '#FFFFFF', wins: 12, losses: 19, streak: 'L2', last10: '4-6', featuredFilter: true },
  BOS: { code: 'BOS', city: 'Boston', name: 'Celtics', shortName: 'BOS Celtics', conference: 'East', division: 'Atlantic', primaryColor: '#007A33', secondaryColor: '#BA9653', wins: 24, losses: 7, streak: 'W4', last10: '8-2', featuredFilter: true },
  NYK: { code: 'NYK', city: 'New York', name: 'Knicks', shortName: 'NY Knicks', conference: 'East', division: 'Atlantic', primaryColor: '#006BB6', secondaryColor: '#F58426', wins: 22, losses: 9, streak: 'W3', last10: '7-3', featuredFilter: true },
  TOR: { code: 'TOR', city: 'Toronto', name: 'Raptors', shortName: 'TOR Raptors', conference: 'East', division: 'Atlantic', primaryColor: '#CE1141', secondaryColor: '#111111', wins: 11, losses: 20, streak: 'L1', last10: '3-7', featuredFilter: true },
  PHI: { code: 'PHI', city: 'Philadelphia', name: '76ers', shortName: 'PHI 76ers', conference: 'East', division: 'Atlantic', primaryColor: '#006BB6', secondaryColor: '#ED174C', wins: 16, losses: 15, streak: 'W2', last10: '6-4', featuredFilter: true },
  CLE: { code: 'CLE', city: 'Cleveland', name: 'Cavaliers', shortName: 'CLE Cavaliers', conference: 'East', division: 'Central', primaryColor: '#860038', secondaryColor: '#FDBB30', wins: 26, losses: 4, streak: 'W5', last10: '9-1', featuredFilter: true },
  CHI: { code: 'CHI', city: 'Chicago', name: 'Bulls', shortName: 'CHI Bulls', conference: 'East', division: 'Central', primaryColor: '#CE1141', secondaryColor: '#111111', wins: 14, losses: 17, streak: 'L1', last10: '5-5', featuredFilter: true },
  DET: { code: 'DET', city: 'Detroit', name: 'Pistons', shortName: 'DET Pistons', conference: 'East', division: 'Central', primaryColor: '#1D42BA', secondaryColor: '#C8102E', wins: 15, losses: 16, streak: 'W2', last10: '6-4', featuredFilter: true },
  IND: { code: 'IND', city: 'Indiana', name: 'Pacers', shortName: 'IND Pacers', conference: 'East', division: 'Central', primaryColor: '#002D62', secondaryColor: '#FDBB30', wins: 16, losses: 16, streak: 'W1', last10: '5-5', featuredFilter: true },
  MIL: { code: 'MIL', city: 'Milwaukee', name: 'Bucks', shortName: 'MIL Bucks', conference: 'East', division: 'Central', primaryColor: '#00471B', secondaryColor: '#EEE1C6', wins: 18, losses: 13, streak: 'L1', last10: '6-4', featuredFilter: true },
  ATL: { code: 'ATL', city: 'Atlanta', name: 'Hawks', shortName: 'ATL Hawks', conference: 'East', division: 'Southeast', primaryColor: '#E03A3E', secondaryColor: '#C1D32F', wins: 15, losses: 16, streak: 'L2', last10: '4-6' },
  CHA: { code: 'CHA', city: 'Charlotte', name: 'Hornets', shortName: 'CHA Hornets', conference: 'East', division: 'Southeast', primaryColor: '#00788C', secondaryColor: '#1D1160', wins: 9, losses: 21, streak: 'L3', last10: '2-8' },
  MIA: { code: 'MIA', city: 'Miami', name: 'Heat', shortName: 'MIA Heat', conference: 'East', division: 'Southeast', primaryColor: '#98002E', secondaryColor: '#F9A01B', wins: 17, losses: 13, streak: 'W1', last10: '6-4' },
  ORL: { code: 'ORL', city: 'Orlando', name: 'Magic', shortName: 'ORL Magic', conference: 'East', division: 'Southeast', primaryColor: '#0077C0', secondaryColor: '#111111', wins: 19, losses: 13, streak: 'W2', last10: '6-4' },
  WAS: { code: 'WAS', city: 'Washington', name: 'Wizards', shortName: 'WAS Wizards', conference: 'East', division: 'Southeast', primaryColor: '#002B5C', secondaryColor: '#E31837', wins: 6, losses: 24, streak: 'L4', last10: '2-8' },

  // West
  DEN: { code: 'DEN', city: 'Denver', name: 'Nuggets', shortName: 'DEN Nuggets', conference: 'West', division: 'Northwest', primaryColor: '#0E2240', secondaryColor: '#FEC524', wins: 19, losses: 11, streak: 'W3', last10: '7-3' },
  MIN: { code: 'MIN', city: 'Minnesota', name: 'Timberwolves', shortName: 'MIN Timberwolves', conference: 'West', division: 'Northwest', primaryColor: '#0C2340', secondaryColor: '#236192', wins: 17, losses: 14, streak: 'W1', last10: '5-5' },
  OKC: { code: 'OKC', city: 'Oklahoma City', name: 'Thunder', shortName: 'OKC Thunder', conference: 'West', division: 'Northwest', primaryColor: '#007AC1', secondaryColor: '#EF3B24', wins: 25, losses: 5, streak: 'W6', last10: '9-1' },
  POR: { code: 'POR', city: 'Portland', name: 'Trail Blazers', shortName: 'POR Trail Blazers', conference: 'West', division: 'Northwest', primaryColor: '#E03A3E', secondaryColor: '#111111', wins: 10, losses: 20, streak: 'L2', last10: '3-7' },
  UTA: { code: 'UTA', city: 'Utah', name: 'Jazz', shortName: 'UTA Jazz', conference: 'West', division: 'Northwest', primaryColor: '#00471B', secondaryColor: '#F9A01B', wins: 8, losses: 22, streak: 'L1', last10: '3-7' },
  GSW: { code: 'GSW', city: 'Golden State', name: 'Warriors', shortName: 'GS Warriors', conference: 'West', division: 'Pacific', primaryColor: '#1D428A', secondaryColor: '#FFC72C', wins: 17, losses: 14, streak: 'L1', last10: '5-5' },
  LAC: { code: 'LAC', city: 'LA', name: 'Clippers', shortName: 'LA Clippers', conference: 'West', division: 'Pacific', primaryColor: '#C8102E', secondaryColor: '#1D428A', wins: 17, losses: 14, streak: 'W1', last10: '5-5' },
  LAL: { code: 'LAL', city: 'LA', name: 'Lakers', shortName: 'LA Lakers', conference: 'West', division: 'Pacific', primaryColor: '#552583', secondaryColor: '#FDB927', wins: 19, losses: 12, streak: 'W2', last10: '7-3' },
  PHX: { code: 'PHX', city: 'Phoenix', name: 'Suns', shortName: 'PHX Suns', conference: 'West', division: 'Pacific', primaryColor: '#1D1160', secondaryColor: '#E56020', wins: 16, losses: 14, streak: 'W1', last10: '5-5' },
  SAC: { code: 'SAC', city: 'Sacramento', name: 'Kings', shortName: 'SAC Kings', conference: 'West', division: 'Pacific', primaryColor: '#5A2D81', secondaryColor: '#63727A', wins: 15, losses: 16, streak: 'L2', last10: '4-6' },
  DAL: { code: 'DAL', city: 'Dallas', name: 'Mavericks', shortName: 'DAL Mavericks', conference: 'West', division: 'Southwest', primaryColor: '#00538C', secondaryColor: '#B8C4CA', wins: 20, losses: 11, streak: 'W2', last10: '7-3' },
  HOU: { code: 'HOU', city: 'Houston', name: 'Rockets', shortName: 'HOU Rockets', conference: 'West', division: 'Southwest', primaryColor: '#CE1141', secondaryColor: '#000000', wins: 22, losses: 9, streak: 'W3', last10: '8-2' },
  MEM: { code: 'MEM', city: 'Memphis', name: 'Grizzlies', shortName: 'MEM Grizzlies', conference: 'West', division: 'Southwest', primaryColor: '#5D76A9', secondaryColor: '#12173F', wins: 21, losses: 10, streak: 'W2', last10: '7-3' },
  NOP: { code: 'NOP', city: 'New Orleans', name: 'Pelicans', shortName: 'NOP Pelicans', conference: 'West', division: 'Southwest', primaryColor: '#0C2340', secondaryColor: '#C8102E', wins: 8, losses: 23, streak: 'L3', last10: '2-8' },
  SAS: { code: 'SAS', city: 'San Antonio', name: 'Spurs', shortName: 'SA Spurs', conference: 'West', division: 'Southwest', primaryColor: '#3D4849', secondaryColor: '#C4CED4', wins: 16, losses: 15, streak: 'W1', last10: '6-4' },
};

export const NBA_FILTER_TEAM_CODES = [
  'BKN', 'NYK', 'TOR', 'CLE', 'IND', 'DET',
  'BOS', 'PHI', 'CHI', 'MIL', 'OKC', 'LAL',
  'DEN', 'GSW', 'HOU', 'MEM', 'DAL', 'PHX',
];

export const NBA_GAMES: NbaGame[] = [
  // Live NBA Games ("Happening now" matching screenshots 1 & 2)
  {
    id: 'nba-was-cle',
    dayKey: 'today',
    dayLabel: 'Later today',
    dateTimeLabel: 'Dec 28 @ 1:00AM',
    status: 'live',
    livePeriod: '2ND · 6:52',
    venue: 'Rocket Arena, Cleveland',
    lastPlay: 'WAS misses free throw 2 of 2.',
    commentsLabel: '5.9K',
    liveChatLabel: '6.2K',
    propCountLabel: '36',
    awayTeam: 'WAS',
    homeTeam: 'CLE',
    awayScore: 41,
    homeScore: 37,
    awayProb: 40,
    homeProb: 61,
    awayDelta: 4,
    homeDelta: -4,
    volumeContracts: 1445120,
    tradersLabel: '5.9K',
  },
  {
    id: 'nba-bkn-nyk',
    dayKey: 'today',
    dayLabel: 'Later today',
    dateTimeLabel: 'Dec 28 @ 1:00AM',
    status: 'live',
    livePeriod: '2ND · 7:21',
    venue: 'Madison Square Garden, New York',
    lastPlay: 'J. Brunson makes 14-ft pullup jumper.',
    commentsLabel: '7.3K',
    liveChatLabel: '7.3K',
    propCountLabel: '42',
    awayTeam: 'BKN',
    homeTeam: 'NYK',
    awayScore: 45,
    homeScore: 42,
    awayProb: 31,
    homeProb: 70,
    awayDelta: 2,
    homeDelta: -2,
    volumeContracts: 1396922,
    tradersLabel: '7.3K',
  },

  // Later today upcoming slate
  { id: 'nba-okc-hou', dayKey: 'today', dayLabel: 'Later today', dateTimeLabel: 'Dec 27 @ 10:30PM', tipoffHeading: 'Sun, Dec 27', tipoffTimeLabel: '10:30 PM ET', venue: 'Toyota Center, Houston', status: 'upcoming', awayTeam: 'OKC', homeTeam: 'HOU', awayProb: 10, homeProb: 91, awayDelta: -2, homeDelta: 2, volumeContracts: 1179805, tradersLabel: '8.5K', liveChatLabel: '4.1K', propCountLabel: '34' },
  { id: 'nba-cha-mia', dayKey: 'today', dayLabel: 'Later today', dateTimeLabel: 'Dec 28 @ 1:00AM', tipoffHeading: 'Sun, Dec 27', tipoffTimeLabel: '6:00 PM ET', venue: 'Kaseya Center, Miami', status: 'upcoming', awayTeam: 'CHA', homeTeam: 'MIA', awayProb: 22, homeProb: 79, awayDelta: 1, homeDelta: -1, volumeContracts: 134397, tradersLabel: '1.4K', liveChatLabel: '1.4K', propCountLabel: '28' },
  { id: 'nba-uta-sac', dayKey: 'today', dayLabel: 'Later today', dateTimeLabel: 'Dec 28 @ 1:00AM', tipoffHeading: 'Sun, Dec 27', tipoffTimeLabel: '6:00 PM ET', venue: 'Golden 1 Center, Sacramento', status: 'upcoming', awayTeam: 'UTA', homeTeam: 'SAC', awayProb: 56, homeProb: 45, volumeContracts: 43334, tradersLabel: '791', liveChatLabel: '791', propCountLabel: '24' },
  { id: 'nba-mil-orl', dayKey: 'today', dayLabel: 'Later today', dateTimeLabel: 'Dec 28 @ 1:00AM', tipoffHeading: 'Sun, Dec 27', tipoffTimeLabel: '6:00 PM ET', venue: 'Kia Center, Orlando', status: 'upcoming', awayTeam: 'MIL', homeTeam: 'ORL', awayProb: 25, homeProb: 76, volumeContracts: 31394, tradersLabel: '540', liveChatLabel: '540', propCountLabel: '26' },
  {
    id: 'nba-atl-sas',
    dayKey: 'today',
    dayLabel: 'Later today',
    dateTimeLabel: 'Dec 28 @ 2:00AM',
    tipoffHeading: 'Sun, Dec 27',
    tipoffTimeLabel: '7:00 PM ET',
    venue: 'Frost Bank Center, San Antonio',
    status: 'upcoming',
    awayTeam: 'ATL',
    homeTeam: 'SAS',
    awayProb: 36,
    homeProb: 64,
    awayDelta: 1,
    homeDelta: -1,
    volumeContracts: 1703663,
    tradersLabel: '5.3K',
    commentsLabel: '5.3K',
    liveChatLabel: '5.3K',
    propCountLabel: '36',
  },
  { id: 'nba-por-det', dayKey: 'today', dayLabel: 'Later today', dateTimeLabel: 'Dec 28 @ 2:00AM', tipoffHeading: 'Sun, Dec 27', tipoffTimeLabel: '7:00 PM ET', venue: 'Little Caesars Arena, Detroit', status: 'upcoming', awayTeam: 'POR', homeTeam: 'DET', awayProb: 46, homeProb: 56, volumeContracts: 48383, tradersLabel: '516', liveChatLabel: '516', propCountLabel: '24' },
  { id: 'nba-ind-den', dayKey: 'today', dayLabel: 'Later today', dateTimeLabel: 'Dec 28 @ 3:00AM', tipoffHeading: 'Sun, Dec 27', tipoffTimeLabel: '8:00 PM ET', venue: 'Ball Arena, Denver', status: 'upcoming', awayTeam: 'IND', homeTeam: 'DEN', awayProb: 22, homeProb: 79, volumeContracts: 98824, tradersLabel: '833', liveChatLabel: '833', propCountLabel: '30' },
  { id: 'nba-min-gsw', dayKey: 'today', dayLabel: 'Later today', dateTimeLabel: 'Dec 28 @ 3:30AM', tipoffHeading: 'Sun, Dec 27', tipoffTimeLabel: '8:30 PM ET', venue: 'Chase Center, San Francisco', status: 'upcoming', awayTeam: 'MIN', homeTeam: 'GSW', awayProb: 51, homeProb: 50, volumeContracts: 66787, tradersLabel: '917', liveChatLabel: '917', propCountLabel: '31' },
  { id: 'nba-mem-lal', dayKey: 'today', dayLabel: 'Later today', dateTimeLabel: 'Dec 28 @ 4:30AM', tipoffHeading: 'Sun, Dec 27', tipoffTimeLabel: '9:30 PM ET', venue: 'Crypto.com Arena, Los Angeles', status: 'upcoming', awayTeam: 'MEM', homeTeam: 'LAL', awayProb: 46, homeProb: 55, volumeContracts: 89827, tradersLabel: '1.2K', liveChatLabel: '1.2K', propCountLabel: '32' },
  { id: 'nba-phi-lac', dayKey: 'today', dayLabel: 'Later today', dateTimeLabel: 'Dec 28 @ 4:00AM', tipoffHeading: 'Sun, Dec 27', tipoffTimeLabel: '9:00 PM ET', venue: 'Intuit Dome, Inglewood', status: 'upcoming', awayTeam: 'PHI', homeTeam: 'LAC', awayProb: 78, homeProb: 23, volumeContracts: 56749, tradersLabel: '621', liveChatLabel: '621', propCountLabel: '28' },

  // Tomorrow (4 games)
  { id: 'nba-nop-tor', dayKey: 'tomorrow', dayLabel: 'Tomorrow', dateTimeLabel: 'Dec 29 @ 2:30AM', status: 'upcoming', awayTeam: 'NOP', homeTeam: 'TOR', awayProb: 36, homeProb: 66, volumeContracts: 0, isNew: true },
  { id: 'nba-cle-bos', dayKey: 'tomorrow', dayLabel: 'Tomorrow', dateTimeLabel: 'Dec 29 @ 3:00AM', status: 'upcoming', awayTeam: 'CLE', homeTeam: 'BOS', awayProb: 18, homeProb: 82, volumeContracts: 44733, tradersLabel: '102' },
  { id: 'nba-gsw-phx', dayKey: 'tomorrow', dayLabel: 'Tomorrow', dateTimeLabel: 'Dec 29 @ 4:00AM', status: 'upcoming', awayTeam: 'GSW', homeTeam: 'PHX', awayProb: 30, homeProb: 71, volumeContracts: 17513 },
  { id: 'nba-min-den', dayKey: 'tomorrow', dayLabel: 'Tomorrow', dateTimeLabel: 'Dec 29 @ 5:30AM', status: 'upcoming', awayTeam: 'MIN', homeTeam: 'DEN', awayProb: 43, homeProb: 59, volumeContracts: 0, isNew: true },

  // Tue, Dec 29 (9 games)
  { id: 'nba-orl-cha', dayKey: 'tue-dec-29', dayLabel: 'Tue, Dec 29', dateTimeLabel: 'Dec 30 @ 2:00AM', status: 'upcoming', awayTeam: 'ORL', homeTeam: 'CHA', awayProb: 50, homeProb: 51, volumeContracts: 9253 },
  { id: 'nba-lac-ind', dayKey: 'tue-dec-29', dayLabel: 'Tue, Dec 29', dateTimeLabel: 'Dec 30 @ 2:00AM', status: 'upcoming', awayTeam: 'LAC', homeTeam: 'IND', awayProb: 29, homeProb: 76, volumeContracts: 0, isNew: true },
  { id: 'nba-chi-atl', dayKey: 'tue-dec-29', dayLabel: 'Tue, Dec 29', dateTimeLabel: 'Dec 30 @ 2:00AM', status: 'upcoming', awayTeam: 'CHI', homeTeam: 'ATL', awayProb: 34, homeProb: 67, volumeContracts: 0, isNew: true },
  { id: 'nba-sas-mem', dayKey: 'tue-dec-29', dayLabel: 'Tue, Dec 29', dateTimeLabel: 'Dec 30 @ 3:00AM', status: 'upcoming', awayTeam: 'SAS', homeTeam: 'MEM', awayProb: 61, homeProb: 37, volumeContracts: 8039 },
  { id: 'nba-mia-dal', dayKey: 'tue-dec-29', dayLabel: 'Tue, Dec 29', dateTimeLabel: 'Dec 30 @ 3:00AM', status: 'upcoming', awayTeam: 'MIA', homeTeam: 'DAL', awayProb: 49, homeProb: 55, volumeContracts: 0, isNew: true },
  { id: 'nba-mil-okc', dayKey: 'tue-dec-29', dayLabel: 'Tue, Dec 29', dateTimeLabel: 'Dec 30 @ 3:00AM', status: 'upcoming', awayTeam: 'MIL', homeTeam: 'OKC', awayProb: 23, homeProb: 76, volumeContracts: 0, isNew: true },
  { id: 'nba-phi-sac', dayKey: 'tue-dec-29', dayLabel: 'Tue, Dec 29', dateTimeLabel: 'Dec 30 @ 5:00AM', status: 'upcoming', awayTeam: 'PHI', homeTeam: 'SAC', awayProb: 76, homeProb: 25, volumeContracts: 0, isNew: true },
  { id: 'nba-bkn-por', dayKey: 'tue-dec-29', dayLabel: 'Tue, Dec 29', dateTimeLabel: 'Dec 30 @ 5:00AM', status: 'upcoming', awayTeam: 'BKN', homeTeam: 'POR', awayProb: 32, homeProb: 72, volumeContracts: 0, isNew: true },
  { id: 'nba-hou-lal', dayKey: 'tue-dec-29', dayLabel: 'Tue, Dec 29', dateTimeLabel: 'Dec 30 @ 5:30AM', status: 'upcoming', awayTeam: 'HOU', homeTeam: 'LAL', awayProb: 64, homeProb: 45, volumeContracts: 0, isNew: true },

  // Wed, Dec 30 (6 games)
  { id: 'nba-nop-det', dayKey: 'wed-dec-30', dayLabel: 'Wed, Dec 30', dateTimeLabel: 'Dec 31 @ 2:00AM', status: 'upcoming', awayTeam: 'NOP', homeTeam: 'DET', awayProb: 36, homeProb: 72, volumeContracts: 0, isNew: true },
  { id: 'nba-was-tor', dayKey: 'wed-dec-30', dayLabel: 'Wed, Dec 30', dateTimeLabel: 'Dec 31 @ 2:30AM', status: 'upcoming', awayTeam: 'WAS', homeTeam: 'TOR', awayProb: 50, homeProb: 65, volumeContracts: 0, isNew: true },
  { id: 'nba-bos-chi', dayKey: 'wed-dec-30', dayLabel: 'Wed, Dec 30', dateTimeLabel: 'Dec 31 @ 3:00AM', status: 'upcoming', awayTeam: 'BOS', homeTeam: 'CHI', awayProb: 77, homeProb: 24, volumeContracts: 0, isNew: true },
  { id: 'nba-phi-phx', dayKey: 'wed-dec-30', dayLabel: 'Wed, Dec 30', dateTimeLabel: 'Dec 31 @ 4:00AM', status: 'upcoming', awayTeam: 'PHI', homeTeam: 'PHX', awayProb: 59, homeProb: 44, volumeContracts: 9770 },
  { id: 'nba-nyk-uta', dayKey: 'wed-dec-30', dayLabel: 'Wed, Dec 30', dateTimeLabel: 'Dec 31 @ 5:00AM', status: 'upcoming', awayTeam: 'NYK', homeTeam: 'UTA', awayProb: 65, homeProb: 43, volumeContracts: 0, isNew: true },
  { id: 'nba-hou-gsw', dayKey: 'wed-dec-30', dayLabel: 'Wed, Dec 30', dateTimeLabel: 'Dec 31 @ 5:00AM', status: 'upcoming', awayTeam: 'HOU', homeTeam: 'GSW', awayProb: 65, homeProb: 43, volumeContracts: 0, isNew: true },

  // Thu, Dec 31 (3 games)
  { id: 'nba-sas-cha', dayKey: 'thu-dec-31', dayLabel: 'Thu, Dec 31', dateTimeLabel: 'Dec 31 @ 8:00PM', status: 'upcoming', awayTeam: 'SAS', homeTeam: 'CHA', awayProb: 68, homeProb: 32, volumeContracts: 0, isNew: true },
  { id: 'nba-lac-cle', dayKey: 'thu-dec-31', dayLabel: 'Thu, Dec 31', dateTimeLabel: 'Dec 31 @ 10:00PM', status: 'upcoming', awayTeam: 'LAC', homeTeam: 'CLE', awayProb: 26, homeProb: 73, volumeContracts: 0, isNew: true },
  { id: 'nba-den-min', dayKey: 'thu-dec-31', dayLabel: 'Thu, Dec 31', dateTimeLabel: 'Dec 31 @ 11:00PM', status: 'upcoming', awayTeam: 'DEN', homeTeam: 'MIN', awayProb: 49, homeProb: 56, volumeContracts: 0, isNew: true },
];

export const NBA_SCOREBOARD_TICKER: ScoreboardTickerItem[] = [
  {
    id: 'tk-nba-was-cle',
    league: 'NBA',
    groupMeta: '2ND · 6:52',
    status: 'live',
    timeOrStatus: 'LIVE',
    awayCode: 'WAS',
    awayLabel: 'WAS Wizards',
    awayValue: '41',
    awayColor: '#002B5C',
    homeCode: 'CLE',
    homeLabel: 'CLE Cavaliers',
    homeValue: '37',
    homeColor: '#860038',
    nbaGameId: 'nba-was-cle',
  },
  {
    id: 'tk-nba-bkn-nyk',
    league: 'NBA',
    groupMeta: '2ND · 7:21',
    status: 'live',
    timeOrStatus: 'LIVE',
    awayCode: 'BKN',
    awayLabel: 'BKN Nets',
    awayValue: '45',
    awayColor: '#1E2429',
    homeCode: 'NYK',
    homeLabel: 'NY Knicks',
    homeValue: '42',
    homeColor: '#006BB6',
    nbaGameId: 'nba-bkn-nyk',
  },
  {
    id: 'tk-nfl-1',
    league: 'NFL',
    groupMeta: 'Sample',
    status: 'upcoming',
    timeOrStatus: 'Sample data',
    awayCode: 'NE',
    awayLabel: 'NE Patriots',
    awayValue: '0',
    awayColor: '#002244',
    homeCode: 'NYJ',
    homeLabel: 'NY Jets',
    homeValue: '14',
    homeColor: '#125740',
  },
  {
    id: 'tk-epl-1',
    league: 'EPL',
    groupMeta: 'Sample',
    status: 'upcoming',
    timeOrStatus: 'Sample data',
    awayCode: 'MUN',
    awayLabel: 'Man United',
    awayValue: '2',
    awayColor: '#DA291C',
    homeCode: 'NFO',
    homeLabel: 'Nottingham',
    homeValue: '0',
    homeColor: '#DD0000',
  },
  {
    id: 'tk-nba-atl-sas',
    league: 'NBA',
    groupMeta: 'TONIGHT',
    status: 'upcoming',
    timeOrStatus: '7:00 PM ET',
    awayCode: 'ATL',
    awayLabel: 'ATL Hawks',
    awayValue: '36%',
    awayColor: '#E03A3E',
    homeCode: 'SAS',
    homeLabel: 'SA Spurs',
    homeValue: '64%',
    homeColor: '#3D4849',
    nbaGameId: 'nba-atl-sas',
  },
  {
    id: 'tk-nba-okc-hou',
    league: 'NBA',
    groupMeta: 'TONIGHT',
    status: 'upcoming',
    timeOrStatus: '10:30 PM ET',
    awayCode: 'OKC',
    awayLabel: 'OKC Thunder',
    awayValue: '10%',
    awayColor: '#007AC1',
    homeCode: 'HOU',
    homeLabel: 'HOU Rockets',
    homeValue: '91%',
    homeColor: '#CE1141',
    nbaGameId: 'nba-okc-hou',
  },
];

export const NBA_MARKET_GROUPS: NbaMarketGroup[] = [
  // FUTURES
  {
    id: 'fut-champ',
    tab: 'futures',
    category: 'Championship',
    title: 'NBA Championship Winner 2026–27',
    subtitle: 'Settles on the official NBA Finals champion',
    volumeContracts: 4285400,
    tradersLabel: '18.4K',
    closesLabel: 'Jun 2027',
    outcomes: [
      { id: 'fc-bos', label: 'Boston Celtics', teamCode: 'BOS', color: '#007A33', prob: 26, delta: 2 },
      { id: 'fc-okc', label: 'Oklahoma City Thunder', teamCode: 'OKC', color: '#007AC1', prob: 24, delta: 3 },
      { id: 'fc-cle', label: 'Cleveland Cavaliers', teamCode: 'CLE', color: '#860038', prob: 14, delta: 1 },
      { id: 'fc-nyk', label: 'New York Knicks', teamCode: 'NYK', color: '#006BB6', prob: 11, delta: -1 },
      { id: 'fc-den', label: 'Denver Nuggets', teamCode: 'DEN', color: '#0E2240', prob: 9, delta: 1 },
      { id: 'fc-lal', label: 'LA Lakers', teamCode: 'LAL', color: '#552583', prob: 6, delta: 0 },
    ],
  },
  {
    id: 'fut-east',
    tab: 'futures',
    category: 'Conference',
    title: 'Eastern Conference Champion',
    subtitle: 'Team representing the East in the NBA Finals',
    volumeContracts: 1450200,
    tradersLabel: '6.2K',
    closesLabel: 'May 2027',
    outcomes: [
      { id: 'fe-bos', label: 'Boston Celtics', teamCode: 'BOS', color: '#007A33', prob: 42, delta: 1 },
      { id: 'fe-cle', label: 'Cleveland Cavaliers', teamCode: 'CLE', color: '#860038', prob: 27, delta: 2 },
      { id: 'fe-nyk', label: 'New York Knicks', teamCode: 'NYK', color: '#006BB6', prob: 19, delta: -1 },
      { id: 'fe-orl', label: 'Orlando Magic', teamCode: 'ORL', color: '#0077C0', prob: 7, delta: 0 },
    ],
  },
  {
    id: 'fut-west',
    tab: 'futures',
    category: 'Conference',
    title: 'Western Conference Champion',
    subtitle: 'Team representing the West in the NBA Finals',
    volumeContracts: 1620900,
    tradersLabel: '7.1K',
    closesLabel: 'May 2027',
    outcomes: [
      { id: 'fw-okc', label: 'Oklahoma City Thunder', teamCode: 'OKC', color: '#007AC1', prob: 39, delta: 4 },
      { id: 'fw-den', label: 'Denver Nuggets', teamCode: 'DEN', color: '#0E2240', prob: 19, delta: -1 },
      { id: 'fw-hou', label: 'Houston Rockets', teamCode: 'HOU', color: '#CE1141', prob: 16, delta: 3 },
      { id: 'fw-dal', label: 'Dallas Mavericks', teamCode: 'DAL', color: '#00538C', prob: 14, delta: -2 },
    ],
  },
  {
    id: 'fut-playoffs',
    tab: 'futures',
    category: 'Playoffs',
    title: 'Will these teams make the 2027 NBA Playoffs?',
    subtitle: 'Top 8 finish after Play-In Tournament',
    volumeContracts: 682100,
    tradersLabel: '3.4K',
    closesLabel: 'Apr 2027',
    outcomes: [
      { id: 'fp-hou', label: 'Houston Rockets', teamCode: 'HOU', color: '#CE1141', prob: 88, delta: 3 },
      { id: 'fp-mem', label: 'Memphis Grizzlies', teamCode: 'MEM', color: '#5D76A9', prob: 84, delta: 2 },
      { id: 'fp-gsw', label: 'Golden State Warriors', teamCode: 'GSW', color: '#1D428A', prob: 61, delta: -3 },
      { id: 'fp-det', label: 'Detroit Pistons', teamCode: 'DET', color: '#1D42BA', prob: 42, delta: 5 },
    ],
  },

  // AWARDS
  {
    id: 'awd-mvp',
    tab: 'awards',
    category: 'MVP',
    title: 'NBA Most Valuable Player (MVP)',
    subtitle: 'Official regular-season MVP winner',
    volumeContracts: 2180400,
    tradersLabel: '11.8K',
    closesLabel: 'May 2027',
    outcomes: [
      { id: 'mvp-sga', label: 'Shai Gilgeous-Alexander', subtitle: 'OKC Thunder', teamCode: 'OKC', color: '#007AC1', prob: 38, delta: 4 },
      { id: 'mvp-jok', label: 'Nikola Jokić', subtitle: 'DEN Nuggets', teamCode: 'DEN', color: '#0E2240', prob: 31, delta: -2 },
      { id: 'mvp-gia', label: 'Giannis Antetokounmpo', subtitle: 'MIL Bucks', teamCode: 'MIL', color: '#00471B', prob: 14, delta: 1 },
      { id: 'mvp-tat', label: 'Jayson Tatum', subtitle: 'BOS Celtics', teamCode: 'BOS', color: '#007A33', prob: 10, delta: 0 },
      { id: 'mvp-luk', label: 'Luka Dončić', subtitle: 'DAL Mavericks', teamCode: 'DAL', color: '#00538C', prob: 7, delta: -1 },
    ],
  },
  {
    id: 'awd-roty',
    tab: 'awards',
    category: 'Rookie of the Year',
    title: 'NBA Rookie of the Year',
    subtitle: 'Official regular-season ROTY award winner',
    volumeContracts: 742800,
    tradersLabel: '4.1K',
    closesLabel: 'May 2027',
    outcomes: [
      { id: 'roty-1', label: 'Cooper Flagg', subtitle: 'Top draftee prospect', teamCode: 'WAS', color: '#002B5C', prob: 44, delta: 3 },
      { id: 'roty-2', label: 'Dylan Harper', subtitle: 'Lead guard prospect', teamCode: 'BKN', color: '#1E2429', prob: 22, delta: 1 },
      { id: 'roty-3', label: 'Ace Bailey', subtitle: 'Wing scorer', teamCode: 'UTA', color: '#00471B', prob: 16, delta: -1 },
      { id: 'roty-4', label: 'Stephon Castle', subtitle: 'SA Spurs', teamCode: 'SAS', color: '#3D4849', prob: 11, delta: 2 },
    ],
  },
  {
    id: 'awd-dpoy',
    tab: 'awards',
    category: 'Defensive Player',
    title: 'NBA Defensive Player of the Year',
    subtitle: 'Official regular-season DPOY award winner',
    volumeContracts: 538900,
    tradersLabel: '2.9K',
    closesLabel: 'May 2027',
    outcomes: [
      { id: 'dpoy-wem', label: 'Victor Wembanyama', subtitle: 'SA Spurs', teamCode: 'SAS', color: '#3D4849', prob: 64, delta: 3 },
      { id: 'dpoy-mob', label: 'Evan Mobley', subtitle: 'CLE Cavaliers', teamCode: 'CLE', color: '#860038', prob: 18, delta: 1 },
      { id: 'dpoy-che', label: 'Chet Holmgren', subtitle: 'OKC Thunder', teamCode: 'OKC', color: '#007AC1', prob: 10, delta: -1 },
      { id: 'dpoy-jjj', label: 'Jaren Jackson Jr.', subtitle: 'MEM Grizzlies', teamCode: 'MEM', color: '#5D76A9', prob: 8, delta: 0 },
    ],
  },
  {
    id: 'awd-coty',
    tab: 'awards',
    category: 'Head Coaches',
    title: 'NBA Coach of the Year',
    subtitle: 'Official regular-season COTY winner',
    volumeContracts: 294500,
    tradersLabel: '1.6K',
    closesLabel: 'May 2027',
    outcomes: [
      { id: 'coty-atk', label: 'Kenny Atkinson', subtitle: 'CLE Cavaliers', teamCode: 'CLE', color: '#860038', prob: 41, delta: 5 },
      { id: 'coty-dai', label: 'Mark Daigneault', subtitle: 'OKC Thunder', teamCode: 'OKC', color: '#007AC1', prob: 23, delta: 1 },
      { id: 'coty-udo', label: 'Ime Udoka', subtitle: 'HOU Rockets', teamCode: 'HOU', color: '#CE1141', prob: 19, delta: 2 },
      { id: 'coty-maz', label: 'Joe Mazzulla', subtitle: 'BOS Celtics', teamCode: 'BOS', color: '#007A33', prob: 11, delta: 0 },
    ],
  },

  // PLAYER FUTURES
  {
    id: 'pf-scoring',
    tab: 'player-futures',
    category: 'Stat Leaders',
    title: 'NBA Scoring Champion (PPG)',
    subtitle: 'Highest points per game among qualified players',
    volumeContracts: 492300,
    tradersLabel: '2.4K',
    closesLabel: 'Apr 2027',
    outcomes: [
      { id: 'pfs-gia', label: 'Giannis Antetokounmpo', subtitle: '32.4 PPG', teamCode: 'MIL', color: '#00471B', prob: 36, delta: 2 },
      { id: 'pfs-sga', label: 'Shai Gilgeous-Alexander', subtitle: '31.1 PPG', teamCode: 'OKC', color: '#007AC1', prob: 34, delta: 4 },
      { id: 'pfs-jok', label: 'Nikola Jokić', subtitle: '30.6 PPG', teamCode: 'DEN', color: '#0E2240', prob: 18, delta: -1 },
      { id: 'pfs-luk', label: 'Luka Dončić', subtitle: '29.2 PPG', teamCode: 'DAL', color: '#00538C', prob: 12, delta: -2 },
    ],
  },
  {
    id: 'pf-assists',
    tab: 'player-futures',
    category: 'Stat Leaders',
    title: 'NBA Assists Leader (APG)',
    subtitle: 'Highest assists per game among qualified players',
    volumeContracts: 215400,
    tradersLabel: '1.1K',
    closesLabel: 'Apr 2027',
    outcomes: [
      { id: 'pfa-trae', label: 'Trae Young', subtitle: '11.9 APG', teamCode: 'ATL', color: '#E03A3E', prob: 58, delta: 3 },
      { id: 'pfa-jok', label: 'Nikola Jokić', subtitle: '10.1 APG', teamCode: 'DEN', color: '#0E2240', prob: 22, delta: 1 },
      { id: 'pfa-hali', label: 'Tyrese Haliburton', subtitle: '9.4 APG', teamCode: 'IND', color: '#002D62', prob: 12, delta: -2 },
      { id: 'pfa-cad', label: 'Cade Cunningham', subtitle: '9.3 APG', teamCode: 'DET', color: '#1D42BA', prob: 8, delta: 1 },
    ],
  },
  {
    id: 'pf-rebounds',
    tab: 'player-futures',
    category: 'Stat Leaders',
    title: 'NBA Rebounds Leader (RPG)',
    subtitle: 'Highest rebounds per game among qualified players',
    volumeContracts: 164800,
    tradersLabel: '870',
    closesLabel: 'Apr 2027',
    outcomes: [
      { id: 'pfr-sab', label: 'Domantas Sabonis', subtitle: '13.6 RPG', teamCode: 'SAC', color: '#5A2D81', prob: 46, delta: 1 },
      { id: 'pfr-jok', label: 'Nikola Jokić', subtitle: '12.9 RPG', teamCode: 'DEN', color: '#0E2240', prob: 29, delta: 2 },
      { id: 'pfr-kat', label: 'Karl-Anthony Towns', subtitle: '12.5 RPG', teamCode: 'NYK', color: '#006BB6', prob: 16, delta: 0 },
    ],
  },

  // EVENTS
  {
    id: 'ev-playin',
    tab: 'events',
    category: 'Play-In Tournament',
    title: 'Play-In Tournament: #7 or #8 seed advances',
    subtitle: 'Teams navigating the Play-In bracket to reach Round 1',
    volumeContracts: 312000,
    tradersLabel: '1.9K',
    closesLabel: 'Apr 2027',
    outcomes: [
      { id: 'ep-gsw', label: 'GS Warriors advance via Play-In', teamCode: 'GSW', color: '#1D428A', prob: 57, delta: -2 },
      { id: 'ep-sac', label: 'SAC Kings advance via Play-In', teamCode: 'SAC', color: '#5A2D81', prob: 48, delta: 1 },
      { id: 'ep-mia', label: 'MIA Heat advance via Play-In', teamCode: 'MIA', color: '#98002E', prob: 63, delta: 2 },
      { id: 'ep-atl', label: 'ATL Hawks advance via Play-In', teamCode: 'ATL', color: '#E03A3E', prob: 39, delta: 0 },
    ],
  },
  {
    id: 'ev-deadline',
    tab: 'events',
    category: 'Trade Deadline',
    title: 'Major Trade Deadline Moves',
    subtitle: 'Official trades announced before the NBA trade deadline',
    volumeContracts: 589600,
    tradersLabel: '4.3K',
    closesLabel: 'Feb 2027',
    outcomes: [
      { id: 'ed-lal', label: 'LA Lakers acquire a former All-Star', teamCode: 'LAL', color: '#552583', prob: 44, delta: 6 },
      { id: 'ed-gsw', label: 'GS Warriors trade a first-round pick', teamCode: 'GSW', color: '#1D428A', prob: 59, delta: 3 },
      { id: 'ed-mia', label: 'MIA Heat move a top-5 salary contract', teamCode: 'MIA', color: '#98002E', prob: 52, delta: 4 },
    ],
  },
  {
    id: 'ev-finals-len',
    tab: 'events',
    category: 'NBA Finals',
    title: '2027 NBA Finals Exact Length',
    subtitle: 'Total games played in the NBA Finals series',
    volumeContracts: 204100,
    tradersLabel: '1.3K',
    closesLabel: 'Jun 2027',
    outcomes: [
      { id: 'ef-4', label: '4 games (Sweep)', color: '#6D7A73', prob: 12 },
      { id: 'ef-5', label: '5 games', color: '#1763D6', prob: 25 },
      { id: 'ef-6', label: '6 games', color: '#00875F', prob: 34 },
      { id: 'ef-7', label: '7 games', color: '#D92D20', prob: 29 },
    ],
  },
];

export const NBA_STAT_LEADERS: NbaStatCategory[] = [
  {
    id: 'ppg',
    label: 'Points',
    unit: 'PPG',
    leaders: [
      { rank: 1, player: 'Giannis Antetokounmpo', teamCode: 'MIL', value: '32.4', gamesPlayed: 28 },
      { rank: 2, player: 'Shai Gilgeous-Alexander', teamCode: 'OKC', value: '31.1', gamesPlayed: 30 },
      { rank: 3, player: 'Nikola Jokić', teamCode: 'DEN', value: '30.6', gamesPlayed: 27 },
      { rank: 4, player: 'Jayson Tatum', teamCode: 'BOS', value: '28.9', gamesPlayed: 29 },
      { rank: 5, player: 'Luka Dončić', teamCode: 'DAL', value: '28.7', gamesPlayed: 24 },
    ],
  },
  {
    id: 'rpg',
    label: 'Rebounds',
    unit: 'RPG',
    leaders: [
      { rank: 1, player: 'Domantas Sabonis', teamCode: 'SAC', value: '13.6', gamesPlayed: 29 },
      { rank: 2, player: 'Nikola Jokić', teamCode: 'DEN', value: '12.9', gamesPlayed: 27 },
      { rank: 3, player: 'Karl-Anthony Towns', teamCode: 'NYK', value: '12.5', gamesPlayed: 30 },
      { rank: 4, player: 'Anthony Davis', teamCode: 'LAL', value: '11.8', gamesPlayed: 28 },
      { rank: 5, player: 'Giannis Antetokounmpo', teamCode: 'MIL', value: '11.6', gamesPlayed: 28 },
    ],
  },
  {
    id: 'apg',
    label: 'Assists',
    unit: 'APG',
    leaders: [
      { rank: 1, player: 'Trae Young', teamCode: 'ATL', value: '11.9', gamesPlayed: 29 },
      { rank: 2, player: 'Nikola Jokić', teamCode: 'DEN', value: '10.1', gamesPlayed: 27 },
      { rank: 3, player: 'Tyrese Haliburton', teamCode: 'IND', value: '9.4', gamesPlayed: 31 },
      { rank: 4, player: 'Cade Cunningham', teamCode: 'DET', value: '9.3', gamesPlayed: 28 },
      { rank: 5, player: 'LeBron James', teamCode: 'LAL', value: '8.9', gamesPlayed: 29 },
    ],
  },
  {
    id: 'spg',
    label: 'Steals',
    unit: 'SPG',
    leaders: [
      { rank: 1, player: 'Dyson Daniels', teamCode: 'ATL', value: '3.0', gamesPlayed: 28 },
      { rank: 2, player: 'Shai Gilgeous-Alexander', teamCode: 'OKC', value: '2.1', gamesPlayed: 30 },
      { rank: 3, player: 'Jalen Williams', teamCode: 'OKC', value: '2.0', gamesPlayed: 30 },
      { rank: 4, player: 'De’Aaron Fox', teamCode: 'SAC', value: '1.9', gamesPlayed: 30 },
      { rank: 5, player: 'OG Anunoby', teamCode: 'NYK', value: '1.8', gamesPlayed: 31 },
    ],
  },
  {
    id: 'bpg',
    label: 'Blocks',
    unit: 'BPG',
    leaders: [
      { rank: 1, player: 'Victor Wembanyama', teamCode: 'SAS', value: '3.9', gamesPlayed: 27 },
      { rank: 2, player: 'Walker Kessler', teamCode: 'UTA', value: '2.7', gamesPlayed: 26 },
      { rank: 3, player: 'Anthony Davis', teamCode: 'LAL', value: '2.2', gamesPlayed: 28 },
      { rank: 4, player: 'Myles Turner', teamCode: 'IND', value: '2.1', gamesPlayed: 30 },
      { rank: 5, player: 'Evan Mobley', teamCode: 'CLE', value: '1.8', gamesPlayed: 29 },
    ],
  },
];

export function formatNbaMultiplier(prob: number): string {
  const clamped = Math.max(1, Math.min(99, prob));
  const mult = 100 / clamped;
  return `${mult >= 10 ? mult.toFixed(1) : mult.toFixed(2)}x`;
}

export function getTeamsByConference(conf: 'All' | 'East' | 'West'): NbaTeam[] {
  const all = Object.values(NBA_TEAMS);
  if (conf === 'All') {
    return NBA_FILTER_TEAM_CODES.map((c) => NBA_TEAMS[c]).filter(Boolean);
  }
  return all.filter((t) => t.conference === conf).sort((a, b) => a.code.localeCompare(b.code));
}

export function getStandings(conf: 'East' | 'West'): NbaTeam[] {
  return Object.values(NBA_TEAMS)
    .filter((t) => t.conference === conf)
    .sort((a, b) => {
      const pctA = a.wins / Math.max(1, a.wins + a.losses);
      const pctB = b.wins / Math.max(1, b.wins + b.losses);
      if (pctB !== pctA) return pctB - pctA;
      return b.wins - a.wins;
    });
}

function buildStepSeries(
  startProb: number,
  endProb: number,
  seed: number,
  pointsCount = 34
): Array<{ ts: number; yes: number }> {
  const now = Date.UTC(2026, 11, 27, 23, 50, 0);
  const span = 5 * 24 * 3600 * 1000;
  const start = now - span;
  const pts: Array<{ ts: number; yes: number }> = [];
  let cur = startProb;
  for (let i = 0; i < pointsCount; i++) {
    const progress = i / Math.max(1, pointsCount - 1);
    const target = startProb + (endProb - startProb) * progress;
    const wave = Math.round(Math.sin((i + seed) * 0.9) * 3 + Math.cos((i * 1.4 + seed)) * 2);
    cur = Math.max(4, Math.min(96, Math.round(target + (i === pointsCount - 1 ? 0 : wave))));
    if (i === pointsCount - 1) cur = endProb;
    pts.push({ ts: Math.round(start + span * progress), yes: cur });
  }
  return pts;
}

const TEAM_KEY_PLAYERS: Record<string, [string, string, string]> = {
  ATL: ['Trae Young', 'Onyeka Okongwu', 'Dyson Daniels'],
  SAS: ['Stephon Castle', 'Luke Kornet', 'Devin Vassell'],
  WAS: ['Jordan Poole', 'Alex Sarr', 'Bilal Coulibaly'],
  CLE: ['Donovan Mitchell', 'Evan Mobley', 'Darius Garland'],
  BKN: ['Cam Thomas', 'Nic Claxton', 'Cameron Johnson'],
  NYK: ['Jalen Brunson', 'Karl-Anthony Towns', 'Mikal Bridges'],
  OKC: ['Shai Gilgeous-Alexander', 'Jalen Williams', 'Chet Holmgren'],
  HOU: ['Alperen Sengun', 'Jalen Green', 'Amen Thompson'],
  BOS: ['Jayson Tatum', 'Jaylen Brown', 'Derrick White'],
  LAL: ['LeBron James', 'Anthony Davis', 'Austin Reaves'],
  GSW: ['Stephen Curry', 'Andrew Wiggins', 'Draymond Green'],
  DEN: ['Nikola Jokić', 'Jamal Murray', 'Aaron Gordon'],
  MIL: ['Giannis Antetokounmpo', 'Damian Lillard', 'Brook Lopez'],
  MIA: ['Tyler Herro', 'Bam Adebayo', 'Jimmy Butler'],
};

export function getNbaGameDetail(gameId: string, overrideGame?: NbaGame): NbaGameDetailData {
  const game = overrideGame ?? NBA_GAMES.find((g) => g.id === gameId) ?? NBA_GAMES[0];
  const fallbackTeam = (code: string): NbaTeam => ({
    code,
    city: code,
    name: code,
    shortName: code,
    conference: 'East',
    division: 'NBA',
    primaryColor: '#1D428A',
    secondaryColor: '#C8102E',
    wins: 0,
    losses: 0,
    streak: '—',
    last10: '—',
  });
  const away = NBA_TEAMS[game.awayTeam] ?? fallbackTeam(game.awayTeam);
  const home = NBA_TEAMS[game.homeTeam] ?? fallbackTeam(game.homeTeam);
  const seed = game.id.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);

  const favIsHome = game.homeProb >= game.awayProb;
  const favTeam = favIsHome ? home : away;
  const probDiff = Math.abs(game.homeProb - game.awayProb);
  const centerSpread = game.id === 'nba-atl-sas' ? 5.5 : Math.max(1.5, Math.round((probDiff / 5.5) * 2) / 2 + 0.5);

  const spreadOptions = [
    { line: centerSpread + 2, prob: Math.max(18, 48 - 10), delta: -3 },
    { line: centerSpread + 1, prob: Math.max(24, 48 - 5), delta: -2 },
    { line: centerSpread, prob: game.id === 'nba-atl-sas' ? 48 : 50, delta: -5 },
    { line: Math.max(1.5, centerSpread - 1), prob: 55, delta: 2 },
    { line: Math.max(0.5, centerSpread - 2), prob: 61, delta: 4 },
  ];

  const baseTotal = game.id === 'nba-atl-sas' ? 218.5 : 216.5 + (seed % 8) * 2;
  const totalOptions = [
    { line: baseTotal - 4, prob: 62, delta: 3 },
    { line: baseTotal - 2, prob: 55, delta: 1 },
    { line: baseTotal, prob: 49, delta: -1 },
    { line: baseTotal + 2, prob: 43, delta: -2 },
    { line: baseTotal + 4, prob: 37, delta: -4 },
  ];

  const awayExpected = Math.round((baseTotal / 2) - (favIsHome ? centerSpread / 2 : -centerSpread / 2)) - 0.5;
  const homeExpected = Math.round((baseTotal / 2) + (favIsHome ? centerSpread / 2 : -centerSpread / 2)) - 0.5;

  const awayTeamTotals = [
    { line: awayExpected - 4, prob: 63, delta: 2 },
    { line: awayExpected - 2, prob: 57, delta: -1 },
    { line: awayExpected, prob: 50, delta: -6 },
    { line: awayExpected + 2, prob: 44, delta: -3 },
    { line: awayExpected + 4, prob: 38, delta: -5 },
  ];

  const homeTeamTotals = [
    { line: homeExpected - 4, prob: 64, delta: 1 },
    { line: homeExpected - 2, prob: 56, delta: -2 },
    { line: homeExpected, prob: 49, delta: -7 },
    { line: homeExpected + 2, prob: 43, delta: -3 },
    { line: homeExpected + 4, prob: 37, delta: -4 },
  ];

  const awayPlayers = TEAM_KEY_PLAYERS[away.code] ?? [`${away.city} Guard`, `${away.city} Forward`, `${away.city} Center`];
  const homePlayers = TEAM_KEY_PLAYERS[home.code] ?? [`${home.city} Guard`, `${home.city} Forward`, `${home.city} Center`];

  const playerProps =
    game.id === 'nba-atl-sas'
      ? [
          {
            id: 'prop-kornet',
            player: 'Luke Kornet',
            teamCode: 'SAS',
            category: 'points' as const,
            milestones: [
              { threshold: '5+', prob: 67, delta: -2, escalator: true },
              { threshold: '10+', prob: 34, delta: -4, escalator: true },
              { threshold: '15+', prob: 14, delta: -1, escalator: false },
            ],
          },
          {
            id: 'prop-okongwu',
            player: 'Onyeka Okongwu',
            teamCode: 'ATL',
            category: 'points' as const,
            milestones: [
              { threshold: '10+', prob: 85, delta: 3, escalator: true },
              { threshold: '15+', prob: 58, delta: 2, escalator: true },
              { threshold: '20+', prob: 26, delta: 1, escalator: true },
            ],
          },
          {
            id: 'prop-castle',
            player: 'Stephon Castle',
            teamCode: 'SAS',
            category: 'points' as const,
            milestones: [
              { threshold: '10+', prob: 94, delta: 1, escalator: true },
              { threshold: '15+', prob: 68, delta: 4, escalator: true },
              { threshold: '20+', prob: 38, delta: 2, escalator: true },
            ],
          },
          {
            id: 'prop-trae-pts',
            player: 'Trae Young',
            teamCode: 'ATL',
            category: 'points' as const,
            milestones: [
              { threshold: '20+', prob: 76, delta: 2, escalator: true },
              { threshold: '25+', prob: 52, delta: 1, escalator: true },
              { threshold: '30+', prob: 28, delta: -1, escalator: false },
            ],
          },
          {
            id: 'prop-trae-ast',
            player: 'Trae Young',
            teamCode: 'ATL',
            category: 'assists' as const,
            milestones: [
              { threshold: '8+', prob: 79, delta: 3 },
              { threshold: '10+', prob: 58, delta: 2, escalator: true },
              { threshold: '12+', prob: 34, delta: 1 },
            ],
          },
          {
            id: 'prop-castle-ast',
            player: 'Stephon Castle',
            teamCode: 'SAS',
            category: 'assists' as const,
            milestones: [
              { threshold: '4+', prob: 66, delta: 2 },
              { threshold: '6+', prob: 38, delta: 1 },
            ],
          },
          {
            id: 'prop-okongwu-reb',
            player: 'Onyeka Okongwu',
            teamCode: 'ATL',
            category: 'rebounds' as const,
            milestones: [
              { threshold: '8+', prob: 62, delta: 2 },
              { threshold: '10+', prob: 39, delta: 1, escalator: true },
            ],
          },
          {
            id: 'prop-vassell-3pt',
            player: 'Devin Vassell',
            teamCode: 'SAS',
            category: 'threes' as const,
            milestones: [
              { threshold: '2+', prob: 71, delta: 2 },
              { threshold: '3+', prob: 44, delta: 1, escalator: true },
              { threshold: '4+', prob: 22, delta: -1 },
            ],
          },
          {
            id: 'prop-daniels-stl',
            player: 'Dyson Daniels',
            teamCode: 'ATL',
            category: 'steals' as const,
            milestones: [
              { threshold: '2+', prob: 64, delta: 3, escalator: true },
              { threshold: '3+', prob: 35, delta: 2 },
            ],
          },
          {
            id: 'prop-kornet-blk',
            player: 'Luke Kornet',
            teamCode: 'SAS',
            category: 'blocks' as const,
            milestones: [
              { threshold: '1+', prob: 69, delta: 1 },
              { threshold: '2+', prob: 32, delta: 0 },
            ],
          },
          {
            id: 'prop-okongwu-dd',
            player: 'Onyeka Okongwu',
            teamCode: 'ATL',
            category: 'double-double' as const,
            milestones: [{ threshold: 'Yes', prob: 37, delta: 2 }],
          },
          {
            id: 'prop-trae-td',
            player: 'Trae Young',
            teamCode: 'ATL',
            category: 'triple-double' as const,
            milestones: [{ threshold: 'Yes', prob: 7, delta: 1 }],
          },
          {
            id: 'prop-leader-pts',
            player: 'Trae Young',
            teamCode: 'ATL',
            category: 'points-leader' as const,
            milestones: [{ threshold: 'Game High', prob: 41, delta: 2 }],
          },
          {
            id: 'prop-castle-pra',
            player: 'Stephon Castle',
            teamCode: 'SAS',
            category: 'pra' as const,
            milestones: [
              { threshold: '25+', prob: 61, delta: 3, escalator: true },
              { threshold: '30+', prob: 36, delta: 1 },
            ],
          },
        ]
      : [
          {
            id: `prop-${away.code}-1`,
            player: awayPlayers[0],
            teamCode: away.code,
            category: 'points' as const,
            milestones: [
              { threshold: '15+', prob: 78, delta: 2, escalator: true },
              { threshold: '20+', prob: 56, delta: 1, escalator: true },
              { threshold: '25+', prob: 34, delta: -1 },
            ],
          },
          {
            id: `prop-${home.code}-1`,
            player: homePlayers[0],
            teamCode: home.code,
            category: 'points' as const,
            milestones: [
              { threshold: '15+', prob: 82, delta: 3, escalator: true },
              { threshold: '20+', prob: 61, delta: 2, escalator: true },
              { threshold: '25+', prob: 38, delta: 1 },
            ],
          },
          {
            id: `prop-${home.code}-2`,
            player: homePlayers[1],
            teamCode: home.code,
            category: 'points' as const,
            milestones: [
              { threshold: '10+', prob: 74, delta: 1, escalator: true },
              { threshold: '15+', prob: 48, delta: -2 },
            ],
          },
          {
            id: `prop-${away.code}-ast`,
            player: awayPlayers[0],
            teamCode: away.code,
            category: 'assists' as const,
            milestones: [
              { threshold: '5+', prob: 72, delta: 2 },
              { threshold: '8+', prob: 41, delta: 1 },
            ],
          },
          {
            id: `prop-${home.code}-reb`,
            player: homePlayers[1],
            teamCode: home.code,
            category: 'rebounds' as const,
            milestones: [
              { threshold: '6+', prob: 68, delta: 1 },
              { threshold: '10+', prob: 36, delta: 2 },
            ],
          },
          {
            id: `prop-${away.code}-3pt`,
            player: awayPlayers[2],
            teamCode: away.code,
            category: 'threes' as const,
            milestones: [
              { threshold: '2+', prob: 63, delta: 2 },
              { threshold: '3+', prob: 39, delta: 0 },
            ],
          },
          {
            id: `prop-${home.code}-dd`,
            player: homePlayers[1],
            teamCode: home.code,
            category: 'double-double' as const,
            milestones: [{ threshold: 'Yes', prob: 33, delta: 1 }],
          },
        ];

  const awayHist = buildStepSeries(
    Math.max(12, Math.min(88, game.awayProb + (game.status === 'live' ? -15 : -3))),
    game.awayProb,
    seed
  );
  const homeHist = awayHist.map((pt, idx) => ({
    ts: pt.ts,
    yes: idx === awayHist.length - 1 ? game.homeProb : Math.max(4, Math.min(96, 100 - pt.yes)),
  }));

  return {
    game,
    awayHistory: awayHist,
    homeHistory: homeHist,
    spreadTeamCode: favTeam.code,
    spreadOptions,
    defaultSpreadIdx: 2,
    totalOptions,
    defaultTotalIdx: 2,
    totalRangeOptions: [
      { id: 'r-under', label: `Under ${Math.round(baseTotal - 10)} pts`, prob: 21 },
      { id: 'r-low', label: `${Math.round(baseTotal - 10)} – ${Math.round(baseTotal)} pts`, prob: 28 },
      { id: 'r-mid', label: `${Math.round(baseTotal + 0.5)} – ${Math.round(baseTotal + 10.5)} pts`, prob: 31 },
      { id: 'r-over', label: `Over ${Math.round(baseTotal + 11)} pts`, prob: 20 },
    ],
    awayTeamTotals,
    homeTeamTotals,
    playerProps,
    gameLinesExtra: [
      { id: 'gl-1h', label: `${home.shortName} leads at Halftime`, prob: Math.min(92, Math.max(10, game.homeProb + 3)), delta: 2 },
      { id: 'gl-1q', label: `${away.shortName} wins 1st Quarter`, prob: Math.min(88, Math.max(12, game.awayProb + 2)), delta: 1 },
      { id: 'gl-both100', label: 'Both teams score 100+ points', prob: 81, delta: 3 },
    ],
    gamePropsExtra: [
      { id: 'gp-ot', label: 'Game goes to Overtime', prob: 7, delta: 0 },
      { id: 'gp-race20', label: `${favTeam.shortName} first to 20 points`, prob: 59, delta: 2 },
      { id: 'gp-3pm', label: 'Combined 25+ Three-Pointers made', prob: 54, delta: -1 },
    ],
    recentMeetings: [
      { date: 'Nov 14, 2026', matchup: `${away.code} @ ${home.code}`, score: `${away.code} 112 – 118 ${home.code}`, winnerCode: home.code },
      { date: 'Mar 22, 2026', matchup: `${home.code} @ ${away.code}`, score: `${home.code} 109 – 114 ${away.code}`, winnerCode: away.code },
      { date: 'Jan 08, 2026', matchup: `${away.code} @ ${home.code}`, score: `${away.code} 121 – 116 ${home.code}`, winnerCode: away.code },
      { date: 'Nov 03, 2025', matchup: `${home.code} @ ${away.code}`, score: `${home.code} 126 – 119 ${away.code}`, winnerCode: home.code },
      { date: 'Feb 19, 2025', matchup: `${away.code} @ ${home.code}`, score: `${away.code} 105 – 111 ${home.code}`, winnerCode: home.code },
    ],
    oddsSummary: `Traders give ${favTeam.name} a ${Math.max(game.awayProb, game.homeProb)}% chance to beat ${
      favIsHome ? away.name : home.name
    } (${game.tipoffHeading ?? game.dateTimeLabel}${game.tipoffTimeLabel ? `, ${game.tipoffTimeLabel}` : ''}). The spread market puts ${favTeam.name}'s winning margin at about ${centerSpread} points, while total points sit near ${baseTotal}.`,
    rulesText: `Resolves Yes if ${favTeam.city} wins the ${away.city} vs ${home.city} Pro Basketball game originally scheduled for ${game.tipoffHeading ?? 'Dec 27, 2026'}. Outcome verified from the Governing League and ESPN. If postponed and played within 48 hours of original tipoff, markets remain open and settle on the official final box score.`,
    socialComments: [
      {
        id: 'c-1',
        author: 'Salazar0615',
        timeLabel: '2h',
        positionTag: { side: 'yes', label: `Yes · ${favTeam.shortName} · ${away.code} vs ${home.code}` },
        body: game.status === 'live'
          ? `Momentum swing right here in the 2nd quarter. Watch bench minutes and transition defense.`
          : `Locking in early before lineups lock. Home court depth gives ${favTeam.code} the edge late.`,
        likes: 4,
      },
      {
        id: 'c-2',
        author: 'jujusatx',
        timeLabel: '1h',
        positionTag: { side: 'yes', label: `Yes · ${playerProps[1]?.player ?? homePlayers[0]}: ${playerProps[1]?.milestones[0]?.threshold ?? '10+'}` },
        body: `This one is getting really dicey — pace is up 4% over season average and paint touches look solid.`,
        likes: 2,
        replies: [
          {
            id: 'c-2-r1',
            author: 'adammont',
            timeLabel: '35m',
            body: `Agreed, taking the points over instead of sweating late-game fouls.`,
          },
        ],
      },
      {
        id: 'c-3',
        author: 'Quant45Sports',
        timeLabel: '3h',
        positionTag: { side: 'no', label: `No · ${favTeam.shortName} win by over ${centerSpread} pts` },
        body: `${away.code} has covered in 4 of their last 5 road matchups on rest parity. Expecting a 1-possession finish down the stretch.`,
        likes: 11,
      },
    ],
    activityTape: [
      { id: 'act-1', trader: 'KigaliDesk', side: 'yes', outcomeLabel: `${favTeam.shortName} Moneyline`, contracts: 180, priceCents: favIsHome ? game.homeProb : game.awayProb, timeLabel: '1m ago' },
      { id: 'act-2', trader: 'hoop_quant', side: 'no', outcomeLabel: `Over ${baseTotal} points`, contracts: 95, priceCents: 51, timeLabel: '3m ago' },
      { id: 'act-3', trader: 'NyamiramboPro', side: 'yes', outcomeLabel: `${playerProps[0]?.player ?? awayPlayers[0]} ${playerProps[0]?.milestones[0]?.threshold ?? '10+'} pts`, contracts: 60, priceCents: playerProps[0]?.milestones[0]?.prob ?? 67, timeLabel: '6m ago' },
      { id: 'act-4', trader: 'alpha_rebound', side: 'yes', outcomeLabel: `${away.shortName} +${centerSpread}`, contracts: 140, priceCents: 52, timeLabel: '9m ago' },
    ],
  };
}

