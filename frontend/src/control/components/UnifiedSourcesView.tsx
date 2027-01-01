import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import {
  ControlApi,
  formatApiError,
  type AdminProfile,
  type DataSourceInstance,
  type DataSourceRegistryDef,
  type DataSourceSchemaField,
  type SourceRunRow,
  type UnifiedSourceItem,
} from '../controlApi';
import {
  formatEpoch,
  formatShortEpoch,
  formatSourceName,
  humanizeStatus,
  statusTextTone,
} from '../format';
import { hasCapability } from '../roles';
import { ModalShell, StatusBanner } from './ui';

interface UnifiedSourcesViewProps {
  api: ControlApi;
  admin: AdminProfile;
  initialSourceKey?: string;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}

const DEFAULT_COMPETITION_SLUG = 'national-basketball-association';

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

function defaultConfigForSource(sourceKey: string): Record<string, string> {
  if (sourceKey === 'sportscore') {
    return { competition_slug: DEFAULT_COMPETITION_SLUG };
  }
  return {};
}

function modeLabelForKey(
  sourceKey: string,
  overviewByKey: Map<string, UnifiedSourceItem>
): string {
  const item = overviewByKey.get(sourceKey);
  if (item?.schedule_label) return item.schedule_label;
  if (item?.schedule_mode === 'manual') return 'Manual';
  const cap = item?.capability;
  if (cap) return cap.ingestion_label;
  if (sourceKey === 'sportscore') return 'Scheduled feed';
  if (sourceKey === 'rdb') return 'Manual';
  if (sourceKey === 'api_football') return 'Feature flagged (off)';
  return 'Manual';
}

export function UnifiedSourcesView({
  api,
  admin,
  initialSourceKey,
  onNavigate,
  onDataChanged,
}: UnifiedSourcesViewProps) {
  const canConfig = hasCapability(admin, 'sources_config');
  const canRun = hasCapability(admin, 'sources_run');

  const [registry, setRegistry] = useState<Record<string, DataSourceRegistryDef>>({});
  const [instances, setInstances] = useState<DataSourceInstance[]>([]);
  const [overview, setOverview] = useState<UnifiedSourceItem[]>([]);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [listFilter, setListFilter] = useState('');
  const [runs, setRuns] = useState<SourceRunRow[]>([]);
  const [outcomeFilter, setOutcomeFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [runsLoading, setRunsLoading] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Add / Edit modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DataSourceInstance | null>(null);
  const [formKey, setFormKey] = useState('');
  const [formName, setFormName] = useState('');
  const [formEnabled, setFormEnabled] = useState(true);
  const [formLimit, setFormLimit] = useState('3000');
  const [formConfig, setFormConfig] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [formBusy, setFormBusy] = useState(false);

  // Operator import runner state
  const [runBusy, setRunBusy] = useState(false);
  const [runResult, setRunResult] = useState<string | null>(null);
  const [runError, setRunError] = useState<string | null>(null);
  const [rplTarget, setRplTarget] = useState<'fixtures' | 'standings'>('fixtures');
  const [period, setPeriod] = useState('2026-12');
  const [fetchRemote, setFetchRemote] = useState(true);
  const [dryRun, setDryRun] = useState(false);
  const [rawInput, setRawInput] = useState('');
  const [cultureSeries, setCultureSeries] = useState('GLOBAL.CULTURE.MUSIC_VIEWS');
  const [cultureUseTestSnapshot, setCultureUseTestSnapshot] = useState(true);
  const [cultureTestValue, setCultureTestValue] = useState('');

  const addedSourceKeys = useMemo(
    () => new Set(instances.map((i) => i.source_key)),
    [instances]
  );

  const selectableRegistryKeys = useMemo(
    () => Object.keys(registry).filter((k) => k !== 'dummy'),
    [registry]
  );

  const availableRegistryKeys = useMemo(
    () => selectableRegistryKeys.filter((k) => !addedSourceKeys.has(k)),
    [selectableRegistryKeys, addedSourceKeys]
  );

  const overviewByKey = useMemo(() => {
    const map = new Map<string, UnifiedSourceItem>();
    for (const item of overview) {
      map.set(item.source_key, item);
    }
    return map;
  }, [overview]);

  const filteredInstances = useMemo(() => {
    const needle = listFilter.trim().toLowerCase();
    if (!needle) return instances;
    return instances.filter((i) =>
      `${i.name} ${i.source_key} ${formatSourceName(i.source_key, i.name)}`
        .toLowerCase()
        .includes(needle)
    );
  }, [instances, listFilter]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dsRes, ovRes] = await Promise.all([
        api.getDataSources(),
        api.getSourcesOverview().catch(() => null),
      ]);
      const cleanInstances = (dsRes.instances ?? []).filter((i) => i.source_key !== 'dummy');
      setRegistry(dsRes.registry ?? {});
      setInstances(cleanInstances);
      if (ovRes) {
        setOverview((ovRes.sources ?? []).filter((s) => s.source_key !== 'dummy'));
      }
      setSelectedId((prev) => {
        if (prev && cleanInstances.some((i) => i.id === prev)) return prev;
        if (initialSourceKey) {
          const match = cleanInstances.find((i) => i.source_key === initialSourceKey);
          if (match) return match.id;
        }
        return cleanInstances[0]?.id ?? null;
      });
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [api, initialSourceKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const selected = instances.find((i) => i.id === selectedId) ?? null;
  const selectedMeta = selected ? overviewByKey.get(selected.source_key) ?? null : null;
  const activeDef = registry[formKey];
  const activeFormMeta = formKey ? overviewByKey.get(formKey) ?? null : null;
  const isSelectedScheduled = Boolean(
    selected &&
      (selected.source_key === 'sportscore' || selectedMeta?.capability?.supports_scheduled_sync)
  );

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
      setRuns(res.items ?? []);
    } catch {
      setRuns([]);
    } finally {
      setRunsLoading(false);
    }
  }, [api, selectedId, outcomeFilter]);

  useEffect(() => {
    void loadRuns();
    setRunResult(null);
    setRunError(null);
  }, [loadRuns, selectedId]);

  function openCreate(preselectKey?: string) {
    if (availableRegistryKeys.length === 0) {
      setNotice('All available data sources have already been added.');
      return;
    }
    const preferred =
      preselectKey && availableRegistryKeys.includes(preselectKey)
        ? preselectKey
        : availableRegistryKeys.includes('sportscore')
          ? 'sportscore'
          : availableRegistryKeys[0] ?? '';
    const def = preferred ? registry[preferred] : undefined;
    setEditing(null);
    setFormKey(preferred);
    setFormName(def?.name ?? '');
    setFormEnabled(true);
    setFormLimit(String(def?.request_limits?.requests_per_day ?? 3000));
    setFormConfig(defaultConfigForSource(preferred));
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
    if (!formKey) {
      setFormError('Select a data source type.');
      return;
    }
    if (!editing && addedSourceKeys.has(formKey)) {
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
        setNotice(`Updated "${formName.trim()}".`);
      } else {
        const res = await api.createDataSource({
          source_key: formKey,
          name: formName.trim(),
          enabled: formEnabled,
          config: payloadConfig,
          request_limit: limitNum,
        });
        setNotice(`Added "${formName.trim()}". Run Sync or Import from the workspace to pull data.`);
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
      setNotice(`${inst.name} ${!inst.enabled ? 'enabled' : 'disabled'}.`);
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
      const res = await api.testDataSource(sourceId);
      setNotice(`Connection test passed for source #${sourceId}: ${JSON.stringify(res)}`);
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
      setNotice(
        `Sync completed for source #${sourceId} (${String((res as { records_changed?: number }).records_changed ?? 0)} fixtures updated). Open Markets → Events to create or auto-create markets.`
      );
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

  async function handleOperatorRun(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setRunBusy(true);
    setRunError(null);
    setRunResult(null);
    try {
      let res: Record<string, unknown>;
      if (selected.source_key === 'rpl_official') {
        res = await api.runRwandaSource('rpl', {
          target: rplTarget,
          fetch_remote: fetchRemote && !rawInput.trim(),
          html_text: rawInput.trim() || undefined,
          sync_kickoffs: true,
          dry_run: dryRun,
        });
        const upserted = (res.fixtures_upserted as { inserted?: number; updated?: number } | undefined) ?? {};
        const parsedCount = (res.parsed as { count?: number } | undefined)?.count ?? 0;
        setRunResult(
          dryRun
            ? `Preview complete: parsed ${parsedCount} ${rplTarget} record(s). Nothing was saved.`
            : `Imported ${parsedCount} ${rplTarget} record(s)` +
                (rplTarget === 'fixtures'
                  ? ` — ${upserted.inserted ?? 0} new, ${upserted.updated ?? 0} updated in Event Catalogue.`
                  : '.')
        );
      } else if (selected.source_key === 'nisr_cpi') {
        res = await api.runNisrCpi({
          period: period.trim(),
          fetch_remote: fetchRemote && !rawInput.trim(),
          html_base64: rawInput.trim() ? btoa(unescape(encodeURIComponent(rawInput.trim()))) : undefined,
          dry_run: dryRun,
        });
        const yoy = res.urban_yoy;
        setRunResult(
          dryRun
            ? `Preview complete for ${period}: Urban YoY = ${String(yoy ?? 'n/a')}%.`
            : `Saved NISR CPI ${period} reading (${String(yoy ?? 'n/a')}%). Open Imported data to create a linked market or propose resolution.`
        );
      } else if (selected.source_key === 'bnr_fx') {
        res = await api.runRwandaSource('bnr_fx', {
          period: period.trim() || undefined,
          fetch_remote: fetchRemote && !rawInput.trim(),
          raw_text: rawInput.trim() || undefined,
          dry_run: dryRun,
        });
        setRunResult(
          dryRun
            ? 'Preview complete.'
            : `BNR FX import saved for ${String(res.period ?? period)}. Open Imported data to create a linked market or propose resolution.`
        );
      } else if (selected.source_key === 'bnr_cbr') {
        if (!rawInput.trim()) {
          throw new Error('Paste the BNR Monetary Policy Committee release HTML/text first.');
        }
        await api.runRwandaSource('bnr_cbr', {
          period: period.trim(),
          html_text: rawInput.trim(),
          dry_run: dryRun,
        });
        setRunResult(dryRun ? 'Preview complete.' : 'BNR policy rate reading saved. Open Imported data to link a market.');
      } else if (selected.source_key === 'open_meteo') {
        await api.runRwandaSource('open_meteo', {
          period: period.trim() || undefined,
          fetch_remote: fetchRemote && !rawInput.trim(),
          raw_text: rawInput.trim() || undefined,
          dry_run: dryRun,
        });
        setRunResult(
          dryRun
            ? 'Preview complete.'
            : 'Open-Meteo weather reading saved. Open Imported data to create a weather market or propose resolution.'
        );
      } else if (selected.source_key === 'rse') {
        await api.runRwandaSource('rse', {
          period: period.trim() || undefined,
          fetch_remote: fetchRemote && !rawInput.trim(),
          html_text: rawInput.trim() || undefined,
          dry_run: dryRun,
        });
        setRunResult(dryRun ? 'Preview complete.' : 'RSE bulletin reading saved.');
      } else if (selected.source_key === 'worldbank') {
        await api.runRwandaSource('worldbank', {
          fetch_remote: fetchRemote && !rawInput.trim(),
          raw_text: rawInput.trim() || undefined,
          dry_run: dryRun,
        });
        setRunResult(dryRun ? 'Preview complete.' : 'World Bank macro reading saved.');
      } else if (selected.source_key === 'culture_feed') {
        const parsedVal = cultureTestValue.trim()
          ? Number.isFinite(Number(cultureTestValue.trim()))
            ? Number(cultureTestValue.trim())
            : cultureTestValue.trim()
          : undefined;
        res = await api.runCultureSource({
          series_code: cultureSeries,
          period: period.trim() || undefined,
          fetch_remote: !cultureUseTestSnapshot && fetchRemote && !rawInput.trim(),
          raw_text: rawInput.trim() || undefined,
          use_test_snapshot: cultureUseTestSnapshot && !rawInput.trim(),
          test_value: cultureUseTestSnapshot ? parsedVal : undefined,
          dry_run: dryRun,
        });
        const valText = String((res as { value?: unknown; observation?: { value?: unknown } }).value ?? (res as { observation?: { value?: unknown } }).observation?.value ?? 'saved');
        setRunResult(
          dryRun
            ? `Preview complete for ${cultureSeries} (${period}): value = ${valText}.`
            : `Culture ${cultureUseTestSnapshot && !rawInput.trim() ? 'test snapshot' : 'reading'} saved for ${cultureSeries} (${period}). Open Imported data to create a linked market or propose resolution.`
        );
      } else {
        throw new Error('This source does not support direct operator import.');
      }
      await load();
      await loadRuns();
      onDataChanged();
    } catch (err) {
      setRunError(formatApiError(err));
    } finally {
      setRunBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[16px] font-semibold text-[var(--cc-ink)]">Configured sources &amp; runs</h2>
          <p className="text-[12px] text-[var(--cc-muted)] mt-0.5">
            Select a source on the left to configure, run syncs or imports, and inspect its run history on the right.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {canConfig && (
            <button
              type="button"
              disabled={!loading && selectableRegistryKeys.length > 0 && availableRegistryKeys.length === 0}
              title={
                !loading && selectableRegistryKeys.length > 0 && availableRegistryKeys.length === 0
                  ? 'All available data sources are already added'
                  : 'Add a data source'
              }
              onClick={() => openCreate()}
              className="cc-btn-primary h-8 px-3 text-[12px] inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              {!loading && selectableRegistryKeys.length > 0 && availableRegistryKeys.length === 0
                ? 'All sources added'
                : 'Add source'}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              void load();
              void loadRuns();
            }}
            className="cc-btn-secondary h-8 px-3 text-[12px] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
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

      {loading && instances.length === 0 ? (
        <div className="cc-card px-6 py-14 text-center text-[12px] text-[var(--cc-muted)]">
          Loading configured data sources…
        </div>
      ) : instances.length === 0 ? (
        <div className="cc-card px-6 py-14 text-center">
          <div className="max-w-md mx-auto space-y-2.5">
            <p className="text-[14px] font-semibold text-[var(--cc-ink)]">No data sources configured yet</p>
            <p className="text-[12px] text-[var(--cc-muted)] leading-relaxed">
              Add SportScore to pull NBA schedules and scores, or add Rwanda Premier League, Open-Meteo (Weather), NISR CPI, BNR FX, or another official feed. Connecting a source never silently creates markets.
            </p>
            {canConfig && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => openCreate('sportscore')}
                  className="cc-btn-primary h-8 px-3.5 text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add source
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left column: Source list */}
          <aside className="lg:col-span-4 cc-card overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[12px]">
                <span className="font-semibold text-[var(--cc-ink)]">Sources</span>
                <span className="cc-mono text-[11px] text-[var(--cc-subtle)]">{instances.length}</span>
              </div>
              {canConfig && (
                <button
                  type="button"
                  onClick={() => openCreate()}
                  className="text-[11px] font-medium text-[var(--cc-accent)] hover:underline inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                  Add
                </button>
              )}
            </div>

            {instances.length > 4 && (
              <div className="px-3 py-2 border-b border-[var(--cc-border)]">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[var(--cc-subtle)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={listFilter}
                    onChange={(e) => setListFilter(e.target.value)}
                    placeholder="Filter sources…"
                    className="cc-input w-full h-8 pl-8 pr-2.5 text-[12px]"
                  />
                </div>
              </div>
            )}

            <div className="divide-y divide-[var(--cc-border)] max-h-[680px] overflow-y-auto">
              {filteredInstances.length === 0 ? (
                <div className="px-4 py-8 text-center text-[12px] text-[var(--cc-muted)]">
                  No sources match &ldquo;{listFilter}&rdquo;.
                </div>
              ) : (
                filteredInstances.map((inst) => {
                  const isActive = selectedId === inst.id;
                  return (
                    <button
                      key={inst.id}
                      type="button"
                      onClick={() => setSelectedId(inst.id)}
                      className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                        isActive
                          ? 'bg-[var(--cc-surface-subtle)]'
                          : 'hover:bg-[var(--cc-surface-subtle)]/60'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div
                            className={`text-[13px] font-semibold truncate ${
                              isActive ? 'text-[var(--cc-accent)]' : 'text-[var(--cc-ink)]'
                            }`}
                          >
                            {formatSourceName(inst.source_key, inst.name)}
                          </div>
                          <div className="text-[11px] text-[var(--cc-subtle)] mt-0.5 truncate">
                            <span className="cc-mono">{inst.source_key}</span>
                            <span aria-hidden="true"> · </span>
                            <span>{modeLabelForKey(inst.source_key, overviewByKey)}</span>
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-medium whitespace-nowrap shrink-0 ${
                            inst.enabled ? statusTextTone(inst.health) : 'text-[var(--cc-warning)]'
                          }`}
                        >
                          {inst.enabled ? humanizeStatus(inst.health) : 'Disabled'}
                        </span>
                      </div>

                      <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-[var(--cc-muted)] cc-mono">
                        <span>
                          {inst.requests_used_today} / {inst.request_limit} req
                        </span>
                        <span className="text-[var(--cc-subtle)]">
                          {inst.last_success ? formatShortEpoch(inst.last_success) : 'No runs yet'}
                        </span>
                      </div>
                      {inst.last_error && (
                        <div className="text-[11px] text-[var(--cc-critical)] truncate mt-1">
                          {inst.last_error}
                        </div>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          </aside>

          {/* Right column: Selected source configure + runs */}
          <section className="lg:col-span-8 space-y-4 min-w-0">
            {!selected ? (
              <div className="cc-card px-6 py-12 text-center text-[12px] text-[var(--cc-muted)]">
                Select a source from the list to view configuration and run history.
              </div>
            ) : (
              <>
                <div className="cc-card p-5 space-y-4">
                  {/* Header + actions */}
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--cc-border)] pb-4">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-[16px] font-semibold text-[var(--cc-ink)]">
                          {formatSourceName(selected.source_key, selected.name)}
                        </h3>
                        <span
                          className={`text-[12px] font-medium ${
                            selected.enabled
                              ? statusTextTone(selected.health)
                              : 'text-[var(--cc-warning)]'
                          }`}
                        >
                          · {selected.enabled ? humanizeStatus(selected.health) : 'Disabled'}
                        </span>
                      </div>
                      <div className="text-[11px] text-[var(--cc-subtle)]">
                        <span className="cc-mono">Source #{selected.id}</span>
                        <span aria-hidden="true"> · </span>
                        <span className="cc-mono">{selected.source_key}</span>
                        <span aria-hidden="true"> · </span>
                        <span>{modeLabelForKey(selected.source_key, overviewByKey)}</span>
                      </div>
                      {selectedMeta?.capability.notes && (
                        <p className="text-[12px] text-[var(--cc-muted)] pt-0.5 max-w-2xl">
                          {selectedMeta.capability.notes}
                        </p>
                      )}
                    </div>

                    {canConfig && (
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          disabled={busyId === selected.id}
                          onClick={() => void handleTest(selected.id)}
                          className="cc-btn-secondary h-8 px-2.5 text-[12px] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          Test
                        </button>
                        {isSelectedScheduled && (
                          <button
                            type="button"
                            disabled={busyId === selected.id}
                            onClick={() => void handleSync(selected.id)}
                            className="cc-btn-secondary h-8 px-2.5 text-[12px] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                          >
                            Sync
                          </button>
                        )}
                        {selected.source_key === 'sportscore' && (
                          <button
                            type="button"
                            disabled={busyId === selected.id}
                            onClick={() => void handleLiveSync(selected.id)}
                            className="cc-btn-secondary h-8 px-2.5 text-[12px] text-[var(--cc-info)] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                          >
                            Live sync
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === selected.id}
                          onClick={() => openEdit(selected)}
                          className="cc-btn-secondary h-8 px-2.5 text-[12px] inline-flex items-center gap-1 disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                          Configure
                        </button>
                        <button
                          type="button"
                          disabled={busyId === selected.id}
                          onClick={() => void handleToggleEnabled(selected)}
                          className="cc-btn-secondary h-8 px-2.5 text-[12px] text-[var(--cc-muted)] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                        >
                          {selected.enabled ? 'Disable' : 'Enable'}
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Clean hairline stats strip (no nested bordered card boxes) */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-[12px] pb-4 border-b border-[var(--cc-border)]">
                    <div>
                      <div className="text-[11px] text-[var(--cc-subtle)]">Requests today</div>
                      <div className="cc-mono font-semibold text-[var(--cc-ink)] mt-0.5 tabular-nums">
                        {selected.requests_used_today} / {selected.request_limit}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--cc-subtle)]">Last success</div>
                      <div className="cc-mono text-[var(--cc-ink)] mt-0.5 tabular-nums">
                        {formatEpoch(selected.last_success)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--cc-subtle)]">Ingestion</div>
                      <div className="font-semibold text-[var(--cc-ink)] mt-0.5">
                        {selectedMeta?.schedule_mode === 'manual'
                          ? 'Manual'
                          : selectedMeta?.capability.supports_scheduled_sync
                            ? selectedMeta?.schedule_label || 'Scheduled + manual'
                            : 'Manual'}
                      </div>
                    </div>
                    <div>
                      <div className="text-[11px] text-[var(--cc-subtle)]">Market creation</div>
                      <div className="font-semibold text-[var(--cc-ink)] mt-0.5">
                        {selected.source_key === 'sportscore' || selected.source_key === 'rpl_official'
                          ? 'From Events tab'
                          : 'From Imported data'}
                      </div>
                    </div>
                  </div>

                  {selected.last_error && (
                    <StatusBanner tone="error">{selected.last_error}</StatusBanner>
                  )}

                  {/* Run / Import panel */}
                  <div className="space-y-3">
                    <div className="text-[12px] font-semibold text-[var(--cc-ink)]">
                      {selected.source_key === 'sportscore'
                        ? 'Run fixture & score sync'
                        : 'Run import'}
                    </div>
                    {runResult && <StatusBanner tone="ok">{runResult}</StatusBanner>}
                    {runError && <StatusBanner tone="error">{runError}</StatusBanner>}

                    {selected.source_key === 'sportscore' ? (
                      <div className="space-y-3">
                        <p className="text-[12px] text-[var(--cc-muted)]">
                          Imports schedule dates, scores, and statuses for{' '}
                          <span className="cc-mono text-[var(--cc-ink)]">
                            {String(selected.config?.competition_slug || DEFAULT_COMPETITION_SLUG)}
                          </span>
                          . Syncing never creates markets silently — head to{' '}
                          <button
                            type="button"
                            onClick={() => onNavigate('/control/markets/events')}
                            className="text-[var(--cc-accent)] hover:underline cursor-pointer"
                          >
                            Markets → Events
                          </button>{' '}
                          to select fixtures and draft or auto-create markets.
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={!canConfig || busyId === selected.id}
                            onClick={() => void handleSync(selected.id)}
                            className="cc-btn-primary h-8 px-3.5 text-[12px] inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                            {busyId === selected.id ? 'Syncing…' : 'Sync schedule now'}
                          </button>
                          <button
                            type="button"
                            disabled={!canConfig || busyId === selected.id}
                            onClick={() => void handleLiveSync(selected.id)}
                            className="cc-btn-secondary h-8 px-3 text-[12px] text-[var(--cc-info)] disabled:opacity-50 cursor-pointer"
                          >
                            Live scores sync
                          </button>
                        </div>
                      </div>
                    ) : selectedMeta?.capability.supports_manual_run ? (
                      <form onSubmit={handleOperatorRun} className="space-y-3 text-[12px]">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                          {selected.source_key === 'rpl_official' ? (
                            <div className="sm:col-span-2">
                              <label className="block text-[11px] text-[var(--cc-subtle)] mb-1">
                                Target dataset
                              </label>
                              <select
                                value={rplTarget}
                                onChange={(e) => setRplTarget(e.target.value as 'fixtures' | 'standings')}
                                className="cc-input w-full h-8 px-2.5"
                              >
                                <option value="fixtures">Fixtures (upserts into Event Catalogue)</option>
                                <option value="standings">Standings table snapshot</option>
                              </select>
                            </div>
                          ) : selected.source_key === 'culture_feed' ? (
                            <>
                              <div>
                                <label className="block text-[11px] text-[var(--cc-subtle)] mb-1">
                                  Culture series
                                </label>
                                <select
                                  value={cultureSeries}
                                  onChange={(e) => setCultureSeries(e.target.value)}
                                  className="cc-input w-full h-8 px-2.5"
                                >
                                  <option value="GLOBAL.CULTURE.MOVIE_CHARTS">Movie Charts (Weekly views)</option>
                                  <option value="GLOBAL.CULTURE.ROTTEN_TOMATOES">Rotten Tomatoes (Score %)</option>
                                  <option value="GLOBAL.CULTURE.MUSIC_VIEWS">Music Views (Daily YouTube)</option>
                                  <option value="GLOBAL.CULTURE.AWARDS">Awards (Oscars / Grammys)</option>
                                  <option value="RWA.CULTURE.FESTIVAL">Rwanda Arts &amp; Festivals</option>
                                  <option value="GLOBAL.CULTURE.TELEVISION">Television (Weekly hours)</option>
                                  <option value="GLOBAL.CULTURE.GAMING">Video Games (Release / Sales)</option>
                                </select>
                              </div>
                              <div>
                                <label className="block text-[11px] text-[var(--cc-subtle)] mb-1">
                                  Period
                                </label>
                                <input
                                  type="text"
                                  value={period}
                                  onChange={(e) => setPeriod(e.target.value)}
                                  placeholder="e.g. 2026-12"
                                  className="cc-input w-full h-8 px-2.5 cc-mono"
                                />
                              </div>
                              {cultureUseTestSnapshot && (
                                <div className="sm:col-span-2">
                                  <label className="block text-[11px] text-[var(--cc-subtle)] mb-1">
                                    Optional test snapshot value (tagged is_test_data=true)
                                  </label>
                                  <input
                                    type="text"
                                    value={cultureTestValue}
                                    onChange={(e) => setCultureTestValue(e.target.value)}
                                    placeholder="Leave blank for series default test snapshot"
                                    className="cc-input w-full h-8 px-2.5 cc-mono"
                                  />
                                </div>
                              )}
                            </>
                          ) : selected.source_key !== 'worldbank' ? (
                            <div>
                              <label className="block text-[11px] text-[var(--cc-subtle)] mb-1">
                                Period
                              </label>
                              <input
                                type="text"
                                value={period}
                                onChange={(e) => setPeriod(e.target.value)}
                                placeholder="e.g. 2026-12"
                                className="cc-input w-full h-8 px-2.5 cc-mono"
                              />
                            </div>
                          ) : null}
                        </div>

                        <div>
                          <label className="block text-[11px] text-[var(--cc-subtle)] mb-1">
                            Optional raw HTML/JSON paste (leave blank to fetch live)
                          </label>
                          <textarea
                            rows={3}
                            value={rawInput}
                            onChange={(e) => setRawInput(e.target.value)}
                            placeholder="Paste official page source or leave blank to fetch directly…"
                            className="cc-input w-full p-2.5 text-[11px] cc-mono"
                          />
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-4 text-[11px] text-[var(--cc-muted)]">
                            {selected.source_key === 'culture_feed' && (
                              <label className="inline-flex items-center gap-1.5 cursor-pointer text-[var(--cc-warning)]">
                                <input
                                  type="checkbox"
                                  checked={cultureUseTestSnapshot}
                                  onChange={(e) => setCultureUseTestSnapshot(e.target.checked)}
                                />
                                Use clearly tagged test snapshot
                              </label>
                            )}
                            {selected.source_key !== 'bnr_cbr' && !(selected.source_key === 'culture_feed' && cultureUseTestSnapshot) && (
                              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={fetchRemote}
                                  onChange={(e) => setFetchRemote(e.target.checked)}
                                />
                                Fetch live URL
                              </label>
                            )}
                            <label className="inline-flex items-center gap-1.5 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={dryRun}
                                onChange={(e) => setDryRun(e.target.checked)}
                              />
                              Preview only (dry run)
                            </label>
                          </div>
                          <button
                            type="submit"
                            disabled={!canRun || runBusy}
                            className="cc-btn-primary h-8 px-3.5 text-[12px] inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                          >
                            <Play className="w-3.5 h-3.5" />
                            {runBusy ? 'Running import…' : dryRun ? 'Preview import' : 'Run import'}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="text-[12px] text-[var(--cc-muted)]">
                        Automated sync is not enabled for this source. Upload supporting documents under Evidence archive and record verified readings manually.
                      </div>
                    )}
                  </div>

                  {/* Next step links */}
                  <div className="flex flex-wrap items-center gap-2 pt-3 border-t border-[var(--cc-border)]">
                    {selected.source_key === 'sportscore' || selected.source_key === 'rpl_official' ? (
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate(
                            selected.source_key === 'rpl_official'
                              ? '/control/markets/events?source=rpl_official'
                              : '/control/markets/events?source=sportscore'
                          )
                        }
                        className="cc-btn-secondary h-8 px-3 text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        Open in Event Catalogue
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onNavigate('/control/sources/observations')}
                        className="cc-btn-secondary h-8 px-3 text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        Inspect imported data
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onNavigate('/control/sources/evidence')}
                      className="cc-btn-secondary h-8 px-3 text-[12px] cursor-pointer"
                    >
                      Evidence archive
                    </button>
                  </div>
                </div>

                {/* Recent sync runs full-width in right column */}
                <div className="cc-card overflow-hidden">
                  <div className="px-4 py-3 cc-card-header flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[13px] font-semibold text-[var(--cc-ink)]">
                      Recent runs — {formatSourceName(selected.source_key, selected.name)}
                    </div>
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
                        <tr className="cc-table-head text-[11px] font-semibold">
                          <th className="px-3.5 py-2.5">Run</th>
                          <th className="px-3.5 py-2.5">Job</th>
                          <th className="px-3.5 py-2.5">Outcome</th>
                          <th className="px-3.5 py-2.5 text-right">HTTP</th>
                          <th className="px-3.5 py-2.5 text-right">Changed</th>
                          <th className="px-3.5 py-2.5">Error</th>
                          <th className="px-3.5 py-2.5">Started</th>
                          <th className="px-3.5 py-2.5 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="cc-table-body text-[12px]">
                        {runsLoading ? (
                          <tr>
                            <td colSpan={8} className="px-4 py-8 text-center text-[var(--cc-muted)]">
                              Loading runs…
                            </td>
                          </tr>
                        ) : runs.length === 0 ? (
                          <tr>
                            <td colSpan={8} className="px-4 py-8 text-center text-[var(--cc-muted)]">
                              No runs recorded yet for this source.
                            </td>
                          </tr>
                        ) : (
                          runs.map((r) => (
                            <tr key={r.id} className="cc-table-row">
                              <td className="px-3.5 py-2.5 cc-mono text-[var(--cc-subtle)] tabular-nums">
                                #{r.id}
                              </td>
                              <td className="px-3.5 py-2.5 text-[var(--cc-ink)] cc-mono text-[11px] whitespace-nowrap">
                                {r.job_type}
                              </td>
                              <td
                                className={`px-3.5 py-2.5 font-medium whitespace-nowrap ${statusTextTone(r.outcome ?? '')}`}
                              >
                                <span className="inline-flex items-center gap-1">
                                  {r.outcome === 'success' && <CheckCircle2 className="w-3 h-3" />}
                                  {humanizeStatus(r.outcome)}
                                </span>
                              </td>
                              <td className="px-3.5 py-2.5 text-right cc-mono text-[var(--cc-muted)] tabular-nums">
                                {r.http_status ?? '—'}
                              </td>
                              <td className="px-3.5 py-2.5 text-right cc-mono text-[var(--cc-muted)] tabular-nums">
                                {r.records_changed ?? r.records_written ?? '—'}
                              </td>
                              <td className="px-3.5 py-2.5 text-[var(--cc-critical)] max-w-[180px] truncate">
                                {r.error || '—'}
                              </td>
                              <td className="px-3.5 py-2.5 cc-mono text-[11px] text-[var(--cc-subtle)] whitespace-nowrap tabular-nums">
                                {formatEpoch(r.started ?? r.created)}
                              </td>
                              <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                                {canConfig && r.outcome === 'error' && selected.source_key === 'sportscore' ? (
                                  <button
                                    type="button"
                                    disabled={busyId === r.source_id}
                                    onClick={() => void handleSync(r.source_id)}
                                    className="cc-btn-secondary h-7 px-2 text-[11px] disabled:opacity-50 cursor-pointer"
                                  >
                                    Retry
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
              </>
            )}
          </section>
        </div>
      )}

      <ModalShell
        open={modalOpen}
        title={editing ? `Configure ${editing.name}` : 'Add data source'}
        onClose={() => setModalOpen(false)}
        maxWidthClass="max-w-[560px]"
      >
        <form onSubmit={handleSave} className="space-y-3.5 text-[12px]">
          {formError && <StatusBanner tone="error">{formError}</StatusBanner>}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-semibold text-[var(--cc-subtle)] mb-1">
                Source type *
              </label>
              <select
                disabled={Boolean(editing)}
                value={formKey}
                onChange={(e) => {
                  const nextKey = e.target.value;
                  setFormKey(nextKey);
                  setFormConfig(defaultConfigForSource(nextKey));
                  const def = registry[nextKey];
                  if (def) {
                    setFormName(def.name);
                    if (def.request_limits?.requests_per_day) {
                      setFormLimit(String(def.request_limits.requests_per_day));
                    }
                  }
                }}
                className="cc-input w-full h-9 px-2.5"
              >
                {(editing ? [editing.source_key] : availableRegistryKeys).map((k) => (
                  <option key={k} value={k}>
                    {registry[k]?.name ?? k} — {modeLabelForKey(k, overviewByKey)}
                  </option>
                ))}
              </select>
              {activeFormMeta?.capability.notes && (
                <p className="text-[11px] text-[var(--cc-muted)] mt-1">
                  {activeFormMeta.capability.notes}
                </p>
              )}
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--cc-subtle)] mb-1">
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

            <div>
              <label className="block text-[11px] font-semibold text-[var(--cc-subtle)] mb-1">
                Daily request limit *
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
          </div>

          <div className="pt-2 border-t border-[var(--cc-border)] space-y-2">
            <div className="text-[11px] font-semibold text-[var(--cc-subtle)]">Configuration</div>
            {(activeDef?.schema ?? []).length === 0 ? (
              <p className="text-[12px] text-[var(--cc-muted)]">
                No extra credentials required. After adding this source, use the Run import panel on the right to fetch or paste official releases.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(activeDef?.schema ?? []).map((field) => (
                  <div key={field.key}>
                    <label className="block text-[11px] font-semibold text-[var(--cc-subtle)] mb-1">
                      {field.label}
                      {field.required ? ' *' : ''}
                    </label>
                    {field.type === 'select' ? (
                      <select
                        required={Boolean(field.required)}
                        value={formConfig[field.key] ?? field.options?.[0] ?? ''}
                        onChange={(e) =>
                          setFormConfig((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        className="cc-input w-full h-8 px-2.5"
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
                        required={Boolean(field.required) && !(editing && field.type === 'secret')}
                        value={formConfig[field.key] ?? ''}
                        onChange={(e) =>
                          setFormConfig((prev) => ({ ...prev, [field.key]: e.target.value }))
                        }
                        placeholder={
                          editing && field.type === 'secret'
                            ? '******** (leave unchanged)'
                            : field.key === 'competition_slug'
                              ? DEFAULT_COMPETITION_SLUG
                              : ''
                        }
                        className="cc-input w-full h-8 px-2.5"
                      />
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <label className="inline-flex items-center gap-2 text-[12px] text-[var(--cc-ink)] cursor-pointer">
            <input
              type="checkbox"
              checked={formEnabled}
              onChange={(e) => setFormEnabled(e.target.checked)}
            />
            Enabled (active for scheduling and runs)
          </label>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--cc-border)]">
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
              className="cc-btn-primary h-8 px-3.5 text-[12px] disabled:opacity-60 cursor-pointer"
            >
              {formBusy ? 'Saving…' : editing ? 'Save changes' : 'Add source'}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}
