import type { AppNotification, ExchangeState, LedgerEntry, Order, Position } from '../types';
import type { BackendMeResponse } from './contracts';

function mapLedgerKind(kind: string): LedgerEntry['kind'] {
  const k = kind.toLowerCase();
  if (k.includes('deposit')) return 'deposit';
  if (k.includes('withdraw')) return 'withdraw';
  if (k.includes('fee')) return 'fee';
  if (k.includes('net')) return 'netting';
  if (k.includes('settle') || k.includes('payout') || k.includes('void')) return 'settlement';
  return 'trade';
}

/**
 * Pure transformer that merges an authoritative FastAPI `/api/me` snapshot (and
 * optional live `/api/notifications` feed) into the frontend ExchangeState
 * without discarding markets, events, or UI-only community suggestions.
 */
export function applyBackendAccountSnapshot(
  prev: ExchangeState,
  me: BackendMeResponse,
  notifications?: AppNotification[]
): ExchangeState {
  const userId = String(me.id);
  const marketById = new Map(prev.markets.map((m) => [m.id, m]));

  const nextPositions: Record<string, Position> = {};
  for (const p of me.positions) {
    const marketId = String(p.market_id);
    const existing = prev.positions[marketId];
    const market = marketById.get(marketId);
    const yesMark = market?.lastYesPrice ?? 50;
    const noMark = 100 - yesMark;
    if (p.yes <= 0 && p.no <= 0) continue;
    nextPositions[marketId] = {
      marketId,
      yes: p.yes,
      no: p.no,
      yesCostTotal:
        existing && existing.yes === p.yes
          ? existing.yesCostTotal
          : existing && existing.yes > 0
            ? Math.round((existing.yesCostTotal / existing.yes) * p.yes)
            : p.yes * yesMark,
      noCostTotal:
        existing && existing.no === p.no
          ? existing.noCostTotal
          : existing && existing.no > 0
            ? Math.round((existing.noCostTotal / existing.no) * p.no)
            : p.no * noMark,
    };
  }

  // Keep other users' simulated/resting book orders untouched; replace signed-in user's open orders
  const otherOrders = prev.orders.filter((o) => o.userId !== userId);
  const userOpenOrders: Order[] = me.orders.map((o) => ({
    id: String(o.id),
    userId,
    marketId: String(o.market_id),
    side: o.side,
    price: o.price,
    qty: o.remaining,
    remaining: o.remaining,
    status: 'open',
    createdAt: Date.now(),
  }));

  const nextLedger: LedgerEntry[] = me.history.map((h, idx) => {
    const createdMs = h.created > 1e12 ? h.created : Math.round(h.created * 1000);
    return {
      id: `be_led_${createdMs}_${idx}`,
      kind: mapLedgerKind(h.kind),
      amount: h.amount,
      ref: h.kind,
      method: mapLedgerKind(h.kind) === 'deposit' || mapLedgerKind(h.kind) === 'withdraw' ? 'momo' : undefined,
      createdAt: createdMs,
    };
  });

  const nextNotifications = notifications
    ? notifications.map((n) => ({ ...n, userId }))
    : prev.notifications;

  return {
    ...prev,
    user: {
      id: userId,
      name: me.name,
      phone: me.phone,
      isAdmin: Boolean(me.is_admin),
      balance: me.balance,
      dailyDepositLimit: me.deposit_limit,
      depositedToday: prev.user.id === userId ? prev.user.depositedToday : 0,
      onBreak: me.excluded_until * 1000 > Date.now(),
      signedIn: true,
      phoneVerified: Boolean(me.phone_verified),
    },
    positions: nextPositions,
    orders: [...userOpenOrders, ...otherOrders],
    ledger: nextLedger,
    notifications: nextNotifications,
  };
}
