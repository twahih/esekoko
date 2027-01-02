import type { Market, Side } from '../../types';

export type PortfolioTab = 'open' | 'orders' | 'settled' | 'history';
export type PortfolioSortOption = 'newest' | 'value' | 'pnl' | 'payout' | 'closing';
export type PortfolioRange = '1D' | '1W' | '1M' | 'All';
export type ActivityFilter = 'all' | 'trades' | 'cash';

export interface PortfolioPositionRow {
  key: string;
  eventKey: string;
  eventName: string;
  outcomeName: string;
  market: Market;
  side: Side;
  qty: number;
  availableToSell: number;
  reservedSell: number;
  /** Exact unrounded average contract price excluding fees (e.g. 53.6). */
  avgPrice: number | null;
  /** Total cost excluding buy fees. */
  costExFee: number | null;
  /** Buy fees paid for remaining contracts. */
  feesPaid: number | null;
  /** Total remaining cost INCLUDING buy fees (used for all P/L formulas). */
  totalCost: number | null;
  /** Current mark price (0..100) or null if unpriced. */
  markPrice: number | null;
  /** Market value = qty × markPrice, or null if no mark price. */
  marketValue: number | null;
  /** Unrealized P/L = marketValue − totalCost (fees included). */
  unrealizedPnl: number | null;
  unrealizedPnlPct: number | null;
  bestBid: number | null;
  /** Cash-out estimate = Σ(bid × fillable) − sell fees. */
  cashoutEstimate: number | null;
  cashoutFee: number | null;
  cashoutContracts: number;
  cashoutPartial: boolean;
  cashoutPnl: number | null;
  cashoutPnlPct: number | null;
  payoutIfRight: number;
  profitIfRight: number | null;
  mostYouCanLose: number | null;
  isOpenForTrading: boolean;
  statusLabel: string;
  closesAt: number;
  newestTs: number;
  entryPricePoint?: number | null;
}

export interface PortfolioActivityEntry {
  key: string;
  kind: 'buy' | 'sell' | 'settlement' | 'deposit' | 'withdrawal' | 'refund' | 'fee' | 'other';
  category: 'trade' | 'cash';
  ts: number;
  title: string;
  detail: string;
  amount: number;
  amountLabel: string;
  positive: boolean;
  referenceId?: string;
  marketTitle?: string;
  qty?: number;
  price?: number;
  fee?: number;
  balanceBefore?: number;
  balanceAfter?: number;
  status?: string;
}

export interface PortfolioChartPoint {
  ts: number;
  value: number;
  isDeposit?: boolean;
  depositAmount?: number;
}
