import { getTimeZoneShortLabel } from '../utils/time';

export const EXCHANGE_CATEGORIES = [
  'Economy',
  'Sports',
  'Culture',
  'Weather & farming',
  'Finance',
  'Companies',
  'Tech & business',
] as const;

export const MARKET_STATUSES = [
  'draft',
  'scheduled',
  'open',
  'paused',
  'closed',
  'determined',
  'disputed',
  'settled',
  'voided',
] as const;

export const SUGGESTION_STATUSES = [
  'submitted',
  'under_review',
  'needs_clarification',
  'approved',
  'rejected',
  'published',
  'withdrawn',
] as const;

export const SUGGESTION_TRANSITIONS: Record<string, string[]> = {
  submitted: ['under_review', 'needs_clarification', 'approved', 'rejected', 'withdrawn'],
  under_review: ['needs_clarification', 'approved', 'rejected', 'withdrawn'],
  needs_clarification: ['under_review', 'approved', 'rejected', 'withdrawn'],
  approved: ['published', 'rejected'],
  rejected: [],
  published: [],
  withdrawn: [],
};

const SOURCE_DISPLAY_NAMES: Record<string, string> = {
  bnr_cbr: 'BNR Policy Rate (CBR)',
  bnr_fx: 'BNR Official Exchange Rates',
  nisr_cpi: 'NISR Consumer Price Index',
  open_meteo: 'Open-Meteo Kigali Weather',
  rpl_champion: 'Rwanda Premier League Title',
  rpl_official: 'Rwanda Premier League Matchday',
  rse: 'Rwanda Stock Exchange',
  worldbank: 'World Bank Macro Indicators',
  sportscore: 'SportScore Live Fixtures',
  espn_nba: 'NBA Official Schedule',
  culture_feed: 'Culture & Entertainment Feed',
  manual: 'Manual Operator Feed',
};

export function formatSourceName(sourceKey: string | null | undefined, fallbackName?: string | null): string {
  if (fallbackName && fallbackName.trim()) return fallbackName.trim();
  if (!sourceKey) return '—';
  return SOURCE_DISPLAY_NAMES[sourceKey] ?? sourceKey.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

const KIGALI_OFFSET_MS = 2 * 3600 * 1000;

function parseEpochMs(ts: number | string | null | undefined): number | null {
  if (ts === null || ts === undefined || ts === '') return null;
  let ms: number;
  if (typeof ts === 'number') {
    if (!Number.isFinite(ts) || ts <= 0) return null;
    ms = ts > 1e12 ? ts : ts * 1000;
  } else {
    const trimmed = String(ts).trim();
    if (!trimmed) return null;
    const num = Number(trimmed);
    if (Number.isFinite(num) && num > 0) {
      ms = num > 1e12 ? num : num * 1000;
    } else {
      ms = Date.parse(trimmed.replace(' ', 'T') + (/[zZ]|[+-]\d\d:?\d\d$/.test(trimmed) ? '' : 'Z'));
    }
  }
  if (!Number.isFinite(ms)) return null;
  const d = new Date(ms);
  return Number.isNaN(d.getTime()) ? null : ms;
}

export function formatEpoch(ts: number | string | null | undefined): string {
  const ms = parseEpochMs(ts);
  if (ms === null) return '—';
  const kigaliIso = new Date(ms + KIGALI_OFFSET_MS).toISOString();
  const tzLabel = getTimeZoneShortLabel(ms, 'Africa/Kigali');
  return `${kigaliIso.slice(0, 10)} ${kigaliIso.slice(11, 16)} ${tzLabel}`;
}

export function formatShortEpoch(ts: number | string | null | undefined): string {
  const ms = parseEpochMs(ts);
  if (ms === null) return '—';
  const kigaliIso = new Date(ms + KIGALI_OFFSET_MS).toISOString();
  const tzLabel = getTimeZoneShortLabel(ms, 'Africa/Kigali');
  return `${kigaliIso.slice(5, 10)} ${kigaliIso.slice(11, 16)} ${tzLabel}`;
}

export function epochToDatetimeLocal(ts: number | null | undefined): string {
  const ms = parseEpochMs(ts);
  if (ms === null) return '';
  return new Date(ms + KIGALI_OFFSET_MS).toISOString().slice(0, 16);
}

export function datetimeLocalToEpoch(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const withTz = /[zZ]|[+-]\d\d:?\d\d$/.test(trimmed) ? trimmed : `${trimmed}+02:00`;
  const ms = Date.parse(withTz);
  if (!Number.isFinite(ms)) return null;
  return Math.floor(ms / 1000);
}

export function statusTextTone(status: string | null | undefined): string {
  switch ((status ?? '').toLowerCase()) {
    case 'open':
    case 'settled':
    case 'approved':
    case 'published':
    case 'healthy':
    case 'ok':
    case 'verified':
    case 'resolved':
    case 'succeeded':
    case 'active':
      return 'text-[var(--cc-nominal)]';
    case 'paused':
    case 'scheduled':
    case 'needs_clarification':
    case 'under_review':
    case 'determined':
    case 'stale':
    case 'pending':
    case 'proposed':
      return 'text-[var(--cc-warning)]';
    case 'disputed':
    case 'rejected':
    case 'error':
    case 'failed':
    case 'voided':
    case 'suspended':
      return 'text-[var(--cc-critical)]';
    default:
      return 'text-[var(--cc-muted)]';
  }
}

export function sideTextTone(side: string | null | undefined): string {
  const upper = (side ?? '').toUpperCase();
  if (upper === 'YES') return 'text-[var(--cc-yes)]';
  if (upper === 'NO') return 'text-[var(--cc-no)]';
  return 'text-[var(--cc-muted)]';
}

export function humanizeStatus(status: string | null | undefined): string {
  if (!status) return '—';
  const normalized = status.replace(/_/g, ' ');
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

export function pluralizeCount(
  count: number | null | undefined,
  singular: string,
  plural = `${singular}s`
): string {
  if (count === null || count === undefined) return `— ${plural}`;
  return `${count.toLocaleString('en-US')} ${count === 1 ? singular : plural}`;
}

export function mapSuggestionCategoryToExchange(category: string): string {
  if ((EXCHANGE_CATEGORIES as readonly string[]).includes(category)) {
    return category;
  }
  const lower = category.toLowerCase();
  if (lower.includes('sport')) return 'Sports';
  if (
    lower.includes('culture') ||
    lower.includes('society') ||
    lower.includes('entertain') ||
    lower.includes('movie') ||
    lower.includes('music') ||
    lower.includes('award')
  ) {
    return 'Culture';
  }
  if (lower.includes('weather') || lower.includes('farm')) return 'Weather & farming';
  if (lower.includes('finan') || lower.includes('bank') || lower.includes('rate')) return 'Finance';
  if (lower.includes('compan') || lower.includes('corp')) return 'Companies';
  if (lower.includes('tech') || lower.includes('business')) return 'Tech & business';
  return 'Economy';
}
