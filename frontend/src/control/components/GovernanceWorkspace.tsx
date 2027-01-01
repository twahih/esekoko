import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import {
  ControlApi,
  formatApiError,
  isApiStatus,
  isStepUpRequiredError,
  type AdminProfile,
  type AdminSettings,
  type AdminUserRow,
  type ApiKeyRow,
  type ApiKeyUsageResponse,
  type AuditV2Row,
  type StepUpResponse,
  type WebhookDeliveryRow,
  type WebhookRow,
} from '../controlApi';
import { formatEpoch } from '../format';
import {
  DEFAULT_ROLE_DEFINITIONS,
  hasCapability,
  isStepUpActive,
  roleLabel,
  type RoleDefinitionMeta,
} from '../roles';
import type { ParsedControlRoute } from '../routes';
import { StepUpModal } from './StepUpModal';
import { PageHeader, StatusBanner } from './ui';

interface GovernanceWorkspaceProps {
  route: ParsedControlRoute;
  api: ControlApi;
  admin: AdminProfile;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
  onAdminUpdated?: (next: AdminProfile) => void;
}

const GOV_TABS = [
  { label: 'Operator roles', path: '/control/governance', section: null },
  { label: 'Audit log', path: '/control/governance/audit', section: 'audit' },
  { label: 'Webhooks & API keys', path: '/control/governance/integrations', section: 'integrations' },
  { label: 'Venue settings', path: '/control/governance/settings', section: 'settings' },
  { label: 'Two-factor security', path: '/control/governance/security', section: 'security' },
];

export function GovernanceWorkspace({
  route,
  api,
  admin,
  onNavigate,
  onDataChanged,
  onAdminUpdated,
}: GovernanceWorkspaceProps) {
  const isOwner = admin.role === 'owner';
  const canManageWebhooks = hasCapability(admin, 'webhooks_write');
  const canManageApiKeys = hasCapability(admin, 'api_keys_manage');

  const handleStepUpVerified = useCallback(
    (res: StepUpResponse) => {
      onAdminUpdated?.({
        ...admin,
        admin_2fa_verified_at: res.admin_2fa_verified_at,
        step_up_valid: res.step_up_valid,
        step_up_expires_at: res.step_up_expires_at,
        step_up_ttl_seconds: res.step_up_ttl_seconds,
      });
    },
    [admin, onAdminUpdated]
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Governance"
        subtitle="Operator permissions, immutable audit trail, webhooks, API credentials, venue configuration, and two-factor security."
      />

      <div className="flex flex-wrap items-center gap-1 border-b border-[var(--cc-border)] pb-2">
        {GOV_TABS.map((tab) => {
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

      {route.section === 'audit' ? (
        <AuditExplorerView api={api} initialAction={route.query.get('q') ?? ''} />
      ) : route.section === 'integrations' ? (
        <IntegrationsView
          api={api}
          isOwner={canManageWebhooks}
          canManageApiKeys={canManageApiKeys}
          onStepUpVerified={handleStepUpVerified}
        />
      ) : route.section === 'settings' ? (
        <SettingsView api={api} isOwner={isOwner} onDataChanged={onDataChanged} />
      ) : route.section === 'security' ? (
        <SecurityTotpView
          api={api}
          admin={admin}
          onStepUpVerified={handleStepUpVerified}
        />
      ) : (
        <AdminRolesView
          api={api}
          isOwner={isOwner}
          onNavigate={onNavigate}
          onStepUpVerified={handleStepUpVerified}
        />
      )}
    </div>
  );
}

function AdminRolesView({
  api,
  isOwner,
  onNavigate,
  onStepUpVerified,
}: {
  api: ControlApi;
  isOwner: boolean;
  onNavigate: (path: string) => void;
  onStepUpVerified: (res: StepUpResponse) => void;
}) {
  const [rows, setRows] = useState<AdminUserRow[]>([]);
  const [roleDefs, setRoleDefs] = useState<RoleDefinitionMeta[]>(DEFAULT_ROLE_DEFINITIONS);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedRole, setSelectedRole] = useState<Record<number, string>>({});
  const [reasonDraft, setReasonDraft] = useState<Record<number, string>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [pendingStepUpUserId, setPendingStepUpUserId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, rolesRes] = await Promise.all([
        api.listUsersV2({ is_admin: 1, limit: 100 }),
        api.getAdminRoles().catch(() => null),
      ]);
      setRows(res.items);
      if (rolesRes?.role_definitions && rolesRes.role_definitions.length > 0) {
        setRoleDefs(rolesRes.role_definitions);
      }
      const map: Record<number, string> = {};
      for (const r of res.items) map[r.id] = r.admin_role ?? 'owner';
      setSelectedRole(map);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  async function saveRole(userId: number) {
    const reason = (reasonDraft[userId] ?? '').trim();
    if (reason.length < 5) {
      setError('Enter an audit reason of at least 5 characters.');
      return;
    }
    setBusyId(userId);
    setError(null);
    setNotice(null);
    try {
      const role = selectedRole[userId];
      await api.assignAdminRole(userId, { role, reason });
      setReasonDraft((prev) => ({ ...prev, [userId]: '' }));
      setNotice(`Role updated to ${roleLabel(role, roleDefs)} for Operator #${userId}.`);
      await load();
    } catch (err) {
      if (isStepUpRequiredError(err)) {
        setPendingStepUpUserId(userId);
      } else {
        setError(formatApiError(err));
      }
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      {notice && <StatusBanner tone="ok">{notice}</StatusBanner>}
      {error && <StatusBanner tone="error">{error}</StatusBanner>}

      <div className="cc-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 py-2.5">Operator</th>
                <th className="px-4 py-2.5">2FA Status</th>
                <th className="px-4 py-2.5">Role</th>
                <th className="px-4 py-2.5">Audit reason</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[var(--cc-muted)]">
                    Loading operator accounts…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[var(--cc-muted)]">
                    No operator accounts returned.
                  </td>
                </tr>
              ) : (
                rows.map((u) => (
                  <tr key={u.id} className="cc-table-row">
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/control/users/${u.id}`)}
                        className="font-medium text-[var(--cc-ink)] hover:underline cursor-pointer"
                      >
                        {u.name || `Operator #${u.id}`}
                      </button>
                      <span className="ml-2 cc-mono text-[var(--cc-subtle)]">#{u.id}</span>
                    </td>
                    <td
                      className={`px-4 py-2.5 font-medium ${
                        u.totp_enabled ? 'text-[var(--cc-nominal)]' : 'text-[var(--cc-warning)]'
                      }`}
                    >
                      {u.totp_enabled ? 'Enabled' : 'Pending'}
                    </td>
                    <td className="px-4 py-2.5">
                      {isOwner ? (
                        <select
                          value={selectedRole[u.id] ?? u.admin_role ?? 'owner'}
                          onChange={(e) =>
                            setSelectedRole((prev) => ({ ...prev, [u.id]: e.target.value }))
                          }
                          className="cc-input h-7 px-2 text-[12px]"
                        >
                          {roleDefs.map((rd) => (
                            <option key={rd.id} value={rd.id}>
                              {rd.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="text-[var(--cc-ink)]">
                          {roleLabel(u.admin_role ?? 'owner', roleDefs)}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      {isOwner ? (
                        <input
                          type="text"
                          value={reasonDraft[u.id] ?? ''}
                          onChange={(e) =>
                            setReasonDraft((prev) => ({ ...prev, [u.id]: e.target.value }))
                          }
                          placeholder="Reason (min 5 chars)…"
                          className="cc-input h-7 w-full min-w-[160px] px-2 text-[12px]"
                        />
                      ) : (
                        <span className="text-[var(--cc-subtle)]">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      {isOwner ? (
                        <button
                          type="button"
                          disabled={busyId === u.id}
                          onClick={() => saveRole(u.id)}
                          className="cc-btn-primary h-7 px-2.5 text-[12px] disabled:opacity-50 cursor-pointer"
                        >
                          Save
                        </button>
                      ) : (
                        <span className="text-[var(--cc-subtle)]">Owner only</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="cc-card p-5 space-y-3">
        <h2 className="text-[14px] font-bold text-[var(--cc-ink)]">Operator clearance matrix</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {roleDefs.map((rd) => (
            <div key={rd.id} className="cc-card-subtle p-3 space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] font-bold text-[var(--cc-ink)]">{rd.label}</span>
                <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.04em]">
                  {rd.maker_checker === 'maker' && (
                    <span className="px-1.5 py-0.5 rounded bg-[var(--cc-info-bg)] text-[var(--cc-info)] border border-[var(--cc-info-border)]">
                      Maker
                    </span>
                  )}
                  {rd.maker_checker === 'checker' && (
                    <span className="px-1.5 py-0.5 rounded bg-[var(--cc-nominal-bg)] text-[var(--cc-nominal)] border border-[var(--cc-nominal-border)]">
                      Checker
                    </span>
                  )}
                  {rd.is_legacy && (
                    <span className="px-1.5 py-0.5 rounded bg-[var(--cc-warning-bg)] text-[var(--cc-warning)] border border-[var(--cc-warning-border)]">
                      Legacy
                    </span>
                  )}
                  <span className="px-1.5 py-0.5 rounded bg-[var(--cc-surface)] text-[var(--cc-muted)] border border-[var(--cc-border)]">
                    PII: {rd.pii_access}
                  </span>
                </div>
              </div>
              <p className="text-[11px] text-[var(--cc-muted)] leading-relaxed">{rd.description}</p>
            </div>
          ))}
        </div>
      </div>

      <StepUpModal
        open={pendingStepUpUserId !== null}
        api={api}
        actionLabel="operator role assignment"
        onClose={() => setPendingStepUpUserId(null)}
        onVerified={(res) => {
          onStepUpVerified(res);
          const uid = pendingStepUpUserId;
          setPendingStepUpUserId(null);
          if (uid !== null) {
            void saveRole(uid);
          }
        }}
      />
    </div>
  );
}

function AuditExplorerView({
  api,
  initialAction,
}: {
  api: ControlApi;
  initialAction: string;
}) {
  const [source, setSource] = useState<'admin' | 'market' | 'all'>('admin');
  const [actionFilter, setActionFilter] = useState(
    initialAction && !/^\d+$/.test(initialAction) ? initialAction : ''
  );
  const [actorFilter, setActorFilter] = useState('');
  const [targetTypeFilter, setTargetTypeFilter] = useState('');
  const [rows, setRows] = useState<AuditV2Row[]>([]);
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
        const res = await api.listAuditV2({
          source,
          action: actionFilter.trim() || undefined,
          actor_id: actorFilter.trim() ? Number(actorFilter.trim()) : undefined,
          target_type: targetTypeFilter.trim() || undefined,
          limit: 25,
          cursor: cur ?? undefined,
          include_total: true,
        });
        setRows(res.items);
        setNextCursor(res.page.has_more ? res.page.next_cursor : null);
      } catch (err) {
        setError(formatApiError(err));
        setRows([]);
      } finally {
        setLoading(false);
      }
    },
    [api, source, actionFilter, actorFilter, targetTypeFilter]
  );

  useEffect(() => {
    setCursor(null);
    setHistory([]);
    load(null);
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="cc-card p-3 flex flex-wrap items-center gap-2">
        <select
          value={source}
          onChange={(e) => setSource(e.target.value as 'admin' | 'market' | 'all')}
          className="cc-input h-8 px-2.5 text-[12px]"
        >
          <option value="admin">Operator audit</option>
          <option value="market">Market audit</option>
          <option value="all">Combined</option>
        </select>
        <input
          type="text"
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          placeholder="Exact action"
          className="cc-input h-8 px-2.5 text-[12px] cc-mono"
        />
        <input
          type="text"
          value={targetTypeFilter}
          onChange={(e) => setTargetTypeFilter(e.target.value)}
          placeholder="Target type"
          className="cc-input h-8 px-2.5 text-[12px]"
        />
        <input
          type="text"
          value={actorFilter}
          onChange={(e) => setActorFilter(e.target.value)}
          placeholder="Actor ID"
          className="cc-input w-24 h-8 px-2.5 text-[12px] cc-mono"
        />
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
                <th className="px-4 py-2.5">Stream</th>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Actor</th>
                <th className="px-4 py-2.5">Target</th>
                <th className="px-4 py-2.5">Outcome</th>
                <th className="px-4 py-2.5">Details</th>
                <th className="px-4 py-2.5">Time</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[var(--cc-muted)]">
                    Loading audit trail…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[var(--cc-muted)]">
                    No audit entries match the selected filters.
                  </td>
                </tr>
              ) : (
                rows.map((a, idx) => (
                  <tr key={`${a.stream}-${a.id}-${idx}`} className="cc-table-row">
                    <td className="px-4 py-2.5 uppercase text-[10px] font-semibold text-[var(--cc-subtle)]">
                      {a.stream}
                    </td>
                    <td className="px-4 py-2.5 cc-mono font-medium text-[var(--cc-ink)]">
                      {a.action}
                    </td>
                    <td className="px-4 py-2.5 text-[var(--cc-muted)]">
                      {a.actor_name || (a.actor_id ? `#${a.actor_id}` : 'System')}
                    </td>
                    <td className="px-4 py-2.5 cc-mono text-[var(--cc-muted)]">
                      {a.target_type ?? (a.market_id ? 'market' : '—')}
                      {a.target_id !== null && a.target_id !== undefined
                        ? `:${a.target_id}`
                        : a.market_id
                          ? `:${a.market_id}`
                          : ''}
                    </td>
                    <td className="px-4 py-2.5 capitalize text-[var(--cc-muted)]">
                      {a.outcome || '—'}
                    </td>
                    <td className="px-4 py-2.5 cc-mono text-[11px] text-[var(--cc-muted)] max-w-[260px] truncate">
                      {a.reason ||
                        (typeof a.details_parsed === 'string'
                          ? a.details_parsed
                          : JSON.stringify(a.details_parsed ?? {}))}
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
        <div className="px-4 py-2.5 border-t border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] flex justify-end gap-2 text-[12px]">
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

function IntegrationsView({
  api,
  isOwner,
  canManageApiKeys,
  onStepUpVerified,
}: {
  api: ControlApi;
  isOwner: boolean;
  canManageApiKeys: boolean;
  onStepUpVerified: (res: StepUpResponse) => void;
}) {
  const [webhooks, setWebhooks] = useState<WebhookRow[]>([]);
  const [keys, setKeys] = useState<ApiKeyRow[]>([]);
  const [deliveries, setDeliveries] = useState<WebhookDeliveryRow[]>([]);
  const [selectedWebhookId, setSelectedWebhookId] = useState<number | null>(null);
  const [usage, setUsage] = useState<ApiKeyUsageResponse | null>(null);
  const [newKeyToken, setNewKeyToken] = useState<string | null>(null);
  const [keyName, setKeyName] = useState('');
  const [keyRate, setKeyRate] = useState('60');
  const [whUrl, setWhUrl] = useState('');
  const [whSecret, setWhSecret] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [stepUpOpen, setStepUpOpen] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const wh = await api.listWebhooks();
      setWebhooks(wh);
      if (canManageApiKeys) {
        setKeys(await api.listApiKeys());
      }
    } catch (err) {
      if (!isApiStatus(err, 403)) setError(formatApiError(err));
    }
  }, [api, canManageApiKeys]);

  useEffect(() => {
    load();
  }, [load]);

  async function viewDeliveries(id: number) {
    setSelectedWebhookId(id);
    try {
      const res = await api.listWebhookDeliveries(id, { limit: 20 });
      setDeliveries(res.items);
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  async function handleCreateWebhook(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await api.createWebhook({
        url: whUrl.trim(),
        secret: whSecret,
        event_types: ['market.settled', 'market.determined'],
      });
      setWhUrl('');
      setWhSecret('');
      setNotice('Webhook registered.');
      await load();
    } catch (err) {
      setError(formatApiError(err));
    }
  }

  async function submitCreateKey() {
    setError(null);
    setNotice(null);
    setNewKeyToken(null);
    try {
      const res = await api.createApiKey({
        name: keyName.trim(),
        scopes: ['markets:read'],
        rate_limit: Number(keyRate),
      });
      setNewKeyToken(res.key);
      setKeyName('');
      await load();
    } catch (err) {
      if (isStepUpRequiredError(err)) {
        setStepUpOpen(true);
      } else {
        setError(formatApiError(err));
      }
    }
  }

  async function handleCreateKey(e: FormEvent) {
    e.preventDefault();
    await submitCreateKey();
  }

  return (
    <div className="space-y-5">
      {notice && <StatusBanner tone="ok">{notice}</StatusBanner>}
      {error && <StatusBanner tone="error">{error}</StatusBanner>}
      {newKeyToken && (
        <StatusBanner tone="warn">
          Copy this API key now — it will not be displayed again:{' '}
          <span className="cc-mono font-bold text-[var(--cc-ink)]">{newKeyToken}</span>
        </StatusBanner>
      )}

      <div className="cc-card p-5 space-y-3">
        <h2 className="text-[14px] font-bold text-[var(--cc-ink)]">Webhooks</h2>
        {isOwner && (
          <form onSubmit={handleCreateWebhook} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="url"
              required
              value={whUrl}
              onChange={(e) => setWhUrl(e.target.value)}
              placeholder="https://example.com/hook"
              className="cc-input h-8 px-2.5 text-[12px]"
            />
            <input
              type="password"
              required
              minLength={16}
              value={whSecret}
              onChange={(e) => setWhSecret(e.target.value)}
              placeholder="Signing secret (min 16 chars)"
              className="cc-input h-8 px-2.5 text-[12px]"
            />
            <button type="submit" className="cc-btn-primary h-8 px-3 text-[12px] cursor-pointer">
              Add webhook
            </button>
          </form>
        )}
        <div className="divide-y divide-[var(--cc-border)] text-[12px]">
          {webhooks.length === 0 ? (
            <div className="py-3 text-[var(--cc-muted)]">No webhooks registered.</div>
          ) : (
            webhooks.map((w) => (
              <div key={w.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <span className="cc-mono text-[var(--cc-ink)]">{w.url}</span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => viewDeliveries(w.id)}
                    className="cc-btn-secondary h-7 px-2.5 text-[12px] cursor-pointer"
                  >
                    Deliveries
                  </button>
                  {isOwner && (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await api.testWebhook(w.id);
                          setNotice(`Test delivery queued for webhook #${w.id}.`);
                          await viewDeliveries(w.id);
                        } catch (err) {
                          setError(formatApiError(err));
                        }
                      }}
                      className="cc-btn-secondary h-7 px-2.5 text-[12px] cursor-pointer"
                    >
                      Test
                    </button>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
        {selectedWebhookId && (
          <div className="border-t border-[var(--cc-border)] pt-3">
            <div className="text-[12px] font-semibold text-[var(--cc-ink)] mb-2">
              Deliveries for Webhook #{selectedWebhookId}
            </div>
            {deliveries.length === 0 ? (
              <div className="text-[12px] text-[var(--cc-muted)]">No deliveries recorded yet.</div>
            ) : (
              <div className="space-y-1 text-[11px] cc-mono text-[var(--cc-muted)]">
                {deliveries.map((d) => (
                  <div key={d.id}>
                    #{d.id} · {d.event} · {d.status} · HTTP {d.response_code ?? '—'} ·{' '}
                    {formatEpoch(d.created)}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {canManageApiKeys && (
        <div className="cc-card p-5 space-y-3">
          <h2 className="text-[14px] font-bold text-[var(--cc-ink)]">Market Data API Keys</h2>
          <form onSubmit={handleCreateKey} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <input
              type="text"
              required
              minLength={2}
              value={keyName}
              onChange={(e) => setKeyName(e.target.value)}
              placeholder="Key label"
              className="cc-input h-8 px-2.5 text-[12px]"
            />
            <input
              type="number"
              min={1}
              max={10000}
              value={keyRate}
              onChange={(e) => setKeyRate(e.target.value)}
              placeholder="Rate limit / min"
              className="cc-input h-8 px-2.5 text-[12px] cc-mono"
            />
            <button type="submit" className="cc-btn-primary h-8 px-3 text-[12px] cursor-pointer">
              Create API key
            </button>
          </form>
          <div className="divide-y divide-[var(--cc-border)] text-[12px]">
            {keys.length === 0 ? (
              <div className="py-3 text-[var(--cc-muted)]">No API keys issued.</div>
            ) : (
              keys.map((k) => (
                <div key={k.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-medium text-[var(--cc-ink)]">{k.name}</span>
                    <span className="ml-2 cc-mono text-[var(--cc-subtle)]">{k.prefix}…</span>
                    <span
                      className={`ml-2 font-medium ${
                        k.enabled ? 'text-[var(--cc-nominal)]' : 'text-[var(--cc-subtle)]'
                      }`}
                    >
                      {k.enabled ? 'Active' : 'Revoked'}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          setUsage(await api.getApiKeyUsage(k.id, 24));
                        } catch (err) {
                          setError(formatApiError(err));
                        }
                      }}
                      className="cc-btn-secondary h-7 px-2.5 text-[12px] cursor-pointer"
                    >
                      24h usage
                    </button>
                    {Boolean(k.enabled) && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await api.revokeApiKey(k.id);
                            setNotice(`API key #${k.id} revoked.`);
                            await load();
                          } catch (err) {
                            setError(formatApiError(err));
                          }
                        }}
                        className="h-7 px-2.5 rounded-[5px] border border-[var(--cc-critical-border)] bg-[var(--cc-surface)] text-[var(--cc-critical)] hover:bg-[var(--cc-critical-bg)] text-[12px] cursor-pointer"
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
          {usage && (
            <div className="border-t border-[var(--cc-border)] pt-3 text-[12px] text-[var(--cc-muted)]">
              Usage for <span className="font-semibold text-[var(--cc-ink)]">{usage.api_key.name}</span>
              : <span className="cc-mono font-semibold text-[var(--cc-ink)]">{usage.total_requests}</span>{' '}
              requests (24h),{' '}
              <span className="cc-mono font-semibold text-[var(--cc-ink)]">
                {usage.last_hour_requests}
              </span>{' '}
              (last hour).
            </div>
          )}
        </div>
      )}
      <StepUpModal
        open={stepUpOpen}
        api={api}
        actionLabel="API key creation"
        onClose={() => setStepUpOpen(false)}
        onVerified={(res) => {
          onStepUpVerified(res);
          setStepUpOpen(false);
          void submitCreateKey();
        }}
      />
    </div>
  );
}

function SettingsView({
  api,
  isOwner,
  onDataChanged,
}: {
  api: ControlApi;
  isOwner: boolean;
  onDataChanged: () => void;
}) {
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setSettings(await api.getSettings());
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  async function toggleLogos() {
    if (!settings) return;
    setBusy(true);
    setError(null);
    try {
      await api.setLogosEnabled(!settings.logos_enabled);
      await load();
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cc-card p-5 space-y-4">
      <h2 className="text-[14px] font-bold text-[var(--cc-ink)]">Venue settings & branding</h2>
      {error && <StatusBanner tone="error">{error}</StatusBanner>}
      {loading || !settings ? (
        <div className="text-[13px] text-[var(--cc-muted)]">Loading settings…</div>
      ) : (
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-y-3 text-[12px]">
          <dt className="text-[var(--cc-subtle)]">Venue environment</dt>
          <dd className="cc-mono font-medium text-[var(--cc-ink)] capitalize">{settings.mode}</dd>
          <dt className="text-[var(--cc-subtle)]">Fee per contract</dt>
          <dd className="cc-mono text-[var(--cc-ink)]">{settings.fee} RWF</dd>
          <dt className="text-[var(--cc-subtle)]">Dispute window</dt>
          <dd className="cc-mono text-[var(--cc-ink)]">{settings.dispute_window_seconds}s</dd>
          <dt className="text-[var(--cc-subtle)]">Settlement rail</dt>
          <dd className="cc-mono text-[var(--cc-ink)]">{settings.payment_provider}</dd>
          <dt className="text-[var(--cc-subtle)]">NBA live position limit</dt>
          <dd className="cc-mono text-[var(--cc-ink)]">{settings.nba_live_position_limit}</dd>
          <dt className="text-[var(--cc-subtle)]">Team logos</dt>
          <dd className="flex items-center gap-3">
            <span className="font-medium text-[var(--cc-ink)]">
              {settings.logos_enabled ? 'Enabled' : 'Disabled'}
            </span>
            {isOwner && (
              <button
                type="button"
                disabled={busy}
                onClick={toggleLogos}
                className="cc-btn-secondary h-7 px-2.5 text-[12px] cursor-pointer disabled:opacity-50"
              >
                Toggle
              </button>
            )}
          </dd>
        </dl>
      )}
    </div>
  );
}

function SecurityTotpView({
  api,
  admin,
  onStepUpVerified,
}: {
  api: ControlApi;
  admin: AdminProfile;
  onStepUpVerified: (res: StepUpResponse) => void;
}) {
  const [setupUri, setSetupUri] = useState<string | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [stepUpCode, setStepUpCode] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const stepUpValid = isStepUpActive(admin);

  async function startSetup() {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await api.totpSetup();
      setSecret(res.secret);
      setSetupUri(res.uri);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function enableTotp(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await api.totpEnable(code.trim());
      setNotice('Authenticator verified and active.');
      setSetupUri(null);
      setSecret(null);
      setCode('');
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function verifyStepUp(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      const res = await api.totpStepUp(stepUpCode.trim());
      onStepUpVerified(res);
      setStepUpCode('');
      setNotice('Step-up verification refreshed for 5 minutes.');
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cc-card p-5 space-y-4 max-w-[560px]">
      <div className="flex items-center gap-2">
        <ShieldCheck className="w-5 h-5 text-[var(--cc-nominal)]" />
        <h2 className="text-[14px] font-bold text-[var(--cc-ink)]">Two-factor security</h2>
      </div>
      <div className="text-[12px] text-[var(--cc-muted)] space-y-1">
        <div>
          Signed in as <span className="font-semibold text-[var(--cc-ink)]">{admin.name}</span> (
          {roleLabel(admin.role)}). Authenticator:{' '}
          <span
            className={
              admin.totp_enabled
                ? 'text-[var(--cc-nominal)] font-semibold'
                : 'text-[var(--cc-warning)] font-semibold'
            }
          >
            {admin.totp_enabled ? 'Enabled' : 'Not enabled'}
          </span>
          .
        </div>
        {admin.totp_enabled && (
          <div>
            Step-up verification:{' '}
            <span
              className={
                stepUpValid
                  ? 'text-[var(--cc-nominal)] font-semibold'
                  : 'text-[var(--cc-warning)] font-semibold'
              }
            >
              {stepUpValid
                ? `Active until ${formatEpoch(admin.step_up_expires_at ?? undefined)}`
                : 'Expired — required for sensitive operator actions'}
            </span>
          </div>
        )}
      </div>
      {notice && <StatusBanner tone="ok">{notice}</StatusBanner>}
      {error && <StatusBanner tone="error">{error}</StatusBanner>}
      {!admin.totp_enabled && !setupUri && (
        <button
          type="button"
          disabled={busy}
          onClick={startSetup}
          className="cc-btn-primary h-8 px-3 text-[12px] cursor-pointer disabled:opacity-50"
        >
          Begin two-factor setup
        </button>
      )}
      {admin.totp_enabled && (
        <form onSubmit={verifyStepUp} className="space-y-3 border-t border-[var(--cc-border)] pt-3">
          <div className="text-[12px] text-[var(--cc-muted)]">
            Verify your 6-digit authenticator code for sensitive actions including role assignments,
            automation controls, API credentials, ledger adjustments, and emergency trading halts.
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              inputMode="numeric"
              required
              maxLength={6}
              value={stepUpCode}
              onChange={(e) => setStepUpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="6-digit code"
              className="cc-input h-8 w-[180px] px-2.5 text-[12px] cc-mono"
            />
            <button
              type="submit"
              disabled={busy || stepUpCode.length !== 6}
              className="cc-btn-primary h-8 px-3 text-[12px] cursor-pointer disabled:opacity-50"
            >
              Verify step-up
            </button>
          </div>
        </form>
      )}
      {setupUri && (
        <form onSubmit={enableTotp} className="space-y-3 border-t border-[var(--cc-border)] pt-3">
          <div className="text-[12px] text-[var(--cc-muted)]">
            Add this secret to your authenticator app:{' '}
            <span className="cc-mono font-semibold text-[var(--cc-ink)]">{secret}</span>
          </div>
          <input
            type="text"
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="6-digit verification code"
            className="cc-input w-full h-8 px-2.5 text-[12px] cc-mono"
          />
          <button
            type="submit"
            disabled={busy}
            className="cc-btn-primary h-8 px-3 text-[12px] cursor-pointer disabled:opacity-50"
          >
            Verify & enable
          </button>
        </form>
      )}
    </div>
  );
}
