import type { NbaTicketSelection } from './nbaTypes';

export interface SportsLeagueItem {
  id: string;
  label: string;
  shortLabel: string;
  region: 'Rwanda' | 'Africa' | 'Global';
  sport: 'Soccer' | 'Basketball' | 'Volleyball' | 'Cycling' | 'NFL' | 'UFC' | 'MLB' | 'NHL';
  logoSrc: string;
  logoPad?: boolean; // adds crisp white circular pad for JPG/opaque marks
  featured?: boolean;
  count: number;
  fallbackColor: string;
  fallbackCode: string;
}

export interface LeagueMarketOutcome {
  id: string;
  label: string;
  subtitle?: string;
  logoSrc?: string;
  logoPad?: boolean;
  fallbackCode: string;
  color: string;
  prob: number; // 1..99
  delta?: number;
}

export interface LeagueMarketCardData {
  id: string;
  leagueId: string;
  kind: 'game' | 'futures';
  category: string; // e.g. 'Match', 'Title', 'Conference', 'Top 4', 'Stage'
  title: string;
  subtitle: string;
  volumeContracts: number;
  tradersLabel?: string;
  closesLabel: string;
  isNew?: boolean;
  outcomes: LeagueMarketOutcome[];
}

export const SPORTS_LEAGUES: SportsLeagueItem[] = [
  // Featured — Rwanda leagues first + top global leagues requested by user
  {
    id: 'rpl',
    label: 'Rwanda Premier League',
    shortLabel: 'RPL',
    region: 'Rwanda',
    sport: 'Soccer',
    logoSrc: '/assets/sports/leagues/rpl.png',
    logoPad: true,
    featured: true,
    count: 6,
    fallbackColor: '#00875F',
    fallbackCode: 'RPL',
  },
  {
    id: 'bk-pro',
    label: 'BK Pro League',
    shortLabel: 'BK Pro',
    region: 'Rwanda',
    sport: 'Basketball',
    logoSrc: '/assets/sports/leagues/ferwaba.png',
    logoPad: true,
    featured: true,
    count: 5,
    fallbackColor: '#0056A6',
    fallbackCode: 'BK',
  },
  {
    id: 'bal',
    label: 'BAL',
    shortLabel: 'BAL',
    region: 'Africa',
    sport: 'Basketball',
    logoSrc: '/assets/sports/leagues/bal.png',
    featured: true,
    count: 4,
    fallbackColor: '#007A33',
    fallbackCode: 'BAL',
  },
  {
    id: 'volleyball',
    label: 'Volleyball',
    shortLabel: 'FRVB',
    region: 'Rwanda',
    sport: 'Volleyball',
    logoSrc: '/assets/sports/leagues/frvb.jpg',
    logoPad: true,
    featured: true,
    count: 4,
    fallbackColor: '#1763D6',
    fallbackCode: 'VB',
  },
  {
    id: 'epl',
    label: 'Premier League',
    shortLabel: 'EPL',
    region: 'Global',
    sport: 'Soccer',
    logoSrc: '/assets/sports/leagues/epl.png',
    logoPad: true,
    featured: true,
    count: 5,
    fallbackColor: '#3D195B',
    fallbackCode: 'EPL',
  },
  {
    id: 'nba',
    label: 'NBA',
    shortLabel: 'NBA',
    region: 'Global',
    sport: 'Basketball',
    logoSrc: '/assets/sports/leagues/nba.png',
    featured: true,
    count: 34,
    fallbackColor: '#1D428A',
    fallbackCode: 'NBA',
  },

  // Additional leagues under expandable "All other sports"
  {
    id: 'ucl',
    label: 'Champions League',
    shortLabel: 'UCL',
    region: 'Global',
    sport: 'Soccer',
    logoSrc: '/assets/sports/leagues/ucl.png',
    logoPad: true,
    count: 3,
    fallbackColor: '#0E1E5B',
    fallbackCode: 'UCL',
  },
  {
    id: 'laliga',
    label: 'La Liga',
    shortLabel: 'La Liga',
    region: 'Global',
    sport: 'Soccer',
    logoSrc: '/assets/sports/leagues/laliga.png',
    logoPad: true,
    count: 2,
    fallbackColor: '#FF4B44',
    fallbackCode: 'LL',
  },
  {
    id: 'seriea',
    label: 'Serie A',
    shortLabel: 'Serie A',
    region: 'Global',
    sport: 'Soccer',
    logoSrc: '/assets/sports/leagues/seriea.png',
    logoPad: true,
    count: 2,
    fallbackColor: '#024494',
    fallbackCode: 'SA',
  },
  {
    id: 'cycling',
    label: 'Tour du Rwanda',
    shortLabel: 'FERWACY',
    region: 'Rwanda',
    sport: 'Cycling',
    logoSrc: '/assets/sports/leagues/ferwacy.jpg',
    logoPad: true,
    count: 2,
    fallbackColor: '#00875F',
    fallbackCode: 'CYC',
  },
  {
    id: 'nfl',
    label: 'NFL',
    shortLabel: 'NFL',
    region: 'Global',
    sport: 'NFL',
    logoSrc: '/assets/sports/leagues/nfl.png',
    count: 3,
    fallbackColor: '#013369',
    fallbackCode: 'NFL',
  },
  {
    id: 'ufc',
    label: 'UFC & MMA',
    shortLabel: 'UFC',
    region: 'Global',
    sport: 'UFC',
    logoSrc: '/assets/sports/leagues/ufc.png',
    logoPad: true,
    count: 2,
    fallbackColor: '#D20A0A',
    fallbackCode: 'UFC',
  },
  {
    id: 'mlb',
    label: 'Baseball (MLB)',
    shortLabel: 'MLB',
    region: 'Global',
    sport: 'MLB',
    logoSrc: '/assets/sports/leagues/mlb.png',
    count: 2,
    fallbackColor: '#041E42',
    fallbackCode: 'MLB',
  },
  {
    id: 'nhl',
    label: 'Hockey (NHL)',
    shortLabel: 'NHL',
    region: 'Global',
    sport: 'NHL',
    logoSrc: '/assets/sports/leagues/nhl.png',
    count: 2,
    fallbackColor: '#111111',
    fallbackCode: 'NHL',
  },
];

export const FEATURED_LEAGUES = SPORTS_LEAGUES.filter((l) => l.featured);

export const SPORT_ACCORDION_GROUPS: Array<{
  sport: SportsLeagueItem['sport'];
  label: string;
  logoSrc: string;
  logoPad?: boolean;
  leagueIds: string[];
}> = [
  {
    sport: 'Soccer',
    label: 'Soccer',
    logoSrc: '/assets/sports/leagues/epl.png',
    logoPad: true,
    leagueIds: ['rpl', 'epl', 'ucl', 'laliga', 'seriea'],
  },
  {
    sport: 'Basketball',
    label: 'Basketball',
    logoSrc: '/assets/sports/leagues/nba.png',
    leagueIds: ['bk-pro', 'bal', 'nba'],
  },
  {
    sport: 'Volleyball',
    label: 'Volleyball',
    logoSrc: '/assets/sports/leagues/frvb.jpg',
    logoPad: true,
    leagueIds: ['volleyball'],
  },
  {
    sport: 'Cycling',
    label: 'Cycling',
    logoSrc: '/assets/sports/leagues/ferwacy.jpg',
    logoPad: true,
    leagueIds: ['cycling'],
  },
  {
    sport: 'NFL',
    label: 'Football (NFL)',
    logoSrc: '/assets/sports/leagues/nfl.png',
    leagueIds: ['nfl'],
  },
  {
    sport: 'UFC',
    label: 'Combat Sports',
    logoSrc: '/assets/sports/leagues/ufc.png',
    logoPad: true,
    leagueIds: ['ufc'],
  },
  {
    sport: 'MLB',
    label: 'Baseball',
    logoSrc: '/assets/sports/leagues/mlb.png',
    leagueIds: ['mlb'],
  },
  {
    sport: 'NHL',
    label: 'Hockey',
    logoSrc: '/assets/sports/leagues/nhl.png',
    leagueIds: ['nhl'],
  },
];

export const LEAGUE_BY_ID: Record<string, SportsLeagueItem> = Object.fromEntries(
  SPORTS_LEAGUES.map((l) => [l.id, l])
);

export const CLUB_LOGOS: Record<string, { src: string; pad?: boolean }> = {
  apr: { src: '/assets/sports/clubs/apr.jpg', pad: true },
  rayon: { src: '/assets/sports/clubs/rayon.png', pad: true },
  al_hilal: { src: '/assets/sports/clubs/al_hilal.svg' },
  gorilla: { src: '/assets/sports/clubs/gorilla.svg' },
  kiyovu: { src: '/assets/sports/clubs/kiyovu.svg' },
  mukura: { src: '/assets/sports/clubs/mukura.svg' },
  police: { src: '/assets/sports/clubs/police.svg' },
  as_kigali: { src: '/assets/sports/clubs/as_kigali.svg' },
  marine: { src: '/assets/sports/clubs/marine.svg' },
  musanze: { src: '/assets/sports/clubs/musanze.svg' },
  bugesera: { src: '/assets/sports/clubs/bugesera.svg' },
  etincelles: { src: '/assets/sports/clubs/etincelles.svg' },
  al_merrikh: { src: '/assets/sports/clubs/al_merrikh.svg' },
  gasogi: { src: '/assets/sports/clubs/gasogi.svg' },
  amagaju: { src: '/assets/sports/clubs/amagaju.svg' },
  rutsiro: { src: '/assets/sports/clubs/rutsiro.svg' },
  gicumbi: { src: '/assets/sports/clubs/gicumbi.svg' },
  sunrise: { src: '/assets/sports/clubs/sunrise.svg' },
  etoile: { src: '/assets/sports/clubs/etoile.svg' },
  muhanga: { src: '/assets/sports/clubs/muhanga.svg' },
  reg_club: { src: '/assets/companies/reg.png', pad: true },
  kepler_club: { src: '/assets/companies/kepler.png', pad: true },
  arsenal: { src: '/assets/sports/clubs/arsenal.png' },
  mancity: { src: '/assets/sports/clubs/mancity.png' },
  liverpool: { src: '/assets/sports/clubs/liverpool.png' },
  chelsea: { src: '/assets/sports/clubs/chelsea.png' },
  manutd: { src: '/assets/sports/clubs/manutd.png' },
  nfo: { src: '/assets/sports/clubs/nfo.png' },
  cry: { src: '/assets/sports/clubs/cry.png' },
  tot: { src: '/assets/sports/clubs/tot.png' },
  barca: { src: '/assets/sports/clubs/barca.png' },
  realmadrid: { src: '/assets/sports/clubs/realmadrid.png' },
  psg: { src: '/assets/sports/clubs/psg.png' },
  bayern: { src: '/assets/sports/clubs/bayern.png' },
  inter: { src: '/assets/sports/clubs/inter.png' },
  juve: { src: '/assets/sports/clubs/juve.png' },
  nfl_ne: { src: '/assets/sports/clubs/nfl_ne.png' },
  nfl_nyj: { src: '/assets/sports/clubs/nfl_nyj.png' },
  nfl_car: { src: '/assets/sports/clubs/nfl_car.png' },
  nfl_pit: { src: '/assets/sports/clubs/nfl_pit.png' },
  nfl_cle: { src: '/assets/sports/clubs/nfl_cle.png' },
  nfl_bal: { src: '/assets/sports/clubs/nfl_bal.png' },
};

/**
 * Preview markets for Rwanda & global leagues — cleanly typed and isolated
 * so future FastAPI routes (/api/sports/leagues/{id}/markets) drop right in.
 */
export const LEAGUE_MARKETS: LeagueMarketCardData[] = [
  // BK PRO LEAGUE (Rwanda Basketball National League — FERWABA)
  {
    id: 'bk-champ-2026',
    leagueId: 'bk-pro',
    kind: 'futures',
    category: 'Championship',
    title: 'BK Pro League Champion 2026–27',
    subtitle: 'Settles on the official FERWABA RBL Finals winner',
    volumeContracts: 284500,
    tradersLabel: '1.8K',
    closesLabel: 'Sep 2027',
    outcomes: [
      { id: 'bk-apr', label: 'APR BBC', subtitle: 'Defending contenders', logoSrc: CLUB_LOGOS.apr.src, logoPad: true, fallbackCode: 'APR', color: '#111827', prob: 38, delta: 2 },
      { id: 'bk-reg', label: 'REG BBC', subtitle: 'Kigali', logoSrc: CLUB_LOGOS.reg_club.src, logoPad: true, fallbackCode: 'REG', color: '#E03A3E', prob: 31, delta: -1 },
      { id: 'bk-pat', label: 'Patriots BBC', subtitle: 'Kigali', fallbackCode: 'PAT', color: '#1763D6', prob: 22, delta: 1 },
      { id: 'bk-esp', label: 'Espoir BBC', subtitle: 'Kigali', fallbackCode: 'ESP', color: '#00875F', prob: 6, delta: 0 },
    ],
  },
  {
    id: 'bk-apr-reg',
    leagueId: 'bk-pro',
    kind: 'game',
    category: 'Matchup',
    title: 'APR BBC vs REG BBC',
    subtitle: 'Fri @ 7:00PM GMT+2 · BK Arena',
    volumeContracts: 96400,
    tradersLabel: '842',
    closesLabel: 'Fri',
    outcomes: [
      { id: 'bkar-apr', label: 'APR BBC', logoSrc: CLUB_LOGOS.apr.src, logoPad: true, fallbackCode: 'APR', color: '#111827', prob: 56 },
      { id: 'bkar-reg', label: 'REG BBC', logoSrc: CLUB_LOGOS.reg_club.src, logoPad: true, fallbackCode: 'REG', color: '#E03A3E', prob: 45 },
    ],
  },
  {
    id: 'bk-pat-tig',
    leagueId: 'bk-pro',
    kind: 'game',
    category: 'Matchup',
    title: 'Patriots BBC vs Tigers BBC',
    subtitle: 'Sat @ 6:00PM GMT+2 · BK Arena',
    volumeContracts: 41200,
    tradersLabel: '389',
    closesLabel: 'Sat',
    outcomes: [
      { id: 'bkpt-pat', label: 'Patriots BBC', fallbackCode: 'PAT', color: '#1763D6', prob: 74 },
      { id: 'bkpt-tig', label: 'Tigers BBC', fallbackCode: 'TIG', color: '#C97A10', prob: 27 },
    ],
  },
  {
    id: 'bk-ori-esp',
    leagueId: 'bk-pro',
    kind: 'game',
    category: 'Matchup',
    title: 'Orion BBC vs Espoir BBC',
    subtitle: 'Sun @ 4:00PM GMT+2 · Petit Stade',
    volumeContracts: 18900,
    tradersLabel: '165',
    closesLabel: 'Sun',
    isNew: true,
    outcomes: [
      { id: 'bkoe-ori', label: 'Orion BBC', fallbackCode: 'ORI', color: '#6D28D9', prob: 48 },
      { id: 'bkoe-esp', label: 'Espoir BBC', fallbackCode: 'ESP', color: '#00875F', prob: 53 },
    ],
  },
  {
    id: 'bk-mvp',
    leagueId: 'bk-pro',
    kind: 'futures',
    category: 'Awards',
    title: 'BK Pro League Regular-Season MVP',
    subtitle: 'Official FERWABA season award',
    volumeContracts: 32600,
    tradersLabel: '240',
    closesLabel: 'Aug 2027',
    outcomes: [
      { id: 'bkm-1', label: 'APR BBC Guard', subtitle: 'APR BBC', logoSrc: CLUB_LOGOS.apr.src, logoPad: true, fallbackCode: 'APR', color: '#111827', prob: 35 },
      { id: 'bkm-2', label: 'REG BBC Forward', subtitle: 'REG BBC', logoSrc: CLUB_LOGOS.reg_club.src, logoPad: true, fallbackCode: 'REG', color: '#E03A3E', prob: 29 },
      { id: 'bkm-3', label: 'Patriots BBC Wing', subtitle: 'Patriots BBC', fallbackCode: 'PAT', color: '#1763D6', prob: 21 },
    ],
  },

  // BAL (Basketball Africa League)
  {
    id: 'bal-champ',
    leagueId: 'bal',
    kind: 'futures',
    category: 'Championship',
    title: 'Basketball Africa League (BAL) Champion',
    subtitle: 'Finals hosted at BK Arena, Kigali',
    volumeContracts: 612800,
    tradersLabel: '3.9K',
    closesLabel: 'May 2027',
    outcomes: [
      { id: 'bal-petro', label: 'Petro de Luanda', subtitle: 'Angola', fallbackCode: 'PDL', color: '#C8102E', prob: 28, delta: 2 },
      { id: 'bal-ahly', label: 'Al Ahly', subtitle: 'Egypt', fallbackCode: 'AHL', color: '#B91C1C', prob: 23, delta: 1 },
      { id: 'bal-apr', label: 'APR BBC', subtitle: 'Rwanda', logoSrc: CLUB_LOGOS.apr.src, logoPad: true, fallbackCode: 'APR', color: '#111827', prob: 19, delta: 3 },
      { id: 'bal-mon', label: 'US Monastir', subtitle: 'Tunisia', fallbackCode: 'USM', color: '#1D428A', prob: 14, delta: -1 },
      { id: 'bal-dou', label: 'AS Douanes', subtitle: 'Senegal', fallbackCode: 'ASD', color: '#007A33', prob: 10, delta: 0 },
    ],
  },
  {
    id: 'bal-apr-petro',
    leagueId: 'bal',
    kind: 'game',
    category: 'Nile Conference',
    title: 'APR BBC vs Petro de Luanda',
    subtitle: 'BK Arena · Kigali Showcase',
    volumeContracts: 148200,
    tradersLabel: '1.3K',
    closesLabel: 'Next Week',
    outcomes: [
      { id: 'balap-apr', label: 'APR BBC', logoSrc: CLUB_LOGOS.apr.src, logoPad: true, fallbackCode: 'APR', color: '#111827', prob: 46 },
      { id: 'balap-pdl', label: 'Petro de Luanda', fallbackCode: 'PDL', color: '#C8102E', prob: 55 },
    ],
  },
  {
    id: 'bal-ahly-mon',
    leagueId: 'bal',
    kind: 'game',
    category: 'Sahara Conference',
    title: 'Al Ahly vs US Monastir',
    subtitle: 'Upcoming BAL Conference Game',
    volumeContracts: 89400,
    tradersLabel: '740',
    closesLabel: 'Next Week',
    outcomes: [
      { id: 'balam-ahl', label: 'Al Ahly', fallbackCode: 'AHL', color: '#B91C1C', prob: 61 },
      { id: 'balam-usm', label: 'US Monastir', fallbackCode: 'USM', color: '#1D428A', prob: 40 },
    ],
  },
  {
    id: 'bal-rw-finals',
    leagueId: 'bal',
    kind: 'futures',
    category: 'Specials',
    title: 'Will a Rwandan club reach the BAL Finals?',
    subtitle: 'Includes APR BBC or any Rwanda qualifier',
    volumeContracts: 204500,
    tradersLabel: '1.5K',
    closesLabel: 'May 2027',
    outcomes: [
      { id: 'balrf-yes', label: 'Yes — Rwanda finalist', logoSrc: '/assets/sports/leagues/ferwaba.png', logoPad: true, fallbackCode: 'RW', color: '#00875F', prob: 36, delta: 4 },
      { id: 'balrf-no', label: 'No Rwanda finalist', fallbackCode: 'NO', color: '#6D7A73', prob: 65, delta: -4 },
    ],
  },

  // VOLLEYBALL (FRVB Rwanda National League)
  {
    id: 'vb-champ',
    leagueId: 'volleyball',
    kind: 'futures',
    category: 'Championship',
    title: 'Rwanda Volleyball National League Champion',
    subtitle: 'FRVB Men’s Division 1 official winner',
    volumeContracts: 118900,
    tradersLabel: '912',
    closesLabel: 'Aug 2027',
    outcomes: [
      { id: 'vb-reg', label: 'REG VC', subtitle: 'Kigali', logoSrc: CLUB_LOGOS.reg_club.src, logoPad: true, fallbackCode: 'REG', color: '#E03A3E', prob: 37, delta: 1 },
      { id: 'vb-gis', label: 'Gisagara VC', subtitle: 'Southern Province', fallbackCode: 'GIS', color: '#00875F', prob: 32, delta: 2 },
      { id: 'vb-apr', label: 'APR VC', subtitle: 'Kigali', logoSrc: CLUB_LOGOS.apr.src, logoPad: true, fallbackCode: 'APR', color: '#111827', prob: 20, delta: -1 },
      { id: 'vb-kep', label: 'Kepler VC', subtitle: 'Kigali', logoSrc: CLUB_LOGOS.kepler_club.src, logoPad: true, fallbackCode: 'KEP', color: '#1763D6', prob: 11, delta: 0 },
    ],
  },
  {
    id: 'vb-reg-gis',
    leagueId: 'volleyball',
    kind: 'game',
    category: 'Matchup',
    title: 'REG VC vs Gisagara VC',
    subtitle: 'Sat @ 5:00PM GMT+2 · Petit Stade Amahoro',
    volumeContracts: 44600,
    tradersLabel: '412',
    closesLabel: 'Sat',
    outcomes: [
      { id: 'vbrg-reg', label: 'REG VC', logoSrc: CLUB_LOGOS.reg_club.src, logoPad: true, fallbackCode: 'REG', color: '#E03A3E', prob: 54 },
      { id: 'vbrg-gis', label: 'Gisagara VC', fallbackCode: 'GIS', color: '#00875F', prob: 47 },
    ],
  },
  {
    id: 'vb-apr-kep',
    leagueId: 'volleyball',
    kind: 'game',
    category: 'Matchup',
    title: 'APR VC vs Kepler VC',
    subtitle: 'Sun @ 3:00PM GMT+2 · Kimisagara',
    volumeContracts: 21300,
    tradersLabel: '198',
    closesLabel: 'Sun',
    isNew: true,
    outcomes: [
      { id: 'vbak-apr', label: 'APR VC', logoSrc: CLUB_LOGOS.apr.src, logoPad: true, fallbackCode: 'APR', color: '#111827', prob: 68 },
      { id: 'vbak-kep', label: 'Kepler VC', logoSrc: CLUB_LOGOS.kepler_club.src, logoPad: true, fallbackCode: 'KEP', color: '#1763D6', prob: 33 },
    ],
  },
  {
    id: 'vb-women',
    leagueId: 'volleyball',
    kind: 'futures',
    category: 'Women’s League',
    title: 'FRVB Women’s Volleyball Champion',
    subtitle: 'Official FRVB Women’s Division 1 title',
    volumeContracts: 35800,
    tradersLabel: '280',
    closesLabel: 'Aug 2027',
    outcomes: [
      { id: 'vbw-apr', label: 'APR WVC', logoSrc: CLUB_LOGOS.apr.src, logoPad: true, fallbackCode: 'APR', color: '#111827', prob: 44 },
      { id: 'vbw-rra', label: 'RRA WVC', fallbackCode: 'RRA', color: '#0056A6', prob: 39 },
      { id: 'vbw-pol', label: 'Police WVC', logoSrc: CLUB_LOGOS.police.src, fallbackCode: 'POL', color: '#0F2A5C', prob: 17 },
    ],
  },

  // PREMIER LEAGUE (EPL — Real club logos!)
  {
    id: 'epl-champ',
    leagueId: 'epl',
    kind: 'futures',
    category: 'Title Race',
    title: 'English Premier League Champion',
    subtitle: 'Official 2026–27 Premier League winner',
    volumeContracts: 3842100,
    tradersLabel: '14.2K',
    closesLabel: 'May 2027',
    outcomes: [
      { id: 'epl-ars', label: 'Arsenal', logoSrc: CLUB_LOGOS.arsenal.src, fallbackCode: 'ARS', color: '#EF0107', prob: 31, delta: 2 },
      { id: 'epl-liv', label: 'Liverpool', logoSrc: CLUB_LOGOS.liverpool.src, fallbackCode: 'LIV', color: '#C8102E', prob: 29, delta: 1 },
      { id: 'epl-mci', label: 'Manchester City', logoSrc: CLUB_LOGOS.mancity.src, fallbackCode: 'MCI', color: '#6CABDD', prob: 22, delta: -2 },
      { id: 'epl-che', label: 'Chelsea', logoSrc: CLUB_LOGOS.chelsea.src, fallbackCode: 'CHE', color: '#034694', prob: 14, delta: 2 },
      { id: 'epl-mun', label: 'Manchester United', logoSrc: CLUB_LOGOS.manutd.src, fallbackCode: 'MUN', color: '#DA291C', prob: 4, delta: -1 },
    ],
  },
  {
    id: 'epl-mun-nfo',
    leagueId: 'epl',
    kind: 'game',
    category: 'Matchday',
    title: 'Manchester United vs Nottingham Forest',
    subtitle: 'Old Trafford · EPL',
    volumeContracts: 1120400,
    tradersLabel: '5.6K',
    closesLabel: 'Today',
    outcomes: [
      { id: 'emn-mun', label: 'Manchester United', logoSrc: CLUB_LOGOS.manutd.src, fallbackCode: 'MUN', color: '#DA291C', prob: 53 },
      { id: 'emn-nfo', label: 'Nottingham Forest', logoSrc: CLUB_LOGOS.nfo.src, fallbackCode: 'NFO', color: '#DD0000', prob: 23 },
      { id: 'emn-tie', label: 'Draw', fallbackCode: 'DRW', color: '#6D7A73', prob: 25 },
    ],
  },
  {
    id: 'epl-cry-ars',
    leagueId: 'epl',
    kind: 'game',
    category: 'Matchday',
    title: 'Crystal Palace vs Arsenal',
    subtitle: 'Dec 27 @ 9:00PM GMT+2 · EPL',
    volumeContracts: 742900,
    tradersLabel: '3.2K',
    closesLabel: 'Today',
    outcomes: [
      { id: 'eca-cry', label: 'Crystal Palace', logoSrc: CLUB_LOGOS.cry.src, fallbackCode: 'CRY', color: '#1B458F', prob: 12 },
      { id: 'eca-ars', label: 'Arsenal', logoSrc: CLUB_LOGOS.arsenal.src, fallbackCode: 'ARS', color: '#EF0107', prob: 69 },
      { id: 'eca-tie', label: 'Draw', fallbackCode: 'DRW', color: '#6D7A73', prob: 20 },
    ],
  },
  {
    id: 'epl-top4',
    leagueId: 'epl',
    kind: 'futures',
    category: 'Top 4 Finish',
    title: 'Premier League Top 4 Finish',
    subtitle: 'Qualifies for UEFA Champions League',
    volumeContracts: 928300,
    tradersLabel: '4.1K',
    closesLabel: 'May 2027',
    outcomes: [
      { id: 'et4-che', label: 'Chelsea', logoSrc: CLUB_LOGOS.chelsea.src, fallbackCode: 'CHE', color: '#034694', prob: 66, delta: 3 },
      { id: 'et4-mci', label: 'Manchester City', logoSrc: CLUB_LOGOS.mancity.src, fallbackCode: 'MCI', color: '#6CABDD', prob: 74, delta: -1 },
      { id: 'et4-tot', label: 'Tottenham', logoSrc: CLUB_LOGOS.tot.src, fallbackCode: 'TOT', color: '#132257', prob: 31, delta: -2 },
    ],
  },
  {
    id: 'epl-golden-boot',
    leagueId: 'epl',
    kind: 'futures',
    category: 'Player Futures',
    title: 'Premier League Golden Boot',
    subtitle: 'Top scorer of the EPL season',
    volumeContracts: 418600,
    tradersLabel: '2.1K',
    closesLabel: 'May 2027',
    outcomes: [
      { id: 'egb-mci', label: 'Erling Haaland', subtitle: 'Man City', logoSrc: CLUB_LOGOS.mancity.src, fallbackCode: 'MCI', color: '#6CABDD', prob: 48 },
      { id: 'egb-liv', label: 'Mohamed Salah', subtitle: 'Liverpool', logoSrc: CLUB_LOGOS.liverpool.src, fallbackCode: 'LIV', color: '#C8102E', prob: 34 },
      { id: 'egb-che', label: 'Cole Palmer', subtitle: 'Chelsea', logoSrc: CLUB_LOGOS.chelsea.src, fallbackCode: 'CHE', color: '#034694', prob: 12 },
    ],
  },

  // CHAMPIONS LEAGUE (UCL)
  {
    id: 'ucl-winner',
    leagueId: 'ucl',
    kind: 'futures',
    category: 'Championship',
    title: 'Champions League Winner',
    subtitle: 'Official UEFA Champions League 2026–27 winner',
    volumeContracts: 8378467,
    tradersLabel: '24.5K',
    closesLabel: 'May 2027',
    outcomes: [
      { id: 'ucl-bar', label: 'Barcelona', logoSrc: CLUB_LOGOS.barca.src, fallbackCode: 'FCB', color: '#A50044', prob: 22, delta: 2 },
      { id: 'ucl-rma', label: 'Real Madrid', logoSrc: CLUB_LOGOS.realmadrid.src, fallbackCode: 'RMA', color: '#00529F', prob: 22, delta: 1 },
      { id: 'ucl-liv', label: 'Liverpool', logoSrc: CLUB_LOGOS.liverpool.src, fallbackCode: 'LIV', color: '#C8102E', prob: 19, delta: 3 },
      { id: 'ucl-ars', label: 'Arsenal', logoSrc: CLUB_LOGOS.arsenal.src, fallbackCode: 'ARS', color: '#EF0107', prob: 15, delta: 0 },
      { id: 'ucl-bay', label: 'Bayern Munich', logoSrc: CLUB_LOGOS.bayern.src, fallbackCode: 'FCB', color: '#DC052D', prob: 11, delta: -1 },
      { id: 'ucl-psg', label: 'PSG', logoSrc: CLUB_LOGOS.psg.src, fallbackCode: 'PSG', color: '#004170', prob: 9, delta: 1 },
    ],
  },
  {
    id: 'ucl-semis',
    leagueId: 'ucl',
    kind: 'futures',
    category: 'Knockouts',
    title: 'To Reach the Champions League Semifinals',
    subtitle: 'Clubs advancing to the Final Four',
    volumeContracts: 615400,
    tradersLabel: '2.9K',
    closesLabel: 'Apr 2027',
    outcomes: [
      { id: 'ucls-rma', label: 'Real Madrid', logoSrc: CLUB_LOGOS.realmadrid.src, fallbackCode: 'RMA', color: '#00529F', prob: 59 },
      { id: 'ucls-int', label: 'Inter Milan', logoSrc: CLUB_LOGOS.inter.src, fallbackCode: 'INT', color: '#010E80', prob: 46 },
      { id: 'ucls-psg', label: 'PSG', logoSrc: CLUB_LOGOS.psg.src, fallbackCode: 'PSG', color: '#004170', prob: 38 },
    ],
  },

  // LA LIGA
  {
    id: 'll-champ',
    leagueId: 'laliga',
    kind: 'futures',
    category: 'Championship',
    title: 'La Liga Champion 2026–27',
    subtitle: 'Official Spanish Primera División title',
    volumeContracts: 1945200,
    tradersLabel: '7.4K',
    closesLabel: 'May 2027',
    outcomes: [
      { id: 'll-rma', label: 'Real Madrid', logoSrc: CLUB_LOGOS.realmadrid.src, fallbackCode: 'RMA', color: '#00529F', prob: 54 },
      { id: 'll-bar', label: 'Barcelona', logoSrc: CLUB_LOGOS.barca.src, fallbackCode: 'FCB', color: '#A50044', prob: 39 },
    ],
  },

  // SERIE A
  {
    id: 'sa-champ',
    leagueId: 'seriea',
    kind: 'futures',
    category: 'Championship',
    title: 'Serie A Scudetto Winner',
    subtitle: 'Official Italian Serie A title',
    volumeContracts: 1120300,
    tradersLabel: '4.8K',
    closesLabel: 'May 2027',
    outcomes: [
      { id: 'sa-int', label: 'Inter Milan', logoSrc: CLUB_LOGOS.inter.src, fallbackCode: 'INT', color: '#010E80', prob: 58 },
      { id: 'sa-juv', label: 'Juventus', logoSrc: CLUB_LOGOS.juve.src, fallbackCode: 'JUV', color: '#111111', prob: 24 },
    ],
  },

  // CYCLING (Tour du Rwanda — FERWACY)
  {
    id: 'cyc-tdr',
    leagueId: 'cycling',
    kind: 'futures',
    category: 'General Classification',
    title: 'Tour du Rwanda 2027 Overall Winner',
    subtitle: 'Yellow Jersey after final Kigali stage',
    volumeContracts: 84200,
    tradersLabel: '620',
    closesLabel: 'Feb 2027',
    outcomes: [
      { id: 'cyc-rw', label: 'Rwandan rider wins GC', logoSrc: '/assets/sports/leagues/ferwacy.jpg', logoPad: true, fallbackCode: 'RWA', color: '#00875F', prob: 28, delta: 3 },
      { id: 'cyc-int', label: 'International team rider', fallbackCode: 'INT', color: '#1763D6', prob: 73, delta: -3 },
    ],
  },

  // NFL
  {
    id: 'nfl-car-pit',
    leagueId: 'nfl',
    kind: 'game',
    category: 'Game',
    title: 'CAR Panthers vs PIT Steelers',
    subtitle: 'NFL Regular Season',
    volumeContracts: 5450821,
    tradersLabel: '19.2K',
    closesLabel: 'Today',
    outcomes: [
      { id: 'ncp-car', label: 'CAR Panthers', logoSrc: CLUB_LOGOS.nfl_car.src, fallbackCode: 'CAR', color: '#0085CA', prob: 63 },
      { id: 'ncp-pit', label: 'PIT Steelers', logoSrc: CLUB_LOGOS.nfl_pit.src, fallbackCode: 'PIT', color: '#FFB612', prob: 38 },
    ],
  },
  {
    id: 'nfl-ne-nyj',
    leagueId: 'nfl',
    kind: 'game',
    category: 'Game',
    title: 'NE Patriots vs NY Jets',
    subtitle: 'NFL Regular Season',
    volumeContracts: 2180400,
    tradersLabel: '8.1K',
    closesLabel: 'Today',
    outcomes: [
      { id: 'nnn-ne', label: 'NE Patriots', logoSrc: CLUB_LOGOS.nfl_ne.src, fallbackCode: 'NE', color: '#002244', prob: 45 },
      { id: 'nnn-nyj', label: 'NY Jets', logoSrc: CLUB_LOGOS.nfl_nyj.src, fallbackCode: 'NYJ', color: '#125740', prob: 56 },
    ],
  },

  // UFC
  {
    id: 'ufc-main',
    leagueId: 'ufc',
    kind: 'futures',
    category: 'Main Event',
    title: 'UFC African Title Fight Winner 2027',
    subtitle: 'Preview contract — ready for live fight card API',
    volumeContracts: 310200,
    tradersLabel: '1.8K',
    closesLabel: '2027',
    outcomes: [
      { id: 'ufc-y', label: 'Title stays in Africa', logoSrc: '/assets/sports/leagues/ufc.png', logoPad: true, fallbackCode: 'UFC', color: '#D20A0A', prob: 54 },
      { id: 'ufc-n', label: 'Challenger wins belt', fallbackCode: 'CH', color: '#6D7A73', prob: 47 },
    ],
  },

  // MLB
  {
    id: 'mlb-ws',
    leagueId: 'mlb',
    kind: 'futures',
    category: 'World Series',
    title: 'MLB World Series Winner 2027',
    subtitle: 'Official championship futures preview',
    volumeContracts: 890400,
    tradersLabel: '3.6K',
    closesLabel: 'Nov 2027',
    outcomes: [
      { id: 'mlb-lad', label: 'LA Dodgers', logoSrc: '/assets/sports/leagues/mlb.png', fallbackCode: 'LAD', color: '#005A9C', prob: 26 },
      { id: 'mlb-nyy', label: 'NY Yankees', logoSrc: '/assets/sports/leagues/mlb.png', fallbackCode: 'NYY', color: '#0C2340', prob: 18 },
    ],
  },

  // NHL
  {
    id: 'nhl-cup',
    leagueId: 'nhl',
    kind: 'futures',
    category: 'Stanley Cup',
    title: 'NHL Stanley Cup Winner 2027',
    subtitle: 'Official championship futures preview',
    volumeContracts: 445100,
    tradersLabel: '1.9K',
    closesLabel: 'Jun 2027',
    outcomes: [
      { id: 'nhl-edm', label: 'Edmonton Oilers', logoSrc: '/assets/sports/leagues/nhl.png', fallbackCode: 'EDM', color: '#FF4C00', prob: 19 },
      { id: 'nhl-fla', label: 'Florida Panthers', logoSrc: '/assets/sports/leagues/nhl.png', fallbackCode: 'FLA', color: '#C8102E', prob: 16 },
    ],
  },
];

export function makeLeagueSelection(
  card: LeagueMarketCardData,
  outcome: LeagueMarketOutcome
): NbaTicketSelection {
  return {
    id: `${card.id}:${outcome.id}`,
    kind: card.kind === 'game' ? 'game' : 'market',
    eventTitle: card.title,
    outcomeLabel: outcome.label,
    teamCode: outcome.fallbackCode,
    color: outcome.color,
    logoSrc: outcome.logoSrc,
    logoPad: outcome.logoPad,
    yesProb: outcome.prob,
    subtitle: `${card.category} · ${card.closesLabel}`,
    side: 'yes',
  };
}
