import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { ControlApi, formatApiError, type TradingOverviewResponse } from '../../controlApi';
import { StatusBanner } from '../ui';

export function TradingOverviewTab({
  api,
  onNavigate,
}: {
  api: ControlApi;
  onNavigate: (path: string) => void;
}) {
  const [data, setData] = useState<TradingOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.getTradingOverview());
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
        Loading trading operations snapshot…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {error && <StatusBanner tone="error">{error}</StatusBanner>}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          <span
            className={`font-semibold ${
              data?.emergency_stop ? 'text-[var(--cc-critical)]' : 'text-[var(--cc-nominal)]'
            }`}
          >
            Venue: {data?.emergency_stop ? 'HALTED' : 'Trading active'}
          </span>
          <span className="text-[var(--cc-subtle)]">·</span>
          <span className="text-[var(--cc-muted)]">
            Liquidity desk:{' '}
            <strong className={data?.liquidity_desk_enabled ? 'text-[var(--cc-nominal)]' : 'text-[var(--cc-subtle)]'}>
              {data?.liquidity_desk_enabled ? 'Enabled' : 'Disabled'}
            </strong>
          </span>
          <span className="text-[var(--cc-subtle)]">·</span>
          <span className="text-[var(--cc-muted)] cc-mono">
            Mode: {data?.mode ?? 'play'}
          </span>
        </div>
        <button
          type="button"
          onClick={load}
          className="h-8 px-2.5 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {/* KPI Strip */}
      <div className="cc-card grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-[var(--cc-border)]">
        <div className="p-4">
          <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
            Open markets
          </div>
          <div className="mt-1 text-[20px] font-bold cc-mono text-[var(--cc-ink)]">
            {data?.open_markets ?? 0}
          </div>
          <div className="text-[11px] text-[var(--cc-subtle)] mt-0.5">
            {data?.paused_markets ?? 0} paused
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
            Open orders
          </div>
          <div className="mt-1 text-[20px] font-bold cc-mono text-[var(--cc-ink)]">
            {data?.open_orders ?? 0}
          </div>
          <div className="text-[11px] text-[var(--cc-subtle)] mt-0.5">
            {data?.open_trader_orders ?? 0} trader · {data?.open_lp_orders ?? 0} LP · {data?.partial_fills ?? 0} partial
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
            Executions (24h)
          </div>
          <div className="mt-1 text-[20px] font-bold cc-mono text-[var(--cc-ink)]">
            {data?.trades_24h ?? 0}
          </div>
          <div className="text-[11px] text-[var(--cc-subtle)] mt-0.5">
            {(data?.contracts_traded_24h ?? 0).toLocaleString('en-US')} contracts matched
          </div>
        </div>
        <div className="p-4">
          <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
            LP coverage
          </div>
          <div className="mt-1 text-[20px] font-bold cc-mono text-[var(--cc-ink)]">
            {data?.lp_quoting_markets ?? 0} / {data?.open_markets ?? 0}
          </div>
          <div className="text-[11px] text-[var(--cc-subtle)] mt-0.5">
            {data?.lp_configured_markets ?? 0} configured ·{' '}
            <span className={data && data.exceptions_count > 0 ? 'text-[var(--cc-warning)] font-semibold' : ''}>
              {data?.exceptions_count ?? 0} issue(s)
            </span>
          </div>
        </div>
      </div>

      {/* Category coverage matrix */}
      <div className="cc-card overflow-hidden">
        <div className="px-4 py-3 cc-card-header flex items-center justify-between gap-3">
          <div>
            <h2 className="text-[13px] font-bold text-[var(--cc-ink)]">Liquidity coverage by category</h2>
            <p className="text-[11px] text-[var(--cc-subtle)]">
              Separates organic trader orders from automated exchange LP quotes across all market categories.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/control/trading?tab=liquidity')}
            className="h-7 px-2.5 cc-btn-secondary text-[12px] cursor-pointer"
          >
            Inspect market liquidity
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 py-2.5">Category</th>
                <th className="px-4 py-2.5 text-right">Open contracts</th>
                <th className="px-4 py-2.5 text-right">LP configured</th>
                <th className="px-4 py-2.5 text-right">Actively quoting (LP)</th>
                <th className="px-4 py-2.5 text-right">With trader orders</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {(data?.categories ?? []).length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-[var(--cc-subtle)]">
                    No open markets right now.
                  </td>
                </tr>
              ) : (
                data!.categories.map((c) => (
                  <tr key={c.category} className="cc-table-row">
                    <td className="px-4 py-2.5 font-semibold capitalize text-[var(--cc-ink)]">
                      {c.category}
                    </td>
                    <td className="px-4 py-2.5 text-right cc-mono text-[var(--cc-ink)]">
                      {c.open_count}
                    </td>
                    <td className="px-4 py-2.5 text-right cc-mono text-[var(--cc-muted)]">
                      {c.lp_configured_count}
                    </td>
                    <td className="px-4 py-2.5 text-right cc-mono text-[var(--cc-nominal)]">
                      {c.lp_quoting_count}
                    </td>
                    <td className="px-4 py-2.5 text-right cc-mono text-[var(--cc-info)]">
                      {c.trader_resting_count}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/control/trading?tab=liquidity&category=${encodeURIComponent(c.category)}`)}
                        className="text-[11px] font-semibold text-[var(--cc-primary)] hover:underline cursor-pointer"
                      >
                        Manage
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Market-maker status breakdown */}
      <div className="cc-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-[13px] font-bold text-[var(--cc-ink)]">Automated market-maker health states</h2>
          <button
            type="button"
            onClick={() => onNavigate('/control/trading?tab=market-making')}
            className="text-[12px] font-semibold text-[var(--cc-primary)] hover:underline cursor-pointer"
          >
            Manage profiles & overrides →
          </button>
        </div>
        <div className="flex flex-wrap gap-3 text-[12px]">
          {Object.entries(data?.mm_statuses ?? {}).length === 0 ? (
            <span className="text-[var(--cc-subtle)]">No market-maker configurations recorded yet.</span>
          ) : (
            Object.entries(data!.mm_statuses).map(([stateKey, count]) => {
              const tone =
                stateKey === 'active'
                  ? 'text-[var(--cc-nominal)]'
                  : stateKey === 'paused' || stateKey === 'manual_only' || stateKey === 'idle'
                    ? 'text-[var(--cc-muted)]'
                    : 'text-[var(--cc-warning)]';
              return (
                <div
                  key={stateKey}
                  className="rounded-[6px] border border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] px-3 py-2 min-w-[120px]"
                >
                  <div className="text-[11px] uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
                    {stateKey.replace(/_/g, ' ')}
                  </div>
                  <div className={`text-[16px] font-bold cc-mono ${tone}`}>{count}</div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
