import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Plus, RefreshCw, X } from 'lucide-react';
import {
  ControlApi,
  formatApiError,
  isApiStatus,
  type AdjustmentRow,
  type AdminProfile,
  type FinanceInvestigationsResponse,
  type LedgerDetailResponse,
  type LedgerEntryRow,
  type PaymentRow,
} from '../controlApi';
import { formatEpoch, humanizeStatus, statusTextTone } from '../format';
import type { ParsedControlRoute } from '../routes';
import { ModalShell, PageHeader, StatusBanner } from './ui';

interface FinanceWorkspaceProps {
  route: ParsedControlRoute;
  api: ControlApi;
  admin: AdminProfile;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}

const FIN_TABS = [
  { label: 'Reconciliation', path: '/control/finance', section: null },
  { label: 'Ledger explorer', path: '/control/finance/ledger', section: 'ledger' },
  { label: 'Payments', path: '/control/finance/payments', section: 'payments' },
  { label: 'Adjustments', path: '/control/finance/adjustments', section: 'adjustments' },
];

function fmtRwf(amount: number): string {
  return `${amount.toLocaleString('en-US')} RWF`;
}

export function FinanceWorkspace({
  route,
  api,
  admin,
  onNavigate,
  onDataChanged,
}: FinanceWorkspaceProps) {
  const canFinance = admin.role === 'owner' || admin.role === 'finance';
  const canResolve =
    admin.role === 'owner' ||
    admin.role === 'resolver' ||
    admin.role === 'resolution_approver' ||
    admin.role === 'finance';

  return (
    <div className="space-y-5">
      <PageHeader
        title="Financial Integrity"
        subtitle="Double-entry ledger reconciliation, zero-sum balance checks, payment rails, and dual-approval settlement adjustments."
      />

      <div className="flex flex-wrap items-center gap-1 border-b cc-divider pb-2">
        {FIN_TABS.map((tab) => {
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

      {route.section === 'ledger' ? (
        <LedgerExplorerView api={api} initialRef={route.query.get('q') ?? ''} />
      ) : route.section === 'payments' ? (
        <PaymentsView api={api} initialRef={route.query.get('q') ?? ''} />
      ) : route.section === 'adjustments' ? (
        <AdjustmentsView
          api={api}
          admin={admin}
          canProposeOrApprove={canResolve}
          onNavigate={onNavigate}
          onDataChanged={onDataChanged}
        />
      ) : (
        <ReconciliationView
          api={api}
          canReconcile={canFinance}
          onNavigate={onNavigate}
          onDataChanged={onDataChanged}
        />
      )}
    </div>
  );
}

function ReconciliationView({
  api,
  canReconcile,
  onNavigate,
  onDataChanged,
}: {
  api: ControlApi;
  canReconcile: boolean;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}) {
  const [inv, setInv] = useState<FinanceInvestigationsResponse | null>(null);
  const [accounts, setAccounts] = useState<Array<{ name: string; balance: number }>>([]);
  const [loading, setLoading] = useState(true);
  const [reconciling, setReconciling] = useState(false);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setDenied(false);
    try {
      const [invData, acctData] = await Promise.all([
        api.getFinanceInvestigations(100_000),
        api.getFinanceOverview(),
      ]);
      setInv(invData);
      setAccounts(acctData.accounts);
    } catch (err) {
      if (isApiStatus(err, 403)) setDenied(true);
      else setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  async function handleRunReconcile() {
    setReconciling(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.runReconcile();
      setNotice(`Reconciliation completed: checked ${res.results.length} pending payment(s).`);
      await load();
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setReconciling(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {canReconcile && (
          <button
            type="button"
            disabled={reconciling}
            onClick={handleRunReconcile}
            className="h-8 px-3 cc-btn-primary text-[12px] disabled:opacity-60 cursor-pointer"
          >
            {reconciling ? 'Reconciling…' : 'Run reconciliation'}
          </button>
        )}
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex items-center gap-1.5 h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {denied && (
        <StatusBanner tone="warn">
          Your operator role does not have permission to view financial reconciliation reports.
        </StatusBanner>
      )}
      {error && <StatusBanner tone="error">{error}</StatusBanner>}
      {notice && <StatusBanner tone="ok">{notice}</StatusBanner>}

      {inv && (
        <>
          <section className="cc-card grid grid-cols-2 lg:grid-cols-5 divide-y lg:divide-y-0 lg:divide-x cc-divider">
            <div className="p-4">
              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
                Overall integrity
              </div>
              <div
                className={`mt-1 text-[20px] font-bold cc-mono ${
                  inv.overall_ok ? 'text-[var(--cc-nominal)]' : 'text-[var(--cc-critical)]'
                }`}
              >
                {inv.overall_ok ? 'Balanced' : 'Mismatch'}
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
                Zero-sum delta
              </div>
              <div
                className={`mt-1 text-[20px] font-bold cc-mono ${
                  inv.zero_sum.ok ? 'text-[var(--cc-nominal)]' : 'text-[var(--cc-critical)]'
                }`}
              >
                {fmtRwf(inv.zero_sum.delta)}
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
                User mismatches
              </div>
              <div
                className={`mt-1 text-[20px] font-bold cc-mono ${
                  inv.user_balance_mismatches.count > 0
                    ? 'text-[var(--cc-critical)]'
                    : 'text-[var(--cc-nominal)]'
                }`}
              >
                {inv.user_balance_mismatches.count}
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
                System mismatches
              </div>
              <div
                className={`mt-1 text-[20px] font-bold cc-mono ${
                  inv.system_account_mismatches.count > 0
                    ? 'text-[var(--cc-critical)]'
                    : 'text-[var(--cc-nominal)]'
                }`}
              >
                {inv.system_account_mismatches.count}
              </div>
            </div>
            <div className="p-4">
              <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
                Unbalanced refs
              </div>
              <div
                className={`mt-1 text-[20px] font-bold cc-mono ${
                  inv.unbalanced_refs.items.length > 0
                    ? 'text-[var(--cc-critical)]'
                    : 'text-[var(--cc-nominal)]'
                }`}
              >
                {inv.unbalanced_refs.items.length}
              </div>
            </div>
          </section>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <section className="cc-card overflow-hidden">
              <div className="px-4 py-3 cc-card-header flex items-center justify-between">
                <h2 className="text-[14px] font-semibold text-[var(--cc-ink)]">Clearing & system accounts</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('/control/finance/ledger')}
                  className="text-[12px] font-semibold text-[var(--cc-primary)] hover:underline cursor-pointer"
                >
                  Open ledger
                </button>
              </div>
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                    <th className="px-4 h-9">Account</th>
                    <th className="px-4 h-9 text-right">Balance</th>
                  </tr>
                </thead>
                <tbody className="cc-table-body text-[13px]">
                  {accounts.map((a) => (
                    <tr key={a.name} className="h-9 cc-table-row">
                      <td className="px-4 cc-mono text-[var(--cc-ink)]">{a.name}</td>
                      <td className="px-4 text-right cc-mono text-[var(--cc-ink)]">{fmtRwf(a.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>

            <section className="cc-card p-5 space-y-2.5 text-[13px]">
              <h2 className="text-[14px] font-semibold text-[var(--cc-ink)]">Integrity & anomaly checks</h2>
              <div className="flex justify-between">
                <span className="text-[var(--cc-muted)]">Ledger entries missing ref</span>
                <span className="cc-mono font-semibold text-[var(--cc-ink)]">{inv.missing_refs.count}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--cc-muted)]">Duplicate payment references</span>
                <span className="cc-mono font-semibold text-[var(--cc-ink)]">
                  {inv.payment_inconsistencies.duplicate_references.length}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--cc-muted)]">Completed payments missing ledger</span>
                <span className="cc-mono font-semibold text-[var(--cc-ink)]">
                  {inv.payment_inconsistencies.completed_missing_ledger.items.length}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--cc-muted)]">Approved adjustments missing ledger</span>
                <span className="cc-mono font-semibold text-[var(--cc-ink)]">
                  {inv.settlement_adjustments.approved_missing_ledger.items.length}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--cc-muted)]">
                  Large adjustments (≥ {fmtRwf(inv.settlement_adjustments.large_threshold_rwf)})
                </span>
                <span className="cc-mono font-semibold text-[var(--cc-ink)]">
                  {inv.settlement_adjustments.large_adjustments.items.length}
                </span>
              </div>
            </section>
          </div>
        </>
      )}
    </div>
  );
}

function LedgerExplorerView({
  api,
  initialRef,
}: {
  api: ControlApi;
  initialRef: string;
}) {
  const [account, setAccount] = useState('');
  const [kind, setKind] = useState('');
  const [refFilter, setRefFilter] = useState(initialRef);
  const [userIdFilter, setUserIdFilter] = useState('');

  const [rows, setRows] = useState<LedgerEntryRow[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [drawerDetail, setDrawerDetail] = useState<LedgerDetailResponse | null>(null);
  const [drawerLoading, setDrawerLoading] = useState(false);

  const load = useCallback(
    async (cursor?: string, append = false) => {
      if (!append) {
        setLoading(true);
        setError(null);
      }
      try {
        const uid = Number(userIdFilter);
        const res = await api.listLedger({
          account: account.trim() || undefined,
          kind: kind.trim() || undefined,
          ref: refFilter.trim() || undefined,
          user_id: Number.isInteger(uid) && uid > 0 ? uid : undefined,
          limit: 30,
          cursor,
          include_total: !append,
        });
        setRows((prev) => (append ? [...prev, ...res.items] : res.items));
        if (typeof res.page.total === 'number') setTotal(res.page.total);
        setHasMore(res.page.has_more);
        setNextCursor(res.page.next_cursor);
      } catch (err) {
        setError(formatApiError(err));
      } finally {
        setLoading(false);
      }
    },
    [api, account, kind, refFilter, userIdFilter]
  );

  useEffect(() => {
    load();
  }, [load]);

  async function openDrawer(entryId: number) {
    setDrawerLoading(true);
    try {
      setDrawerDetail(await api.getLedgerDetail(entryId));
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setDrawerLoading(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="cc-card p-3 flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={userIdFilter}
          onChange={(e) => setUserIdFilter(e.target.value.replace(/[^\d]/g, ''))}
          placeholder="User ID…"
          className="w-24 h-8 px-2.5 cc-input cc-mono text-[12px]"
        />
        <input
          type="text"
          value={account}
          onChange={(e) => setAccount(e.target.value)}
          placeholder="Account (user, fees, external…)"
          className="w-48 h-8 px-2.5 cc-input cc-mono text-[12px]"
        />
        <input
          type="text"
          value={kind}
          onChange={(e) => setKind(e.target.value)}
          placeholder="Entry kind…"
          className="w-36 h-8 px-2.5 cc-input cc-mono text-[12px]"
        />
        <input
          type="text"
          value={refFilter}
          onChange={(e) => setRefFilter(e.target.value)}
          placeholder="Exact ref…"
          className="flex-1 min-w-[160px] h-8 px-2.5 cc-input cc-mono text-[12px]"
        />
        <button
          type="button"
          onClick={() => load()}
          className="h-8 px-3 cc-btn-primary text-[12px] cursor-pointer"
        >
          Apply
        </button>
      </div>

      {error && <StatusBanner tone="error">{error}</StatusBanner>}

      <section className="cc-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 h-9">ID</th>
                <th className="px-4 h-9">Account</th>
                <th className="px-4 h-9">Participant</th>
                <th className="px-4 h-9">Kind</th>
                <th className="px-4 h-9">Reference</th>
                <th className="px-4 h-9 text-right">Amount</th>
                <th className="px-4 h-9">Posted</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                    {loading ? 'Loading ledger entries…' : 'No ledger entries match these filters.'}
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => openDrawer(row.id)}
                    className="h-9 cc-table-row cursor-pointer"
                  >
                    <td className="px-4 cc-mono text-[var(--cc-subtle)]">#{row.id}</td>
                    <td className="px-4 cc-mono text-[var(--cc-ink)]">{row.account}</td>
                    <td className="px-4 text-[var(--cc-muted)]">
                      {row.user_name || (row.user_id ? `#${row.user_id}` : '—')}
                    </td>
                    <td className="px-4 cc-mono text-[var(--cc-muted)]">{row.kind}</td>
                    <td className="px-4 cc-mono text-[var(--cc-subtle)] max-w-[200px] truncate">
                      {row.ref || '—'}
                    </td>
                    <td
                      className={`px-4 text-right cc-mono font-semibold ${
                        row.amount < 0 ? 'text-[var(--cc-critical)]' : 'text-[var(--cc-nominal)]'
                      }`}
                    >
                      {row.amount > 0 ? `+${fmtRwf(row.amount)}` : fmtRwf(row.amount)}
                    </td>
                    <td className="px-4 cc-mono text-[var(--cc-subtle)] whitespace-nowrap">
                      {formatEpoch(row.created)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2.5 border-t cc-divider bg-[var(--cc-surface-subtle)] flex items-center justify-between text-[12px] text-[var(--cc-muted)]">
          <span className="cc-mono">
            Showing {rows.length}
            {typeof total === 'number' ? ` of ${total}` : ''}
          </span>
          {hasMore && nextCursor && (
            <button
              type="button"
              onClick={() => load(nextCursor, true)}
              className="h-7 px-3 cc-btn-secondary text-[12px] cursor-pointer"
            >
              Load more
            </button>
          )}
        </div>
      </section>

      {(drawerDetail || drawerLoading) && (
        <div
          className="cc-glass-backdrop fixed inset-0 z-50 flex justify-end"
          onClick={() => setDrawerDetail(null)}
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[480px] h-full bg-[var(--cc-surface)] border-l cc-divider flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-5 h-[52px] cc-card-header flex items-center justify-between shrink-0">
              <h2 className="text-[14px] font-semibold text-[var(--cc-ink)]">
                {drawerDetail ? `Ledger entry #${drawerDetail.entry.id}` : 'Loading entry…'}
              </h2>
              <button
                type="button"
                onClick={() => setDrawerDetail(null)}
                aria-label="Close entry drawer"
                className="p-1 text-[var(--cc-subtle)] hover:text-[var(--cc-ink)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {drawerDetail && (
              <div className="flex-1 overflow-y-auto p-5 space-y-4 text-[12px]">
                <dl className="grid grid-cols-2 gap-3">
                  <div>
                    <dt className="text-[var(--cc-subtle)]">Account</dt>
                    <dd className="cc-mono font-semibold text-[var(--cc-ink)]">
                      {drawerDetail.entry.account}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--cc-subtle)]">Amount</dt>
                    <dd className="cc-mono font-semibold text-[var(--cc-ink)]">
                      {fmtRwf(drawerDetail.entry.amount)}
                    </dd>
                  </div>
                  <div className="col-span-2">
                    <dt className="text-[var(--cc-subtle)]">Reference</dt>
                    <dd className="cc-mono text-[var(--cc-ink)] break-all">
                      {drawerDetail.entry.ref || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[var(--cc-subtle)]">Ref net balance</dt>
                    <dd
                      className={`cc-mono font-semibold ${
                        drawerDetail.ref_balanced
                          ? 'text-[var(--cc-nominal)]'
                          : 'text-[var(--cc-critical)]'
                      }`}
                    >
                      {drawerDetail.ref_net_amount !== null ? fmtRwf(drawerDetail.ref_net_amount) : '—'}
                    </dd>
                  </div>
                </dl>

                <div className="pt-3 border-t cc-divider">
                  <div className="font-semibold text-[var(--cc-ink)] mb-2">
                    Double-entry siblings ({drawerDetail.siblings.length})
                  </div>
                  <div className="divide-y cc-divider border cc-divider rounded-[6px]">
                    {drawerDetail.siblings.map((sib) => (
                      <div key={sib.id} className="px-3 py-2 flex items-center justify-between gap-2">
                        <div>
                          <div className="cc-mono text-[var(--cc-ink)]">
                            #{sib.id} · {sib.account}
                          </div>
                          <div className="text-[11px] text-[var(--cc-subtle)]">{sib.kind}</div>
                        </div>
                        <span
                          className={`cc-mono font-semibold ${
                            sib.amount < 0 ? 'text-[var(--cc-critical)]' : 'text-[var(--cc-nominal)]'
                          }`}
                        >
                          {fmtRwf(sib.amount)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {drawerDetail.linked_payment && (
                  <div className="pt-3 border-t cc-divider">
                    <div className="font-semibold text-[var(--cc-ink)] mb-1.5">Linked payment</div>
                    <dl className="cc-card-subtle p-3 grid grid-cols-2 gap-y-1.5 gap-x-3 text-[11px]">
                      {Object.entries(drawerDetail.linked_payment).map(([k, v]) => (
                        <div key={k} className="min-w-0">
                          <dt className="text-[var(--cc-subtle)]">{humanizeStatus(k)}</dt>
                          <dd className="cc-mono text-[var(--cc-ink)] truncate">
                            {v === null || v === undefined ? '—' : String(v)}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}

                {drawerDetail.linked_adjustment && (
                  <div className="pt-3 border-t cc-divider">
                    <div className="font-semibold text-[var(--cc-ink)] mb-1.5">Linked adjustment</div>
                    <dl className="cc-card-subtle p-3 grid grid-cols-2 gap-y-1.5 gap-x-3 text-[11px]">
                      {Object.entries(drawerDetail.linked_adjustment).map(([k, v]) => (
                        <div key={k} className="min-w-0">
                          <dt className="text-[var(--cc-subtle)]">{humanizeStatus(k)}</dt>
                          <dd className="cc-mono text-[var(--cc-ink)] truncate">
                            {v === null || v === undefined ? '—' : String(v)}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}

function PaymentsView({ api, initialRef }: { api: ControlApi; initialRef: string }) {
  const [status, setStatus] = useState('');
  const [direction, setDirection] = useState('');
  const [reference, setReference] = useState(initialRef);
  const [rows, setRows] = useState<PaymentRow[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listPayments({
        status: status || undefined,
        direction: direction || undefined,
        reference: reference.trim() || undefined,
        limit: 50,
      });
      setRows(res.items);
      if (typeof res.page.total === 'number') setTotal(res.page.total);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [api, status, direction, reference]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="cc-card p-3 flex flex-wrap items-center gap-2">
        <select
          value={direction}
          onChange={(e) => setDirection(e.target.value)}
          className="h-8 px-2.5 cc-input text-[12px]"
        >
          <option value="">All directions</option>
          <option value="deposit">Deposit</option>
          <option value="withdrawal">Withdrawal</option>
        </select>
        <input
          type="text"
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          placeholder="Status (pending, paid…)"
          className="w-40 h-8 px-2.5 cc-input cc-mono text-[12px]"
        />
        <input
          type="text"
          value={reference}
          onChange={(e) => setReference(e.target.value)}
          placeholder="Exact reference…"
          className="flex-1 min-w-[160px] h-8 px-2.5 cc-input cc-mono text-[12px]"
        />
        <button
          type="button"
          onClick={load}
          className="h-8 px-3 cc-btn-primary text-[12px] cursor-pointer"
        >
          Filter
        </button>
      </div>

      {error && <StatusBanner tone="error">{error}</StatusBanner>}

      <section className="cc-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 h-9">ID</th>
                <th className="px-4 h-9">Account</th>
                <th className="px-4 h-9">Direction</th>
                <th className="px-4 h-9">Rail</th>
                <th className="px-4 h-9">Reference</th>
                <th className="px-4 h-9">Status</th>
                <th className="px-4 h-9 text-right">Amount</th>
                <th className="px-4 h-9">Created</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                    {loading ? 'Loading payments…' : 'No payments found.'}
                  </td>
                </tr>
              ) : (
                rows.map((p) => (
                  <tr key={p.id} className="h-9 cc-table-row">
                    <td className="px-4 cc-mono text-[var(--cc-subtle)]">#{p.id}</td>
                    <td className="px-4 text-[var(--cc-muted)]">{p.user_name || `#${p.user_id}`}</td>
                    <td className="px-4 text-[var(--cc-ink)]">{humanizeStatus(p.direction)}</td>
                    <td className="px-4 cc-mono text-[var(--cc-muted)]">{p.rail || '—'}</td>
                    <td className="px-4 cc-mono text-[var(--cc-muted)]">{p.reference}</td>
                    <td className={`px-4 font-semibold ${statusTextTone(p.status)}`}>
                      {humanizeStatus(p.status)}
                    </td>
                    <td className="px-4 text-right cc-mono font-semibold text-[var(--cc-ink)]">
                      {fmtRwf(p.amount)}
                    </td>
                    <td className="px-4 cc-mono text-[var(--cc-subtle)] whitespace-nowrap">
                      {formatEpoch(p.created)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="px-4 py-2 border-t cc-divider bg-[var(--cc-surface-subtle)] text-[11px] cc-mono text-[var(--cc-subtle)]">
          Showing {rows.length}
          {typeof total === 'number' ? ` of ${total}` : ''}
        </div>
      </section>
    </div>
  );
}

function AdjustmentsView({
  api,
  admin,
  canProposeOrApprove,
  onNavigate,
  onDataChanged,
}: {
  api: ControlApi;
  admin: AdminProfile;
  canProposeOrApprove: boolean;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}) {
  const [rows, setRows] = useState<AdjustmentRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);

  const [marketId, setMarketId] = useState('');
  const [userId, setUserId] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listAdjustments({ limit: 50 });
      setRows(res.items);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  async function handlePropose(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.proposeAdjustment(Number(marketId), {
        user_id: Number(userId),
        amount: Number(amount),
        reason: reason.trim(),
      });
      setModalOpen(false);
      setMarketId('');
      setUserId('');
      setAmount('');
      setReason('');
      setNotice(`Adjustment #${res.id} proposed. An independent approver must review before posting.`);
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[12px] text-[var(--cc-muted)]">
          Post-settlement adjustments require independent dual-operator approval.
        </span>
        <div className="flex items-center gap-2">
          {canProposeOrApprove && (
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="inline-flex items-center gap-1.5 h-8 px-3 cc-btn-primary text-[12px] cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Propose adjustment
            </button>
          )}
          <button
            type="button"
            onClick={load}
            className="inline-flex items-center gap-1.5 h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {error && <StatusBanner tone="error">{error}</StatusBanner>}
      {notice && <StatusBanner tone="ok">{notice}</StatusBanner>}

      <section className="cc-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 h-9">ID</th>
                <th className="px-4 h-9">Contract</th>
                <th className="px-4 h-9">Participant</th>
                <th className="px-4 h-9 text-right">Amount</th>
                <th className="px-4 h-9">Reason</th>
                <th className="px-4 h-9">Status</th>
                <th className="px-4 h-9">Proposer</th>
                {canProposeOrApprove && <th className="px-4 h-9 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                    {loading ? 'Loading adjustments…' : 'No settlement adjustments recorded.'}
                  </td>
                </tr>
              ) : (
                rows.map((a) => {
                  const isSelf = a.proposer_id === admin.id;
                  return (
                    <tr key={a.id} className="h-10 cc-table-row">
                      <td className="px-4 cc-mono text-[var(--cc-subtle)]">#{a.id}</td>
                      <td className="px-4">
                        <button
                          type="button"
                          onClick={() => onNavigate(`/control/markets/${a.market_id}`)}
                          className="cc-mono text-[var(--cc-primary)] hover:underline cursor-pointer"
                        >
                          #{a.market_id}
                        </button>
                      </td>
                      <td className="px-4 text-[var(--cc-muted)]">{a.user_name || `#${a.user_id}`}</td>
                      <td className="px-4 text-right cc-mono font-semibold text-[var(--cc-ink)]">
                        {fmtRwf(a.amount)}
                      </td>
                      <td className="px-4 text-[var(--cc-muted)] max-w-[260px] truncate">{a.reason}</td>
                      <td className={`px-4 font-semibold ${statusTextTone(a.status)}`}>
                        {humanizeStatus(a.status)}
                      </td>
                      <td className="px-4 text-[var(--cc-muted)]">{a.proposer_name || `#${a.proposer_id}`}</td>
                      {canProposeOrApprove && (
                        <td className="px-4 text-right">
                          {a.status === 'proposed' ? (
                            <button
                              type="button"
                              disabled={busy || isSelf}
                              onClick={async () => {
                                setBusy(true);
                                setError(null);
                                try {
                                  await api.approveAdjustment(a.market_id, a.id);
                                  setNotice(`Adjustment #${a.id} approved and posted to ledger.`);
                                  await load();
                                  onDataChanged();
                                } catch (err) {
                                  setError(formatApiError(err));
                                } finally {
                                  setBusy(false);
                                }
                              }}
                              className="h-7 px-2.5 cc-btn-primary text-[11px] disabled:opacity-40 cursor-pointer"
                            >
                              {isSelf ? 'Dual approval required' : 'Approve'}
                            </button>
                          ) : (
                            <span className="text-[11px] text-[var(--cc-subtle)]">{a.approver_name || '—'}</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      <ModalShell
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Propose settlement adjustment"
        maxWidthClass="max-w-[440px]"
      >
        <form onSubmit={handlePropose} className="space-y-3 text-[12px]">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-[var(--cc-muted)] mb-1">Settled market ID *</label>
              <input
                type="number"
                min={1}
                required
                value={marketId}
                onChange={(e) => setMarketId(e.target.value)}
                className="w-full h-9 px-3 cc-input cc-mono"
              />
            </div>
            <div>
              <label className="block font-semibold text-[var(--cc-muted)] mb-1">User ID *</label>
              <input
                type="number"
                min={1}
                required
                value={userId}
                onChange={(e) => setUserId(e.target.value)}
                className="w-full h-9 px-3 cc-input cc-mono"
              />
            </div>
          </div>
          <div>
            <label className="block font-semibold text-[var(--cc-muted)] mb-1">Amount (RWF, signed) *</label>
            <input
              type="number"
              required
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              placeholder="e.g. 500 or -500"
              className="w-full h-9 px-3 cc-input cc-mono"
            />
          </div>
          <div>
            <label className="block font-semibold text-[var(--cc-muted)] mb-1">Reason (min 10 chars) *</label>
            <textarea
              rows={3}
              required
              minLength={10}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="w-full p-2.5 cc-input"
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="h-8 px-3 cc-btn-secondary cursor-pointer"
            >
              Cancel
            </button>
            <button type="submit" disabled={busy} className="h-8 px-3 cc-btn-primary cursor-pointer">
              Submit proposal
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}
