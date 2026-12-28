import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  AlertOctagon,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  FileSpreadsheet,
  Gavel,
  KeyRound,
  Pause,
  Play,
  Plug,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  Square,
  Users,
  Webhook,
  XCircle,
} from 'lucide-react';
import type { ExchangeServices } from '../api/services';
import type {
  AdminRole,
  BackendAdminAccount,
  BackendAdminAudit,
  BackendAdminDashboard,
  BackendAdminFinance,
  BackendAdminOverview,
  BackendAdminRisk,
  BackendAdminSettings,
  BackendAdminUser,
  BackendAdminUserDetail,
  BackendApiKeyRecord,
  BackendConnectorDefinition,
  BackendConnectorInstance,
  BackendConnectorProposal,
  BackendConnectorRun,
  BackendLiquidityStatus,
  BackendMarketSummary,
  BackendWebhookRecord,
  MarketGovernanceDetail,
} from '../api/contracts';
import { formatKigaliDate, formatKigaliTime, formatMoney, formatNumber, type Locale } from '../i18n';
import type { Category, ExchangeState } from '../types';

interface AdminOpsViewProps {
  state: ExchangeState;
  services: ExchangeServices;
  locale: Locale;
  onNotify: (msg: string) => void;
  onOpenSuggestionsAdmin: () => void;
  onSwitchToAdmin: () => void;
  onOpenAdminAuth?: () => void;
}

type OpsTab =
  | 'overview'
  | 'markets'
  | 'governance'
  | 'users'
  | 'finance'
  | 'risk'
  | 'integrations';

const CATEGORIES: Category[] = ['Economy', 'Sports', 'Weather & farming', 'Finance', 'Companies'];
const ROLES: AdminRole[] = [
  'owner',
  'market_creator',
  'resolver',
  'support',
  'finance',
  'read_only',
];

function csvCell(v: unknown): string {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export const AdminOpsView: React.FC<AdminOpsViewProps> = ({
  state,
  services,
  locale,
  onNotify,
  onOpenSuggestionsAdmin,
  onSwitchToAdmin,
  onOpenAdminAuth,
}) => {
  const [tab, setTab] = useState<OpsTab>('overview');
  const [loading, setLoading] = useState(false);

  // Core overview & dashboard state
  const [overview, setOverview] = useState<BackendAdminOverview | null>(null);
  const [dashboard, setDashboard] = useState<BackendAdminDashboard | null>(null);
  const [adminMe, setAdminMe] = useState<BackendAdminAccount | null>(null);
  const [settings, setSettings] = useState<BackendAdminSettings | null>(null);

  // Markets & Governance
  const [markets, setMarkets] = useState<BackendMarketSummary[]>([]);
  const [marketQuery, setMarketQuery] = useState('');
  const [marketStatusFilter, setMarketStatusFilter] = useState<string>('all');
  const [selectedMarketId, setSelectedMarketId] = useState<number | null>(null);
  const [governance, setGovernance] = useState<MarketGovernanceDetail | null>(null);
  const [editingMarketId, setEditingMarketId] = useState<number | null>(null);
  const [editCategory, setEditCategory] = useState<Category>('Economy');
  const [editTitle, setEditTitle] = useState('');
  const [editRules, setEditRules] = useState('');
  const [editSource, setEditSource] = useState('');
  const [editCloseDate, setEditCloseDate] = useState('2027-06-30');

  // Create draft market, event & CSV import
  const [newCategory, setNewCategory] = useState<Category>('Economy');
  const [newTitle, setNewTitle] = useState('');
  const [newRules, setNewRules] = useState('');
  const [newSource, setNewSource] = useState('');
  const [newCloseDate, setNewCloseDate] = useState('2027-06-30');
  const [csvText, setCsvText] = useState(
    'category,title,rules,source,closes_at\nEconomy,Will Kigali CPI stay below 8% in Q3 2027?,YES if NISR publishes headline YoY inflation below 8.0%,NISR,2027-10-15'
  );
  const [clarificationText, setClarificationText] = useState('');

  // Determination & adjustments
  const [detOutcome, setDetOutcome] = useState<'yes' | 'no' | 'void'>('yes');
  const [detObserved, setDetObserved] = useState('');
  const [detSourceUrl, setDetSourceUrl] = useState('https://www.bnr.rw/');
  const [detEvidence, setDetEvidence] = useState('');
  const [govDecisionReason, setGovDecisionReason] = useState('');
  const [adjUserId, setAdjUserId] = useState('1');
  const [adjAmount, setAdjAmount] = useState('500');
  const [adjReason, setAdjReason] = useState('');

  // Users & RBAC
  const [userQuery, setUserQuery] = useState('');
  const [users, setUsers] = useState<BackendAdminUser[]>([]);
  const [selectedUser, setSelectedUser] = useState<BackendAdminUserDetail | null>(null);
  const [userLimitInput, setUserLimitInput] = useState('50000');
  const [userSuspendDays, setUserSuspendDays] = useState('7');
  const [userRoleInput, setUserRoleInput] = useState<AdminRole>('support');
  const [userActionReason, setUserActionReason] = useState('Compliance review');

  // Finance & Audit
  const [finance, setFinance] = useState<BackendAdminFinance | null>(null);
  const [audit, setAudit] = useState<BackendAdminAudit | null>(null);
  const [ledgerQuery, setLedgerQuery] = useState('');
  const [copiedToken, setCopiedToken] = useState(false);

  // Risk & Liquidity
  const [risk, setRisk] = useState<BackendAdminRisk | null>(null);
  const [stopReason, setStopReason] = useState('Routine risk check');
  const [riskUserId, setRiskUserId] = useState('1');
  const [riskMarketId, setRiskMarketId] = useState('1');
  const [riskPosLimit, setRiskPosLimit] = useState('500');
  const [riskLimitReason, setRiskLimitReason] = useState('Concentration cap');
  const [liquidity, setLiquidity] = useState<BackendLiquidityStatus | null>(null);
  const [liqMarketId, setLiqMarketId] = useState('');
  const [liqFair, setLiqFair] = useState(50);
  const [liqSpread, setLiqSpread] = useState(6);
  const [liqSize, setLiqSize] = useState(40);
  const [liqCap, setLiqCap] = useState(500);
  const [liqMaxLoss, setLiqMaxLoss] = useState(25000);

  // Integrations, Webhooks, API Keys & 2FA
  const [totpSecret, setTotpSecret] = useState<{ secret: string; uri: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [connectorRegistry, setConnectorRegistry] = useState<BackendConnectorDefinition[]>([]);
  const [connectors, setConnectors] = useState<BackendConnectorInstance[]>([]);
  const [connectorProposals, setConnectorProposals] = useState<BackendConnectorProposal[]>([]);
  const [selectedConnectorRuns, setSelectedConnectorRuns] = useState<{
    connectorId: number;
    runs: BackendConnectorRun[];
  } | null>(null);
  const [newConnType, setNewConnType] = useState('http_json');
  const [newConnName, setNewConnName] = useState('');
  const [newConnUrl, setNewConnUrl] = useState('https://api.example.org/metrics.json');

  const [webhooks, setWebhooks] = useState<BackendWebhookRecord[]>([]);
  const [hookUrl, setHookUrl] = useState('https://hooks.example.org/esekoko');
  const [hookSecret, setHookSecret] = useState('whsec_demo_rotate_me');
  const [hookEvents, setHookEvents] = useState('market.settled,determination.approved');

  const [apiKeys, setApiKeys] = useState<BackendApiKeyRecord[]>([]);
  const [keyName, setKeyName] = useState('Research partner read-only');
  const [keyScopes, setKeyScopes] = useState('markets:read,events:read');
  const [keyRateLimit, setKeyRateLimit] = useState('60');
  const [createdKeyToken, setCreatedKeyToken] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!state.user.signedIn || !state.user.isAdmin) return;
    setLoading(true);
    const [ovRes, dashRes, meRes, setRes, mkRes, liqRes] = await Promise.all([
      services.core.adminOverview(),
      services.core.adminDashboard(),
      services.core.getAdminMe(),
      services.core.adminGetSettings(),
      services.core.adminListMarkets(),
      services.core.adminGetLiquidity(),
    ]);
    if (ovRes.ok && ovRes.data) setOverview(ovRes.data);
    if (dashRes.ok && dashRes.data) setDashboard(dashRes.data);
    if (meRes.ok && meRes.data) setAdminMe(meRes.data);
    if (setRes.ok && setRes.data) setSettings(setRes.data);
    if (mkRes.ok && mkRes.data) {
      setMarkets(mkRes.data);
      if (mkRes.data.length > 0) {
        const firstId = mkRes.data[0].id;
        setSelectedMarketId((prev) => prev ?? firstId);
        setLiqMarketId((prev) => prev || String(firstId));
        setRiskMarketId((prev) => prev || String(firstId));
      }
    }
    if (liqRes.ok && liqRes.data) setLiquidity(liqRes.data);
    setLoading(false);
  }, [services, state.user.signedIn, state.user.isAdmin]);

  const loadGovernance = useCallback(
    async (marketId: number) => {
      const res = await services.core.getMarketDetail(String(marketId));
      if (res.ok && res.data) setGovernance(res.data);
    },
    [services]
  );

  const loadUsers = useCallback(
    async (q = userQuery) => {
      if (!state.user.signedIn || !state.user.isAdmin) return;
      const res = await services.core.adminListUsers(q);
      if (res.ok && res.data) setUsers(res.data);
    },
    [services, state.user.signedIn, state.user.isAdmin, userQuery]
  );

  const loadFinanceAndAudit = useCallback(async () => {
    if (!state.user.signedIn || !state.user.isAdmin) return;
    const [finRes, audRes] = await Promise.all([
      services.core.adminGetFinance(),
      services.core.adminGetAudit(),
    ]);
    if (finRes.ok && finRes.data) setFinance(finRes.data);
    if (audRes.ok && audRes.data) setAudit(audRes.data);
  }, [services, state.user.signedIn, state.user.isAdmin]);

  const loadRisk = useCallback(async () => {
    if (!state.user.signedIn || !state.user.isAdmin) return;
    const res = await services.core.adminGetRisk();
    if (res.ok && res.data) setRisk(res.data);
  }, [services, state.user.signedIn, state.user.isAdmin]);

  const loadIntegrations = useCallback(async () => {
    if (!state.user.signedIn || !state.user.isAdmin) return;
    const [connRes, propRes, hookRes, keyRes] = await Promise.all([
      services.core.adminGetConnectors(),
      services.core.adminGetConnectorProposals(),
      services.core.adminGetWebhooks(),
      services.core.adminGetApiKeys(),
    ]);
    if (connRes.ok && connRes.data) {
      setConnectorRegistry(connRes.data.registry);
      setConnectors(connRes.data.instances);
      if (connRes.data.registry.length > 0) {
        const firstType = connRes.data.registry[0].id;
        setNewConnType((prev) => prev || firstType);
      }
    }
    if (propRes.ok && propRes.data) setConnectorProposals(propRes.data);
    if (hookRes.ok && hookRes.data) setWebhooks(hookRes.data);
    if (keyRes.ok && keyRes.data) setApiKeys(keyRes.data);
  }, [services, state.user.signedIn, state.user.isAdmin]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    if (selectedMarketId !== null) void loadGovernance(selectedMarketId);
  }, [selectedMarketId, loadGovernance]);

  useEffect(() => {
    if (tab === 'users') void loadUsers(userQuery);
    else if (tab === 'finance') void loadFinanceAndAudit();
    else if (tab === 'risk') void loadRisk();
    else if (tab === 'integrations') void loadIntegrations();
  }, [tab, loadUsers, loadFinanceAndAudit, loadRisk, loadIntegrations, userQuery]);

  if (!state.user.signedIn || !state.user.isAdmin) {
    return (
      <div className="mx-auto max-w-lg rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-8 text-center">
        <Shield className="mx-auto h-7 w-7 text-[var(--muted)]" />
        <h1 className="heading-tight mt-3 text-xl text-[var(--text)]">Admin access required</h1>
        <p className="mt-1.5 text-sm text-[var(--muted)]">
          Exchange lifecycle, KYC review, RBAC, two-admin determinations, risk limits, and connectors
          are restricted to administrators.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <button
            type="button"
            onClick={onSwitchToAdmin}
            className="h-10 rounded-[8px] bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)] hover:bg-[var(--primary-hover)]"
          >
            Switch to Admin account (play demo)
          </button>
          {onOpenAdminAuth && (
            <button
              type="button"
              onClick={onOpenAdminAuth}
              className="h-10 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-4 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
            >
              Admin TOTP sign-in
            </button>
          )}
        </div>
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
      return false;
    }
    onNotify(successMsg);
    await loadAll();
    if (refreshGov && selectedMarketId !== null) await loadGovernance(selectedMarketId);
    if (tab === 'users') await loadUsers(userQuery);
    if (tab === 'finance') await loadFinanceAndAudit();
    if (tab === 'risk') await loadRisk();
    if (tab === 'integrations') await loadIntegrations();
    return true;
  };

  const downloadLedgerCsv = () => {
    if (!finance) return;
    const header = ['id', 'created_iso', 'account', 'user_name', 'kind', 'amount_rwf', 'ref'];
    const lines = [
      header.join(','),
      ...finance.ledger.map((row) =>
        [
          row.id,
          new Date(row.created * 1000).toISOString(),
          row.account,
          row.user_name ?? '',
          row.kind,
          row.amount,
          row.ref ?? '',
        ]
          .map(csvCell)
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'isoko-ledger.csv';
    a.click();
    URL.revokeObjectURL(url);
    onNotify('Exported isoko-ledger.csv');
  };

  const overviewPending =
    (dashboard?.pending_tasks.kyc ?? overview?.kyc.length ?? 0) +
    (overview?.pending_payments ?? 0);
  const govPending =
    (dashboard?.pending_tasks.closed_markets ?? 0) +
    (dashboard?.pending_tasks.open_disputes ?? 0) +
    (dashboard?.pending_tasks.adjustments ?? 0);
  const isHalted = Boolean(settings?.emergency_stop || risk?.emergency_stop);

  const tabs: Array<{ id: OpsTab; label: string; count?: number }> = [
    { id: 'overview', label: 'Overview & KYC', count: overviewPending },
    { id: 'markets', label: 'Markets & Lifecycle', count: markets.length },
    { id: 'governance', label: 'Determinations & Disputes', count: govPending },
    { id: 'users', label: 'Users & RBAC' },
    { id: 'finance', label: 'Finance & Audit' },
    { id: 'risk', label: 'Risk & Liquidity' },
    { id: 'integrations', label: 'Integrations & 2FA' },
  ];

  const filteredMarkets = markets.filter((m) => {
    const matchStatus = marketStatusFilter === 'all' || m.status === marketStatusFilter;
    const q = marketQuery.trim().toLowerCase();
    const matchQuery =
      !q || m.title.toLowerCase().includes(q) || m.category.toLowerCase().includes(q);
    return matchStatus && matchQuery;
  });

  const filteredLedger = (finance?.ledger ?? []).filter((row) => {
    const q = ledgerQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      (row.user_name ?? '').toLowerCase().includes(q) ||
      row.account.toLowerCase().includes(q) ||
      row.kind.toLowerCase().includes(q) ||
      (row.ref ?? '').toLowerCase().includes(q)
    );
  });

  const selectedMarket = markets.find((m) => m.id === selectedMarketId) ?? null;

  const copyText = (value: string, label: string) => {
    try {
      void navigator.clipboard?.writeText(value);
      setCopiedToken(true);
      onNotify(`${label} copied to clipboard.`);
      window.setTimeout(() => setCopiedToken(false), 1800);
    } catch {
      onNotify(`Copy manually: ${value}`);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="space-y-5 pb-24 lg:pb-12"
    >
      {/* Header & Unified Admin Section Switcher */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h1 className="heading-tight text-2xl text-[var(--text)] sm:text-[30px]">
              Exchange operations
            </h1>
            {isHalted && (
              <span className="rounded-[6px] bg-[var(--no-bg)] px-2 py-0.5 text-[11px] font-extrabold uppercase text-[var(--no-text)] whitespace-nowrap">
                Trading halted
              </span>
            )}
          </div>
          <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm text-[var(--muted)]">
            <span>Play-money mode</span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-[var(--text)]">
              {services.core.kind === 'backend' ? 'Live FastAPI backend' : 'Simulated mock API'}
            </span>
            {adminMe && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-bold uppercase text-[var(--primary)]">{adminMe.role}</span>
              </>
            )}
          </p>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <div className="inline-flex rounded-[8px] border border-[var(--line)] bg-[var(--field)] p-0.5">
            <button
              type="button"
              className="h-8 rounded-[6px] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] shadow-xs whitespace-nowrap"
            >
              Exchange Ops
            </button>
            <button
              type="button"
              onClick={onOpenSuggestionsAdmin}
              className="h-8 rounded-[6px] px-3 text-xs font-bold text-[var(--muted)] transition-colors hover:text-[var(--text)] whitespace-nowrap"
            >
              Suggestion Queue
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              void loadAll();
              if (tab === 'users') void loadUsers(userQuery);
              if (tab === 'finance') void loadFinanceAndAudit();
              if (tab === 'risk') void loadRisk();
              if (tab === 'integrations') void loadIntegrations();
            }}
            disabled={loading}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)] disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Clean Underline Sub-tabs */}
      <div className="no-scrollbar flex gap-5 overflow-x-auto border-b border-[var(--line)]">
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`relative flex shrink-0 items-center gap-1.5 whitespace-nowrap pb-3 pt-1 text-xs font-bold transition-colors ${
                active
                  ? 'text-[var(--text)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <span>{t.label}</span>
              {typeof t.count === 'number' && t.count > 0 && (
                <span
                  className={`tabular-nums text-[11px] font-extrabold ${
                    t.id === 'governance' || t.id === 'overview'
                      ? 'text-[var(--primary)]'
                      : 'text-[var(--muted)]'
                  }`}
                >
                  {t.count}
                </span>
              )}
              {active && (
                <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--primary)]" />
              )}
            </button>
          );
        })}
      </div>

      {/* 1. OVERVIEW & KYC */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {dashboard && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
                <div className="text-xs font-medium text-[var(--muted)]">Active users</div>
                <div className="mt-1 text-xl font-extrabold tabular-nums text-[var(--text)]">
                  {formatNumber(dashboard.active_users, locale)}
                </div>
              </div>
              <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
                <div className="text-xs font-medium text-[var(--muted)]">Contract volume</div>
                <div className="mt-1 text-xl font-extrabold tabular-nums text-[var(--text)]">
                  {formatNumber(dashboard.volume, locale)}
                </div>
              </div>
              <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
                <div className="text-xs font-medium text-[var(--muted)]">Open interest</div>
                <div className="mt-1 text-xl font-extrabold tabular-nums text-[var(--text)]">
                  {formatNumber(dashboard.open_interest, locale)}
                </div>
              </div>
              <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
                <div className="text-xs font-medium text-[var(--muted)]">Bot P/L</div>
                <div className="mt-1 text-xl font-extrabold tabular-nums text-[var(--primary)]">
                  {formatMoney(dashboard.bot_profit_loss, locale)}
                </div>
              </div>
              <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
                <div className="text-xs font-medium text-[var(--muted)]">Ledger invariant</div>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  <span
                    className={`rounded-[6px] px-2 py-0.5 text-[11px] font-extrabold ${
                      dashboard.ledger.zero_sum
                        ? 'bg-[var(--primary)]/15 text-[var(--primary)]'
                        : 'bg-[var(--no-bg)] text-[var(--no-text)]'
                    }`}
                  >
                    {dashboard.ledger.zero_sum ? 'Zero-sum OK' : 'Mismatch'}
                  </span>
                  <span
                    className={`rounded-[6px] px-2 py-0.5 text-[11px] font-extrabold ${
                      dashboard.ledger.balances_match
                        ? 'bg-[var(--primary)]/15 text-[var(--primary)]'
                        : 'bg-[var(--no-bg)] text-[var(--no-text)]'
                    }`}
                  >
                    {dashboard.ledger.balances_match ? 'Balances match' : 'Drift'}
                  </span>
                </div>
              </div>
            </div>
          )}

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

      {/* 2. MARKETS & LIFECYCLE */}
      {tab === 'markets' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
          <section className="min-w-0 overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
            <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-[var(--line)] px-4 py-3">
              <h2 className="text-sm font-extrabold text-[var(--text)] whitespace-nowrap">
                Markets ({filteredMarkets.length}
                {filteredMarkets.length !== markets.length ? ` / ${markets.length}` : ''})
              </h2>
              <div className="flex min-w-0 flex-1 items-center justify-end gap-2">
                <div className="relative min-w-[140px] max-w-[240px] flex-1">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
                  <input
                    type="search"
                    value={marketQuery}
                    onChange={(e) => setMarketQuery(e.target.value)}
                    placeholder="Filter title or category..."
                    className="h-8 w-full rounded-[7px] bg-[var(--field)] pl-8 pr-2.5 text-xs text-[var(--text)] focus:outline-none"
                  />
                </div>
                <select
                  value={marketStatusFilter}
                  onChange={(e) => setMarketStatusFilter(e.target.value)}
                  className="h-8 shrink-0 rounded-[7px] border border-[var(--line)] bg-[var(--surface)] px-2 text-xs font-bold text-[var(--text)]"
                >
                  <option value="all">All statuses</option>
                  <option value="draft">Draft</option>
                  <option value="scheduled">Scheduled</option>
                  <option value="open">Open</option>
                  <option value="paused">Paused</option>
                  <option value="closed">Closed</option>
                  <option value="determined">Determined</option>
                  <option value="disputed">Disputed</option>
                  <option value="settled">Settled</option>
                </select>
              </div>
            </div>
            <div className="max-h-[620px] divide-y divide-[var(--line)] overflow-y-auto">
              {filteredMarkets.length === 0 && (
                <div className="px-5 py-10 text-center text-xs text-[var(--muted)]">
                  No markets match the current filter.
                </div>
              )}
              {filteredMarkets.map((m) => (
                <div key={m.id} className="space-y-2.5 px-4 py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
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
                      <div className="mt-0.5 text-[11px] text-[var(--muted)] tabular-nums">
                        {m.category} · Closes {formatKigaliDate(m.closes_at * 1000, locale)} · #{m.id}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-[6px] border border-[var(--line)] bg-[var(--field)] px-2 py-0.5 text-[10px] font-extrabold uppercase text-[var(--text)] whitespace-nowrap">
                      {m.status}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedMarketId(m.id);
                        setTab('governance');
                      }}
                      className="inline-flex h-7 items-center gap-1 rounded-[6px] border border-[var(--line)] px-2.5 text-[11px] font-bold hover:bg-[var(--field)] whitespace-nowrap"
                    >
                      <Gavel className="h-3 w-3" />
                      Inspect
                    </button>
                    {(m.status === 'draft' || m.status === 'scheduled') && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingMarketId(editingMarketId === m.id ? null : m.id);
                          setEditCategory(m.category);
                          setEditTitle(m.title);
                          setEditRules(m.rules);
                          setEditSource(m.source);
                          setEditCloseDate(
                            new Date(m.closes_at * 1000).toISOString().slice(0, 10)
                          );
                        }}
                        className="inline-flex h-7 items-center gap-1 rounded-[6px] border border-[var(--line)] px-2.5 text-[11px] font-bold hover:bg-[var(--field)]"
                      >
                        <Edit3 className="h-3 w-3" />
                        Edit
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(
                          () =>
                            services.core.adminCloneMarket(
                              m.id,
                              Date.now() + 60_000,
                              Date.now() + 30 * 86400_000
                            ),
                          `Cloned "${m.title}" as draft.`
                        )
                      }
                      className="inline-flex h-7 items-center gap-1 rounded-[6px] border border-[var(--line)] px-2.5 text-[11px] font-bold hover:bg-[var(--field)]"
                    >
                      <Copy className="h-3 w-3" />
                      Clone
                    </button>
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

                  {editingMarketId === m.id && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        void runAction(
                          () =>
                            services.core.adminEditMarket(m.id, {
                              category: editCategory,
                              title: editTitle.trim(),
                              rules: editRules.trim(),
                              source: editSource.trim() || 'Official publication',
                              closesAtMs: new Date(`${editCloseDate}T21:59:59Z`).getTime(),
                            }),
                          'Draft market updated.'
                        ).then((ok) => {
                          if (ok) setEditingMarketId(null);
                        });
                      }}
                      className="mt-2 space-y-2 rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] p-3"
                    >
                      <input
                        type="text"
                        required
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2.5 text-xs text-[var(--text)]"
                      />
                      <textarea
                        rows={2}
                        required
                        value={editRules}
                        onChange={(e) => setEditRules(e.target.value)}
                        className="w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] p-2.5 text-xs text-[var(--text)]"
                      />
                      <div className="flex flex-wrap gap-2">
                        <input
                          type="text"
                          value={editSource}
                          onChange={(e) => setEditSource(e.target.value)}
                          className="h-9 flex-1 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2.5 text-xs text-[var(--text)]"
                        />
                        <input
                          type="date"
                          value={editCloseDate}
                          onChange={(e) => setEditCloseDate(e.target.value)}
                          className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2.5 text-xs text-[var(--text)]"
                        />
                        <button
                          type="button"
                          onClick={() => setEditingMarketId(null)}
                          className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)] whitespace-nowrap"
                        >
                          Cancel
                        </button>
                        <button
                          type="submit"
                          className="h-9 rounded-[8px] bg-[var(--primary)] px-3 text-xs font-bold text-[var(--on-primary)] whitespace-nowrap"
                        >
                          Save
                        </button>
                      </div>
                    </form>
                  )}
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
                ).then((ok) => {
                  if (ok) {
                    setNewTitle('');
                    setNewRules('');
                    setNewSource('');
                  }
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

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction(
                  () => services.core.adminImportMarkets(csvText),
                  'Imported draft markets from CSV.'
                );
              }}
              className="space-y-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5"
            >
              <div className="flex items-center gap-2 text-sm font-extrabold text-[var(--text)]">
                <FileSpreadsheet className="h-4 w-4 text-[var(--primary)]" />
                Bulk CSV import (drafts)
              </div>
              <textarea
                rows={4}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                className="w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] p-2.5 font-mono text-[11px] text-[var(--text)]"
              />
              <button
                type="submit"
                className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
              >
                Import CSV rows
              </button>
            </form>
          </section>
        </div>
      )}

      {/* 3. DETERMINATIONS & DISPUTES */}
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
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface-subtle)] px-4 py-3 text-xs">
                <div className="min-w-0">
                  <div className="truncate font-extrabold text-[var(--text)]">
                    {selectedMarket.title}
                  </div>
                  <div className="mt-0.5 text-[var(--muted)] tabular-nums">
                    {selectedMarket.category} · Source: {selectedMarket.source} · Closes{' '}
                    {formatKigaliDate(selectedMarket.closes_at * 1000, locale)}
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <span className="font-semibold text-[var(--muted)]">
                    2-admin sign-off required
                  </span>
                  <span className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-2 py-0.5 text-[10px] font-extrabold uppercase text-[var(--text)]">
                    {selectedMarket.status}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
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
                    ).then((ok) => {
                      if (ok) {
                        setDetObserved('');
                        setDetEvidence('');
                      }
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
                    ).then((ok) => {
                      if (ok) setClarificationText('');
                    });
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
                      <div className="space-y-2 border-t border-[var(--line)] pt-3">
                        <input
                          type="text"
                          value={govDecisionReason}
                          onChange={(e) => setGovDecisionReason(e.target.value)}
                          placeholder="Optional review note / rejection reason..."
                          className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs text-[var(--text)]"
                        />
                        <div className="flex flex-wrap gap-2">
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
                            className="h-8 rounded-[8px] bg-[var(--primary)] px-3 text-xs font-bold text-[var(--on-primary)] whitespace-nowrap"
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
                                    govDecisionReason.trim() || 'Needs stronger official evidence.'
                                  ),
                                'Determination rejected.',
                                true
                              ).then((ok) => {
                                if (ok) setGovDecisionReason('');
                              })
                            }
                            className="h-8 rounded-[8px] border border-[var(--line)] px-3 text-xs font-bold text-[var(--no-text)] hover:bg-[var(--no-bg)] whitespace-nowrap"
                          >
                            Reject
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {!governance?.determination && (!governance || governance.disputes.length === 0) && (
                  <div className="rounded-[12px] border border-dashed border-[var(--line)] bg-[var(--surface-subtle)] p-6 text-center text-xs text-[var(--muted)]">
                    No active determination or open disputes for this market yet. Submit a proposal on the left when the market closes.
                  </div>
                )}

                {governance && governance.disputes.length > 0 && (
                  <div className="space-y-2 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
                    <div className="flex items-center gap-2 text-xs font-extrabold uppercase text-[var(--muted)]">
                      <ShieldAlert className="h-4 w-4 text-[var(--no-text)]" />
                      Disputes ({governance.disputes.length})
                    </div>
                    <input
                      type="text"
                      value={govDecisionReason}
                      onChange={(e) => setGovDecisionReason(e.target.value)}
                      placeholder="Decision rationale (applies to dismiss / uphold)..."
                      className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs text-[var(--text)]"
                    />
                    {governance.disputes.map((d) => (
                      <div
                        key={d.id}
                        className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-2"
                      >
                        <div className="min-w-0 text-xs text-[var(--text)]">
                          <span className="font-bold">[{d.status}]</span> {d.reason}
                        </div>
                        {d.status === 'open' && (
                          <div className="flex shrink-0 gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                void runAction(
                                  () =>
                                    services.core.adminDecideDispute(
                                      selectedMarket.id,
                                      d.id,
                                      'dismiss',
                                      govDecisionReason.trim() || 'Evidence verified.'
                                    ),
                                  'Dispute dismissed.',
                                  true
                                ).then((ok) => {
                                  if (ok) setGovDecisionReason('');
                                })
                              }
                              className="h-7 rounded-[6px] border border-[var(--line)] px-2.5 text-[11px] font-bold hover:bg-[var(--field)] whitespace-nowrap"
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
                                      govDecisionReason.trim() || 'Requires revised determination.'
                                    ),
                                  'Dispute upheld; market returned to closed.',
                                  true
                                ).then((ok) => {
                                  if (ok) setGovDecisionReason('');
                                })
                              }
                              className="h-7 rounded-[6px] bg-[var(--no-solid)] px-2.5 text-[11px] font-bold text-white hover:bg-[var(--no-solid-hover)] whitespace-nowrap"
                            >
                              Uphold
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {governance && governance.adjustments.length > 0 && (
                  <div className="space-y-2 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
                    <div className="text-xs font-extrabold uppercase text-[var(--muted)]">
                      Pending adjustments ({governance.adjustments.length})
                    </div>
                    {governance.adjustments.map((adj) => (
                      <div
                        key={adj.id}
                        className="flex items-center justify-between gap-2 border-t border-[var(--line)] pt-2 text-xs"
                      >
                        <span>
                          User #{adj.user_id} ·{' '}
                          <strong className="tabular-nums">
                            {formatMoney(adj.amount, locale)}
                          </strong>{' '}
                          · {adj.reason} ({adj.status})
                        </span>
                        {adj.status === 'proposed' && (
                          <button
                            type="button"
                            onClick={() =>
                              void runAction(
                                () => services.core.adminApproveAdjustment(selectedMarket.id, adj.id),
                                'Adjustment approved.',
                                true
                              )
                            }
                            className="h-7 rounded-[6px] bg-[var(--primary)] px-2.5 text-[11px] font-bold text-[var(--on-primary)]"
                          >
                            Approve (2nd)
                          </button>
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
                    ).then((ok) => {
                      if (ok) setAdjReason('');
                    });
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
            </>
          )}
        </div>
      )}

      {/* 4. USERS & RBAC */}
      {tab === 'users' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.1fr_1fr]">
          <section className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
            <div className="flex items-center gap-2 border-b border-[var(--line)] px-4 py-3">
              <Users className="h-4 w-4 text-[var(--muted)]" />
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
                <input
                  type="search"
                  value={userQuery}
                  onChange={(e) => setUserQuery(e.target.value)}
                  placeholder="Search user name or phone..."
                  className="h-9 w-full rounded-[8px] bg-[var(--field)] pl-8 pr-3 text-xs text-[var(--text)] focus:outline-none"
                />
              </div>
            </div>
            <div className="max-h-[520px] divide-y divide-[var(--line)] overflow-y-auto">
              {users.map((u) => (
                <button
                  key={u.id}
                  type="button"
                  onClick={() => {
                    setUserLimitInput(String(u.deposit_limit));
                    setUserRoleInput(u.admin_role);
                    void services.core.adminGetUser(u.id).then((res) => {
                      if (res.ok && res.data) setSelectedUser(res.data);
                    });
                  }}
                  className={`flex w-full items-center justify-between px-4 py-3 text-left transition-colors hover:bg-[var(--field)]/60 ${
                    selectedUser?.user.id === u.id ? 'bg-[var(--field)]' : ''
                  }`}
                >
                  <div>
                    <div className="text-sm font-bold text-[var(--text)]">
                      {u.name}{' '}
                      {Boolean(u.is_admin) && (
                        <span className="ml-1 rounded bg-[var(--primary)]/15 px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-[var(--primary)]">
                          {u.admin_role}
                        </span>
                      )}
                    </div>
                    <div className="text-xs tabular-nums text-[var(--muted)]">
                      {u.phone} · KYC: {u.kyc_status}
                    </div>
                  </div>
                  <div className="text-right text-xs font-extrabold tabular-nums text-[var(--text)]">
                    {formatMoney(u.balance, locale)}
                  </div>
                </button>
              ))}
              {users.length === 0 && (
                <div className="px-4 py-8 text-center text-xs text-[var(--muted)]">
                  No matching accounts.
                </div>
              )}
            </div>
          </section>

          <section className="space-y-4">
            {selectedUser ? (
              <div className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
                <div className="flex items-start justify-between">
                  <div>
                    <h2 className="text-base font-extrabold text-[var(--text)]">
                      {selectedUser.user.name}
                    </h2>
                    <div className="text-xs tabular-nums text-[var(--muted)]">
                      User #{selectedUser.user.id} · {selectedUser.user.phone} · KYC{' '}
                      {selectedUser.user.kyc_status}
                    </div>
                  </div>
                  <span className="rounded-[6px] border border-[var(--line)] bg-[var(--field)] px-2 py-0.5 text-[11px] font-extrabold uppercase">
                    {selectedUser.user.admin_role}
                  </span>
                </div>

                <div className="space-y-2 border-t border-[var(--line)] pt-3">
                  <label className="block text-[11px] font-bold text-[var(--muted)]">
                    Audit note (required for compliance actions)
                    <input
                      type="text"
                      value={userActionReason}
                      onChange={(e) => setUserActionReason(e.target.value)}
                      className="mt-1 h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs text-[var(--text)]"
                    />
                  </label>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
                    <input
                      type="number"
                      min={100}
                      value={userLimitInput}
                      onChange={(e) => setUserLimitInput(e.target.value)}
                      className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(
                          () =>
                            services.core.adminSetUserLimit(
                              selectedUser.user.id,
                              Number(userLimitInput),
                              userActionReason
                            ),
                          'User deposit limit updated.'
                        )
                      }
                      className="h-9 rounded-[8px] bg-[var(--primary)] px-3 text-xs font-bold text-[var(--on-primary)]"
                    >
                      Set limit
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
                    <input
                      type="number"
                      min={0}
                      max={3650}
                      value={userSuspendDays}
                      onChange={(e) => setUserSuspendDays(e.target.value)}
                      placeholder="Days (0 to unsuspend)"
                      className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs tabular-nums"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(
                          () =>
                            services.core.adminSuspendUser(
                              selectedUser.user.id,
                              Number(userSuspendDays),
                              userActionReason
                            ),
                          Number(userSuspendDays) === 0
                            ? 'Suspension lifted.'
                            : `Suspended for ${userSuspendDays} days.`
                        )
                      }
                      className="h-9 rounded-[8px] border border-[var(--line)] px-3 text-xs font-bold text-[var(--no-text)] hover:bg-[var(--field)]"
                    >
                      Suspend / Lift
                    </button>
                  </div>

                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_auto]">
                    <select
                      value={userRoleInput}
                      onChange={(e) => setUserRoleInput(e.target.value as AdminRole)}
                      className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2.5 text-xs font-bold text-[var(--text)]"
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() =>
                        void runAction(
                          () =>
                            services.core.adminAssignRole(
                              selectedUser.user.id,
                              userRoleInput,
                              userActionReason
                            ),
                          `Assigned role ${userRoleInput}.`
                        )
                      }
                      className="h-9 rounded-[8px] border border-[var(--line)] px-3 text-xs font-bold hover:bg-[var(--field)]"
                    >
                      Assign RBAC role
                    </button>
                  </div>
                </div>

                <div className="space-y-3 border-t border-[var(--line)] pt-3 text-xs">
                  <div className="grid grid-cols-3 gap-2">
                    <div className="rounded-[8px] bg-[var(--surface-subtle)] p-2.5">
                      <div className="text-[10px] font-bold uppercase text-[var(--muted)]">Positions</div>
                      <div className="mt-0.5 text-sm font-extrabold tabular-nums text-[var(--text)]">
                        {selectedUser.positions.length}
                      </div>
                    </div>
                    <div className="rounded-[8px] bg-[var(--surface-subtle)] p-2.5">
                      <div className="text-[10px] font-bold uppercase text-[var(--muted)]">Open orders</div>
                      <div className="mt-0.5 text-sm font-extrabold tabular-nums text-[var(--text)]">
                        {selectedUser.orders.length}
                      </div>
                    </div>
                    <div className="rounded-[8px] bg-[var(--surface-subtle)] p-2.5">
                      <div className="text-[10px] font-bold uppercase text-[var(--muted)]">Ledger rows</div>
                      <div className="mt-0.5 text-sm font-extrabold tabular-nums text-[var(--text)]">
                        {selectedUser.ledger.length}
                      </div>
                    </div>
                  </div>
                  {selectedUser.positions.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-bold uppercase text-[var(--muted)]">
                        Active positions
                      </div>
                      <div className="divide-y divide-[var(--line)]/60 rounded-[8px] border border-[var(--line)]">
                        {selectedUser.positions.slice(0, 5).map((p, idx) => (
                          <div
                            key={`${p.market_id}-${idx}`}
                            className="flex items-center justify-between gap-2 px-3 py-2 text-[11px]"
                          >
                            <span className="truncate font-semibold text-[var(--text)]">
                              {p.title || `Market #${p.market_id}`}
                            </span>
                            <span className="shrink-0 tabular-nums text-[var(--muted)]">
                              <span className="font-bold text-[var(--yes)]">Y {p.yes}</span> ·{' '}
                              <span className="font-bold text-[var(--no)]">N {p.no}</span>
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                  {selectedUser.ledger.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[11px] font-bold uppercase text-[var(--muted)]">
                        Recent ledger
                      </div>
                      <div className="divide-y divide-[var(--line)]/60 rounded-[8px] border border-[var(--line)]">
                        {selectedUser.ledger.slice(0, 5).map((l) => (
                          <div
                            key={l.id}
                            className="flex items-center justify-between gap-2 px-3 py-2 text-[11px]"
                          >
                            <span className="truncate uppercase text-[var(--muted)]">
                              {l.kind} · {formatKigaliDate(l.created * 1000, locale)}
                            </span>
                            <span
                              className={`shrink-0 font-bold tabular-nums ${
                                l.amount >= 0 ? 'text-[var(--primary)]' : 'text-[var(--text)]'
                              }`}
                            >
                              {l.amount > 0 ? '+' : ''}
                              {formatMoney(l.amount, locale)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-8 text-center text-xs text-[var(--muted)]">
                Select any account on the left to inspect balances, limits, or RBAC roles.
              </div>
            )}
          </section>
        </div>
      )}

      {/* 5. FINANCE & AUDIT */}
      {tab === 'finance' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-3">
              {finance?.accounts.map((acc) => (
                <div
                  key={acc.name}
                  className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-4 py-3"
                >
                  <div className="text-[11px] font-bold uppercase text-[var(--muted)]">
                    {acc.name}
                  </div>
                  <div className="mt-0.5 text-lg font-extrabold tabular-nums text-[var(--text)]">
                    {formatMoney(acc.balance, locale)}
                  </div>
                </div>
              ))}
            </div>
            <button
              type="button"
              onClick={downloadLedgerCsv}
              className="inline-flex h-9 items-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-3.5 text-xs font-extrabold text-[var(--on-primary)] hover:bg-[var(--primary-hover)]"
            >
              <Download className="h-3.5 w-3.5" />
              Export ledger CSV
            </button>
          </div>

          <section className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-3">
              <div className="text-sm font-extrabold text-[var(--text)]">
                Ledger entries ({filteredLedger.length})
              </div>
              <div className="relative min-w-[180px] max-w-[260px] flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
                <input
                  type="search"
                  value={ledgerQuery}
                  onChange={(e) => setLedgerQuery(e.target.value)}
                  placeholder="Filter account, kind, ref..."
                  className="h-8 w-full rounded-[7px] bg-[var(--field)] pl-8 pr-2.5 text-xs text-[var(--text)] focus:outline-none"
                />
              </div>
            </div>
            <div className="max-h-[340px] overflow-x-auto overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-[var(--line)] bg-[var(--surface-subtle)] text-[11px] text-[var(--muted)]">
                  <tr>
                    <th className="px-4 py-2 whitespace-nowrap">Account</th>
                    <th className="px-4 py-2 whitespace-nowrap">Kind</th>
                    <th className="px-4 py-2 text-right whitespace-nowrap">Amount</th>
                    <th className="px-4 py-2 whitespace-nowrap">Reference</th>
                    <th className="px-4 py-2 whitespace-nowrap">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {filteredLedger.map((row) => (
                    <tr key={row.id}>
                      <td className="px-4 py-2 font-bold whitespace-nowrap">{row.user_name ?? row.account}</td>
                      <td className="px-4 py-2 uppercase whitespace-nowrap">{row.kind}</td>
                      <td
                        className={`px-4 py-2 text-right font-bold tabular-nums whitespace-nowrap ${
                          row.amount >= 0 ? 'text-[var(--primary)]' : 'text-[var(--text)]'
                        }`}
                      >
                        {row.amount > 0 ? '+' : ''}
                        {formatMoney(row.amount, locale)}
                      </td>
                      <td className="px-4 py-2 font-mono text-[11px] text-[var(--muted)] whitespace-nowrap">
                        {row.ref ?? '—'}
                      </td>
                      <td className="px-4 py-2 tabular-nums text-[var(--muted)] whitespace-nowrap">
                        {formatKigaliDate(row.created * 1000, locale)}
                      </td>
                    </tr>
                  ))}
                  {filteredLedger.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-xs text-[var(--muted)]">
                        No ledger entries match this filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
            <div className="border-b border-[var(--line)] px-4 py-3 text-sm font-extrabold text-[var(--text)]">
              Payments log ({finance?.payments.length ?? 0})
            </div>
            <div className="max-h-[260px] overflow-x-auto overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 z-10 border-b border-[var(--line)] bg-[var(--surface-subtle)] text-[11px] text-[var(--muted)]">
                  <tr>
                    <th className="px-4 py-2 whitespace-nowrap">ID</th>
                    <th className="px-4 py-2 whitespace-nowrap">User</th>
                    <th className="px-4 py-2 whitespace-nowrap">Direction</th>
                    <th className="px-4 py-2 whitespace-nowrap">Reference</th>
                    <th className="px-4 py-2 whitespace-nowrap">Status</th>
                    <th className="px-4 py-2 text-right whitespace-nowrap">Amount</th>
                    <th className="px-4 py-2 whitespace-nowrap">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {finance?.payments.map((p) => (
                    <tr key={p.id}>
                      <td className="px-4 py-2 font-mono text-[11px] text-[var(--muted)] whitespace-nowrap">
                        #{p.id}
                      </td>
                      <td className="px-4 py-2 font-bold whitespace-nowrap">
                        {p.user_name ?? `User #${p.user_id}`}
                      </td>
                      <td className="px-4 py-2 uppercase whitespace-nowrap">{p.direction}</td>
                      <td className="px-4 py-2 font-mono text-[11px] text-[var(--muted)] whitespace-nowrap">
                        {p.reference ?? '—'}
                      </td>
                      <td className="px-4 py-2 uppercase whitespace-nowrap">
                        <span
                          className={`font-bold ${
                            p.status === 'failed'
                              ? 'text-[var(--no-text)]'
                              : p.status === 'succeeded' || p.status === 'completed'
                                ? 'text-[var(--primary)]'
                                : 'text-[var(--muted)]'
                          }`}
                        >
                          {p.status}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-right font-bold tabular-nums whitespace-nowrap">
                        {formatMoney(p.amount, locale)}
                      </td>
                      <td className="px-4 py-2 tabular-nums text-[var(--muted)] whitespace-nowrap">
                        {formatKigaliDate(p.created * 1000, locale)}
                      </td>
                    </tr>
                  ))}
                  {(!finance || finance.payments.length === 0) && (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-xs text-[var(--muted)]">
                        No payment records yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
              <div className="border-b border-[var(--line)] px-5 py-3 text-sm font-extrabold text-[var(--text)]">
                Admin audit trail (append-only)
              </div>
              <div className="max-h-[300px] divide-y divide-[var(--line)] overflow-y-auto">
                {audit?.admin.map((a) => (
                  <div key={a.id} className="px-5 py-3 text-xs">
                    <div className="flex justify-between font-bold text-[var(--text)]">
                      <span>{a.action}</span>
                      <span className="tabular-nums text-[var(--muted)]">
                        {formatKigaliTime(a.created * 1000)}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--muted)]">
                      {a.actor_name ?? `Admin #${a.actor_id}`} · {a.target_type} · {a.details}
                    </div>
                  </div>
                ))}
                {(!audit || audit.admin.length === 0) && (
                  <div className="px-5 py-6 text-center text-xs text-[var(--muted)]">
                    No admin audit entries yet.
                  </div>
                )}
              </div>
            </section>

            <section className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
              <div className="border-b border-[var(--line)] px-5 py-3 text-sm font-extrabold text-[var(--text)]">
                Market audit trail (append-only)
              </div>
              <div className="max-h-[300px] divide-y divide-[var(--line)] overflow-y-auto">
                {audit?.market.map((m) => (
                  <div key={m.id} className="px-5 py-3 text-xs">
                    <div className="flex justify-between font-bold text-[var(--text)]">
                      <span>
                        #{m.market_id} · {m.action}
                      </span>
                      <span className="tabular-nums text-[var(--muted)]">
                        {formatKigaliTime(m.created * 1000)}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--muted)]">
                      {m.from_status ?? '—'} → {m.to_status ?? '—'} · {m.actor_name ?? 'System'}
                    </div>
                  </div>
                ))}
                {(!audit || audit.market.length === 0) && (
                  <div className="px-5 py-6 text-center text-xs text-[var(--muted)]">
                    No market audit entries yet.
                  </div>
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* 6. RISK & LIQUIDITY */}
      {tab === 'risk' && (
        <div className="space-y-6">
          {/* Emergency Trading Stop */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
            <div className="flex items-center gap-3">
              <AlertOctagon
                className={`h-5 w-5 ${
                  risk?.emergency_stop ? 'text-[var(--no-text)]' : 'text-[var(--primary)]'
                }`}
              />
              <div>
                <div className="text-sm font-extrabold text-[var(--text)]">
                  Global emergency trading stop · {risk?.emergency_stop ? 'HALTED' : 'NORMAL'}
                </div>
                <div className="text-xs text-[var(--muted)]">
                  Halts all new orders and quick bets immediately while preserving positions.
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={stopReason}
                onChange={(e) => setStopReason(e.target.value)}
                placeholder="Reason"
                className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs text-[var(--text)]"
              />
              <button
                type="button"
                onClick={() =>
                  void runAction(
                    () =>
                      services.core.adminSetEmergencyStop(
                        !(risk?.emergency_stop ?? false),
                        stopReason
                      ),
                    risk?.emergency_stop
                      ? 'Emergency stop lifted.'
                      : 'Emergency stop enabled: trading halted.'
                  )
                }
                className={`h-9 rounded-[8px] px-4 text-xs font-extrabold transition-colors whitespace-nowrap ${
                  risk?.emergency_stop
                    ? 'bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)]'
                    : 'bg-[var(--no-solid)] text-white hover:bg-[var(--no-solid-hover)]'
                }`}
              >
                {risk?.emergency_stop ? 'Resume trading' : 'Emergency stop'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.2fr_1fr]">
            {/* Suspicious trades */}
            <section className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
              <div className="border-b border-[var(--line)] px-5 py-3.5 text-sm font-extrabold text-[var(--text)]">
                Recent trades & surveillance alerts
              </div>
              <div className="max-h-[340px] divide-y divide-[var(--line)] overflow-y-auto">
                {risk?.trades.map((t) => {
                  const flags: string[] = [];
                  if (t.qty >= 100) flags.push('large');
                  if (t.previous_price !== null && Math.abs(t.yes_price - t.previous_price) >= 15) {
                    flags.push('price jump');
                  }
                  if (t.taker_user === t.maker_user) flags.push('self-trade');
                  if (t.closes_at - t.created <= 3600) flags.push('near close');
                  return (
                    <div key={t.id} className="space-y-1 px-5 py-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-[var(--text)]">{t.title}</span>
                        <span className="font-extrabold tabular-nums">
                          {t.qty} @ {t.yes_price} RWF
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--muted)]">
                        <span>
                          {t.taker_name} ↔ {t.maker_name}
                        </span>
                        {flags.map((f) => (
                          <span
                            key={f}
                            className="rounded bg-[var(--no-bg)] px-1.5 py-0.5 font-bold uppercase text-[var(--no-text)]"
                          >
                            {f}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}
                {(!risk || risk.trades.length === 0) && (
                  <div className="px-5 py-6 text-center text-xs text-[var(--muted)]">
                    No trades recorded.
                  </div>
                )}
              </div>
            </section>

            {/* Position limits override */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction(
                  () =>
                    services.core.adminSetRiskLimit({
                      userId: Number(riskUserId),
                      marketId: Number(riskMarketId),
                      positionLimit: Number(riskPosLimit),
                      reason: riskLimitReason,
                    }),
                  'Position limit saved.'
                );
              }}
              className="space-y-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5"
            >
              <div className="text-sm font-extrabold text-[var(--text)]">
                Per-market position limit
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs">
                <label className="space-y-1">
                  <span className="font-bold text-[var(--muted)]">User ID</span>
                  <input
                    type="number"
                    min={1}
                    value={riskUserId}
                    onChange={(e) => setRiskUserId(e.target.value)}
                    className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2.5 tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-[var(--muted)]">Market ID</span>
                  <input
                    type="number"
                    min={1}
                    value={riskMarketId}
                    onChange={(e) => setRiskMarketId(e.target.value)}
                    className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2.5 tabular-nums"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-[var(--muted)]">Max qty</span>
                  <input
                    type="number"
                    min={1}
                    value={riskPosLimit}
                    onChange={(e) => setRiskPosLimit(e.target.value)}
                    className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2.5 tabular-nums"
                  />
                </label>
              </div>
              <input
                type="text"
                required
                value={riskLimitReason}
                onChange={(e) => setRiskLimitReason(e.target.value)}
                placeholder="Reason"
                className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs"
              />
              <button
                type="submit"
                className="h-9 w-full rounded-[8px] bg-[var(--primary)] text-xs font-extrabold text-[var(--on-primary)]"
              >
                Save position limit
              </button>
              {risk && risk.limits.length > 0 && (
                <div className="space-y-1 border-t border-[var(--line)] pt-2 text-[11px] text-[var(--muted)]">
                  {risk.limits.map((lim, i) => (
                    <div key={`${lim.user_id}-${lim.market_id}-${i}`}>
                      {lim.user_name} · {lim.market_title} · max {lim.position_limit}
                    </div>
                  ))}
                </div>
              )}
            </form>
          </div>

          {/* Liquidity Bot section */}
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
              className={`h-10 rounded-[8px] px-4 text-xs font-extrabold transition-colors whitespace-nowrap ${
                liquidity?.enabled
                  ? 'bg-[var(--no-solid)] text-white hover:bg-[var(--no-solid-hover)]'
                  : 'bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)]'
              }`}
            >
              {liquidity?.enabled ? 'Kill switch (cancel all)' : 'Enable bot'}
            </button>
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.2fr_1fr]">
            <section className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
              <div className="border-b border-[var(--line)] px-5 py-3.5 text-sm font-extrabold text-[var(--text)]">
                Configured maker markets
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
                const halfSpread = liqSpread / 2;
                const yesBid = Math.floor(liqFair - halfSpread);
                const noBid = Math.floor(100 - (liqFair + halfSpread));
                if (yesBid < 1 || noBid < 1 || yesBid + noBid >= 100) {
                  onNotify('Adjust fair price / spread so both quotes stay between 1 and 99 RWF.');
                  return;
                }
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

      {/* 7. INTEGRATIONS, WEBHOOKS, API KEYS & TOTP 2FA */}
      {tab === 'integrations' && (
        <div className="space-y-6">
          {/* TOTP 2FA & Runtime settings */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="space-y-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-extrabold text-[var(--text)]">
                  <KeyRound className="h-4 w-4 text-[var(--primary)]" />
                  Admin TOTP Two-Factor Auth
                </div>
                <span className="rounded-[6px] border border-[var(--line)] bg-[var(--field)] px-2 py-0.5 text-[11px] font-extrabold uppercase">
                  {adminMe?.totp_enabled ? 'Enabled' : 'Not enabled'}
                </span>
              </div>
              {!totpSecret ? (
                <button
                  type="button"
                  onClick={() => {
                    void services.core.adminTotpSetup().then((res) => {
                      if (!res.ok || !res.data) {
                        onNotify(res.error ?? 'TOTP setup failed');
                        return;
                      }
                      setTotpSecret(res.data);
                    });
                  }}
                  className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3.5 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
                >
                  Generate TOTP secret
                </button>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void runAction(
                      () => services.core.adminTotpEnable(totpCode),
                      'Admin TOTP 2FA enabled.'
                    ).then((ok) => {
                      if (ok) {
                        setTotpSecret(null);
                        setTotpCode('');
                      }
                    });
                  }}
                  className="space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2 rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] p-3 font-mono text-xs">
                    <span className="min-w-0 break-all">Secret: {totpSecret.secret}</span>
                    <button
                      type="button"
                      onClick={() => copyText(totpSecret.secret, 'TOTP secret')}
                      className="inline-flex h-7 shrink-0 items-center gap-1 rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-2 text-[11px] font-sans font-bold text-[var(--text)] hover:bg-[var(--field)]"
                    >
                      <Copy className="h-3 w-3" />
                      Copy
                    </button>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={totpCode}
                      onChange={(e) =>
                        setTotpCode(e.target.value.replace(/[^\d]/g, '').slice(0, 6))
                      }
                      placeholder="6-digit code"
                      className="h-9 flex-1 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs tabular-nums"
                    />
                    <button
                      type="submit"
                      className="h-9 rounded-[8px] bg-[var(--primary)] px-3.5 text-xs font-extrabold text-[var(--on-primary)]"
                    >
                      Enable 2FA
                    </button>
                  </div>
                </form>
              )}
            </section>

            {settings && (
              <section className="space-y-2 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5 text-xs">
                <div className="text-sm font-extrabold text-[var(--text)]">
                  Runtime configuration
                </div>
                <div className="grid grid-cols-2 gap-y-1.5 pt-1 text-[var(--muted)]">
                  <span>Mode</span>
                  <span className="font-bold uppercase text-[var(--text)]">{settings.mode}</span>
                  <span>Fee per contract</span>
                  <span className="font-bold tabular-nums text-[var(--text)]">
                    {formatMoney(settings.fee, locale)}
                  </span>
                  <span>Dispute window</span>
                  <span className="font-bold tabular-nums text-[var(--text)]">
                    {Math.round(settings.dispute_window_seconds / 3600)}h
                  </span>
                  <span>Payment adapter</span>
                  <span className="font-bold text-[var(--text)]">{settings.payment_provider}</span>
                </div>
              </section>
            )}
          </div>

          {/* Data Connectors */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.2fr_1fr]">
            <section className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
              <div className="flex items-center justify-between border-b border-[var(--line)] px-5 py-3.5">
                <div className="flex items-center gap-2 text-sm font-extrabold text-[var(--text)]">
                  <Plug className="h-4 w-4 text-[var(--primary)]" />
                  Oracle & data connectors ({connectors.length})
                </div>
              </div>
              <div className="divide-y divide-[var(--line)]">
                {connectors.map((c) => (
                  <div key={c.id} className="space-y-2 px-5 py-3.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <span className="font-bold text-[var(--text)]">{c.name}</span>
                        <span className="ml-2 text-[var(--muted)]">({c.type})</span>
                      </div>
                      <span className="rounded bg-[var(--field)] px-2 py-0.5 text-[10px] font-bold uppercase">
                        {c.enabled ? 'enabled' : 'disabled'}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          void services.core.adminTestConnector(c.id).then((res) => {
                            onNotify(
                              res.ok
                                ? `Test OK: ${res.data?.value ?? res.data?.status ?? 'connected'}`
                                : (res.error ?? 'Test failed')
                            );
                          })
                        }
                        className="h-7 rounded-[6px] border border-[var(--line)] px-2.5 text-[11px] font-bold hover:bg-[var(--field)]"
                      >
                        Test
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(
                            () => services.core.adminRunConnector(c.id),
                            `Executed connector "${c.name}".`
                          )
                        }
                        className="h-7 rounded-[6px] bg-[var(--primary)] px-2.5 text-[11px] font-bold text-[var(--on-primary)]"
                      >
                        Run now
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void services.core.adminGetConnectorRuns(c.id).then((res) => {
                            if (res.ok && res.data) {
                              setSelectedConnectorRuns({ connectorId: c.id, runs: res.data });
                            }
                          })
                        }
                        className="h-7 rounded-[6px] border border-[var(--line)] px-2.5 text-[11px] font-bold hover:bg-[var(--field)] whitespace-nowrap"
                      >
                        Runs
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(
                            () =>
                              services.core.adminUpdateConnector(c.id, {
                                name: c.name,
                                enabled: !c.enabled,
                                config: c.config ?? {},
                              }),
                            c.enabled
                              ? `Disabled connector "${c.name}".`
                              : `Enabled connector "${c.name}".`
                          )
                        }
                        className="h-7 rounded-[6px] border border-[var(--line)] px-2.5 text-[11px] font-bold hover:bg-[var(--field)] whitespace-nowrap"
                      >
                        {c.enabled ? 'Disable' : 'Enable'}
                      </button>
                    </div>
                  </div>
                ))}
                {connectors.length === 0 && (
                  <div className="px-5 py-6 text-center text-xs text-[var(--muted)]">
                    No connector instances configured.
                  </div>
                )}
              </div>
              {selectedConnectorRuns && (
                <div className="border-t border-[var(--line)] bg-[var(--surface-subtle)] px-5 py-3 text-[11px]">
                  <div className="font-bold text-[var(--text)]">
                    Run history (Connector #{selectedConnectorRuns.connectorId})
                  </div>
                  {selectedConnectorRuns.runs.map((r) => (
                    <div key={r.id} className="mt-1 text-[var(--muted)]">
                      #{r.id} · {r.status} · {r.result ?? r.last_error ?? 'done'}
                    </div>
                  ))}
                  {selectedConnectorRuns.runs.length === 0 && (
                    <div className="mt-1 text-[var(--muted)]">No runs yet.</div>
                  )}
                </div>
              )}
              {connectorProposals.length > 0 && (
                <div className="border-t border-[var(--line)] px-5 py-3 text-[11px]">
                  <div className="font-bold uppercase text-[var(--muted)]">
                    Automated resolution proposals ({connectorProposals.length})
                  </div>
                  {connectorProposals.map((p) => (
                    <div key={p.id} className="mt-1 text-[var(--text)]">
                      Market #{p.market_id} → <strong>{p.proposed_outcome.toUpperCase()}</strong> (
                      {p.observed_value}) · {p.status}
                    </div>
                  ))}
                </div>
              )}
            </section>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void runAction(
                  () =>
                    services.core.adminCreateConnector({
                      type: newConnType,
                      name: newConnName.trim() || `${newConnType} feed`,
                      enabled: true,
                      config: { url: newConnUrl.trim(), method: 'GET' },
                    }),
                  'Connector added.'
                ).then((ok) => {
                  if (ok) setNewConnName('');
                });
              }}
              className="space-y-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5"
            >
              <div className="text-sm font-extrabold text-[var(--text)]">Add data connector</div>
              <select
                value={newConnType}
                onChange={(e) => setNewConnType(e.target.value)}
                className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2.5 text-xs font-bold"
              >
                {connectorRegistry.map((def) => (
                  <option key={def.id} value={def.id}>
                    {def.name} ({def.status})
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={newConnName}
                onChange={(e) => setNewConnName(e.target.value)}
                placeholder="Instance name (e.g. NISR CPI feed)"
                className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs"
              />
              <input
                type="url"
                value={newConnUrl}
                onChange={(e) => setNewConnUrl(e.target.value)}
                placeholder="https://..."
                className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs"
              />
              <button
                type="submit"
                className="h-9 w-full rounded-[8px] bg-[var(--primary)] text-xs font-extrabold text-[var(--on-primary)]"
              >
                Create connector
              </button>
            </form>
          </div>

          {/* Outbound Webhooks & Partner API Keys */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <section className="space-y-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
              <div className="flex items-center gap-2 text-sm font-extrabold text-[var(--text)]">
                <Webhook className="h-4 w-4 text-[var(--primary)]" />
                Signed webhooks ({webhooks.length})
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runAction(
                    () =>
                      services.core.adminCreateWebhook({
                        url: hookUrl.trim(),
                        secret: hookSecret,
                        eventTypes: hookEvents
                          .split(',')
                          .map((s) => s.trim())
                          .filter(Boolean),
                      }),
                    'Webhook subscription created.'
                  );
                }}
                className="space-y-2"
              >
                <input
                  type="url"
                  required
                  value={hookUrl}
                  onChange={(e) => setHookUrl(e.target.value)}
                  placeholder="https://..."
                  className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="password"
                    required
                    minLength={16}
                    value={hookSecret}
                    onChange={(e) => setHookSecret(e.target.value)}
                    placeholder="Signing secret (16+ chars)"
                    className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs"
                  />
                  <input
                    type="text"
                    value={hookEvents}
                    onChange={(e) => setHookEvents(e.target.value)}
                    placeholder="Events CSV"
                    className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  className="h-9 w-full rounded-[8px] bg-[var(--primary)] text-xs font-extrabold text-[var(--on-primary)]"
                >
                  Add webhook
                </button>
              </form>
              <div className="divide-y divide-[var(--line)] pt-2">
                {webhooks.map((w) => (
                  <div
                    key={w.id}
                    className="flex items-center justify-between gap-2 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-bold text-[var(--text)]">{w.url}</div>
                      <div className="text-[11px] text-[var(--muted)]">{w.event_types}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void services.core.adminTestWebhook(w.id).then((res) => {
                          onNotify(
                            res.ok
                              ? `Webhook test: ${res.data?.status ?? 'sent'}`
                              : (res.error ?? 'Webhook test failed')
                          );
                        })
                      }
                      className="h-7 shrink-0 rounded-[6px] border border-[var(--line)] px-2.5 text-[11px] font-bold hover:bg-[var(--field)]"
                    >
                      Test
                    </button>
                  </div>
                ))}
              </div>
            </section>

            <section className="space-y-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
              <div className="flex items-center gap-2 text-sm font-extrabold text-[var(--text)]">
                <KeyRound className="h-4 w-4 text-[var(--primary)]" />
                Read-only partner API keys ({apiKeys.length})
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void services.core
                    .adminCreateApiKey({
                      name: keyName.trim(),
                      scopes: keyScopes
                        .split(',')
                        .map((s) => s.trim())
                        .filter(Boolean),
                      rateLimit: Number(keyRateLimit) || 60,
                    })
                    .then((res) => {
                      if (!res.ok || !res.data) {
                        onNotify(res.error ?? 'Failed to create API key');
                        return;
                      }
                      setCreatedKeyToken(res.data.key);
                      onNotify('API key created — copy it now.');
                      void loadIntegrations();
                    });
                }}
                className="space-y-2"
              >
                <input
                  type="text"
                  required
                  value={keyName}
                  onChange={(e) => setKeyName(e.target.value)}
                  placeholder="Key label"
                  className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs"
                />
                <div className="grid grid-cols-[1fr_100px] gap-2">
                  <input
                    type="text"
                    value={keyScopes}
                    onChange={(e) => setKeyScopes(e.target.value)}
                    placeholder="Scopes"
                    className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs"
                  />
                  <input
                    type="number"
                    min={1}
                    value={keyRateLimit}
                    onChange={(e) => setKeyRateLimit(e.target.value)}
                    placeholder="Req/min"
                    className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs tabular-nums"
                  />
                </div>
                <button
                  type="submit"
                  className="h-9 w-full rounded-[8px] bg-[var(--primary)] text-xs font-extrabold text-[var(--on-primary)]"
                >
                  Create read-only key
                </button>
              </form>
              {createdKeyToken && (
                <div className="flex items-center justify-between gap-2 rounded-[8px] border border-[var(--primary)]/30 bg-[var(--primary)]/10 p-3 font-mono text-xs text-[var(--text)]">
                  <span className="min-w-0 break-all">
                    Copy key once: <strong>{createdKeyToken}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText(createdKeyToken, 'API key')}
                    className="inline-flex h-7 shrink-0 items-center gap-1 rounded-[6px] border border-[var(--primary)]/40 bg-[var(--surface)] px-2 text-[11px] font-sans font-bold text-[var(--text)] hover:bg-[var(--field)]"
                  >
                    {copiedToken ? <Check className="h-3 w-3 text-[var(--primary)]" /> : <Copy className="h-3 w-3" />}
                    {copiedToken ? 'Copied' : 'Copy'}
                  </button>
                </div>
              )}
              <div className="divide-y divide-[var(--line)] pt-2">
                {apiKeys.map((k) => (
                  <div
                    key={k.id}
                    className="flex items-center justify-between gap-2 py-2.5 text-xs"
                  >
                    <div>
                      <div className="font-bold text-[var(--text)]">
                        {k.name} <span className="font-mono text-[var(--muted)]">({k.prefix}…)</span>
                      </div>
                      <div className="text-[11px] text-[var(--muted)]">
                        {k.scopes} · {k.rate_limit}/min · {k.enabled ? 'active' : 'revoked'}
                      </div>
                    </div>
                    {Boolean(k.enabled) && (
                      <button
                        type="button"
                        onClick={() =>
                          void runAction(
                            () => services.core.adminRevokeApiKey(k.id),
                            'API key revoked.'
                          )
                        }
                        className="h-7 rounded-[6px] border border-[var(--line)] px-2.5 text-[11px] font-bold text-[var(--no-text)] hover:bg-[var(--field)]"
                      >
                        Revoke
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </div>
        </div>
      )}
    </motion.div>
  );
};
