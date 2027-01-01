import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Download, RefreshCw } from 'lucide-react';
import {
  ControlApi,
  formatApiError,
  type HealthBackupsResponse,
  type HealthPostgresResponse,
  type HealthPushResponse,
  type HealthSourcesResponse,
  type HealthWorkersResponse,
} from '../controlApi';
import { formatEpoch, statusTextTone } from '../format';
import type { ParsedControlRoute } from '../routes';
import { PageHeader, StatusBanner } from './ui';

interface HealthWorkspaceProps {
  route: ParsedControlRoute;
  api: ControlApi;
  onNavigate: (path: string) => void;
}

const HEALTH_TABS = [
  { label: 'Readiness', path: '/control/health', section: null },
  { label: 'Workers & leases', path: '/control/health/workers', section: 'workers' },
  { label: 'Push outbox', path: '/control/health/push', section: 'push' },
  { label: 'Backups', path: '/control/health/backups', section: 'backups' },
];

export function HealthWorkspace({ route, api, onNavigate }: HealthWorkspaceProps) {
  const [workers, setWorkers] = useState<HealthWorkersResponse | null>(null);
  const [push, setPush] = useState<HealthPushResponse | null>(null);
  const [backups, setBackups] = useState<HealthBackupsResponse | null>(null);
  const [sources, setSources] = useState<HealthSourcesResponse | null>(null);
  const [postgres, setPostgres] = useState<HealthPostgresResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [diagBusy, setDiagBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [w, p, b, s, pg] = await Promise.all([
        api.getHealthWorkers(),
        api.getHealthPush(),
        api.getHealthBackups(),
        api.getHealthSources(),
        api.getHealthPostgres(),
      ]);
      setWorkers(w);
      setPush(p);
      setBackups(b);
      setSources(s);
      setPostgres(pg);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  async function handleDownloadDiagnostics() {
    setDiagBusy(true);
    setError(null);
    try {
      const snapshot = await api.getHealthDiagnostics();
      const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `esekoko-diagnostics-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setDiagBusy(false);
    }
  }

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-5">
      <PageHeader
        title="Platform Health"
        subtitle="Venue readiness, worker leases, notification delivery queue, system backups, and data feed health."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={diagBusy}
              onClick={() => void handleDownloadDiagnostics()}
              className="cc-btn-secondary h-8 px-2.5 text-[12px] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              {diagBusy ? 'Preparing…' : 'Download diagnostics'}
            </button>
            <button
              type="button"
              onClick={load}
              className="cc-btn-secondary h-8 px-2.5 text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        }
      />

      <div className="flex flex-wrap items-center gap-1 border-b border-[var(--cc-border)] pb-2">
        {HEALTH_TABS.map((tab) => {
          const active = route.section === tab.section;
          return (
            <button
              key={tab.path}
              type="button"
              onClick={() => onNavigate(tab.path)}
              className={`h-8 px-3 rounded-[6px] text-[12px] cursor-pointer cc-transition ${
                active ? 'cc-tab-active' : 'cc-tab-idle font-medium'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {error && <StatusBanner tone="error">{error}</StatusBanner>}

      {loading && !workers ? (
        <div className="cc-card p-8 text-center text-[13px] text-[var(--cc-muted)]">
          Loading venue readiness…
        </div>
      ) : route.section === 'workers' && workers ? (
        <WorkersHealthPanel workers={workers} />
      ) : route.section === 'push' && push ? (
        <PushHealthPanel push={push} />
      ) : route.section === 'backups' && backups ? (
        <BackupsHealthPanel backups={backups} />
      ) : (
        <ReadinessOverviewPanel
          workers={workers}
          push={push}
          backups={backups}
          sources={sources}
          postgres={postgres}
          onNavigate={onNavigate}
        />
      )}
    </div>
  );
}

function ReadinessOverviewPanel({
  workers,
  push,
  backups,
  sources,
  postgres,
  onNavigate,
}: {
  workers: HealthWorkersResponse | null;
  push: HealthPushResponse | null;
  backups: HealthBackupsResponse | null;
  sources: HealthSourcesResponse | null;
  postgres: HealthPostgresResponse | null;
  onNavigate: (path: string) => void;
}) {
  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const errorSources = sources ? sources.sources.filter((s) => s.health === 'error').length : 0;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('/control/health/workers')}
          className="text-left cc-card p-4 hover:border-[var(--cc-border-strong)] cursor-pointer cc-transition"
        >
          <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
            Background worker
          </div>
          <div
            className={`mt-1 text-[20px] font-bold cc-mono ${
              workers?.worker_status === 'healthy'
                ? 'text-[var(--cc-ok)]'
                : workers?.worker_status === 'stale' || workers?.worker_status === 'degraded'
                ? 'text-[var(--cc-warning)]'
                : workers
                ? 'text-[var(--cc-danger)]'
                : 'text-[var(--cc-ink)]'
            }`}
          >
            {workers?.worker_status
              ? workers.worker_status === 'healthy'
                ? 'Healthy'
                : workers.worker_status === 'degraded'
                ? 'Degraded'
                : workers.worker_status === 'stale'
                ? 'Stale'
                : 'Stopped'
              : '—'}
          </div>
          <div className="text-[12px] text-[var(--cc-muted)] mt-0.5">
            {workers
              ? `${workers.worker_mode && workers.worker_mode !== 'unknown' ? `${workers.worker_mode} · ` : ''}${
                  workers.degraded_steps && workers.degraded_steps.length > 0
                    ? `failing: ${workers.degraded_steps.join(', ')}`
                    : workers.heartbeat_age_seconds != null
                    ? `heartbeat ${workers.heartbeat_age_seconds.toFixed(1)}s ago`
                    : 'no heartbeat recorded'
                }`
              : 'Checking worker heartbeat…'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('/control/health/push')}
          className="text-left cc-card p-4 hover:border-[var(--cc-border-strong)] cursor-pointer cc-transition"
        >
          <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
            Notification queue
          </div>
          <div className="mt-1 text-[20px] font-bold cc-mono text-[var(--cc-ink)]">
            {push ? push.subscriptions.active : '—'}
          </div>
          <div className="text-[12px] text-[var(--cc-muted)] mt-0.5">
            Push delivery: {push?.vapid_configured ? 'Configured' : 'Standby'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('/control/health/backups')}
          className="text-left cc-card p-4 hover:border-[var(--cc-border-strong)] cursor-pointer cc-transition"
        >
          <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
            System backups
          </div>
          <div className="mt-1 text-[20px] font-bold cc-mono text-[var(--cc-ink)]">
            {backups ? backups.backup_count : '—'}
          </div>
          <div className="text-[12px] text-[var(--cc-muted)] mt-0.5">
            Offsite mirror: {backups?.offsite_provider || 'Not configured'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('/control/sources')}
          className="text-left cc-card p-4 hover:border-[var(--cc-border-strong)] cursor-pointer cc-transition"
        >
          <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
            Data feeds
          </div>
          <div className="mt-1 text-[20px] font-bold cc-mono text-[var(--cc-ink)]">
            {sources ? sources.sources.length : '—'}
          </div>
          <div
            className={`text-[12px] mt-0.5 ${
              errorSources > 0 ? 'text-[var(--cc-critical)] font-medium' : 'text-[var(--cc-muted)]'
            }`}
          >
            {sources ? `${errorSources} feed error(s)` : '—'}
          </div>
        </button>
      </div>

      {postgres && (
        <div className="cc-card overflow-hidden">
          <button
            type="button"
            onClick={() => setShowDiagnostics((v) => !v)}
            className="w-full px-5 py-3 flex items-center justify-between text-left hover:bg-[var(--cc-surface-hover)] cursor-pointer cc-transition"
          >
            <span className="text-[13px] font-semibold text-[var(--cc-ink)] inline-flex items-center gap-2">
              {showDiagnostics ? (
                <ChevronDown className="h-4 w-4 text-[var(--cc-subtle)]" />
              ) : (
                <ChevronRight className="h-4 w-4 text-[var(--cc-subtle)]" />
              )}
              Technical diagnostics
            </span>
            <span className="cc-mono text-[11px] text-[var(--cc-subtle)]">
              Storage & pool status · Checked {formatEpoch(postgres.checked_at)}
            </span>
          </button>

          {showDiagnostics && (
            <div className="px-5 pb-5 pt-2 border-t border-[var(--cc-border)] space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[12px]">
                <div className="cc-card-subtle flex items-center justify-between px-3 py-2">
                  <span className="text-[var(--cc-muted)]">Active backend</span>
                  <span className="cc-mono font-semibold text-[var(--cc-ink)]">
                    {postgres.active_backend ?? 'sqlite'}
                  </span>
                </div>
                <div className="cc-card-subtle flex items-center justify-between px-3 py-2">
                  <span className="text-[var(--cc-muted)]">PG driver</span>
                  <span
                    className={`font-semibold ${
                      postgres.driver_available
                        ? 'text-[var(--cc-nominal)]'
                        : 'text-[var(--cc-subtle)]'
                    }`}
                  >
                    {postgres.driver_available ? 'Available' : 'Not installed'}
                  </span>
                </div>
                <div className="cc-card-subtle flex items-center justify-between px-3 py-2">
                  <span className="text-[var(--cc-muted)]">Connection pooler</span>
                  <span
                    className={`font-semibold ${
                      postgres.pool_available
                        ? 'text-[var(--cc-nominal)]'
                        : 'text-[var(--cc-subtle)]'
                    }`}
                  >
                    {postgres.pool_available
                      ? postgres.pool_initialized
                        ? 'Initialized'
                        : 'Ready'
                      : 'Single-conn fallback'}
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-[12px]">
                {Object.entries(postgres.capabilities).map(([k, v]) => (
                  <div key={k} className="cc-card-subtle flex items-center justify-between px-3 py-2">
                    <span className="text-[var(--cc-muted)]">{k.replace(/_/g, ' ')}</span>
                    <span
                      className={`font-semibold ${
                        v ? 'text-[var(--cc-nominal)]' : 'text-[var(--cc-warning)]'
                      }`}
                    >
                      {v ? 'Yes' : 'Pending'}
                    </span>
                  </div>
                ))}
              </div>
              <p className="text-[12px] text-[var(--cc-muted)]">{postgres.note}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function WorkersHealthPanel({ workers }: { workers: HealthWorkersResponse }) {
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  const status = workers.worker_status ?? (workers.embedded_worker_enabled ? 'stale' : 'stopped');
  const errorEntries = Object.entries(workers.worker_errors ?? {});
  return (
    <div className="space-y-4">
      <div
        className={`cc-card p-3.5 text-[12px] flex flex-wrap items-center justify-between gap-2 ${
          status === 'healthy'
            ? 'border-[var(--cc-ok)]/40'
            : status === 'stale' || status === 'degraded'
            ? 'border-[var(--cc-warning)]/60 bg-[var(--cc-warning)]/10'
            : 'border-[var(--cc-danger)]/60 bg-[var(--cc-danger)]/10'
        }`}
      >
        <div>
          <span className="font-semibold text-[var(--cc-ink)]">
            Worker status:{' '}
            {status === 'healthy'
              ? 'Healthy'
              : status === 'degraded'
              ? 'Degraded (step errors)'
              : status === 'stale'
              ? 'Stale heartbeat'
              : 'Stopped'}
          </span>
          <span className="ml-2 text-[var(--cc-muted)]">
            Mode: {workers.worker_mode && workers.worker_mode !== 'unknown' ? workers.worker_mode : 'unreported'}
            {workers.heartbeat_owner ? ` (${workers.heartbeat_owner})` : ''}
            {workers.heartbeat_age_seconds != null ? ` · last seen ${workers.heartbeat_age_seconds.toFixed(1)}s ago` : ''}
          </span>
        </div>
        {status !== 'healthy' && (
          <span className="text-[11px] font-medium text-[var(--cc-ink)]">
            {status === 'degraded'
              ? 'One or more worker steps are failing.'
              : 'Market closes and settlements will pause until a worker runs.'}
          </span>
        )}
      </div>
      {errorEntries.length > 0 && (
        <div className="cc-card p-3.5 border-[var(--cc-warning)]/60 bg-[var(--cc-warning)]/5 text-[12px] space-y-1.5">
          <div className="font-semibold text-[var(--cc-ink)]">Failing worker steps</div>
          {errorEntries.map(([step, info]) => (
            <div key={step} className="text-[var(--cc-muted)] cc-mono break-words">
              <span className="font-semibold text-[var(--cc-ink)]">{step}</span> ({info.consecutive_failures}x):{' '}
              {info.last_error || 'Unknown error'}
            </div>
          ))}
        </div>
      )}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="cc-card p-4">
          <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
            Overdue opens
          </div>
          <div className="mt-1 text-[20px] font-bold cc-mono text-[var(--cc-ink)]">
            {workers.due_lifecycle_backlog.overdue_scheduled_opens}
          </div>
        </div>
        <div className="cc-card p-4">
          <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
            Overdue closes
          </div>
          <div className="mt-1 text-[20px] font-bold cc-mono text-[var(--cc-ink)]">
            {workers.due_lifecycle_backlog.overdue_closes}
          </div>
        </div>
        <div className="cc-card p-4">
          <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
            Settlements ready
          </div>
          <div className="mt-1 text-[20px] font-bold cc-mono text-[var(--cc-ink)]">
            {workers.due_lifecycle_backlog.pending_settlements_ready}
          </div>
        </div>
      </div>

      <div className="cc-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 py-2.5">Job</th>
                <th className="px-4 py-2.5">Owner</th>
                <th className="px-4 py-2.5">State</th>
                <th className="px-4 py-2.5 text-right">Age (s)</th>
                <th className="px-4 py-2.5">Lease expiry</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {workers.leases.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-[var(--cc-muted)]">
                    No active worker leases recorded.
                  </td>
                </tr>
              ) : (
                workers.leases.map((l) => (
                  <tr key={l.job_name} className="cc-table-row">
                    <td className="px-4 py-2.5 cc-mono font-medium text-[var(--cc-ink)]">
                      {l.job_name}
                    </td>
                    <td className="px-4 py-2.5 cc-mono text-[var(--cc-muted)]">{l.owner}</td>
                    <td
                      className={`px-4 py-2.5 font-medium ${
                        l.expired ? 'text-[var(--cc-warning)]' : 'text-[var(--cc-nominal)]'
                      }`}
                    >
                      {l.expired ? 'Expired' : 'Active'}
                    </td>
                    <td className="px-4 py-2.5 text-right cc-mono text-[var(--cc-ink)]">
                      {Math.round(l.age_seconds)}
                    </td>
                    <td className="px-4 py-2.5 cc-mono text-[var(--cc-subtle)]">
                      {formatEpoch(l.lease_expiry)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="cc-card overflow-hidden">
        <button
          type="button"
          onClick={() => setShowDiagnostics((v) => !v)}
          className="w-full px-4 py-2.5 flex items-center justify-between text-left hover:bg-[var(--cc-surface-hover)] cursor-pointer text-[12px] font-medium text-[var(--cc-muted)]"
        >
          <span className="inline-flex items-center gap-1.5">
            {showDiagnostics ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            Technical diagnostics
          </span>
          <span className="cc-mono text-[11px] text-[var(--cc-subtle)]">
            {workers.instrumentation.heartbeat_history}
          </span>
        </button>
        {showDiagnostics && (
          <div className="px-4 py-3 border-t border-[var(--cc-border)] text-[12px] text-[var(--cc-muted)]">
            {workers.instrumentation.note}
          </div>
        )}
      </div>
    </div>
  );
}

function PushHealthPanel({ push }: { push: HealthPushResponse }) {
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="cc-card p-4">
          <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
            Push gateway
          </div>
          <div
            className={`mt-1 text-[16px] font-bold ${
              push.vapid_configured ? 'text-[var(--cc-nominal)]' : 'text-[var(--cc-warning)]'
            }`}
          >
            {push.vapid_configured ? 'Configured' : 'Standby'}
          </div>
        </div>
        <div className="cc-card p-4">
          <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
            Active subscriptions
          </div>
          <div className="mt-1 text-[20px] font-bold cc-mono text-[var(--cc-ink)]">
            {push.subscriptions.active}
          </div>
        </div>
        <div className="cc-card p-4">
          <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
            Inactive subscriptions
          </div>
          <div className="mt-1 text-[20px] font-bold cc-mono text-[var(--cc-subtle)]">
            {push.subscriptions.inactive}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="cc-card p-4 space-y-2">
          <h2 className="text-[13px] font-bold text-[var(--cc-ink)]">Outbox by status</h2>
          {Object.keys(push.outbox_by_status).length === 0 ? (
            <div className="text-[12px] text-[var(--cc-muted)]">No queued notifications.</div>
          ) : (
            Object.entries(push.outbox_by_status).map(([k, v]) => (
              <div key={k} className="flex justify-between text-[12px]">
                <span className={`capitalize ${statusTextTone(k)}`}>{k}</span>
                <span className="cc-mono font-medium text-[var(--cc-ink)]">{v}</span>
              </div>
            ))
          )}
        </div>
        <div className="cc-card p-4 space-y-2">
          <h2 className="text-[13px] font-bold text-[var(--cc-ink)]">Deliveries by status</h2>
          {Object.keys(push.deliveries_by_status).length === 0 ? (
            <div className="text-[12px] text-[var(--cc-muted)]">No deliveries recorded.</div>
          ) : (
            Object.entries(push.deliveries_by_status).map(([k, v]) => (
              <div key={k} className="flex justify-between text-[12px]">
                <span className={`capitalize ${statusTextTone(k)}`}>{k}</span>
                <span className="cc-mono font-medium text-[var(--cc-ink)]">{v}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function BackupsHealthPanel({ backups }: { backups: HealthBackupsResponse }) {
  const [showDiagnostics, setShowDiagnostics] = useState(false);

  return (
    <div className="space-y-4">
      <div className="cc-card p-5 space-y-3 text-[12px]">
        <h2 className="text-[14px] font-bold text-[var(--cc-ink)]">Backup archive status</h2>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-y-2">
          <dt className="text-[var(--cc-muted)]">Archive directory available</dt>
          <dd className="font-medium text-[var(--cc-ink)]">
            {backups.directory_exists ? 'Yes' : 'No'}
          </dd>
          <dt className="text-[var(--cc-muted)]">Snapshot count</dt>
          <dd className="cc-mono font-medium text-[var(--cc-ink)]">{backups.backup_count}</dd>
          <dt className="text-[var(--cc-muted)]">Offsite mirror</dt>
          <dd className="cc-mono text-[var(--cc-ink)]">
            {backups.offsite_provider || 'Not configured'}
          </dd>
          <dt className="text-[var(--cc-muted)]">Snapshot cadence</dt>
          <dd className="cc-mono text-[var(--cc-ink)]">{backups.backup_interval_seconds}s</dd>
          {backups.latest_backup && (
            <>
              <dt className="text-[var(--cc-muted)]">Latest archive</dt>
              <dd className="cc-mono text-[var(--cc-ink)]">
                {backups.latest_backup.filename} (
                {backups.latest_backup.size_bytes.toLocaleString('en-US')} bytes)
              </dd>
              <dt className="text-[var(--cc-muted)]">Integrity checksum</dt>
              <dd
                className={
                  backups.latest_backup.checksum_verified
                    ? 'text-[var(--cc-nominal)] font-medium'
                    : 'text-[var(--cc-warning)] font-medium'
                }
              >
                {backups.latest_backup.checksum_verified === null
                  ? 'Pending sidecar'
                  : backups.latest_backup.checksum_verified
                    ? 'Verified'
                    : backups.latest_backup.checksum_error || 'Failed'}
              </dd>
            </>
          )}
        </dl>
      </div>

      <div className="cc-card overflow-hidden">
        <button
          type="button"
          onClick={() => setShowDiagnostics((v) => !v)}
          className="w-full px-4 py-2.5 flex items-center justify-between text-left hover:bg-[var(--cc-surface-hover)] cursor-pointer text-[12px] font-medium text-[var(--cc-muted)]"
        >
          <span className="inline-flex items-center gap-1.5">
            {showDiagnostics ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            Technical diagnostics
          </span>
          <span className="cc-mono text-[11px] text-[var(--cc-subtle)]">
            Restore & offsite telemetry
          </span>
        </button>
        {showDiagnostics && (
          <div className="px-4 py-3 border-t border-[var(--cc-border)] text-[12px] text-[var(--cc-muted)] space-y-1">
            <div>
              Restore drill ({backups.instrumentation.restore_drill_history}) · Offsite ledger (
              {backups.instrumentation.offsite_upload_ledger})
            </div>
            <div>{backups.instrumentation.note}</div>
          </div>
        )}
      </div>
    </div>
  );
}
