/**
 * Shared timestamp normalization from backend Unix seconds, frontend Unix ms,
 * or ISO strings into epoch milliseconds. Returns null for unset/zero/invalid
 * values so callers never accidentally render Jan 1970 dates.
 */
export function toTimestampMs(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return null;
    const asNum = Number(trimmed);
    if (Number.isFinite(asNum)) {
      if (asNum <= 0) return null;
      return asNum >= 1e12 ? Math.round(asNum) : Math.round(asNum * 1000);
    }
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }
  if (!Number.isFinite(value) || value <= 0) return null;
  return value >= 1e12 ? Math.round(value) : Math.round(value * 1000);
}

/**
 * Derive the short timezone label (e.g. 'CAT' for Africa/Kigali, 'UTC' for UTC,
 * or the browser's own zone label) using Intl.DateTimeFormat so the label always
 * matches the displayed time.
 */
export function getTimeZoneShortLabel(
  value: number | string | null | undefined,
  timeZone?: string,
  locale = 'en-GB'
): string {
  const timestampMs = toTimestampMs(value) ?? Date.now();
  const tz =
    timeZone ??
    (() => {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Kigali';
      } catch {
        return 'Africa/Kigali';
      }
    })();
  try {
    const parts = new Intl.DateTimeFormat(locale, {
      timeZone: tz,
      timeZoneName: 'short',
    }).formatToParts(new Date(timestampMs));
    const label = parts.find((p) => p.type === 'timeZoneName')?.value?.trim();
    if (label) {
      // Normalize Node/ICU 'GMT+2' for Africa/Kigali to standard 'CAT'
      if (tz === 'Africa/Kigali' && (label === 'GMT+2' || label === 'UTC+2')) return 'CAT';
      return label;
    }
  } catch {
    // ignore Intl fallback error
  }
  return tz === 'Africa/Kigali' ? 'CAT' : tz;
}

/**
 * Format a timestamp with date, 24h time, and its matching short timezone label.
 */
export function formatDateTimeWithZone(
  value: number | string | null | undefined,
  locale: 'en' | 'fr' | 'rw' = 'en',
  timeZone?: string
): string {
  const timestampMs = toTimestampMs(value);
  if (timestampMs === null) return '—';
  const tz =
    timeZone ??
    (() => {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Africa/Kigali';
      } catch {
        return 'Africa/Kigali';
      }
    })();
  const intlLocale = locale === 'fr' ? 'fr-FR' : 'en-GB';
  const dateStr = new Intl.DateTimeFormat(intlLocale, {
    timeZone: tz,
    month: 'short',
    day: 'numeric',
  }).format(new Date(timestampMs));
  const timeStr = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(timestampMs));
  const tzLabel = getTimeZoneShortLabel(timestampMs, tz, intlLocale);
  return `${dateStr}, ${timeStr} ${tzLabel}`;
}

