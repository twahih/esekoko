import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import {
  ControlApi,
  formatApiError,
  type AdminOrderDetailResponse,
  type AdminProfile,
  type AdminRiskResponse,
  type AdminTradeDetailResponse,
  type OrderRow,
  type TradeRow,
  type TradingRiskCapacityResponse,
} from '../controlApi';
import { formatEpoch, humanizeStatus, sideTextTone, statusTextTone } from '../format';
import type { ParsedControlRoute } from '../routes';
import { ModalShell, PageHeader, StatusBanner } from './ui';
import { TradingOverviewTab } from './trading/TradingOverviewTab';
import { LiquidityMatrixTab } from './trading/LiquidityMatrixTab';
import { MarketMakingProfilesTab } from './trading/MarketMakingProfilesTab';
import { TradingAuditTab } from './trading/TradingAuditTab';

interface TradingWorkspaceProps {
  route: ParsedControlRoute;
  api: ControlApi;
  admin: AdminProfile;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}

const TRADING_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'orders', label: 'Working orders' },
  { id: 'trades', label: 'Execution tape' },
  { id: 'liquidity', label: 'Market liquidity' },
  { id: 'market-making', label: 'Market making' },
  { id: 'exposure', label: 'Surveillance' },
  { id: 'risk', label: 'Risk & capacity' },
  { id: 'audit', label: 'Audit log' },
] as const;

type TradingTab = (typeof TRADING_TABS)[number]['id'];

export function TradingWorkspace({
  route,
  api,
  admin,
  onNavigate,
  onDataChanged,
}: TradingWorkspaceProps) {
  const isOwner =
    admin.role === 'owner' ||
    admin.role === 'platform_admin' ||
    admin.role === 'system_operator';
  const rawTab = route.query.get('tab') ?? 'overview';
  const activeTab: TradingTab = TRADING_TABS.some((t) => t.id === rawTab)
    ? (rawTab as TradingTab)
    : 'overview';
  const initialQuery = route.query.get('q') ?? '';

  return (
    <div className="space-y-5">
      <PageHeader
        title="Trading Operations"
        subtitle="Exchange-wide liquidity management, reusable market-making profiles, working orders, execution tape, capacity controls, and audit trail."
      />

      <div className="flex flex-wrap items-center gap-1 border-b cc-divider pb-2">
        {TRADING_TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onNavigate(`/control/trading?tab=${tab.id}`)}
              className={`h-8 px-3 rounded-[6px] text-[12px] cursor-pointer cc-transition ${
                active ? 'cc-tab-active' : 'cc-tab-idle font-medium'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'overview' ? (
        <TradingOverviewTab api={api} onNavigate={onNavigate} />
      ) : activeTab === 'orders' ? (
        <OrdersTabView
          api={api}
          isOwner={isOwner}
          initialMarketId={initialQuery}
          onNavigate={onNavigate}
          onDataChanged={onDataChanged}
        />
      ) : activeTab === 'trades' ? (
        <TradesTabView api={api} initialMarketId={initialQuery} onNavigate={onNavigate} />
      ) : activeTab === 'liquidity' ? (
        <LiquidityMatrixTab
          api={api}
          isOwner={isOwner}
          initialCategory={route.query.get('category') ?? ''}
          onNavigate={onNavigate}
          onDataChanged={onDataChanged}
        />
      ) : activeTab === 'market-making' ? (
        <MarketMakingProfilesTab
          api={api}
          isOwner={isOwner}
          onNavigate={onNavigate}
          onDataChanged={onDataChanged}
        />
      ) : activeTab === 'exposure' ? (
        <ExposureTabView api={api} onNavigate={onNavigate} />
      ) : activeTab === 'risk' ? (
        <RiskTabView
          api={api}
          isOwner={isOwner}
          initialUserId={route.query.get('user_id') ?? ''}
          initialMarketId={route.query.get('market_id') ?? ''}
          onNavigate={onNavigate}
          onDataChanged={onDataChanged}
        />
      ) : (
        <TradingAuditTab api={api} />
      )}
    </div>
  );
}

function OrdersTabView({
  api,
  isOwner,
  initialMarketId,
  onNavigate,
  onDataChanged,
}: {
  api: ControlApi;
  isOwner: boolean;
  initialMarketId: string;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}) {
  const [marketInput, setMarketInput] = useState(/^\d+$/.test(initialMarketId) ? initialMarketId : '');
  const [userInput, setUserInput] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sideFilter, setSideFilter] = useState('');
  const [botFilter, setBotFilter] = useState<'' | '0' | '1'>('');
  const [applied, setApplied] = useState({
    market_id: /^\d+$/.test(initialMarketId) ? Number(initialMarketId) : undefined,
    user_id: undefined as number | undefined,
  });

  const [rows, setRows] = useState<OrderRow[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [history, setHistory] = useState<Array<string | null>>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminOrderDetailResponse | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  async function openDetail(orderId: number) {
    setError(null);
    setCancelReason('');
    try {
      setDetail(await api.getOrderDetail(orderId));
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  async function handleAdminCancel(e: FormEvent) {
    e.preventDefault();
    if (!detail) return;
    if (cancelReason.trim().length < 5) {
      setError('Enter an audit reason of at least 5 characters.');
      return;
    }
    setCancelling(true);
    setError(null);
    try {
      await api.adminCancelOrder(detail.order.id, cancelReason.trim());
      setNotice(`Order #${detail.order.id} cancelled and recorded in audit log.`);
      setDetail(null);
      await load(cursor);
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setCancelling(false);
    }
  }

  const load = useCallback(
    async (cur: string | null) => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.listOrders({
          market_id: applied.market_id,
          user_id: applied.user_id,
          status: statusFilter || undefined,
          side: sideFilter || undefined,
          is_bot: botFilter === '' ? undefined : (Number(botFilter) as 0 | 1),
          limit: 25,
          cursor: cur ?? undefined,
          include_total: true,
        });
        setRows(res.items);
        setTotal(res.page.total ?? null);
        setNextCursor(res.page.has_more ? res.page.next_cursor : null);
      } catch (err) {
        setError(formatApiError(err));
        setRows([]);
      } finally {
        setLoading(false);
      }
    },
    [api, applied, statusFilter, sideFilter, botFilter]
  );

  useEffect(() => {
    setCursor(null);
    setHistory([]);
    load(null);
  }, [load]);

  function handleApply(e: FormEvent) {
    e.preventDefault();
    const mid = marketInput.trim() ? Number(marketInput.trim()) : undefined;
    const uid = userInput.trim() ? Number(userInput.trim()) : undefined;
    setApplied({
      market_id: mid && Number.isInteger(mid) && mid > 0 ? mid : undefined,
      user_id: uid && Number.isInteger(uid) && uid > 0 ? uid : undefined,
    });
  }

  return (
    <div className="space-y-4">
      <form onSubmit={handleApply} className="cc-card p-3 flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={marketInput}
          onChange={(e) => setMarketInput(e.target.value)}
          placeholder="Market ID"
          className="w-28 h-8 px-2.5 cc-input text-[12px] cc-mono"
        />
        <input
          type="text"
          value={userInput}
          onChange={(e) => setUserInput(e.target.value)}
          placeholder="User ID"
          className="w-28 h-8 px-2.5 cc-input text-[12px] cc-mono"
        />
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-8 px-2.5 cc-input text-[12px]"
        >
          <option value="">All statuses</option>
          <option value="open">Open</option>
          <option value="filled">Filled</option>
          <option value="cancelled">Cancelled</option>
        </select>
        <select
          value={sideFilter}
          onChange={(e) => setSideFilter(e.target.value)}
          className="h-8 px-2.5 cc-input text-[12px]"
        >
          <option value="">Both sides</option>
          <option value="yes">YES</option>
          <option value="no">NO</option>
        </select>
        <select
          value={botFilter}
          onChange={(e) => setBotFilter(e.target.value as '' | '0' | '1')}
          className="h-8 px-2.5 cc-input text-[12px]"
        >
          <option value="">All flow</option>
          <option value="0">Participant only</option>
          <option value="1">Automated LP only</option>
        </select>
        <button type="submit" className="h-8 px-3 cc-btn-primary text-[12px] cursor-pointer">
          Apply
        </button>
        <button
          type="button"
          onClick={() => load(cursor)}
          className="h-8 px-2.5 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </form>

      {notice && <StatusBanner tone="ok">{notice}</StatusBanner>}
      {error && <StatusBanner tone="error">{error}</StatusBanner>}

      <div className="cc-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 py-2.5">Order</th>
                <th className="px-4 py-2.5">Contract</th>
                <th className="px-4 py-2.5">Participant</th>
                <th className="px-4 py-2.5">Side</th>
                <th className="px-4 py-2.5 text-right">Price</th>
                <th className="px-4 py-2.5 text-right">Filled / Qty</th>
                <th className="px-4 py-2.5">TIF</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Submitted</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                    Loading working orders…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                    No orders match the selected filters.
                  </td>
                </tr>
              ) : (
                rows.map((o) => (
                  <tr
                    key={o.id}
                    onClick={() => openDetail(o.id)}
                    className="cc-table-row cursor-pointer"
                  >
                    <td className="px-4 py-2.5 cc-mono text-[var(--cc-primary)] font-semibold">#{o.id}</td>
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/control/markets/${o.market_id}`)}
                        className="font-medium text-[var(--cc-ink)] hover:underline text-left cursor-pointer"
                      >
                        <span className="cc-mono text-[var(--cc-subtle)] mr-1.5">#{o.market_id}</span>
                        {o.market_title}
                      </button>
                    </td>
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/control/users/${o.user_id}`)}
                        className="text-[var(--cc-muted)] hover:text-[var(--cc-ink)] hover:underline cursor-pointer"
                      >
                        {o.user_name || `Account #${o.user_id}`}
                      </button>
                      {o.is_bot && (
                        <span className="ml-1.5 text-[10px] font-semibold uppercase text-[var(--cc-info)]">
                          LP
                        </span>
                      )}
                    </td>
                    <td className={`px-4 py-2.5 font-semibold uppercase cc-mono ${sideTextTone(o.side)}`}>
                      {o.side}
                    </td>
                    <td className="px-4 py-2.5 text-right cc-mono text-[var(--cc-ink)] whitespace-nowrap">{o.price} RWF</td>
                    <td className="px-4 py-2.5 text-right cc-mono text-[var(--cc-ink)]">
                      {o.filled} / {o.qty}
                    </td>
                    <td className="px-4 py-2.5 cc-mono uppercase text-[var(--cc-subtle)]">
                      {o.time_in_force || 'gtc'}
                      {o.post_only ? ' PO' : ''}
                    </td>
                    <td className={`px-4 py-2.5 font-medium ${statusTextTone(o.status)}`}>
                      {humanizeStatus(o.status)}
                    </td>
                    <td className="px-4 py-2.5 cc-mono text-[var(--cc-subtle)] whitespace-nowrap">
                      {formatEpoch(o.created)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2.5 border-t cc-divider bg-[var(--cc-surface-subtle)] flex items-center justify-between text-[12px] text-[var(--cc-muted)]">
          <span className="cc-tabular">
            {total !== null ? `${total.toLocaleString('en-US')} total order(s)` : `${rows.length} shown`}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={history.length === 0 || loading}
              onClick={() => {
                const prev = history[history.length - 1];
                setHistory((h) => h.slice(0, -1));
                setCursor(prev);
                load(prev);
              }}
              className="h-7 px-2.5 cc-btn-secondary text-[12px] disabled:opacity-40 cursor-pointer"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={!nextCursor || loading}
              onClick={() => {
                if (!nextCursor) return;
                setHistory((h) => [...h, cursor]);
                setCursor(nextCursor);
                load(nextCursor);
              }}
              className="h-7 px-2.5 cc-btn-secondary text-[12px] disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      <ModalShell
        open={Boolean(detail)}
        onClose={() => setDetail(null)}
        title={detail ? `Order #${detail.order.id} — ${detail.order.market_title}` : ''}
        maxWidthClass="max-w-[560px]"
      >
        {detail && (
          <div className="space-y-4 text-[12px]">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3 rounded-[6px] bg-[var(--cc-surface-subtle)] border border-[var(--cc-border)]">
              <div>
                <div className="text-[11px] text-[var(--cc-subtle)]">Participant</div>
                <div className="font-semibold text-[var(--cc-ink)]">
                  {detail.order.user_name} {detail.order.is_bot ? '(LP)' : ''}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--cc-subtle)]">Side / Price</div>
                <div className={`font-semibold uppercase cc-mono ${sideTextTone(detail.order.side)}`}>
                  {detail.order.side} @ {detail.order.price} RWF
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--cc-subtle)]">Filled / Qty</div>
                <div className="font-semibold cc-mono text-[var(--cc-ink)]">
                  {detail.order.filled} / {detail.order.qty} ({humanizeStatus(detail.order.status)})
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--cc-subtle)]">TIF / Flags</div>
                <div className="cc-mono uppercase text-[var(--cc-ink)]">
                  {detail.order.time_in_force || 'gtc'} {detail.order.post_only ? '· Post-only' : ''}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--cc-subtle)]">Est. reserved</div>
                <div className="cc-mono text-[var(--cc-ink)]">
                  {detail.order.reserved_estimate.toLocaleString('en-US')} RWF
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--cc-subtle)]">Submitted</div>
                <div className="cc-mono text-[var(--cc-muted)]">{formatEpoch(detail.order.created)}</div>
              </div>
            </div>

            <div>
              <div className="font-semibold text-[var(--cc-ink)] mb-1.5">Matched fills ({detail.fills.length})</div>
              {detail.fills.length === 0 ? (
                <div className="text-[var(--cc-subtle)]">No fills yet.</div>
              ) : (
                <div className="border border-[var(--cc-border)] rounded-[6px] divide-y divide-[var(--cc-border)]">
                  {detail.fills.map((f) => (
                    <div key={f.id} className="px-3 py-2 flex items-center justify-between cc-mono">
                      <span>#{f.id} · {f.role} · {f.qty} @ {f.yes_price} RWF (YES)</span>
                      <span className="text-[var(--cc-muted)]">{f.counterparty_name}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {isOwner && detail.order.status === 'open' && (
              <form onSubmit={handleAdminCancel} className="pt-2 border-t border-[var(--cc-border)] space-y-2">
                <div className="font-semibold text-[var(--cc-critical)]">Administrative order cancellation</div>
                <input
                  type="text"
                  required
                  minLength={5}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Mandatory audit reason (min 5 chars)…"
                  className="w-full h-8 px-2.5 cc-input"
                />
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setDetail(null)}
                    className="h-8 px-3 cc-btn-secondary cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="submit"
                    disabled={cancelling}
                    className="h-8 px-3 cc-btn-danger cursor-pointer disabled:opacity-50"
                  >
                    {cancelling ? 'Cancelling…' : 'Cancel order'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </ModalShell>
    </div>
  );
}

function TradesTabView({
  api,
  initialMarketId,
  onNavigate,
}: {
  api: ControlApi;
  initialMarketId: string;
  onNavigate: (path: string) => void;
}) {
  const [marketInput, setMarketInput] = useState(/^\d+$/.test(initialMarketId) ? initialMarketId : '');
  const [userInput, setUserInput] = useState('');
  const [botFilter, setBotFilter] = useState<'' | 'true' | 'false'>('');
  const [applied, setApplied] = useState({
    market_id: /^\d+$/.test(initialMarketId) ? Number(initialMarketId) : undefined,
    user_id: undefined as number | undefined,
  });

  const [rows, setRows] = useState<TradeRow[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [history, setHistory] = useState<Array<string | null>>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tradeDetail, setTradeDetail] = useState<AdminTradeDetailResponse | null>(null);

  async function openTradeDetail(tradeId: number) {
    setError(null);
    try {
      setTradeDetail(await api.getTradeDetail(tradeId));
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  const load = useCallback(
    async (cur: string | null) => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.listTrades({
          market_id: applied.market_id,
          user_id: applied.user_id,
          bot_only: botFilter === '' ? undefined : botFilter === 'true',
          limit: 25,
          cursor: cur ?? undefined,
          include_total: true,
        });
        setRows(res.items);
        setTotal(res.page.total ?? null);
        setNextCursor(res.page.has_more ? res.page.next_cursor : null);
      } catch (err) {
        setError(formatApiError(err));
        setRows([]);
      } finally {
        setLoading(false);
      }
    },
    [api, applied, botFilter]
  );

  useEffect(() => {
    setCursor(null);
    setHistory([]);
    load(null);
  }, [load]);

  function handleApply(e: FormEvent) {
    e.preventDefault();
    const mid = marketInput.trim() ? Number(marketInput.trim()) : undefined;
    const uid = userInput.trim() ? Number(userInput.trim()) : undefined;
    setApplied({
      market_id: mid && Number.isInteger(mid) && mid > 0 ? mid : undefined,
      user_id: uid && Number.isInteger(uid) && uid > 0 ? uid : undefined,
    });
  }

  return (
    <div className="space-y-4">
      <form onSubmit={handleApply} className="cc-card p-3 flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={marketInput}
          onChange={(e) => setMarketInput(e.target.value)}
          placeholder="Market ID"
          className="w-28 h-8 px-2.5 cc-input text-[12px] cc-mono"
        />
        <input
          type="text"
          value={userInput}
          onChange={(e) => setUserInput(e.target.value)}
          placeholder="User ID"
          className="w-28 h-8 px-2.5 cc-input text-[12px] cc-mono"
        />
        <select
          value={botFilter}
          onChange={(e) => setBotFilter(e.target.value as '' | 'true' | 'false')}
          className="h-8 px-2.5 cc-input text-[12px]"
        >
          <option value="">All executions</option>
          <option value="false">Direct participant only</option>
          <option value="true">Includes liquidity desk</option>
        </select>
        <button type="submit" className="h-8 px-3 cc-btn-primary text-[12px] cursor-pointer">
          Apply
        </button>
        <button
          type="button"
          onClick={() => load(cursor)}
          className="h-8 px-2.5 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </form>

      {error && <StatusBanner tone="error">{error}</StatusBanner>}

      <div className="cc-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 py-2.5">Fill</th>
                <th className="px-4 py-2.5">Contract</th>
                <th className="px-4 py-2.5 text-right">YES print</th>
                <th className="px-4 py-2.5 text-right">Size</th>
                <th className="px-4 py-2.5">Taker</th>
                <th className="px-4 py-2.5">Maker</th>
                <th className="px-4 py-2.5">Flow</th>
                <th className="px-4 py-2.5">Executed</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                    Loading execution tape…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                    No executed trades match the selected filters.
                  </td>
                </tr>
              ) : (
                rows.map((t) => (
                  <tr
                    key={t.id}
                    onClick={() => openTradeDetail(t.id)}
                    className="cc-table-row cursor-pointer"
                  >
                    <td className="px-4 py-2.5 cc-mono text-[var(--cc-primary)] font-semibold">#{t.id}</td>
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/control/markets/${t.market_id}`)}
                        className="font-medium text-[var(--cc-ink)] hover:underline text-left cursor-pointer"
                      >
                        <span className="cc-mono text-[var(--cc-subtle)] mr-1.5">#{t.market_id}</span>
                        {t.market_title}
                      </button>
                    </td>
                    <td className="px-4 py-2.5 text-right cc-mono font-semibold text-[var(--cc-yes)] whitespace-nowrap">
                      {t.yes_price} RWF
                    </td>
                    <td className="px-4 py-2.5 text-right cc-mono text-[var(--cc-ink)]">{t.qty}</td>
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/control/users/${t.taker_user}`)}
                        className="hover:underline text-[var(--cc-muted)] hover:text-[var(--cc-ink)] cursor-pointer"
                      >
                        {t.taker_name || `#${t.taker_user}`}
                      </button>
                    </td>
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/control/users/${t.maker_user}`)}
                        className="hover:underline text-[var(--cc-muted)] hover:text-[var(--cc-ink)] cursor-pointer"
                      >
                        {t.maker_name || `#${t.maker_user}`}
                      </button>
                    </td>
                    <td className="px-4 py-2.5 text-[11px] font-medium text-[var(--cc-subtle)]">
                      {t.has_bot_participant ? 'LP-assisted' : 'Direct'}
                    </td>
                    <td className="px-4 py-2.5 cc-mono text-[var(--cc-subtle)] whitespace-nowrap">
                      {formatEpoch(t.created)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2.5 border-t cc-divider bg-[var(--cc-surface-subtle)] flex items-center justify-between text-[12px] text-[var(--cc-muted)]">
          <span className="cc-tabular">
            {total !== null ? `${total.toLocaleString('en-US')} total execution(s)` : `${rows.length} shown`}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={history.length === 0 || loading}
              onClick={() => {
                const prev = history[history.length - 1];
                setHistory((h) => h.slice(0, -1));
                setCursor(prev);
                load(prev);
              }}
              className="h-7 px-2.5 cc-btn-secondary text-[12px] disabled:opacity-40 cursor-pointer"
            >
              Previous
            </button>
            <button
              type="button"
              disabled={!nextCursor || loading}
              onClick={() => {
                if (!nextCursor) return;
                setHistory((h) => [...h, cursor]);
                setCursor(nextCursor);
                load(nextCursor);
              }}
              className="h-7 px-2.5 cc-btn-secondary text-[12px] disabled:opacity-40 cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      </div>

      <ModalShell
        open={Boolean(tradeDetail)}
        onClose={() => setTradeDetail(null)}
        title={tradeDetail ? `Execution #${tradeDetail.trade.id} — ${tradeDetail.trade.market_title}` : ''}
        maxWidthClass="max-w-[580px]"
      >
        {tradeDetail && (
          <div className="space-y-4 text-[12px]">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 p-3 rounded-[6px] bg-[var(--cc-surface-subtle)] border border-[var(--cc-border)]">
              <div>
                <div className="text-[11px] text-[var(--cc-subtle)]">YES print / Size</div>
                <div className="font-bold cc-mono text-[var(--cc-yes)]">
                  {tradeDetail.trade.yes_price} RWF × {tradeDetail.trade.qty}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--cc-subtle)]">Taker</div>
                <div className="font-semibold text-[var(--cc-ink)]">
                  {tradeDetail.trade.taker_name} (#{tradeDetail.trade.taker_order})
                </div>
                <div className="text-[11px] cc-mono uppercase text-[var(--cc-subtle)]">
                  {tradeDetail.trade.taker_side} @ {tradeDetail.trade.taker_limit_price} RWF
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--cc-subtle)]">Maker</div>
                <div className="font-semibold text-[var(--cc-ink)]">
                  {tradeDetail.trade.maker_name} (#{tradeDetail.trade.maker_order})
                </div>
                <div className="text-[11px] cc-mono uppercase text-[var(--cc-subtle)]">
                  {tradeDetail.trade.maker_side} @ {tradeDetail.trade.maker_limit_price} RWF
                </div>
              </div>
            </div>
            <div>
              <div className="font-semibold text-[var(--cc-ink)] mb-1.5">
                Linked ledger entries ({tradeDetail.ledger.length})
              </div>
              {tradeDetail.ledger.length === 0 ? (
                <div className="text-[var(--cc-subtle)]">No linked ledger rows.</div>
              ) : (
                <div className="max-h-[240px] overflow-y-auto border border-[var(--cc-border)] rounded-[6px] divide-y divide-[var(--cc-border)]">
                  {tradeDetail.ledger.map((l) => (
                    <div key={l.id} className="px-3 py-1.5 flex items-center justify-between cc-mono text-[11px]">
                      <span>{l.account} · {l.kind} · {l.ref}</span>
                      <span className={l.amount >= 0 ? 'text-[var(--cc-nominal)] font-semibold' : 'text-[var(--cc-ink)]'}>
                        {l.amount >= 0 ? '+' : ''}{l.amount.toLocaleString('en-US')} RWF
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </ModalShell>
    </div>
  );
}

function ExposureTabView({
  api,
  onNavigate,
}: {
  api: ControlApi;
  onNavigate: (path: string) => void;
}) {
  const [data, setData] = useState<AdminRiskResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.getRiskOverview());
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  if (loading && !data) {
    return (
      <div className="cc-card p-8 text-center text-[13px] text-[var(--cc-subtle)]">
        Loading participant exposure…
      </div>
    );
  }

  const grossByMarket = new Map<number, number>();
  for (const p of data?.positions ?? []) {
    grossByMarket.set(p.market_id, (grossByMarket.get(p.market_id) ?? 0) + p.yes + p.no);
  }
  const limitByAccountMarket = new Map<string, number>();
  for (const l of data?.limits ?? []) {
    limitByAccountMarket.set(`${l.user_id}:${l.market_id}`, l.position_limit);
  }

  const recentTrades = data?.trades ?? [];
  const selfCrossCount = recentTrades.filter((t) => t.taker_user === t.maker_user).length;
  const priceJumpCount = recentTrades.filter(
    (t) => t.previous_price !== null && Math.abs(t.yes_price - t.previous_price) >= 15
  ).length;
  const concentratedPositions = (data?.positions ?? []).filter((p) => {
    const total = grossByMarket.get(p.market_id) ?? 0;
    return total >= 10 && (p.yes + p.no) / total >= 0.4;
  });

  return (
    <div className="space-y-4">
      {error && <StatusBanner tone="error">{error}</StatusBanner>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="cc-card flex-1 min-w-[280px] grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--cc-border)]">
          <div className="px-4 py-2.5">
            <div className="text-[11px] text-[var(--cc-subtle)]">Self-cross trades</div>
            <div
              className={`mt-0.5 text-[16px] font-bold cc-mono ${
                selfCrossCount > 0 ? 'text-[var(--cc-critical)]' : 'text-[var(--cc-ink)]'
              }`}
            >
              {selfCrossCount}
            </div>
          </div>
          <div className="px-4 py-2.5">
            <div className="text-[11px] text-[var(--cc-subtle)]">Price jumps (≥ 15 RWF)</div>
            <div
              className={`mt-0.5 text-[16px] font-bold cc-mono ${
                priceJumpCount > 0 ? 'text-[var(--cc-warning)]' : 'text-[var(--cc-ink)]'
              }`}
            >
              {priceJumpCount}
            </div>
          </div>
          <div className="px-4 py-2.5">
            <div className="text-[11px] text-[var(--cc-subtle)]">Concentrated accounts (≥ 40% OI)</div>
            <div
              className={`mt-0.5 text-[16px] font-bold cc-mono ${
                concentratedPositions.length > 0 ? 'text-[var(--cc-warning)]' : 'text-[var(--cc-ink)]'
              }`}
            >
              {concentratedPositions.length}
            </div>
          </div>
          <div className="px-4 py-2.5">
            <div className="text-[11px] text-[var(--cc-subtle)]">Active position caps</div>
            <div className="mt-0.5 text-[16px] font-bold cc-mono text-[var(--cc-ink)]">
              {(data?.limits ?? []).length}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={load}
          className="h-8 px-2.5 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="cc-card overflow-hidden">
        <div className="px-4 py-3 cc-card-header text-[13px] font-bold text-[var(--cc-ink)]">
          Largest open positions & concentration alerts
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 py-2.5">Participant</th>
                <th className="px-4 py-2.5">Contract</th>
                <th className="px-4 py-2.5 text-right">YES</th>
                <th className="px-4 py-2.5 text-right">NO</th>
                <th className="px-4 py-2.5 text-right">Gross</th>
                <th className="px-4 py-2.5 text-right">Share of OI</th>
                <th className="px-4 py-2.5 text-right">Risk cap</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {(data?.positions ?? []).length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-[var(--cc-subtle)]">
                    No active open positions.
                  </td>
                </tr>
              ) : (
                data!.positions.map((p) => {
                  const gross = p.yes + p.no;
                  const marketTotal = grossByMarket.get(p.market_id) ?? gross;
                  const sharePct = marketTotal > 0 ? Math.round((gross / marketTotal) * 100) : 0;
                  const cap = limitByAccountMarket.get(`${p.user_id}:${p.market_id}`);
                  const nearCap = cap !== undefined && gross >= cap * 0.8;
                  return (
                    <tr key={`${p.user_id}-${p.market_id}`} className="cc-table-row">
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          onClick={() => onNavigate(`/control/users/${p.user_id}`)}
                          className="font-medium text-[var(--cc-ink)] hover:underline cursor-pointer"
                        >
                          {p.user_name || `Account #${p.user_id}`}
                        </button>
                      </td>
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          onClick={() => onNavigate(`/control/markets/${p.market_id}`)}
                          className="text-[var(--cc-muted)] hover:text-[var(--cc-ink)] hover:underline cursor-pointer"
                        >
                          <span className="cc-mono text-[var(--cc-subtle)] mr-1.5">#{p.market_id}</span>
                          {p.market_title}
                        </button>
                      </td>
                      <td className="px-4 py-2.5 text-right cc-mono text-[var(--cc-yes)] font-medium">
                        {p.yes}
                      </td>
                      <td className="px-4 py-2.5 text-right cc-mono text-[var(--cc-no)] font-medium">
                        {p.no}
                      </td>
                      <td className="px-4 py-2.5 text-right cc-mono font-semibold text-[var(--cc-ink)]">
                        {gross}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right cc-mono font-semibold ${
                          marketTotal >= 10 && sharePct >= 40
                            ? 'text-[var(--cc-warning)]'
                            : 'text-[var(--cc-muted)]'
                        }`}
                      >
                        {sharePct}%
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        {cap !== undefined ? (
                          <span
                            className={`cc-mono font-semibold mr-2 ${
                              nearCap ? 'text-[var(--cc-critical)]' : 'text-[var(--cc-muted)]'
                            }`}
                          >
                            {gross}/{cap}
                          </span>
                        ) : null}
                        <button
                          type="button"
                          onClick={() =>
                            onNavigate(`/control/trading?tab=risk&user_id=${p.user_id}&market_id=${p.market_id}`)
                          }
                          className="text-[11px] font-semibold text-[var(--cc-primary)] hover:underline cursor-pointer"
                        >
                          {cap !== undefined ? 'Adjust' : 'Set cap'}
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="cc-card overflow-hidden">
        <div className="px-4 py-3 cc-card-header text-[13px] font-bold text-[var(--cc-ink)]">
          Surveillance alerts & price jumps (≥ 15 RWF)
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 py-2.5">Contract</th>
                <th className="px-4 py-2.5 text-right">Prev → Print</th>
                <th className="px-4 py-2.5 text-right">Size</th>
                <th className="px-4 py-2.5">Alert</th>
                <th className="px-4 py-2.5">Executed</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {(data?.trades ?? []).slice(0, 30).map((t) => {
                const jump =
                  t.previous_price !== null ? Math.abs(t.yes_price - t.previous_price) : 0;
                const selfCross = t.taker_user === t.maker_user;
                return (
                  <tr key={t.id} className="cc-table-row">
                    <td className="px-4 py-2.5 font-medium text-[var(--cc-ink)]">
                      <span className="cc-mono text-[var(--cc-subtle)] mr-1.5">#{t.market_id}</span>
                      {t.title}
                    </td>
                    <td className="px-4 py-2.5 text-right cc-mono text-[var(--cc-ink)] whitespace-nowrap">
                      {t.previous_price !== null ? `${t.previous_price} RWF → ${t.yes_price} RWF` : `${t.yes_price} RWF`}
                    </td>
                    <td className="px-4 py-2.5 text-right cc-mono text-[var(--cc-ink)]">{t.qty}</td>
                    <td className="px-4 py-2.5">
                      {selfCross ? (
                        <span className="text-[var(--cc-critical)] font-semibold">Self-cross</span>
                      ) : jump >= 15 ? (
                        <span className="text-[var(--cc-warning)] font-semibold">Jump {jump} RWF</span>
                      ) : (
                        <span className="text-[var(--cc-subtle)]">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 cc-mono text-[var(--cc-subtle)]">{formatEpoch(t.created)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function RiskTabView({
  api,
  isOwner,
  initialUserId = '',
  initialMarketId = '',
  onNavigate,
  onDataChanged,
}: {
  api: ControlApi;
  isOwner: boolean;
  initialUserId?: string;
  initialMarketId?: string;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}) {
  const [data, setData] = useState<AdminRiskResponse | null>(null);
  const [capData, setCapData] = useState<TradingRiskCapacityResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [limitUserId, setLimitUserId] = useState(initialUserId);
  const [limitMarketId, setLimitMarketId] = useState(initialMarketId);
  const [positionLimit, setPositionLimit] = useState('100');

  const [mktLimitId, setMktLimitId] = useState('');
  const [mktMaxOrderSize, setMktMaxOrderSize] = useState('50');
  const [mktHaltReason, setMktHaltReason] = useState('');
  const [mktReason, setMktReason] = useState('');

  useEffect(() => {
    if (initialUserId) setLimitUserId(initialUserId);
    if (initialMarketId) setLimitMarketId(initialMarketId);
  }, [initialUserId, initialMarketId]);
  const [limitReason, setLimitReason] = useState('');
  const [stopModalOpen, setStopModalOpen] = useState(false);
  const [stopReason, setStopReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [riskRes, capRes] = await Promise.all([
        api.getRiskOverview(),
        api.getTradingRiskCapacity(),
      ]);
      setData(riskRes);
      setCapData(capRes);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleSetLimit(e: FormEvent) {
    e.preventDefault();
    const uid = Number(limitUserId);
    const mid = Number(limitMarketId);
    const cap = Number(positionLimit);
    if (!Number.isInteger(uid) || uid <= 0 || !Number.isInteger(mid) || mid <= 0) {
      setError('Enter valid numeric user ID and market ID.');
      return;
    }
    if (!Number.isInteger(cap) || cap < 1 || cap > 100_000) {
      setError('Position limit must be between 1 and 100,000 contracts.');
      return;
    }
    if (limitReason.trim().length < 5) {
      setError('Provide an audit reason of at least 5 characters.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.setRiskLimit({
        user_id: uid,
        market_id: mid,
        position_limit: cap,
        reason: limitReason.trim(),
      });
      setNotice(`Position limit set to ${cap} for Account #${uid} on Market #${mid}.`);
      setLimitReason('');
      await load();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleToggleStop(e: FormEvent) {
    e.preventDefault();
    if (!data) return;
    if (stopReason.trim().length < 5) {
      setError('Provide an audit reason of at least 5 characters.');
      return;
    }
    const next = !data.emergency_stop;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.setEmergencyStop({ enabled: next, reason: stopReason.trim() });
      setStopModalOpen(false);
      setStopReason('');
      setNotice(next ? 'Exchange trading halt activated.' : 'Exchange trading halt lifted.');
      await load();
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {notice && <StatusBanner tone="ok">{notice}</StatusBanner>}
      {error && <StatusBanner tone="error">{error}</StatusBanner>}

      <div
        className={`rounded-[8px] border p-5 flex flex-wrap items-center justify-between gap-4 ${
          data?.emergency_stop
            ? 'border-[var(--cc-critical-border)] bg-[var(--cc-critical-bg)]'
            : 'cc-card'
        }`}
      >
        <div className="flex items-start gap-3">
          <AlertTriangle
            className={`w-5 h-5 mt-0.5 ${
              data?.emergency_stop ? 'text-[var(--cc-critical)]' : 'text-[var(--cc-subtle)]'
            }`}
          />
          <div>
            <h2 className="text-[14px] font-bold text-[var(--cc-ink)]">
              Exchange-wide trading halt:{' '}
              {loading && !data ? 'Checking…' : data?.emergency_stop ? 'ACTIVE' : 'Clear'}
            </h2>
            <p className="text-[12px] text-[var(--cc-muted)] mt-0.5">
              Immediately halts all order entry across the venue until lifted by an authorized operator. Every toggle is recorded in the exchange audit log.
            </p>
          </div>
        </div>
        {isOwner ? (
          <button
            type="button"
            disabled={!data}
            onClick={() => {
              setStopReason('');
              setStopModalOpen(true);
            }}
            className={`h-8 px-3.5 text-[12px] cursor-pointer ${
              data?.emergency_stop ? 'cc-btn-primary' : 'cc-btn-danger'
            }`}
          >
            {data?.emergency_stop ? 'Lift trading halt' : 'Activate trading halt'}
          </button>
        ) : (
          <span className="text-[12px] text-[var(--cc-subtle)]">Senior operator role required</span>
        )}
      </div>

      {capData && (
        <div className="cc-card grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--cc-border)]">
          <div className="p-4">
            <div className="text-[11px] uppercase tracking-[0.04em] text-[var(--cc-subtle)]">Exchange collateral pool</div>
            <div className="mt-1 text-[16px] font-bold cc-mono text-[var(--cc-ink)]">
              {capData.exchange_collateral_pool.toLocaleString('en-US')} RWF
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] uppercase tracking-[0.04em] text-[var(--cc-subtle)]">Participant cash</div>
            <div className="mt-1 text-[16px] font-bold cc-mono text-[var(--cc-ink)]">
              {capData.participant_cash_total.toLocaleString('en-US')} RWF
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] uppercase tracking-[0.04em] text-[var(--cc-subtle)]">LP capital / reserved</div>
            <div className="mt-1 text-[16px] font-bold cc-mono text-[var(--cc-ink)]">
              {capData.lp_capital_balance.toLocaleString('en-US')} / {capData.lp_collateral_reserved.toLocaleString('en-US')} RWF
            </div>
          </div>
          <div className="p-4">
            <div className="text-[11px] uppercase tracking-[0.04em] text-[var(--cc-subtle)]">LP loss used / budget</div>
            <div className="mt-1 text-[16px] font-bold cc-mono text-[var(--cc-nominal)]">
              {capData.lp_total_loss_used.toLocaleString('en-US')} / {capData.lp_total_max_loss.toLocaleString('en-US')} RWF
            </div>
          </div>
        </div>
      )}

      {isOwner && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const mid = Number(mktLimitId);
            if (!Number.isInteger(mid) || mid <= 0) {
              setError('Enter a valid numeric market ID.');
              return;
            }
            if (mktReason.trim().length < 5) {
              setError('Provide an audit reason of at least 5 characters.');
              return;
            }
            setBusy(true);
            setError(null);
            setNotice(null);
            try {
              await api.setMarketTradingLimits(mid, {
                max_order_size: mktMaxOrderSize.trim() ? Number(mktMaxOrderSize) : null,
                halt_reason: mktHaltReason.trim(),
                reason: mktReason.trim(),
              });
              setNotice(`Updated per-market order limit for Market #${mid}.`);
              setMktReason('');
              await load();
            } catch (err) {
              setError(formatApiError(err));
            } finally {
              setBusy(false);
            }
          }}
          className="cc-card p-5 space-y-3"
        >
          <h2 className="text-[14px] font-bold text-[var(--cc-ink)]">Set per-market max order size</h2>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input
              type="text"
              value={mktLimitId}
              onChange={(e) => setMktLimitId(e.target.value)}
              placeholder="Market ID"
              className="h-8 px-2.5 cc-input text-[12px] cc-mono"
            />
            <input
              type="number"
              min={1}
              max={10000}
              value={mktMaxOrderSize}
              onChange={(e) => setMktMaxOrderSize(e.target.value)}
              placeholder="Max order size"
              className="h-8 px-2.5 cc-input text-[12px] cc-mono"
            />
            <input
              type="text"
              value={mktHaltReason}
              onChange={(e) => setMktHaltReason(e.target.value)}
              placeholder="Optional halt note…"
              className="h-8 px-2.5 cc-input text-[12px]"
            />
            <input
              type="text"
              value={mktReason}
              onChange={(e) => setMktReason(e.target.value)}
              placeholder="Audit reason (min 5 chars)…"
              className="h-8 px-2.5 cc-input text-[12px]"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="h-8 px-3 cc-btn-primary text-[12px] disabled:opacity-50 cursor-pointer"
          >
            Save market limit
          </button>
        </form>
      )}

      {isOwner && (
        <form onSubmit={handleSetLimit} className="cc-card p-5 space-y-3">
          <h2 className="text-[14px] font-bold text-[var(--cc-ink)]">Set per-participant position cap</h2>
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input
              type="text"
              value={limitUserId}
              onChange={(e) => setLimitUserId(e.target.value)}
              placeholder="Account ID"
              className="h-8 px-2.5 cc-input text-[12px] cc-mono"
            />
            <input
              type="text"
              value={limitMarketId}
              onChange={(e) => setLimitMarketId(e.target.value)}
              placeholder="Market ID"
              className="h-8 px-2.5 cc-input text-[12px] cc-mono"
            />
            <input
              type="number"
              min={1}
              max={100_000}
              value={positionLimit}
              onChange={(e) => setPositionLimit(e.target.value)}
              placeholder="Max contracts"
              className="h-8 px-2.5 cc-input text-[12px] cc-mono"
            />
            <input
              type="text"
              value={limitReason}
              onChange={(e) => setLimitReason(e.target.value)}
              placeholder="Audit reason (min 5 chars)…"
              className="h-8 px-2.5 cc-input text-[12px]"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="h-8 px-3 cc-btn-primary text-[12px] disabled:opacity-50 cursor-pointer"
          >
            Save position limit
          </button>
        </form>
      )}

      <div className="cc-card overflow-hidden">
        <div className="px-4 py-3 cc-card-header text-[13px] font-bold text-[var(--cc-ink)]">
          Active position limits
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 py-2.5">Participant</th>
                <th className="px-4 py-2.5">Contract</th>
                <th className="px-4 py-2.5 text-right">Limit</th>
                <th className="px-4 py-2.5">Reason</th>
                <th className="px-4 py-2.5">Updated</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {(data?.limits ?? []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-[var(--cc-subtle)]">
                    No custom participant position limits configured.
                  </td>
                </tr>
              ) : (
                data!.limits.map((l) => (
                  <tr key={`${l.user_id}-${l.market_id}`} className="cc-table-row">
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/control/users/${l.user_id}`)}
                        className="font-medium text-[var(--cc-ink)] hover:underline cursor-pointer"
                      >
                        {l.user_name || `Account #${l.user_id}`}
                      </button>
                    </td>
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/control/markets/${l.market_id}`)}
                        className="text-[var(--cc-muted)] hover:text-[var(--cc-ink)] hover:underline cursor-pointer"
                      >
                        <span className="cc-mono text-[var(--cc-subtle)] mr-1.5">#{l.market_id}</span>
                        {l.market_title}
                      </button>
                    </td>
                    <td className="px-4 py-2.5 text-right cc-mono font-semibold text-[var(--cc-ink)]">
                      {l.position_limit}
                    </td>
                    <td className="px-4 py-2.5 text-[var(--cc-muted)]">{l.reason}</td>
                    <td className="px-4 py-2.5 cc-mono text-[var(--cc-subtle)]">{formatEpoch(l.created)}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ModalShell
        open={stopModalOpen && Boolean(data)}
        onClose={() => setStopModalOpen(false)}
        title={data?.emergency_stop ? 'Lift exchange trading halt' : 'Activate exchange trading halt'}
        maxWidthClass="max-w-[440px]"
      >
        <form onSubmit={handleToggleStop} className="space-y-4">
          <p className="text-[12px] text-[var(--cc-muted)]">
            {data?.emergency_stop
              ? 'Order entry will resume immediately across open contracts.'
              : 'All new orders across the exchange will be blocked immediately.'}
          </p>
          <textarea
            rows={3}
            required
            minLength={5}
            value={stopReason}
            onChange={(e) => setStopReason(e.target.value)}
            placeholder="Mandatory audit reason (min 5 chars)…"
            className="w-full cc-input p-2.5 text-[12px]"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setStopModalOpen(false)}
              className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className={`h-8 px-3 text-[12px] disabled:opacity-50 cursor-pointer ${
                data?.emergency_stop ? 'cc-btn-primary' : 'cc-btn-danger'
              }`}
            >
              Confirm
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

