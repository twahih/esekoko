import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import {
  ControlApi,
  formatApiError,
  isApiStatus,
  type AdminProfile,
  type ModerationAuditRow,
  type ModerationQueueRow,
  type SupportMessageRow,
} from '../controlApi';
import { formatEpoch, humanizeStatus, statusTextTone } from '../format';
import type { ParsedControlRoute } from '../routes';
import { PageHeader, StatusBanner } from './ui';

interface ModerationWorkspaceProps {
  route: ParsedControlRoute;
  api: ControlApi;
  admin: AdminProfile;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}

const MOD_TABS = [
  { label: 'Reported content', path: '/control/moderation', section: null },
  { label: 'Support inbox', path: '/control/moderation/support', section: 'support' },
  { label: 'Moderation audit', path: '/control/moderation/audit', section: 'audit' },
];

export function ModerationWorkspace({
  route,
  api,
  admin,
  onNavigate,
  onDataChanged,
}: ModerationWorkspaceProps) {
  const canModerate =
    admin.role === 'owner' ||
    admin.role === 'platform_admin' ||
    admin.role === 'support' ||
    admin.role === 'moderator';

  return (
    <div className="space-y-5">
      <PageHeader
        title="Moderation & Support"
        subtitle="Reported social activity, trader support inbox, and moderation audit history."
      />

      <div className="flex flex-wrap items-center gap-1 border-b border-[var(--cc-border)] pb-2">
        {MOD_TABS.map((tab) => {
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

      {route.section === 'support' ? (
        <SupportInboxView
          api={api}
          canModerate={canModerate}
          onNavigate={onNavigate}
          onDataChanged={onDataChanged}
        />
      ) : route.section === 'audit' ? (
        <ModerationAuditView api={api} />
      ) : (
        <ReportedQueueView
          api={api}
          canModerate={canModerate}
          onNavigate={onNavigate}
          onDataChanged={onDataChanged}
        />
      )}
    </div>
  );
}

function ReportedQueueView({
  api,
  canModerate,
  onNavigate,
  onDataChanged,
}: {
  api: ControlApi;
  canModerate: boolean;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}) {
  const [rows, setRows] = useState<ModerationQueueRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setDenied(false);
    setError(null);
    try {
      setRows(await api.listModerationQueue());
    } catch (err) {
      if (isApiStatus(err, 403)) setDenied(true);
      else setError(formatApiError(err));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    if (!canModerate) {
      setDenied(true);
      setLoading(false);
      return;
    }
    load();
  }, [canModerate, load]);

  async function act(
    rep: ModerationQueueRow,
    action: 'hide' | 'restore' | 'dismiss' | 'suspend'
  ) {
    const reason = noteDraft[rep.report_id]?.trim() || `Operator action: ${action}`;
    const isCluster = rep.target_kind === 'cluster' || rep.target_type === 'cluster';
    setBusyId(rep.report_id);
    setError(null);
    setNotice(null);
    try {
      if (action === 'hide') {
        if (isCluster && rep.cluster_id != null) {
          await api.hideModerationCluster(rep.cluster_id, reason);
        } else if (rep.post_id != null) {
          await api.hideSocialPost(rep.post_id, reason);
        }
      } else if (action === 'restore') {
        if (isCluster && rep.cluster_id != null) {
          await api.restoreModerationCluster(rep.cluster_id, reason);
        } else if (rep.post_id != null) {
          await api.restoreSocialPost(rep.post_id, reason);
        }
      } else if (action === 'dismiss') {
        await api.dismissSocialReport(rep.report_id, reason);
      } else if (rep.author_id != null) {
        await api.suspendSocialUser(rep.author_id, { reason, days: 7 });
      }
      setNotice(`Moderation action recorded: ${humanizeStatus(action)}.`);
      await load();
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusyId(null);
    }
  }

  if (denied) {
    return (
      <div className="cc-card p-6 text-[13px] text-[var(--cc-muted)]">
        The moderation queue requires support, moderation, or platform administrator clearance. Read-only operators can inspect the Moderation audit tab.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-[13px] text-[var(--cc-muted)] cc-tabular">
          {rows.filter((r) => r.report_status === 'open').length} open report(s)
        </span>
        <button
          type="button"
          onClick={load}
          className="cc-btn-secondary h-8 px-2.5 text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {notice && <StatusBanner tone="ok">{notice}</StatusBanner>}
      {error && <StatusBanner tone="error">{error}</StatusBanner>}

      <div className="cc-card divide-y divide-[var(--cc-border)]">
        {loading ? (
          <div className="p-8 text-center text-[13px] text-[var(--cc-muted)]">Loading reports…</div>
        ) : rows.length === 0 ? (
          <div className="p-8 text-center text-[13px] text-[var(--cc-muted)]">
            No reported posts or stories in the queue.
          </div>
        ) : (
          rows.map((rep) => {
            const isCluster = rep.target_kind === 'cluster' || rep.target_type === 'cluster';
            const itemStatus = isCluster
              ? (rep.cluster_status || rep.post_status)
              : rep.post_status;
            const isVisible = isCluster ? itemStatus === 'published' : itemStatus === 'active';
            return (
              <div key={rep.report_id} className="p-4 space-y-2.5 text-[12px]">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {isCluster ? (
                      <>
                        <span className="font-semibold text-[var(--cc-ink)]">
                          Story #{rep.cluster_id ?? rep.target_id}
                        </span>
                        {rep.cluster_category && (
                          <span className="text-[var(--cc-muted)]">{rep.cluster_category}</span>
                        )}
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            rep.author_id != null && onNavigate(`/control/users/${rep.author_id}`)
                          }
                          className="font-semibold text-[var(--cc-ink)] hover:underline cursor-pointer"
                        >
                          @{rep.author_handle}
                        </button>
                        <span className="cc-mono text-[var(--cc-subtle)]">Post #{rep.post_id}</span>
                      </>
                    )}
                    <span className={`font-medium ${statusTextTone(itemStatus)}`}>
                      {isCluster ? 'Story' : 'Post'}: {humanizeStatus(itemStatus)}
                    </span>
                    <span className="text-[var(--cc-muted)]">
                      Report: {humanizeStatus(rep.report_status)}
                    </span>
                    {!isCluster && rep.author_suspended && (
                      <span className="font-semibold text-[var(--cc-critical)]">Author suspended</span>
                    )}
                  </div>
                  <span className="text-[var(--cc-subtle)] cc-mono">
                    Reported by @{rep.reporter_handle} · {formatEpoch(rep.reported_at)}
                  </span>
                </div>

                <div className="cc-card-subtle px-3 py-2 text-[var(--cc-ink)]">
                  {isCluster
                    ? (rep.cluster_title || rep.body || '(Story)')
                    : (rep.body || '(Media-only post)')}
                </div>

                <div className="text-[var(--cc-muted)]">
                  <span className="font-semibold text-[var(--cc-ink)]">Reason:</span> {rep.reason}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={noteDraft[rep.report_id] ?? ''}
                    onChange={(e) =>
                      setNoteDraft((prev) => ({ ...prev, [rep.report_id]: e.target.value }))
                    }
                    placeholder="Audit note / reason…"
                    className="cc-input h-8 min-w-[200px] flex-1 px-2.5 text-[12px]"
                  />
                  {isVisible ? (
                    <button
                      type="button"
                      disabled={busyId === rep.report_id}
                      onClick={() => act(rep, 'hide')}
                      className="cc-btn-secondary h-8 px-3 font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {isCluster ? 'Hide story' : 'Hide post'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busyId === rep.report_id}
                      onClick={() => act(rep, 'restore')}
                      className="h-8 px-3 rounded-[6px] border border-[var(--cc-nominal-border)] bg-[var(--cc-surface)] text-[var(--cc-nominal)] hover:bg-[var(--cc-nominal-bg)] font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {isCluster ? 'Restore story' : 'Restore post'}
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyId === rep.report_id}
                    onClick={() => act(rep, 'dismiss')}
                    className="cc-btn-secondary h-8 px-3 text-[var(--cc-muted)] font-semibold cursor-pointer disabled:opacity-50"
                  >
                    Dismiss report
                  </button>
                  {!isCluster && rep.author_id != null && (
                    <button
                      type="button"
                      disabled={busyId === rep.report_id}
                      onClick={() => act(rep, 'suspend')}
                      className="h-8 px-3 rounded-[6px] border border-[var(--cc-critical-border)] bg-[var(--cc-surface)] text-[var(--cc-critical)] hover:bg-[var(--cc-critical-bg)] font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Suspend 7d
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

function SupportInboxView({
  api,
  canModerate,
  onNavigate,
  onDataChanged,
}: {
  api: ControlApi;
  canModerate: boolean;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}) {
  const [rows, setRows] = useState<SupportMessageRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setDenied(false);
    setError(null);
    try {
      setRows(await api.listSupportMessages());
    } catch (err) {
      if (isApiStatus(err, 403)) setDenied(true);
      else setError(formatApiError(err));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    if (!canModerate) {
      setDenied(true);
      setLoading(false);
      return;
    }
    load();
  }, [canModerate, load]);

  async function updateMessage(msg: SupportMessageRow, status: 'in_progress' | 'resolved') {
    const note = noteDraft[msg.id]?.trim() || (status === 'resolved' ? 'Resolved by support.' : 'In review.');
    setBusyId(msg.id);
    setError(null);
    setNotice(null);
    try {
      await api.resolveSupportMessage(msg.id, { status, admin_note: note });
      setNotice(`Message #${msg.id} marked ${humanizeStatus(status)}.`);
      await load();
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusyId(null);
    }
  }

  if (denied) {
    return (
      <div className="cc-card p-6 text-[13px] text-[var(--cc-muted)]">
        The support inbox requires support or platform administrator clearance.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <span className="text-[13px] text-[var(--cc-muted)] cc-tabular">
          {rows.filter((m) => m.status !== 'resolved').length} open ticket(s)
        </span>
        <button
          type="button"
          onClick={load}
          className="cc-btn-secondary h-8 px-2.5 text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {notice && <StatusBanner tone="ok">{notice}</StatusBanner>}
      {error && <StatusBanner tone="error">{error}</StatusBanner>}

      <div className="cc-card divide-y divide-[var(--cc-border)]">
        {loading ? (
          <div className="p-8 text-center text-[13px] text-[var(--cc-muted)]">
            Loading support messages…
          </div>
        ) : rows.length === 0 ? (
          <div className="p-8 text-center text-[13px] text-[var(--cc-muted)]">
            No support messages received yet.
          </div>
        ) : (
          rows.map((m) => (
            <div key={m.id} className="p-4 space-y-2.5 text-[12px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-bold text-[var(--cc-ink)]">{m.subject}</span>
                  <span className="ml-2 text-[var(--cc-subtle)]">
                    ·{' '}
                    <button
                      type="button"
                      onClick={() => onNavigate(`/control/users/${m.user_id}`)}
                      className="hover:underline text-[var(--cc-ink)] cursor-pointer"
                    >
                      @{m.user_handle}
                    </button>{' '}
                    ({m.locale.toUpperCase()} / {m.topic})
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span
                    className={`font-semibold ${
                      m.status === 'resolved' ? 'text-[var(--cc-nominal)]' : 'text-[var(--cc-warning)]'
                    }`}
                  >
                    {humanizeStatus(m.status)}
                  </span>
                  <span className="cc-mono text-[var(--cc-subtle)]">{formatEpoch(m.created)}</span>
                </div>
              </div>
              <p className="whitespace-pre-wrap text-[var(--cc-muted)]">{m.body}</p>
              {m.status !== 'resolved' ? (
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={noteDraft[m.id] ?? ''}
                    onChange={(e) =>
                      setNoteDraft((prev) => ({ ...prev, [m.id]: e.target.value }))
                    }
                    placeholder="Resolution note…"
                    className="cc-input h-8 min-w-[200px] flex-1 px-2.5 text-[12px]"
                  />
                  <button
                    type="button"
                    disabled={busyId === m.id}
                    onClick={() => updateMessage(m, 'in_progress')}
                    className="cc-btn-secondary h-8 px-3 font-semibold cursor-pointer disabled:opacity-50"
                  >
                    In progress
                  </button>
                  <button
                    type="button"
                    disabled={busyId === m.id}
                    onClick={() => updateMessage(m, 'resolved')}
                    className="cc-btn-primary h-8 px-3 cursor-pointer disabled:opacity-50"
                  >
                    Mark resolved
                  </button>
                </div>
              ) : (
                m.admin_note && (
                  <div className="text-[var(--cc-muted)]">
                    <span className="font-semibold text-[var(--cc-ink)]">Resolution:</span>{' '}
                    {m.admin_note}
                  </div>
                )
              )}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function ModerationAuditView({ api }: { api: ControlApi }) {
  const [rows, setRows] = useState<ModerationAuditRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [history, setHistory] = useState<Array<string | null>>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (cur: string | null) => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.listModerationAudit({ limit: 25, cursor: cur ?? undefined });
        setRows(res.items);
        setNextCursor(res.page.has_more ? res.page.next_cursor : null);
      } catch (err) {
        setError(formatApiError(err));
        setRows([]);
      } finally {
        setLoading(false);
      }
    },
    [api]
  );

  useEffect(() => {
    setCursor(null);
    setHistory([]);
    load(null);
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => load(cursor)}
          className="cc-btn-secondary h-8 px-2.5 text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && <StatusBanner tone="error">{error}</StatusBanner>}

      <div className="cc-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 py-2.5">ID</th>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Actor</th>
                <th className="px-4 py-2.5">Target</th>
                <th className="px-4 py-2.5">Details</th>
                <th className="px-4 py-2.5">Time</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[var(--cc-muted)]">
                    Loading moderation audit trail…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[var(--cc-muted)]">
                    No moderation or support audit events recorded yet.
                  </td>
                </tr>
              ) : (
                rows.map((a) => (
                  <tr key={a.id} className="cc-table-row">
                    <td className="px-4 py-2.5 cc-mono text-[var(--cc-subtle)]">#{a.id}</td>
                    <td className="px-4 py-2.5 cc-mono font-medium text-[var(--cc-ink)]">
                      {a.action}
                    </td>
                    <td className="px-4 py-2.5 text-[var(--cc-muted)]">
                      {a.actor_name || (a.actor_id ? `#${a.actor_id}` : 'System')}
                    </td>
                    <td className="px-4 py-2.5 cc-mono text-[var(--cc-muted)]">
                      {a.target_type}
                      {a.target_id !== null ? `:${a.target_id}` : ''}
                    </td>
                    <td className="px-4 py-2.5 cc-mono text-[11px] text-[var(--cc-muted)] max-w-[320px] truncate">
                      {typeof a.details_parsed === 'string'
                        ? a.details_parsed
                        : JSON.stringify(a.details_parsed ?? {})}
                    </td>
                    <td className="px-4 py-2.5 cc-mono text-[var(--cc-subtle)] whitespace-nowrap">
                      {formatEpoch(a.created)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2.5 border-t border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] flex items-center justify-end gap-2 text-[12px]">
          <button
            type="button"
            disabled={history.length === 0 || loading}
            onClick={() => {
              const prev = history[history.length - 1];
              setHistory((h) => h.slice(0, -1));
              setCursor(prev);
              load(prev);
            }}
            className="cc-btn-secondary h-7 px-2.5 text-[12px] disabled:opacity-40 cursor-pointer"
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
            className="cc-btn-secondary h-7 px-2.5 text-[12px] disabled:opacity-40 cursor-pointer"
          >
            Next
          </button>
        </div>
      </div>
    </div>
  );
}
