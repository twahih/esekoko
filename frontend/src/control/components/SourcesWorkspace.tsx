import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Download, Pencil, Plus, RefreshCw, ShieldAlert } from 'lucide-react';
import {
  ControlApi,
  formatApiError,
  isApiStatus,
  isStepUpRequiredError,
  type AdminProfile,
  type AutomationGatesResponse,
  type ConnectorProposalRow,
  type ConnectorRegistryDef,
  type ConnectorRunRow,
  type ConnectorsResponse,
  type DataSourceInstance,
  type DataSourceRegistryDef,
  type DataSourceSchemaField,
  type EvidenceRow,
  type EvidenceVerifyResponse,
  type MarketCatalogRow,
  type ObservationRow,
  type SourceRunRow,
  type StepUpResponse,
} from '../controlApi';
import {
  formatEpoch,
  formatSourceName,
  humanizeStatus,
  sideTextTone,
  statusTextTone,
} from '../format';
import { hasCapability } from '../roles';
import type { ParsedControlRoute } from '../routes';
import { StepUpModal } from './StepUpModal';
import { ModalShell, PageHeader, StatusBanner } from './ui';
import { UnifiedSourcesView } from './UnifiedSourcesView';

interface SourcesWorkspaceProps {
  route: ParsedControlRoute;
  api: ControlApi;
  admin: AdminProfile;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
  onAdminUpdated?: (admin: AdminProfile) => void;
}

const SOURCE_TABS = [
  { label: 'Sources', path: '/control/sources', section: null },
  { label: 'Imported data', path: '/control/sources/observations', section: 'observations' },
  { label: 'Evidence archive', path: '/control/sources/evidence', section: 'evidence' },
  { label: 'Automation', path: '/control/sources/gates', section: 'gates' },
  { label: 'Connectors', path: '/control/sources/connectors', section: 'connectors' },
];

const CPI_CHECKLIST_ITEMS = [
  { key: 'urban_index_confirmed', label: 'Urban CPI (not Rural or Overall) selected' },
  { key: 'base_year_confirmed', label: 'Base year verified (February 2014 = 100)' },
  { key: 'html_pdf_parity_confirmed', label: 'NISR HTML page and English PDF figures match (0.0 pp)' },
  { key: 'threshold_inequality_confirmed', label: 'Exact threshold / half-open bucket boundary verified' },
  { key: 'first_release_confirmed', label: 'First-published vintage confirmed (ignore later revisions)' },
] as const;

type CpiChecklistKey = (typeof CPI_CHECKLIST_ITEMS)[number]['key'];

function emptyCpiChecklist(): Record<CpiChecklistKey, boolean> {
  return {
    urban_index_confirmed: false,
    base_year_confirmed: false,
    html_pdf_parity_confirmed: false,
    threshold_inequality_confirmed: false,
    first_release_confirmed: false,
  };
}

const WEATHER_CHECKLIST_ITEMS = [
  { key: 'official_meteo_season_confirmed', label: 'Official Meteo Rwanda / Open-Meteo period confirmed' },
  { key: 'kigali_station_coordinates_confirmed', label: 'Kigali coordinates verified (-1.9441, 30.0619)' },
  { key: 'normal_baseline_mm_confirmed', label: 'Rainfall unit (mm) and baseline threshold confirmed' },
] as const;

type WeatherChecklistKey = (typeof WEATHER_CHECKLIST_ITEMS)[number]['key'];

function emptyWeatherChecklist(): Record<WeatherChecklistKey, boolean> {
  return {
    official_meteo_season_confirmed: false,
    kigali_station_coordinates_confirmed: false,
    normal_baseline_mm_confirmed: false,
  };
}

const CULTURE_CHECKLIST_ITEMS = [
  { key: 'official_source_confirmed', label: 'Official Culture data source URL or verified snapshot confirmed' },
  { key: 'measurement_window_verified', label: 'Measurement period / release window matches market rules' },
  { key: 'methodology_and_region_confirmed', label: 'Metric methodology & region (global vs Rwanda) confirmed' },
] as const;

type CultureChecklistKey = (typeof CULTURE_CHECKLIST_ITEMS)[number]['key'];

function emptyCultureChecklist(): Record<CultureChecklistKey, boolean> {
  return {
    official_source_confirmed: false,
    measurement_window_verified: false,
    methodology_and_region_confirmed: false,
  };
}

function defaultCategoryForSource(source: string): string {
  const s = source.toLowerCase();
  if (s === 'culture_feed' || s.includes('culture')) return 'Culture';
  if (s === 'open_meteo' || s.includes('meteo') || s.includes('weather')) return 'Weather & farming';
  if (s === 'bnr_fx' || s === 'bnr_cbr') return 'Finance';
  if (s === 'rse') return 'Companies';
  return 'Economy';
}

function defaultThresholdsForValue(raw: string | number, source: string): string {
  const num = Number(String(raw).trim());
  if (!Number.isFinite(num)) return '';
  if (source.toLowerCase() === 'open_meteo') {
    const base = Math.max(0, Math.round(num));
    const step = base >= 50 ? 20 : base >= 10 ? 5 : 2;
    const low = Math.max(0, base - step);
    return low === base ? `${base}, ${base + step}` : `${low}, ${base}, ${base + step}`;
  }
  return String(Number(num.toFixed(2)));
}

function isFixtureSummaryRow(o: ObservationRow): boolean {
  const unit = String(o.unit || '').trim().toLowerCase();
  const code = String(o.series_code || '');
  return (
    unit === 'count' ||
    code.startsWith('RWA.SPORTS.RPL.FIXTURES') ||
    code.startsWith('RWA.SPORTS.RPL.STANDINGS')
  );
}

function buildConfigPayload(
  schema: DataSourceSchemaField[],
  values: Record<string, string>
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const field of schema) {
    const raw = values[field.key] ?? '';
    if (field.type === 'number') {
      out[field.key] = raw.trim() === '' ? '' : Number(raw);
    } else {
      out[field.key] = raw;
    }
  }
  return out;
}

function DynamicSchemaFields({
  schema,
  values,
  onChange,
  isEditing,
}: {
  schema: DataSourceSchemaField[];
  values: Record<string, string>;
  onChange: (key: string, val: string) => void;
  isEditing: boolean;
}) {
  if (schema.length === 0) {
    return (
      <p className="text-[12px] text-[var(--cc-muted)]">
        No extra configuration parameters are required for this source type.
      </p>
    );
  }
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {schema.map((field) => (
        <div key={field.key}>
          <label className="block text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)] mb-1">
            {field.label}
            {field.required ? ' *' : ''}
          </label>
          {field.type === 'select' ? (
            <select
              required={Boolean(field.required)}
              value={values[field.key] ?? field.options?.[0] ?? ''}
              onChange={(e) => onChange(field.key, e.target.value)}
              className="cc-input w-full h-8 px-2.5 text-[12px]"
            >
              {(field.options ?? []).map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          ) : (
            <input
              type={
                field.type === 'secret'
                  ? 'password'
                  : field.type === 'number'
                    ? 'number'
                    : field.type === 'url'
                      ? 'url'
                      : 'text'
              }
              required={Boolean(field.required) && !(isEditing && field.type === 'secret')}
              value={values[field.key] ?? ''}
              onChange={(e) => onChange(field.key, e.target.value)}
              placeholder={
                isEditing && field.type === 'secret'
                  ? '******** (leave unchanged to keep stored secret)'
                  : ''
              }
              className="cc-input w-full h-8 px-2.5 text-[12px]"
            />
          )}
        </div>
      ))}
    </div>
  );
}

export function SourcesWorkspace({
  route,
  api,
  admin,
  onNavigate,
  onDataChanged,
  onAdminUpdated,
}: SourcesWorkspaceProps) {
  const canConfigSources = hasCapability(admin, 'sources_config');
  const canRunSources = hasCapability(admin, 'sources_run');
  const canPropose = hasCapability(admin, 'determination_propose');
  const canToggleGates = hasCapability(admin, 'automation_gates_write');
  const canMpcHalt = hasCapability(admin, 'pre_mpc_halt');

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
        title="Data Sources"
        subtitle="Manage official market-data feeds, run imports, inspect imported data and evidence, and review automation rules."
      />

      <div className="flex flex-wrap items-center gap-1 border-b border-[var(--cc-border)] pb-2">
        {SOURCE_TABS.map((tab) => {
          const active =
            route.section === tab.section ||
            (tab.section === null && (route.section === 'nisr-cpi' || route.section === 'rwanda'));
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

      {route.section === 'observations' ? (
        <ObservationsView
          api={api}
          canRun={canRunSources}
          canPropose={canPropose}
          canCreateMarkets={hasCapability(admin, 'market_write')}
          onNavigate={onNavigate}
          onDataChanged={onDataChanged}
        />
      ) : route.section === 'evidence' ? (
        <EvidenceArchiveView api={api} canRun={canRunSources || canPropose} />
      ) : route.section === 'gates' ? (
        <AutomationGatesView
          api={api}
          canToggleGates={canToggleGates}
          onDataChanged={onDataChanged}
          onStepUpVerified={handleStepUpVerified}
        />
      ) : route.section === 'connectors' ? (
        <ConnectorsView
          api={api}
          canConfig={canConfigSources}
          canPropose={canPropose}
          onDataChanged={onDataChanged}
        />
      ) : (
        <UnifiedSourcesView
          api={api}
          admin={admin}
          initialSourceKey={
            route.section === 'nisr-cpi'
              ? 'nisr_cpi'
              : route.section === 'rwanda'
                ? 'rpl_official'
                : (route.query.get('source') ?? undefined)
          }
          onNavigate={onNavigate}
          onDataChanged={onDataChanged}
        />
      )}
    </div>
  );
}

function RegistryAndRunsView({
  api,
  canConfig,
  onDataChanged,
}: {
  api: ControlApi;
  canConfig: boolean;
  onDataChanged: () => void;
}) {
  const [registry, setRegistry] = useState<Record<string, DataSourceRegistryDef>>({});
  const [instances, setInstances] = useState<DataSourceInstance[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [runs, setRuns] = useState<SourceRunRow[]>([]);
  const [outcomeFilter, setOutcomeFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [runsLoading, setRunsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DataSourceInstance | null>(null);
  const [formKey, setFormKey] = useState('sportscore');
  const [formName, setFormName] = useState('');
  const [formEnabled, setFormEnabled] = useState(true);
  const [formLimit, setFormLimit] = useState('3000');
  const [formConfig, setFormConfig] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [formBusy, setFormBusy] = useState(false);

  const registryKeys = Object.keys(registry).filter((k) => k !== 'dummy');
  const addedSourceKeys = new Set(instances.map((i) => i.source_key));
  const availableRegistryKeys = registryKeys.filter((k) => !addedSourceKeys.has(k));
  const activeDef = registry[formKey];

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDataSources();
      setRegistry(res.registry ?? {});
      setInstances(res.instances ?? []);
      setSelectedId((prev) =>
        prev && res.instances.some((i) => i.id === prev) ? prev : (res.instances[0]?.id ?? null)
      );
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  const loadRuns = useCallback(async () => {
    if (!selectedId) {
      setRuns([]);
      return;
    }
    setRunsLoading(true);
    try {
      const res = await api.listSourceRunsV2(selectedId, {
        outcome: outcomeFilter || undefined,
        limit: 25,
      });
      setRuns(res.items);
    } catch {
      setRuns([]);
    } finally {
      setRunsLoading(false);
    }
  }, [api, selectedId, outcomeFilter]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    loadRuns();
  }, [loadRuns]);

  function openCreate() {
    if (availableRegistryKeys.length === 0) {
      setNotice('All available data sources have already been added.');
      return;
    }
    const firstKey = availableRegistryKeys[0] ?? '';
    const def = registry[firstKey];
    setEditing(null);
    setFormKey(firstKey);
    setFormName('');
    setFormEnabled(true);
    setFormLimit(String(def?.request_limits?.requests_per_day ?? 3000));
    setFormConfig({});
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(inst: DataSourceInstance) {
    const initial: Record<string, string> = {};
    for (const [k, v] of Object.entries(inst.config ?? {})) {
      initial[k] = v === null || v === undefined ? '' : String(v);
    }
    setEditing(inst);
    setFormKey(inst.source_key);
    setFormName(inst.name);
    setFormEnabled(inst.enabled);
    setFormLimit(String(inst.request_limit));
    setFormConfig(initial);
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    if (!editing && (!formKey || addedSourceKeys.has(formKey))) {
      setFormError('This data source is already added. Edit the existing source instead.');
      return;
    }
    const limitNum = Number(formLimit);
    if (!Number.isInteger(limitNum) || limitNum < 1) {
      setFormError('Daily request limit must be a positive integer.');
      return;
    }
    const schema = activeDef?.schema ?? [];
    const payloadConfig = buildConfigPayload(schema, formConfig);
    if (editing) {
      for (const secretKey of activeDef?.secret_fields ?? []) {
        const val = payloadConfig[secretKey];
        if (val === '' || val === undefined) {
          payloadConfig[secretKey] = '********';
        }
      }
    }
    setFormBusy(true);
    try {
      if (editing) {
        await api.updateDataSource(editing.id, {
          source_key: editing.source_key,
          name: formName.trim(),
          enabled: formEnabled,
          config: payloadConfig,
          request_limit: limitNum,
        });
        setNotice(`Updated data source #${editing.id} (${formName.trim()}).`);
      } else {
        const res = await api.createDataSource({
          source_key: formKey,
          name: formName.trim(),
          enabled: formEnabled,
          config: payloadConfig,
          request_limit: limitNum,
        });
        setNotice(`Created data source #${res.id} (${formName.trim()}).`);
        setSelectedId(res.id);
      }
      setModalOpen(false);
      await load();
      onDataChanged();
    } catch (err) {
      setFormError(formatApiError(err));
    } finally {
      setFormBusy(false);
    }
  }

  async function handleToggleEnabled(inst: DataSourceInstance) {
    setBusyId(inst.id);
    setError(null);
    setNotice(null);
    try {
      await api.updateDataSource(inst.id, {
        source_key: inst.source_key,
        name: inst.name,
        enabled: !inst.enabled,
        config: { ...(inst.config ?? {}) },
        request_limit: inst.request_limit,
      });
      setNotice(`Data source #${inst.id} ${!inst.enabled ? 'enabled' : 'disabled'}.`);
      await load();
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusyId(null);
    }
  }

  async function handleTest(sourceId: number) {
    setBusyId(sourceId);
    setError(null);
    setNotice(null);
    try {
      await api.testDataSource(sourceId);
      setNotice(`Connectivity check succeeded for source #${sourceId}.`);
      await load();
      await loadRuns();
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusyId(null);
    }
  }

  async function handleSync(sourceId: number) {
    setBusyId(sourceId);
    setError(null);
    setNotice(null);
    try {
      const res = await api.syncDataSource(sourceId);
      setNotice(`Manual sync completed for source #${sourceId}: ${JSON.stringify(res)}`);
      await load();
      await loadRuns();
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusyId(null);
    }
  }

  async function handleLiveSync(sourceId: number) {
    setBusyId(sourceId);
    setError(null);
    setNotice(null);
    try {
      const res = await api.syncDataSourceLive(sourceId);
      setNotice(`Live sync completed for source #${sourceId}: ${JSON.stringify(res)}`);
      await load();
      await loadRuns();
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] text-[var(--cc-muted)]">
          {registryKeys.length} registered source type(s). Disable a source to pause scheduling while preserving historical sync records.
        </p>
        <div className="flex items-center gap-2">
          {canConfig && (
            <button
              type="button"
              disabled={!loading && registryKeys.length > 0 && availableRegistryKeys.length === 0}
              onClick={openCreate}
              className="cc-btn-primary h-8 px-3 text-[12px] inline-flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {!loading && registryKeys.length > 0 && availableRegistryKeys.length === 0
                ? 'All sources added'
                : 'Add data source'}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              load();
              loadRuns();
            }}
            className="cc-btn-secondary h-8 px-2.5 text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {notice && (
        <StatusBanner tone="ok">
          <span className="break-words">{notice}</span>
        </StatusBanner>
      )}
      {error && <StatusBanner tone="error">{error}</StatusBanner>}

      <div className="cc-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 py-2.5">Source</th>
                <th className="px-4 py-2.5">Feed key</th>
                <th className="px-4 py-2.5">Health</th>
                <th className="px-4 py-2.5 text-right">Requests today</th>
                <th className="px-4 py-2.5">Last success</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[var(--cc-muted)]">
                    Loading registered data sources…
                  </td>
                </tr>
              ) : instances.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[var(--cc-muted)]">
                    No data sources configured yet.
                  </td>
                </tr>
              ) : (
                instances.map((s) => (
                  <tr
                    key={s.id}
                    onClick={() => setSelectedId(s.id)}
                    className={`cursor-pointer cc-table-row ${
                      selectedId === s.id ? 'bg-[var(--cc-surface-subtle)]' : ''
                    }`}
                  >
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-[var(--cc-ink)]">
                        {formatSourceName(s.source_key, s.name)}
                        {!s.enabled && (
                          <span className="ml-2 text-[10px] font-semibold uppercase text-[var(--cc-subtle)]">
                            Disabled
                          </span>
                        )}
                      </div>
                      {s.last_error && (
                        <div className="text-[11px] text-[var(--cc-critical)] max-w-[300px] truncate">
                          {s.last_error}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 cc-mono text-[var(--cc-muted)]">{s.source_key}</td>
                    <td className={`px-4 py-2.5 font-medium ${statusTextTone(s.health)}`}>
                      {humanizeStatus(s.health)}
                    </td>
                    <td className="px-4 py-2.5 text-right cc-mono text-[var(--cc-ink)]">
                      {s.requests_used_today} / {s.request_limit}
                    </td>
                    <td className="px-4 py-2.5 cc-mono text-[var(--cc-subtle)] whitespace-nowrap">
                      {formatEpoch(s.last_success)}
                    </td>
                    <td
                      className="px-4 py-2.5 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {canConfig ? (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyId === s.id}
                            onClick={() => handleTest(s.id)}
                            className="cc-btn-secondary h-7 px-2 text-[11px] disabled:opacity-50 cursor-pointer"
                          >
                            Test
                          </button>
                          <button
                            type="button"
                            disabled={busyId === s.id}
                            onClick={() => handleSync(s.id)}
                            className="cc-btn-secondary h-7 px-2 text-[11px] disabled:opacity-50 cursor-pointer"
                          >
                            Sync
                          </button>
                          {s.source_key === 'sportscore' && (
                            <button
                              type="button"
                              disabled={busyId === s.id}
                              onClick={() => handleLiveSync(s.id)}
                              className="cc-btn-secondary h-7 px-2 text-[11px] text-[var(--cc-info)] disabled:opacity-50 cursor-pointer"
                            >
                              Live sync
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busyId === s.id}
                            onClick={() => openEdit(s)}
                            className="cc-btn-secondary h-7 px-2 text-[11px] disabled:opacity-50 inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={busyId === s.id}
                            onClick={() => handleToggleEnabled(s)}
                            className="cc-btn-secondary h-7 px-2 text-[11px] text-[var(--cc-muted)] disabled:opacity-50 cursor-pointer"
                          >
                            {s.enabled ? 'Disable' : 'Enable'}
                          </button>
                        </div>
                      ) : (
                        <span className="text-[var(--cc-subtle)]">View</span>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selectedId && (
        <div className="cc-card overflow-hidden">
          <div className="px-4 py-3 cc-card-header flex flex-wrap items-center justify-between gap-2">
            <span className="text-[13px] font-bold text-[var(--cc-ink)]">
              Recent sync runs — Source #{selectedId}
            </span>
            <select
              aria-label="Filter sync runs by outcome"
              value={outcomeFilter}
              onChange={(e) => setOutcomeFilter(e.target.value)}
              className="cc-input h-7 px-2 text-[12px]"
            >
              <option value="">All outcomes</option>
              <option value="success">Success</option>
              <option value="error">Error</option>
            </select>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                  <th className="px-4 py-2.5">Run</th>
                  <th className="px-4 py-2.5">Job</th>
                  <th className="px-4 py-2.5">Outcome</th>
                  <th className="px-4 py-2.5 text-right">HTTP</th>
                  <th className="px-4 py-2.5 text-right">Reqs</th>
                  <th className="px-4 py-2.5 text-right">Changed</th>
                  <th className="px-4 py-2.5">Error</th>
                  <th className="px-4 py-2.5">Started</th>
                  <th className="px-4 py-2.5">Ended</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="cc-table-body text-[12px]">
                {runsLoading ? (
                  <tr>
                    <td colSpan={10} className="px-4 py-6 text-center text-[var(--cc-muted)]">
                      Loading runs…
                    </td>
                  </tr>
                ) : runs.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-4 py-6 text-center text-[var(--cc-muted)]">
                      No sync runs recorded for this source.
                    </td>
                  </tr>
                ) : (
                  runs.map((r) => (
                    <tr key={r.id} className="cc-table-row">
                      <td className="px-4 py-2.5 cc-mono text-[var(--cc-subtle)]">#{r.id}</td>
                      <td className="px-4 py-2.5 text-[var(--cc-ink)]">{r.job_type}</td>
                      <td className={`px-4 py-2.5 font-medium ${statusTextTone(r.outcome ?? '')}`}>
                        {humanizeStatus(r.outcome)}
                      </td>
                      <td className="px-4 py-2.5 text-right cc-mono text-[var(--cc-muted)]">
                        {r.http_status ?? '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right cc-mono text-[var(--cc-muted)]">
                        {r.requests_used ?? '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right cc-mono text-[var(--cc-muted)]">
                        {r.records_changed ?? r.records_written ?? '—'}
                      </td>
                      <td className="px-4 py-2.5 text-[var(--cc-critical)] max-w-[260px] truncate">
                        {r.error || '—'}
                      </td>
                      <td className="px-4 py-2.5 cc-mono text-[var(--cc-subtle)] whitespace-nowrap">
                        {formatEpoch(r.started ?? r.created)}
                      </td>
                      <td className="px-4 py-2.5 cc-mono text-[var(--cc-subtle)] whitespace-nowrap">
                        {formatEpoch(r.ended ?? r.finished)}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        {canConfig && r.outcome === 'error' ? (
                          <button
                            type="button"
                            disabled={busyId === r.source_id}
                            onClick={() => handleSync(r.source_id)}
                            className="cc-btn-secondary h-7 px-2 text-[11px] disabled:opacity-50 cursor-pointer"
                          >
                            Retry sync
                          </button>
                        ) : (
                          <span className="text-[var(--cc-subtle)]">—</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <ModalShell
        open={modalOpen}
        title={editing ? `Edit data source #${editing.id}` : 'Add data source'}
        onClose={() => setModalOpen(false)}
        maxWidthClass="max-w-[560px]"
      >
        <form onSubmit={handleSave} className="space-y-3 text-[12px]">
          {formError && <StatusBanner tone="error">{formError}</StatusBanner>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)] mb-1">
                Source type *
              </label>
              <select
                disabled={Boolean(editing)}
                value={formKey}
                onChange={(e) => {
                  const nextKey = e.target.value;
                  setFormKey(nextKey);
                  setFormConfig({});
                  const def = registry[nextKey];
                  if (def?.request_limits?.requests_per_day) {
                    setFormLimit(String(def.request_limits.requests_per_day));
                  }
                }}
                className="cc-input w-full h-8 px-2.5"
              >
                {(editing ? [editing.source_key] : availableRegistryKeys).map((k) => (
                  <option key={k} value={k}>
                    {registry[k]?.name ?? k}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)] mb-1">
                Display name *
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="e.g. SportScore NBA"
                className="cc-input w-full h-8 px-2.5"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)] mb-1">
                Daily request cap *
              </label>
              <input
                type="number"
                required
                min={1}
                value={formLimit}
                onChange={(e) => setFormLimit(e.target.value)}
                className="cc-input w-full h-8 px-2.5 cc-mono"
              />
            </div>
            <label className="inline-flex items-center gap-2 h-8 text-[var(--cc-ink)] cursor-pointer">
              <input
                type="checkbox"
                checked={formEnabled}
                onChange={(e) => setFormEnabled(e.target.checked)}
              />
              Enabled for sync & scheduling
            </label>
          </div>

          <div className="pt-2 border-t border-[var(--cc-border)]">
            <DynamicSchemaFields
              schema={activeDef?.schema ?? []}
              values={formConfig}
              onChange={(key, val) => setFormConfig((prev) => ({ ...prev, [key]: val }))}
              isEditing={Boolean(editing)}
            />
          </div>

          <div className="pt-3 border-t border-[var(--cc-border)] flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="cc-btn-secondary h-8 px-3 text-[12px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={formBusy}
              className="cc-btn-primary h-8 px-3 text-[12px] disabled:opacity-60 cursor-pointer"
            >
              {formBusy ? 'Saving…' : editing ? 'Save changes' : 'Create source'}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

async function fileToBase64(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function NisrCpiOperatorView({
  api,
  canRun,
  onDataChanged,
}: {
  api: ControlApi;
  canRun: boolean;
  onDataChanged: () => void;
}) {
  const [period, setPeriod] = useState('2026-12');
  const [url, setUrl] = useState('');
  const [fetchRemote, setFetchRemote] = useState(false);
  const [dryRun, setDryRun] = useState(true);
  const [htmlFile, setHtmlFile] = useState<File | null>(null);
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Record<string, unknown> | null>(null);

  async function handleRun(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const payload: {
        period: string;
        url?: string;
        html_base64?: string;
        pdf_base64?: string;
        fetch_remote?: boolean;
        dry_run?: boolean;
      } = {
        period: period.trim(),
        fetch_remote: fetchRemote,
        dry_run: dryRun,
      };
      if (url.trim()) payload.url = url.trim();
      if (htmlFile) payload.html_base64 = await fileToBase64(htmlFile);
      if (pdfFile) payload.pdf_base64 = await fileToBase64(pdfFile);
      const res = await api.runNisrCpi(payload);
      setResult(res);
      if (!dryRun) onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="cc-card p-5 space-y-4">
        <div>
          <h2 className="text-[14px] font-bold text-[var(--cc-ink)]">
            NISR CPI operator-triggered runner
          </h2>
          <p className="text-[12px] text-[var(--cc-muted)] mt-0.5">
            Upload an HTML table and/or English PDF release (or specify a non-www URL for single fetch). Urban YoY is cross-checked across documents; mismatches block proposal.
          </p>
        </div>

        {error && <StatusBanner tone="error">{error}</StatusBanner>}

        <form onSubmit={handleRun} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)] mb-1">
                Period (YYYY-MM)
              </label>
              <input
                type="text"
                required
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
                className="cc-input w-full h-8 px-2.5 text-[12px] cc-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)] mb-1">
                Source URL (optional)
              </label>
              <input
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://statistics.gov.rw/..."
                className="cc-input w-full h-8 px-2.5 text-[12px]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)] mb-1">
                HTML document (optional)
              </label>
              <input
                type="file"
                accept=".html,.htm,text/html"
                onChange={(e) => setHtmlFile(e.target.files?.[0] ?? null)}
                className="w-full text-[12px] text-[var(--cc-muted)]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)] mb-1">
                English PDF document (optional)
              </label>
              <input
                type="file"
                accept=".pdf,application/pdf"
                onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
                className="w-full text-[12px] text-[var(--cc-muted)]"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-[12px] text-[var(--cc-ink)]">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={dryRun}
                onChange={(e) => setDryRun(e.target.checked)}
              />
              Dry run (parse & cross-check without writing observation)
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={fetchRemote}
                onChange={(e) => setFetchRemote(e.target.checked)}
              />
              Fetch remote URL once
            </label>
          </div>

          <button
            type="submit"
            disabled={!canRun || busy}
            className="cc-btn-primary h-8 px-4 text-[12px] disabled:opacity-50 cursor-pointer"
          >
            {busy ? 'Running parser…' : dryRun ? 'Run dry-run parse' : 'Run & record observation'}
          </button>
          {!canRun && (
            <span className="ml-3 text-[12px] text-[var(--cc-subtle)]">
              Source-runner clearance required.
            </span>
          )}
        </form>
      </div>

      {result && (
        <div className="cc-card p-4">
          <div className="text-[12px] font-bold text-[var(--cc-ink)] mb-2">Parser output</div>
          <pre className="cc-card-subtle text-[11px] cc-mono text-[var(--cc-muted)] p-3 overflow-x-auto">
            {JSON.stringify(result, null, 2)}
          </pre>
        </div>
      )}
    </div>
  );
}

function RwandaSupplyOperatorsView({
  api,
  canRun,
  canMpcHalt,
  onDataChanged,
}: {
  api: ControlApi;
  canRun: boolean;
  canMpcHalt: boolean;
  onDataChanged: () => void;
}) {
  const [sourceKey, setSourceKey] = useState<
    'rpl' | 'bnr_fx' | 'bnr_cbr' | 'open_meteo' | 'rse' | 'worldbank' | 'culture'
  >('bnr_fx');
  const [period, setPeriod] = useState('2026-12');
  const [url, setUrl] = useState('');
  const [rawText, setRawText] = useState('');
  const [dryRun, setDryRun] = useState(true);
  const [fetchRemote, setFetchRemote] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Record<string, unknown> | null>(null);

  const [haltMarketId, setHaltMarketId] = useState('');
  const [haltReason, setHaltReason] = useState(
    'Scheduled pre-MPC communiqué trading halt (08:00 CAT)'
  );
  const [haltConfirming, setHaltConfirming] = useState(false);
  const [haltBusy, setHaltBusy] = useState(false);
  const [haltNotice, setHaltNotice] = useState<string | null>(null);
  const [haltError, setHaltError] = useState<string | null>(null);

  async function handleRun(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const body: Record<string, unknown> = {
        dry_run: dryRun,
        fetch_remote: fetchRemote,
      };
      if (sourceKey === 'rpl') {
        body.target = 'fixtures';
      } else if (sourceKey !== 'worldbank') {
        body.period = period.trim();
      }
      if (sourceKey === 'culture') {
        body.use_test_snapshot = !fetchRemote && !rawText.trim();
      }
      if (url.trim()) body.url = url.trim();
      if (rawText.trim()) {
        if (sourceKey === 'rse' || sourceKey === 'rpl') body.html_text = rawText;
        else body.raw_text = rawText;
      }
      const res = await api.runRwandaSource(sourceKey, body);
      setResult(res);
      if (!dryRun) onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  async function handleMpcHalt() {
    setHaltBusy(true);
    setHaltError(null);
    setHaltNotice(null);
    try {
      const mid = haltMarketId.trim() ? Number(haltMarketId.trim()) : undefined;
      const res = await api.bnrMpcHalt({
        market_id: mid && Number.isInteger(mid) && mid > 0 ? mid : undefined,
        reason: haltReason.trim(),
      });
      setHaltNotice(
        `Pre-MPC trading halt executed on market(s): ${
          res.halted.length > 0 ? res.halted.map((id) => `#${id}`).join(', ') : 'none matched'
        }.`
      );
      setHaltConfirming(false);
      onDataChanged();
    } catch (err) {
      setHaltError(formatApiError(err));
    } finally {
      setHaltBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="cc-card p-5 space-y-4">
        <h2 className="text-[14px] font-bold text-[var(--cc-ink)]">Rwanda supply operator runners</h2>
        {error && <StatusBanner tone="error">{error}</StatusBanner>}
        <form onSubmit={handleRun} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={sourceKey}
              onChange={(e) => setSourceKey(e.target.value as typeof sourceKey)}
              className="cc-input h-8 px-2.5 text-[12px]"
            >
              <option value="bnr_fx">BNR Official Exchange Rates</option>
              <option value="bnr_cbr">BNR Policy Rate (CBR)</option>
              <option value="rpl">Rwanda Premier League Official</option>
              <option value="open_meteo">Open-Meteo Kigali Weather</option>
              <option value="rse">Rwanda Stock Exchange</option>
              <option value="worldbank">World Bank Macro Indicators</option>
              <option value="culture">Culture &amp; Entertainment Feed</option>
            </select>
            {sourceKey !== 'worldbank' && sourceKey !== 'rpl' && (
              <input
                type="text"
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
                placeholder="Period (YYYY-MM)"
                className="cc-input h-8 px-2.5 text-[12px] cc-mono"
              />
            )}
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="Optional source URL"
              className="cc-input h-8 px-2.5 text-[12px]"
            />
          </div>
          <textarea
            rows={5}
            value={rawText}
            onChange={(e) => setRawText(e.target.value)}
            placeholder={
              sourceKey === 'rse' || sourceKey === 'rpl'
                ? 'Paste HTML payload…'
                : 'Paste JSON / CSV / text payload…'
            }
            className="cc-input w-full p-2.5 text-[12px] cc-mono"
          />
          <div className="flex flex-wrap items-center gap-5 text-[12px] text-[var(--cc-ink)]">
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={dryRun} onChange={(e) => setDryRun(e.target.checked)} />
              Dry run
            </label>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={fetchRemote}
                onChange={(e) => setFetchRemote(e.target.checked)}
              />
              Fetch remote URL (subject to automation controls)
            </label>
          </div>
          <button
            type="submit"
            disabled={!canRun || busy}
            className="cc-btn-primary h-8 px-4 text-[12px] disabled:opacity-50 cursor-pointer"
          >
            {busy ? 'Running…' : `Run ${formatSourceName(sourceKey)}`}
          </button>
        </form>
      </div>

      {result && (
        <div className="cc-card p-4">
          <pre className="cc-card-subtle text-[11px] cc-mono text-[var(--cc-muted)] p-3 overflow-x-auto">
            {JSON.stringify(result, null, 2)}
          </pre>
        </div>
      )}

      <div className="rounded-[8px] border border-[var(--cc-critical-border)] bg-[var(--cc-surface)] p-5 space-y-3">
        <div>
          <h2 className="text-[14px] font-bold text-[var(--cc-ink)]">Pre-MPC trading halt (BNR)</h2>
          <p className="text-[12px] text-[var(--cc-muted)] mt-0.5">
            Pauses open BNR policy rate / CBR markets and cancels all open resting orders ahead of the MPC communiqué. Leave Market ID blank to match all active BNR MPC markets.
          </p>
        </div>
        {haltNotice && <StatusBanner tone="ok">{haltNotice}</StatusBanner>}
        {haltError && <StatusBanner tone="error">{haltError}</StatusBanner>}
        <div className="grid grid-cols-1 sm:grid-cols-[160px_1fr] gap-3 text-[12px]">
          <input
            type="number"
            min={1}
            value={haltMarketId}
            onChange={(e) => setHaltMarketId(e.target.value)}
            placeholder="Market ID (optional)"
            className="cc-input h-8 px-2.5 cc-mono"
          />
          <input
            type="text"
            minLength={5}
            maxLength={500}
            value={haltReason}
            onChange={(e) => setHaltReason(e.target.value)}
            placeholder="Halt reason (min 5 characters)"
            className="cc-input h-8 px-2.5"
          />
        </div>
        {!haltConfirming ? (
          <button
            type="button"
            disabled={!canMpcHalt || haltReason.trim().length < 5}
            onClick={() => setHaltConfirming(true)}
            className="cc-btn-danger h-8 px-3.5 text-[12px] disabled:opacity-50 cursor-pointer"
          >
            Trigger pre-MPC halt
          </button>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] font-medium text-[var(--cc-critical)]">
              Confirm pausing trading & cancelling open orders?
            </span>
            <button
              type="button"
              disabled={haltBusy}
              onClick={handleMpcHalt}
              className="cc-btn-danger h-8 px-3 text-[12px] disabled:opacity-50 cursor-pointer"
            >
              {haltBusy ? 'Halting…' : 'Confirm halt'}
            </button>
            <button
              type="button"
              onClick={() => setHaltConfirming(false)}
              className="cc-btn-secondary h-8 px-3 text-[12px] cursor-pointer"
            >
              Cancel
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function ObservationsView({
  api,
  canRun,
  canPropose,
  canCreateMarkets,
  onNavigate,
  onDataChanged,
}: {
  api: ControlApi;
  canRun: boolean;
  canPropose: boolean;
  canCreateMarkets: boolean;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}) {
  const [sourceFilter, setSourceFilter] = useState('');
  const [periodFilter, setPeriodFilter] = useState('');
  const [rows, setRows] = useState<ObservationRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [history, setHistory] = useState<Array<string | null>>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [manualOpen, setManualOpen] = useState(false);
  const [mSource, setMSource] = useState('nisr_cpi');
  const [mSeries, setMSeries] = useState('CPI_URBAN_YOY');
  const [mPeriod, setMPeriod] = useState('2026-12');
  const [mValue, setMValue] = useState('');
  const [mMomValue, setMMomValue] = useState('');
  const [mUnit, setMUnit] = useState('pct_yoy');
  const [mUrl, setMUrl] = useState('');
  const [mRawId, setMRawId] = useState('');
  const [mBusy, setMBusy] = useState(false);
  const [mCaptureBusy, setMCaptureBusy] = useState(false);

  const [promoteObs, setPromoteObs] = useState<ObservationRow | null>(null);
  const [markets, setMarkets] = useState<MarketCatalogRow[]>([]);
  const [promoteMarketId, setPromoteMarketId] = useState('');
  const [promoteEvidenceCopy, setPromoteEvidenceCopy] = useState('');
  const [cpiChecklist, setCpiChecklist] = useState<Record<CpiChecklistKey, boolean>>(
    emptyCpiChecklist()
  );
  const [weatherChecklist, setWeatherChecklist] = useState<Record<WeatherChecklistKey, boolean>>(
    emptyWeatherChecklist()
  );
  const [cultureChecklist, setCultureChecklist] = useState<Record<CultureChecklistKey, boolean>>(
    emptyCultureChecklist()
  );
  const [promoteBusy, setPromoteBusy] = useState(false);
  const [promoteError, setPromoteError] = useState<string | null>(null);

  const [closingObsId, setClosingObsId] = useState<number | null>(null);
  const [createObs, setCreateObs] = useState<ObservationRow | null>(null);
  const [cmCategory, setCmCategory] = useState('Weather & farming');
  const [cmComparison, setCmComparison] = useState<'>=' | '>' | '<=' | '<' | '=='>('>=');
  const [cmThresholds, setCmThresholds] = useState('');
  const [cmGroupTitle, setCmGroupTitle] = useState('');
  const [cmTitleOverride, setCmTitleOverride] = useState('');
  const [cmInitialStatus, setCmInitialStatus] = useState<'draft' | 'open' | 'closed'>('closed');
  const [cmMutuallyExclusive, setCmMutuallyExclusive] = useState(false);
  const [cmBusy, setCmBusy] = useState(false);
  const [cmError, setCmError] = useState<string | null>(null);

  const load = useCallback(
    async (cur: string | null) => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.listObservationsV2({
          source: sourceFilter.trim() || undefined,
          period: periodFilter.trim() || undefined,
          limit: 25,
          cursor: cur ?? undefined,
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
    [api, sourceFilter, periodFilter]
  );

  useEffect(() => {
    setCursor(null);
    setHistory([]);
    load(null);
  }, [load]);

  function openCreateMarket(obs: ObservationRow) {
    setCreateObs(obs);
    setCmError(null);
    setCmCategory(defaultCategoryForSource(obs.source));
    setCmComparison('>=');
    setCmThresholds(defaultThresholdsForValue(obs.value, obs.source));
    setCmGroupTitle('');
    setCmTitleOverride('');
    setCmInitialStatus('closed');
    setCmMutuallyExclusive(false);
  }

  async function handleCreateMarketSubmit(e: FormEvent) {
    e.preventDefault();
    if (!createObs) return;
    const parsedThresholds = cmThresholds
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
      .map((s) => Number(s));
    if (
      parsedThresholds.length === 0 ||
      parsedThresholds.some((n) => !Number.isFinite(n))
    ) {
      setCmError('Enter one or more valid numeric thresholds separated by commas (e.g. 10, 25, 50).');
      return;
    }
    setCmBusy(true);
    setCmError(null);
    try {
      const res = await api.createMarketFromObservation(createObs.id, {
        category: cmCategory,
        comparison: cmComparison,
        thresholds: parsedThresholds,
        title_override: parsedThresholds.length === 1 && cmTitleOverride.trim() ? cmTitleOverride.trim() : undefined,
        create_event_group: parsedThresholds.length > 1,
        event_group_title: parsedThresholds.length > 1 && cmGroupTitle.trim() ? cmGroupTitle.trim() : undefined,
        mutually_exclusive: cmMutuallyExclusive,
        initial_status: cmInitialStatus,
      });
      const ids = res.created.map((m) => `#${m.id}`).join(', ');
      setNotice(
        res.event_group_id
          ? `Created event group #${res.event_group_id} with ${res.created.length} linked market(s): ${ids} (${res.created[0]?.status ?? cmInitialStatus}).`
          : `Created linked market ${ids} (${res.created[0]?.status ?? cmInitialStatus}).`
      );
      setCreateObs(null);
      await load(cursor);
      onDataChanged();
    } catch (err) {
      setCmError(formatApiError(err));
    } finally {
      setCmBusy(false);
    }
  }

  async function handleCloseLinkedMarkets(obs: ObservationRow) {
    const ids = obs.linked_markets
      .filter((m) => {
        const periodMatches = !m.period || m.period === obs.period;
        const releaseMatches = !m.release_type || m.release_type === (obs.release_type || 'first_published');
        return periodMatches && releaseMatches && m.status !== 'closed' && m.status !== 'settled' && m.status !== 'voided';
      })
      .map((m) => m.market_id);
    if (ids.length === 0) return;
    setClosingObsId(obs.id);
    setError(null);
    setNotice(null);
    try {
      const res = await api.bulkMarketLifecycle({
        market_ids: ids,
        action: 'close',
        reason: `Closed from Imported data reading #${obs.id} for resolution`,
      });
      setNotice(
        `Closed ${res.processed.length} linked market(s) for reading #${obs.id}. Ready to propose resolution.`
      );
      await load(cursor);
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setClosingObsId(null);
    }
  }

  async function openPromote(obs: ObservationRow) {
    setPromoteObs(obs);
    setPromoteError(null);
    setPromoteEvidenceCopy('');
    setCpiChecklist(emptyCpiChecklist());
    setWeatherChecklist(emptyWeatherChecklist());
    setCultureChecklist(emptyCultureChecklist());
    const preferredId = obs.matched_market_ids?.[0] ?? obs.linked_markets[0]?.market_id;
    setPromoteMarketId(preferredId ? String(preferredId) : '');
    try {
      const res = await api.listMarketsV2({ limit: 100 });
      setMarkets(res.items);
    } catch {
      setMarkets([]);
    }
  }

  const selectedPromoteMarket = markets.find((m) => String(m.id) === promoteMarketId);
  const isCpiPromote = Boolean(
    promoteObs &&
      (promoteObs.source.toLowerCase().includes('cpi') ||
        promoteObs.series_code.toLowerCase().includes('cpi') ||
        selectedPromoteMarket?.title.toLowerCase().includes('cpi') ||
        selectedPromoteMarket?.source.toLowerCase().includes('nisr'))
  );
  const isWeatherPromote = Boolean(
    promoteObs &&
      !isCpiPromote &&
      (promoteObs.source.toLowerCase().includes('meteo') ||
        promoteObs.series_code.toUpperCase().includes('WEATHER'))
  );

  const isCulturePromote = Boolean(
    promoteObs &&
      !isCpiPromote &&
      !isWeatherPromote &&
      (promoteObs.source.toLowerCase().includes('culture') ||
        promoteObs.series_code.toUpperCase().includes('CULTURE'))
  );

  async function handlePromoteSubmit(e: FormEvent) {
    e.preventDefault();
    if (!promoteObs) return;
    const mid = Number(promoteMarketId);
    if (!Number.isInteger(mid) || mid <= 0) {
      setPromoteError('Select a valid target market.');
      return;
    }
    if (isCpiPromote && !CPI_CHECKLIST_ITEMS.every((item) => cpiChecklist[item.key])) {
      setPromoteError('Complete all 5 CPI verification checklist items before promoting.');
      return;
    }
    if (isWeatherPromote && !WEATHER_CHECKLIST_ITEMS.every((item) => weatherChecklist[item.key])) {
      setPromoteError('Complete all 3 weather verification checklist items before promoting.');
      return;
    }
    if (isCulturePromote && !CULTURE_CHECKLIST_ITEMS.every((item) => cultureChecklist[item.key])) {
      setPromoteError('Complete all 3 Culture verification checklist items before promoting.');
      return;
    }
    setPromoteBusy(true);
    setPromoteError(null);
    try {
      const res = await api.promoteObservation(promoteObs.id, {
        market_id: mid,
        evidence_copy: promoteEvidenceCopy.trim() || undefined,
        checklist: isCpiPromote
          ? cpiChecklist
          : isWeatherPromote
            ? weatherChecklist
            : isCulturePromote
              ? cultureChecklist
              : undefined,
      });
      setNotice(
        `Observation #${promoteObs.id} promoted to determination #${res.id} on Market #${mid}.`
      );
      setPromoteObs(null);
      await load(cursor);
      onDataChanged();
    } catch (err) {
      setPromoteError(formatApiError(err));
    } finally {
      setPromoteBusy(false);
    }
  }

  async function handleManualSnapshot() {
    if (!mUrl.trim()) {
      setError('Enter a source URL before capturing a snapshot.');
      return;
    }
    setMCaptureBusy(true);
    setError(null);
    try {
      const res = await api.captureEvidence({ url: mUrl.trim() });
      setMRawId(String(res.id));
      setNotice(`Captured URL snapshot as evidence #${res.id}.`);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setMCaptureBusy(false);
    }
  }

  async function handleManualUpload(file: File | null) {
    if (!file) return;
    setMCaptureBusy(true);
    setError(null);
    try {
      const contentBase64 = await fileToBase64(file);
      const res = await api.captureEvidence({
        content_base64: contentBase64,
        content_type:
          file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'text/html'),
        source_url: mUrl.trim() || 'upload://admin',
      });
      setMRawId(String(res.id));
      setNotice(`Uploaded ${file.name} as evidence #${res.id}.`);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setMCaptureBusy(false);
    }
  }

  async function handleManualCreate(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const valNum = Number(mValue);
    const rawNum = Number(mRawId);
    if (!Number.isFinite(valNum)) {
      setError('Enter a numeric observation value.');
      return;
    }
    if (!Number.isInteger(rawNum) || rawNum <= 0) {
      setError('Archive or specify a valid numeric evidence ID.');
      return;
    }
    setMBusy(true);
    try {
      const res = await api.createObservation({
        source: mSource.trim(),
        series_code: mSeries.trim(),
        period: mPeriod.trim(),
        value: valNum,
        unit: mUnit.trim(),
        source_url: mUrl.trim(),
        raw_payload_id: rawNum,
        mom_value: mMomValue.trim() !== '' ? Number(mMomValue) : undefined,
      });
      setNotice(`Manual observation #${res.id} recorded.`);
      setMValue('');
      setMMomValue('');
      setManualOpen(false);
      await load(null);
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setMBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="cc-card-subtle px-4 py-2.5 grid grid-cols-1 md:grid-cols-3 gap-3 text-[12px]">
        <div className="flex items-start gap-2.5">
          <span className="cc-mono text-[11px] font-bold text-[var(--cc-primary)] mt-0.5">1</span>
          <div>
            <div className="font-semibold text-[var(--cc-ink)]">Import reading</div>
            <div className="text-[11px] text-[var(--cc-muted)]">
              Sync Open-Meteo, NISR CPI, BNR, or RSE to archive signed evidence.
            </div>
          </div>
        </div>
        <div className="flex items-start gap-2.5">
          <span className="cc-mono text-[11px] font-bold text-[var(--cc-primary)] mt-0.5">2</span>
          <div>
            <div className="font-semibold text-[var(--cc-ink)]">Create linked market / group</div>
            <div className="text-[11px] text-[var(--cc-muted)]">
              Click <span className="font-medium text-[var(--cc-ink)]">Create market</span> to link one or multiple thresholds (Kalshi-style group).
            </div>
          </div>
        </div>
        <div className="flex items-start gap-2.5">
          <span className="cc-mono text-[11px] font-bold text-[var(--cc-primary)] mt-0.5">3</span>
          <div>
            <div className="font-semibold text-[var(--cc-ink)]">Close &amp; propose resolution</div>
            <div className="text-[11px] text-[var(--cc-muted)]">
              <span className="font-medium text-[var(--cc-ink)]">Propose resolution</span> enables once a linked market matches this period and is closed.
            </div>
          </div>
        </div>
      </div>

      <div className="cc-card p-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={sourceFilter}
            onChange={(e) => setSourceFilter(e.target.value)}
            placeholder="Source key (e.g. nisr_cpi)"
            className="cc-input h-8 px-2.5 text-[12px]"
          />
          <input
            type="text"
            value={periodFilter}
            onChange={(e) => setPeriodFilter(e.target.value)}
            placeholder="Period (e.g. 2026-11)"
            className="cc-input h-8 px-2.5 text-[12px] cc-mono"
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
        {canRun && (
          <button
            type="button"
            onClick={() => setManualOpen((v) => !v)}
            className="cc-btn-primary h-8 px-3 text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {manualOpen ? 'Hide manual entry' : 'Manual observation'}
          </button>
        )}
      </div>

      {notice && <StatusBanner tone="ok">{notice}</StatusBanner>}
      {error && <StatusBanner tone="error">{error}</StatusBanner>}

      {manualOpen && canRun && (
        <form onSubmit={handleManualCreate} className="cc-card p-4 space-y-3 text-[12px]">
          <div className="font-bold text-[var(--cc-ink)]">Manual observation entry</div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input
              type="text"
              required
              value={mSource}
              onChange={(e) => setMSource(e.target.value)}
              placeholder="Source (e.g. nisr_cpi)"
              className="cc-input h-8 px-2.5"
            />
            <input
              type="text"
              required
              value={mSeries}
              onChange={(e) => setMSeries(e.target.value)}
              placeholder="Series code"
              className="cc-input h-8 px-2.5 cc-mono"
            />
            <input
              type="text"
              required
              value={mPeriod}
              onChange={(e) => setMPeriod(e.target.value)}
              placeholder="Period (YYYY-MM)"
              className="cc-input h-8 px-2.5 cc-mono"
            />
            <input
              type="number"
              step="any"
              required
              value={mValue}
              onChange={(e) => setMValue(e.target.value)}
              placeholder="Value *"
              className="cc-input h-8 px-2.5 cc-mono"
            />
            <input
              type="number"
              step="any"
              value={mMomValue}
              onChange={(e) => setMMomValue(e.target.value)}
              placeholder="MoM value (optional)"
              className="cc-input h-8 px-2.5 cc-mono"
            />
            <input
              type="text"
              required
              value={mUnit}
              onChange={(e) => setMUnit(e.target.value)}
              placeholder="Unit (e.g. pct_yoy)"
              className="cc-input h-8 px-2.5 cc-mono"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="url"
              required
              value={mUrl}
              onChange={(e) => setMUrl(e.target.value)}
              placeholder="Official source URL *"
              className="cc-input flex-1 min-w-[220px] h-8 px-2.5"
            />
            <button
              type="button"
              disabled={mCaptureBusy || !mUrl.trim()}
              onClick={handleManualSnapshot}
              className="cc-btn-secondary h-8 px-2.5 text-[12px] disabled:opacity-50 cursor-pointer"
            >
              Snapshot URL
            </button>
            <input
              type="number"
              min={1}
              required
              value={mRawId}
              onChange={(e) => setMRawId(e.target.value)}
              placeholder="Evidence ID *"
              className="cc-input w-32 h-8 px-2.5 cc-mono"
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="text-[11px] text-[var(--cc-muted)]">
              Or upload evidence PDF/HTML:
              <input
                type="file"
                accept=".pdf,.html,.htm,application/pdf,text/html"
                disabled={mCaptureBusy}
                onChange={(e) => {
                  void handleManualUpload(e.target.files?.[0] ?? null);
                  e.target.value = '';
                }}
                className="ml-2 text-[11px]"
              />
            </label>
            <button
              type="submit"
              disabled={mBusy}
              className="cc-btn-primary h-8 px-3.5 disabled:opacity-50 cursor-pointer"
            >
              {mBusy ? 'Recording…' : 'Record observation'}
            </button>
          </div>
        </form>
      )}

      <div className="cc-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 py-2.5">ID</th>
                <th className="px-4 py-2.5">Source / Series</th>
                <th className="px-4 py-2.5">Period</th>
                <th className="px-4 py-2.5 text-right">Value</th>
                <th className="px-4 py-2.5">Evidence</th>
                <th className="px-4 py-2.5">Rule match</th>
                <th className="px-4 py-2.5">Recorded</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-[var(--cc-muted)]">
                    Loading imported data…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-[var(--cc-muted)]">
                    No imported readings match the selected filters.
                  </td>
                </tr>
              ) : (
                rows.map((o) => {
                  const isMatched = o.rule_match_status === 'matched';
                  const statusTone =
                    isMatched
                      ? 'text-[var(--cc-nominal)]'
                      : o.rule_match_status === 'period_mismatch' || o.rule_match_status === 'market_not_closed'
                        ? 'text-[var(--cc-warning)]'
                        : 'text-[var(--cc-subtle)]';
                  const statusLabel =
                    o.rule_match_status === 'matched'
                      ? 'Matched'
                      : o.rule_match_status === 'non_numeric'
                        ? 'Summary / non-numeric'
                        : o.rule_match_status === 'period_mismatch'
                          ? 'Period mismatch'
                          : o.rule_match_status === 'market_not_closed'
                            ? 'Market still open'
                            : 'No market rule';
                  return (
                  <tr key={o.id} className="cc-table-row">
                    <td className="px-4 py-2.5 cc-mono text-[var(--cc-subtle)]">#{o.id}</td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-[var(--cc-ink)]">
                        {formatSourceName(o.source)}
                      </div>
                      <div className="cc-mono text-[11px] text-[var(--cc-subtle)]">
                        {o.source} · {o.series_code}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 cc-mono text-[var(--cc-muted)]">{o.period}</td>
                    <td className="px-4 py-2.5 text-right cc-mono font-semibold text-[var(--cc-ink)]">
                      {String(o.value)}
                    </td>
                    <td className="px-4 py-2.5">
                      {o.raw_payload_id ? (
                        <a
                          href={api.getEvidenceDownloadUrl(o.raw_payload_id)}
                          target="_blank"
                          rel="noreferrer"
                          className="cc-mono text-[11px] text-[var(--cc-info)] hover:underline inline-flex items-center gap-1"
                        >
                          <Download className="w-3 h-3" />#{o.raw_payload_id}
                        </a>
                      ) : (
                        <span className="text-[var(--cc-subtle)]">—</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 max-w-[260px]">
                      <div className={`text-[11px] font-semibold ${statusTone}`}>
                        {statusLabel}
                      </div>
                      <div className="text-[11px] text-[var(--cc-muted)] leading-snug mt-0.5">
                        {o.rule_match_reason ?? 'Run a source check to evaluate rule eligibility.'}
                      </div>
                      {o.linked_markets.length > 0 && (
                        <div className="flex flex-wrap gap-1 mt-1">
                          {o.linked_markets.slice(0, 3).map((m) => (
                            <button
                              key={m.market_id}
                              type="button"
                              onClick={() => onNavigate(`/control/markets/${m.market_id}`)}
                              className="cc-mono text-[10px] text-[var(--cc-info)] hover:underline cursor-pointer"
                            >
                              #{m.market_id}
                            </button>
                          ))}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 cc-mono text-[var(--cc-subtle)] whitespace-nowrap">
                      {formatEpoch(o.observed_at ?? o.created)}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {isFixtureSummaryRow(o) ? (
                          <button
                            type="button"
                            onClick={() => onNavigate('/control/markets/events?source=rpl_official')}
                            className="cc-btn-secondary h-7 px-2.5 text-[11px] cursor-pointer"
                          >
                            Open Events
                          </button>
                        ) : (
                          <>
                            {canCreateMarkets && o.rule_match_status === 'market_not_closed' && (
                              <button
                                type="button"
                                disabled={closingObsId === o.id}
                                onClick={() => void handleCloseLinkedMarkets(o)}
                                className="cc-btn-secondary h-7 px-2.5 text-[11px] font-semibold text-[var(--cc-warning)] cursor-pointer disabled:opacity-50"
                              >
                                {closingObsId === o.id ? 'Closing…' : 'Close market'}
                              </button>
                            )}
                            {canCreateMarkets && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openCreateMarket(o)}
                                  className={
                                    isMatched || o.rule_match_status === 'market_not_closed'
                                      ? 'cc-btn-secondary h-7 px-2 text-[11px] cursor-pointer'
                                      : 'cc-btn-primary h-7 px-2.5 text-[11px] cursor-pointer'
                                  }
                                >
                                  {isMatched || o.rule_match_status === 'market_not_closed'
                                    ? '+ Market'
                                    : 'Create market'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    onNavigate(
                                      `/control/markets/new?observation_id=${o.id}&source=${encodeURIComponent(o.source)}&series_code=${encodeURIComponent(o.series_code)}&period=${encodeURIComponent(o.period)}`
                                    )
                                  }
                                  className="cc-btn-secondary h-7 px-2 text-[11px] cursor-pointer"
                                >
                                  Builder
                                </button>
                              </>
                            )}
                            {canPropose ? (
                              <button
                                type="button"
                                disabled={!isMatched}
                                onClick={() => openPromote(o)}
                                title={
                                  isMatched
                                    ? 'Propose resolution from this archived reading'
                                    : (o.rule_match_reason ?? 'Reading does not match a closed market rule.')
                                }
                                className={
                                  isMatched
                                    ? 'cc-btn-primary h-7 px-2.5 text-[11px] cursor-pointer'
                                    : 'cc-btn-secondary h-7 px-2.5 text-[11px] opacity-40 cursor-not-allowed'
                                }
                              >
                                Propose resolution
                              </button>
                            ) : (
                              !canCreateMarkets && (
                                <span className="text-[var(--cc-subtle)]">Maker clearance</span>
                              )
                            )}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })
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

      <ModalShell
        open={Boolean(promoteObs)}
        title={promoteObs ? `Propose resolution from reading #${promoteObs.id}` : ''}
        onClose={() => setPromoteObs(null)}
        maxWidthClass="max-w-[520px]"
      >
        {promoteObs && (
          <form onSubmit={handlePromoteSubmit} className="space-y-3 text-[12px]">
            {promoteError && <StatusBanner tone="error">{promoteError}</StatusBanner>}
            <div className="text-[var(--cc-muted)]">
              <span className="font-semibold text-[var(--cc-ink)]">
                {formatSourceName(promoteObs.source)}
              </span>{' '}
              · <span className="cc-mono">{promoteObs.series_code}</span> · {promoteObs.period} ·{' '}
              <span className="cc-mono font-semibold text-[var(--cc-ink)]">
                {String(promoteObs.value)}
              </span>
            </div>
            <div>
              <label className="block font-semibold text-[var(--cc-muted)] mb-1">
                Target market *
              </label>
              <select
                required
                value={promoteMarketId}
                onChange={(e) => setPromoteMarketId(e.target.value)}
                className="cc-input w-full h-9 px-2.5"
              >
                <option value="">Select a market…</option>
                {markets.map((m) => (
                  <option key={m.id} value={String(m.id)}>
                    #{m.id} — {m.title} ({humanizeStatus(m.status)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold text-[var(--cc-muted)] mb-1">
                Evidence copy (optional override)
              </label>
              <textarea
                rows={3}
                value={promoteEvidenceCopy}
                onChange={(e) => setPromoteEvidenceCopy(e.target.value)}
                placeholder="Optional quoted table extract or rationale…"
                className="cc-input w-full p-2.5"
              />
            </div>
            {isCpiPromote && (
              <div className="cc-card-subtle p-3 space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
                  CPI verification checklist (required)
                </div>
                {CPI_CHECKLIST_ITEMS.map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center gap-2 text-[var(--cc-ink)] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={cpiChecklist[item.key]}
                      onChange={(e) =>
                        setCpiChecklist((prev) => ({ ...prev, [item.key]: e.target.checked }))
                      }
                    />
                    {item.label}
                  </label>
                ))}
              </div>
            )}
            {isWeatherPromote && (
              <div className="cc-card-subtle p-3 space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
                  Weather verification checklist (required)
                </div>
                {WEATHER_CHECKLIST_ITEMS.map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center gap-2 text-[var(--cc-ink)] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={weatherChecklist[item.key]}
                      onChange={(e) =>
                        setWeatherChecklist((prev) => ({ ...prev, [item.key]: e.target.checked }))
                      }
                    />
                    {item.label}
                  </label>
                ))}
              </div>
            )}
            {isCulturePromote && (
              <div className="cc-card-subtle p-3 space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
                  Culture verification checklist (required)
                </div>
                {CULTURE_CHECKLIST_ITEMS.map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center gap-2 text-[var(--cc-ink)] cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={cultureChecklist[item.key]}
                      onChange={(e) =>
                        setCultureChecklist((prev) => ({ ...prev, [item.key]: e.target.checked }))
                      }
                    />
                    {item.label}
                  </label>
                ))}
              </div>
            )}
            <div className="pt-3 border-t border-[var(--cc-border)] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPromoteObs(null)}
                className="cc-btn-secondary h-8 px-3 text-[12px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={promoteBusy}
                className="cc-btn-primary h-8 px-3 text-[12px] disabled:opacity-60 cursor-pointer"
              >
                {promoteBusy ? 'Submitting proposal…' : 'Submit resolution proposal'}
              </button>
            </div>
          </form>
        )}
      </ModalShell>

      <ModalShell
        open={Boolean(createObs)}
        title={createObs ? `Create linked market from reading #${createObs.id}` : ''}
        onClose={() => setCreateObs(null)}
        maxWidthClass="max-w-[560px]"
      >
        {createObs && (
          <form onSubmit={handleCreateMarketSubmit} className="space-y-3 text-[12px]">
            {cmError && <StatusBanner tone="error">{cmError}</StatusBanner>}
            <div className="cc-card-subtle p-3 space-y-1">
              <div className="font-semibold text-[var(--cc-ink)]">
                {formatSourceName(createObs.source)}
              </div>
              <div className="cc-mono text-[11px] text-[var(--cc-muted)]">
                {createObs.series_code} · Period {createObs.period} · Value{' '}
                <span className="font-semibold text-[var(--cc-ink)]">
                  {String(createObs.value)}
                  {createObs.unit ? ` ${createObs.unit}` : ''}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-[var(--cc-muted)] mb-1">
                  Category
                </label>
                <select
                  value={cmCategory}
                  onChange={(e) => setCmCategory(e.target.value)}
                  className="cc-input w-full h-9 px-2.5"
                >
                  <option value="Weather & farming">Weather &amp; farming</option>
                  <option value="Culture">Culture</option>
                  <option value="Economy">Economy</option>
                  <option value="Finance">Finance</option>
                  <option value="Companies">Companies</option>
                  <option value="Tech & business">Tech &amp; business</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[var(--cc-muted)] mb-1">
                  Rule comparison
                </label>
                <select
                  value={cmComparison}
                  onChange={(e) => setCmComparison(e.target.value as '>=' | '>' | '<=' | '<' | '==')}
                  className="cc-input w-full h-9 px-2.5 cc-mono"
                >
                  <option value=">=">&gt;= (at least)</option>
                  <option value=">">&gt; (above)</option>
                  <option value="<=">&lt;= (at most)</option>
                  <option value="<">&lt; (below)</option>
                  <option value="==">== (exactly)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block font-semibold text-[var(--cc-muted)] mb-1">
                Threshold(s) *
              </label>
              <input
                type="text"
                required
                value={cmThresholds}
                onChange={(e) => setCmThresholds(e.target.value)}
                placeholder="Single: 25  or  Kalshi-style group: 10, 25, 50"
                className="cc-input w-full h-9 px-2.5 cc-mono"
              />
              <div className="text-[11px] text-[var(--cc-subtle)] mt-1">
                Enter one number for a binary market, or comma-separated values to create a linked Event Group.
              </div>
            </div>

            {cmThresholds.split(',').filter((s) => s.trim().length > 0).length > 1 ? (
              <div className="space-y-2">
                <div>
                  <label className="block font-semibold text-[var(--cc-muted)] mb-1">
                    Event group title (optional)
                  </label>
                  <input
                    type="text"
                    value={cmGroupTitle}
                    onChange={(e) => setCmGroupTitle(e.target.value)}
                    placeholder={`e.g. Kigali rainfall — ${createObs.period}`}
                    className="cc-input w-full h-9 px-2.5"
                  />
                </div>
                <label className="flex items-center gap-2 text-[var(--cc-muted)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={cmMutuallyExclusive}
                    onChange={(e) => setCmMutuallyExclusive(e.target.checked)}
                  />
                  Mutually exclusive outcomes (only one bracket can resolve YES)
                </label>
              </div>
            ) : (
              <div>
                <label className="block font-semibold text-[var(--cc-muted)] mb-1">
                  Market title override (optional)
                </label>
                <input
                  type="text"
                  value={cmTitleOverride}
                  onChange={(e) => setCmTitleOverride(e.target.value)}
                  placeholder="Leave blank to auto-generate from series & period"
                  className="cc-input w-full h-9 px-2.5"
                />
              </div>
            )}

            <div>
              <label className="block font-semibold text-[var(--cc-muted)] mb-1">
                Initial status (simulation / historical test)
              </label>
              <select
                value={cmInitialStatus}
                onChange={(e) => setCmInitialStatus(e.target.value as 'draft' | 'open' | 'closed')}
                className="cc-input w-full h-9 px-2.5"
              >
                <option value="closed">Closed — immediately test Propose resolution</option>
                <option value="open">Open — live simulation trading</option>
                <option value="draft">Draft — review before opening</option>
              </select>
              <div className="text-[11px] text-[var(--cc-subtle)] mt-1">
                In production mode, markets always start as Draft.
              </div>
            </div>

            <div className="pt-3 border-t border-[var(--cc-border)] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCreateObs(null)}
                className="cc-btn-secondary h-8 px-3 text-[12px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={cmBusy}
                className="cc-btn-primary h-8 px-3 text-[12px] disabled:opacity-60 cursor-pointer"
              >
                {cmBusy ? 'Creating…' : 'Create linked market'}
              </button>
            </div>
          </form>
        )}
      </ModalShell>
    </div>
  );
}

function EvidenceArchiveView({ api, canRun }: { api: ControlApi; canRun: boolean }) {
  const [rows, setRows] = useState<EvidenceRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [history, setHistory] = useState<Array<string | null>>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [urlQuery, setUrlQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [verifyingId, setVerifyingId] = useState<number | null>(null);
  const [verifyResults, setVerifyResults] = useState<Record<number, EvidenceVerifyResponse>>({});

  const [captureUrl, setCaptureUrl] = useState('');
  const [captureBusy, setCaptureBusy] = useState(false);

  const load = useCallback(
    async (cur: string | null) => {
      setLoading(true);
      setError(null);
      try {
        const res = await api.listEvidence({
          url_contains: urlQuery.trim() || undefined,
          limit: 25,
          cursor: cur ?? undefined,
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
    [api, urlQuery]
  );

  useEffect(() => {
    setCursor(null);
    setHistory([]);
    load(null);
  }, [load]);

  async function handleVerify(id: number) {
    setVerifyingId(id);
    setError(null);
    try {
      const res = await api.verifyEvidence(id);
      setVerifyResults((prev) => ({ ...prev, [id]: res }));
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setVerifyingId(null);
    }
  }

  async function handleCaptureUrl(e: FormEvent) {
    e.preventDefault();
    if (!captureUrl.trim()) return;
    setCaptureBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await api.captureEvidence({ url: captureUrl.trim() });
      setNotice(`Captured URL snapshot as evidence #${res.id} (SHA-256 ${res.sha256.slice(0, 12)}…).`);
      setCaptureUrl('');
      await load(null);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setCaptureBusy(false);
    }
  }

  async function handleUploadFile(file: File | null) {
    if (!file) return;
    setCaptureBusy(true);
    setError(null);
    setNotice(null);
    try {
      const contentBase64 = await fileToBase64(file);
      const res = await api.captureEvidence({
        content_base64: contentBase64,
        content_type:
          file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'text/html'),
        source_url: 'upload://admin',
      });
      setNotice(`Uploaded ${file.name} as evidence #${res.id} (SHA-256 ${res.sha256.slice(0, 12)}…).`);
      await load(null);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setCaptureBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      {canRun && (
        <form
          onSubmit={handleCaptureUrl}
          className="cc-card p-4 flex flex-wrap items-center gap-3 text-[12px]"
        >
          <input
            type="url"
            value={captureUrl}
            onChange={(e) => setCaptureUrl(e.target.value)}
            placeholder="Snapshot official URL (https://...)"
            className="cc-input flex-1 min-w-[220px] h-8 px-2.5"
          />
          <button
            type="submit"
            disabled={captureBusy || !captureUrl.trim()}
            className="cc-btn-primary h-8 px-3 disabled:opacity-50 cursor-pointer"
          >
            {captureBusy ? 'Capturing…' : 'Snapshot URL'}
          </button>
          <label className="text-[11px] text-[var(--cc-muted)] inline-flex items-center gap-2">
            <span>or upload PDF/HTML:</span>
            <input
              type="file"
              accept=".pdf,.html,.htm,application/pdf,text/html"
              disabled={captureBusy}
              onChange={(e) => {
                void handleUploadFile(e.target.files?.[0] ?? null);
                e.target.value = '';
              }}
              className="text-[11px]"
            />
          </label>
        </form>
      )}

      <div className="cc-card p-3 flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={urlQuery}
          onChange={(e) => setUrlQuery(e.target.value)}
          placeholder="Filter by URL substring…"
          className="cc-input flex-1 min-w-[200px] h-8 px-2.5 text-[12px]"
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
      {notice && <StatusBanner tone="ok">{notice}</StatusBanner>}
      {error && <StatusBanner tone="error">{error}</StatusBanner>}
      <div className="cc-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 py-2.5">ID</th>
                <th className="px-4 py-2.5">Source URL</th>
                <th className="px-4 py-2.5">SHA-256</th>
                <th className="px-4 py-2.5">Format</th>
                <th className="px-4 py-2.5">Integrity</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[var(--cc-muted)]">
                    Loading evidence archive…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[var(--cc-muted)]">
                    No evidence records captured yet.
                  </td>
                </tr>
              ) : (
                rows.map((ev) => {
                  const vr = verifyResults[ev.id];
                  return (
                    <tr key={ev.id} className="cc-table-row">
                      <td className="px-4 py-2.5 cc-mono text-[var(--cc-subtle)]">#{ev.id}</td>
                      <td className="px-4 py-2.5 max-w-[260px] truncate text-[var(--cc-ink)]">
                        {ev.url}
                      </td>
                      <td className="px-4 py-2.5 cc-mono text-[11px] text-[var(--cc-muted)]">
                        {(ev.sha256 ?? ev.hash ?? '—').slice(0, 14)}…
                      </td>
                      <td className="px-4 py-2.5 text-[var(--cc-muted)]">
                        {ev.content_type || '—'}
                      </td>
                      <td className="px-4 py-2.5">
                        {vr ? (
                          vr.verified ? (
                            <span className="inline-flex items-center gap-1 text-[var(--cc-nominal)] font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Match
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[var(--cc-critical)] font-medium">
                              <ShieldAlert className="w-3.5 h-3.5" />
                              Mismatch
                            </span>
                          )
                        ) : (
                          <span className="text-[var(--cc-subtle)]">Unchecked</span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <a
                            href={api.getEvidenceDownloadUrl(ev.id)}
                            target="_blank"
                            rel="noreferrer"
                            className="cc-btn-secondary h-7 px-2.5 text-[12px] text-[var(--cc-info)] inline-flex items-center gap-1"
                          >
                            <Download className="w-3 h-3" />
                            Download
                          </a>
                          {canRun && (
                            <button
                              type="button"
                              disabled={verifyingId === ev.id}
                              onClick={() => handleVerify(ev.id)}
                              className="cc-btn-secondary h-7 px-2.5 text-[12px] disabled:opacity-50 cursor-pointer"
                            >
                              Verify hash
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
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

function AutomationGatesView({
  api,
  canToggleGates,
  onDataChanged,
  onStepUpVerified,
}: {
  api: ControlApi;
  canToggleGates: boolean;
  onDataChanged: () => void;
  onStepUpVerified: (res: StepUpResponse) => void;
}) {
  const [data, setData] = useState<AutomationGatesResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [pendingToggle, setPendingToggle] = useState<{ sourceKey: string; next: boolean } | null>(
    null
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await api.getAutomationGates());
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    load();
  }, [load]);

  async function toggle(sourceKey: string, next: boolean) {
    setBusyKey(sourceKey);
    setError(null);
    setNotice(null);
    try {
      await api.toggleAutomationGate(sourceKey, next);
      setNotice(
        `Automation control for ${formatSourceName(sourceKey)} ${next ? 'enabled' : 'disabled'}.`
      );
      await load();
      onDataChanged();
    } catch (err) {
      if (isStepUpRequiredError(err)) {
        setPendingToggle({ sourceKey, next });
      } else {
        setError(formatApiError(err));
      }
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div className="space-y-4">
      {notice && <StatusBanner tone="ok">{notice}</StatusBanner>}
      {error && <StatusBanner tone="error">{error}</StatusBanner>}

      {data && data.stages && data.stages.length > 0 && (
        <div className="cc-card overflow-hidden">
          <div className="px-4 py-2.5 border-b border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] flex items-center justify-between">
            <span className="text-[12px] font-semibold text-[var(--cc-ink)]">
              Pipeline automation stages (actual behavior)
            </span>
            <span className="text-[11px] text-[var(--cc-muted)]">
              Mode: <span className="font-semibold text-[var(--cc-ink)] uppercase">{data.mode ?? 'play'}</span>
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                  <th className="px-4 py-2">Stage</th>
                  <th className="px-4 py-2">Status</th>
                  <th className="px-4 py-2">How it works today</th>
                </tr>
              </thead>
              <tbody className="cc-table-body text-[12px]">
                {data.stages.map((st) => (
                  <tr key={st.stage} className="cc-table-row">
                    <td className="px-4 py-2 font-medium text-[var(--cc-ink)] whitespace-nowrap">
                      {st.label}
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      <span
                        className={`font-semibold text-[11px] ${
                          st.status === 'active'
                            ? 'text-[var(--cc-nominal)]'
                            : st.status === 'mixed'
                              ? 'text-[var(--cc-warning)]'
                              : 'text-[var(--cc-subtle)]'
                        }`}
                      >
                        {st.status === 'active'
                          ? 'Active'
                          : st.status === 'mixed'
                            ? 'Mixed (manual + play NBA)'
                            : st.status === 'two_admin_required'
                              ? 'Two-admin always required'
                              : 'Manual only (not automated)'}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-[var(--cc-muted)]">{st.description}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {data && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {Object.entries(data.feature_flags).map(([key, enabled]) => (
            <div key={key} className="cc-card p-4 flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-[var(--cc-ink)]">
                {humanizeStatus(key)}
              </span>
              <span
                className={`text-[12px] font-semibold ${
                  enabled ? 'text-[var(--cc-nominal)]' : 'text-[var(--cc-subtle)]'
                }`}
              >
                {enabled ? 'Enabled' : 'Disabled'}
              </span>
            </div>
          ))}
        </div>
      )}

      <div className="cc-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 py-2.5">Data source</th>
                <th className="px-4 py-2.5">Settlement policy</th>
                <th className="px-4 py-2.5 text-right">Manual confirmations</th>
                <th className="px-4 py-2.5 text-right">Consecutive errors</th>
                <th className="px-4 py-2.5">Auto-propose</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {loading && !data ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[var(--cc-muted)]">
                    Loading automation controls…
                  </td>
                </tr>
              ) : (data?.gates ?? []).length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-[var(--cc-muted)]">
                    No automation gates configured.
                  </td>
                </tr>
              ) : (
                data!.gates.map((g) => {
                  const enabled = Boolean(g.auto_propose_enabled);
                  const lockedManual = Boolean(g.always_manual);
                  return (
                    <tr key={g.source_key} className="cc-table-row">
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-[var(--cc-ink)]">
                          {formatSourceName(g.source_key)}
                        </div>
                        <div className="cc-mono text-[11px] text-[var(--cc-subtle)]">
                          {g.source_key}
                        </div>
                        {g.last_error && (
                          <div className="text-[11px] text-[var(--cc-critical)] max-w-[320px] truncate mt-0.5">
                            {g.last_error}
                          </div>
                        )}
                      </td>
                      <td
                        className={`px-4 py-2.5 font-medium ${
                          lockedManual ? 'text-[var(--cc-warning)]' : 'text-[var(--cc-muted)]'
                        }`}
                      >
                        {lockedManual
                          ? 'Manual review'
                          : g.eligible_for_auto
                            ? 'Eligible'
                            : 'Operator gated'}
                      </td>
                      <td className="px-4 py-2.5 text-right cc-mono text-[var(--cc-ink)]">
                        {lockedManual || g.required_confirmations >= 999
                          ? `${g.manual_confirmations_count} / Manual`
                          : `${g.manual_confirmations_count} / ${g.required_confirmations}`}
                      </td>
                      <td
                        className={`px-4 py-2.5 text-right cc-mono ${
                          g.consecutive_errors >= 3
                            ? 'text-[var(--cc-critical)] font-semibold'
                            : 'text-[var(--cc-muted)]'
                        }`}
                      >
                        {g.consecutive_errors}
                      </td>
                      <td
                        className={`px-4 py-2.5 font-medium ${
                          enabled ? 'text-[var(--cc-nominal)]' : 'text-[var(--cc-subtle)]'
                        }`}
                      >
                        {enabled ? 'Enabled' : 'Off'}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {canToggleGates ? (
                          <button
                            type="button"
                            disabled={
                              busyKey === g.source_key ||
                              lockedManual ||
                              (!enabled && !g.eligible_for_auto)
                            }
                            onClick={() => toggle(g.source_key, !enabled)}
                            className="cc-btn-secondary h-7 px-2.5 text-[12px] disabled:opacity-40 cursor-pointer"
                          >
                            {lockedManual ? 'Manual' : enabled ? 'Disable' : 'Enable'}
                          </button>
                        ) : (
                          <span className="text-[var(--cc-subtle)]">Restricted</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      <StepUpModal
        open={Boolean(pendingToggle)}
        api={api}
        actionLabel={
          pendingToggle
            ? `${pendingToggle.next ? 'enable' : 'disable'} automation for '${formatSourceName(pendingToggle.sourceKey)}'`
            : 'toggle automation gate'
        }
        onClose={() => setPendingToggle(null)}
        onVerified={(res) => {
          onStepUpVerified(res);
          const pending = pendingToggle;
          setPendingToggle(null);
          if (pending) {
            void toggle(pending.sourceKey, pending.next);
          }
        }}
      />
    </div>
  );
}

function ConnectorsView({
  api,
  canConfig,
  canPropose,
  onDataChanged,
}: {
  api: ControlApi;
  canConfig: boolean;
  canPropose: boolean;
  onDataChanged: () => void;
}) {
  const [data, setData] = useState<ConnectorsResponse | null>(null);
  const [proposals, setProposals] = useState<ConnectorProposalRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [runsConnectorId, setRunsConnectorId] = useState<number | null>(null);
  const [connectorRuns, setConnectorRuns] = useState<ConnectorRunRow[]>([]);
  const [runsLoading, setRunsLoading] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ConnectorsResponse['instances'][number] | null>(null);
  const [formType, setFormType] = useState('generic_http_json');
  const [formName, setFormName] = useState('');
  const [formEnabled, setFormEnabled] = useState(true);
  const [formConfig, setFormConfig] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [formBusy, setFormBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    setDenied(false);
    try {
      const [connRes, propRes] = await Promise.all([
        api.getConnectors(),
        api.listConnectorProposals().catch(() => [] as ConnectorProposalRow[]),
      ]);
      setData(connRes);
      setProposals(propRes);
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

  async function loadRunsFor(connectorId: number) {
    setRunsConnectorId(connectorId);
    setRunsLoading(true);
    try {
      setConnectorRuns(await api.listConnectorRuns(connectorId));
    } catch {
      setConnectorRuns([]);
    } finally {
      setRunsLoading(false);
    }
  }

  const registryList: ConnectorRegistryDef[] = data?.registry ?? [];
  const activeDef = registryList.find((r) => r.id === formType);

  function openCreate() {
    const first = registryList[0]?.id ?? 'generic_http_json';
    setEditing(null);
    setFormType(first);
    setFormName('');
    setFormEnabled(true);
    setFormConfig({});
    setFormError(null);
    setModalOpen(true);
  }

  function openEdit(c: ConnectorsResponse['instances'][number]) {
    const initial: Record<string, string> = {};
    for (const [k, v] of Object.entries(c.config ?? {})) {
      initial[k] = v === null || v === undefined ? '' : String(v);
    }
    setEditing(c);
    setFormType(c.type);
    setFormName(c.name);
    setFormEnabled(c.enabled);
    setFormConfig(initial);
    setFormError(null);
    setModalOpen(true);
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    const schema = activeDef?.schema ?? [];
    const payloadConfig = buildConfigPayload(schema, formConfig);
    if (editing) {
      for (const secretKey of activeDef?.secret_fields ?? []) {
        if (payloadConfig[secretKey] === '' || payloadConfig[secretKey] === undefined) {
          payloadConfig[secretKey] = '********';
        }
      }
    }
    setFormBusy(true);
    try {
      if (editing) {
        await api.updateConnector(editing.id, {
          name: formName.trim(),
          enabled: formEnabled,
          config: payloadConfig,
        });
        setNotice(`Connector #${editing.id} updated.`);
      } else {
        const res = await api.createConnector({
          type: formType,
          name: formName.trim(),
          enabled: formEnabled,
          config: payloadConfig,
        });
        setNotice(`Connector #${res.id} created.`);
      }
      setModalOpen(false);
      await load();
      onDataChanged();
    } catch (err) {
      setFormError(formatApiError(err));
    } finally {
      setFormBusy(false);
    }
  }

  async function handleToggle(c: ConnectorsResponse['instances'][number]) {
    setBusyId(c.id);
    setError(null);
    setNotice(null);
    try {
      await api.updateConnector(c.id, {
        name: c.name,
        enabled: !c.enabled,
        config: { ...(c.config ?? {}) },
      });
      setNotice(`Connector #${c.id} ${!c.enabled ? 'enabled' : 'disabled'}.`);
      await load();
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusyId(null);
    }
  }

  async function test(id: number) {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      await api.testConnector(id);
      setNotice(`Connector #${id} test succeeded.`);
      await load();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusyId(null);
    }
  }

  async function runNow(id: number) {
    setBusyId(id);
    setError(null);
    setNotice(null);
    try {
      const res = await api.runConnector(id);
      setNotice(`Connector #${id} run completed: ${JSON.stringify(res)}`);
      await load();
      if (runsConnectorId === id) await loadRunsFor(id);
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusyId(null);
    }
  }

  async function promoteProposal(proposalId: number) {
    setBusyId(proposalId);
    setError(null);
    setNotice(null);
    try {
      const res = await api.promoteConnectorProposal(proposalId);
      setNotice(`Connector proposal #${proposalId} promoted to determination #${res.id}.`);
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
        External connectors require administrator clearance.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[14px] font-semibold text-[var(--cc-ink)]">Operational connectors</h2>
          <p className="text-[12px] text-[var(--cc-muted)]">
            Payments, SMS, identity checks, and generic HTTP webhooks — separate from official market-data sources. ({registryList.length} types registered)
          </p>
        </div>
        <div className="flex items-center gap-2">
          {canConfig && (
            <button
              type="button"
              onClick={openCreate}
              className="cc-btn-primary h-8 px-3 text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add connector
            </button>
          )}
          <button
            type="button"
            onClick={load}
            className="cc-btn-secondary h-8 px-2.5 text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {notice && (
        <StatusBanner tone="ok">
          <span className="break-words">{notice}</span>
        </StatusBanner>
      )}
      {error && <StatusBanner tone="error">{error}</StatusBanner>}

      <div className="cc-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 py-2.5">Name</th>
                <th className="px-4 py-2.5">Type</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5">Last error</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {loading && !data ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[var(--cc-muted)]">
                    Loading connectors…
                  </td>
                </tr>
              ) : (data?.instances ?? []).length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-[var(--cc-muted)]">
                    No connector instances configured.
                  </td>
                </tr>
              ) : (
                data!.instances.map((c) => (
                  <tr key={c.id} className="cc-table-row">
                    <td className="px-4 py-2.5 font-medium text-[var(--cc-ink)]">{c.name}</td>
                    <td className="px-4 py-2.5 cc-mono text-[var(--cc-muted)]">{c.type}</td>
                    <td
                      className={`px-4 py-2.5 font-medium ${
                        c.enabled ? 'text-[var(--cc-nominal)]' : 'text-[var(--cc-subtle)]'
                      }`}
                    >
                      {c.enabled ? 'Enabled' : 'Disabled'}
                    </td>
                    <td className="px-4 py-2.5 text-[var(--cc-critical)] max-w-[260px] truncate">
                      {c.last_error || '—'}
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => loadRunsFor(c.id)}
                          className="cc-btn-secondary h-7 px-2 text-[11px] cursor-pointer"
                        >
                          Runs
                        </button>
                        {canConfig && (
                          <>
                            <button
                              type="button"
                              disabled={busyId === c.id}
                              onClick={() => test(c.id)}
                              className="cc-btn-secondary h-7 px-2 text-[11px] disabled:opacity-50 cursor-pointer"
                            >
                              Test
                            </button>
                            <button
                              type="button"
                              disabled={busyId === c.id}
                              onClick={() => runNow(c.id)}
                              className="cc-btn-secondary h-7 px-2 text-[11px] text-[var(--cc-info)] disabled:opacity-50 cursor-pointer"
                            >
                              Run now
                            </button>
                            <button
                              type="button"
                              disabled={busyId === c.id}
                              onClick={() => openEdit(c)}
                              className="cc-btn-secondary h-7 px-2 text-[11px] disabled:opacity-50 cursor-pointer"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={busyId === c.id}
                              onClick={() => handleToggle(c)}
                              className="cc-btn-secondary h-7 px-2 text-[11px] disabled:opacity-50 cursor-pointer"
                            >
                              {c.enabled ? 'Disable' : 'Enable'}
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {runsConnectorId !== null && (
        <div className="cc-card overflow-hidden">
          <div className="px-4 py-3 cc-card-header flex items-center justify-between">
            <span className="text-[13px] font-bold text-[var(--cc-ink)]">
              Connector runs — #{runsConnectorId}
            </span>
            <button
              type="button"
              onClick={() => setRunsConnectorId(null)}
              className="text-[12px] text-[var(--cc-subtle)] hover:text-[var(--cc-ink)] cursor-pointer"
            >
              Close
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                  <th className="px-4 py-2">Run</th>
                  <th className="px-4 py-2">Status</th>
                  <th className="px-4 py-2">Started</th>
                  <th className="px-4 py-2">Completed</th>
                  <th className="px-4 py-2">Error / Result</th>
                </tr>
              </thead>
              <tbody className="cc-table-body text-[12px]">
                {runsLoading ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-[var(--cc-muted)]">
                      Loading connector runs…
                    </td>
                  </tr>
                ) : connectorRuns.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-[var(--cc-muted)]">
                      No runs recorded for this connector.
                    </td>
                  </tr>
                ) : (
                  connectorRuns.map((cr) => (
                    <tr key={cr.id} className="cc-table-row">
                      <td className="px-4 py-2 cc-mono text-[var(--cc-subtle)]">#{cr.id}</td>
                      <td className={`px-4 py-2 font-medium ${statusTextTone(cr.status)}`}>
                        {humanizeStatus(cr.status)}
                      </td>
                      <td className="px-4 py-2 cc-mono text-[var(--cc-subtle)] whitespace-nowrap">
                        {formatEpoch(cr.started_at)}
                      </td>
                      <td className="px-4 py-2 cc-mono text-[var(--cc-subtle)] whitespace-nowrap">
                        {formatEpoch(cr.completed_at)}
                      </td>
                      <td className="px-4 py-2 max-w-[320px] truncate text-[var(--cc-muted)]">
                        {cr.last_error ? (
                          <span className="text-[var(--cc-critical)]">{cr.last_error}</span>
                        ) : (
                          cr.result || '—'
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="cc-card overflow-hidden">
        <div className="px-4 py-3 cc-card-header text-[13px] font-bold text-[var(--cc-ink)]">
          Automated connector proposals ({proposals.length})
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold uppercase tracking-[0.04em]">
                <th className="px-4 py-2">ID</th>
                <th className="px-4 py-2">Connector</th>
                <th className="px-4 py-2">Market</th>
                <th className="px-4 py-2">Outcome</th>
                <th className="px-4 py-2">Observed</th>
                <th className="px-4 py-2">Status</th>
                <th className="px-4 py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {proposals.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-[var(--cc-muted)]">
                    No automated connector proposals recorded yet.
                  </td>
                </tr>
              ) : (
                proposals.map((p) => (
                  <tr key={p.id} className="cc-table-row">
                    <td className="px-4 py-2 cc-mono text-[var(--cc-subtle)]">#{p.id}</td>
                    <td className="px-4 py-2 text-[var(--cc-ink)]">
                      {p.name || `#${p.connector_id}`}
                    </td>
                    <td className="px-4 py-2 cc-mono text-[var(--cc-muted)]">#{p.market_id}</td>
                    <td
                      className={`px-4 py-2 cc-mono font-bold uppercase ${sideTextTone(
                        p.proposed_outcome
                      )}`}
                    >
                      {p.proposed_outcome.toUpperCase()}
                    </td>
                    <td className="px-4 py-2 cc-mono text-[var(--cc-muted)]">{p.observed_value}</td>
                    <td className={`px-4 py-2 font-medium ${statusTextTone(p.status)}`}>
                      {humanizeStatus(p.status)}
                    </td>
                    <td className="px-4 py-2 text-right whitespace-nowrap">
                      {p.status === 'proposed' && canPropose ? (
                        <button
                          type="button"
                          disabled={busyId === p.id}
                          onClick={() => promoteProposal(p.id)}
                          className="cc-btn-primary h-7 px-2.5 text-[11px] disabled:opacity-50 cursor-pointer"
                        >
                          Promote to determination
                        </button>
                      ) : p.promoted_determination_id ? (
                        <span className="cc-mono text-[11px] text-[var(--cc-nominal)]">
                          Det #{p.promoted_determination_id}
                        </span>
                      ) : (
                        <span className="text-[var(--cc-subtle)]">—</span>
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
        open={modalOpen}
        title={editing ? `Edit connector #${editing.id}` : 'Add connector'}
        onClose={() => setModalOpen(false)}
        maxWidthClass="max-w-[560px]"
      >
        <form onSubmit={handleSave} className="space-y-3 text-[12px]">
          {formError && <StatusBanner tone="error">{formError}</StatusBanner>}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)] mb-1">
                Connector type *
              </label>
              <select
                disabled={Boolean(editing)}
                value={formType}
                onChange={(e) => {
                  setFormType(e.target.value);
                  setFormConfig({});
                }}
                className="cc-input w-full h-8 px-2.5"
              >
                {(registryList.length > 0
                  ? registryList
                  : [{ id: formType, name: formType, status: 'verified' }]
                ).map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({r.status})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)] mb-1">
                Name *
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="e.g. Generic JSON oracle"
                className="cc-input w-full h-8 px-2.5"
              />
            </div>
          </div>
          <label className="inline-flex items-center gap-2 text-[var(--cc-ink)] cursor-pointer">
            <input
              type="checkbox"
              checked={formEnabled}
              onChange={(e) => setFormEnabled(e.target.checked)}
            />
            Enabled
          </label>
          <div className="pt-2 border-t border-[var(--cc-border)]">
            <DynamicSchemaFields
              schema={activeDef?.schema ?? []}
              values={formConfig}
              onChange={(key, val) => setFormConfig((prev) => ({ ...prev, [key]: val }))}
              isEditing={Boolean(editing)}
            />
          </div>
          <div className="pt-3 border-t border-[var(--cc-border)] flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="cc-btn-secondary h-8 px-3 text-[12px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={formBusy}
              className="cc-btn-primary h-8 px-3 text-[12px] disabled:opacity-60 cursor-pointer"
            >
              {formBusy ? 'Saving…' : editing ? 'Save changes' : 'Create connector'}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}
