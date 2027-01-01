import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, RefreshCw, Search, ShieldCheck } from 'lucide-react';
import {
  ControlApi,
  formatApiError,
  isApiStatus,
  type AdminProfile,
  type AdminUserDetailResponse,
  type AdminUserRow,
} from '../controlApi';
import { formatEpoch, humanizeStatus, sideTextTone, statusTextTone } from '../format';
import { roleLabel } from '../roles';
import type { ParsedControlRoute } from '../routes';
import { ModalShell, PageHeader, StatusBanner } from './ui';

interface UsersWorkspaceProps {
  route: ParsedControlRoute;
  api: ControlApi;
  admin: AdminProfile;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}

const ADMIN_ROLES = [
  'owner',
  'market_creator',
  'resolver',
  'support',
  'finance',
  'read_only',
] as const;

const USER_TABS = [
  { label: 'Account directory', path: '/control/users', section: null },
  { label: 'KYC verification queue', path: '/control/users/kyc', section: 'kyc' },
];

function fmtRwf(amount: number): string {
  return `${amount.toLocaleString('en-US')} RWF`;
}

export function UsersWorkspace({
  route,
  api,
  admin,
  onNavigate,
  onDataChanged,
}: UsersWorkspaceProps) {
  const canSupport =
    admin.role === 'owner' ||
    admin.role === 'platform_admin' ||
    admin.role === 'support';
  const isOwner = admin.role === 'owner';

  if (route.entityId && /^\d+$/.test(route.entityId)) {
    return (
      <UserDossierView
        userId={Number(route.entityId)}
        api={api}
        canSupport={canSupport}
        isOwner={isOwner}
        onNavigate={onNavigate}
        onDataChanged={onDataChanged}
      />
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Participants & Accounts"
        subtitle="Trader directory, identity verification queue, deposit limits, suspensions, and individual account dossiers."
      />

      <div className="flex flex-wrap items-center gap-1 border-b cc-divider pb-2">
        {USER_TABS.map((tab) => {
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

      {route.section === 'kyc' ? (
        <KycQueueView
          api={api}
          canSupport={canSupport}
          onNavigate={onNavigate}
          onDataChanged={onDataChanged}
        />
      ) : (
        <UsersDirectoryView api={api} canSupport={canSupport} onNavigate={onNavigate} />
      )}
    </div>
  );
}

function UsersDirectoryView({
  api,
  canSupport,
  onNavigate,
}: {
  api: ControlApi;
  canSupport: boolean;
  onNavigate: (path: string) => void;
}) {
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [kycFilter, setKycFilter] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [adminOnly, setAdminOnly] = useState<'' | '1' | '0'>('');
  const [suspendedFilter, setSuspendedFilter] = useState<'' | 'true' | 'false'>('');
  const [sort, setSort] = useState<'created_desc' | 'id_desc'>('created_desc');

  const [rows, setRows] = useState<AdminUserRow[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [cursorHistory, setCursorHistory] = useState<Array<string | null>>([]);
  const [currentCursor, setCurrentCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);

  const load = useCallback(
    async (cursor: string | null) => {
      setLoading(true);
      setError(null);
      setDenied(false);
      try {
        const res = await api.listUsersV2({
          q: appliedSearch.trim() || undefined,
          kyc_status: kycFilter || undefined,
          role: roleFilter || undefined,
          is_admin: adminOnly === '' ? undefined : (Number(adminOnly) as 0 | 1),
          suspended:
            suspendedFilter === '' ? undefined : suspendedFilter === 'true',
          sort,
          limit: 25,
          cursor: cursor ?? undefined,
          include_total: true,
        });
        setRows(res.items);
        setTotal(res.page.total ?? null);
        setNextCursor(res.page.has_more ? res.page.next_cursor : null);
      } catch (err) {
        if (isApiStatus(err, 403)) {
          setDenied(true);
        } else {
          setError(formatApiError(err));
        }
        setRows([]);
      } finally {
        setLoading(false);
      }
    },
    [api, appliedSearch, kycFilter, roleFilter, adminOnly, suspendedFilter, sort]
  );

  useEffect(() => {
    setCurrentCursor(null);
    setCursorHistory([]);
    load(null);
  }, [load]);

  function handleSearchSubmit(e: FormEvent) {
    e.preventDefault();
    setAppliedSearch(searchInput);
  }

  function handleNextPage() {
    if (!nextCursor) return;
    setCursorHistory((prev) => [...prev, currentCursor]);
    setCurrentCursor(nextCursor);
    load(nextCursor);
  }

  function handlePrevPage() {
    if (cursorHistory.length === 0) return;
    const prev = cursorHistory[cursorHistory.length - 1];
    setCursorHistory((h) => h.slice(0, -1));
    setCurrentCursor(prev);
    load(prev);
  }

  return (
    <div className="space-y-4">
      {!canSupport && (
        <StatusBanner tone="warn">
          Phone numbers and National ID suffixes are masked for observer accounts.
        </StatusBanner>
      )}

      <form onSubmit={handleSearchSubmit} className="cc-card p-3 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-[var(--cc-subtle)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search by ID, name, or phone…"
            className="w-full h-8 pl-8 pr-2.5 cc-input text-[12px]"
          />
        </div>
        <select
          value={kycFilter}
          onChange={(e) => setKycFilter(e.target.value)}
          className="h-8 px-2.5 cc-input text-[12px]"
        >
          <option value="">All KYC</option>
          <option value="none">Unverified</option>
          <option value="pending">Pending</option>
          <option value="verified">Verified</option>
        </select>
        <select
          value={adminOnly}
          onChange={(e) => setAdminOnly(e.target.value as '' | '1' | '0')}
          className="h-8 px-2.5 cc-input text-[12px]"
        >
          <option value="">All accounts</option>
          <option value="0">Traders only</option>
          <option value="1">Operators only</option>
        </select>
        <select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          className="h-8 px-2.5 cc-input text-[12px]"
        >
          <option value="">All roles</option>
          {ADMIN_ROLES.map((r) => (
            <option key={r} value={r}>
              {roleLabel(r)}
            </option>
          ))}
        </select>
        <select
          value={suspendedFilter}
          onChange={(e) => setSuspendedFilter(e.target.value as '' | 'true' | 'false')}
          className="h-8 px-2.5 cc-input text-[12px]"
        >
          <option value="">All statuses</option>
          <option value="false">Active</option>
          <option value="true">Suspended</option>
        </select>
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as 'created_desc' | 'id_desc')}
          className="h-8 px-2.5 cc-input text-[12px]"
        >
          <option value="created_desc">Newest created</option>
          <option value="id_desc">Highest ID</option>
        </select>
        <button type="submit" className="h-8 px-3 cc-btn-primary text-[12px] cursor-pointer">
          Apply
        </button>
        <button
          type="button"
          onClick={() => load(currentCursor)}
          className="h-8 px-2.5 cc-btn-secondary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </form>

      {denied ? (
        <div className="cc-card p-6 text-[13px] text-[var(--cc-muted)]">
          Your operator role does not have permission to view the participant directory.
        </div>
      ) : error ? (
        <StatusBanner tone="error">{error}</StatusBanner>
      ) : (
        <div className="cc-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                  <th className="px-4 py-2.5">ID</th>
                  <th className="px-4 py-2.5">Participant</th>
                  <th className="px-4 py-2.5">Phone</th>
                  <th className="px-4 py-2.5">KYC</th>
                  <th className="px-4 py-2.5">Role</th>
                  <th className="px-4 py-2.5 text-right">Cash balance</th>
                  <th className="px-4 py-2.5 text-right">Deposit cap</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Joined</th>
                </tr>
              </thead>
              <tbody className="cc-table-body text-[12px]">
                {loading ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                      Loading accounts…
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                      No accounts match the selected filters.
                    </td>
                  </tr>
                ) : (
                  rows.map((u) => (
                    <tr
                      key={u.id}
                      onClick={() => onNavigate(`/control/users/${u.id}`)}
                      className="cc-table-row cursor-pointer cc-transition"
                    >
                      <td className="px-4 py-2.5 cc-mono text-[var(--cc-subtle)]">#{u.id}</td>
                      <td className="px-4 py-2.5 font-medium text-[var(--cc-ink)]">
                        {u.name || 'Unnamed'}
                        {u.is_admin && (
                          <span className="ml-2 text-[10px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-info)]">
                            operator
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 cc-mono text-[var(--cc-muted)]">{u.phone || '—'}</td>
                      <td className={`px-4 py-2.5 font-medium ${statusTextTone(u.kyc_status)}`}>
                        {humanizeStatus(u.kyc_status)}
                      </td>
                      <td className="px-4 py-2.5 text-[var(--cc-muted)]">
                        {u.is_admin ? roleLabel(u.admin_role ?? 'owner') : 'Trader'}
                      </td>
                      <td className="px-4 py-2.5 text-right cc-mono text-[var(--cc-ink)]">
                        {fmtRwf(u.balance)}
                      </td>
                      <td className="px-4 py-2.5 text-right cc-mono text-[var(--cc-muted)]">
                        {fmtRwf(u.deposit_limit)}
                      </td>
                      <td
                        className={`px-4 py-2.5 font-medium ${
                          u.suspended ? 'text-[var(--cc-critical)]' : 'text-[var(--cc-nominal)]'
                        }`}
                      >
                        {u.suspended ? 'Suspended' : 'Active'}
                      </td>
                      <td className="px-4 py-2.5 cc-mono text-[var(--cc-subtle)] whitespace-nowrap">
                        {formatEpoch(u.created)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-2.5 border-t cc-divider bg-[var(--cc-surface-subtle)] flex items-center justify-between text-[12px] text-[var(--cc-muted)]">
            <div className="cc-tabular">
              {total !== null ? `${total.toLocaleString('en-US')} total account(s)` : `${rows.length} shown`}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={cursorHistory.length === 0 || loading}
                onClick={handlePrevPage}
                className="h-7 px-2.5 cc-btn-secondary text-[12px] disabled:opacity-40 cursor-pointer"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={!nextCursor || loading}
                onClick={handleNextPage}
                className="h-7 px-2.5 cc-btn-secondary text-[12px] disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function KycQueueView({
  api,
  canSupport,
  onNavigate,
  onDataChanged,
}: {
  api: ControlApi;
  canSupport: boolean;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}) {
  const [rows, setRows] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [rejectTarget, setRejectTarget] = useState<AdminUserRow | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listUsersV2({ kyc_status: 'pending', limit: 50, include_total: true });
      setRows(res.items);
    } catch (err) {
      setError(formatApiError(err));
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleApprove(user: AdminUserRow) {
    setBusyId(user.id);
    setError(null);
    setNotice(null);
    try {
      await api.decideKyc(user.id, 'approve', 'Verified via Control Centre KYC queue');
      setNotice(`KYC verified for ${user.name || `Account #${user.id}`}.`);
      await load();
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusyId(null);
    }
  }

  async function handleRejectSubmit(e: FormEvent) {
    e.preventDefault();
    if (!rejectTarget) return;
    setBusyId(rejectTarget.id);
    setError(null);
    setNotice(null);
    try {
      await api.decideKyc(rejectTarget.id, 'reject', rejectReason.trim());
      setNotice(`KYC rejected for ${rejectTarget.name || `Account #${rejectTarget.id}`}.`);
      setRejectTarget(null);
      setRejectReason('');
      await load();
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="text-[13px] text-[var(--cc-muted)]">
          Pending identity submissions awaiting compliance review.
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

      {notice && <StatusBanner tone="ok">{notice}</StatusBanner>}
      {error && <StatusBanner tone="error">{error}</StatusBanner>}

      <div className="cc-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 py-2.5">Participant</th>
                <th className="px-4 py-2.5">Phone</th>
                <th className="px-4 py-2.5">National ID (last 4)</th>
                <th className="px-4 py-2.5">Submitted</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                    Loading pending KYC submissions…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                    No pending KYC reviews right now.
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
                        {u.name || `Account #${u.id}`}
                      </button>
                      <span className="ml-2 cc-mono text-[var(--cc-subtle)]">#{u.id}</span>
                    </td>
                    <td className="px-4 py-2.5 cc-mono text-[var(--cc-muted)]">{u.phone || '—'}</td>
                    <td className="px-4 py-2.5 cc-mono text-[var(--cc-ink)]">
                      {u.nid_last4 ? `•••• ${u.nid_last4}` : 'Masked'}
                    </td>
                    <td className="px-4 py-2.5 cc-mono text-[var(--cc-subtle)]">{formatEpoch(u.created)}</td>
                    <td className="px-4 py-2.5 text-right space-x-2">
                      {canSupport ? (
                        <>
                          <button
                            type="button"
                            disabled={busyId === u.id}
                            onClick={() => handleApprove(u)}
                            className="h-7 px-2.5 cc-btn-primary text-[12px] disabled:opacity-50 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={busyId === u.id}
                            onClick={() => {
                              setRejectTarget(u);
                              setRejectReason('');
                            }}
                            className="h-7 px-2.5 cc-btn-danger text-[12px] disabled:opacity-50 cursor-pointer"
                          >
                            Reject
                          </button>
                        </>
                      ) : (
                        <span className="text-[var(--cc-subtle)]">Support / compliance required</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ModalShell
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title={rejectTarget ? `Reject KYC — #${rejectTarget.id}` : 'Reject KYC'}
        maxWidthClass="max-w-[440px]"
      >
        {rejectTarget && (
          <form onSubmit={handleRejectSubmit} className="space-y-4">
            <p className="text-[12px] text-[var(--cc-muted)]">
              Rejecting resets KYC status to unverified and clears the stored National ID hash for this account.
            </p>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)] mb-1">
                Reason (optional, max 280 chars)
              </label>
              <textarea
                rows={3}
                maxLength={280}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="Document mismatch or unreadable submission…"
                className="w-full cc-input p-2.5 text-[12px]"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === rejectTarget.id}
                className="h-8 px-3 cc-btn-danger text-[12px] disabled:opacity-50 cursor-pointer"
              >
                Confirm rejection
              </button>
            </div>
          </form>
        )}
      </ModalShell>
    </div>
  );
}

function UserDossierView({
  userId,
  api,
  canSupport,
  isOwner,
  onNavigate,
  onDataChanged,
}: {
  userId: number;
  api: ControlApi;
  canSupport: boolean;
  isOwner: boolean;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}) {
  const [detail, setDetail] = useState<AdminUserDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [tab, setTab] = useState<'overview' | 'positions' | 'orders' | 'ledger'>('overview');

  const [limitVal, setLimitVal] = useState('');
  const [limitReason, setLimitReason] = useState('');
  const [suspendDays, setSuspendDays] = useState('7');
  const [suspendReason, setSuspendReason] = useState('');
  const [roleVal, setRoleVal] = useState('read_only');
  const [roleReason, setRoleReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getUserDetail(userId);
      setDetail(data);
      setLimitVal(String(data.user.deposit_limit));
      setRoleVal(data.user.admin_role ?? 'owner');
    } catch (err) {
      setError(formatApiError(err));
      setDetail(null);
    } finally {
      setLoading(false);
    }
  }, [api, userId]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleUpdateLimit(e: FormEvent) {
    e.preventDefault();
    const numeric = Number(limitVal);
    if (!Number.isInteger(numeric) || numeric < 100 || numeric > 100_000_000) {
      setError('Deposit limit must be an integer between 100 and 100,000,000 RWF.');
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
      await api.setUserDepositLimit(userId, {
        deposit_limit: numeric,
        reason: limitReason.trim(),
      });
      setLimitReason('');
      setNotice(`Deposit cap updated to ${fmtRwf(numeric)}.`);
      await load();
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleSuspend(e: FormEvent, daysOverride?: number) {
    e.preventDefault();
    const days = daysOverride !== undefined ? daysOverride : Number(suspendDays);
    if (!Number.isInteger(days) || days < 0 || days > 3650) {
      setError('Suspension days must be an integer between 0 and 3650.');
      return;
    }
    if (suspendReason.trim().length < 5) {
      setError('Provide an audit reason of at least 5 characters.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.suspendUser(userId, { days, reason: suspendReason.trim() });
      setSuspendReason('');
      setNotice(
        days === 0
          ? 'Account suspension lifted.'
          : `Account suspended for ${days} day(s); active sessions revoked and open orders cancelled.`
      );
      await load();
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleAssignRole(e: FormEvent) {
    e.preventDefault();
    if (roleReason.trim().length < 5) {
      setError('Provide an audit reason of at least 5 characters.');
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await api.assignAdminRole(userId, { role: roleVal, reason: roleReason.trim() });
      setRoleReason('');
      setNotice(`Operator role updated to ${roleLabel(roleVal)}.`);
      await load();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  const nowEpoch = Math.floor(Date.now() / 1000);
  const isSuspended = detail ? detail.user.excluded_until > nowEpoch : false;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('/control/users')}
            className="h-8 px-2.5 cc-btn-secondary text-[12px] inline-flex items-center gap-1 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Directory
          </button>
          <div>
            <h1 className="text-[20px] font-bold tracking-[-0.02em] text-[var(--cc-ink)]">
              {detail ? detail.user.name || `Account #${detail.user.id}` : `Account #${userId}`}
            </h1>
            {detail && (
              <div className="text-[12px] text-[var(--cc-subtle)] cc-mono">
                #{detail.user.id} · {detail.user.phone || '—'} · KYC: {humanizeStatus(detail.user.kyc_status)}
                {isSuspended ? ` · Suspended until ${formatEpoch(detail.user.excluded_until)}` : ' · Active'}
              </div>
            )}
          </div>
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

      {notice && <StatusBanner tone="ok">{notice}</StatusBanner>}
      {error && <StatusBanner tone="error">{error}</StatusBanner>}

      {loading && !detail ? (
        <div className="cc-card p-8 text-center text-[13px] text-[var(--cc-subtle)]">
          Loading participant dossier…
        </div>
      ) : !detail ? (
        <div className="cc-card p-8 text-center text-[13px] text-[var(--cc-subtle)]">
          Participant account could not be loaded.
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="cc-card p-4">
              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
                Cash balance
              </div>
              <div className="mt-1 text-[18px] font-bold cc-mono text-[var(--cc-ink)]">
                {fmtRwf(detail.user.balance)}
              </div>
            </div>
            <div className="cc-card p-4">
              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
                Deposit cap
              </div>
              <div className="mt-1 text-[18px] font-bold cc-mono text-[var(--cc-ink)]">
                {fmtRwf(detail.user.deposit_limit)}
              </div>
            </div>
            <div className="cc-card p-4">
              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
                Open positions
              </div>
              <div className="mt-1 text-[18px] font-bold cc-mono text-[var(--cc-ink)]">
                {detail.positions.length}
              </div>
            </div>
            <div className="cc-card p-4">
              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
                Recent orders
              </div>
              <div className="mt-1 text-[18px] font-bold cc-mono text-[var(--cc-ink)]">
                {detail.orders.length}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1 border-b cc-divider pb-2">
            {(['overview', 'positions', 'orders', 'ledger'] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`h-8 px-3 rounded-[6px] text-[12px] capitalize cursor-pointer cc-transition ${
                  tab === t ? 'cc-tab-active' : 'cc-tab-idle font-medium'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {tab === 'overview' && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div className="cc-card p-5 space-y-3">
                <h2 className="text-[14px] font-bold text-[var(--cc-ink)]">Account profile</h2>
                <dl className="grid grid-cols-2 gap-y-2 text-[12px]">
                  <dt className="text-[var(--cc-subtle)]">Account type</dt>
                  <dd className="text-[var(--cc-ink)] font-medium">
                    {detail.user.is_admin ? `Operator (${roleLabel(detail.user.admin_role ?? 'owner')})` : 'Trader'}
                  </dd>
                  <dt className="text-[var(--cc-subtle)]">KYC status</dt>
                  <dd className={`font-medium ${statusTextTone(detail.user.kyc_status)}`}>
                    {humanizeStatus(detail.user.kyc_status)}
                  </dd>
                  <dt className="text-[var(--cc-subtle)]">Account standing</dt>
                  <dd
                    className={`font-medium ${
                      isSuspended ? 'text-[var(--cc-critical)]' : 'text-[var(--cc-nominal)]'
                    }`}
                  >
                    {isSuspended ? `Suspended until ${formatEpoch(detail.user.excluded_until)}` : 'Active'}
                  </dd>
                  <dt className="text-[var(--cc-subtle)]">Created</dt>
                  <dd className="cc-mono text-[var(--cc-ink)]">{formatEpoch(detail.user.created)}</dd>
                </dl>
                {isOwner && Boolean(detail.user.is_admin) && (
                  <form onSubmit={handleAssignRole} className="pt-3 border-t cc-divider space-y-2.5">
                    <div className="text-[12px] font-semibold text-[var(--cc-ink)]">Operator role assignment</div>
                    <select
                      value={roleVal}
                      onChange={(e) => setRoleVal(e.target.value)}
                      className="w-full h-8 px-2.5 cc-input text-[12px]"
                    >
                      {ADMIN_ROLES.map((r) => (
                        <option key={r} value={r}>
                          {roleLabel(r)}
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={roleReason}
                      onChange={(e) => setRoleReason(e.target.value)}
                      placeholder="Audit reason (min 5 chars)…"
                      className="w-full h-8 px-2.5 cc-input text-[12px]"
                    />
                    <button
                      type="submit"
                      disabled={busy}
                      className="h-8 px-3 cc-btn-primary text-[12px] disabled:opacity-50 cursor-pointer"
                    >
                      Update role
                    </button>
                  </form>
                )}
              </div>

              <div className="space-y-4">
                {canSupport ? (
                  <>
                    <form onSubmit={handleUpdateLimit} className="cc-card p-5 space-y-2.5">
                      <h2 className="text-[14px] font-bold text-[var(--cc-ink)]">Deposit limit</h2>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="number"
                          min={100}
                          max={100_000_000}
                          value={limitVal}
                          onChange={(e) => setLimitVal(e.target.value)}
                          className="h-8 px-2.5 cc-input text-[12px] cc-mono"
                        />
                        <input
                          type="text"
                          value={limitReason}
                          onChange={(e) => setLimitReason(e.target.value)}
                          placeholder="Reason (min 5 chars)…"
                          className="h-8 px-2.5 cc-input text-[12px]"
                        />
                      </div>
                      <button
                        type="submit"
                        disabled={busy}
                        className="h-8 px-3 cc-btn-primary text-[12px] disabled:opacity-50 cursor-pointer"
                      >
                        Save deposit limit
                      </button>
                    </form>

                    <form onSubmit={handleSuspend} className="cc-card p-5 space-y-2.5">
                      <h2 className="text-[14px] font-bold text-[var(--cc-ink)]">Account suspension</h2>
                      <p className="text-[12px] text-[var(--cc-muted)]">
                        Suspending revokes active sessions and cancels all resting orders immediately.
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="number"
                          min={0}
                          max={3650}
                          value={suspendDays}
                          onChange={(e) => setSuspendDays(e.target.value)}
                          placeholder="Days"
                          className="h-8 px-2.5 cc-input text-[12px] cc-mono"
                        />
                        <input
                          type="text"
                          value={suspendReason}
                          onChange={(e) => setSuspendReason(e.target.value)}
                          placeholder="Reason (min 5 chars)…"
                          className="h-8 px-2.5 cc-input text-[12px]"
                        />
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="submit"
                          disabled={busy}
                          className="h-8 px-3 cc-btn-danger text-[12px] disabled:opacity-50 cursor-pointer"
                        >
                          Suspend account
                        </button>
                        {isSuspended && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={(e) => handleSuspend(e, 0)}
                            className="h-8 px-3 cc-btn-secondary text-[12px] disabled:opacity-50 cursor-pointer"
                          >
                            Lift suspension
                          </button>
                        )}
                      </div>
                    </form>
                  </>
                ) : (
                  <div className="cc-card p-5 text-[12px] text-[var(--cc-subtle)]">
                    Account controls (deposit caps, suspensions, KYC decisions) require support or senior operator permissions.
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'positions' && (
            <div className="cc-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                      <th className="px-4 py-2.5">Contract</th>
                      <th className="px-4 py-2.5">Status</th>
                      <th className="px-4 py-2.5 text-right">YES qty</th>
                      <th className="px-4 py-2.5 text-right">NO qty</th>
                    </tr>
                  </thead>
                  <tbody className="cc-table-body text-[12px]">
                    {detail.positions.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-6 text-center text-[var(--cc-subtle)]">
                          No positions recorded.
                        </td>
                      </tr>
                    ) : (
                      detail.positions.map((p) => (
                        <tr
                          key={p.market_id}
                          onClick={() => onNavigate(`/control/markets/${p.market_id}`)}
                          className="cc-table-row cursor-pointer"
                        >
                          <td className="px-4 py-2.5 font-medium text-[var(--cc-ink)]">
                            <span className="cc-mono text-[var(--cc-subtle)] mr-1.5">#{p.market_id}</span>
                            {p.title}
                          </td>
                          <td className={`px-4 py-2.5 font-medium ${statusTextTone(p.status)}`}>
                            {humanizeStatus(p.status)}
                          </td>
                          <td className="px-4 py-2.5 text-right cc-mono text-[var(--cc-yes)] font-medium">
                            {p.yes}
                          </td>
                          <td className="px-4 py-2.5 text-right cc-mono text-[var(--cc-no)] font-medium">
                            {p.no}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'orders' && (
            <div className="cc-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                      <th className="px-4 py-2.5">Order</th>
                      <th className="px-4 py-2.5">Contract</th>
                      <th className="px-4 py-2.5">Side</th>
                      <th className="px-4 py-2.5 text-right">Price</th>
                      <th className="px-4 py-2.5 text-right">Remaining</th>
                      <th className="px-4 py-2.5">Status</th>
                    </tr>
                  </thead>
                  <tbody className="cc-table-body text-[12px]">
                    {detail.orders.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-6 text-center text-[var(--cc-subtle)]">
                          No orders recorded.
                        </td>
                      </tr>
                    ) : (
                      detail.orders.map((o) => (
                        <tr
                          key={o.id}
                          onClick={() => onNavigate(`/control/markets/${o.market_id}`)}
                          className="cc-table-row cursor-pointer"
                        >
                          <td className="px-4 py-2.5 cc-mono text-[var(--cc-subtle)]">#{o.id}</td>
                          <td className="px-4 py-2.5 font-medium text-[var(--cc-ink)]">
                            <span className="cc-mono text-[var(--cc-subtle)] mr-1.5">#{o.market_id}</span>
                            {o.title}
                          </td>
                          <td className={`px-4 py-2.5 font-semibold uppercase cc-mono ${sideTextTone(o.side)}`}>
                            {o.side}
                          </td>
                          <td className="px-4 py-2.5 text-right cc-mono text-[var(--cc-ink)] whitespace-nowrap">{o.price} RWF</td>
                          <td className="px-4 py-2.5 text-right cc-mono text-[var(--cc-ink)]">{o.remaining}</td>
                          <td className={`px-4 py-2.5 ${statusTextTone(o.status)}`}>
                            {humanizeStatus(o.status)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {tab === 'ledger' && (
            <div className="cc-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                      <th className="px-4 py-2.5">ID</th>
                      <th className="px-4 py-2.5">Kind</th>
                      <th className="px-4 py-2.5 text-right">Amount</th>
                      <th className="px-4 py-2.5">Ref</th>
                      <th className="px-4 py-2.5">Posted</th>
                    </tr>
                  </thead>
                  <tbody className="cc-table-body text-[12px]">
                    {detail.ledger.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-4 py-6 text-center text-[var(--cc-subtle)]">
                          No ledger entries recorded.
                        </td>
                      </tr>
                    ) : (
                      detail.ledger.map((l) => (
                        <tr key={l.id} className="cc-table-row">
                          <td className="px-4 py-2.5 cc-mono text-[var(--cc-subtle)]">#{l.id}</td>
                          <td className="px-4 py-2.5 text-[var(--cc-ink)]">{humanizeStatus(l.kind)}</td>
                          <td
                            className={`px-4 py-2.5 text-right cc-mono font-medium ${
                              l.amount >= 0 ? 'text-[var(--cc-nominal)]' : 'text-[var(--cc-critical)]'
                            }`}
                          >
                            {fmtRwf(l.amount)}
                          </td>
                          <td className="px-4 py-2.5 cc-mono text-[var(--cc-muted)]">{l.ref || '—'}</td>
                          <td className="px-4 py-2.5 cc-mono text-[var(--cc-subtle)] whitespace-nowrap">
                            {formatEpoch(l.created)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
