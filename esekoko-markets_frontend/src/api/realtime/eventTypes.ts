export type RealtimeEventType =
  | 'orderbook.updated'
  | 'market.price_changed'
  | 'market.status_changed'
  | 'trade.executed'
  | 'order.updated'
  | 'portfolio.updated'
  | 'wallet.transaction_updated'
  | 'notification.created'
  | 'suggestion.updated'
  | 'system.status';

export type ActiveTransport = 'ws' | 'sse' | 'polling' | 'none';

export type ConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'polling'
  | 'degraded'
  | 'closed';

/** Unified internal event envelope produced by WebSockets, SSE, and Polling alike. */
export interface ExchangeEvent<T = unknown> {
  type: RealtimeEventType;
  entity_id: string;
  timestamp: string; // ISO-8601 UTC
  data: T;
  event_id?: string;
  source?: 'live' | 'simulated';
}

export interface RealtimeSnapshot {
  status: ConnectionStatus;
  transport: ActiveTransport;
  lastEventAt: number | null;
  reconnectAttempt: number;
  isStale: boolean;
  dedupedCount: number;
}

export type EventHandler<T = unknown> = (event: ExchangeEvent<T>) => void;
