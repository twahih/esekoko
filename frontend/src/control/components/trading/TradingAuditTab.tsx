import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { ControlApi, formatApiError, type TradingAuditItem } from '../../controlApi';
import { formatEpoch } from '../../format';
import { StatusBanner } from '../ui';

export function TradingAuditTab({ api }: { api: ControlApi }) {
  const [items, setItems] = useState<TradingAuditItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getTradingAudit(80);
      setItems(res.items);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-4">
      {error && <StatusBanner tone="error">{error}</StatusBanner>}
      <div className="flex items-center justify-between">
        <p className="text-[12px] text-[var(--cc-muted)]">
          Append-only record of order cancellations, liquidity profile changes, bulk assignments, risk caps, and trading halts.
        </p>
        <button
          type="button"
          onClick={load}
          className="h-8 px-2.5 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>
      <div className="cc-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 py-2.5">Time</th>
                <th className="px-4 py-2.5">Actor</th>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Target</th>
                <th className="px-4 py-2.5">Reason</th>
                <th className="px-4 py-2.5 text-right">Snapshot</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                    Loading audit log…
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                    No trading or liquidity audit events yet.
                  </td>
                </tr>
              ) : (
                items.map((item) => {
                  const open = expandedId === item.id;
                  return (
                    <tr key={item.id} className="cc-table-row align-top">
                      <td className="px-4 py-2.5 cc-mono text-[var(--cc-subtle)] whitespace-nowrap">
                        {formatEpoch(item.created)}
                      </td>
                      <td className="px-4 py-2.5 text-[var(--cc-ink)]">
                        {item.actor_name || (item.actor_id ? `Admin #${item.actor_id}` : 'System')}
                      </td>
                      <td className="px-4 py-2.5 cc-mono text-[11px] font-semibold text-[var(--cc-info)]">
                        {item.action}
                      </td>
                      <td className="px-4 py-2.5 cc-mono text-[var(--cc-muted)]">
                        {item.target_type}
                        {item.target_id !== null ? ` #${item.target_id}` : ''}
                      </td>
                      <td className="px-4 py-2.5 text-[var(--cc-muted)] max-w-[300px]">
                        <div>{item.reason || '—'}</div>
                        {open && (
                          <pre className="mt-2 p-2 rounded-[6px] bg-[var(--cc-surface-subtle)] border border-[var(--cc-border)] text-[10px] cc-mono overflow-x-auto max-w-[440px]">
                            {JSON.stringify(
                              {
                                details: item.details_parsed,
                                before: item.before,
                                after: item.after,
                              },
                              null,
                              2
                            )}
                          </pre>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => setExpandedId(open ? null : item.id)}
                          className="text-[11px] font-semibold text-[var(--cc-primary)] hover:underline cursor-pointer"
                        >
                          {open ? 'Hide' : 'Inspect'}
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
    </div>
  );
}
