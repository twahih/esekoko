import type { SocialGifItem } from './socialTypes';

interface LocalGifSpec {
  id: string;
  title: string;
  tags: string[];
  bg: string;
  accent: string;
  label: string;
  sub: string;
}

const LOCAL_GIF_SPECS: LocalGifSpec[] = [
  {
    id: 'local-bullish',
    title: 'Bullish Run',
    tags: ['bullish', 'up', 'green', 'yes', 'win', 'pump', 'market', 'trade'],
    bg: '#08291E',
    accent: '#2EE6A6',
    label: 'YES ↑',
    sub: 'ALL IN',
  },
  {
    id: 'local-bearish',
    title: 'Bearish Drop',
    tags: ['bearish', 'down', 'red', 'no', 'fade', 'drop', 'sell', 'short'],
    bg: '#3A1216',
    accent: '#F87171',
    label: 'NO ↓',
    sub: 'FADING IT',
  },
  {
    id: 'local-letsgo',
    title: "Let's Go!",
    tags: ['lets go', 'hype', 'fire', 'lit', 'gg', 'win', 'goal', 'nba', 'sports'],
    bg: '#0E2438',
    accent: '#6FA8FF',
    label: "LET'S GO",
    sub: 'GAME ON',
  },
  {
    id: 'local-clutch',
    title: 'Clutch Moment',
    tags: ['clutch', 'buzzer', 'nba', 'basketball', 'late', 'overtime', 'close'],
    bg: '#2B1F0A',
    accent: '#F0A342',
    label: 'CLUTCH',
    sub: 'BUZZER BEATER',
  },
  {
    id: 'local-popcorn',
    title: 'Watching Closely',
    tags: ['popcorn', 'watching', 'wait', 'hold', 'live', 'drama', 'news'],
    bg: '#1A2226',
    accent: '#E5F0EC',
    label: 'WATCHING',
    sub: 'EYES ON IT',
  },
  {
    id: 'local-smooth',
    title: 'Smooth Sailing',
    tags: ['smooth', 'coasting', 'easy', 'lock', 'cruise', 'wave', 'chill'],
    bg: '#0A2A2E',
    accent: '#2EE6A6',
    label: 'SMOOTH',
    sub: 'COASTING',
  },
  {
    id: 'local-sweating',
    title: 'Sweating It',
    tags: ['sweat', 'nervous', 'close', 'stress', 'help', 'overtime', 'risk'],
    bg: '#2E1A12',
    accent: '#FB923C',
    label: 'SWEATING',
    sub: 'SO CLOSE',
  },
  {
    id: 'local-gg',
    title: 'GG Respect',
    tags: ['gg', 'kool', 'cool', 'nice', 'respect', 'good', 'deal', 'win'],
    bg: '#132920',
    accent: '#2EE6A6',
    label: 'GG',
    sub: 'NICE CALL',
  },
  {
    id: 'local-bang',
    title: 'BANG! Hit It',
    tags: ['bang', 'hit', 'combo', 'parlay', 'boom', 'win', 'cash', 'payout'],
    bg: '#062C22',
    accent: '#2EE6A6',
    label: 'BANG!',
    sub: 'COMBO CASHED',
  },
  {
    id: 'local-moon',
    title: 'To The Moon',
    tags: ['moon', 'rocket', 'pump', 'high', 'rally', 'breakout'],
    bg: '#102033',
    accent: '#60A5FA',
    label: 'MOON',
    sub: 'BREAKOUT',
  },
  {
    id: 'local-hailmary',
    title: 'Hail Mary',
    tags: ['hailmary', 'longshot', 'underdog', 'sports', 'nfl', 'nba', 'crazy'],
    bg: '#241835',
    accent: '#C084FC',
    label: 'HAIL MARY',
    sub: 'LONG SHOT',
  },
  {
    id: 'local-hold',
    title: 'Diamond Hands',
    tags: ['hold', 'diamond', 'conviction', 'patient', 'stay'],
    bg: '#0E262B',
    accent: '#38BDF8',
    label: 'HOLDING',
    sub: 'CONVICTION',
  },
];

export const ALLOWED_GIF_HOSTS = [
  'media.giphy.com',
  'i.giphy.com',
  'media0.giphy.com',
  'media1.giphy.com',
  'media2.giphy.com',
  'media3.giphy.com',
  'media4.giphy.com',
  'media.tenor.com',
  'c.tenor.com',
  'static.klipy.com',
  'media.klipy.com',
  'cdn.klipy.com',
];

function makeAnimatedSvgDataUrl(spec: LocalGifSpec): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" width="320" height="180">` +
    `<rect width="320" height="180" rx="14" fill="${spec.bg}"/>` +
    `<rect x="10" y="10" width="300" height="160" rx="10" fill="none" stroke="${spec.accent}" stroke-opacity="0.35" stroke-width="2">` +
    `<animate attributeName="stroke-opacity" values="0.2;0.78;0.2" dur="1.8s" repeatCount="indefinite"/>` +
    `</rect>` +
    `<circle cx="48" cy="40" r="8" fill="${spec.accent}" opacity="0.25">` +
    `<animate attributeName="r" values="6;14;6" dur="2s" repeatCount="indefinite"/></circle>` +
    `<circle cx="272" cy="140" r="10" fill="${spec.accent}" opacity="0.2">` +
    `<animate attributeName="r" values="8;16;8" dur="2.2s" repeatCount="indefinite"/></circle>` +
    `<text x="160" y="92" text-anchor="middle" font-family="system-ui,sans-serif" font-size="34" font-weight="900" fill="${spec.accent}">${spec.label}` +
    `<animate attributeName="opacity" values="0.82;1;0.82" dur="1.6s" repeatCount="indefinite"/></text>` +
    `<text x="160" y="124" text-anchor="middle" font-family="system-ui,sans-serif" font-size="13" font-weight="700" letter-spacing="2" fill="#E6F2EC" opacity="0.8">${spec.sub}</text>` +
    `<text x="294" y="160" text-anchor="end" font-family="system-ui,sans-serif" font-size="9" font-weight="800" fill="${spec.accent}" opacity="0.72">GIF</text>` +
    `</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function searchLocalGifs(query = '', limit = 12): SocialGifItem[] {
  const q = query.trim().toLowerCase();
  const out: SocialGifItem[] = [];
  for (const spec of LOCAL_GIF_SPECS) {
    const haystack = [spec.title, spec.label, spec.sub, ...spec.tags].join(' ').toLowerCase();
    if (q && !haystack.includes(q)) continue;
    const url = makeAnimatedSvgDataUrl(spec);
    out.push({
      id: spec.id,
      title: spec.title,
      url,
      previewUrl: url,
      width: 320,
      height: 180,
      provider: 'local',
    });
    if (out.length >= limit) break;
  }
  return out;
}

export function isSafeGifUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  const trimmed = url.trim();
  if (trimmed.startsWith('data:image/svg+xml;utf8,') && trimmed.length <= 8000) return true;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' &&
      ALLOWED_GIF_HOSTS.includes(parsed.hostname.toLowerCase())
    );
  } catch {
    return false;
  }
}

export function buildDirectGifItem(url: string, title = 'Reaction GIF'): SocialGifItem | null {
  const clean = url.trim();
  if (!isSafeGifUrl(clean)) return null;
  const host = clean.startsWith('data:') ? 'local' : new URL(clean).hostname.toLowerCase();
  const provider: SocialGifItem['provider'] = host.includes('klipy')
    ? 'klipy'
    : host.includes('tenor')
      ? 'tenor'
      : host.includes('giphy')
        ? 'giphy'
        : 'url';
  return {
    id: `url-${Date.now()}`,
    title: title.trim() || 'GIF',
    url: clean,
    previewUrl: clean,
    width: 320,
    height: 180,
    provider,
  };
}
