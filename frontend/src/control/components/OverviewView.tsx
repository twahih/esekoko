import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  formatApiError,
  isApiStatus,
  type AdminMetrics,
  type AdminSettings,
  type AuditV2Row,
  type ControlApi,
  type HealthSourceItem,
  type HealthWorkersResponse,
  type MarketCatalogRow,
  type OrderRow,
  type TradeRow,
} from '../controlApi';
import {
  formatShortEpoch,
  formatSourceName,
  humanizeStatus,
  pluralizeCount,
  sideTextTone,
  statusTextTone,
} from '../format';

export type LiveCadence = 'stream' | '15s' | '30s' | 'manual';

interface OverviewViewProps {
  api: ControlApi;
  metrics: AdminMetrics | null;
  metricsDenied: boolean;
  metricsError: string | null;
  settings: AdminSettings | null;
  workers: HealthWorkersResponse | null;
  lastUpdated: number | null;
  loading: boolean;
  liveCadence?: LiveCadence;
  streamConnected?: boolean;
  streamSequence?: number;
  onLiveCadenceChange?: (cadence: LiveCadence) => void;
  onRefresh: () => void;
  onNavigate: (path: string) => void;
}

type QueueId =
  | 'open_disputes'
  | 'frozen_disputes'
  | 'overdue_publications'
  | 'pending_payments'
  | 'open_suggestions';

interface TriageItem {
  id: string;
  title: string;
  subtitle: string;
  meta: string;
  toneClass: string;
  path: string;
}

function fmtNum(val: number | undefined | null): string {
  if (val === undefined || val === null) return '—';
  return val.toLocaleString('en-US');
}

function formatOperatingEnvironment(settings: AdminSettings | null): {
  modeLabel: string;
  railLabel: string;
} {
  if (!settings) {
    return { modeLabel: 'Checking…', railLabel: '—' };
  }
  const modeLabel =
    settings.mode === 'real'
      ? 'Live exchange'
      : settings.mode === 'hybrid'
        ? 'Hybrid desk'
        : 'Simulation desk';
  const railLabel =
    settings.payment_provider === 'fake'
      ? 'Paper test rail'
      : settings.payment_provider === 'momo'
        ? 'Mobile Money rail'
        : humanizeStatus(settings.payment_provider);
  return { modeLabel, railLabel };
}

function humanizeAuditAction(action: string): string {
  return action
    .replace(/^(admin|market|user|payment|settlement)[._]/i, '')
    .replace(/[._-]/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatConfirmationProgress(
  confirmed: number,
  required: number,
  alwaysManual: boolean
): string {
  if (alwaysManual || required >= 999) {
    return 'Manual';
  }
  return `${confirmed}/${required}`;
}

function extractFeedError(err: unknown): string {
  if (isApiStatus(err, 403)) {
    return 'Restricted for your operator role.';
  }
  return formatApiError(err);
}

export function OverviewView({
  api,
  metrics,
  metricsDenied,
  metricsError,
  settings,
  workers,
  lastUpdated,
  loading,
  liveCadence = 'manual',
  streamConnected = false,
  streamSequence = 0,
  onLiveCadenceChange,
  onRefresh,
  onNavigate,
}: OverviewViewProps) {
  const [closingMarkets, setClosingMarkets] = useState<MarketCatalogRow[]>([]);
  const [marketsError, setMarketsError] = useState<string | null>(null);

  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [ordersError, setOrdersError] = useState<string | null>(null);

  const [trades, setTrades] = useState<TradeRow[]>([]);
  const [tradesError, setTradesError] = useState<string | null>(null);

  const [sources, setSources] = useState<HealthSourceItem[]>([]);
  const [sourcesError, setSourcesError] = useState<string | null>(null);

  const [auditRows, setAuditRows] = useState<AuditV2Row[]>([]);
  const [auditError, setAuditError] = useState<string | null>(null);

  const [tapeTab, setTapeTab] = useState<'trades' | 'orders'>('orders');
  const [feedLoading, setFeedLoading] = useState(false);

  // Quick-triage drawer state
  const [triageQueue, setTriageQueue] = useState<{
    id: QueueId;
    label: string;
    path: string;
  } | null>(null);
  const [triageItems, setTriageItems] = useState<TriageItem[]>([]);
  const [triageLoading, setTriageLoading] = useState(false);
  const [triageError, setTriageError] = useState<string | null>(null);

  const loadDeskFeeds = useCallback(async () => {
    setFeedLoading(true);
    const [marketsRes, ordersRes, tradesRes, sourcesRes, auditRes] =
      await Promise.allSettled([
        api.listMarketsV2({ status: 'open', sort: 'closes_asc', limit: 6 }),
        api.listOrders({ limit: 6 }),
        api.listTrades({ limit: 6 }),
        api.getHealthSources(),
        api.listAuditV2({ source: 'all', limit: 8 }),
      ]);

    if (marketsRes.status === 'fulfilled') {
      setClosingMarkets(marketsRes.value.items);
      setMarketsError(null);
    } else {
      setMarketsError(extractFeedError(marketsRes.reason));
    }

    if (ordersRes.status === 'fulfilled') {
      setOrders(ordersRes.value.items);
      setOrdersError(null);
    } else {
      setOrdersError(extractFeedError(ordersRes.reason));
    }

    if (tradesRes.status === 'fulfilled') {
      setTrades(tradesRes.value.items);
      setTradesError(null);
      if (
        tradesRes.value.items.length > 0 &&
        ordersRes.status === 'fulfilled' &&
        ordersRes.value.items.length === 0
      ) {
        setTapeTab('trades');
      }
    } else {
      setTradesError(extractFeedError(tradesRes.reason));
    }

    if (sourcesRes.status === 'fulfilled') {
      setSources(sourcesRes.value.sources);
      setSourcesError(null);
    } else {
      setSourcesError(extractFeedError(sourcesRes.reason));
    }

    if (auditRes.status === 'fulfilled') {
      setAuditRows(auditRes.value.items);
      setAuditError(null);
    } else {
      setAuditError(extractFeedError(auditRes.reason));
    }

    setFeedLoading(false);
  }, [api]);

  useEffect(() => {
    loadDeskFeeds();
  }, [loadDeskFeeds, streamSequence]);

  function handleFullRefresh() {
    onRefresh();
    loadDeskFeeds();
  }

  async function openQuickTriage(queue: { id: QueueId; label: string; path: string }) {
    setTriageQueue(queue);
    setTriageLoading(true);
    setTriageError(null);
    setTriageItems([]);
    try {
      if (queue.id === 'overdue_publications') {
        const cal = await api.getPublicationCalendar();
        const overdue = cal.calendar.filter((item) => item.overdue_publication).slice(0, 8);
        setTriageItems(
          overdue.map((m) => ({
            id: `overdue-${m.id}`,
            title: `#${m.id} ${m.title}`,
            subtitle: `${m.source ? formatSourceName(m.source) : 'Manual source'} · Expected ${
              m.expected_publication_at ? formatShortEpoch(m.expected_publication_at) : '—'
            }`,
            meta: humanizeStatus(m.status),
            toneClass: statusTextTone(m.status),
            path: `/control/resolutions/${m.id}`,
          }))
        );
      } else if (queue.id === 'open_disputes' || queue.id === 'frozen_disputes') {
        const res = await api.listDisputes({ status: 'open', limit: 8 });
        setTriageItems(
          res.items.map((d) => ({
            id: `dispute-${d.id}`,
            title: `#${d.market_id} ${d.market_title ?? ''}`.trim(),
            subtitle: `Filed by ${d.user_name || `Account #${d.user_id}`} · ${d.reason}`,
            meta: `Dispute #${d.id}`,
            toneClass: 'text-[var(--cc-critical)]',
            path: `/control/resolutions/${d.market_id}`,
          }))
        );
      } else if (queue.id === 'pending_payments') {
        const res = await api.listPayments({ status: 'pending', limit: 8 });
        setTriageItems(
          res.items.map((p) => ({
            id: `pay-${p.id}`,
            title: `${p.user_name || `Account #${p.user_id}`} · ${p.amount.toLocaleString('en-US')} RWF`,
            subtitle: `${humanizeStatus(p.direction)} · ${(p.rail || 'wallet').toUpperCase()} · Ref ${p.reference}`,
            meta: 'Pending',
            toneClass: 'text-[var(--cc-warning)]',
            path: '/control/finance/payments',
          }))
        );
      } else {
        const res = await api.listSuggestions({ status: 'submitted', page_size: 8 });
        setTriageItems(
          res.items.map((s) => ({
            id: `sug-${s.id}`,
            title: s.question,
            subtitle: `${s.category} · Submitted by ${s.author_name}`,
            meta: humanizeStatus(s.status),
            toneClass: statusTextTone(s.status),
            path: '/control/suggestions',
          }))
        );
      }
    } catch (err) {
      setTriageError(formatApiError(err));
    } finally {
      setTriageLoading(false);
    }
  }

  const queues = [
    {
      id: 'open_disputes' as const,
      label: 'Open disputes',
      value: metrics?.open_disputes ?? 0,
      hasData: Boolean(metrics),
      path: '/control/resolutions/disputes',
      hint: 'Settlements paused for dispute review',
      severity: 'critical' as const,
    },
    {
      id: 'frozen_disputes' as const,
      label: 'Frozen past window',
      value: metrics?.frozen_disputes ?? 0,
      hasData: Boolean(metrics),
      path: '/control/resolutions/disputes',
      hint: 'Disputes requiring determination decision',
      severity: 'critical' as const,
    },
    {
      id: 'overdue_publications' as const,
      label: 'Overdue publications',
      value: metrics?.overdue_publications ?? 0,
      hasData: Boolean(metrics),
      path: '/control/resolutions/overdue',
      hint: 'Markets past expected outcome release',
      severity: 'warning' as const,
    },
    {
      id: 'pending_payments' as const,
      label: 'Pending payments',
      value: metrics?.pending_payments ?? 0,
      hasData: Boolean(metrics),
      path: '/control/finance/payments',
      hint: 'Transfers awaiting settlement provider confirmation',
      severity: 'warning' as const,
    },
    {
      id: 'open_suggestions' as const,
      label: 'Open suggestions',
      value: metrics?.open_suggestions ?? 0,
      hasData: Boolean(metrics),
      path: '/control/suggestions',
      hint: 'Community market proposals in intake review',
      severity: 'info' as const,
    },
  ];

  const totalExceptions = metrics
    ? metrics.open_disputes +
      metrics.frozen_disputes +
      metrics.overdue_publications +
      metrics.pending_payments +
      metrics.data_sources_error
    : null;

  const isHalted = settings?.emergency_stop === true;
  const { modeLabel, railLabel } = formatOperatingEnvironment(settings);
  const dueBacklog = workers
    ? workers.due_lifecycle_backlog.overdue_scheduled_opens +
      workers.due_lifecycle_backlog.overdue_closes +
      workers.due_lifecycle_backlog.pending_settlements_ready
    : null;

  const gateBySource = new Map(
    (metrics?.automation_gates ?? []).map((g) => [g.source_key, g])
  );

  return (
    <div className="space-y-6">
      {/* Header & live telemetry cadence */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[20px] font-bold tracking-[-0.02em] text-[var(--cc-ink)]">
            Command Overview
          </h1>
          <p className="mt-0.5 text-[13px] text-[var(--cc-muted)]">
            Exchange operating posture, active exception queues, live market watch, and recent trading activity.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {lastUpdated && (
            <span className="hidden sm:inline-flex items-center gap-1.5 text-[11px] cc-mono text-[var(--cc-subtle)]">
              {streamConnected ? (
                <span
                  className="h-1.5 w-1.5 rounded-full bg-[var(--cc-nominal)]"
                  title="Live stream connected"
                />
              ) : (
                <Clock className="h-3.5 w-3.5" />
              )}
              Updated {formatShortEpoch(lastUpdated)}
            </span>
          )}

          {onLiveCadenceChange && (
            <select
              aria-label="Telemetry refresh cadence"
              value={liveCadence}
              onChange={(e) => onLiveCadenceChange(e.target.value as LiveCadence)}
              className="h-8 px-2.5 cc-input text-[12px] font-medium cursor-pointer"
            >
              <option value="stream">{streamConnected ? 'Live stream' : 'Stream (auto)'}</option>
              <option value="15s">Poll 15s</option>
              <option value="30s">Poll 30s</option>
              <option value="manual">Manual</option>
            </select>
          )}

          <button
            type="button"
            onClick={handleFullRefresh}
            disabled={loading || feedLoading}
            className="inline-flex items-center gap-1.5 h-8 px-3 cc-btn-secondary text-[12px] font-semibold disabled:opacity-60 cursor-pointer cc-transition whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading || feedLoading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Exchange Status Strip */}
      <section aria-label="Exchange operating status" className="cc-card">
        <div className="grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x divide-[var(--cc-border)]">
          <button
            type="button"
            onClick={() => onNavigate('/control/trading?tab=risk')}
            className="px-4 py-3 text-left hover:bg-[var(--cc-surface-hover)] cursor-pointer cc-transition"
          >
            <div className="text-[11px] font-medium text-[var(--cc-subtle)]">Exchange trading</div>
            <div
              className={`mt-0.5 text-[14px] font-bold flex items-center gap-1.5 ${
                isHalted ? 'text-[var(--cc-critical)]' : 'text-[var(--cc-nominal)]'
              }`}
            >
              {isHalted ? (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
              )}
              <span>{settings ? (isHalted ? 'Halted' : 'Active') : 'Checking…'}</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/control/governance/settings')}
            className="px-4 py-3 text-left hover:bg-[var(--cc-surface-hover)] cursor-pointer cc-transition"
          >
            <div className="text-[11px] font-medium text-[var(--cc-subtle)]">Environment & settlement rail</div>
            <div className="mt-0.5 text-[13px] font-semibold text-[var(--cc-ink)] leading-snug">
              <span>{modeLabel}</span>
              <span className="text-[var(--cc-muted)] font-normal"> · {railLabel}</span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/control/markets')}
            className="px-4 py-3 text-left hover:bg-[var(--cc-surface-hover)] cursor-pointer cc-transition"
          >
            <div className="text-[11px] font-medium text-[var(--cc-subtle)]">Open markets & orders</div>
            <div className="mt-0.5 text-[14px] font-bold cc-mono text-[var(--cc-ink)]">
              {metrics
                ? `${fmtNum(metrics.open_markets)} open · ${pluralizeCount(metrics.open_orders, 'order')}`
                : '—'}
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/control/trading?tab=trades')}
            className="px-4 py-3 text-left hover:bg-[var(--cc-surface-hover)] cursor-pointer cc-transition"
          >
            <div className="text-[11px] font-medium text-[var(--cc-subtle)]">24h trades & participants</div>
            <div className="mt-0.5 text-[14px] font-bold cc-mono text-[var(--cc-ink)]">
              {metrics
                ? `${pluralizeCount(metrics.trades_24h, 'trade')} · ${pluralizeCount(metrics.users_total, 'account')}`
                : '—'}
            </div>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('/control/resolutions/overdue')}
            className="px-4 py-3 text-left hover:bg-[var(--cc-surface-hover)] cursor-pointer cc-transition col-span-2 lg:col-span-1"
          >
            <div className="text-[11px] font-medium text-[var(--cc-subtle)]">Open exceptions</div>
            <div
              className={`mt-0.5 text-[14px] font-bold cc-mono ${
                totalExceptions && totalExceptions > 0
                  ? 'text-[var(--cc-warning)]'
                  : 'text-[var(--cc-nominal)]'
              }`}
            >
              {totalExceptions === null
                ? '—'
                : totalExceptions > 0
                  ? `${fmtNum(totalExceptions)} requiring review`
                  : 'All queues clear'}
            </div>
          </button>
        </div>
      </section>

      {metricsDenied && (
        <div className="px-4 py-3 cc-card-subtle text-[12px] text-[var(--cc-muted)]">
          Your operator role has limited visibility into platform-wide counters. Use the navigation rail or{' '}
          <span className="cc-mono">Ctrl+K</span> to open your assigned workspaces.
        </div>
      )}

      {metricsError && !metricsDenied && (
        <div className="px-4 py-3 cc-banner-error text-[12px] flex items-center justify-between gap-3">
          <span>Unable to refresh exchange metrics: {metricsError}</span>
          <button
            type="button"
            onClick={handleFullRefresh}
            className="underline font-semibold cursor-pointer shrink-0"
          >
            Retry
          </button>
        </div>
      )}

      {/* Prioritized Work Queue Strip */}
      <section aria-labelledby="cc-queues-heading" className="cc-card overflow-hidden">
        <div className="px-4 py-3 cc-card-header flex items-center justify-between gap-2">
          <h2 id="cc-queues-heading" className="text-[14px] font-semibold text-[var(--cc-ink)]">
            Operational work queues
          </h2>
          <span className="text-[11px] text-[var(--cc-subtle)]">
            Select an active queue for inline triage or open its workspace
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[var(--cc-border)]">
          {queues.map((item) => {
            const active = item.hasData && item.value > 0;
            const valueColor = !active
              ? 'text-[var(--cc-ink)]'
              : item.severity === 'critical'
                ? 'text-[var(--cc-critical)]'
                : item.severity === 'warning'
                  ? 'text-[var(--cc-warning)]'
                  : 'text-[var(--cc-primary)]';
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => {
                  if (active) {
                    openQuickTriage({ id: item.id, label: item.label, path: item.path });
                  } else {
                    onNavigate(item.path);
                  }
                }}
                className={`p-4 text-left hover:bg-[var(--cc-surface-hover)] cursor-pointer cc-transition flex flex-col justify-between ${
                  triageQueue?.id === item.id
                    ? 'bg-[var(--cc-surface-hover)]'
                    : active
                      ? 'bg-[var(--cc-surface)]'
                      : ''
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-[var(--cc-muted)]">
                    {item.label}
                  </span>
                  {active && (
                    <span
                      className="text-[10px] font-semibold uppercase tracking-[0.05em]"
                      style={{
                        color:
                          item.severity === 'critical'
                            ? 'var(--cc-critical)'
                            : item.severity === 'warning'
                              ? 'var(--cc-warning)'
                              : 'var(--cc-primary)',
                      }}
                    >
                      Triage
                    </span>
                  )}
                </div>
                <div className={`mt-1.5 text-[24px] font-bold cc-mono leading-tight ${valueColor}`}>
                  {item.hasData ? fmtNum(item.value) : '—'}
                </div>
                <div className="mt-1 text-[11px] text-[var(--cc-subtle)]">{item.hint}</div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Main Split Desk: Closing Soon Markets + Live Order/Trade Tape */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Market Watch */}
        <section className="xl:col-span-7 cc-card overflow-hidden flex flex-col">
          <div className="px-4 py-3 cc-card-header flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[14px] font-semibold text-[var(--cc-ink)]">
                Active markets — closing soonest
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/control/markets')}
              className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--cc-primary)] hover:underline cursor-pointer"
            >
              All markets
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="cc-table-head text-[11px] font-semibold">
                  <th className="px-3.5 h-9">Contract</th>
                  <th className="px-3.5 h-9">Category</th>
                  <th className="px-3.5 h-9 whitespace-nowrap">Closes (CAT)</th>
                  <th className="px-3.5 h-9 text-right">Orders</th>
                  <th className="px-3.5 h-9 text-right">Vol</th>
                </tr>
              </thead>
              <tbody className="cc-table-body text-[12px]">
                {marketsError ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-7 text-center">
                      <div className="text-[var(--cc-critical)] font-medium">
                        Unable to load active markets: {marketsError}
                      </div>
                      <button
                        type="button"
                        onClick={loadDeskFeeds}
                        className="mt-2 h-7 px-3 cc-btn-secondary text-[11px] cursor-pointer"
                      >
                        Retry feed
                      </button>
                    </td>
                  </tr>
                ) : closingMarkets.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                      {feedLoading ? 'Loading active markets…' : 'No open markets right now.'}
                    </td>
                  </tr>
                ) : (
                  closingMarkets.map((m) => (
                    <tr
                      key={m.id}
                      onClick={() => onNavigate(`/control/markets/${m.id}`)}
                      className="h-10 cc-table-row cursor-pointer"
                    >
                      <td className="px-3.5 max-w-[300px]">
                        <div className="font-medium text-[var(--cc-ink)] truncate">
                          <span className="cc-mono text-[var(--cc-subtle)] mr-1.5">#{m.id}</span>
                          {m.title}
                        </div>
                      </td>
                      <td className="px-3.5 text-[var(--cc-muted)] whitespace-nowrap">{m.category}</td>
                      <td className="px-3.5 cc-mono text-[var(--cc-muted)] whitespace-nowrap">
                        {formatShortEpoch(m.closes_at)}
                      </td>
                      <td className="px-3.5 text-right cc-mono text-[var(--cc-ink)]">
                        {m.open_order_count}
                      </td>
                      <td className="px-3.5 text-right cc-mono text-[var(--cc-muted)]">
                        {m.trade_volume_contracts}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        {/* Working Orders & Trade Tape */}
        <section className="xl:col-span-5 cc-card overflow-hidden flex flex-col">
          <div className="px-4 py-2.5 cc-card-header flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setTapeTab('orders')}
                className={`h-7 px-2.5 rounded-[5px] text-[12px] cursor-pointer cc-transition ${
                  tapeTab === 'orders' ? 'cc-tab-active' : 'cc-tab-idle font-medium'
                }`}
              >
                Recent orders
              </button>
              <button
                type="button"
                onClick={() => setTapeTab('trades')}
                className={`h-7 px-2.5 rounded-[5px] text-[12px] cursor-pointer cc-transition ${
                  tapeTab === 'trades' ? 'cc-tab-active' : 'cc-tab-idle font-medium'
                }`}
              >
                Execution tape
              </button>
            </div>
            <button
              type="button"
              onClick={() => onNavigate(`/control/trading?tab=${tapeTab}`)}
              className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--cc-primary)] hover:underline cursor-pointer"
            >
              Trading desk
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto flex-1">
            {tapeTab === 'orders' ? (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="cc-table-head text-[11px] font-semibold">
                    <th className="px-3.5 h-9">Market / Trader</th>
                    <th className="px-3.5 h-9">Side</th>
                    <th className="px-3.5 h-9 text-right">Price</th>
                    <th className="px-3.5 h-9 text-right">Qty</th>
                    <th className="px-3.5 h-9 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="cc-table-body text-[12px]">
                  {ordersError ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-7 text-center">
                        <div className="text-[var(--cc-critical)] font-medium">
                          Unable to load working orders: {ordersError}
                        </div>
                        <button
                          type="button"
                          onClick={loadDeskFeeds}
                          className="mt-2 h-7 px-3 cc-btn-secondary text-[11px] cursor-pointer"
                        >
                          Retry feed
                        </button>
                      </td>
                    </tr>
                  ) : orders.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                        {feedLoading ? 'Loading orders…' : 'No recent orders recorded.'}
                      </td>
                    </tr>
                  ) : (
                    orders.map((o) => (
                      <tr
                        key={o.id}
                        onClick={() => onNavigate(`/control/markets/${o.market_id}`)}
                        className="h-10 cc-table-row cursor-pointer"
                      >
                        <td className="px-3.5 max-w-[180px]">
                          <div className="font-medium text-[var(--cc-ink)] truncate">
                            <span className="cc-mono text-[var(--cc-subtle)] mr-1">#{o.market_id}</span>
                            {o.user_name}
                          </div>
                        </td>
                        <td className={`px-3.5 cc-mono font-semibold ${sideTextTone(o.side)}`}>
                          {o.side.toUpperCase()}
                        </td>
                        <td className="px-3.5 text-right cc-mono text-[var(--cc-ink)] whitespace-nowrap">
                          {o.price} RWF
                        </td>
                        <td className="px-3.5 text-right cc-mono text-[var(--cc-muted)]">
                          {o.filled}/{o.qty}
                        </td>
                        <td className={`px-3.5 text-right font-medium ${statusTextTone(o.status)}`}>
                          {humanizeStatus(o.status)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="cc-table-head text-[11px] font-semibold">
                    <th className="px-3.5 h-9">Market</th>
                    <th className="px-3.5 h-9 text-right">YES price</th>
                    <th className="px-3.5 h-9 text-right">Contracts</th>
                    <th className="px-3.5 h-9 text-right">Time (CAT)</th>
                  </tr>
                </thead>
                <tbody className="cc-table-body text-[12px]">
                  {tradesError ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-7 text-center">
                        <div className="text-[var(--cc-critical)] font-medium">
                          Unable to load execution tape: {tradesError}
                        </div>
                        <button
                          type="button"
                          onClick={loadDeskFeeds}
                          className="mt-2 h-7 px-3 cc-btn-secondary text-[11px] cursor-pointer"
                        >
                          Retry feed
                        </button>
                      </td>
                    </tr>
                  ) : trades.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                        {feedLoading ? 'Loading executions…' : 'No trades executed in this window.'}
                      </td>
                    </tr>
                  ) : (
                    trades.map((t) => (
                      <tr
                        key={t.id}
                        onClick={() => onNavigate(`/control/markets/${t.market_id}`)}
                        className="h-10 cc-table-row cursor-pointer"
                      >
                        <td className="px-3.5 max-w-[190px]">
                          <div className="font-medium text-[var(--cc-ink)] truncate">
                            <span className="cc-mono text-[var(--cc-subtle)] mr-1">#{t.market_id}</span>
                            {t.market_title}
                          </div>
                        </td>
                        <td className="px-3.5 text-right cc-mono font-semibold text-[var(--cc-yes)] whitespace-nowrap">
                          {t.yes_price} RWF
                        </td>
                        <td className="px-3.5 text-right cc-mono text-[var(--cc-ink)]">
                          {t.qty}
                        </td>
                        <td className="px-3.5 text-right cc-mono text-[var(--cc-subtle)] whitespace-nowrap">
                          {formatShortEpoch(t.created)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            )}
          </div>
        </section>
      </div>

      {/* Bottom Split: Official Data Feeds + Recent Activity */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <section className="cc-card overflow-hidden flex flex-col">
          <div className="px-4 py-3 cc-card-header flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[14px] font-semibold text-[var(--cc-ink)]">
                Market intelligence & feed readiness
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/control/sources')}
              className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--cc-primary)] hover:underline cursor-pointer"
            >
              Manage feeds
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="cc-table-head text-[11px] font-semibold">
                  <th className="px-4 h-9">Official feed</th>
                  <th className="px-4 h-9">Health</th>
                  <th className="px-4 h-9 text-right">Confirmations</th>
                  <th className="px-4 h-9 text-right">Review mode</th>
                </tr>
              </thead>
              <tbody className="cc-table-body text-[12px]">
                {sources.length > 0 ? (
                  sources.map((src) => {
                    const gate = gateBySource.get(src.source_key);
                    const alwaysManual = Boolean(gate?.always_manual);
                    const autoEnabled = Boolean(gate?.auto_propose_enabled);
                    const reviewLabel = gate
                      ? alwaysManual
                        ? 'Manual review'
                        : autoEnabled
                          ? 'Auto-propose'
                          : 'Operator gated'
                      : src.enabled
                        ? 'Active'
                        : 'Disabled';
                    return (
                      <tr key={src.id} className="h-9.5 cc-table-row">
                        <td className="px-4 font-medium text-[var(--cc-ink)]">
                          {formatSourceName(src.source_key, src.name)}
                        </td>
                        <td className={`px-4 font-medium ${statusTextTone(src.health)}`}>
                          {humanizeStatus(src.health)}
                          {src.errors_24h > 0 && (
                            <span className="ml-1.5 cc-mono text-[11px] text-[var(--cc-critical)]">
                              ({src.errors_24h} err)
                            </span>
                          )}
                        </td>
                        <td className="px-4 text-right cc-mono text-[var(--cc-muted)]">
                          {gate
                            ? formatConfirmationProgress(
                                gate.manual_confirmations_count,
                                gate.required_confirmations,
                                alwaysManual
                              )
                            : `${src.requests_used_today}/${src.request_limit || '∞'}`}
                        </td>
                        <td
                          className={`px-4 text-right font-medium ${
                            autoEnabled
                              ? 'text-[var(--cc-nominal)]'
                              : alwaysManual
                                ? 'text-[var(--cc-warning)]'
                                : 'text-[var(--cc-muted)]'
                          }`}
                        >
                          {reviewLabel}
                        </td>
                      </tr>
                    );
                  })
                ) : metrics && metrics.automation_gates.length > 0 ? (
                  metrics.automation_gates.map((gate) => {
                    const alwaysManual = Boolean(gate.always_manual);
                    const autoEnabled = Boolean(gate.auto_propose_enabled);
                    return (
                      <tr key={gate.source_key} className="h-9.5 cc-table-row">
                        <td className="px-4 font-medium text-[var(--cc-ink)]">
                          {formatSourceName(gate.source_key)}
                        </td>
                        <td
                          className={`px-4 font-medium ${
                            gate.consecutive_errors > 0
                              ? 'text-[var(--cc-critical)]'
                              : 'text-[var(--cc-nominal)]'
                          }`}
                        >
                          {gate.consecutive_errors > 0
                            ? `${gate.consecutive_errors} error(s)`
                            : 'Healthy'}
                        </td>
                        <td className="px-4 text-right cc-mono text-[var(--cc-muted)]">
                          {formatConfirmationProgress(
                            gate.manual_confirmations_count,
                            gate.required_confirmations,
                            alwaysManual
                          )}
                        </td>
                        <td
                          className={`px-4 text-right font-medium ${
                            autoEnabled
                              ? 'text-[var(--cc-nominal)]'
                              : alwaysManual
                                ? 'text-[var(--cc-warning)]'
                                : 'text-[var(--cc-muted)]'
                          }`}
                        >
                          {alwaysManual
                            ? 'Manual review'
                            : autoEnabled
                              ? 'Auto-propose'
                              : 'Operator gated'}
                        </td>
                      </tr>
                    );
                  })
                ) : sourcesError ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-7 text-center">
                      <div className="text-[var(--cc-critical)] font-medium">
                        Unable to load data feeds: {sourcesError}
                      </div>
                      <button
                        type="button"
                        onClick={loadDeskFeeds}
                        className="mt-2 h-7 px-3 cc-btn-secondary text-[11px] cursor-pointer"
                      >
                        Retry feed
                      </button>
                    </td>
                  </tr>
                ) : (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                      {feedLoading ? 'Loading feed readiness…' : 'No data feeds available.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="cc-card overflow-hidden flex flex-col">
          <div className="px-4 py-3 cc-card-header flex items-center justify-between gap-2">
            <div>
              <h2 className="text-[14px] font-semibold text-[var(--cc-ink)]">
                Recent exchange activity
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/control/governance/audit')}
              className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--cc-primary)] hover:underline cursor-pointer"
            >
              Full audit log
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="cc-table-head text-[11px] font-semibold">
                  <th className="px-4 h-9">Event</th>
                  <th className="px-4 h-9">Operator</th>
                  <th className="px-4 h-9">Outcome</th>
                  <th className="px-4 h-9 text-right">Time (CAT)</th>
                </tr>
              </thead>
              <tbody className="cc-table-body text-[12px]">
                {auditError ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-7 text-center">
                      <div className="text-[var(--cc-critical)] font-medium">
                        Unable to load exchange activity: {auditError}
                      </div>
                      <button
                        type="button"
                        onClick={loadDeskFeeds}
                        className="mt-2 h-7 px-3 cc-btn-secondary text-[11px] cursor-pointer"
                      >
                        Retry feed
                      </button>
                    </td>
                  </tr>
                ) : auditRows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                      {feedLoading ? 'Loading recent activity…' : 'No recent administrative events recorded.'}
                    </td>
                  </tr>
                ) : (
                  auditRows.map((ev) => (
                    <tr key={`${ev.stream}-${ev.id}`} className="h-9.5 cc-table-row">
                      <td className="px-4 font-medium text-[var(--cc-ink)] max-w-[220px] truncate">
                        {humanizeAuditAction(ev.action)}
                        {ev.market_id ? (
                          <span className="ml-1.5 cc-mono text-[11px] text-[var(--cc-subtle)]">
                            #{ev.market_id}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-4 text-[var(--cc-muted)] truncate max-w-[130px]">
                        {ev.actor_name || 'Exchange system'}
                      </td>
                      <td className={`px-4 font-medium ${statusTextTone(ev.outcome)}`}>
                        {ev.outcome ? humanizeStatus(ev.outcome) : 'Recorded'}
                      </td>
                      <td className="px-4 text-right cc-mono text-[var(--cc-subtle)] whitespace-nowrap">
                        {formatShortEpoch(ev.created)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Exchange Desk Summary Strip */}
      <section className="cc-card-subtle px-4 py-3 flex flex-wrap items-center justify-between gap-4 text-[12px]">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <div>
            <span className="text-[var(--cc-subtle)] mr-1.5">Liquidity bot:</span>
            <span
              className={`font-semibold ${
                settings?.liquidity_enabled ? 'text-[var(--cc-nominal)]' : 'text-[var(--cc-muted)]'
              }`}
            >
              {settings ? (settings.liquidity_enabled ? 'Active' : 'Standing by') : '—'}
            </span>
          </div>
          <div>
            <span className="text-[var(--cc-subtle)] mr-1.5">Trading fee:</span>
            <span className="cc-mono font-semibold text-[var(--cc-ink)]">
              {settings ? `${settings.fee.toLocaleString('en-US')} RWF / contract` : '—'}
            </span>
          </div>
          <div>
            <span className="text-[var(--cc-subtle)] mr-1.5">Scheduled transitions due:</span>
            <span
              className={`cc-mono font-semibold ${
                dueBacklog && dueBacklog > 0 ? 'text-[var(--cc-warning)]' : 'text-[var(--cc-ink)]'
              }`}
            >
              {dueBacklog === null ? '—' : `${dueBacklog} pending`}
            </span>
          </div>
          <div>
            <span className="text-[var(--cc-subtle)] mr-1.5">Active sessions:</span>
            <span className="cc-mono font-semibold text-[var(--cc-ink)]">
              {metrics ? fmtNum(metrics.active_sessions) : '—'}
            </span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('/control/health')}
          className="text-[12px] font-semibold text-[var(--cc-primary)] hover:underline cursor-pointer"
        >
          Platform health & operations →
        </button>
      </section>

      {/* Queue Quick-Triage Drawer */}
      {triageQueue && (
        <div
          className="cc-glass-backdrop fixed inset-0 z-50 flex justify-end"
          role="dialog"
          aria-modal="true"
          aria-label={`Quick triage: ${triageQueue.label}`}
          onClick={() => setTriageQueue(null)}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            className="cc-glass-popover w-full max-w-[460px] h-full border-l border-[var(--cc-border)] flex flex-col"
          >
            <div className="px-5 py-4 cc-card-header flex items-center justify-between gap-3">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[var(--cc-primary)]">
                  Queue triage
                </div>
                <h2 className="text-[16px] font-bold text-[var(--cc-ink)] mt-0.5">
                  {triageQueue.label}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setTriageQueue(null)}
                aria-label="Close triage drawer"
                className="p-1.5 text-[var(--cc-subtle)] hover:text-[var(--cc-ink)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-2.5">
              {triageLoading ? (
                <div className="text-[13px] text-[var(--cc-subtle)] py-8 text-center">
                  Loading actionable queue items…
                </div>
              ) : triageError ? (
                <div className="cc-banner-error px-3.5 py-2.5 text-[12px]">
                  {triageError}
                </div>
              ) : triageItems.length === 0 ? (
                <div className="text-[13px] text-[var(--cc-subtle)] py-8 text-center">
                  No matching items returned in this preview. Open the full workspace to inspect all records.
                </div>
              ) : (
                triageItems.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      const target = item.path;
                      setTriageQueue(null);
                      onNavigate(target);
                    }}
                    className="w-full text-left p-3.5 cc-card hover:bg-[var(--cc-surface-hover)] cursor-pointer cc-transition flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-[var(--cc-ink)] truncate">
                        {item.title}
                      </div>
                      <div className="mt-1 text-[11px] text-[var(--cc-muted)] line-clamp-2">
                        {item.subtitle}
                      </div>
                    </div>
                    <span className={`text-[11px] font-semibold shrink-0 ${item.toneClass}`}>
                      {item.meta}
                    </span>
                  </button>
                ))
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setTriageQueue(null)}
                className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = triageQueue.path;
                  setTriageQueue(null);
                  onNavigate(target);
                }}
                className="h-8 px-3.5 cc-btn-primary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
              >
                Open full workspace
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
