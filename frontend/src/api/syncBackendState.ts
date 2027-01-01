import type { AppNotification, ExchangeState, LedgerEntry, Order, Position } from '../types';
import { toTimestampMs } from '../utils/time';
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
    if (p.yes <= 0 && p.no <= 0) continue;
    nextPositions[marketId] = {
      marketId,
      yes: p.yes,
      no: p.no,
      yesCostTotal: p.yes === 0 ? 0 : (p.yes_cost_total ?? null),
      noCostTotal: p.no === 0 ? 0 : (p.no_cost_total ?? null),
      yesFeeTotal: p.yes === 0 ? 0 : (p.yes_fee_total ?? null),
      noFeeTotal: p.no === 0 ? 0 : (p.no_fee_total ?? null),
      yesCostInclFee: p.yes === 0 ? 0 : (p.yes_cost_incl_fee ?? null),
      noCostInclFee: p.no === 0 ? 0 : (p.no_cost_incl_fee ?? null),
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
    createdAt: toTimestampMs(o.created) ?? 0,
  }));

  const remainingPayments = (me.payments ?? []).map((p, idx) => ({
    idx,
    direction: p.direction === 'deposit' ? 'deposit' : 'withdraw',
    amount: Math.abs(p.amount),
    rail: (p.rail ?? 'momo') as LedgerEntry['method'],
    accountHint: p.account_hint ?? undefined,
    createdMs: toTimestampMs(p.created) ?? 0,
    used: false,
  }));

  const nextLedger: LedgerEntry[] = me.history.map((h, idx) => {
    const createdMs = toTimestampMs(h.created) ?? 0;
    const kind = mapLedgerKind(h.kind);
    let method: LedgerEntry['method'] | undefined;
    let accountHint: string | undefined;
    if (kind === 'deposit' || kind === 'withdraw') {
      const absAmt = Math.abs(h.amount);
      let bestIdx = -1;
      let bestDiff = Infinity;
      for (let i = 0; i < remainingPayments.length; i += 1) {
        const cand = remainingPayments[i];
        if (cand.used || cand.direction !== kind || cand.amount !== absAmt) continue;
        const diff = Math.abs(cand.createdMs - createdMs);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestIdx = i;
        }
      }
      if (bestIdx >= 0) {
        remainingPayments[bestIdx].used = true;
        method = remainingPayments[bestIdx].rail;
        accountHint = remainingPayments[bestIdx].accountHint;
      } else {
        method = 'momo';
      }
    }
    return {
      id: `be_led_${createdMs}_${idx}`,
      kind,
      amount: h.amount,
      ref: h.kind,
      method,
      accountHint,
      createdAt: createdMs,
    };
  });

  const prevReadIds =
    prev.user.id === userId
      ? new Set(prev.notifications.filter((n) => n.read).map((n) => n.id))
      : new Set<string>();
  const nextNotifications = notifications
    ? notifications.map((n) => ({ ...n, userId, read: Boolean(n.read || prevReadIds.has(n.id)) }))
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
      depositedToday:
        typeof me.deposited_today === 'number'
          ? me.deposited_today
          : prev.user.id === userId
            ? prev.user.depositedToday
            : 0,
      onBreak: me.excluded_until * 1000 > Date.now(),
      signedIn: true,
      phoneVerified: Boolean(me.phone_verified),
      kycStatus: me.kyc_status,
    },
    positions: nextPositions,
    orders: [...userOpenOrders, ...otherOrders],
    ledger: nextLedger,
    notifications: nextNotifications,
  };
}
