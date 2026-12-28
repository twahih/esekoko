import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Activity,
  AlertOctagon,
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
  BackendAdminNbaGame,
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
  BackendDetermination,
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

function canManageNbaGame(game: BackendAdminNbaGame): boolean {
  return (game.market_status === 'draft' && game.publish_reason === 'Draft is ready to publish.')
    || ((game.market_status === 'open' || game.market_status === 'paused')
      && game.publish_reason.startsWith('Published;'));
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
  const [nbaGames, setNbaGames] = useState<BackendAdminNbaGame[]>([]);
  const [selectedNbaGames, setSelectedNbaGames] = useState<number[]>([]);
  const [nbaFairPrice, setNbaFairPrice] = useState('50');
  const [nbaSpread, setNbaSpread] = useState('10');
  const [nbaQuoteSize, setNbaQuoteSize] = useState('2');
  const [nbaInventoryCap, setNbaInventoryCap] = useState('2');
  const [nbaMaxLoss, setNbaMaxLoss] = useState('200');
  const [nbaLivePositionLimit, setNbaLivePositionLimit] = useState('100');
  const [pendingDeterminations, setPendingDeterminations] = useState<BackendDetermination[]>([]);
  const [selectedDeterminations, setSelectedDeterminations] = useState<number[]>([]);

  // Integrations, Webhooks, API Keys & 2FA
  const [totpSecret, setTotpSecret] = useState<{ secret: string; uri: string } | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [totpEnabled, setTotpEnabled] = useState<boolean | null>(null);
  const [connectorRegistry, setConnectorRegistry] = useState<BackendConnectorDefinition[]>([]);
  const [connectors, setConnectors] = useState<BackendConnectorInstance[]>([]);
  const [dataSources, setDataSources] = useState<Array<{
    id: number;
    source_key: string;
    name: string;
    enabled: boolean;
    health: string;
    last_success: number | null;
    last_error: string | null;
    requests_used_today: number;
    request_limit: number;
    next_run: number | null;
    config: Record<string, unknown>;
  }>>([]);
  const [dataSourceRegistry, setDataSourceRegistry] = useState<Record<string, {
    name: string;
    schema: Array<{ key: string; label: string; type: string; required?: boolean }>;
  }>>({});
  const developmentMode = import.meta.env.DEV;
  const [newDataSourceLabel, setNewDataSourceLabel] = useState('Framework check');
  const [newDataSourceToken, setNewDataSourceToken] = useState('');
  const [sportScoreSlug, setSportScoreSlug] = useState('national-basketball-association');
  const [sportScoreLimit, setSportScoreLimit] = useState(3000);
  const [selectedDataSourceRuns, setSelectedDataSourceRuns] = useState<{
    sourceId: number;
    runs: Array<Record<string, unknown>>;
  } | null>(null);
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
  const [keyScopes, setKeyScopes] = useState('markets:read');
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
      if (mkRes.data.length > 0 && selectedMarketId === null) {
        setSelectedMarketId(mkRes.data[0].id);
        setLiqMarketId(String(mkRes.data[0].id));
        setRiskMarketId(String(mkRes.data[0].id));
      }
    }
    if (liqRes.ok && liqRes.data) setLiquidity(liqRes.data);
    if (services.core.kind === 'backend') {
      const [nbaRes, pendingRes] = await Promise.all([
        services.backend.adminNbaMarkets(),
        services.backend.adminPendingDeterminations(),
      ]);
      const nbaRows = nbaRes.data;
      if (nbaRes.ok && nbaRows) {
        setNbaGames(nbaRows);
        setSelectedNbaGames((previous) => previous.filter((id) =>
          nbaRows.some((game) => game.game_id === id && canManageNbaGame(game))
        ));
      }
      if (pendingRes.ok && pendingRes.data) setPendingDeterminations(pendingRes.data);
    }
    if (setRes.ok && setRes.data) {
      setNbaLivePositionLimit(String(setRes.data.nba_live_position_limit));
    }
    setLoading(false);
  }, [services, state.user.signedIn, state.user.isAdmin, selectedMarketId]);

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
    try {
      const dataSourcesRes = await services.http.get<{
        registry: Record<string, { name: string; schema: Array<{ key: string; label: string; type: string; required?: boolean }> }>;
        instances: typeof dataSources;
      }>('/api/admin/data-sources');
      setDataSourceRegistry(dataSourcesRes.registry);
      setDataSources(dataSourcesRes.instances);
    } catch {
      setDataSourceRegistry({});
      setDataSources([]);
    }
    if (connRes.ok && connRes.data) {
      setConnectorRegistry(connRes.data.registry);
      setConnectors(connRes.data.instances);
      if (connRes.data.registry.length > 0 && !newConnType) {
        setNewConnType(connRes.data.registry[0].id);
      }
    }
    if (propRes.ok && propRes.data) setConnectorProposals(propRes.data);
    if (hookRes.ok && hookRes.data) setWebhooks(hookRes.data);
    if (keyRes.ok && keyRes.data) setApiKeys(keyRes.data);
  }, [services, state.user.signedIn, state.user.isAdmin, newConnType]);

  useEffect(() => {
    if (!state.user.signedIn || !state.user.isAdmin) return;
    void services.core.getAdminMe().then((res) => {
      if (res.ok && res.data) setTotpEnabled(res.data.totp_enabled);
    });
  }, [services, state.user.signedIn, state.user.isAdmin]);

  useEffect(() => {
    if (totpEnabled === true) void loadAll();
  }, [loadAll, totpEnabled]);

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

  const tabs: Array<{ id: OpsTab; label: string }> = [
    { id: 'overview', label: 'Overview & KYC' },
    { id: 'markets', label: 'Markets & Lifecycle' },
    { id: 'governance', label: 'Determinations & Disputes' },
    { id: 'users', label: 'Users & RBAC' },
    { id: 'finance', label: 'Finance & Audit' },
    { id: 'risk', label: 'Risk & Liquidity' },
    { id: 'integrations', label: 'Integrations & 2FA' },
  ];

  const selectedMarket = markets.find((m) => m.id === selectedMarketId) ?? null;
  const eligibleNbaGames = nbaGames.filter(
    (game) => game.status === 'upcoming' || game.status === 'scheduled' || game.status === 'live'
  );
  const finishedNbaGames = nbaGames.filter(
    (game) => (game.status === 'finished' || game.status === 'final') && game.market_id
  );
  const selectedNbaRows = eligibleNbaGames.filter(
    (game) => selectedNbaGames.includes(game.game_id)
  );
  const selectedOnlyPublished = selectedNbaRows.length > 0
    && selectedNbaRows.every((game) => game.market_status === 'open' || game.market_status === 'paused');
  const selectedOnlyDrafts = selectedNbaRows.length > 0
    && selectedNbaRows.every((game) => game.market_status === 'draft');
  const nbaMarketInputs = [
    { label: 'Yes fair price', value: nbaFairPrice, onChange: setNbaFairPrice, placeholder: '2–98' },
    { label: 'Spread', value: nbaSpread, onChange: setNbaSpread, placeholder: '2–98' },
    { label: 'Quote size', value: nbaQuoteSize, onChange: setNbaQuoteSize, placeholder: '1+' },
    { label: 'Inventory cap', value: nbaInventoryCap, onChange: setNbaInventoryCap, placeholder: '1+' },
    { label: 'Maximum loss (RWF)', value: nbaMaxLoss, onChange: setNbaMaxLoss, placeholder: '1+' },
  ];

  if (totpEnabled === false) {
    return (
      <div className="mx-auto max-w-xl rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-8">
        <h1 className="heading-tight text-2xl text-[var(--text)]">Set up admin TOTP</h1>
        <p className="mt-2 text-sm text-[var(--muted)]">
          This admin cannot access exchange operations until TOTP is enabled.
        </p>
        {!totpSecret ? (
          <button
            type="button"
            onClick={() => {
              void services.core.adminTotpSetup().then((res) => {
                if (res.ok && res.data) setTotpSecret(res.data);
                else onNotify(res.error ?? 'TOTP setup failed');
              });
            }}
            className="mt-5 h-9 rounded-[8px] bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)]"
          >
            Generate TOTP secret
          </button>
        ) : (
          <form
            className="mt-5 space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              void services.core.adminTotpEnable(totpCode).then((res) => {
                if (res.ok) {
                  setTotpEnabled(true);
                  window.location.reload();
                  onNotify('TOTP enabled.');
                } else onNotify(res.error ?? 'Could not enable TOTP');
              });
            }}
          >
            <div className="break-all rounded-[8px] bg-[var(--field)] p-3 text-xs">
              Secret: {totpSecret.secret}
            </div>
            <input
              value={totpCode}
              onChange={(event) => setTotpCode(event.target.value)}
              placeholder="6-digit TOTP code"
              inputMode="numeric"
              className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm"
            />
            <button className="h-9 rounded-[8px] bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)]">
              Enable TOTP
            </button>
          </form>
        )}
      </div>
    );
  }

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
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="heading-tight text-2xl text-[var(--text)] sm:text-[30px]">
              Exchange operations
            </h1>
            {adminMe && (
              <span className="rounded-[6px] border border-[var(--line)] bg-[var(--field)] px-2 py-0.5 text-[11px] font-extrabold uppercase text-[var(--primary)]">
                {adminMe.role}
              </span>
            )}
            {(settings?.emergency_stop || risk?.emergency_stop) && (
              <span className="rounded-[6px] bg-[var(--no-bg)] px-2 py-0.5 text-[11px] font-extrabold uppercase text-[var(--no-text)]">
                Trading halted
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-[var(--muted)]">
            Play-money exchange operations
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

      {/* 1. OVERVIEW & KYC */}
      {tab === 'overview' && (
        <div className="space-y-6">
          {dashboard && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
              <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
                <div className="text-xs font-medium text-[var(--muted)]">Active users</div>
                <div className="mt-1 text-xl font-extrabold text-[var(--text)]">
                  {formatNumber(dashboard.active_users, locale)}
                </div>
              </div>
              <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
                <div className="text-xs font-medium text-[var(--muted)]">Contract volume</div>
                <div className="mt-1 text-xl font-extrabold text-[var(--text)]">
                  {formatNumber(dashboard.volume, locale)}
                </div>
              </div>
              <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
                <div className="text-xs font-medium text-[var(--muted)]">Open interest</div>
                <div className="mt-1 text-xl font-extrabold text-[var(--text)]">
                  {formatNumber(dashboard.open_interest, locale)}
                </div>
              </div>
              <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
                <div className="text-xs font-medium text-[var(--muted)]">Bot P/L</div>
                <div className="mt-1 text-xl font-extrabold text-[var(--primary)]">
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
              <div className="mt-1 text-xl font-extrabold text-[var(--text)]">
                {formatMoney(overview?.accounts.collateral ?? 0, locale)}
              </div>
            </div>
            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
              <div className="text-xs font-medium text-[var(--muted)]">Exchange fees</div>
              <div className="mt-1 text-xl font-extrabold text-[var(--text)]">
                {formatMoney(overview?.accounts.fees ?? 0, locale)}
              </div>
            </div>
            <div className="flex items-center justify-between rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
              <div>
                <div className="text-xs font-medium text-[var(--muted)]">Pending payments</div>
                <div className="mt-1 text-xl font-extrabold text-[var(--text)]">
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
                      <div className="text-xs text-[var(--muted)]">
                        {item.phone} · ID ending {item.nid_last4 ?? 'â€”'}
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
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1.2fr_1fr]">
          <section className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5 lg:col-span-2">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-extrabold text-[var(--text)]">NBA game markets</h2>
                <p className="mt-1 max-w-3xl text-xs leading-relaxed text-[var(--muted)]">
                  Eligible upcoming games auto-publish at RWF 50 before tip-off. Change a published
                  market's fair price here. Games first received after tip-off remain drafts and
                  require an explicit manual publish while their live trading window is safe.
                </p>
              </div>
              <button type="button" onClick={() => void loadAll()}
                className="h-8 rounded-[7px] border border-[var(--line)] px-3 text-xs font-bold hover:bg-[var(--field)]">
                Refresh games
              </button>
            </div>

            {nbaGames.length > 0 ? (
              <div className="max-h-80 space-y-1 overflow-y-auto rounded-[8px] border border-[var(--line)] p-2">
                {eligibleNbaGames.map((game) => (
                  <label key={game.game_id}
                    className={`flex items-center gap-2 rounded-[6px] px-2 py-1.5 text-xs hover:bg-[var(--field)] ${
                      canManageNbaGame(game) ? 'cursor-pointer' : 'cursor-not-allowed opacity-65'
                    }`}>
                    <input type="checkbox" checked={selectedNbaGames.includes(game.game_id)}
                      disabled={!canManageNbaGame(game)}
                      onChange={() => setSelectedNbaGames((previous) =>
                        previous.includes(game.game_id)
                          ? previous.filter((id) => id !== game.game_id)
                          : [...previous, game.game_id]
                      )} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-[var(--text)]">
                          {game.away_team_name || 'Away team unavailable'} @ {game.home_team_name || 'Home team unavailable'}
                        </span>
                        <span className="block text-[10px] text-[var(--muted)]">
                          {game.start_time
                            ? new Intl.DateTimeFormat('en-GB', {
                              timeZone: 'Africa/Kigali', dateStyle: 'medium', timeStyle: 'short',
                            }).format(new Date(game.start_time))
                            : 'Scheduled time unavailable'}
                          {' · '}{game.status_text || game.status}
                          {' · '}{game.market_status || 'No market'}
                          {game.fair_price !== null && ` · Fair RWF ${game.fair_price}`}
                        </span>
                        <span className="block text-[10px] text-[var(--muted)]">{game.publish_reason}</span>
                      </span>
                  </label>
                ))}
              </div>
            ) : (
              <p className="rounded-[8px] bg-[var(--surface-subtle)] px-3 py-4 text-xs text-[var(--muted)]">
                No upcoming or live NBA markets are available.
              </p>
            )}

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {nbaMarketInputs.map((input) => (
                <label key={input.label} className="space-y-1 text-[10px] font-bold text-[var(--muted)]">
                  {input.label}
                  <input type="number" min="1" value={input.value}
                    onChange={(event) => input.onChange(event.target.value)}
                    placeholder={input.placeholder}
                    className="h-9 w-full rounded-[7px] border border-[var(--line)] bg-[var(--field)] px-2 text-xs text-[var(--text)]" />
                </label>
              ))}
              <div className="flex items-end">
                <button type="button"
                  disabled={!selectedNbaRows.length || (!selectedOnlyDrafts && !selectedOnlyPublished)
                    || !Number.isInteger(Number(nbaFairPrice))
                    || Number(nbaFairPrice) < 2 || Number(nbaFairPrice) > 98 || loading}
                  onClick={() => {
                    void runAction(
                      () => services.backend.adminPublishNbaMarkets({
                        gameIds: selectedNbaGames,
                        fairPrice: Number(nbaFairPrice),
                        spread: Number(nbaSpread),
                        size: Number(nbaQuoteSize),
                        inventoryCap: Number(nbaInventoryCap),
                        maxLoss: Number(nbaMaxLoss),
                      }),
                      selectedOnlyPublished
                        ? 'Selected NBA market prices updated.'
                        : 'Selected NBA game markets published with the entered fair price.'
                    ).then((ok) => {
                      if (ok) setSelectedNbaGames([]);
                    });
                  }}
                  className="h-9 w-full rounded-[7px] bg-[var(--primary)] px-3 text-xs font-extrabold text-[var(--on-primary)] disabled:opacity-45">
                  {selectedOnlyPublished ? 'Update selected price' : 'Publish selected'} ({selectedNbaGames.length})
                </button>
              </div>
            </div>

            <section className="space-y-2 border-t border-[var(--line)] pt-3">
              <div>
                <h3 className="text-xs font-extrabold text-[var(--text)]">
                  Results ready to check ({finishedNbaGames.length})
                </h3>
                <p className="mt-1 text-[10px] text-[var(--muted)]">
                  Compare each SportScore final score with NBA.com. Kinyarwanda market copy is marked needs review.
                </p>
              </div>
              {finishedNbaGames.length ? (
                <div className="max-h-64 space-y-1 overflow-y-auto rounded-[8px] border border-[var(--line)] p-2">
                  {finishedNbaGames.map((game) => (
                    <div key={game.game_id}
                      className="flex flex-wrap items-center gap-2 rounded-[7px] border border-[var(--line)] px-3 py-2 text-xs">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-bold text-[var(--text)]">
                          {game.away_team_name} @ {game.home_team_name}
                        </span>
                        <span className="block text-[10px] text-[var(--muted)]">
                          SportScore final: {game.away_score ?? '—'}–{game.home_score ?? '—'}
                          {' · '}{game.result_status === 'result-ready' ? 'Result ready to check'
                            : game.result_status === 'awaiting-result' ? 'Awaiting approval / dispute window'
                              : game.result_status === 'settled' ? 'Settled'
                                : game.result_status === 'voided' ? 'Voided' : game.market_status}
                          {game.void_due ? ' · 48-hour deadline passed; Void only' : ''}
                        </span>
                        {game.result_mismatch && (
                          <span className="block text-[10px] font-bold text-[var(--no)]">
                            NBA.com score differs from SportScore; verify the saved source before approval.
                          </span>
                        )}
                        {game.rules_locked_for_review && (
                          <span className="block text-[10px] font-bold text-[var(--no)]">
                            Existing market terms are locked after trading; do not edit them.
                          </span>
                        )}
                      </span>
                      <a href="https://www.nba.com/games" target="_blank" rel="noopener noreferrer"
                        className="text-[10px] font-bold text-[var(--primary)] underline">
                        NBA.com
                      </a>
                      {game.result_status === 'result-ready' && game.market_id && (
                        <button type="button"
                          onClick={() => {
                            const homeScore = Number(game.home_score);
                            const awayScore = Number(game.away_score);
                            setSelectedMarketId(game.market_id!);
                            setDetObserved(game.void_due
                              ? 'Game was not played within 48 hours'
                              : `Home: ${game.home_score}; Away: ${game.away_score}`);
                            setDetOutcome(game.void_due ? 'void' : homeScore > awayScore ? 'yes' : 'no');
                            setDetSourceUrl('https://www.nba.com/games');
                            setDetEvidence('');
                            setTab('governance');
                          }}
                          className="h-8 rounded-[7px] bg-[var(--primary)] px-3 text-[10px] font-extrabold text-[var(--on-primary)]">
                          Review result
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="rounded-[8px] bg-[var(--surface-subtle)] px-3 py-3 text-[10px] text-[var(--muted)]">
                  No finished connected-source games need result review.
                </p>
              )}
            </section>

            <form className="flex flex-wrap items-end gap-2 border-t border-[var(--line)] pt-3"
              onSubmit={(event) => {
                event.preventDefault();
                void runAction(
                  () => services.backend.adminSetNbaLivePositionLimit(Number(nbaLivePositionLimit)),
                  'NBA live position limit updated.'
                );
              }}>
              <label className="space-y-1 text-[10px] font-bold text-[var(--muted)]">
                Maximum live contracts per user (current {settings?.nba_live_position_limit ?? 100})
                <input type="number" min="1" max="100000" required value={nbaLivePositionLimit}
                  onChange={(event) => setNbaLivePositionLimit(event.target.value)}
                  className="h-9 w-40 rounded-[7px] border border-[var(--line)] bg-[var(--field)] px-2 text-xs text-[var(--text)]" />
              </label>
              <button type="submit"
                className="h-9 rounded-[7px] border border-[var(--line)] px-3 text-xs font-bold hover:bg-[var(--field)]">
                Save live limit
              </button>
              <span className="text-[10px] text-[var(--muted)]">
                The server enforces this lower cap while a game is live.
              </span>
            </form>
          </section>

          <section className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
            <div className="border-b border-[var(--line)] px-5 py-3.5">
              <h2 className="text-sm font-extrabold text-[var(--text)]">
                Markets ({markets.length})
              </h2>
            </div>
            <div className="max-h-[600px] divide-y divide-[var(--line)] overflow-y-auto">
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
                          type="submit"
                          className="h-9 rounded-[8px] bg-[var(--primary)] px-3 text-xs font-bold text-[var(--on-primary)]"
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
          {pendingDeterminations.length > 0 && (
            <section className="space-y-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-extrabold text-[var(--text)]">
                    Pending approvals ({pendingDeterminations.length})
                  </h2>
                  <p className="mt-1 text-[11px] text-[var(--muted)]">
                    The server rejects self-approval, positions, and prior trades; the whole batch is atomic.
                  </p>
                </div>
                <button type="button" disabled={!selectedDeterminations.length}
                  onClick={() => {
                    const selectedItems = pendingDeterminations.filter(
                      (item) => selectedDeterminations.includes(item.id)
                    );
                    void runAction(
                      () => services.backend.adminApproveDeterminationsBulk(
                        selectedItems.map((item) => ({
                          marketId: item.market_id,
                          determinationId: item.id,
                        }))
                      ),
                      'Selected determinations approved; each now has its own dispute window.',
                      true
                    ).then((ok) => {
                      if (ok) setSelectedDeterminations([]);
                    });
                  }}
                  className="h-9 rounded-[8px] bg-[var(--primary)] px-3 text-xs font-extrabold text-[var(--on-primary)] disabled:opacity-45">
                  Approve selected ({selectedDeterminations.length})
                </button>
              </div>
              <div className="max-h-56 space-y-1 overflow-y-auto">
                {pendingDeterminations.map((item) => {
                  const ownProposal = item.proposer_id === adminMe?.id;
                  return (
                    <label key={item.id}
                      className="flex items-start gap-2 rounded-[7px] border border-[var(--line)] px-3 py-2 text-xs">
                      <input type="checkbox" className="mt-0.5"
                        disabled={ownProposal}
                        checked={selectedDeterminations.includes(item.id)}
                        onChange={() => setSelectedDeterminations((previous) =>
                          previous.includes(item.id)
                            ? previous.filter((id) => id !== item.id)
                            : [...previous, item.id]
                        )} />
                      <span className="min-w-0 flex-1">
                        <span className="font-bold text-[var(--text)]">{item.market_title}</span>
                        <span className="ml-2 uppercase text-[var(--primary)]">{item.outcome}</span>
                        <span className="block text-[10px] text-[var(--muted)]">
                          Proposed by {item.proposer_name} · {item.observed_value}
                          {ownProposal ? ' · You cannot approve your own proposal' : ''}
                        </span>
                        {item.provider_ref && (
                          <span className="block text-[10px] text-[var(--muted)]">
                            SportScore: {item.away_team_name} {item.away_score ?? '—'} @ {item.home_team_name} {item.home_score ?? '—'}
                          </span>
                        )}
                        {item.provider_mismatch && (
                          <span className="block text-[10px] font-bold text-[var(--no)]">
                            NBA.com observation differs from SportScore; verify the evidence before approval.
                          </span>
                        )}
                        <a href={item.source_url} target="_blank" rel="noopener noreferrer"
                          className="mt-1 inline-block text-[10px] font-bold text-[var(--primary)] underline">
                          Open evidence source
                        </a>
                      </span>
                    </label>
                  );
                })}
              </div>
            </section>
          )}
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
                  {nbaGames.some((game) => game.market_id === selectedMarket.id) && (
                    <p className="rounded-[7px] bg-[var(--surface-subtle)] p-2 text-[10px] text-[var(--muted)]">
                      NBA results require an official HTTPS NBA.com link and a saved evidence copy.
                      Enter the observed score as Home: score; Away: score. Kinyarwanda copy needs review.
                    </p>
                  )}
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
                          <strong className="">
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
                    <div className="text-xs text-[var(--muted)]">
                      {u.phone} · KYC: {u.kyc_status}
                    </div>
                  </div>
                  <div className="text-right text-xs font-extrabold text-[var(--text)]">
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
                    <div className="text-xs text-[var(--muted)]">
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
                      className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs"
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
                      className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs"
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

                <div className="border-t border-[var(--line)] pt-3 text-xs text-[var(--muted)]">
                  Positions: {selectedUser.positions.length} · Open orders:{' '}
                  {selectedUser.orders.length} · Recent ledger entries:{' '}
                  {selectedUser.ledger.length}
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
                  <div className="mt-0.5 text-lg font-extrabold text-[var(--text)]">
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

          <section className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
            <div className="border-b border-[var(--line)] px-5 py-3 text-sm font-extrabold text-[var(--text)]">
              Ledger entries ({finance?.ledger.length ?? 0})
            </div>
            <div className="max-h-[300px] overflow-x-auto overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--line)] bg-[var(--surface-subtle)] text-[11px] text-[var(--muted)]">
                  <tr>
                    <th className="px-4 py-2">Account</th>
                    <th className="px-4 py-2">Kind</th>
                    <th className="px-4 py-2">Amount</th>
                    <th className="px-4 py-2">Reference</th>
                    <th className="px-4 py-2">Time</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line)]">
                  {finance?.ledger.map((row) => (
                    <tr key={row.id}>
                      <td className="px-4 py-2 font-bold">{row.user_name ?? row.account}</td>
                      <td className="px-4 py-2 uppercase">{row.kind}</td>
                      <td className="px-4 py-2 font-bold">
                        {formatMoney(row.amount, locale)}
                      </td>
                      <td className="px-4 py-2 font-mono text-[11px] text-[var(--muted)]">
                        {row.ref ?? 'â€”'}
                      </td>
                      <td className="px-4 py-2 text-[var(--muted)]">
                        {formatKigaliDate(row.created * 1000, locale)}
                      </td>
                    </tr>
                  ))}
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
                      <span className="text-[var(--muted)]">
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
                      <span className="text-[var(--muted)]">
                        {formatKigaliTime(m.created * 1000)}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[11px] text-[var(--muted)]">
                      {m.from_status ?? 'â€”'} â†’ {m.to_status ?? 'â€”'} · {m.actor_name ?? 'System'}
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
                className={`h-9 rounded-[8px] px-4 text-xs font-extrabold ${
                  risk?.emergency_stop
                    ? 'bg-[var(--primary)] text-[var(--on-primary)]'
                    : 'bg-[var(--no-text)] text-white'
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
                        <span className="font-extrabold">
                          {t.qty} @ {t.yes_price} RWF
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--muted)]">
                        <span>
                          {t.taker_name} â†” {t.maker_name}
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
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="number"
                  value={riskUserId}
                  onChange={(e) => setRiskUserId(e.target.value)}
                  placeholder="User ID"
                  className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2.5 text-xs"
                />
                <input
                  type="number"
                  value={riskMarketId}
                  onChange={(e) => setRiskMarketId(e.target.value)}
                  placeholder="Market ID"
                  className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2.5 text-xs"
                />
                <input
                  type="number"
                  min={1}
                  value={riskPosLimit}
                  onChange={(e) => setRiskPosLimit(e.target.value)}
                  placeholder="Max qty"
                  className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2.5 text-xs"
                />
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
                <div className="text-xs text-[var(--muted)]">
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
                Configured maker markets
              </div>
              <div className="divide-y divide-[var(--line)]">
                {liquidity?.markets.map((lm) => (
                  <div key={lm.market_id} className="space-y-1 px-5 py-4 text-xs">
                    <div className="font-bold text-[var(--text)]">{lm.title}</div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[var(--muted)]">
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
                  <span className="font-bold text-[var(--muted)]">Fair price (2â€“98)</span>
                  <input
                    type="number"
                    min={2}
                    max={98}
                    value={liqFair}
                    onChange={(e) => setLiqFair(Number(e.target.value))}
                    className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-[var(--muted)]">Spread (2â€“98)</span>
                  <input
                    type="number"
                    min={2}
                    max={98}
                    value={liqSpread}
                    onChange={(e) => setLiqSpread(Number(e.target.value))}
                    className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-[var(--muted)]">Quote size</span>
                  <input
                    type="number"
                    min={1}
                    value={liqSize}
                    onChange={(e) => setLiqSize(Number(e.target.value))}
                    className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2.5"
                  />
                </label>
                <label className="space-y-1">
                  <span className="font-bold text-[var(--muted)]">Inventory cap</span>
                  <input
                    type="number"
                    min={1}
                    value={liqCap}
                    onChange={(e) => setLiqCap(Number(e.target.value))}
                    className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2.5"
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
                  className="h-9 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2.5"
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
                  <div className="rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] p-3 font-mono text-xs">
                    Secret: {totpSecret.secret}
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
                      className="h-9 flex-1 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs"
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
                  <span className="font-bold text-[var(--text)]">
                    {formatMoney(settings.fee, locale)}
                  </span>
                  <span>Dispute window</span>
                  <span className="font-bold text-[var(--text)]">
                    {Math.round(settings.dispute_window_seconds / 3600)}h
                  </span>
                  <span>Payment adapter</span>
                  <span className="font-bold text-[var(--text)]">{settings.payment_provider}</span>
                  <span>Team & league logos</span>
                  <button
                    type="button"
                    onClick={async () => {
                      const enabled = !settings.logos_enabled;
                      try {
                        await services.http.post('/api/admin/settings/logos', { enabled });
                        setSettings({ ...settings, logos_enabled: enabled });
                        localStorage.setItem('esekoko_logos_enabled', String(enabled));
                        window.dispatchEvent(new Event('esekoko-logo-setting'));
                        onNotify(enabled ? 'Team and league logos enabled.' : 'Logos disabled; text badges are active.');
                      } catch (error) {
                        onNotify(error instanceof Error ? error.message : 'Could not update logo setting.');
                      }
                    }}
                    className="justify-self-start rounded-[6px] border border-[var(--line)] px-2 py-1 text-[11px] font-bold text-[var(--text)]"
                  >
                    {settings.logos_enabled ? 'On' : 'Off'}
                  </button>
                </div>
              </section>
            )}
          </div>

          <section className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
            <div className="flex items-center justify-between border-b border-[var(--line)] px-5 py-3.5">
              <div className="text-sm font-extrabold text-[var(--text)]">
                Data sources
              </div>
              {developmentMode && dataSourceRegistry.dummy && (
                <div className="flex items-center gap-2">
                  <input
                    aria-label="Dummy source label"
                    value={newDataSourceLabel}
                    onChange={(event) => setNewDataSourceLabel(event.target.value)}
                    className="h-8 w-32 rounded-[6px] border border-[var(--line)] bg-[var(--field)] px-2 text-[11px]"
                  />
                  <input
                    aria-label="Dummy source secret"
                    type="password"
                    value={newDataSourceToken}
                    onChange={(event) => setNewDataSourceToken(event.target.value)}
                    placeholder="Demo secret"
                    className="h-8 w-28 rounded-[6px] border border-[var(--line)] bg-[var(--field)] px-2 text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await services.http.post('/api/admin/data-sources', {
                          source_key: 'dummy',
                          name: 'Dummy source',
                          enabled: true,
                          config: { label: newDataSourceLabel, api_token: newDataSourceToken },
                        });
                        await loadIntegrations();
                        onNotify('Dummy data source created.');
                      } catch (error) {
                        onNotify(error instanceof Error ? error.message : 'Could not create data source.');
                      }
                    }}
                    className="h-8 rounded-[6px] bg-[var(--primary)] px-3 text-[11px] font-bold text-[var(--on-primary)]"
                  >
                    Add dummy
                  </button>
                </div>
              )}
              {dataSourceRegistry.sportscore && (
                <div className="flex items-center gap-2 border-t border-[var(--line)] px-5 py-3">
                  <span className="text-xs font-bold text-[var(--text)]">SportScore</span>
                  <input
                    aria-label="SportScore competition slug"
                    value={sportScoreSlug}
                    onChange={(event) => setSportScoreSlug(event.target.value)}
                    className="h-8 w-64 rounded-[6px] border border-[var(--line)] bg-[var(--field)] px-2 text-[11px]"
                  />
                  <input
                    aria-label="SportScore daily request limit"
                    type="number"
                    min={1}
                    value={sportScoreLimit}
                    onChange={(event) => setSportScoreLimit(Number(event.target.value) || 3000)}
                    className="h-8 w-24 rounded-[6px] border border-[var(--line)] bg-[var(--field)] px-2 text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        await services.http.post('/api/admin/data-sources', {
                          source_key: 'sportscore',
                          name: 'SportScore NBA',
                          enabled: true,
                          config: { competition_slug: sportScoreSlug },
                          request_limit: sportScoreLimit,
                        });
                        await loadIntegrations();
                        onNotify('SportScore data source added.');
                      } catch (error) {
                        onNotify(error instanceof Error ? error.message : 'Could not add SportScore.');
                      }
                    }}
                    className="h-8 rounded-[6px] border border-[var(--line)] px-3 text-[11px] font-bold"
                  >
                    Add SportScore
                  </button>
                </div>
              )}
            </div>
            {dataSources.length === 0 ? (
              <div className="px-5 py-5 text-xs text-[var(--muted)]">
                No framework data sources configured.
              </div>
            ) : (
              <div className="divide-y divide-[var(--line)]">
                {dataSources.map((source) => (
                  <div key={source.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5">
                    <div className="text-xs">
                      <div className="font-bold text-[var(--text)]">{source.name}</div>
                      <div className="text-[var(--muted)]">
                        {source.source_key} · {source.health}
                      </div>
                      <div className="text-[var(--muted)]">
                        Requests used today: {source.requests_used_today} / {source.request_limit}
                      </div>
                      {source.source_key === 'sportscore' && (
                        <div className="mt-1 flex items-center gap-2">
                          <input
                            aria-label="Configured SportScore daily cap"
                            type="number"
                            min={1}
                            defaultValue={source.request_limit}
                            id={`source-limit-${source.id}`}
                            className="h-7 w-24 rounded-[6px] border border-[var(--line)] bg-[var(--field)] px-2 text-[11px]"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              const input = document.getElementById(`source-limit-${source.id}`) as HTMLInputElement | null;
                              try {
                                await services.http.put(`/api/admin/data-sources/${source.id}`, {
                                  source_key: source.source_key,
                                  name: source.name,
                                  enabled: source.enabled,
                                  config: source.config,
                                  request_limit: Number(input?.value) || 3000,
                                });
                                await loadIntegrations();
                                onNotify('Source request limit saved.');
                              } catch (error) {
                                onNotify(error instanceof Error ? error.message : 'Could not save request limit.');
                              }
                            }}
                            className="h-7 rounded-[6px] border border-[var(--line)] px-2 text-[11px] font-bold"
                          >
                            Save cap
                          </button>
                        </div>
                      )}
                      <div className="text-[var(--muted)]">
                        Next run: {source.next_run ? new Date(source.next_run * 1000).toLocaleString() : 'Not scheduled'}
                      </div>
                      <div className="text-[var(--muted)]">
                        Last success: {source.last_success ? new Date(source.last_success * 1000).toLocaleString() : 'Never'}
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await services.http.post(`/api/admin/data-sources/${source.id}/test`);
                            await loadIntegrations();
                            onNotify('Data source test passed.');
                          } catch (error) {
                            onNotify(error instanceof Error ? error.message : 'Test failed.');
                          }
                        }}
                        className="h-7 rounded-[6px] border border-[var(--line)] px-2.5 text-[11px] font-bold"
                      >
                        Test
                      </button>
                      <button
                        type="button"
                        aria-expanded={selectedDataSourceRuns?.sourceId === source.id}
                        onClick={async () => {
                          try {
                            await services.http.post(`/api/admin/data-sources/${source.id}/sync`);
                            await loadIntegrations();
                            onNotify('Dummy sync completed.');
                          } catch (error) {
                            onNotify(error instanceof Error ? error.message : 'Sync failed.');
                          }
                        }}
                        className="h-7 rounded-[6px] border border-[var(--line)] px-2.5 text-[11px] font-bold"
                      >
                        Sync now
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (selectedDataSourceRuns?.sourceId === source.id) {
                            setSelectedDataSourceRuns(null);
                            return;
                          }
                          try {
                            const runs = await services.http.get<Array<Record<string, unknown>>>(
                              `/api/admin/data-sources/${source.id}/runs`
                            );
                            setSelectedDataSourceRuns({ sourceId: source.id, runs });
                          } catch (error) {
                            onNotify(error instanceof Error ? error.message : 'Could not load run history.');
                          }
                        }}
                        className="h-7 rounded-[6px] border border-[var(--line)] px-2.5 text-[11px] font-bold"
                      >
                        {selectedDataSourceRuns?.sourceId === source.id ? 'Hide runs' : 'Runs'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            {selectedDataSourceRuns && (
              <div className="border-t border-[var(--line)] bg-[var(--surface-subtle)] px-5 py-3 text-[11px]">
                <div className="flex items-center justify-between">
                  <div className="font-bold text-[var(--text)]">
                    Latest run history
                  </div>
                  <span className="text-[var(--muted)]">
                    Latest {selectedDataSourceRuns.runs.length}
                  </span>
                </div>
                <div className="mt-2 max-h-64 overflow-y-auto pr-1">
                  {selectedDataSourceRuns.runs.map((run, index) => (
                    <div
                      key={index}
                      className="mb-1.5 grid gap-0.5 rounded-[7px] border border-[var(--line)] bg-[var(--surface)] px-3 py-2 text-[var(--muted)]"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="font-bold text-[var(--text)]">
                          {String(run.job_type)}
                        </span>
                        <span className={run.outcome === 'success'
                          ? 'font-bold text-[var(--primary)]'
                          : 'font-bold text-[var(--no)]'}>
                          {String(run.outcome)}
                        </span>
                      </div>
                      <span>
                        {run.started ? new Date(Number(run.started) * 1000).toLocaleString() : '—'}
                        {' · '}{run.started && run.ended
                          ? `${Math.max(0, Number(run.ended) - Number(run.started)).toFixed(1)}s`
                          : '—'}
                        {' · '}{String(run.requests_used ?? 0)} req
                        {' · '}{String(run.records_changed ?? 0)} changed
                      </span>
                      {run.error ? <span>Error: {String(run.error)}</span> : null}
                    </div>
                  ))}
                  {selectedDataSourceRuns.runs.length === 0 && (
                    <div className="py-3 text-center text-[var(--muted)]">No runs yet.</div>
                  )}
                </div>
              </div>
            )}
          </section>

          {/* Data Connectors */}
          <div className="hidden grid-cols-1 gap-6 lg:grid-cols-[1.2fr_1fr]">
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
                        className="h-7 rounded-[6px] border border-[var(--line)] px-2.5 text-[11px] font-bold hover:bg-[var(--field)]"
                      >
                        Runs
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
                      Market #{p.market_id} â†’ <strong>{p.proposed_outcome.toUpperCase()}</strong> (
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
                    value={hookSecret}
                    onChange={(e) => setHookSecret(e.target.value)}
                    placeholder="Signing secret"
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
                      onNotify('API key created â€” copy it now.');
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
                    className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs"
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
                <div className="rounded-[8px] border border-[var(--primary)]/30 bg-[var(--primary)]/10 p-3 font-mono text-xs text-[var(--text)]">
                  Copy key once: <strong>{createdKeyToken}</strong>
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
                        {k.name} <span className="font-mono text-[var(--muted)]">({k.prefix}â€¦)</span>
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
