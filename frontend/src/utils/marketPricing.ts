import { getBestBid, PAYOUT } from '../shared/stateSelectors';
import type { ExchangeState, Market, Side } from '../types';

export type BookState = 'two_sided' | 'one_sided' | 'empty';

export interface MarketPriceSnapshot {
  /** Most recent executed YES trade price (1..99), or null if no trades yet */
  lastTradeYes: number | null;
  /** Best bid to buy YES (what a seller receives immediately), or null if none */
  bestYesBid: number | null;
  /** Lowest ask to buy YES (100 - best NO bid), or null if no sellers */
  bestYesAsk: number | null;
  /** Best bid to buy NO, or null if none */
  bestNoBid: number | null;
  /** Lowest ask to buy NO (100 - best YES bid), or null if no sellers */
  bestNoAsk: number | null;
  /** Midpoint between YES bid and YES ask when both exist, else null */
  midpointYes: number | null;
  /** Spread in RWF between YES ask and YES bid when both exist, else null */
  spreadYes: number | null;
  /**
   * Canonical headline chance %:
   * midpoint when two-sided, else last trade, else single-sided implied price, else null.
   * Never fabricates 50% when no quote or trade exists.
   */
  chancePct: number | null;
  chanceSource: 'midpoint' | 'last_trade' | 'ask' | 'none';
  bookState: BookState;
  isTwoSided: boolean;
  isOneSided: boolean;
}

function clampPrice(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value <= 0 || value >= PAYOUT) return null;
  return Math.round(value);
}

/**
 * Single source of truth for a market's live prices across cards, charts,
 * detail headers, and tickets.
 */
export function getMarketPrices(
  state: ExchangeState,
  market: Market,
  side?: Side,
  bookOverride?: { bestYesBid?: number | null; bestNoBid?: number | null }
): MarketPriceSnapshot & {
  sideAsk: number | null;
  sideBid: number | null;
} {
  const localBestYesBid =
    bookOverride && bookOverride.bestYesBid !== undefined
      ? clampPrice(bookOverride.bestYesBid)
      : getBestBid(state, market.id, 'yes');
  const localBestNoBid =
    bookOverride && bookOverride.bestNoBid !== undefined
      ? clampPrice(bookOverride.bestNoBid)
      : getBestBid(state, market.id, 'no');

  const askYesFromMarket =
    bookOverride ? (localBestNoBid !== null ? PAYOUT - localBestNoBid : null) : clampPrice(market.askYes);
  const askNoFromMarket =
    bookOverride ? (localBestYesBid !== null ? PAYOUT - localBestYesBid : null) : clampPrice(market.askNo);

  const bestYesAsk =
    askYesFromMarket ?? (localBestNoBid !== null ? PAYOUT - localBestNoBid : null);
  const bestNoAsk =
    askNoFromMarket ?? (localBestYesBid !== null ? PAYOUT - localBestYesBid : null);

  const impliedYesBid = bestNoAsk !== null ? PAYOUT - bestNoAsk : null;
  const impliedNoBid = bestYesAsk !== null ? PAYOUT - bestYesAsk : null;
  const bestYesBid = bookOverride
    ? localBestYesBid
    : clampPrice(market.bestYesBid) ??
      (localBestYesBid !== null && impliedYesBid !== null
        ? Math.max(localBestYesBid, impliedYesBid)
        : localBestYesBid ?? impliedYesBid);
  const bestNoBid = bookOverride
    ? localBestNoBid
    : clampPrice(market.bestNoBid) ??
      (localBestNoBid !== null && impliedNoBid !== null
        ? Math.max(localBestNoBid, impliedNoBid)
        : localBestNoBid ?? impliedNoBid);

  const lastTradeYes =
    market.lastTradeYes !== undefined
      ? clampPrice(market.lastTradeYes)
      : clampPrice(market.lastYesPrice);

  const isTwoSided = bestYesAsk !== null && bestNoAsk !== null;
  const isOneSided = (bestYesAsk !== null) !== (bestNoAsk !== null);
  const bookState: BookState = isTwoSided
    ? 'two_sided'
    : isOneSided
      ? 'one_sided'
      : 'empty';

  const midpointYes =
    !bookOverride && clampPrice(market.midpointYes) !== null
      ? clampPrice(market.midpointYes)
      : bestYesBid !== null && bestYesAsk !== null
        ? Math.round((bestYesBid + bestYesAsk) / 2)
        : null;
  const spreadYes =
    bestYesBid !== null && bestYesAsk !== null
      ? Math.max(0, bestYesAsk - bestYesBid)
      : null;

  let chancePct: number | null = null;
  let chanceSource: MarketPriceSnapshot['chanceSource'] = 'none';
  if (midpointYes !== null) {
    chancePct = midpointYes;
    chanceSource = 'midpoint';
  } else if (lastTradeYes !== null) {
    chancePct = lastTradeYes;
    chanceSource = 'last_trade';
  } else if (bestYesAsk !== null) {
    chancePct = bestYesAsk;
    chanceSource = 'ask';
  } else if (bestNoAsk !== null) {
    chancePct = PAYOUT - bestNoAsk;
    chanceSource = 'ask';
  }

  const activeSide: Side = side ?? 'yes';
  return {
    lastTradeYes,
    bestYesBid,
    bestYesAsk,
    bestNoBid,
    bestNoAsk,
    midpointYes,
    spreadYes,
    chancePct,
    chanceSource,
    bookState,
    isTwoSided,
    isOneSided,
    sideAsk: activeSide === 'yes' ? bestYesAsk : bestNoAsk,
    sideBid: activeSide === 'yes' ? bestYesBid : bestNoBid,
  };
}

/**
 * Normalize integer chances across a complete mutually exclusive event so they
 * total exactly 100% using the largest-remainder method.
 * If any outcome lacks a price (null), returns the inputs unchanged.
 */
export function normalizeGroupChances(rawChances: Array<number | null>): Array<number | null> {
  if (rawChances.length === 0) return [];
  if (rawChances.some((c) => c === null || !Number.isFinite(c))) {
    return rawChances;
  }
  const vals = rawChances as number[];
  const sum = vals.reduce((a, b) => a + Math.max(0, b), 0);
  if (sum <= 0) return rawChances.map(() => null);
  const scaled = vals.map((v, idx) => {
    const exact = (Math.max(0, v) / sum) * 100;
    const base = Math.floor(exact);
    return { idx, base, rem: exact - base };
  });
  let leftover = 100 - scaled.reduce((a, b) => a + b.base, 0);
  const order = [...scaled].sort((a, b) => b.rem - a.rem || a.idx - b.idx);
  for (let i = 0; i < order.length && leftover > 0; i += 1) {
    order[i].base += 1;
    leftover -= 1;
  }
  return scaled.map((s) => s.base);
}

/**
 * Returns true only when a market's status is 'open' AND its closing time is in the future.
 */
export function isMarketOpenForTrading(
  market: Pick<Market, 'status' | 'closesAt'>,
  nowMs: number = Date.now()
): boolean {
  if (market.status !== 'open') return false;
  if (!Number.isFinite(market.closesAt)) return false;
  return market.closesAt > nowMs;
}
