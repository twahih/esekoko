import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  ControlApi,
  formatApiError,
  isApiStatus,
  type HealthSourcesResponse,
  type PageEnvelope,
} from '../controlApi';
import { formatSourceName, statusTextTone } from '../format';
import { getDomainDefinition, type ParsedControlRoute } from '../routes';

interface DomainLandingViewProps {
  route: ParsedControlRoute;
  api: ControlApi;
  onNavigate: (path: string) => void;
}

interface PreviewConfig {
  endpoint: string;
  title: string;
  columns: Array<{ key: string; label: string; mono?: boolean; align?: 'left' | 'right' }>;
}

const PREVIEW_BY_ROUTE: Record<string, PreviewConfig> = {
  markets: {
    endpoint: '/api/admin/v2/markets',
    title: 'Recent markets',
    columns: [
      { key: 'id', label: 'ID', mono: true },
      { key: 'title', label: 'Title' },
      { key: 'category', label: 'Category' },
      { key: 'status', label: 'Status', mono: true },
    ],
  },
  trading: {
    endpoint: '/api/admin/orders',
    title: 'Recent orders',
    columns: [
      { key: 'id', label: 'Order ID', mono: true },
      { key: 'market_id', label: 'Market', mono: true },
      { key: 'side', label: 'Side', mono: true },
      { key: 'price', label: 'Price', mono: true, align: 'right' },
      { key: 'remaining', label: 'Remaining', mono: true, align: 'right' },
      { key: 'status', label: 'Status', mono: true },
    ],
  },
  resolutions: {
    endpoint: '/api/admin/determinations',
    title: 'Recent determinations',
    columns: [
      { key: 'id', label: 'ID', mono: true },
      { key: 'market_id', label: 'Market', mono: true },
      { key: 'outcome', label: 'Proposed', mono: true },
      { key: 'status', label: 'Status', mono: true },
    ],
  },
  users: {
    endpoint: '/api/admin/v2/users',
    title: 'Account directory',
    columns: [
      { key: 'id', label: 'ID', mono: true },
      { key: 'name', label: 'Name' },
      { key: 'kyc_status', label: 'KYC', mono: true },
      { key: 'admin_role', label: 'Role', mono: true },
    ],
  },
  finance: {
    endpoint: '/api/admin/ledger',
    title: 'Ledger entries',
    columns: [
      { key: 'id', label: 'ID', mono: true },
      { key: 'user_id', label: 'User', mono: true },
      { key: 'kind', label: 'Kind', mono: true },
      { key: 'amount', label: 'Amount', mono: true, align: 'right' },
    ],
  },
  governance: {
    endpoint: '/api/admin/v2/audit',
    title: 'Audit trail',
    columns: [
      { key: 'id', label: 'ID', mono: true },
      { key: 'action', label: 'Action', mono: true },
      { key: 'target_type', label: 'Target', mono: true },
      { key: 'outcome', label: 'Outcome', mono: true },
    ],
  },
};

function cellText(value: unknown, key: string): string {
  if (value === null || value === undefined || value === '') return '—';
  if (key === 'sha256' && typeof value === 'string' && value.length > 16) {
    return `${value.slice(0, 12)}…`;
  }
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

export function DomainLandingView({ route, api, onNavigate }: DomainLandingViewProps) {
  const def = getDomainDefinition(route.domain);
  const tab = route.query.get('tab');
  const previewKey = route.section
    ? `${route.domain}:${route.section}`
    : tab
      ? `${route.domain}:${tab}`
      : route.domain;
  const previewConfig = PREVIEW_BY_ROUTE[previewKey] ?? PREVIEW_BY_ROUTE[route.domain];

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [pageData, setPageData] = useState<PageEnvelope | null>(null);
  const [sourcesHealth, setSourcesHealth] = useState<HealthSourcesResponse | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      setDenied(false);
      setPageData(null);
      setSourcesHealth(null);

      try {
        if (route.domain === 'sources' && !route.section) {
          const data = await api.getHealthSources(controller.signal);
          if (!cancelled) setSourcesHealth(data);
        } else if (previewConfig) {
          const data = await api.getPaged(
            previewConfig.endpoint,
            { limit: 10 },
            controller.signal
          );
          if (!cancelled) setPageData(data);
        }
      } catch (err) {
        if (cancelled) return;
        if (isApiStatus(err, 403)) {
          setDenied(true);
        } else {
          setError(formatApiError(err));
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [api, route.domain, route.section, previewConfig?.endpoint, refreshTick]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[20px] font-bold tracking-[-0.02em] text-[var(--cc-ink)]">
            {def.label}
            {route.entityId ? ` · #${route.entityId}` : ''}
          </h1>
          <p className="mt-0.5 text-[13px] text-[var(--cc-muted)]">{def.description}</p>
        </div>

        <button
          type="button"
          onClick={() => setRefreshTick((t) => t + 1)}
          disabled={loading}
          className="inline-flex items-center gap-1.5 h-8 px-3 cc-btn-secondary text-[12px] disabled:opacity-60 cursor-pointer cc-transition"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {def.subRoutes.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 border-b border-[var(--cc-border)] pb-2">
          {def.subRoutes.map((sub) => {
            const currentFull = `${route.pathname}${route.query.toString() ? `?${route.query.toString()}` : ''}`;
            const active =
              currentFull === sub.path ||
              (route.pathname === sub.path && !sub.path.includes('?') && !route.query.get('tab'));
            return (
              <button
                key={sub.path}
                type="button"
                onClick={() => onNavigate(sub.path)}
                className={`h-8 px-3 rounded-[6px] text-[12px] cursor-pointer cc-transition ${
                  active ? 'cc-tab-active' : 'cc-tab-idle font-medium'
                }`}
              >
                {sub.label}
              </button>
            );
          })}
        </div>
      )}

      {denied && (
        <div className="px-4 py-3 cc-card text-[13px] text-[var(--cc-muted)]">
          Your current operator role does not have permission to view this workspace.
        </div>
      )}

      {error && !denied && (
        <div className="px-4 py-3 cc-banner-error text-[13px]">{error}</div>
      )}

      {route.domain === 'sources' && !route.section && sourcesHealth && (
        <section className="cc-card overflow-hidden">
          <div className="px-4 py-3 cc-card-header flex items-center justify-between">
            <h2 className="text-[14px] font-semibold text-[var(--cc-ink)]">
              Data feeds ({sourcesHealth.sources.length})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="cc-table-head text-[11px] font-semibold">
                  <th className="px-4 h-9">Feed</th>
                  <th className="px-4 h-9">Health</th>
                  <th className="px-4 h-9 text-right">Requests today</th>
                  <th className="px-4 h-9 text-right">Errors (24h)</th>
                </tr>
              </thead>
              <tbody className="cc-table-body text-[13px]">
                {sourcesHealth.sources.map((src) => (
                  <tr key={src.id} className="h-9 cc-table-row">
                    <td className="px-4 font-medium text-[var(--cc-ink)]">
                      {formatSourceName(src.source_key, src.name)}
                    </td>
                    <td className={`px-4 font-medium ${statusTextTone(src.health)}`}>
                      {src.health}
                    </td>
                    <td className="px-4 text-right cc-mono text-[var(--cc-muted)]">
                      {src.requests_used_today}/{src.request_limit || '∞'}
                    </td>
                    <td
                      className={`px-4 text-right cc-mono ${
                        src.errors_24h > 0 ? 'text-[var(--cc-critical)]' : 'text-[var(--cc-muted)]'
                      }`}
                    >
                      {src.errors_24h}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {previewConfig && route.domain !== 'sources' && pageData && (
        <section className="cc-card overflow-hidden">
          <div className="px-4 py-3 cc-card-header flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold text-[var(--cc-ink)]">{previewConfig.title}</h2>
            <span className="text-[11px] cc-mono text-[var(--cc-subtle)]">
              Showing {pageData.page.returned}
              {typeof pageData.page.total === 'number' ? ` of ${pageData.page.total}` : ''}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="cc-table-head text-[11px] font-semibold">
                  {previewConfig.columns.map((col) => (
                    <th
                      key={col.key}
                      className={`px-4 h-9 ${col.align === 'right' ? 'text-right' : 'text-left'}`}
                    >
                      {col.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="cc-table-body text-[13px]">
                {pageData.items.map((row, idx) => (
                  <tr key={String(row.id ?? idx)} className="h-9 cc-table-row">
                    {previewConfig.columns.map((col) => (
                      <td
                        key={col.key}
                        className={`px-4 whitespace-nowrap ${
                          col.align === 'right' ? 'text-right' : 'text-left'
                        } ${col.mono ? 'cc-mono text-[var(--cc-ink)]' : 'text-[var(--cc-muted)]'}`}
                      >
                        {cellText(row[col.key], col.key)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
