import { formatMoney, type Locale } from '../../i18n';
import type { PortfolioActivityEntry, PortfolioChartPoint, PortfolioPositionRow } from './portfolioTypes';

const HIDE_BALANCES_KEY = 'esekoko:hide-balances';

export function loadHideBalances(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(HIDE_BALANCES_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveHideBalances(hidden: boolean): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(HIDE_BALANCES_KEY, hidden ? '1' : '0');
    }
  } catch {
    // ignore storage errors
  }
}

/** Format average contract price to 1 decimal place (e.g. 53.6, or 54 when exact). */
export function formatAvgPrice(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

/** Format signed RWF amount (e.g. +RWF 1,101 or −RWF 1,040). */
export function formatSignedRwf(value: number | null | undefined, locale: Locale): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const rounded = Math.round(value);
  if (rounded === 0) return formatMoney(0, locale);
  const abs = formatMoney(Math.abs(rounded), locale);
  return rounded > 0 ? `+${abs}` : `−${abs}`;
}

/** Format signed integer amount without RWF prefix for compact activity rows (e.g. −1,100 or +208). */
export function formatCompactSigned(value: number): string {
  const rounded = Math.round(value);
  const abs = Math.abs(rounded).toLocaleString('en-US');
  if (rounded === 0) return '0';
  return rounded > 0 ? `+${abs}` : `−${abs}`;
}

/** Format signed percentage (e.g. +4.8% or −11.36%). */
export function formatSignedPct(pct: number | null | undefined, decimals = 1): string {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return '';
  if (Math.abs(pct) < 0.05) return '0.0%';
  const formatted = Math.abs(pct).toFixed(decimals);
  return pct > 0 ? `+${formatted}%` : `−${formatted}%`;
}

/** Turn a full question into a compact event title for position rows. */
export function getShortEventName(title: string): string {
  const cleaned = title
    .replace(/^\s*will\s+/i, '')
    .replace(/^\s*who\s+will\s+win\s*:?\s*/i, '')
    .replace(/^\s*est-ce\s+que\s+/i, '')
    .replace(/\?\s*$/, '')
    .trim();
  if (cleaned.length <= 30) return cleaned;
  return `${cleaned.slice(0, 29).trim()}…`;
}

/** Short outcome name for row subtitles (avoids printing full sentences). */
export function getCompactOutcomeLabel(outcomeLabel: string, side: 'yes' | 'no', locale: Locale): string {
  const trimmed = outcomeLabel.trim();
  if (trimmed.length > 0 && trimmed.length <= 18) return trimmed;
  if (side === 'yes') return locale === 'fr' ? 'Oui' : locale === 'rw' ? 'Yego' : 'Yes';
  return locale === 'fr' ? 'Non' : locale === 'rw' ? 'Oya' : 'No';
}

const BADGE_PALETTES = [
  'bg-[#E11D48]/15 text-[#BE123C] dark:text-[#FB7185]',
  'bg-[#2563EB]/15 text-[#1D4ED8] dark:text-[#60A5FA]',
  'bg-[#00A870]/15 text-[#00875F] dark:text-[#2EE6A6]',
  'bg-[#7C3AED]/15 text-[#6D28D9] dark:text-[#A78BFA]',
  'bg-[#D97706]/15 text-[#B45309] dark:text-[#FBBF24]',
  'bg-[#475569]/15 text-[#334155] dark:text-[#94A3B8]',
];

export function getBadgeStyle(seed: string): { initial: string; className: string } {
  const clean = seed.trim();
  const initial = (clean[0] ?? 'E').toUpperCase();
  let hash = 0;
  for (let i = 0; i < clean.length; i += 1) {
    hash = (hash * 31 + clean.charCodeAt(i)) | 0;
  }
  const idx = Math.abs(hash) % BADGE_PALETTES.length;
  return { initial, className: BADGE_PALETTES[idx] };
}

/** Build a clean CSV export string matching Activity ledger entries. */
export function buildActivityCsv(entries: PortfolioActivityEntry[]): string {
  const escape = (val: string | number | undefined) => {
    const str = val === undefined || val === null ? '' : String(val);
    return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const header = [
    'Date',
    'Reference',
    'Kind',
    'Title',
    'Market',
    'Qty',
    'Price',
    'Fee',
    'Amount (RWF)',
    'Balance before',
    'Balance after',
    'Status',
  ];
  const rows = entries.map((e) => [
    new Date(e.ts).toISOString(),
    e.referenceId ?? '',
    e.kind,
    e.title,
    e.marketTitle ?? '',
    e.qty ?? '',
    e.price ?? '',
    e.fee ?? '',
    Math.round(e.amount),
    e.balanceBefore ?? '',
    e.balanceAfter ?? '',
    e.status ?? 'completed',
  ]);
  return [header, ...rows].map((r) => r.map(escape).join(',')).join('\n');
}

export function downloadCsv(filename: string, csvContent: string): void {
  if (typeof window === 'undefined') return;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Open a clean printable statement view for saving as PDF without external dependencies. */
export function printStatementPdf(opts: {
  title: string;
  openingBalance: number;
  closingBalance: number;
  entries: PortfolioActivityEntry[];
  locale: Locale;
}): void {
  if (typeof window === 'undefined') return;
  const w = window.open('', '_blank', 'width=840,height=720');
  if (!w) return;
  const safe = (v: unknown) =>
    String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  const rowsHtml = opts.entries
    .map(
      (e) =>
        `<tr><td>${safe(new Date(e.ts).toLocaleString())}</td><td>${safe(e.referenceId ?? '')}</td><td>${safe(e.title)}</td><td>${safe(e.detail)}</td><td style="text-align:right;font-variant-numeric:tabular-nums;">${safe(e.amountLabel)}</td></tr>`
    )
    .join('');
  w.document.write(
    `<!doctype html><html><head><title>${safe(opts.title)}</title><style>
      body{font-family:system-ui,-apple-system,sans-serif;padding:32px;color:#0b1914;max-width:780px;margin:0 auto;}
      h1{font-size:22px;margin:0 0 6px;} .meta{color:#556660;font-size:12px;margin-bottom:20px;}
      .summary{display:flex;gap:32px;border-top:1px solid #d5ddd9;border-bottom:1px solid #d5ddd9;padding:12px 0;margin-bottom:20px;font-size:13px;}
      table{width:100%;border-collapse:collapse;font-size:12px;}
      th{text-align:left;color:#556660;border-bottom:1px solid #d5ddd9;padding:8px 6px;}
      td{border-bottom:1px solid #edf1ef;padding:8px 6px;}
    </style></head><body>
      <h1>esekoko — ${safe(opts.title)}</h1>
      <div class="meta">Generated ${safe(new Date().toLocaleString())}</div>
      <div class="summary">
        <div>Opening balance: <strong>${safe(formatMoney(opts.openingBalance, opts.locale))}</strong></div>
        <div>Closing balance: <strong>${safe(formatMoney(opts.closingBalance, opts.locale))}</strong></div>
        <div>Entries: <strong>${opts.entries.length}</strong></div>
      </div>
      <table><thead><tr><th>Date</th><th>Ref</th><th>Action</th><th>Details</th><th style="text-align:right;">Amount</th></tr></thead><tbody>${rowsHtml}</tbody></table>
    </body></html>`
  );
  w.document.close();
  w.focus();
  window.setTimeout(() => w.print(), 250);
}

/** Synthesize a clean monotonic-time portfolio history series from current equity + activity cash flows. */
export function buildPortfolioChartSeries(opts: {
  currentEquity: number;
  range: '1D' | '1W' | '1M' | 'All';
  activity: PortfolioActivityEntry[];
  positions: PortfolioPositionRow[];
}): PortfolioChartPoint[] {
  const now = Date.now();
  const rangeMs =
    opts.range === '1D'
      ? 24 * 3600_000
      : opts.range === '1W'
        ? 7 * 24 * 3600_000
        : opts.range === '1M'
          ? 30 * 24 * 3600_000
          : 90 * 24 * 3600_000;
  const start = now - rangeMs;

  const relevant = [...opts.activity]
    .filter((a) => a.ts >= start && a.ts <= now)
    .sort((a, b) => a.ts - b.ts);

  // Reconstruct balance snapshots backward from current equity using real deposits/trades
  const deltaSum = relevant.reduce((sum, a) => {
    if (a.category === 'cash' && (a.kind === 'deposit' || a.kind === 'withdrawal')) {
      return sum + a.amount;
    }
    return sum;
  }, 0);

  // Check if any position has historical price points inside range
  const hasMarketHistory = opts.positions.some((p) =>
    p.market.history.some((h) => h.ts >= start)
  );

  if (!hasMarketHistory && relevant.length === 0) {
    const base = Math.max(0, opts.currentEquity);
    return [
      { ts: start, value: base },
      { ts: now, value: base },
    ];
  }

  const steps = 12;
  const points: PortfolioChartPoint[] = [];
  const startVal = Math.max(0, opts.currentEquity - deltaSum);

  for (let i = 0; i <= steps; i += 1) {
    const t = start + (rangeMs * i) / steps;
    let val = startVal;
    // Add cumulative cash flows up to t
    let depositedAtStep = 0;
    for (const a of relevant) {
      if (a.ts <= t && a.category === 'cash' && (a.kind === 'deposit' || a.kind === 'withdrawal')) {
        val += a.amount;
        if (i > 0 && a.ts > start + (rangeMs * (i - 1)) / steps && a.kind === 'deposit') {
          depositedAtStep += a.amount;
        }
      }
    }
    // Add historical mark-to-market delta for open positions
    for (const p of opts.positions) {
      if (p.markPrice === null || p.market.history.length === 0) continue;
      let histYes = p.market.lastYesPrice;
      for (const h of p.market.history) {
        if (h.ts <= t) histYes = h.yes;
      }
      const histSide = p.side === 'yes' ? histYes : 100 - histYes;
      const diff = (histSide - p.markPrice) * p.qty;
      val += diff;
    }
    points.push({
      ts: t,
      value: i === steps ? opts.currentEquity : Math.max(0, Math.round(val)),
      ...(depositedAtStep > 0 ? { isDeposit: true, depositAmount: depositedAtStep } : {}),
    });
  }

  return points;
}
