import { NBA_TEAMS } from '../sports/nbaMockData';
import { isNbaGameMarket, isRplMarket } from '../sports/nbaBackendBridge';
import type { Market } from '../types';

export interface EntityLogoMeta {
  src?: string;
  pad?: boolean;
  rounded?: 'full' | 'square';
  code: string;
  color: string;
  isDraw?: boolean;
}

export const CLUB_LOGO_ASSETS: Record<string, { src: string; pad?: boolean; code: string; color: string }> = {
  // Rwanda Premier League clubs
  apr: { src: '/assets/sports/clubs/apr.jpg', pad: true, code: 'APR', color: '#111827' },
  rayon: { src: '/assets/sports/clubs/rayon.png', pad: true, code: 'RAY', color: '#1763D6' },
  al_hilal: { src: '/assets/sports/clubs/al_hilal.svg', pad: false, code: 'HIL', color: '#1E5BFF' },
  gorilla: { src: '/assets/sports/clubs/gorilla.svg', pad: false, code: 'GOR', color: '#0A6E4E' },
  kiyovu: { src: '/assets/sports/clubs/kiyovu.svg', pad: false, code: 'KIY', color: '#007A4D' },
  mukura: { src: '/assets/sports/clubs/mukura.svg', pad: false, code: 'MUK', color: '#18181B' },
  police: { src: '/assets/sports/clubs/police.svg', pad: false, code: 'POL', color: '#0F2A5C' },
  as_kigali: { src: '/assets/sports/clubs/as_kigali.svg', pad: false, code: 'ASK', color: '#0284C7' },
  marine: { src: '/assets/sports/clubs/marine.svg', pad: false, code: 'MAR', color: '#0A2540' },
  musanze: { src: '/assets/sports/clubs/musanze.svg', pad: false, code: 'MUS', color: '#14532D' },
  bugesera: { src: '/assets/sports/clubs/bugesera.svg', pad: false, code: 'BUG', color: '#7F1D1D' },
  etincelles: { src: '/assets/sports/clubs/etincelles.svg', pad: false, code: 'ETI', color: '#B91C1C' },
  al_merrikh: { src: '/assets/sports/clubs/al_merrikh.svg', pad: false, code: 'MER', color: '#991B1B' },
  gasogi: { src: '/assets/sports/clubs/gasogi.svg', pad: false, code: 'GAS', color: '#18181B' },
  amagaju: { src: '/assets/sports/clubs/amagaju.svg', pad: false, code: 'AMA', color: '#6B1D2F' },
  rutsiro: { src: '/assets/sports/clubs/rutsiro.svg', pad: false, code: 'RUT', color: '#0F766E' },
  gicumbi: { src: '/assets/sports/clubs/gicumbi.svg', pad: false, code: 'GIC', color: '#166534' },
  sunrise: { src: '/assets/sports/clubs/sunrise.svg', pad: false, code: 'SUN', color: '#9A3412' },
  etoile: { src: '/assets/sports/clubs/etoile.svg', pad: false, code: 'ETO', color: '#1D4ED8' },
  muhanga: { src: '/assets/sports/clubs/muhanga.svg', pad: false, code: 'MUH', color: '#1E3A8A' },

  // Rwanda basketball & volleyball entities with real logos
  reg_club: { src: '/assets/companies/reg.png', pad: true, code: 'REG', color: '#E03A3E' },
  kepler_club: { src: '/assets/companies/kepler.png', pad: true, code: 'KEP', color: '#1763D6' },

  // International football & NFL clubs
  arsenal: { src: '/assets/sports/clubs/arsenal.png', pad: false, code: 'ARS', color: '#EF0107' },
  mancity: { src: '/assets/sports/clubs/mancity.png', pad: false, code: 'MCI', color: '#6CABDD' },
  liverpool: { src: '/assets/sports/clubs/liverpool.png', pad: false, code: 'LFC', color: '#C8102E' },
  chelsea: { src: '/assets/sports/clubs/chelsea.png', pad: false, code: 'CHE', color: '#034694' },
  manutd: { src: '/assets/sports/clubs/manutd.png', pad: false, code: 'MUN', color: '#DA291C' },
  nfo: { src: '/assets/sports/clubs/nfo.png', pad: false, code: 'NFO', color: '#DD0000' },
  cry: { src: '/assets/sports/clubs/cry.png', pad: false, code: 'CRY', color: '#1B458F' },
  tot: { src: '/assets/sports/clubs/tot.png', pad: false, code: 'TOT', color: '#132257' },
  barca: { src: '/assets/sports/clubs/barca.png', pad: false, code: 'BAR', color: '#A50044' },
  realmadrid: { src: '/assets/sports/clubs/realmadrid.png', pad: false, code: 'RMA', color: '#00529F' },
  psg: { src: '/assets/sports/clubs/psg.png', pad: false, code: 'PSG', color: '#004170' },
  bayern: { src: '/assets/sports/clubs/bayern.png', pad: false, code: 'FCB', color: '#DC052D' },
  inter: { src: '/assets/sports/clubs/inter.png', pad: false, code: 'INT', color: '#010E80' },
  juve: { src: '/assets/sports/clubs/juve.png', pad: false, code: 'JUV', color: '#111111' },
  nfl_ne: { src: '/assets/sports/clubs/nfl_ne.png', pad: false, code: 'NE', color: '#002244' },
  nfl_nyj: { src: '/assets/sports/clubs/nfl_nyj.png', pad: false, code: 'NYJ', color: '#125740' },
  nfl_car: { src: '/assets/sports/clubs/nfl_car.png', pad: false, code: 'CAR', color: '#0085CA' },
  nfl_pit: { src: '/assets/sports/clubs/nfl_pit.png', pad: false, code: 'PIT', color: '#FFB612' },
  nfl_cle: { src: '/assets/sports/clubs/nfl_cle.png', pad: false, code: 'CLE', color: '#311D00' },
  nfl_bal: { src: '/assets/sports/clubs/nfl_bal.png', pad: false, code: 'BAL', color: '#241773' },
};

export const DRAW_LOGO_META: EntityLogoMeta = {
  src: '/assets/sports/draw.svg',
  pad: false,
  rounded: 'full',
  code: 'DRW',
  color: '#475569',
  isDraw: true,
};

export function isDrawOutcome(label?: string | null, outcomeKey?: string | null): boolean {
  if ((outcomeKey || '').trim().toLowerCase() === 'draw') return true;
  const lower = (label || '').trim().toLowerCase();
  return lower === 'draw' || lower === 'tie' || lower === 'kunganya' || lower === 'match nul';
}

export function makeClubCode(name: string): string {
  const cleaned = name
    .replace(/\b(FC|SC|AS|BBC|WVC|VC|AC|CF|RC|OF|THE)\b/gi, '')
    .replace(/[^A-Za-z0-9 ]/g, ' ')
    .trim();
  const words = cleaned.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0].slice(0, 2)}${words[1].slice(0, 1)}`.toUpperCase();
  }
  return (words[0] ?? name).slice(0, 3).toUpperCase();
}

export function matchKnownClubLogo(name: string): EntityLogoMeta | null {
  const lower = (name || '').toLowerCase();
  if (!lower.trim()) return null;
  if (isDrawOutcome(lower)) return DRAW_LOGO_META;

  // Rwanda Premier League
  if (/\bapr\b/.test(lower) || lower.includes('apr fc') || lower.includes('apr bbc') || lower.includes('apr vc')) {
    return { ...CLUB_LOGO_ASSETS.apr, rounded: 'full' };
  }
  if (lower.includes('rayon')) return { ...CLUB_LOGO_ASSETS.rayon, rounded: 'full' };
  if (lower.includes('al hilal') || lower.includes('al-hilal')) return { ...CLUB_LOGO_ASSETS.al_hilal, rounded: 'full' };
  if (lower.includes('gorilla')) return { ...CLUB_LOGO_ASSETS.gorilla, rounded: 'full' };
  if (lower.includes('kiyovu')) return { ...CLUB_LOGO_ASSETS.kiyovu, rounded: 'full' };
  if (lower.includes('mukura')) return { ...CLUB_LOGO_ASSETS.mukura, rounded: 'full' };
  if (lower.includes('police')) return { ...CLUB_LOGO_ASSETS.police, rounded: 'full' };
  if (lower.includes('as kigali') || lower.includes('kigali fc')) return { ...CLUB_LOGO_ASSETS.as_kigali, rounded: 'full' };
  if (lower.includes('marine')) return { ...CLUB_LOGO_ASSETS.marine, rounded: 'full' };
  if (lower.includes('musanze')) return { ...CLUB_LOGO_ASSETS.musanze, rounded: 'full' };
  if (lower.includes('bugesera')) return { ...CLUB_LOGO_ASSETS.bugesera, rounded: 'full' };
  if (lower.includes('etincelles')) return { ...CLUB_LOGO_ASSETS.etincelles, rounded: 'full' };
  if (lower.includes('al merrikh') || lower.includes('al-merrikh')) return { ...CLUB_LOGO_ASSETS.al_merrikh, rounded: 'full' };
  if (lower.includes('gasogi')) return { ...CLUB_LOGO_ASSETS.gasogi, rounded: 'full' };
  if (lower.includes('amagaju')) return { ...CLUB_LOGO_ASSETS.amagaju, rounded: 'full' };
  if (lower.includes('rutsiro')) return { ...CLUB_LOGO_ASSETS.rutsiro, rounded: 'full' };
  if (lower.includes('gicumbi')) return { ...CLUB_LOGO_ASSETS.gicumbi, rounded: 'full' };
  if (lower.includes('sunrise')) return { ...CLUB_LOGO_ASSETS.sunrise, rounded: 'full' };
  if (lower.includes('etoile')) return { ...CLUB_LOGO_ASSETS.etoile, rounded: 'full' };
  if (lower.includes('muhanga')) return { ...CLUB_LOGO_ASSETS.muhanga, rounded: 'full' };

  // Rwanda basketball/volleyball clubs with company badges
  if (lower.includes('reg bbc') || lower.includes('reg vc')) return { ...CLUB_LOGO_ASSETS.reg_club, rounded: 'full' };
  if (lower.includes('kepler vc')) return { ...CLUB_LOGO_ASSETS.kepler_club, rounded: 'full' };

  // Global clubs
  if (lower.includes('arsenal')) return { ...CLUB_LOGO_ASSETS.arsenal, rounded: 'full' };
  if (lower.includes('liverpool')) return { ...CLUB_LOGO_ASSETS.liverpool, rounded: 'full' };
  if (lower.includes('chelsea')) return { ...CLUB_LOGO_ASSETS.chelsea, rounded: 'full' };
  if (lower.includes('man city') || lower.includes('manchester city')) return { ...CLUB_LOGO_ASSETS.mancity, rounded: 'full' };
  if (lower.includes('man utd') || lower.includes('manchester united')) return { ...CLUB_LOGO_ASSETS.manutd, rounded: 'full' };
  if (lower.includes('barcelona')) return { ...CLUB_LOGO_ASSETS.barca, rounded: 'full' };
  if (lower.includes('real madrid')) return { ...CLUB_LOGO_ASSETS.realmadrid, rounded: 'full' };
  if (lower.includes('bayern')) return { ...CLUB_LOGO_ASSETS.bayern, rounded: 'full' };
  if (lower.includes('psg') || lower.includes('paris saint')) return { ...CLUB_LOGO_ASSETS.psg, rounded: 'full' };
  if (lower.includes('inter milan')) return { ...CLUB_LOGO_ASSETS.inter, rounded: 'full' };
  if (lower.includes('juventus')) return { ...CLUB_LOGO_ASSETS.juve, rounded: 'full' };
  if (lower.includes('tottenham') || lower.includes('spurs')) return { ...CLUB_LOGO_ASSETS.tot, rounded: 'full' };
  if (lower.includes('crystal palace')) return { ...CLUB_LOGO_ASSETS.cry, rounded: 'full' };
  if (lower.includes('nottingham forest')) return { ...CLUB_LOGO_ASSETS.nfo, rounded: 'full' };

  return null;
}

export function getClubLogoMeta(name: string): EntityLogoMeta {
  const matched = matchKnownClubLogo(name);
  if (matched) return matched;
  const code = makeClubCode(name);
  const palette = ['#00875F', '#1D4ED8', '#B45309', '#7C3AED', '#DC2626', '#0E7490'];
  let hash = 0;
  for (let i = 0; i < name.length; i++) hash = (hash * 31 + name.charCodeAt(i)) % palette.length;
  return { code, color: palette[Math.abs(hash) % palette.length], rounded: 'full' };
}

export function matchNbaTeamFromText(text: string): EntityLogoMeta | null {
  const lower = (text || '').toLowerCase().trim();
  if (!lower) return null;
  for (const team of Object.values(NBA_TEAMS)) {
    const cityLower = team.city.toLowerCase();
    const nameLower = team.name.toLowerCase();
    const shortLower = team.shortName.toLowerCase();
    const codeRegex = new RegExp(`\\b${team.code.toLowerCase()}\\b`);
    if (
      lower.includes(`${cityLower} ${nameLower}`) ||
      lower.includes(shortLower) ||
      lower.includes(nameLower) ||
      codeRegex.test(lower)
    ) {
      return {
        src: `/assets/sports/nba/${team.code}.png`,
        pad: false,
        rounded: 'full',
        code: team.code,
        color: team.primaryColor,
      };
    }
  }
  return null;
}

export function matchCompanyOrInstitutionLogo(text: string): EntityLogoMeta | null {
  const lower = (text || '').toLowerCase();
  if (!lower.trim()) return null;

  // Specific companies first (before stock exchange / regulator sources)
  if (lower.includes('bk group') || /\bbok\b/.test(lower) || lower.includes('bank of kigali')) {
    return { src: '/assets/companies/bk.ico', pad: true, rounded: 'square', code: 'BOK', color: '#00529B' };
  }
  if (lower.includes('bralirwa')) return { src: '/assets/companies/bralirwa.png', pad: true, rounded: 'square', code: 'BRL', color: '#007A33' };
  if (lower.includes('cimerwa')) return { src: '/assets/companies/cimerwa.png', pad: true, rounded: 'square', code: 'CIM', color: '#D97706' };
  if (lower.includes('i&m') || lower.includes('imbank')) return { src: '/assets/companies/imbank.png', pad: true, rounded: 'square', code: 'IM', color: '#1E3A8A' };
  if (/\bkcb\b/.test(lower)) return { src: '/assets/companies/kcb.png', pad: true, rounded: 'square', code: 'KCB', color: '#008751' };
  if (lower.includes('access bank')) return { src: '/assets/companies/access.png', pad: true, rounded: 'square', code: 'ACC', color: '#003B71' };
  if (/\bmtn\b/.test(lower) || lower.includes('mtn rwanda')) return { src: '/assets/companies/mtn.png', pad: true, rounded: 'square', code: 'MTN', color: '#FFCB05' };
  if (lower.includes('airtel')) return { src: '/assets/companies/airtel.png', pad: true, rounded: 'square', code: 'AIR', color: '#E40000' };
  if (lower.includes('rwandair')) return { src: '/assets/companies/rwandair.png', pad: true, rounded: 'square', code: 'RWA', color: '#00A3E0' };
  if (lower.includes('irembo')) return { src: '/assets/companies/irembo.png', pad: true, rounded: 'square', code: 'IRM', color: '#0066CC' };
  if (lower.includes('inyange')) return { src: '/assets/companies/inyange.png', pad: true, rounded: 'square', code: 'INY', color: '#166534' };
  if (lower.includes('skol')) return { src: '/assets/companies/skol.png', pad: true, rounded: 'square', code: 'SKL', color: '#B45309' };
  if (lower.includes('zipline')) return { src: '/assets/companies/zipline.png', pad: true, rounded: 'square', code: 'ZIP', color: '#DC2626' };
  if (lower.includes('volkswagen')) return { src: '/assets/companies/volkswagen.png', pad: true, rounded: 'square', code: 'VW', color: '#001E50' };
  if (lower.includes('norrsken')) return { src: '/assets/companies/norrsken.png', pad: true, rounded: 'square', code: 'NRK', color: '#111827' };
  if (/\balu\b/.test(lower) || lower.includes('african leadership')) return { src: '/assets/companies/alu.png', pad: true, rounded: 'square', code: 'ALU', color: '#1D4ED8' };
  if (/\bcmu\b/.test(lower) || lower.includes('carnegie mellon')) return { src: '/assets/companies/cmu.png', pad: true, rounded: 'square', code: 'CMU', color: '#991B1B' };
  if (lower.includes('kepler')) return { src: '/assets/companies/kepler.png', pad: true, rounded: 'square', code: 'KEP', color: '#1763D6' };
  if (lower.includes('university of rwanda')) return { src: '/assets/companies/ur.png', pad: true, rounded: 'square', code: 'UR', color: '#0F4C81' };
  if (/\breg\b/.test(lower) || lower.includes('rwanda energy')) return { src: '/assets/companies/reg.png', pad: true, rounded: 'square', code: 'REG', color: '#15803D' };
  if (/\brura\b/.test(lower)) return { src: '/assets/companies/rura.png', pad: true, rounded: 'square', code: 'RUR', color: '#0F766E' };

  // Public institutions & macro data publishers
  if (/\bnisr\b/.test(lower) || lower.includes('consumer price index') || lower.includes('urban cpi')) {
    return { src: '/assets/companies/nisr.svg', pad: false, rounded: 'square', code: 'NISR', color: '#0F4C81' };
  }
  if (/\bbnr\b/.test(lower) || lower.includes('national bank') || lower.includes('central bank rate') || lower.includes('t-bill') || lower.includes('treasury bill')) {
    return { src: '/assets/companies/bnr.png', pad: true, rounded: 'square', code: 'BNR', color: '#00875F' };
  }
  if (lower.includes('meteo')) {
    return { src: '/assets/companies/meteo.png', pad: true, rounded: 'square', code: 'WX', color: '#0284C7' };
  }
  if (/\brse\b/.test(lower) || lower.includes('stock exchange')) {
    return { src: '/assets/companies/rse.png', pad: true, rounded: 'square', code: 'RSE', color: '#00875F' };
  }
  if (/\brdb\b/.test(lower) || lower.includes('development board')) {
    return { src: '/assets/companies/rdb.png', pad: true, rounded: 'square', code: 'RDB', color: '#00875F' };
  }

  return null;
}

export function matchLeagueLogo(text: string): EntityLogoMeta | null {
  const lower = (text || '').toLowerCase();
  if (!lower.trim()) return null;
  if (/\bnba\b/.test(lower)) return { src: '/assets/sports/leagues/nba.png', pad: true, rounded: 'square', code: 'NBA', color: '#1D428A' };
  if (lower.includes('rpl') || lower.includes('rwanda premier league')) {
    return { src: '/assets/sports/leagues/rpl.png', pad: true, rounded: 'square', code: 'RPL', color: '#00875F' };
  }
  if (lower.includes('ferwafa')) {
    return { src: '/assets/sports/leagues/ferwafa.jpg', pad: true, rounded: 'square', code: 'FER', color: '#00875F' };
  }
  if (lower.includes('ferwaba') || lower.includes('bk pro')) {
    return { src: '/assets/sports/leagues/ferwaba.png', pad: true, rounded: 'square', code: 'BK', color: '#0056A6' };
  }
  if (/\bbal\b/.test(lower) || lower.includes('basketball africa league')) {
    return { src: '/assets/sports/leagues/bal.png', pad: false, rounded: 'square', code: 'BAL', color: '#007A33' };
  }
  if (lower.includes('frvb') || lower.includes('volleyball')) {
    return { src: '/assets/sports/leagues/frvb.jpg', pad: true, rounded: 'square', code: 'FRVB', color: '#1763D6' };
  }
  if (lower.includes('ferwacy') || lower.includes('tour du rwanda') || lower.includes('cycling')) {
    return { src: '/assets/sports/leagues/ferwacy.jpg', pad: true, rounded: 'square', code: 'CYC', color: '#00875F' };
  }
  if (/\bepl\b/.test(lower) || lower.includes('english premier league')) {
    return { src: '/assets/sports/leagues/epl.png', pad: true, rounded: 'square', code: 'EPL', color: '#3D195B' };
  }
  if (/\bucl\b/.test(lower) || lower.includes('champions league')) {
    return { src: '/assets/sports/leagues/ucl.png', pad: true, rounded: 'square', code: 'UCL', color: '#0E1E5B' };
  }
  if (lower.includes('la liga')) return { src: '/assets/sports/leagues/laliga.png', pad: true, rounded: 'square', code: 'LL', color: '#FF4B44' };
  if (lower.includes('serie a')) return { src: '/assets/sports/leagues/seriea.png', pad: true, rounded: 'square', code: 'SA', color: '#024494' };
  if (/\bnfl\b/.test(lower)) return { src: '/assets/sports/leagues/nfl.png', pad: false, rounded: 'square', code: 'NFL', color: '#013369' };
  if (/\bufc\b/.test(lower)) return { src: '/assets/sports/leagues/ufc.png', pad: true, rounded: 'square', code: 'UFC', color: '#D20A0A' };
  if (/\bmlb\b/.test(lower)) return { src: '/assets/sports/leagues/mlb.png', pad: false, rounded: 'square', code: 'MLB', color: '#041E42' };
  if (/\bnhl\b/.test(lower)) return { src: '/assets/sports/leagues/nhl.png', pad: false, rounded: 'square', code: 'NHL', color: '#111111' };
  return null;
}

export function matchCultureLogo(text: string, metadata?: Record<string, unknown>): EntityLogoMeta | null {
  const lower = (text || '').toLowerCase();
  const topic = typeof metadata?.topic === 'string' ? metadata.topic.toLowerCase() : '';
  const subtopic = typeof metadata?.subtopic === 'string' ? metadata.subtopic.toLowerCase() : '';
  const combined = `${topic} ${subtopic} ${lower}`;

  if (
    combined.includes('oscar') ||
    combined.includes('academy award') ||
    combined.includes('grammy') ||
    combined.includes('bafta') ||
    combined.includes('golden globe') ||
    combined.includes('emmy') ||
    combined.includes('critics choice') ||
    combined.includes('eurovision') ||
    topic === 'awards'
  ) {
    return { src: '/assets/culture/oscars.svg', pad: false, rounded: 'square', code: 'AWD', color: '#B45309' };
  }
  if (
    combined.includes('rotten tomatoes') ||
    combined.includes('tomatometer') ||
    subtopic === 'rotten-tomatoes'
  ) {
    return { src: '/assets/culture/rotten_tomatoes.svg', pad: false, rounded: 'square', code: 'RT', color: '#DC2626' };
  }
  if (
    combined.includes('kigali film') ||
    combined.includes('rwandan artist') ||
    combined.includes('rwanda culture') ||
    combined.includes('iwacu') ||
    combined.includes('kigali arts') ||
    combined.includes('rwa.culture') ||
    topic === 'art'
  ) {
    return { src: '/assets/culture/rwandan_culture.svg', pad: false, rounded: 'square', code: 'ART', color: '#00875F' };
  }
  if (
    combined.includes('gta') ||
    combined.includes('video game') ||
    combined.includes('gaming') ||
    combined.includes('playstation') ||
    combined.includes('nintendo') ||
    combined.includes('esports') ||
    topic === 'video-games'
  ) {
    return { src: '/assets/culture/gaming.svg', pad: false, rounded: 'square', code: 'GAM', color: '#6D28D9' };
  }
  if (
    combined.includes('youtube') ||
    combined.includes('spotify') ||
    combined.includes('burna boy') ||
    combined.includes('billboard') ||
    combined.includes('album') ||
    combined.includes('concert') ||
    combined.includes('music') ||
    topic === 'music'
  ) {
    return { src: '/assets/culture/music_charts.svg', pad: false, rounded: 'square', code: 'MUS', color: '#0EA5E9' };
  }
  if (
    combined.includes('person of the year') ||
    combined.includes('time') ||
    combined.includes('people') ||
    topic === 'people'
  ) {
    return { src: '/assets/culture/people.svg', pad: false, rounded: 'square', code: 'PPL', color: '#BE123C' };
  }
  if (
    combined.includes('tv series') ||
    combined.includes('television') ||
    combined.includes('season') ||
    combined.includes('netflix series') ||
    combined.includes('streaming series') ||
    topic === 'television'
  ) {
    return { src: '/assets/culture/television.svg', pad: false, rounded: 'square', code: 'TV', color: '#4F46E5' };
  }
  if (
    combined.includes('movie') ||
    combined.includes('box office') ||
    combined.includes('streaming movie') ||
    combined.includes('film') ||
    topic === 'movies' ||
    subtopic === 'movie-charts'
  ) {
    return { src: '/assets/culture/movie_charts.svg', pad: false, rounded: 'square', code: 'MOV', color: '#1D4ED8' };
  }
  return null;
}

/**
 * Extracts the primary subject team name from markets phrased like
 * "Will Gorilla FC defeat Al Hilal SC?" before matching opponent names.
 */
function extractSubjectTeamText(m: Market, overrideLabel?: string): string {
  if (overrideLabel && overrideLabel.trim()) return overrideLabel.trim();
  const explicit = (m.shortLabel?.en || m.yesLabel?.en || '').trim();
  if (explicit) return explicit;
  const title = (m.title.en || '').trim();
  const defeatMatch = title.match(/^Will\s+(.+?)\s+(?:defeat|beat|win\s+the)\b/i);
  if (defeatMatch?.[1]) return defeatMatch[1].trim();
  return title;
}

function hasSportsContext(m: Market, subjectText = ''): boolean {
  if (m.category === 'Sports' || Boolean(m.game) || m.eventKind === 'fixture') {
    return true;
  }
  const combined = `${subjectText} ${m.title.en} ${m.eventTitle?.en ?? ''} ${m.source}`;
  return /\b(fc|sc|bbc|wvc|vc|premier league|champions league|nba|nfl|la liga|serie a|ferwafa|ferwaba|frvb|ferwacy)\b/i.test(
    combined
  );
}

/**
 * Resolves the specific OUTCOME / TICKET-LEVEL logo for BetTicket & outcome rows:
 * - Draw / Tie -> dedicated Tie icon
 * - NBA game/team -> NBA team badge (or NBA league icon)
 * - RPL / sports club outcome -> winning/selected club crest (NOT opponent's!)
 * - Company / financial / weather / macro outcome -> actual company/institution logo
 * - Sports league fallback -> league crest (RPL / FERWAFA / etc.)
 * - Null -> caller falls back cleanly to <CategoryIcon />
 */
export function getTicketOutcomeLogo(
  m: Market,
  outcomeLabelOverride?: string
): EntityLogoMeta | null {
  const okey = (m.outcomeKey || '').trim().toLowerCase();
  const subjectText = extractSubjectTeamText(m, outcomeLabelOverride);
  const sportsContext = hasSportsContext(m, subjectText);

  if (isDrawOutcome(subjectText, okey)) {
    return DRAW_LOGO_META;
  }

  if (isNbaGameMarket(m)) {
    const teamText =
      okey === 'away' || okey === 'away_win'
        ? (m.game?.awayTeamName || m.noLabel?.en || subjectText)
        : (m.game?.homeTeamName || m.yesLabel?.en || subjectText);
    return (
      matchNbaTeamFromText(teamText) ??
      matchNbaTeamFromText(m.title.en) ??
      { src: '/assets/sports/leagues/nba.png', pad: true, rounded: 'square', code: 'NBA', color: '#1D428A' }
    );
  }

  // Sports fixture with structured home/away metadata
  if (m.game && (okey === 'home' || okey === 'home_win' || okey === 'away' || okey === 'away_win')) {
    const targetName = okey.startsWith('away') ? m.game.awayTeamName : m.game.homeTeamName;
    if (targetName) {
      return getClubLogoMeta(targetName);
    }
  }

  // Subject-first club match (handles "Will Gorilla FC defeat Al Hilal SC?" accurately)
  if (sportsContext) {
    const subjectClub = matchKnownClubLogo(subjectText);
    if (subjectClub) return subjectClub;

    // If sports fixture row without matched SVG/PNG, still produce deterministic club crest initials if team-like
    if (
      m.game &&
      !subjectText.toLowerCase().includes('another club') &&
      !subjectText.toLowerCase().includes('league')
    ) {
      return getClubLogoMeta(subjectText);
    }
  }

  // Specific company / institution match: check subject + title BEFORE source
  const titleCompany = matchCompanyOrInstitutionLogo(`${subjectText} ${m.title.en}`);
  if (titleCompany) return titleCompany;

  const sourceCompany = matchCompanyOrInstitutionLogo(m.source);
  if (sourceCompany) return sourceCompany;

  // League fallback (e.g. "Will another club win the Rwanda Premier League?")
  if (sportsContext) {
    const leagueLogo = matchLeagueLogo(`${subjectText} ${m.title.en} ${m.source}`);
    if (leagueLogo) return leagueLogo;

    if (isRplMarket(m)) {
      return { src: '/assets/sports/leagues/rpl.png', pad: true, rounded: 'square', code: 'RPL', color: '#00875F' };
    }
  }

  if (m.category === 'Culture' || m.seriesCode?.includes('CULTURE')) {
    const cultureLogo = matchCultureLogo(
      `${subjectText} ${m.eventTitle?.en ?? ''} ${m.title.en} ${m.source} ${m.seriesCode ?? ''}`,
      { ...(m.eventMetadata ?? {}), ...(m.metadata ?? {}) }
    );
    if (cultureLogo) return cultureLogo;
  }

  return null;
}

/**
 * Resolves the EVENT / CARD-LEVEL logo for MarketCard, FeaturedCarousel, and MarketDetailView page header.
 * For head-to-head fixtures (NBA / RPL matchday), uses the league logo at the header level (Kalshi style).
 */
export function getMarketEntityLogo(m: Market): EntityLogoMeta | null {
  const sportsContext = hasSportsContext(m);

  if (isNbaGameMarket(m)) {
    return { src: '/assets/sports/leagues/nba.png', pad: true, rounded: 'square', code: 'NBA', color: '#1D428A' };
  }
  if (sportsContext && (m.game || m.eventKind === 'fixture' || /\bvs\b/i.test(m.eventTitle?.en ?? m.title.en))) {
    if (isRplMarket(m)) {
      return { src: '/assets/sports/leagues/rpl.png', pad: true, rounded: 'square', code: 'RPL', color: '#00875F' };
    }
    const fixtureLeague = matchLeagueLogo(`${m.source} ${m.eventTitle?.en ?? ''} ${m.title.en}`);
    if (fixtureLeague) return fixtureLeague;
  }

  // Futures or single club markets (e.g. "Will APR FC win the RPL?")
  if (sportsContext) {
    const subjectText = extractSubjectTeamText(m);
    const subjectClub = matchKnownClubLogo(subjectText);
    if (subjectClub) return subjectClub;

    const titleClub = matchKnownClubLogo(m.title.en);
    if (titleClub) return titleClub;
  }

  const titleCompany = matchCompanyOrInstitutionLogo(`${m.shortLabel?.en ?? ''} ${m.title.en}`);
  if (titleCompany) return titleCompany;

  const sourceCompany = matchCompanyOrInstitutionLogo(m.source);
  if (sourceCompany) return sourceCompany;

  if (sportsContext) {
    const leagueLogo = matchLeagueLogo(`${m.title.en} ${m.source}`);
    if (leagueLogo) return leagueLogo;
  }

  if (m.category === 'Culture' || m.seriesCode?.includes('CULTURE')) {
    const cultureLogo = matchCultureLogo(
      `${m.eventTitle?.en ?? ''} ${m.title.en} ${m.source} ${m.seriesCode ?? ''}`,
      { ...(m.eventMetadata ?? {}), ...(m.metadata ?? {}) }
    );
    if (cultureLogo) return cultureLogo;
  }

  return null;
}
