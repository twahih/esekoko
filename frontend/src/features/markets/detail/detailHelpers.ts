import type { Market } from '../../../types';
import {
  getClubLogoMeta,
  getMarketEntityLogo,
  getTicketOutcomeLogo,
  type EntityLogoMeta,
} from '../../../utils/entityLogos';

export type Timeframe = '1D' | '1W' | '1M' | 'ALL';

export const LIFECYCLE_STEPS = [
  'market.state.open',
  'market.state.closed',
  'market.state.determined',
  'market.state.disputed',
  'market.state.settled',
] as const;

export function getOutcomeRowLogoMeta(
  m: Market,
  rowLabel: string,
  isSportsFixture: boolean
): EntityLogoMeta | null {
  const resolved = getTicketOutcomeLogo(m, rowLabel);
  if (resolved) return resolved;
  if (
    isSportsFixture ||
    (m.category === 'Sports' &&
      !rowLabel.toLowerCase().includes('league') &&
      !rowLabel.toLowerCase().includes('championship'))
  ) {
    return getClubLogoMeta(rowLabel);
  }
  return getMarketEntityLogo(m);
}
