import type { ApiConfig } from '../config/apiConfig';
import type {
  ActiveTransport,
  ConnectionStatus,
  EventHandler,
  ExchangeEvent,
  RealtimeEventType,
  RealtimeSnapshot,
} from './eventTypes';

export interface RealtimeClientOptions {
  config: ApiConfig['realtime'];
  liveEnabled: boolean;
  onPoll?: () => Promise<ExchangeEvent[] | void>;
  onResync?: () => Promise<void> | void;
  wsFactory?: (url: string) => WebSocket;
  sseFactory?: (url: string) => EventSource;
}

const MAX_SEEN_IDS = 500;

export class RealtimeClient {
  private readonly opts: RealtimeClientOptions;
  private status: ConnectionStatus = 'idle';
  private transport: ActiveTransport = 'none';
  private ws: WebSocket | null = null;
  private sse: EventSource | null = null;
  private pollTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private reconnectAttempt = 0;
  private lastEventAt: number | null = null;
  private dedupedCount = 0;
  private seenKeys: string[] = [];
  private seenSet = new Set<string>();
  private closed = false;
  private hasConnectedOnce = false;
  private readonly channels = new Set<string>();
  private readonly handlers = new Map<RealtimeEventType | '*', Set<EventHandler>>();
  private readonly statusListeners = new Set<(snap: RealtimeSnapshot) => void>();

  constructor(opts: RealtimeClientOptions) {
    this.opts = opts;
  }

  getSnapshot(): RealtimeSnapshot {
    const isStale =
      this.lastEventAt !== null &&
      Date.now() - this.lastEventAt > this.opts.config.staleAfterMs;
    return {
      status: this.status,
      transport: this.transport,
      lastEventAt: this.lastEventAt,
      reconnectAttempt: this.reconnectAttempt,
      isStale,
      dedupedCount: this.dedupedCount,
    };
  }

  onStatusChange(listener: (snap: RealtimeSnapshot) => void): () => void {
    this.statusListeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private emitStatus(status: ConnectionStatus, transport: ActiveTransport = this.transport) {
    this.status = status;
    this.transport = transport;
    const snap = this.getSnapshot();
    for (const listener of this.statusListeners) {
      listener(snap);
    }
  }

  subscribe(
    type: RealtimeEventType | '*',
    handler: EventHandler,
    channel?: string
  ): () => void {
    if (!this.handlers.has(type)) {
      this.handlers.set(type, new Set());
    }
    this.handlers.get(type)!.add(handler);
    if (channel && !this.channels.has(channel)) {
      this.channels.add(channel);
      this.sendWs({ action: 'subscribe', channel });
    }
    return () => {
      this.handlers.get(type)?.delete(handler);
      if (channel && this.channels.has(channel)) {
        this.channels.delete(channel);
        this.sendWs({ action: 'unsubscribe', channel });
      }
    };
  }

  /** Compute capped exponential backoff with +/- 20% jitter */
  computeBackoffMs(attempt: number): number {
    const base = Math.min(
      this.opts.config.reconnectMaxMs,
      this.opts.config.reconnectBaseMs * Math.pow(2, Math.max(0, attempt - 1))
    );
    const jitter = base * 0.2 * (Math.random() * 2 - 1);
    return Math.max(250, Math.round(base + jitter));
  }

  /** Public ingest helper used by WS, SSE, Polling, and unit tests. */
  ingest(event: ExchangeEvent): boolean {
    const dedupeKey =
      event.event_id ?? `${event.type}:${event.entity_id}:${event.timestamp}`;
    if (this.seenSet.has(dedupeKey)) {
      this.dedupedCount += 1;
      return false;
    }
    this.seenSet.add(dedupeKey);
    this.seenKeys.push(dedupeKey);
    if (this.seenKeys.length > MAX_SEEN_IDS) {
      const oldest = this.seenKeys.shift();
      if (oldest) this.seenSet.delete(oldest);
    }
    this.lastEventAt = Date.now();
    const typed = this.handlers.get(event.type);
    if (typed) {
      for (const h of typed) h(event);
    }
    const wildcard = this.handlers.get('*');
    if (wildcard) {
      for (const h of wildcard) h(event);
    }
    return true;
  }

  private sendWs(payload: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === 1) {
      try {
        this.ws.send(JSON.stringify(payload));
      } catch {
        // ignore transient send errors
      }
    }
  }

  start(): void {
    this.closed = false;
    const pref = this.opts.config.transport;
    if (pref === 'off' || !this.opts.liveEnabled) {
      this.emitStatus('idle', 'none');
      return;
    }
    if (pref === 'ws') {
      this.connectWebSocket();
      return;
    }
    if (pref === 'sse') {
      this.connectSse();
      return;
    }
    if (pref === 'polling') {
      this.startPolling();
      return;
    }
    // The backend exposes SSE, not a WebSocket endpoint.
    if (typeof EventSource !== 'undefined' || this.opts.sseFactory) {
      this.connectSse();
    } else {
      this.startPolling();
    }
  }

  private connectWebSocket(): void {
    this.teardownTransports();
    this.emitStatus(this.hasConnectedOnce ? 'reconnecting' : 'connecting', 'ws');
    try {
      const ws = this.opts.wsFactory
        ? this.opts.wsFactory(this.opts.config.wsUrl)
        : new WebSocket(this.opts.config.wsUrl);
      this.ws = ws;

      ws.onopen = () => {
        if (this.closed) return;
        const wasReconnect = this.hasConnectedOnce;
        this.hasConnectedOnce = true;
        this.reconnectAttempt = 0;
        this.emitStatus('connected', 'ws');
        for (const ch of this.channels) {
          this.sendWs({ action: 'subscribe', channel: ch });
        }
        this.startHeartbeat();
        if (wasReconnect && this.opts.onResync) {
          void Promise.resolve(this.opts.onResync()).catch(() => {
            this.emitStatus('degraded', 'ws');
          });
        }
      };

      ws.onmessage = (evt) => {
        if (this.closed) return;
        try {
          const parsed = JSON.parse(String(evt.data)) as ExchangeEvent | { type: 'pong' };
          if ((parsed as { type: string }).type === 'pong') {
            this.lastEventAt = Date.now();
            return;
          }
          if (parsed && 'entity_id' in parsed && 'timestamp' in parsed) {
            this.ingest({ ...parsed, source: 'live' });
          }
        } catch {
          // ignore malformed frames
        }
      };

      ws.onerror = () => {
        if (this.closed) return;
        this.scheduleReconnectOrFallback('sse');
      };

      ws.onclose = () => {
        if (this.closed) return;
        this.stopHeartbeat();
        this.scheduleReconnectOrFallback('sse');
      };
    } catch {
      this.scheduleReconnectOrFallback('sse');
    }
  }

  private connectSse(): void {
    if (typeof EventSource === 'undefined' && !this.opts.sseFactory) {
      this.startPolling();
      return;
    }
    this.teardownTransports();
    this.emitStatus(this.hasConnectedOnce ? 'reconnecting' : 'connecting', 'sse');
    try {
      const sse = this.opts.sseFactory
        ? this.opts.sseFactory(this.opts.config.sseUrl)
        : new EventSource(this.opts.config.sseUrl, { withCredentials: true });
      this.sse = sse;

      sse.onopen = () => {
        if (this.closed) return;
        const wasReconnect = this.hasConnectedOnce;
        this.hasConnectedOnce = true;
        this.reconnectAttempt = 0;
        this.emitStatus('connected', 'sse');
        if (wasReconnect && this.opts.onResync) {
          void Promise.resolve(this.opts.onResync()).catch(() => {
            this.emitStatus('degraded', 'sse');
          });
        }
      };

      sse.onmessage = (evt) => {
        if (this.closed) return;
        try {
          const parsed = JSON.parse(String(evt.data)) as ExchangeEvent;
          if (parsed && parsed.type && parsed.entity_id) {
            this.ingest({ ...parsed, source: 'live' });
          }
        } catch {
          // ignore non-JSON messages
        }
      };

      sse.addEventListener?.('markets', (evt: Event) => {
        if (this.closed) return;
        try {
          const rawData = (evt as MessageEvent).data;
          const rows = JSON.parse(String(rawData)) as Array<{
            id: number | string;
            last?: number | null;
            history?: Array<[number, number]>;
            ask_yes?: number | null;
            ask_no?: number | null;
            best_yes_bid?: number | null;
            best_no_bid?: number | null;
            midpoint_yes?: number | null;
            status?: string;
            volume?: number;
          }>;
          if (!Array.isArray(rows)) return;
          const ts = new Date().toISOString();
          for (const row of rows) {
            const price =
              row.midpoint_yes ??
              row.last ??
              row.ask_yes ??
              (row.ask_no != null ? 100 - row.ask_no : undefined);
            this.ingest({
              type: 'market.price_changed',
              entity_id: String(row.id),
              timestamp: ts,
              data: {
                ...(price !== undefined ? { lastYesPrice: price } : {}),
                lastTradeYes: row.last ?? null,
                ...(Array.isArray(row.history) ? { history: row.history } : {}),
                askYes: row.ask_yes,
                askNo: row.ask_no,
                bestYesBid: row.best_yes_bid ?? null,
                bestNoBid: row.best_no_bid ?? null,
                midpointYes: row.midpoint_yes ?? null,
                status: row.status ?? 'open',
                volume: row.volume ?? 0,
              },
              source: 'live',
            });
          }
        } catch {
          // ignore malformed market snapshot frames
        }
      });

      sse.onerror = () => {
        if (this.closed) return;
        try {
          sse.close();
        } catch {
          // ignore
        }
        this.scheduleReconnectOrFallback('polling');
      };
    } catch {
      this.startPolling();
    }
  }

  startPolling(): void {
    this.teardownTransports();
    this.emitStatus('polling', 'polling');
    let recovering = this.hasConnectedOnce;
    const tick = async () => {
      if (this.closed) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      if (!this.opts.onPoll) return;
      try {
        const events = await this.opts.onPoll();
        if (Array.isArray(events)) {
          for (const e of events) this.ingest(e);
        }
        this.hasConnectedOnce = true;
        if (recovering) {
          recovering = false;
          this.emitStatus('polling', 'polling');
          await this.opts.onResync?.();
        }
      } catch {
        recovering = true;
        this.emitStatus('degraded', 'polling');
      }
    };
    void tick();
    this.pollTimer = setInterval(() => {
      void tick();
    }, this.opts.config.pollingIntervalMs);
  }

  private scheduleReconnectOrFallback(fallback: 'sse' | 'polling'): void {
    if (this.reconnectTimer || this.closed) return;
    this.reconnectAttempt += 1;
    if (this.reconnectAttempt >= 3 && this.opts.config.transport === 'auto') {
      this.reconnectAttempt = 0;
      if (fallback === 'sse') {
        this.connectSse();
      } else {
        this.startPolling();
      }
      return;
    }
    const wait = this.computeBackoffMs(this.reconnectAttempt);
    this.emitStatus('reconnecting', this.transport);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.closed) return;
      if (this.transport === 'sse') this.connectSse();
      else this.connectWebSocket();
    }, wait);
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      this.sendWs({ type: 'ping', ts: Date.now() });
    }, this.opts.config.heartbeatIntervalMs);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private teardownTransports(): void {
    this.stopHeartbeat();
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    if (this.sse) {
      this.sse.onopen = null;
      this.sse.onmessage = null;
      this.sse.onerror = null;
      try {
        this.sse.close();
      } catch {
        // ignore
      }
      this.sse = null;
    }
  }

  stop(): void {
    this.closed = true;
    this.teardownTransports();
    this.emitStatus('closed', 'none');
  }
}
