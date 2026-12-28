import type { AlertDirection, Market, PriceAlert, Side } from './types';

export const PRICE_ALERTS_KEY = 'esekoko_price_alerts';

export type BrowserPushStatus = 'unsupported' | 'default' | 'granted' | 'denied';

export function clampProbability(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.max(1, Math.min(99, Math.round(value)));
}

export function getProbabilityForSide(market: Pick<Market, 'lastYesPrice'>, side: Side): number {
  const yesProb = clampProbability(market.lastYesPrice);
  return side === 'yes' ? yesProb : clampProbability(100 - yesProb);
}

export function createPriceAlert(params: {
  userId: string;
  market: Market;
  marketTitle: string;
  side: Side;
  direction: AlertDirection;
  targetProbability: number;
  pushEnabled: boolean;
  now?: number;
}): PriceAlert {
  const ts = params.now ?? Date.now();
  return {
    id: `alert_${ts}_${Math.random().toString(36).slice(2, 8)}`,
    userId: params.userId,
    marketId: params.market.id,
    marketTitle: params.marketTitle,
    side: params.side,
    direction: params.direction,
    targetProbability: clampProbability(params.targetProbability),
    createdAt: ts,
    status: 'active',
    pushEnabled: params.pushEnabled,
  };
}

export function shouldAlertTrigger(
  alert: PriceAlert,
  market: Pick<Market, 'lastYesPrice'>
): boolean {
  if (alert.status !== 'active') return false;
  const current = getProbabilityForSide(market, alert.side);
  if (alert.direction === 'above') {
    return current >= alert.targetProbability;
  }
  return current <= alert.targetProbability;
}

export interface AlertEvaluationResult {
  updatedAlerts: PriceAlert[];
  triggered: Array<{ alert: PriceAlert; currentProbability: number }>;
}

/**
 * Evaluates active alerts for the given user against current market probabilities.
 * Each triggered alert transitions once to `status: 'triggered'` to prevent repeat spam.
 */
export function evaluatePriceAlerts(
  alerts: PriceAlert[],
  markets: Market[],
  userId: string,
  now = Date.now()
): AlertEvaluationResult {
  const marketById = new Map(markets.map((m) => [m.id, m]));
  const triggered: Array<{ alert: PriceAlert; currentProbability: number }> = [];
  let changed = false;

  const updatedAlerts = alerts.map((alert) => {
    if (alert.userId !== userId || alert.status !== 'active') return alert;
    const market = marketById.get(alert.marketId);
    if (!market) return alert;
    if (!shouldAlertTrigger(alert, market)) return alert;

    changed = true;
    const currentProbability = getProbabilityForSide(market, alert.side);
    const next: PriceAlert = {
      ...alert,
      status: 'triggered',
      triggeredAt: now,
    };
    triggered.push({ alert: next, currentProbability });
    return next;
  });

  return {
    updatedAlerts: changed ? updatedAlerts : alerts,
    triggered,
  };
}

export function loadPriceAlerts(): PriceAlert[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(PRICE_ALERTS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is PriceAlert =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.userId === 'string' &&
        typeof item.marketId === 'string' &&
        (item.side === 'yes' || item.side === 'no') &&
        (item.direction === 'above' || item.direction === 'below') &&
        typeof item.targetProbability === 'number' &&
        (item.status === 'active' || item.status === 'triggered' || item.status === 'paused')
    );
  } catch {
    return [];
  }
}

export function savePriceAlerts(alerts: PriceAlert[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PRICE_ALERTS_KEY, JSON.stringify(alerts));
  } catch {
    // ignore storage quota errors
  }
}

export function getBrowserPushStatus(): BrowserPushStatus {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  const perm = window.Notification.permission;
  if (perm === 'granted' || perm === 'denied' || perm === 'default') {
    return perm;
  }
  return 'default';
}

export async function requestBrowserPushPermission(): Promise<BrowserPushStatus> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await window.Notification.requestPermission();
    if (result === 'granted' || result === 'denied' || result === 'default') {
      return result;
    }
    return getBrowserPushStatus();
  } catch {
    return getBrowserPushStatus();
  }
}

export function sendBrowserPushNotification(
  title: string,
  body: string,
  onClick?: () => void
): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (window.Notification.permission !== 'granted') return false;
  try {
    const notification = new window.Notification(title, {
      body,
      tag: `esekoko-alert-${Date.now()}`,
      icon: '/logo/mark.svg',
    });
    if (onClick) {
      notification.onclick = () => {
        try {
          window.focus();
        } catch {
          // ignore focus restrictions in iframes
        }
        onClick();
        notification.close();
      };
    }
    return true;
  } catch {
    return false;
  }
}
