import type { ExchangeState, Position, Side } from '../types';

export const PAYOUT = 100;
export const FEE_PER_CONTRACT = 1;

export function createEmptyBackendState(): ExchangeState {
  return {
    version: 1,
    user: {
      id: '',
      name: '',
      phone: '',
      isAdmin: false,
      balance: 0,
      dailyDepositLimit: 100_000,
      depositedToday: 0,
      onBreak: false,
      signedIn: false,
    },
    accounts: [],
    accountWallets: {},
    events: [],
    markets: [],
    orders: [],
    trades: [],
    positions: {},
    ledger: [],
    feePerContract: FEE_PER_CONTRACT,
    suggestions: [],
    suggestionInterests: [],
    suggestionHistory: [],
    suggestionNotes: [],
    notifications: [],
  };
}

export function otherSide(side: Side): Side {
  return side === 'yes' ? 'no' : 'yes';
}

export function getPosition(state: ExchangeState, marketId: string): Position {
  return (
    state.positions[marketId] ?? {
      marketId,
      yes: 0,
      no: 0,
      yesCostTotal: 0,
      noCostTotal: 0,
    }
  );
}

/**
 * Cash locked by open user orders, matching app/engine.py `reserved()`.
 * Contracts that would close an opposite holding need no cash.
 */
export function getReservedCash(state: ExchangeState, userId: string = state.user.id): number {
  const openOrders = state.orders
    .filter((o) => o.userId === userId && o.status === 'open')
    .sort((a, b) => {
      if (a.marketId !== b.marketId) return a.marketId.localeCompare(b.marketId);
      if (a.side !== b.side) return a.side.localeCompare(b.side);
      if (a.price !== b.price) return b.price - a.price;
      return a.createdAt - b.createdAt;
    });

  let total = 0;
  const cover: Record<string, number> = {};
  for (const o of openOrders) {
    const key = `${o.marketId}:${o.side}`;
    if (cover[key] === undefined) {
      const pos = getPosition(state, o.marketId);
      cover[key] = otherSide(o.side) === 'yes' ? pos.yes : pos.no;
    }
    const closing = Math.min(cover[key], o.remaining);
    cover[key] -= closing;
    total += (o.remaining - closing) * (o.price + state.feePerContract);
  }
  return total;
}

export function getAvailableCash(state: ExchangeState): number {
  return Math.max(0, state.user.balance - getReservedCash(state, state.user.id));
}

export function markAllNotificationsRead(prevState: ExchangeState): ExchangeState {
  return {
    ...prevState,
    notifications: prevState.notifications.map((n) =>
      n.userId === prevState.user.id ? { ...n, read: true } : n
    ),
  };
}

export function markNotificationsRead(
  prevState: ExchangeState,
  notificationIds: string[]
): ExchangeState {
  if (notificationIds.length === 0) return prevState;
  const target = new Set(notificationIds);
  let changed = false;
  const notifications = prevState.notifications.map((n) => {
    if (n.userId === prevState.user.id && !n.read && target.has(n.id)) {
      changed = true;
      return { ...n, read: true };
    }
    return n;
  });
  return changed ? { ...prevState, notifications } : prevState;
}

/** Grouped resting bids per side, best first: [[price, qty], ...] */
export function getOrderBook(
  state: ExchangeState,
  marketId: string
): { yes: Array<[number, number]>; no: Array<[number, number]> } {
  const group = (side: Side) => {
    const map = new Map<number, number>();
    for (const o of state.orders) {
      if (o.marketId === marketId && o.side === side && o.status === 'open' && o.remaining > 0) {
        map.set(o.price, (map.get(o.price) ?? 0) + o.remaining);
      }
    }
    return Array.from(map.entries())
      .sort((a, b) => b[0] - a[0])
      .slice(0, 6);
  };
  return { yes: group('yes'), no: group('no') };
}

export function getBestAsk(state: ExchangeState, marketId: string, side: Side): number {
  const market = state.markets.find((m) => m.id === marketId);
  const marketAsk = side === 'yes' ? market?.askYes : market?.askNo;
  if (marketAsk != null) return Math.max(1, Math.min(99, marketAsk));

  const contra = otherSide(side);
  let bestBid = 0;
  for (const o of state.orders) {
    if (
      o.marketId === marketId &&
      o.side === contra &&
      o.status === 'open' &&
      o.remaining > 0 &&
      o.price > bestBid
    ) {
      bestBid = o.price;
    }
  }
  if (bestBid > 0) return Math.max(1, Math.min(99, PAYOUT - bestBid));
  if (!market) return 50;
  return side === 'yes' ? market.lastYesPrice : PAYOUT - market.lastYesPrice;
}

export function getBestBid(state: ExchangeState, marketId: string, side: Side): number | null {
  let bestBid = 0;
  for (const o of state.orders) {
    if (
      o.marketId === marketId &&
      o.side === side &&
      o.status === 'open' &&
      o.remaining > 0 &&
      o.price > bestBid
    ) {
      bestBid = o.price;
    }
  }
  if (bestBid > 0) return Math.max(1, Math.min(99, bestBid));
  const market = state.markets.find((m) => m.id === marketId);
  const contraAsk = side === 'yes' ? market?.askNo : market?.askYes;
  if (
    typeof contraAsk === 'number' &&
    Number.isFinite(contraAsk) &&
    contraAsk > 0 &&
    contraAsk < PAYOUT
  ) {
    return Math.max(1, Math.min(99, PAYOUT - Math.round(contraAsk)));
  }
  return null;
}
