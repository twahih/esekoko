import type { Market } from '../types';
import type { DisplayEventGroup } from './eventGrouping';

export type MarketFrequencyValue =
  | 'all'
  | '15m'
  | 'hourly'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'quarterly'
  | 'annual';

export type MarketSortValue =
  | 'start_time'
  | 'trending'
  | 'volatile'
  | 'new'
  | 'closing'
  | 'volume'
  | 'fifty'
  | 'movers';

export function getMarketDelta(m: Market): number {
  const first = m.history[0]?.yes ?? m.lastYesPrice;
  return m.lastYesPrice - first;
}

export function getMarketVolatility(m: Market): number {
  if (m.history.length < 2) return Math.abs(getMarketDelta(m));
  let high = m.history[0].yes;
  let low = m.history[0].yes;
  for (const pt of m.history) {
    if (pt.yes > high) high = pt.yes;
    if (pt.yes < low) low = pt.yes;
  }
  return high - low;
}

export function getMarketStartTimeMs(m: Market): number {
  const raw = m.game?.startTime;
  if (typeof raw === 'number' && Number.isFinite(raw)) return raw < 1e12 ? raw * 1000 : raw;
  if (typeof raw === 'string') {
    const parsed = Date.parse(raw);
    if (Number.isFinite(parsed)) return parsed;
  }
  return m.closesAt;
}

const VALID_NON_ALL_FREQS = new Set<Exclude<MarketFrequencyValue, 'all'>>([
  '15m',
  'hourly',
  'daily',
  'weekly',
  'monthly',
  'quarterly',
  'annual',
]);

export function inferMarketFrequency(m: Market): Exclude<MarketFrequencyValue, 'all'> {
  const metaFreq = String(m.metadata?.frequency ?? m.eventMetadata?.frequency ?? '')
    .trim()
    .toLowerCase();
  if (VALID_NON_ALL_FREQS.has(metaFreq as Exclude<MarketFrequencyValue, 'all'>)) {
    return metaFreq as Exclude<MarketFrequencyValue, 'all'>;
  }
  const period = `${m.period ?? ''} ${m.title.en}`.toLowerCase();
  if (period.includes('15 min') || period.includes('15-min') || period.includes('15m')) return '15m';
  if (period.includes('hourly') || period.includes('per hour')) return 'hourly';
  if (period.includes('daily') || period.includes('today') || period.includes('per day')) return 'daily';
  if (period.includes('week')) return 'weekly';
  if (
    period.includes('quarter') ||
    period.includes(' q1') ||
    period.includes(' q2') ||
    period.includes(' q3') ||
    period.includes(' q4')
  ) {
    return 'quarterly';
  }
  if (period.includes('month')) return 'monthly';
  return 'annual';
}

export function sortDisplayGroups(
  groups: DisplayEventGroup[],
  sort: MarketSortValue,
  reverse = false,
): DisplayEventGroup[] {
  const sorted = [...groups].sort((a, b) => {
    if (sort === 'start_time') {
      const sa = Math.min(...a.markets.map(getMarketStartTimeMs));
      const sb = Math.min(...b.markets.map(getMarketStartTimeMs));
      return sa - sb;
    }
    if (sort === 'volume') return b.totalVolume - a.totalVolume;
    if (sort === 'volatile' || sort === 'movers') {
      const ma = Math.max(...a.markets.map(getMarketVolatility), 0);
      const mb = Math.max(...b.markets.map(getMarketVolatility), 0);
      return mb - ma;
    }
    if (sort === 'new') {
      const na = Math.max(...a.markets.map((x) => x.createdAt ?? x.closesAt), 0);
      const nb = Math.max(...b.markets.map((x) => x.createdAt ?? x.closesAt), 0);
      return nb - na;
    }
    if (sort === 'closing') {
      const ca = Math.min(...a.markets.map((x) => x.closesAt));
      const cb = Math.min(...b.markets.map((x) => x.closesAt));
      return ca - cb;
    }
    if (sort === 'fifty') {
      const fa = Math.min(...a.markets.map((x) => Math.abs(x.lastYesPrice - 50)));
      const fb = Math.min(...b.markets.map((x) => Math.abs(x.lastYesPrice - 50)));
      return fa - fb;
    }
    const ra = Math.min(...a.markets.map((x) => x.trendingRank ?? 99));
    const rb = Math.min(...b.markets.map((x) => x.trendingRank ?? 99));
    if (ra !== rb) return ra - rb;
    return b.totalVolume - a.totalVolume;
  });
  return reverse ? sorted.reverse() : sorted;
}
