import type { Market } from '../../../types';
import type { MarketFrequencyFilter } from '../../../components/category/CategoryFilterToolbar';

export const SECTION_ORDER = [
  'Economy',
  'Culture',
  'Weather & farming',
  'Finance',
  'Companies',
  'Sports',
] as const;

export function getDelta(m: Market): number {
  const first = m.history[0]?.yes ?? m.lastYesPrice;
  return m.lastYesPrice - first;
}

export function getVolatility(m: Market): number {
  if (m.history.length < 2) return Math.abs(getDelta(m));
  let high = m.history[0].yes;
  let low = m.history[0].yes;
  for (const pt of m.history) {
    if (pt.yes > high) high = pt.yes;
    if (pt.yes < low) low = pt.yes;
  }
  return high - low;
}

export function inferMarketFrequency(m: Market): Exclude<MarketFrequencyFilter, 'all'> {
  const metaFreq = String(m.metadata?.frequency ?? m.eventMetadata?.frequency ?? '').toLowerCase();
  if (
    metaFreq === 'daily' ||
    metaFreq === 'weekly' ||
    metaFreq === 'monthly' ||
    metaFreq === 'annual'
  ) {
    return metaFreq;
  }
  const period = `${m.period ?? ''} ${m.title.en}`.toLowerCase();
  if (period.includes('daily') || period.includes('day')) return 'daily';
  if (period.includes('week')) return 'weekly';
  if (period.includes('month')) return 'monthly';
  return 'annual';
}
