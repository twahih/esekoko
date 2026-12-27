import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  CheckCircle2,
  Gavel,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
  Square,
  XCircle,
} from 'lucide-react';
import type { ExchangeServices } from '../api/services';
import type {
  BackendAdminOverview,
  BackendLiquidityStatus,
  BackendMarketSummary,
  MarketGovernanceDetail,
} from '../api/contracts';
import { formatMoney, formatNumber, type Locale } from '../i18n';
import type { Category, ExchangeState } from '../types';

interface AdminOpsViewProps {
  state: ExchangeState;
  services: ExchangeServices;
  locale: Locale;
  onNotify: (msg: string) => void;
  onOpenSuggestionsAdmin: () => void;
  onSwitchToAdmin: () => void;
}

type OpsTab = 'overview' | 'markets' | 'governance' | 'liquidity';
const CATEGORIES: Category[] = ['Economy', 'Sports', 'Weather & farming', 'Tech & business'];

export const AdminOpsView: React.FC<AdminOpsViewProps> = ({
  state,
  services,
  locale,
  onNotify,
  onOpenSuggestionsAdmin,
  onSwitchToAdmin,
}) => {
  const [tab, setTab] = useState<OpsTab>('overview');
  const [loading, setLoading] = useState(false);
  const [overview, setOverview] = useState<BackendAdminOverview | null>(null);
  const [markets, setMarkets] = useState<BackendMarketSummary[]>([]);
  const [liquidity, setLiquidity] = useState<BackendLiquidityStatus | null>(null);
  const [selectedMarketId, setSelectedMarketId] = useState<number | null>(null);
  const [governance, setGovernance] = useState<MarketGovernanceDetail | null>(null);

  // Create draft market form
  const [newCategory, setNewCategory] = useState<Category>('Economy');
  const [newTitle, setNewTitle] = useState('');
  const [newRules, setNewRules] = useState('');
  const [newSource, setNewSource] = useState('');
  const [newCloseDate, setNewCloseDate] = useState('2027-06-30');
  const [clarificationText, setClarificationText] = useState('');

  // Determination proposal form
  const [detOutcome, setDetOutcome] = useState<'yes' | 'no' | 'void'>('yes');
  const [detObserved, setDetObserved] = useState('');
  const [detSourceUrl, setDetSourceUrl] = useState('https://www.bnr.rw/');
  const [detEvidence, setDetEvidence] = useState('');

  // Post-settlement adjustment form
  const [adjUserId, setAdjUserId] = useState('1');
  const [adjAmount, setAdjAmount] = useState('500');
  const [adjReason, setAdjReason] = useState('');

  // Liquidity config form
  const [liqMarketId, setLiqMarketId] = useState('');
  const [liqFair, setLiqFair] = useState(50);
  const [liqSpread, setLiqSpread] = useState(6);
  const [liqSize, setLiqSize] = useState(40);
  const [liqCap, setLiqCap] = useState(500);
  const [liqMaxLoss, setLiqMaxLoss] = useState(25000);

  const loadAll = useCallback(async () => {
    if (!state.user.signedIn || !state.user.isAdmin) return;
    setLoading(true);
    const [ovRes, mkRes, liqRes] = await Promise.all([
      services.core.adminOverview(),
      services.core.adminListMarkets(),
      services.core.adminGetLiquidity(),
    ]);
    if (ovRes.ok && ovRes.data) setOverview(ovRes.data);
    if (mkRes.ok && mkRes.data) {
      setMarkets(mkRes.data);
      if (mkRes.data.length > 0 && selectedMarketId === null) {
        setSelectedMarketId(mkRes.data[0].id);
        setLiqMarketId(String(mkRes.data[0].id));
      }
    }
    if (liqRes.ok && liqRes.data) setLiquidity(liqRes.data);
    setLoading(false);
  }, [services, state.user.signedIn, state.user.isAdmin, selectedMarketId]);

  const loadGovernance = useCallback(
    async (marketId: number) => {
      const res = await services.core.getMarketDetail(String(marketId));
      if (res.ok && res.data) setGovernance(res.data);
    },
    [services]
  );

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (selectedMarketId !== null) {
      void loadGovernance(selectedMarketId);
    }
  }, [selectedMarketId, loadGovernance]);

  if (!state.user.signedIn || !state.user.isAdmin) {
    return (
      <div className="mx-auto max-w-lg rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-8 text-center">
        <Shield className="mx-auto h-7 w-7 text-[var(--muted)]" />
        <h1 className="heading-tight mt-3 text-xl text-[var(--text)]">Admin access required</h1>
        <p className="mt-1.5 text-sm text-[var(--muted)]">
          Exchange lifecycle, KYC review, two-admin determinations, and liquidity controls are restricted to administrators.
        </p>
        <button
          type="button"
          onClick={onSwitchToAdmin}
          className="mt-5 h-10 rounded-[8px] bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)] hover:bg-[var(--primary-hover)]"
        >
          Switch to Admin account (play demo)
        </button>
      </div>
    );
  }

  const runAction = async (
    action: () => Promise<{ ok: boolean; error?: string }>,
    successMsg: string,
    refreshGov = false
  ) => {
    const res = await action();
    if (!res.ok) {
      onNotify(res.error ?? 'Operation failed');
      return;
    }
    onNotify(successMsg);
    await loadAll();
    if (refreshGov && selectedMarketId !== null) await loadGovernance(selectedMarketId);
  };

  const tabs: Array<{ id: OpsTab; label: string }> = [
    { id: 'overview', label: 'Overview & KYC' },
    { id: 'markets', label: 'Markets & Lifecycle' },
    { id: 'governance', label: 'Determinations & Disputes' },
    { id: 'liquidity', label: 'Liquidity Bot' },
  ];

  const selectedMarket = markets.find((m) => m.id === selectedMarketId) ?? null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-6 pb-24 lg:pb-12"
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="heading-tight text-2xl text-[var(--text)] sm:text-[30px]">
            Exchange operations
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Play-money mode · Adapter:{' '}
            <span className="font-bold text-[var(--text)]">
              {services.core.kind === 'backend' ? 'Live FastAPI backend' : 'Simulated mock API'}
            </span>
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenSuggestionsAdmin}
            className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
          >
            Suggestion Queue
          </button>
          <button
            type="button"
            onClick={() => void loadAll()}
            disabled={loading}
            className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)] disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="no-scrollbar flex gap-2 overflow-x-auto border-b border-[var(--line)] pb-3">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`shrink-0 rounded-[8px] px-3.5 py-2 text-xs font-bold transition-colors ${
              tab === t.id
                ? 'bg-[var(--text)] text-[var(--bg)]'
                : 'border border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* OVERVIEW & KYC */}
      {tab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
              <div className="text-xs font-medium text-[var(--muted)]">Collateral held</div>
              <div className="mt-1 text-xl font-extrabold tabular-nums text-[var(--text)]">
                {formatMoney(overview?.accounts.collateral ?? 0, locale)}
              </div>
            </div>
            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
              <div className="text-xs font-medium text-[var(--muted)]">Exchange fees</div>
              <div className="mt-1 text-xl font-extrabold tabular-nums text-[var(--text)]">
                {formatMoney(overview?.accounts.fees ?? 0, locale)}
              </div>
            </div>
            <div className="flex items-center justify-between rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
              <div>
                <div className="text-xs font-medium text-[var(--muted)]">Pending payments</div>
                <div className="mt-1 text-xl font-extrabold tabular-nums text-[var(--text)]">
                  {overview?.pending_payments ?? 0}
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  void runAction(
                    () => services.core.adminReconcilePayments(),
                    'Pending payments reconciled.'
                  )
                }
                className="h-9 rounded-[8px] bg-[var(--primary)] px-3 text-xs font-extrabold text-[var(--on-primary)] hover:bg-[var(--primary-hover)]"
              >
                Reconcile
              </button>
            </div>
          </div>

          <section className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
            <div className="border-b border-[var(--line)] px-5 py-3.5">
              <h2 className="text-sm font-extrabold text-[var(--text)]">
                Identity verification queue (KYC)
              </h2>
            </div>
            {overview && overview.kyc.length > 0 ? (
              <div className="divide-y divide-[var(--line)]">
                {overview.kyc.map((item) => (
                  <div
                    key={item.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                  >
                    <div>
                      <div className="text-sm font-bold text-[var(--text)]">{item.name}</div>
                      <div className="text-xs tabular-nums text-[var(--muted)]">
                        {item.phone} · ID ending {item.nid_last4 ?? '—'}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(
                            () => services.core.adminDecideKyc(item.id, 'approve'),
                            `Approved KYC for ${item.name}.`
                          )
                        }
                        className="inline-flex h-8 items-center gap-1 rounded-[8px] bg-[var(--primary)] px-3 text-xs font-bold text-[var(--on-primary)]"
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(
                            () => services.core.adminDecideKyc(item.id, 'reject'),
                            `Rejected KYC for ${item.name}.`
                          )
                        }
                        className="inline-flex h-8 items-center gap-1 rounded-[8px] border border-[var(--line)] px-3 text-xs font-bold text-[var(--no-text)] hover:bg-[var(--field)]"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="px-5 py-8 text-center text-sm text-[var(--muted)]">
                No pending KYC submissions.
              </div>
            )}
          </section>
        </div>
      )}

      {/* MARKETS & LIFECYCLE */}
      {tab === 'markets' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.2fr_1fr]">
          <section className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
            <div className="border-b border-[var(--line)] px-5 py-3.5">
              <h2 className="text-sm font-extrabold text-[var(--text)]">
                Markets ({markets.length})
              </h2>
            </div>
            <div className="max-h-[540px] divide-y divide-[var(--line)] overflow-y-auto">
              {markets.map((m) => (
                <div key={m.id} className="space-y-2.5 px-5 py-4">
                  <div className="flex items-start justify-between gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedMarketId(m.id);
                        setTab('governance');
                      }}
                      className="text-left text-sm font-bold text-[var(--text)] hover:text-[var(--primary)]"
                    >
                      {m.title}
                    </button>
                    <span className="shrink-0 rounded-[6px] border border-[var(--line)] bg-[var(--field)] px-2 py-0.5 text-[10px] font-extrabold uppercase text-[var(--text)]">
                      {m.status}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {m.status === 'draft' && (
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(
                            () =>
                              services.core.adminScheduleMarket(
                                m.id,
                                Date.now() + 60_000,
                                m.closes_at * 1000
                              ),
                            'Market scheduled.'
                          )
                        }
                        className="h-7 rounded-[6px] border border-[var(--line)] px-2.5 text-[11px] font-bold hover:bg-[var(--field)]"
                      >
                        Schedule
                      </button>
                    )}
                    {m.status === 'scheduled' && (
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(
                            () => services.core.adminOpenMarket(m.id),
                            'Market opened for trading.'
                          )
                        }
                        className="inline-flex h-7 items-center gap-1 rounded-[6px] bg-[var(--primary)] px-2.5 text-[11px] font-bold text-[var(--on-primary)]"
                      >
                        <Play className="h-3 w-3" />
                        Open
                      </button>
                    )}
                    {m.status === 'open' && (
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(
                            () => services.core.adminPauseMarket(m.id),
                            'Market paused.'
                          )
                        }
                        className="inline-flex h-7 items-center gap-1 rounded-[6px] border border-[var(--line)] px-2.5 text-[11px] font-bold hover:bg-[var(--field)]"
                      >
                        <Pause className="h-3 w-3" />
                        Pause
                      </button>
                    )}
                    {m.status === 'paused' && (
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(
                            () => services.core.adminResumeMarket(m.id),
                            'Market resumed.'
                          )
                        }
                        className="inline-flex h-7 items-center gap-1 rounded-[6px] bg-[var(--primary)] px-2.5 text-[11px] font-bold text-[var(--on-primary)]"
                      >
                        <Play className="h-3 w-3" />
                        Resume
                      </button>
                    )}
                    {(m.status === 'draft' ||
                      m.status === 'scheduled' ||
                      m.status === 'open' ||
                      m.status === 'paused') && (
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(
                            () => services.core.adminCloseMarket(m.id),
                            'Market closed.'
                          )
                        }
                        className="inline-flex h-7 items-center gap-1 rounded-[6px] border border-[var(--line)] px-2.5 text-[11px] font-bold text-[var(--no-text)] hover:bg-[var(--field)]"
                      >
                        <Square className="h-3 w-3" />
                        Close
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (newTitle.trim().length < 10 || newRules.trim().length < 20) {
                  onNotify('Title (10+ chars) and rules (20+ chars) are required.');
                  return;
                }
                void runAction(
                  () =>
                    services.core.adminCreateMarket({
                      category: newCategory,
                      title: newTitle.trim(),
                      rules: newRules.trim(),
                      source: newSource.trim() || 'Official publication',
                      closesAtMs: new Date(`${newCloseDate}T21:59:59Z`).getTime(),
                    }),
                  'Draft market created.'
                ).then(() => {
                  setNewTitle('');
                  setNewRules('');
                  setNewSource('');
                });
              }}
              className="space-y-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5"
            >
              <div className="flex items-center gap-2 text-sm font-extrabold text-[var(--text)]">
                <Plus className="h-4 w-4 text-[var(--primary)]" />
                Create draft market
              </div>
              <select
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as Category)}
                className="h-10 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs font-bold text-[var(--text)]"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Market question (min 10 chars)"
                className="h-10 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs text-[var(--text)]"
              />
              <textarea
                rows={3}
                value={newRules}
                onChange={(e) => setNewRules(e.target.value)}
                placeholder="Exact objective YES settlement rules (min 20 chars)"
                className="w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] p-3 text-xs text-[var(--text)]"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={newSource}
                  onChange={(e) => setNewSource(e.target.value)}
                  placeholder="Official source"
                  className="h-10 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs text-[var(--text)]"
                />
                <input
                  type="date"
                  value={newCloseDate}
                  onChange={(e) => setNewCloseDate(e.target.value)}
                  className="h-10 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs text-[var(--text)]"
                />
              </div>
              <button
                type="submit"
                className="h-10 w-full rounded-[8px] bg-[var(--primary)] text-xs font-extrabold text-[var(--on-primary)] hover:bg-[var(--primary-hover)]"
              >
                Create draft
              </button>
            </form>
          </section>
        </div>
      )}

      {/* DETERMINATIONS & DISPUTES */}
      {tab === 'governance' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center gap-3">
            <label htmlFor="ops-gov-market" className="text-xs font-bold text-[var(--muted)]">
              Inspect market:
            </label>
            <select
              id="ops-gov-market"
              value={selectedMarketId ?? ''}
              onChange={(e) => setSelectedMarketId(Number(e.target.value))}
              className="h-10 max-w-full flex-1 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)]"
            >
              {markets.map((m) => (
                <option key={m.id} value={m.id}>
                  [{m.status.toUpperCase()}] {m.title}
                </option>
              ))}
            </select>
          </div>

          {selectedMarket && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {/* Propose determination & append clarification */}
              <div className="space-y-4">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runAction(
                      () =>
                        services.core.adminProposeDetermination(selectedMarket.id, {
                          outcome: detOutcome,
                          observedValue: detObserved,
                          sourceUrl: detSourceUrl,
                          evidenceCopy: detEvidence,
                        }),
                      'Determination proposed (awaiting second admin).',
                      true
                    ).then(() => {
                      setDetObserved('');
                      setDetEvidence('');
                    });
                  }}
                  className="space-y-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5"
                >
                  <div className="flex items-center gap-2 text-sm font-extrabold text-[var(--text)]">
                    <Gavel className="h-4 w-4 text-[var(--primary)]" />
                    Propose determination (2-admin approval)
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {(['yes', 'no', 'void'] as const).map((o) => (
                      <button
                        key={o}
                        type="button"
                        onClick={() => setDetOutcome(o)}
                        className={`h-9 rounded-[8px] border text-xs font-extrabold uppercase ${
                          detOutcome === o
                            ? 'border-[var(--text)] bg-[var(--text)] text-[var(--bg)]'
                            : 'border-[var(--line)] text-[var(--muted)]'
                        }`}
                      >
                        {o}
                      </button>
                    ))}
                  </div>
                  <input
                    type="text"
                    required
                    value={detObserved}
                    onChange={(e) => setDetObserved(e.target.value)}
                    placeholder="Observed official value"
                    className="h-10 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs text-[var(--text)]"
                  />
                  <input
                    type="url"
                    required
                    value={detSourceUrl}
                    onChange={(e) => setDetSourceUrl(e.target.value)}
                    placeholder="https://official-source.gov.rw/..."
                    className="h-10 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs text-[var(--text)]"
                  />
                  <textarea
                    rows={2}
                    required
                    value={detEvidence}
                    onChange={(e) => setDetEvidence(e.target.value)}
                    placeholder="Saved evidence excerpt (min 10 chars)"
                    className="w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] p-3 text-xs text-[var(--text)]"
                  />
                  <button
                    type="submit"
                    className="h-10 w-full rounded-[8px] bg-[var(--primary)] text-xs font-extrabold text-[var(--on-primary)]"
                  >
                    Submit proposal
                  </button>
                </form>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runAction(
                      () =>
                        services.core.adminAddClarification(selectedMarket.id, clarificationText),
                      'Clarification appended.',
                      true
                    ).then(() => setClarificationText(''));
                  }}
                  className="flex gap-2 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4"
                >
                  <input
                    type="text"
                    value={clarificationText}
                    onChange={(e) => setClarificationText(e.target.value)}
                    placeholder="Append immutable clarification to rules..."
                    className="h-9 flex-1 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs text-[var(--text)]"
                  />
                  <button
                    type="submit"
                    className="h-9 rounded-[8px] border border-[var(--line)] px-3 text-xs font-bold hover:bg-[var(--field)]"
                  >
                    Add
                  </button>
                </form>
              </div>

              {/* Review active determination, disputes, and adjustments */}
              <div className="space-y-4">
                {governance?.determination && (
                  <div className="space-y-2.5 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold uppercase text-[var(--muted)]">
                        Active determination · {governance.determination.status}
                      </span>
                      <span className="rounded-[6px] bg-[var(--field)] px-2 py-0.5 text-xs font-extrabold uppercase text-[var(--text)]">
                        {governance.determination.outcome}
                      </span>
                    </div>
                    <div className="text-sm font-bold text-[var(--text)]">
                      {governance.determination.observed_value}
                    </div>
                    <p className="text-xs text-[var(--muted)]">
                      {governance.determination.evidence_copy}
                    </p>
                    {governance.determination.status === 'proposed' && (
                      <div className="flex gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(
                              () =>
                                services.core.adminApproveDetermination(
                                  selectedMarket.id,
                                  governance.determination!.id
                                ),
                              'Determination approved.',
                              true
                            )
                          }
                          className="h-8 rounded-[8px] bg-[var(--primary)] px-3 text-xs font-bold text-[var(--on-primary)]"
                        >
                          Approve (2nd admin)
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(
                              () =>
                                services.core.adminRejectDetermination(
                                  selectedMarket.id,
                                  governance.determination!.id,
                                  'Needs stronger official evidence.'
                                ),
                              'Determination rejected.',
                              true
                            )
                          }
                          className="h-8 rounded-[8px] border border-[var(--line)] px-3 text-xs font-bold text-[var(--no-text)]"
                        >
                          Reject
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {governance && governance.disputes.length > 0 && (
                  <div className="space-y-2 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
                    <div className="flex items-center gap-2 text-xs font-extrabold uppercase text-[var(--muted)]">
                      <ShieldAlert className="h-4 w-4 text-[var(--no-text)]" />
                      Disputes ({governance.disputes.length})
                    </div>
                    {governance.disputes.map((d) => (
                      <div
                        key={d.id}
                        className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-2"
                      >
                        <div className="text-xs text-[var(--text)]">
                          <span className="font-bold">[{d.status}]</span> {d.reason}
                        </div>
                        {d.status === 'open' && (
                          <div className="flex gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                void runAction(
                                  () =>
                                    services.core.adminDecideDispute(
                                      selectedMarket.id,
                                      d.id,
                                      'dismiss',
                                      'Evidence verified.'
                                    ),
                                  'Dispute dismissed.',
                                  true
                                )
                              }
                              className="h-7 rounded-[6px] border border-[var(--line)] px-2.5 text-[11px] font-bold"
                            >
                              Dismiss
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                void runAction(
                                  () =>
                                    services.core.adminDecideDispute(
                                      selectedMarket.id,
                                      d.id,
                                      'uphold',
                                      'Requires revised determination.'
                                    ),
                                  'Dispute upheld; market returned to closed.',
                                  true
                                )
                              }
                              className="h-7 rounded-[6px] bg-[var(--no-text)] px-2.5 text-[11px] font-bold text-white"
                            >
                              Uphold
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runAction(
                      () =>
                        services.core.adminProposeAdjustment(
                          selectedMarket.id,
                          Number(adjUserId),
                          Number(adjAmount),
                          adjReason
                        ),
                      'Adjustment proposed (awaiting second admin).',
                      true
                    ).then(() => setAdjReason(''));
                  }}
                  className="space-y-2.5 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5"
                >
                  <div className="text-xs font-extrabold uppercase text-[var(--muted)]">
                    Post-settlement ledger adjustment
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      value={adjUserId}
                      onChange={(e) => setAdjUserId(e.target.value)}
                      placeholder="User ID"
                      className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs text-[var(--text)]"
                    />
                    <input
                      type="number"
                      value={adjAmount}
                      onChange={(e) => setAdjAmount(e.target.value)}
                      placeholder="Signed RWF"
                      className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs text-[var(--text)]"
                    />
                  </div>
                  <input
                    type="text"
                    required
                    value={adjReason}
                    onChange={(e) => setAdjReason(e.target.value)}
                    placeholder="Reason (min 10 chars)"
                    className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs text-[var(--text)]"
                  />
                  <button
                    type="submit"
                    className="h-9 rounded-[8px] border border-[var(--line)] px-3 text-xs font-bold hover:bg-[var(--field)]"
                  >
                    Propose adjustment
                  </button>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* LIQUIDITY BOT */}
      {tab === 'liquidity' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
            <div className="flex items-center gap-3">
              <Activity className="h-5 w-5 text-[var(--primary)]" />
              <div>
                <div className="text-sm font-extrabold text-[var(--text)]">
                  Play-money liquidity bot · {liquidity?.enabled ? 'ENABLED' : 'STOPPED'}
                </div>
                <div className="text-xs tabular-nums text-[var(--muted)]">
                  Demo bankroll: {formatMoney(liquidity?.balance ?? 0, locale)}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                void runAction(
                  () => services.core.adminSetLiquidityEnabled(!(liquidity?.enabled ?? false)),
                  liquidity?.enabled
                    ? 'Kill switch activated: all bot orders cancelled.'
                    : 'Liquidity bot enabled.'
                )
              }
              className={`h-10 rounded-[8px] px-4 text-xs font-extrabold transition-colors ${
                liquidity?.enabled
                  ? 'bg-[var(--no-text)] text-white'
                  : 'bg-[var(--primary)] text-[var(--on-primary)]'
              }`}
            >
              {liquidity?.enabled ? 'Kill switch (cancel all)' : 'Enable bot'}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.2fr_1fr]">
            <section className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
              <div className="border-b border-[var(--line)] px-5 py-3.5 text-sm font-extrabold text-[var(--text)]">
                Configured markets
              </div>
              <div className="divide-y divide-[var(--line)]">
                {liquidity?.markets.map((lm) => (
                  <div key={lm.market_id} className="space-y-1 px-5 py-4 text-xs">
                    <div className="font-bold text-[var(--text)]">{lm.title}</div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 tabular-nums text-[var(--muted)]">
                      <span>Fair: {lm.fair_price}</span>
                      <span>Spread: {lm.spread}</span>
                      <span>Size: {lm.size}</span>
                      <span>Cap: {formatNumber(lm.inventory_cap, locale)}</span>
                      <span>
                        Risk used: {formatMoney(lm.loss_used, locale)} /{' '}
                        {formatMoney(lm.max_loss, locale)}
                      </span>
                      <span className="font-bold text-[var(--primary)]">
                        Headroom: {formatMoney(lm.remaining_headroom, locale)}
                      </span>
                    </div>
                  </div>
                ))}
                {(!liquidity || liquidity.markets.length === 0) && (
                  <div className="px-5 py-8 text-center text-xs text-[var(--muted)]">
                    No market maker rules configured yet.
                  </div>
                )}
              </div>
            </section>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction(
                  () =>
                    services.core.adminConfigureLiquidity({
                      marketId: liqMarketId || markets[0]?.id || 1,
                      fairPrice: liqFair,
                      spread: liqSpread,
                      size: liqSize,
                      inventoryCap: liqCap,
                      maxLoss: liqMaxLoss,
                    }),
                  'Liquidity market config saved.'
                );
              }}
              className="space-y-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5"
            >
              <div className="text-sm font-extrabold text-[var(--text)]">Configure market maker</div>
              <select
                value={liqMarketId}
                onChange={(e) => setLiqMarketId(e.target.value)}
                className="h-10 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs font-bold text-[var(--text)]"
              >
                {markets.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-2 gap-2 text-xs">
                <label className="space-y-1">
                  <span className="font-bold text-[var(--muted)]">Fair price (2–98)</span>
                  <input
                    type="number"
                    min={2}
                    max={98}
                    value={liqFair}
                    onChange={(e) => setLiqFair(Number(e.target.value))}
                    className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2.5 tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-[var(--muted)]">Spread (2–98)</span>
                  <input
                    type="number"
                    min={2}
                    max={98}
                    value={liqSpread}
                    onChange={(e) => setLiqSpread(Number(e.target.value))}
                    className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2.5 tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-[var(--muted)]">Quote size</span>
                  <input
                    type="number"
                    min={1}
                    value={liqSize}
                    onChange={(e) => setLiqSize(Number(e.target.value))}
                    className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2.5 tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-[var(--muted)]">Inventory cap</span>
                  <input
                    type="number"
                    min={1}
                    value={liqCap}
                    onChange={(e) => setLiqCap(Number(e.target.value))}
                    className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2.5 tabular-nums"
                  />
                </label>
              </div>
              <label className="block space-y-1 text-xs">
                <span className="font-bold text-[var(--muted)]">Max loss (RWF)</span>
                <input
                  type="number"
                  min={1}
                  value={liqMaxLoss}
                  onChange={(e) => setLiqMaxLoss(Number(e.target.value))}
                  className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2.5 tabular-nums"
                />
              </label>
              <button
                type="submit"
                className="h-10 w-full rounded-[8px] bg-[var(--primary)] text-xs font-extrabold text-[var(--on-primary)]"
              >
                Save maker config
              </button>
            </form>
          </div>
        </div>
      )}
    </motion.div>
  );
};
