import type { OrderRow, TradeRow } from './core';

export interface TradingOverviewResponse {
  mode: string;
  emergency_stop: boolean;
  liquidity_desk_enabled: boolean;
  liquidity_desk_balance: number;
  open_markets: number;
  paused_markets: number;
  open_orders: number;
  open_trader_orders: number;
  open_lp_orders: number;
  partial_fills: number;
  trades_24h: number;
  contracts_traded_24h: number;
  lp_configured_markets: number;
  lp_quoting_markets: number;
  mm_statuses: Record<string, number>;
  exceptions_count: number;
  categories: Array<{
    category: string;
    open_count: number;
    lp_configured_count: number;
    lp_quoting_count: number;
    trader_resting_count: number;
  }>;
}

export interface AdminOrderDetailResponse {
  order: OrderRow & {
    market_category: string;
    closes_at: number;
    reserved_estimate: number;
  };
  fills: Array<{
    id: number;
    yes_price: number;
    qty: number;
    taker_order: number;
    maker_order: number;
    role: 'taker' | 'maker';
    counterparty_id: number;
    counterparty_name: string;
    counterparty_is_bot: boolean;
    created: number;
  }>;
  ledger: Array<{
    id: number;
    user_id: number | null;
    account: string;
    amount: number;
    kind: string;
    ref: string | null;
    created: number;
  }>;
}

export interface AdminTradeDetailResponse {
  trade: TradeRow & {
    market_category: string;
    market_status: string;
    taker_side: string;
    taker_limit_price: number;
    taker_qty: number;
    maker_side: string;
    maker_limit_price: number;
    maker_qty: number;
  };
  ledger: Array<{
    id: number;
    user_id: number | null;
    account: string;
    amount: number;
    kind: string;
    ref: string | null;
    created: number;
  }>;
}

export type LiquidityMode = 'disabled' | 'manual' | 'automated' | 'hybrid';
export type LiquidityProfileStatus = 'active' | 'paused' | 'disabled';

export interface LiquidityProfileRow {
  id: number;
  profile_key: string;
  name: string;
  description: string;
  category_scope: string;
  mode: LiquidityMode;
  default_fair_price: number;
  spread: number;
  quote_size: number;
  max_order_size: number | null;
  inventory_cap: number;
  max_loss: number;
  replenishment_enabled: boolean;
  is_default: boolean;
  status: LiquidityProfileStatus;
  assigned_markets?: number;
  overridden_markets?: number;
  created_at: number;
  updated_at: number;
}

export interface LiquidityProfilePayload {
  profile_key?: string;
  name: string;
  description?: string;
  category_scope: string;
  mode: LiquidityMode;
  default_fair_price: number;
  spread: number;
  quote_size: number;
  max_order_size: number | null;
  inventory_cap: number;
  max_loss: number;
  replenishment_enabled: boolean;
  is_default: boolean;
  status?: LiquidityProfileStatus;
  reason?: string;
}

export interface LiquidityAssignPayload {
  profile_id: number;
  scope: 'market_ids' | 'category' | 'all_open';
  category?: string;
  market_ids?: number[];
  override_existing: boolean;
  dry_run: boolean;
  reason?: string;
}

export interface LiquidityAssignResponse {
  dry_run: boolean;
  updated_count?: number;
  will_update?: Array<{ market_id: number; title: string; category: string }>;
  skipped_override: Array<{ market_id: number; title: string; reason: string }>;
  skipped_closed: Array<{ market_id: number; title: string; reason: string }>;
}

export interface LiquidityMarketMatrixRow {
  market_id: number;
  title: string;
  category: string;
  status: string;
  closes_at: number;
  max_order_size: number | null;
  halt_reason: string;
  best_yes_bid: number | null;
  best_no_bid: number | null;
  best_yes_ask: number | null;
  live_spread: number | null;
  trader_orders: number;
  trader_depth: number;
  lp_orders: number;
  lp_depth: number;
  configured: boolean;
  profile_id: number | null;
  profile_name: string | null;
  profile_key: string | null;
  mode: LiquidityMode;
  enabled: boolean;
  paused: boolean;
  override_profile: boolean;
  fair_price: number | null;
  spread: number | null;
  size: number | null;
  mm_max_order_size: number | null;
  inventory_cap: number | null;
  inventory_yes: number;
  inventory_no: number;
  max_loss: number | null;
  loss_used: number;
  remaining_headroom: number;
  replenishment_enabled: boolean;
  last_refreshed_at: number | null;
  last_status: string;
  last_reason: string;
}

export interface LiquidityMarketsMatrixResponse {
  enabled: boolean;
  balance: number;
  markets: LiquidityMarketMatrixRow[];
}

export interface MarketLiquidityConfigPayload {
  profile_id: number | null;
  mode: LiquidityMode;
  enabled: boolean;
  paused: boolean;
  override_profile: boolean;
  fair_price: number;
  spread: number;
  size: number;
  max_order_size: number | null;
  inventory_cap: number;
  max_loss: number;
  replenishment_enabled: boolean;
  reason?: string;
}

export interface LiquidityQuotePreviewRequest {
  market_id?: number | null;
  fair_price: number;
  spread: number;
  size: number;
  inventory_cap: number;
  max_loss: number;
}

export interface LiquidityQuotePreviewResponse {
  market_id: number | null;
  fair_price: number;
  spread: number;
  requested_size: number;
  effective_fair_price?: number;
  yes_bid: number;
  no_bid: number;
  ask_yes: number;
  ask_no: number;
  yes_qty: number;
  no_qty: number;
  yes_cost: number;
  no_cost: number;
  projected_yes_loss: number;
  projected_no_loss: number;
  reserved_risk?: number;
  remaining_headroom: number;
  effective_budget: number;
  warning: string | null;
}

export interface TradingRiskCapacityResponse {
  emergency_stop: boolean;
  lp_capital_balance: number;
  lp_collateral_reserved: number;
  lp_total_max_loss: number;
  lp_total_loss_used: number;
  participant_cash_total: number;
  exchange_collateral_pool: number;
  market_limits: Array<{
    id: number;
    title: string;
    category: string;
    status: string;
    max_order_size: number | null;
    halt_reason: string;
  }>;
  participant_limits: Array<{
    user_id: number;
    market_id: number;
    position_limit: number;
    reason: string;
    user_name: string;
    market_title: string;
    created: number;
  }>;
}

export interface TradingAuditItem {
  id: number;
  actor_id: number | null;
  actor_name: string | null;
  action: string;
  target_type: string;
  target_id: number | null;
  reason: string | null;
  outcome: string;
  before: Record<string, unknown> | string | null;
  after: Record<string, unknown> | string | null;
  details_parsed: Record<string, unknown> | string | null;
  created: number;
}
