import { PAYOUT } from '../../../shared/stateSelectors';

export type OrderMode = 'rwf' | 'contracts' | 'limit';
export type ExpirationTif = 'gtc' | 'ioc' | 'fok';

export const PRESET_AMOUNTS = [1000, 5000, 10000, 25000];
export const PRESET_CONTRACTS = [10, 25, 50, 100];
export const ONE_CLICK_STORAGE_KEY = 'esekoko:nba-ticket-one-click';

export const EXPIRATION_LABELS: Record<ExpirationTif, string> = {
  gtc: "Good 'til canceled",
  ioc: 'Immediate or cancel',
  fok: 'Fill or kill',
};

export const EXPIRATION_OPTIONS: {
  value: ExpirationTif;
  label: string;
  badge: string;
  description: string;
}[] = [
  {
    value: 'gtc',
    label: "Good 'til canceled",
    badge: 'GTC',
    description: 'Stays open until filled or canceled',
  },
  {
    value: 'ioc',
    label: 'Immediate or cancel',
    badge: 'IOC',
    description: 'Fills available size now, cancels rest',
  },
  {
    value: 'fok',
    label: 'Fill or kill',
    badge: 'FOK',
    description: 'Fills 100% immediately or cancels all',
  },
];

export const MODE_LABELS: Record<OrderMode, string> = {
  rwf: 'RWF amount',
  contracts: 'Contracts',
  limit: 'Limit order',
};

export const MODE_DESCRIPTIONS: Record<OrderMode, string> = {
  rwf: 'Spend a fixed RWF budget',
  contracts: 'Pick number of shares',
  limit: 'Set your exact price',
};

export function readInitialOneClick(): boolean {
  try {
    return window.localStorage.getItem(ONE_CLICK_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function formatMult(ask: number): string {
  if (ask <= 0) return '—';
  const m = PAYOUT / ask;
  return `${m >= 10 ? m.toFixed(1) : m.toFixed(2)}x`;
}
