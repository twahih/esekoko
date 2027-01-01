import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import {
  ControlApi,
  formatApiError,
  isApiStatus,
  type AdminProfile,
  type MarketCatalogRow,
  type MarketDetailResponse,
} from '../controlApi';
import {
  datetimeLocalToEpoch,
  epochToDatetimeLocal,
  EXCHANGE_CATEGORIES,
  formatEpoch,
  formatShortEpoch,
  humanizeStatus,
  sideTextTone,
  statusTextTone,
} from '../format';
import type { ParsedControlRoute } from '../routes';
import { CreateMarketView } from './MarketSupplyViews';
import { MarketTemplatesView, UnifiedEventsView } from './UnifiedEventsView';

interface MarketsWorkspaceProps {
  route: ParsedControlRoute;
  api: ControlApi;
  admin: AdminProfile;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}

const MARKET_TABS = [
  { label: 'All markets', path: '/control/markets', section: null },
  { label: 'Events', path: '/control/markets/events', section: 'events' },
  { label: 'Create market', path: '/control/markets/new', section: 'new' },
  { label: 'Templates', path: '/control/markets/templates', section: 'templates' },
];

type MarketPreset =
  | 'all'
  | 'draft'
  | 'scheduled'
  | 'open'
  | 'closing_soon'
  | 'paused'
  | 'closed'
  | 'settled';

function presetFromStatus(raw: string): MarketPreset {
  const s = raw.trim().toLowerCase();
  if (
    s === 'draft' ||
    s === 'scheduled' ||
    s === 'open' ||
    s === 'paused' ||
    s === 'closed' ||
    s === 'settled'
  ) {
    return s;
  }
  return 'all';
}

function formatPublishBlocker(code: string): string {
  switch (code) {
    case 'closes_in_past':
      return 'Close time passed';
    case 'translations_missing':
      return 'Missing EN/FR/RW copy';
    case 'wording_missing':
      return 'Outcome wording missing';
    case 'wording_unreviewed':
      return 'Wording needs review';
    default:
      return humanizeStatus(code);
  }
}

export function MarketsWorkspace({
  route,
  api,
  admin,
  onNavigate,
  onDataChanged,
}: MarketsWorkspaceProps) {
  const canMutate =
    admin.role === 'owner' ||
    admin.role === 'platform_admin' ||
    admin.role === 'market_creator';

  let content = (
    <MarketsCatalogView
      api={api}
      canMutate={canMutate}
      initialQuery={route.query.get('q') ?? ''}
      initialStatus={route.query.get('status') ?? ''}
      onNavigate={onNavigate}
      onDataChanged={onDataChanged}
    />
  );

  if (route.section === 'new') {
    content = (
      <CreateMarketView
        api={api}
        canMutate={canMutate}
        query={route.query}
        onNavigate={onNavigate}
        onDataChanged={onDataChanged}
      />
    );
  } else if (route.section === 'events' || route.section === 'nba' || route.section === 'rpl') {
    content = (
      <UnifiedEventsView
        api={api}
        canMutate={canMutate}
        initialCompetition={
          route.section === 'nba'
            ? 'NBA'
            : route.section === 'rpl'
              ? 'Rwanda Premier League'
              : (route.query.get('competition') ?? '')
        }
        initialSourceKey={
          route.section === 'rpl'
            ? 'rpl_official'
            : route.section === 'nba'
              ? 'sportscore'
              : (route.query.get('source') ?? '')
        }
        onNavigate={onNavigate}
        onDataChanged={onDataChanged}
      />
    );
  } else if (route.section === 'templates') {
    content = <MarketTemplatesView api={api} onNavigate={onNavigate} />;
  } else if (route.entityId) {
    const marketId = Number(route.entityId);
    content =
      Number.isInteger(marketId) && marketId > 0 ? (
        <MarketDetailView
          marketId={marketId}
          initialTab={route.query.get('tab') ?? 'overview'}
          initialOpenPublish={route.query.get('publish') === '1'}
          api={api}
          canMutate={canMutate}
          onNavigate={onNavigate}
          onDataChanged={onDataChanged}
        />
      ) : (
        <div className="cc-card p-6 text-[13px] text-[var(--cc-critical)]">
          Invalid market ID: <span className="cc-mono">{route.entityId}</span>
        </div>
      );
  }

  return (
    <div className="space-y-5">
      {/* Domain sub-navigation */}
      <div className="flex flex-wrap items-center gap-1 border-b border-[var(--cc-border)] pb-2">
        {MARKET_TABS.map((tab) => {
          const active =
            !route.entityId &&
            (route.section === tab.section ||
              (tab.section === 'events' && (route.section === 'nba' || route.section === 'rpl')));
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

      {content}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Catalog View (/control/markets)
// ---------------------------------------------------------------------------
function MarketsCatalogView({
  api,
  canMutate,
  initialQuery,
  initialStatus,
  onNavigate,
  onDataChanged,
}: {
  api: ControlApi;
  canMutate: boolean;
  initialQuery: string;
  initialStatus: string;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}) {
  const [preset, setPreset] = useState<MarketPreset>(() => presetFromStatus(initialStatus));
  const [statusFilter, setStatusFilter] = useState(() => initialStatus.trim().toLowerCase());
  const [categoryFilter, setCategoryFilter] = useState('');
  const [sort, setSort] = useState<'id_desc' | 'closes_asc' | 'closes_desc'>('id_desc');
  const [searchInput, setSearchInput] = useState(initialQuery);
  const [appliedQuery, setAppliedQuery] = useState(initialQuery);

  const [rows, setRows] = useState<MarketCatalogRow[]>([]);
  const [total, setTotal] = useState<number | null>(null);
  const [statusCounts, setStatusCounts] = useState<Record<string, number>>({});
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [denied, setDenied] = useState(false);

  const [csvOpen, setCsvOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [csvBusy, setCsvBusy] = useState(false);
  const [csvMessage, setCsvMessage] = useState<string | null>(null);
  const [csvError, setCsvError] = useState<string | null>(null);

  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [bulkAction, setBulkAction] = useState<'publish' | 'pause' | 'resume' | 'close' | null>(null);
  const [bulkReason, setBulkReason] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkNotice, setBulkNotice] = useState<string | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);

  const [rowActionBusyId, setRowActionBusyId] = useState<number | null>(null);
  const [quickPublishRow, setQuickPublishRow] = useState<MarketCatalogRow | null>(null);
  const [qpMode, setQpMode] = useState<'open_now' | 'schedule'>('open_now');
  const [qpOpens, setQpOpens] = useState('');
  const [qpCloses, setQpCloses] = useState('');
  const [qpReviewWording, setQpReviewWording] = useState(true);
  const [qpBusy, setQpBusy] = useState(false);
  const [qpError, setQpError] = useState<string | null>(null);

  useEffect(() => {
    setSearchInput(initialQuery);
    setAppliedQuery(initialQuery);
  }, [initialQuery]);

  useEffect(() => {
    if (initialStatus) {
      const normalized = initialStatus.trim().toLowerCase();
      setPreset(presetFromStatus(normalized));
      setStatusFilter(normalized);
      setSort('id_desc');
    }
  }, [initialStatus]);

  function applyPreset(next: MarketPreset) {
    setPreset(next);
    if (next === 'all') {
      setStatusFilter('');
      setSort('id_desc');
    } else if (next === 'closing_soon') {
      setStatusFilter('open');
      setSort('closes_asc');
    } else {
      setStatusFilter(next);
      setSort('id_desc');
    }
  }

  function openQuickPublishModal(row: MarketCatalogRow) {
    const now = Math.floor(Date.now() / 1000);
    const defaultOpen = now + 300;
    const defaultClose = row.closes_at > now + 60 ? row.closes_at : now + 86400;
    setQuickPublishRow(row);
    setQpMode(row.status === 'scheduled' ? 'open_now' : 'open_now');
    setQpOpens(epochToDatetimeLocal(row.open_at > defaultOpen ? row.open_at : defaultOpen));
    setQpCloses(epochToDatetimeLocal(defaultClose));
    setQpReviewWording(true);
    setQpError(null);
  }

  const fetchPage = useCallback(
    async (cursor?: string, append = false) => {
      if (append) setLoadingMore(true);
      else {
        setLoading(true);
        setError(null);
        setDenied(false);
      }

      try {
        const res = await api.listMarketsV2({
          q: appliedQuery.trim() || undefined,
          status: statusFilter || undefined,
          category: categoryFilter || undefined,
          sort,
          limit: 25,
          cursor,
          include_total: !append,
        });
        setRows((prev) => (append ? [...prev, ...res.items] : res.items));
        if (typeof res.page.total === 'number') setTotal(res.page.total);
        if (res.status_counts) setStatusCounts(res.status_counts);
        setHasMore(res.page.has_more);
        setNextCursor(res.page.next_cursor);
      } catch (err) {
        if (isApiStatus(err, 403)) setDenied(true);
        else setError(formatApiError(err));
      } finally {
        setLoading(false);
        setLoadingMore(false);
      }
    },
    [api, appliedQuery, statusFilter, categoryFilter, sort]
  );

  useEffect(() => {
    fetchPage();
  }, [fetchPage]);

  async function handleCsvSubmit(e: FormEvent) {
    e.preventDefault();
    setCsvError(null);
    setCsvMessage(null);
    if (!csvText.trim()) {
      setCsvError('Paste CSV text with headers: category,title,rules,source,closes_at');
      return;
    }
    setCsvBusy(true);
    try {
      const res = await api.importMarketsCsv(csvText.trim());
      setCsvMessage(
        `Imported ${res.ids.length} draft market(s): ${res.ids.map((id) => `#${id}`).join(', ')}`
      );
      setCsvText('');
      fetchPage();
      onDataChanged();
    } catch (err) {
      setCsvError(formatApiError(err));
    } finally {
      setCsvBusy(false);
    }
  }

  function toggleSelect(id: number) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleSelectAll() {
    if (rows.length === 0) return;
    const allSelected = rows.every((r) => selectedIds.includes(r.id));
    setSelectedIds(allSelected ? [] : rows.map((r) => r.id));
  }

  function exportSelectedCsv() {
    const selectedRows = rows.filter((r) => selectedIds.includes(r.id));
    const sourceRows = selectedRows.length > 0 ? selectedRows : rows;
    if (sourceRows.length === 0) return;
    const header = 'id,category,title,status,source,closes_at_utc,open_orders,volume,eligibility';
    const escape = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = sourceRows.map((m) =>
      [
        m.id,
        escape(m.category),
        escape(m.title),
        m.status,
        escape(m.source),
        escape(formatEpoch(m.closes_at)),
        m.open_order_count,
        m.trade_volume_contracts,
        m.real_money_eligible ? 'Real money' : 'Simulation',
      ].join(',')
    );
    const blob = new Blob([[header, ...lines].join('\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `esokoko-markets-${Math.floor(Date.now() / 1000)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleBulkSubmit(e: FormEvent) {
    e.preventDefault();
    if (!bulkAction || selectedIds.length === 0) return;
    if (bulkReason.trim().length < 3) {
      setBulkError('Enter an operational reason (at least 3 characters).');
      return;
    }
    setBulkBusy(true);
    setBulkError(null);
    setBulkNotice(null);
    try {
      const res = await api.bulkMarketLifecycle({
        market_ids: selectedIds,
        action: bulkAction,
        reason: bulkReason.trim(),
      });
      const processedCount = res.processed.length;
      const skippedCount = res.skipped.length;
      const skipPreview =
        skippedCount > 0
          ? ` — ${res.skipped
              .slice(0, 2)
              .map((s) => `#${s.market_id}: ${s.reason}`)
              .join('; ')}${skippedCount > 2 ? ` (+${skippedCount - 2} more)` : ''}`
          : '';
      setBulkNotice(
        `Batch ${bulkAction}: ${processedCount} updated${
          skippedCount > 0 ? `, ${skippedCount} skipped${skipPreview}` : ''
        }.`
      );
      setBulkAction(null);
      setBulkReason('');
      setSelectedIds([]);
      await fetchPage();
      onDataChanged();
    } catch (err) {
      setBulkError(formatApiError(err));
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleRowOpenScheduled(m: MarketCatalogRow) {
    setRowActionBusyId(m.id);
    setBulkError(null);
    setBulkNotice(null);
    try {
      await api.openMarket(m.id);
      setBulkNotice(`Opened scheduled market #${m.id} for live trading.`);
      await fetchPage();
      onDataChanged();
    } catch (err) {
      setBulkError(`#${m.id}: ${formatApiError(err)}`);
    } finally {
      setRowActionBusyId(null);
    }
  }

  async function handleQuickPublishSubmit(e: FormEvent) {
    e.preventDefault();
    if (!quickPublishRow) return;
    const closesAt = datetimeLocalToEpoch(qpCloses);
    if (!closesAt) {
      setQpError('Enter a valid closing timestamp.');
      return;
    }
    const opensAt = qpMode === 'schedule' ? datetimeLocalToEpoch(qpOpens) : undefined;
    if (qpMode === 'schedule' && !opensAt) {
      setQpError('Enter a valid scheduled opening timestamp.');
      return;
    }
    setQpBusy(true);
    setQpError(null);
    setBulkNotice(null);
    try {
      const res = await api.publishMarket(quickPublishRow.id, {
        publish_mode: qpMode,
        opens_at: opensAt ?? undefined,
        closes_at: closesAt,
        review_wording: qpReviewWording,
      });
      const publishedId = quickPublishRow.id;
      setQuickPublishRow(null);
      setBulkNotice(
        res.status === 'scheduled'
          ? `Market #${publishedId} scheduled to open automatically.`
          : `Market #${publishedId} is now open for trading.`
      );
      await fetchPage();
      onDataChanged();
    } catch (err) {
      setQpError(formatApiError(err));
    } finally {
      setQpBusy(false);
    }
  }

  const presetItems: Array<{ id: MarketPreset; label: string; count?: number }> = [
    { id: 'all', label: 'All', count: statusCounts.all },
    { id: 'draft', label: 'Drafts', count: statusCounts.draft },
    { id: 'scheduled', label: 'Scheduled', count: statusCounts.scheduled },
    { id: 'open', label: 'Open', count: statusCounts.open },
    { id: 'closing_soon', label: 'Closing soonest' },
    { id: 'paused', label: 'Paused', count: statusCounts.paused },
    { id: 'closed', label: 'Closed', count: statusCounts.closed },
    { id: 'settled', label: 'Settled', count: statusCounts.settled },
  ];

  const hasFilters = Boolean(appliedQuery.trim() || statusFilter || categoryFilter || sort !== 'id_desc');

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-[20px] font-bold tracking-[-0.02em] text-[var(--cc-ink)]">
            Markets
          </h1>
          <p className="mt-0.5 text-[13px] text-[var(--cc-muted)]">
            Exchange contract directory across binary prediction markets, event groups, and sports schedules.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canMutate && (
            <>
              <button
                type="button"
                onClick={() => {
                  setCsvMessage(null);
                  setCsvError(null);
                  setCsvOpen(true);
                }}
                className="inline-flex items-center gap-1.5 h-8 px-3 cc-btn-secondary text-[12px] font-semibold whitespace-nowrap cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                Import CSV
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/control/markets/new')}
                className="inline-flex items-center gap-1.5 h-8 px-3 cc-btn-primary text-[12px] whitespace-nowrap cursor-pointer cc-transition"
              >
                <Plus className="h-3.5 w-3.5" />
                Create market
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => fetchPage()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 h-8 px-3 cc-btn-secondary text-[12px] font-semibold disabled:opacity-60 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Filters & Preset Bar */}
      <div className="cc-card p-3 space-y-2.5">
        <div className="flex flex-wrap items-center gap-1.5 border-b border-[var(--cc-border)] pb-2.5">
          {presetItems.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p.id)}
              className={`h-7 px-2.5 rounded-[5px] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer cc-transition ${
                preset === p.id
                  ? 'bg-[var(--cc-accent-bg)] text-[var(--cc-primary)] border border-[var(--cc-accent-border)]'
                  : 'text-[var(--cc-muted)] hover:bg-[var(--cc-surface-subtle)] border border-transparent'
              }`}
            >
              <span>{p.label}</span>
              {typeof p.count === 'number' && (
                <span className="cc-mono text-[10px] opacity-80 tabular-nums">({p.count})</span>
              )}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedQuery(searchInput);
            }}
            className="flex items-center gap-1.5 flex-1 min-w-[200px]"
          >
            <div className="relative flex-1">
              <Search className="h-3.5 w-3.5 text-[var(--cc-subtle)] absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Search contract ID, title, or source…"
                className="w-full h-8 pl-8 pr-2.5 cc-input text-[12px]"
              />
            </div>
            <button
              type="submit"
              className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
            >
              Filter
            </button>
          </form>

          <select
            aria-label="Category filter"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="h-8 px-2.5 cc-input text-[12px]"
          >
            <option value="">All categories</option>
            {EXCHANGE_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            aria-label="Sort order"
            value={sort}
            onChange={(e) => {
              setSort(e.target.value as 'id_desc' | 'closes_asc' | 'closes_desc');
            }}
            className="h-8 px-2.5 cc-input text-[12px]"
          >
            <option value="id_desc">Newest first</option>
            <option value="closes_asc">Closing soonest</option>
            <option value="closes_desc">Closing latest</option>
          </select>

          {hasFilters && (
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setAppliedQuery('');
                setCategoryFilter('');
                applyPreset('all');
              }}
              className="text-[12px] text-[var(--cc-muted)] hover:text-[var(--cc-ink)] px-1.5 whitespace-nowrap cursor-pointer"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Clear draft-to-live guide when inspecting drafts */}
      {statusFilter === 'draft' && (
        <div className="cc-card-subtle px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[var(--cc-muted)]">
            <span className="font-semibold text-[var(--cc-ink)]">How drafts publish:</span>
            <span>1. EN/FR/RW copy &amp; outcome wording</span>
            <span className="text-[var(--cc-subtle)]">→</span>
            <span>2. Future closing time</span>
            <span className="text-[var(--cc-subtle)]">→</span>
            <span>3. Publish live now or Schedule</span>
          </div>
          <span className="text-[11px] text-[var(--cc-subtle)]">
            Select ready drafts to bulk-publish, or click Publish on any row.
          </span>
        </div>
      )}

      {denied && (
        <div className="px-4 py-3 cc-card-subtle text-[12px] text-[var(--cc-muted)]">
          Your operator role does not have permission to list the markets directory.
        </div>
      )}

      {error && <div className="px-4 py-3 cc-banner-error text-[12px]">{error}</div>}

      {bulkNotice && <div className="px-4 py-2.5 cc-banner-ok text-[12px]">{bulkNotice}</div>}
      {bulkError && <div className="px-4 py-2.5 cc-banner-error text-[12px]">{bulkError}</div>}

      {selectedIds.length > 0 && (
        <div className="cc-card p-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-[12px]">
            <span className="cc-mono font-semibold text-[var(--cc-primary)]">
              {selectedIds.length} selected
            </span>
            {canMutate && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setBulkError(null);
                    setBulkAction('publish');
                  }}
                  className="h-7 px-2.5 cc-btn-primary text-[11px] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <Rocket className="h-3 w-3" />
                  Publish selected
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBulkError(null);
                    setBulkAction('pause');
                  }}
                  className="h-7 px-2.5 cc-btn-secondary text-[11px] font-semibold text-[var(--cc-warning)] cursor-pointer"
                >
                  Pause selected
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBulkError(null);
                    setBulkAction('resume');
                  }}
                  className="h-7 px-2.5 cc-btn-secondary text-[11px] font-semibold text-[var(--cc-nominal)] cursor-pointer"
                >
                  Resume selected
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBulkError(null);
                    setBulkAction('close');
                  }}
                  className="h-7 px-2.5 cc-btn-secondary text-[11px] font-semibold text-[var(--cc-critical)] cursor-pointer"
                >
                  Close selected
                </button>
              </>
            )}
            <button
              type="button"
              onClick={exportSelectedCsv}
              className="h-7 px-2.5 cc-btn-secondary text-[11px] cursor-pointer"
            >
              Export CSV
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setSelectedIds([]);
              setBulkAction(null);
            }}
            className="text-[11px] text-[var(--cc-muted)] hover:text-[var(--cc-ink)] cursor-pointer"
          >
            Clear selection
          </button>

          {bulkAction && (
            <form onSubmit={handleBulkSubmit} className="w-full pt-2.5 border-t border-[var(--cc-border)] flex flex-wrap items-center gap-2">
              <span className="text-[12px] font-semibold text-[var(--cc-ink)]">
                Confirm batch {bulkAction} ({selectedIds.length}):
              </span>
              <input
                type="text"
                required
                minLength={3}
                value={bulkReason}
                onChange={(e) => setBulkReason(e.target.value)}
                placeholder="Operational audit reason…"
                className="flex-1 min-w-[200px] h-8 px-2.5 cc-input text-[12px]"
              />
              <button
                type="submit"
                disabled={bulkBusy}
                className="h-8 px-3 cc-btn-primary text-[12px] disabled:opacity-50 cursor-pointer"
              >
                {bulkBusy ? 'Applying…' : `Apply ${bulkAction}`}
              </button>
              <button
                type="button"
                onClick={() => setBulkAction(null)}
                className="h-8 px-2.5 cc-btn-secondary text-[12px] cursor-pointer"
              >
                Cancel
              </button>
            </form>
          )}
        </div>
      )}

      {/* Table: clean columns sized for 1280px–1440px viewports with inline publish action */}
      <section className="cc-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold">
                <th className="pl-3 pr-1 h-9 w-[34px]">
                  <input
                    type="checkbox"
                    aria-label="Select all visible markets"
                    checked={rows.length > 0 && rows.every((r) => selectedIds.includes(r.id))}
                    onChange={toggleSelectAll}
                    className="h-3.5 w-3.5 accent-[var(--cc-primary)] cursor-pointer"
                  />
                </th>
                <th className="px-2.5 h-9 w-[54px]">ID</th>
                <th className="px-2.5 h-9">Contract</th>
                <th className="px-2.5 h-9 whitespace-nowrap">Category</th>
                <th className="px-2.5 h-9 whitespace-nowrap">Status</th>
                <th className="px-2.5 h-9 whitespace-nowrap">Closes (CAT)</th>
                <th className="px-2.5 h-9 text-right whitespace-nowrap">Orders / Vol</th>
                <th className="pl-2.5 pr-3 h-9 text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                    Loading markets…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                    No markets match these filters.
                  </td>
                </tr>
              ) : (
                rows.map((m) => {
                  const isPreLive = m.status === 'draft' || m.status === 'scheduled';
                  const blockers = m.publish_blockers ?? [];
                  return (
                    <tr
                      key={m.id}
                      onClick={() => onNavigate(`/control/markets/${m.id}`)}
                      className="cc-table-row cursor-pointer"
                    >
                      <td
                        className="pl-3 pr-1 py-2.5"
                        onClick={(e) => {
                          e.stopPropagation();
                        }}
                      >
                        <input
                          type="checkbox"
                          aria-label={`Select market #${m.id}`}
                          checked={selectedIds.includes(m.id)}
                          onChange={() => toggleSelect(m.id)}
                          className="h-3.5 w-3.5 accent-[var(--cc-primary)] cursor-pointer"
                        />
                      </td>
                      <td className="px-2.5 py-2.5 cc-mono text-[var(--cc-subtle)] whitespace-nowrap">
                        #{m.id}
                      </td>
                      <td className="px-2.5 py-2.5 max-w-[360px]">
                        <div className="font-medium text-[var(--cc-ink)] truncate">{m.title}</div>
                        <div className="mt-0.5 text-[11px] flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[var(--cc-subtle)]">
                          <span className="truncate max-w-[180px]">{m.source}</span>
                          <span>·</span>
                          <span
                            className={
                              m.real_money_eligible
                                ? 'text-[var(--cc-nominal)]'
                                : 'text-[var(--cc-subtle)]'
                            }
                          >
                            {m.real_money_eligible ? 'Real money' : 'Simulation'}
                          </span>
                          {isPreLive && m.publish_ready && (
                            <>
                              <span>·</span>
                              <span className="font-semibold text-[var(--cc-nominal)]">
                                {blockers.includes('wording_unreviewed')
                                  ? 'Ready (confirm wording)'
                                  : 'Ready to publish'}
                              </span>
                            </>
                          )}
                          {isPreLive && !m.publish_ready && blockers.length > 0 && (
                            <>
                              <span>·</span>
                              <span className="font-semibold text-[var(--cc-warning)]">
                                {blockers.map(formatPublishBlocker).join(' · ')}
                              </span>
                            </>
                          )}
                          {!isPreLive &&
                            (m.wording_complete === false || m.wording_reviewed === false) && (
                              <>
                                <span>·</span>
                                <span className="font-semibold text-[var(--cc-warning)]">
                                  {m.wording_complete === false
                                    ? 'Wording missing'
                                    : 'Wording needs review'}
                                </span>
                              </>
                            )}
                        </div>
                      </td>
                      <td className="px-2.5 py-2.5 text-[var(--cc-muted)] whitespace-nowrap">
                        {m.category}
                      </td>
                      <td
                        className={`px-2.5 py-2.5 font-semibold whitespace-nowrap ${statusTextTone(
                          m.status
                        )}`}
                      >
                        {humanizeStatus(m.status)}
                      </td>
                      <td
                        className={`px-2.5 py-2.5 cc-mono whitespace-nowrap ${
                          isPreLive && m.close_time_valid === false
                            ? 'text-[var(--cc-warning)] font-semibold'
                            : 'text-[var(--cc-muted)]'
                        }`}
                      >
                        {formatShortEpoch(m.closes_at)}
                        {isPreLive && m.close_time_valid === false && (
                          <span className="ml-1.5 font-sans text-[10px]">Past</span>
                        )}
                      </td>
                      <td className="px-2.5 py-2.5 text-right cc-mono text-[var(--cc-ink)] whitespace-nowrap">
                        {m.open_order_count} /{' '}
                        <span className="text-[var(--cc-muted)]">{m.trade_volume_contracts}</span>
                      </td>
                      <td
                        className="pl-2.5 pr-3 py-2.5 text-right whitespace-nowrap"
                        onClick={(e) => {
                          e.stopPropagation();
                        }}
                      >
                        {canMutate && m.status === 'draft' ? (
                          <button
                            type="button"
                            onClick={() => openQuickPublishModal(m)}
                            className={
                              m.publish_ready
                                ? 'cc-btn-primary h-7 px-2.5 text-[11px] whitespace-nowrap shrink-0 cursor-pointer'
                                : 'cc-btn-secondary h-7 px-2.5 text-[11px] font-semibold text-[var(--cc-warning)] whitespace-nowrap shrink-0 cursor-pointer'
                            }
                          >
                            {m.publish_ready ? 'Publish' : 'Fix & publish'}
                          </button>
                        ) : canMutate && m.status === 'scheduled' ? (
                          <button
                            type="button"
                            disabled={rowActionBusyId === m.id}
                            onClick={() => void handleRowOpenScheduled(m)}
                            className="cc-btn-primary h-7 px-2.5 text-[11px] whitespace-nowrap shrink-0 disabled:opacity-50 cursor-pointer"
                          >
                            {rowActionBusyId === m.id ? 'Opening…' : 'Open now'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onNavigate(`/control/markets/${m.id}`)}
                            className="text-[11px] font-medium text-[var(--cc-muted)] hover:text-[var(--cc-ink)] whitespace-nowrap cursor-pointer"
                          >
                            Inspect →
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-2.5 border-t border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--cc-subtle)]">
          <span className="cc-mono">
            Showing {rows.length}
            {typeof total === 'number' ? ` of ${total}` : ''}
          </span>
          {hasMore && nextCursor && (
            <button
              type="button"
              onClick={() => fetchPage(nextCursor, true)}
              disabled={loadingMore}
              className="h-7 px-3 cc-btn-secondary text-[12px] font-semibold disabled:opacity-60 cursor-pointer"
            >
              {loadingMore ? 'Loading…' : 'Load more'}
            </button>
          )}
        </div>
      </section>

      {/* Quick Publish Draft Modal */}
      {quickPublishRow && (
        <div
          className="cc-glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={`Publish draft market #${quickPublishRow.id}`}
          onClick={() => setQuickPublishRow(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleQuickPublishSubmit}
            className="cc-glass-modal w-full max-w-[520px] overflow-hidden rounded-[12px] shadow-xl"
          >
            <div className="px-5 py-3.5 cc-card-header flex items-center justify-between gap-3">
              <h2 className="text-[15px] font-bold text-[var(--cc-ink)]">
                Publish draft #{quickPublishRow.id}
              </h2>
              <button
                type="button"
                onClick={() => setQuickPublishRow(null)}
                aria-label="Close publish modal"
                className="p-1 text-[var(--cc-subtle)] hover:text-[var(--cc-ink)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-4 text-[12px]">
              <div className="p-3 cc-card-subtle space-y-1">
                <div className="font-semibold text-[var(--cc-ink)]">{quickPublishRow.title}</div>
                <div className="text-[11px] text-[var(--cc-muted)]">
                  {quickPublishRow.category} · {quickPublishRow.source}
                </div>
              </div>

              {qpError && <div className="px-3 py-2 cc-banner-error text-[12px]">{qpError}</div>}

              {/* Readiness checklist */}
              <div className="space-y-2 border border-[var(--cc-border)] rounded-[8px] p-3">
                <div className="text-[11px] font-semibold text-[var(--cc-subtle)]">
                  Publish readiness checks
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[var(--cc-ink)]">
                    {quickPublishRow.translations_complete !== false ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--cc-nominal)] shrink-0" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 text-[var(--cc-warning)] shrink-0" />
                    )}
                    Title &amp; rules (EN / FR / RW)
                  </span>
                  {quickPublishRow.translations_complete !== false ? (
                    <span className="text-[11px] font-semibold text-[var(--cc-nominal)]">Complete</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        const targetId = quickPublishRow.id;
                        setQuickPublishRow(null);
                        onNavigate(`/control/markets/${targetId}?publish=1`);
                      }}
                      className="text-[11px] font-semibold text-[var(--cc-warning)] hover:underline cursor-pointer"
                    >
                      Edit copy →
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[var(--cc-ink)]">
                    {quickPublishRow.wording_complete !== false ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--cc-nominal)] shrink-0" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 text-[var(--cc-warning)] shrink-0" />
                    )}
                    Outcome labels &amp; win conditions
                  </span>
                  {quickPublishRow.wording_complete !== false ? (
                    <span className="text-[11px] font-semibold text-[var(--cc-nominal)]">
                      {quickPublishRow.wording_reviewed ? 'Reviewed' : 'Complete'}
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        const targetId = quickPublishRow.id;
                        setQuickPublishRow(null);
                        onNavigate(`/control/markets/${targetId}?publish=1`);
                      }}
                      className="text-[11px] font-semibold text-[var(--cc-warning)] hover:underline cursor-pointer"
                    >
                      Fill wording →
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[var(--cc-ink)]">
                    {quickPublishRow.close_time_valid !== false ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--cc-nominal)] shrink-0" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 text-[var(--cc-warning)] shrink-0" />
                    )}
                    Future closing time
                  </span>
                  <span
                    className={`text-[11px] font-semibold ${
                      quickPublishRow.close_time_valid !== false
                        ? 'text-[var(--cc-nominal)]'
                        : 'text-[var(--cc-warning)]'
                    }`}
                  >
                    {quickPublishRow.close_time_valid !== false
                      ? 'Valid'
                      : 'Expired — updated below'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setQpMode('open_now')}
                  className={`p-2.5 text-left rounded-[6px] border cursor-pointer ${
                    qpMode === 'open_now'
                      ? 'border-[var(--cc-primary)] bg-[var(--cc-accent-bg)] text-[var(--cc-ink)]'
                      : 'border-[var(--cc-border)] text-[var(--cc-muted)]'
                  }`}
                >
                  <div className="font-semibold">Publish live now</div>
                  <div className="text-[11px] text-[var(--cc-subtle)] mt-0.5">
                    Opens immediately for trading.
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setQpMode('schedule')}
                  className={`p-2.5 text-left rounded-[6px] border cursor-pointer ${
                    qpMode === 'schedule'
                      ? 'border-[var(--cc-primary)] bg-[var(--cc-accent-bg)] text-[var(--cc-ink)]'
                      : 'border-[var(--cc-border)] text-[var(--cc-muted)]'
                  }`}
                >
                  <div className="font-semibold">Schedule opening</div>
                  <div className="text-[11px] text-[var(--cc-subtle)] mt-0.5">
                    Auto-opens at set time.
                  </div>
                </button>
              </div>

              <div className={qpMode === 'schedule' ? 'grid grid-cols-1 sm:grid-cols-2 gap-3' : ''}>
                {qpMode === 'schedule' && (
                  <div>
                    <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                      Opens (CAT)
                    </label>
                    <input
                      type="datetime-local"
                      value={qpOpens}
                      onChange={(e) => setQpOpens(e.target.value)}
                      required
                      className="w-full h-9 px-2.5 cc-input text-[12px] cc-mono"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                    Closes (CAT)
                  </label>
                  <input
                    type="datetime-local"
                    value={qpCloses}
                    onChange={(e) => setQpCloses(e.target.value)}
                    required
                    className="w-full h-9 px-2.5 cc-input text-[12px] cc-mono"
                  />
                </div>
              </div>

              {quickPublishRow.wording_complete !== false && !quickPublishRow.wording_reviewed && (
                <label className="inline-flex items-center gap-2 text-[var(--cc-muted)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={qpReviewWording}
                    onChange={(e) => setQpReviewWording(e.target.checked)}
                    className="accent-[var(--cc-primary)]"
                  />
                  Mark outcome wording as reviewed
                </label>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--cc-border)]">
                <button
                  type="button"
                  onClick={() => {
                    const targetId = quickPublishRow.id;
                    setQuickPublishRow(null);
                    onNavigate(`/control/markets/${targetId}`);
                  }}
                  className="text-[11px] font-semibold text-[var(--cc-primary)] hover:underline cursor-pointer"
                >
                  Open full market page →
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setQuickPublishRow(null)}
                    className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
                  >
                    Cancel
                  </button>
                  {quickPublishRow.translations_complete === false ||
                  quickPublishRow.wording_complete === false ? (
                    <button
                      type="button"
                      onClick={() => {
                        const targetId = quickPublishRow.id;
                        setQuickPublishRow(null);
                        onNavigate(`/control/markets/${targetId}?publish=1`);
                      }}
                      className="h-8 px-3.5 cc-btn-primary text-[12px] cursor-pointer"
                    >
                      Fix copy &amp; wording →
                    </button>
                  ) : (
                    <button
                      type="submit"
                      disabled={qpBusy}
                      className="h-8 px-3.5 cc-btn-primary text-[12px] disabled:opacity-50 cursor-pointer"
                    >
                      {qpBusy
                        ? 'Publishing…'
                        : qpMode === 'schedule'
                          ? 'Schedule market'
                          : 'Publish live now'}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </form>
        </div>
      )}

      {/* CSV Import Modal */}
      {csvOpen && (
        <div
          className="cc-glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Import markets CSV"
          onClick={() => setCsvOpen(false)}
        >
          <form
            onSubmit={handleCsvSubmit}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[600px] cc-card overflow-hidden shadow-xl"
          >
            <div className="px-5 py-3.5 cc-card-header flex items-center justify-between">
              <h2 className="text-[14px] font-semibold text-[var(--cc-ink)]">
                Import draft markets (CSV)
              </h2>
              <button
                type="button"
                onClick={() => setCsvOpen(false)}
                className="p-1 text-[var(--cc-subtle)] hover:text-[var(--cc-ink)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-5 space-y-3">
              <p className="text-[12px] text-[var(--cc-muted)]">
                Required columns:{' '}
                <span className="cc-mono text-[var(--cc-ink)]">
                  category,title,rules,source,closes_at
                </span>
                . Optional:{' '}
                <span className="cc-mono">opens_at,title_rw,title_fr,rules_rw,rules_fr</span>.
                Imported contracts start as <span className="font-semibold">draft</span>.
              </p>
              {csvError && <div className="px-3 py-2 cc-banner-error text-[12px]">{csvError}</div>}
              {csvMessage && <div className="px-3 py-2 cc-banner-ok text-[12px]">{csvMessage}</div>}
              <textarea
                rows={8}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                placeholder={
                  'category,title,rules,source,closes_at\nEconomy,"Will CPI exceed 22.0% in Jan 2027?","Resolves YES if official Urban CPI YoY exceeds 22.0%.","NISR",2027-02-08T21:59:00Z'
                }
                className="w-full p-3 cc-input text-[12px] cc-mono"
              />
            </div>
            <div className="px-5 py-3 border-t border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCsvOpen(false)}
                className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
              >
                Close
              </button>
              <button
                type="submit"
                disabled={csvBusy}
                className="h-8 px-3 cc-btn-primary text-[12px] disabled:opacity-60 cursor-pointer"
              >
                {csvBusy ? 'Importing…' : 'Import drafts'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Market Detail & Lifecycle Workspace (/control/markets/:marketId)
// ---------------------------------------------------------------------------
type DetailTabId = 'overview' | 'trading' | 'resolution' | 'audit';

function normalizeDetailTab(raw: string): DetailTabId {
  if (raw === 'orderbook' || raw === 'trades' || raw === 'trading') return 'trading';
  if (raw === 'resolution') return 'resolution';
  if (raw === 'audit') return 'audit';
  return 'overview';
}

function MarketDetailView({
  marketId,
  initialTab,
  initialOpenPublish,
  api,
  canMutate,
  onNavigate,
  onDataChanged,
}: {
  marketId: number;
  initialTab: string;
  initialOpenPublish?: boolean;
  api: ControlApi;
  canMutate: boolean;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}) {
  const [market, setMarket] = useState<MarketDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<DetailTabId>(() => normalizeDetailTab(initialTab));
  const [wordingOpen, setWordingOpen] = useState(false);
  const [wordingAutoBusy, setWordingAutoBusy] = useState(false);
  const [wordingForm, setWordingForm] = useState({
    yes_label_en: '',
    yes_label_fr: '',
    yes_label_rw: '',
    no_label_en: '',
    no_label_fr: '',
    no_label_rw: '',
    yes_condition_en: '',
    yes_condition_fr: '',
    yes_condition_rw: '',
    no_condition_en: '',
    no_condition_fr: '',
    no_condition_rw: '',
  });
  const [wordingError, setWordingError] = useState<string | null>(null);

  useEffect(() => {
    setTab(normalizeDetailTab(initialTab));
  }, [initialTab]);

  // Impact modal for pause / close
  const [impactAction, setImpactAction] = useState<'pause' | 'close' | null>(null);

  // Unified Publish / Schedule & clone dialogs
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [publishMode, setPublishMode] = useState<'open_now' | 'schedule'>('open_now');
  const [schedOpens, setSchedOpens] = useState('');
  const [schedCloses, setSchedCloses] = useState('');
  const [pubReviewWording, setPubReviewWording] = useState(true);
  const [pubError, setPubError] = useState<string | null>(null);
  const [cloneOpen, setCloneOpen] = useState(false);
  const [cloneOpens, setCloneOpens] = useState('');
  const [cloneCloses, setCloneCloses] = useState('');

  // Clarification dialog
  const [clarOpen, setClarOpen] = useState(false);
  const [clarEn, setClarEn] = useState('');
  const [clarRw, setClarRw] = useState('');
  const [clarFr, setClarFr] = useState('');

  // Draft edit dialog
  const [editOpen, setEditOpen] = useState(false);
  const [editCategory, setEditCategory] = useState('');
  const [editTitle, setEditTitle] = useState('');
  const [editTitleRw, setEditTitleRw] = useState('');
  const [editTitleFr, setEditTitleFr] = useState('');
  const [editRules, setEditRules] = useState('');
  const [editRulesRw, setEditRulesRw] = useState('');
  const [editRulesFr, setEditRulesFr] = useState('');
  const [editSource, setEditSource] = useState('');
  const [editCloses, setEditCloses] = useState('');
  const [editRealMoney, setEditRealMoney] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const detail = await api.getMarketDetail(marketId);
      setMarket(detail);
      const defaultOpen = Math.floor(Date.now() / 1000) + 300;
      const defaultClose = detail.closes_at > defaultOpen ? detail.closes_at : defaultOpen + 86400;
      setSchedOpens(epochToDatetimeLocal(detail.open_at > defaultOpen ? detail.open_at : defaultOpen));
      setSchedCloses(epochToDatetimeLocal(defaultClose));
      setCloneOpens(epochToDatetimeLocal(defaultOpen));
      setCloneCloses(epochToDatetimeLocal(defaultClose + 86400));
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [api, marketId]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (initialOpenPublish && market && market.status === 'draft' && canMutate) {
      setPublishMode('open_now');
      setPubError(null);
      setScheduleOpen(true);
    }
  }, [initialOpenPublish, market?.id, market?.status, canMutate]);

  function openWordingModalForMarket(m: MarketDetailResponse) {
    setWordingError(null);
    setWordingForm({
      yes_label_en: m.yes_label?.en || '',
      yes_label_fr: m.yes_label?.fr || '',
      yes_label_rw: m.yes_label?.rw || '',
      no_label_en: m.no_label?.en || '',
      no_label_fr: m.no_label?.fr || '',
      no_label_rw: m.no_label?.rw || '',
      yes_condition_en: m.yes_condition?.en || '',
      yes_condition_fr: m.yes_condition?.fr || '',
      yes_condition_rw: m.yes_condition?.rw || '',
      no_condition_en: m.no_condition?.en || '',
      no_condition_fr: m.no_condition?.fr || '',
      no_condition_rw: m.no_condition?.rw || '',
    });
    setWordingOpen(true);
  }

  function openEditModalForMarket(m: MarketDetailResponse) {
    const now = Math.floor(Date.now() / 1000);
    setEditError(null);
    setEditCategory(m.category || 'Economy');
    setEditTitle(m.title_en || m.title || '');
    setEditTitleRw(m.title_rw || '');
    setEditTitleFr(m.title_fr || '');
    setEditRules(m.rules_en || m.rules || '');
    setEditRulesRw(m.rules_rw || '');
    setEditRulesFr(m.rules_fr || '');
    setEditSource(m.source || '');
    setEditCloses(epochToDatetimeLocal(m.closes_at > now + 60 ? m.closes_at : now + 86400));
    setEditRealMoney(Boolean(m.real_money_eligible));
    setEditOpen(true);
  }

  function openPublishModal(mode: 'open_now' | 'schedule') {
    setPublishMode(mode);
    setPubReviewWording(true);
    setPubError(null);
    setScheduleOpen(true);
  }

  async function runSimpleAction(label: string, fn: () => Promise<unknown>) {
    setActionError(null);
    setActionNotice(null);
    setBusy(true);
    try {
      await fn();
      setActionNotice(label);
      await load();
      onDataChanged();
    } catch (err) {
      setActionError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  const openOrderCount = market
    ? market.book.yes.reduce((sum, [, qty]) => sum + qty, 0) +
      market.book.no.reduce((sum, [, qty]) => sum + qty, 0)
    : 0;

  if (loading && !market) {
    return (
      <div className="cc-card p-8 text-[13px] text-[var(--cc-subtle)]">
        Loading market #{marketId}…
      </div>
    );
  }

  if (error && !market) {
    return <div className="cc-card p-6 cc-banner-error text-[13px]">{error}</div>;
  }

  if (!market) return null;

  const detailTabs: Array<{ id: DetailTabId; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'trading', label: 'Trading activity' },
    { id: 'resolution', label: 'Resolution' },
    { id: 'audit', label: 'Audit trail' },
  ];

  const det = market.determination as Record<string, unknown> | null;

  return (
    <div className="space-y-5">
      {/* Entity Header */}
      <div className="cc-card p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-[780px]">
            <div className="text-[11px] cc-mono text-[var(--cc-subtle)] flex flex-wrap items-center gap-2">
              <span>Market #{market.id}</span>
              <span>·</span>
              <span>{market.category}</span>
              <span>·</span>
              <span className={`font-semibold ${statusTextTone(market.status)}`}>
                {humanizeStatus(market.status)}
              </span>
              {market.outcome && (
                <>
                  <span>·</span>
                  <span className="font-semibold text-[var(--cc-ink)]">
                    Outcome: {market.outcome.toUpperCase()}
                  </span>
                </>
              )}
            </div>
            <h1 className="mt-1.5 text-[20px] font-bold tracking-[-0.02em] text-[var(--cc-ink)]">
              {market.title}
            </h1>
            <div className="mt-2 text-[12px] text-[var(--cc-muted)] flex flex-wrap gap-x-5 gap-y-1">
              <span>
                Source: <span className="font-medium text-[var(--cc-ink)]">{market.source}</span>
              </span>
              <span>
                Closes:{' '}
                <span className="cc-mono text-[var(--cc-ink)]">{formatEpoch(market.closes_at)}</span>
              </span>
              <span>
                Volume:{' '}
                <span className="cc-mono text-[var(--cc-ink)]">{market.volume ?? 0} contracts</span>
              </span>
              <span>
                Mode:{' '}
                <span
                  className={`font-medium ${
                    market.real_money_eligible
                      ? 'text-[var(--cc-nominal)]'
                      : 'text-[var(--cc-muted)]'
                  }`}
                >
                  {market.real_money_eligible ? 'Real money' : 'Simulation'}
                </span>
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {canMutate && (
              <button
                type="button"
                disabled={busy}
                onClick={() => openWordingModalForMarket(market)}
                className={`h-8 px-3 text-[12px] cursor-pointer ${
                  market.wording_complete === false || market.wording_reviewed === false
                    ? 'rounded-[6px] border border-[var(--cc-warning)] text-[var(--cc-warning)] font-semibold hover:opacity-90'
                    : 'cc-btn-secondary'
                }`}
              >
                {market.wording_complete === false
                  ? 'Fix wording'
                  : market.wording_reviewed === false
                    ? 'Review wording'
                    : 'Edit wording'}
              </button>
            )}
            {canMutate && market.status === 'draft' && (
              <>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => openEditModalForMarket(market)}
                  className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
                >
                  Edit draft
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => openPublishModal('schedule')}
                  className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
                >
                  Schedule
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => openPublishModal('open_now')}
                  className="h-8 px-3 cc-btn-primary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Rocket className="h-3.5 w-3.5" />
                  Publish
                </button>
              </>
            )}
            {canMutate && market.status === 'scheduled' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => runSimpleAction('Market opened.', () => api.openMarket(market.id))}
                className="h-8 px-3 cc-btn-primary text-[12px] cursor-pointer"
              >
                Open now
              </button>
            )}
            {canMutate && market.status === 'open' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setImpactAction('pause')}
                className="h-8 px-3 cc-btn-secondary text-[12px] font-semibold text-[var(--cc-warning)] cursor-pointer"
              >
                Pause trading
              </button>
            )}
            {canMutate && market.status === 'paused' && (
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  runSimpleAction('Market resumed.', () => api.resumeMarket(market.id))
                }
                className="h-8 px-3 cc-btn-primary text-[12px] cursor-pointer"
              >
                Resume trading
              </button>
            )}
            {canMutate && ['draft', 'scheduled', 'open', 'paused'].includes(market.status) && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setImpactAction('close')}
                className="h-8 px-3 cc-btn-secondary text-[12px] font-semibold text-[var(--cc-critical)] cursor-pointer"
              >
                Close market
              </button>
            )}
            {canMutate && !['settled', 'voided'].includes(market.status) && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setClarOpen(true)}
                className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
              >
                Add clarification
              </button>
            )}
            {canMutate && (
              <button
                type="button"
                disabled={busy}
                onClick={() => setCloneOpen(true)}
                className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
              >
                Clone
              </button>
            )}
            <button
              type="button"
              onClick={load}
              disabled={loading}
              className="h-8 px-2.5 cc-btn-secondary cursor-pointer"
              aria-label="Refresh market detail"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {actionError && <div className="mt-4 px-3 py-2 cc-banner-error text-[12px]">{actionError}</div>}
        {actionNotice && <div className="mt-4 px-3 py-2 cc-banner-ok text-[12px]">{actionNotice}</div>}

        {/* Live Book & Microstructure Strip */}
        {(() => {
          const yesDepth = market.book.yes.reduce((sum, [, qty]) => sum + qty, 0);
          const noDepth = market.book.no.reduce((sum, [, qty]) => sum + qty, 0);
          const bestYesBid = market.book.yes.length
            ? Math.max(...market.book.yes.map(([p]) => p))
            : null;
          const bestNoBid = market.book.no.length
            ? Math.max(...market.book.no.map(([p]) => p))
            : null;
          const impliedYesAsk = bestNoBid !== null ? 100 - bestNoBid : null;
          const spread =
            bestYesBid !== null && impliedYesAsk !== null ? impliedYesAsk - bestYesBid : null;
          const lastPrint = market.recent_trades[0]?.yes_price ?? market.yes_price ?? null;
          const midpoint =
            bestYesBid !== null && impliedYesAsk !== null
              ? Math.round((bestYesBid + impliedYesAsk) / 2)
              : lastPrint;

          return (
            <div className="mt-4 pt-3.5 border-t border-[var(--cc-border)] grid grid-cols-2 sm:grid-cols-5 gap-3 text-[12px]">
              <div>
                <div className="text-[11px] text-[var(--cc-subtle)]">YES last / mid</div>
                <div className="mt-0.5 cc-mono font-bold text-[var(--cc-yes)]">
                  {lastPrint !== null ? `${lastPrint} RWF` : '—'}
                  {midpoint !== null && midpoint !== lastPrint && (
                    <span className="ml-1.5 font-normal text-[var(--cc-muted)]">
                      (mid {midpoint} RWF)
                    </span>
                  )}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--cc-subtle)]">YES bid / ask</div>
                <div className="mt-0.5 cc-mono font-semibold text-[var(--cc-ink)]">
                  {bestYesBid !== null ? `${bestYesBid} RWF` : '—'} /{' '}
                  {impliedYesAsk !== null ? `${impliedYesAsk} RWF` : '—'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--cc-subtle)]">Spread</div>
                <div className="mt-0.5 cc-mono font-semibold text-[var(--cc-ink)]">
                  {spread !== null ? `${spread} RWF` : '—'}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--cc-subtle)]">Resting depth</div>
                <div className="mt-0.5 cc-mono font-semibold">
                  <span className="text-[var(--cc-yes)]">{yesDepth}</span>
                  <span className="text-[var(--cc-subtle)]"> / </span>
                  <span className="text-[var(--cc-no)]">{noDepth}</span>
                </div>
              </div>
              <div>
                <div className="text-[11px] text-[var(--cc-subtle)]">Recent prints</div>
                <div className="mt-0.5 flex items-center gap-2 cc-mono font-semibold text-[var(--cc-ink)]">
                  <span>{market.recent_trades.length}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setTab('trading');
                      onNavigate(`/control/markets/${market.id}?tab=trading`);
                    }}
                    className="font-sans text-[11px] font-semibold text-[var(--cc-primary)] hover:underline cursor-pointer"
                  >
                    Order book →
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* Sub-tabs */}
        <div className="mt-4 pt-3 border-t border-[var(--cc-border)] flex flex-wrap items-center gap-1">
          {detailTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                onNavigate(`/control/markets/${market.id}?tab=${t.id}`);
              }}
              className={`h-7 px-3 rounded-[6px] text-[12px] cursor-pointer cc-transition ${
                tab === t.id ? 'cc-tab-active' : 'cc-tab-idle font-medium'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Draft & Scheduled Publishing Readiness Checklist */}
      {(market.status === 'draft' || market.status === 'scheduled') && (() => {
        const nowEpoch = Math.floor(Date.now() / 1000);
        const missingLocales = (['en', 'fr', 'rw'] as const).filter(
          (loc) =>
            !(market[`title_${loc}`] || '').trim() || !(market[`rules_${loc}`] || '').trim()
        );
        const translationsOk = missingLocales.length === 0;
        const wordingOk = market.wording_complete !== false;
        const wordingReviewed = Boolean(market.wording_reviewed);
        const closeValid = market.closes_at > nowEpoch;
        const allReady = translationsOk && wordingOk && closeValid;

        return (
          <section className="cc-card p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[14px] font-semibold text-[var(--cc-ink)]">
                  {market.status === 'draft'
                    ? 'Draft publishing checklist'
                    : 'Scheduled opening checklist'}
                </h2>
                <p className="text-[12px] text-[var(--cc-muted)]">
                  {market.status === 'scheduled'
                    ? `Scheduled to open at ${formatEpoch(market.open_at)} and close at ${formatEpoch(market.closes_at)}.`
                    : allReady
                      ? 'All required copy, wording, and schedule checks pass. Ready to publish live or schedule.'
                      : 'Complete the items marked below before this draft can go live.'}
                </p>
              </div>
              {canMutate && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {market.status === 'draft' ? (
                    <>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => openPublishModal('schedule')}
                        className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
                      >
                        Schedule for later
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => openPublishModal('open_now')}
                        className="h-8 px-3.5 cc-btn-primary text-[12px] inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Rocket className="h-3.5 w-3.5" />
                        Publish live now
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => runSimpleAction('Market opened.', () => api.openMarket(market.id))}
                      className="h-8 px-3.5 cc-btn-primary text-[12px] cursor-pointer"
                    >
                      Open now
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[12px]">
              <div className="p-3 cc-card-subtle flex items-start justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="font-semibold text-[var(--cc-ink)] flex items-center gap-1.5">
                    {translationsOk ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--cc-nominal)] shrink-0" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 text-[var(--cc-warning)] shrink-0" />
                    )}
                    1. EN / FR / RW title &amp; rules
                  </div>
                  <div
                    className={`text-[11px] ${
                      translationsOk ? 'text-[var(--cc-nominal)]' : 'text-[var(--cc-warning)]'
                    }`}
                  >
                    {translationsOk
                      ? 'All 3 languages filled'
                      : `Missing: ${missingLocales.map((l) => l.toUpperCase()).join(', ')}`}
                  </div>
                </div>
                {canMutate && (
                  <button
                    type="button"
                    onClick={() => openEditModalForMarket(market)}
                    className="text-[11px] font-semibold text-[var(--cc-primary)] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    {translationsOk ? 'Edit' : 'Complete'}
                  </button>
                )}
              </div>

              <div className="p-3 cc-card-subtle flex items-start justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="font-semibold text-[var(--cc-ink)] flex items-center gap-1.5">
                    {wordingOk ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--cc-nominal)] shrink-0" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 text-[var(--cc-warning)] shrink-0" />
                    )}
                    2. Outcome labels &amp; conditions
                  </div>
                  <div
                    className={`text-[11px] ${
                      wordingOk && wordingReviewed
                        ? 'text-[var(--cc-nominal)]'
                        : 'text-[var(--cc-warning)]'
                    }`}
                  >
                    {!wordingOk
                      ? `Missing ${market.wording_missing?.length ?? ''} field(s)`
                      : wordingReviewed
                        ? 'Complete & reviewed'
                        : 'Complete — confirm wording'}
                  </div>
                </div>
                {canMutate && (
                  <button
                    type="button"
                    onClick={() => openWordingModalForMarket(market)}
                    className="text-[11px] font-semibold text-[var(--cc-primary)] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    {!wordingOk ? 'Fill wording' : wordingReviewed ? 'Edit' : 'Review'}
                  </button>
                )}
              </div>

              <div className="p-3 cc-card-subtle flex items-start justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="font-semibold text-[var(--cc-ink)] flex items-center gap-1.5">
                    {closeValid ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-[var(--cc-nominal)] shrink-0" />
                    ) : (
                      <AlertTriangle className="h-3.5 w-3.5 text-[var(--cc-warning)] shrink-0" />
                    )}
                    3. Future closing schedule
                  </div>
                  <div
                    className={`text-[11px] cc-mono ${
                      closeValid ? 'text-[var(--cc-nominal)]' : 'text-[var(--cc-warning)]'
                    }`}
                  >
                    {closeValid
                      ? `Closes ${formatShortEpoch(market.closes_at)}`
                      : `Past: ${formatShortEpoch(market.closes_at)}`}
                  </div>
                </div>
                {canMutate && market.status === 'draft' && (
                  <button
                    type="button"
                    onClick={() => openPublishModal('open_now')}
                    className="text-[11px] font-semibold text-[var(--cc-primary)] hover:underline whitespace-nowrap cursor-pointer"
                  >
                    {closeValid ? 'Adjust' : 'Set time'}
                  </button>
                )}
              </div>
            </div>
          </section>
        );
      })()}

      {/* Overview Tab */}
      {tab === 'overview' && (
        <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
          <section className="xl:col-span-2 cc-card p-5 space-y-4">
            <h2 className="text-[14px] font-semibold text-[var(--cc-ink)]">
              Resolution rules & translations
            </h2>
            <div className="space-y-3 text-[13px]">
              <div>
                <div className="text-[11px] font-semibold text-[var(--cc-subtle)]">English</div>
                <p className="mt-1 text-[var(--cc-ink)] whitespace-pre-wrap">
                  {market.rules_en || market.rules}
                </p>
              </div>
              <div className="pt-3 border-t border-[var(--cc-border)]">
                <div className="text-[11px] font-semibold text-[var(--cc-subtle)]">Kinyarwanda</div>
                <p className="mt-1 text-[var(--cc-muted)] whitespace-pre-wrap">
                  {market.rules_rw || '—'}
                </p>
              </div>
              <div className="pt-3 border-t border-[var(--cc-border)]">
                <div className="text-[11px] font-semibold text-[var(--cc-subtle)]">French</div>
                <p className="mt-1 text-[var(--cc-muted)] whitespace-pre-wrap">
                  {market.rules_fr || '—'}
                </p>
              </div>
            </div>
            {market.clarifications.length > 0 && (
              <div className="pt-3 border-t border-[var(--cc-border)] space-y-2">
                <div className="text-[11px] font-semibold text-[var(--cc-subtle)]">
                  Rule clarifications
                </div>
                {market.clarifications.map((c) => (
                  <div key={c.id} className="p-3 cc-card-subtle text-[12px]">
                    <div className="cc-mono text-[11px] text-[var(--cc-subtle)]">
                      {formatEpoch(c.created)} · {c.author_name ?? 'Exchange desk'}
                    </div>
                    <div className="mt-1 text-[var(--cc-ink)]">{c.text_en || c.text}</div>
                  </div>
                ))}
              </div>
            )}
            <div className="pt-3 border-t border-[var(--cc-border)] space-y-2 text-[12px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-[var(--cc-subtle)]">
                  Outcome labels & win conditions (EN / FR / RW)
                </span>
                <span
                  className={`text-[11px] font-semibold ${
                    market.wording_complete && market.wording_reviewed
                      ? 'text-[var(--cc-nominal)]'
                      : 'text-[var(--cc-warning)]'
                  }`}
                >
                  {market.wording_complete === false
                    ? `Missing ${market.wording_missing?.length ?? ''} field(s) — required before publish`
                    : market.wording_reviewed
                      ? 'Reviewed'
                      : 'Needs review'}
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[12px]">
                <div className="p-2.5 cc-card-subtle space-y-1">
                  <div className="font-semibold text-[var(--cc-ink)]">Yes side</div>
                  <div>EN: {market.yes_label?.en || '—'} · {market.yes_condition?.en || 'Fallback: if the answer is Yes'}</div>
                  <div className="text-[var(--cc-muted)]">FR: {market.yes_label?.fr || '—'} · {market.yes_condition?.fr || '—'}</div>
                  <div className="text-[var(--cc-muted)]">RW: {market.yes_label?.rw || '—'} · {market.yes_condition?.rw || '—'}</div>
                </div>
                <div className="p-2.5 cc-card-subtle space-y-1">
                  <div className="font-semibold text-[var(--cc-ink)]">No side</div>
                  <div>EN: {market.no_label?.en || '—'} · {market.no_condition?.en || 'Fallback: if the answer is No'}</div>
                  <div className="text-[var(--cc-muted)]">FR: {market.no_label?.fr || '—'} · {market.no_condition?.fr || '—'}</div>
                  <div className="text-[var(--cc-muted)]">RW: {market.no_label?.rw || '—'} · {market.no_condition?.rw || '—'}</div>
                </div>
              </div>
            </div>
          </section>

          <section className="cc-card p-5 space-y-3 text-[12px]">
            <h2 className="text-[14px] font-semibold text-[var(--cc-ink)]">Schedule & policies</h2>
            <dl className="space-y-2.5">
              <div>
                <dt className="text-[var(--cc-subtle)]">Opens</dt>
                <dd className="cc-mono text-[var(--cc-ink)]">{formatEpoch(market.open_at)}</dd>
              </div>
              <div>
                <dt className="text-[var(--cc-subtle)]">Closes</dt>
                <dd className="cc-mono text-[var(--cc-ink)]">{formatEpoch(market.closes_at)}</dd>
              </div>
              <div>
                <dt className="text-[var(--cc-subtle)]">Expected publication</dt>
                <dd className="cc-mono text-[var(--cc-ink)]">
                  {formatEpoch(market.expected_publication_at)}
                </dd>
              </div>
              <div>
                <dt className="text-[var(--cc-subtle)]">Latest determination</dt>
                <dd className="cc-mono text-[var(--cc-ink)]">
                  {formatEpoch(market.latest_determination_at)}
                </dd>
              </div>
              <div className="pt-2 border-t border-[var(--cc-border)]">
                <dt className="text-[var(--cc-subtle)]">Delay policy</dt>
                <dd className="text-[var(--cc-ink)]">{market.delay_policy || '—'}</dd>
              </div>
              <div>
                <dt className="text-[var(--cc-subtle)]">Revision policy</dt>
                <dd className="text-[var(--cc-ink)]">{market.revision_policy || '—'}</dd>
              </div>
              <div>
                <dt className="text-[var(--cc-subtle)]">Cancellation policy</dt>
                <dd className="text-[var(--cc-ink)]">{market.cancellation_policy || '—'}</dd>
              </div>
            </dl>
          </section>
        </div>
      )}

      {/* Trading Activity Tab (Order Book Depth + Executed Prints) */}
      {tab === 'trading' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {(['yes', 'no'] as const).map((side) => (
              <section key={side} className="cc-card overflow-hidden">
                <div className="px-4 py-3 cc-card-header flex items-center justify-between">
                  <span className={`font-bold text-[13px] ${sideTextTone(side)}`}>
                    {side.toUpperCase()} resting bids
                  </span>
                  <span className="text-[11px] cc-mono text-[var(--cc-subtle)]">
                    {market.book[side].reduce((sum, [, qty]) => sum + qty, 0)} contracts
                  </span>
                </div>
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="cc-table-head text-[11px] font-semibold">
                      <th className="px-4 h-8">Price (RWF)</th>
                      <th className="px-4 h-8 text-right">Contracts</th>
                    </tr>
                  </thead>
                  <tbody className="cc-table-body text-[13px] cc-mono">
                    {market.book[side].length === 0 ? (
                      <tr>
                        <td
                          colSpan={2}
                          className="px-4 py-6 text-center text-[12px] text-[var(--cc-subtle)] font-sans"
                        >
                          No resting {side.toUpperCase()} bids.
                        </td>
                      </tr>
                    ) : (
                      market.book[side].map(([price, qty], i) => (
                        <tr key={i} className="h-8 cc-table-row">
                          <td className={`px-4 font-semibold whitespace-nowrap ${sideTextTone(side)}`}>{price} RWF</td>
                          <td className="px-4 text-right text-[var(--cc-ink)]">{qty}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </section>
            ))}
          </div>

          <section className="cc-card overflow-hidden">
            <div className="px-4 py-3 cc-card-header flex items-center justify-between">
              <span className="font-semibold text-[14px] text-[var(--cc-ink)]">
                Recent executed trades ({market.recent_trades.length})
              </span>
              <button
                type="button"
                onClick={() => onNavigate(`/control/trading?tab=trades&market_id=${market.id}`)}
                className="text-[12px] font-semibold text-[var(--cc-primary)] hover:underline cursor-pointer"
              >
                Inspect full trade history →
              </button>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="cc-table-head text-[11px] font-semibold">
                    <th className="px-4 h-9">Trade</th>
                    <th className="px-4 h-9">Taker side</th>
                    <th className="px-4 h-9 text-right">YES price</th>
                    <th className="px-4 h-9 text-right">Contracts</th>
                    <th className="px-4 h-9">Time (CAT)</th>
                  </tr>
                </thead>
                <tbody className="cc-table-body text-[13px]">
                  {market.recent_trades.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-6 text-center text-[12px] text-[var(--cc-subtle)]">
                        No trades executed yet.
                      </td>
                    </tr>
                  ) : (
                    market.recent_trades.map((tr) => (
                      <tr key={tr.id} className="h-9 cc-table-row">
                        <td className="px-4 cc-mono text-[var(--cc-subtle)]">#{tr.id}</td>
                        <td className={`px-4 cc-mono font-semibold ${sideTextTone(tr.taker_side)}`}>
                          {tr.taker_side.toUpperCase()}
                        </td>
                        <td className="px-4 text-right cc-mono text-[var(--cc-ink)] whitespace-nowrap">
                          {tr.yes_price} RWF
                        </td>
                        <td className="px-4 text-right cc-mono text-[var(--cc-ink)]">{tr.qty}</td>
                        <td className="px-4 cc-mono text-[12px] text-[var(--cc-muted)]">
                          {formatEpoch(tr.created)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* Resolution Tab */}
      {tab === 'resolution' && (
        <section className="cc-card p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold text-[var(--cc-ink)]">
              Determination & disputes
            </h2>
            <button
              type="button"
              onClick={() => onNavigate(`/control/resolutions/${market.id}`)}
              className="text-[12px] font-semibold text-[var(--cc-primary)] hover:underline cursor-pointer"
            >
              Open in Resolutions Centre →
            </button>
          </div>
          {det ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4 cc-card-subtle text-[12px]">
              <div>
                <div className="text-[var(--cc-subtle)]">Proposed outcome</div>
                <div className="mt-0.5 cc-mono font-bold text-[14px] text-[var(--cc-ink)]">
                  {String(det.outcome ?? '—').toUpperCase()}
                </div>
              </div>
              <div>
                <div className="text-[var(--cc-subtle)]">Observed reading</div>
                <div className="mt-0.5 cc-mono font-semibold text-[var(--cc-ink)]">
                  {String(det.observed_value ?? '—')}
                </div>
              </div>
              <div>
                <div className="text-[var(--cc-subtle)]">Status</div>
                <div className={`mt-0.5 font-semibold ${statusTextTone(String(det.status ?? ''))}`}>
                  {humanizeStatus(String(det.status ?? ''))}
                </div>
              </div>
              {det.source_url ? (
                <div className="md:col-span-2">
                  <div className="text-[var(--cc-subtle)]">Official source citation</div>
                  <div className="mt-0.5 cc-mono text-[var(--cc-info)] truncate">
                    {String(det.source_url)}
                  </div>
                </div>
              ) : null}
              {det.evidence_sha256 ? (
                <div>
                  <div className="text-[var(--cc-subtle)]">Evidence checksum</div>
                  <div className="mt-0.5 cc-mono text-[var(--cc-muted)] truncate">
                    {String(det.evidence_sha256).slice(0, 16)}…
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <p className="text-[12px] text-[var(--cc-subtle)]">No determination proposed yet.</p>
          )}
          <div className="pt-3 border-t border-[var(--cc-border)] text-[12px] text-[var(--cc-muted)]">
            Disputes recorded:{' '}
            <span className="cc-mono font-semibold text-[var(--cc-ink)]">
              {market.disputes.length}
            </span>{' '}
            · Settlement adjustments:{' '}
            <span className="cc-mono font-semibold text-[var(--cc-ink)]">
              {market.adjustments.length}
            </span>
          </div>
        </section>
      )}

      {/* Audit Tab */}
      {tab === 'audit' && (
        <section className="cc-card overflow-hidden">
          <div className="px-4 py-3 cc-card-header font-semibold text-[14px] text-[var(--cc-ink)]">
            Market audit trail ({market.audit.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="cc-table-head text-[11px] font-semibold">
                  <th className="px-4 h-9">Timestamp</th>
                  <th className="px-4 h-9">Action</th>
                  <th className="px-4 h-9">State change</th>
                  <th className="px-4 h-9">Operator</th>
                </tr>
              </thead>
              <tbody className="cc-table-body text-[12px]">
                {market.audit.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-6 text-center text-[var(--cc-subtle)]">
                      No audit entries recorded yet.
                    </td>
                  </tr>
                ) : (
                  market.audit.map((ev) => (
                    <tr key={ev.id} className="h-9 cc-table-row">
                      <td className="px-4 cc-mono text-[var(--cc-muted)] whitespace-nowrap">
                        {formatEpoch(ev.created)}
                      </td>
                      <td className="px-4 cc-mono font-medium text-[var(--cc-ink)]">{ev.action}</td>
                      <td className="px-4 cc-mono text-[var(--cc-muted)]">
                        {ev.from_status || '—'} → {ev.to_status || '—'}
                      </td>
                      <td className="px-4 text-[var(--cc-muted)]">{ev.actor_name || 'System'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Impact Confirmation Modal */}
      {impactAction && (
        <div
          className="cc-glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setImpactAction(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[440px] cc-card p-5 space-y-4 shadow-xl"
          >
            <h2 className="text-[16px] font-bold text-[var(--cc-ink)]">
              {impactAction === 'pause' ? 'Pause market trading?' : 'Close market?'}
            </h2>
            <p className="text-[13px] text-[var(--cc-muted)]">
              This action cancels all open resting orders on Market{' '}
              <span className="cc-mono font-semibold text-[var(--cc-ink)]">#{market.id}</span>.
              Visible order book depth holds{' '}
              <span className="cc-mono font-semibold text-[var(--cc-critical)]">
                {openOrderCount}
              </span>{' '}
              resting contracts across displayed levels.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setImpactAction(null)}
                className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={async () => {
                  const act = impactAction;
                  setImpactAction(null);
                  await runSimpleAction(
                    act === 'pause'
                      ? 'Market paused and open orders cancelled.'
                      : 'Market closed and open orders cancelled.',
                    () => (act === 'pause' ? api.pauseMarket(market.id) : api.closeMarket(market.id))
                  );
                }}
                className={`h-8 px-3 rounded-[6px] text-white text-[12px] font-semibold cursor-pointer ${
                  impactAction === 'pause'
                    ? 'bg-[var(--cc-warning)] hover:opacity-90'
                    : 'bg-[var(--cc-critical)] hover:opacity-90'
                }`}
              >
                Confirm {impactAction}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Wording Editor Modal */}
      {wordingOpen && (
        <div
          className="cc-glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setWordingOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              setWordingError(null);
              const missing = Object.entries(wordingForm)
                .filter(([, v]) => !v.trim())
                .map(([k]) => k);
              if (missing.length > 0) {
                setWordingError(`Fill all 12 fields before saving (${missing.length} missing).`);
                return;
              }
              setWordingOpen(false);
              await runSimpleAction('Outcome labels and win conditions saved and marked reviewed.', () =>
                api.updateMarketWording(market.id, wordingForm)
              );
            }}
            className="w-full max-w-[680px] max-h-[88vh] overflow-y-auto cc-card p-5 space-y-4 shadow-xl"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 className="text-[16px] font-bold text-[var(--cc-ink)]">
                  Outcome labels &amp; win conditions — #{market.id}
                </h2>
                <p className="text-[12px] text-[var(--cc-muted)] mt-0.5">
                  Required in English, French, and Kinyarwanda before publishing. Write short plain conditions (for example: &ldquo;if the measure is above 10% for Q4&rdquo;).
                </p>
              </div>
              <button
                type="button"
                disabled={wordingAutoBusy}
                onClick={async () => {
                  setWordingAutoBusy(true);
                  setWordingError(null);
                  try {
                    const res = await api.suggestMarketWording(market.id);
                    const sug = res.suggestion ?? {};
                    setWordingForm((prev) => ({
                      yes_label_en: prev.yes_label_en.trim() || sug.yes_label_en || '',
                      yes_label_fr: prev.yes_label_fr.trim() || sug.yes_label_fr || '',
                      yes_label_rw: prev.yes_label_rw.trim() || sug.yes_label_rw || '',
                      no_label_en: prev.no_label_en.trim() || sug.no_label_en || '',
                      no_label_fr: prev.no_label_fr.trim() || sug.no_label_fr || '',
                      no_label_rw: prev.no_label_rw.trim() || sug.no_label_rw || '',
                      yes_condition_en: prev.yes_condition_en.trim() || sug.yes_condition_en || '',
                      yes_condition_fr: prev.yes_condition_fr.trim() || sug.yes_condition_fr || '',
                      yes_condition_rw: prev.yes_condition_rw.trim() || sug.yes_condition_rw || '',
                      no_condition_en: prev.no_condition_en.trim() || sug.no_condition_en || '',
                      no_condition_fr: prev.no_condition_fr.trim() || sug.no_condition_fr || '',
                      no_condition_rw: prev.no_condition_rw.trim() || sug.no_condition_rw || '',
                    }));
                  } catch (err) {
                    setWordingError(formatApiError(err));
                  } finally {
                    setWordingAutoBusy(false);
                  }
                }}
                className="h-7 px-2.5 cc-btn-secondary text-[11px] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Sparkles className="h-3.5 w-3.5 text-[var(--cc-primary)]" />
                {wordingAutoBusy ? 'Suggesting…' : 'Auto-fill empty fields'}
              </button>
            </div>
            {wordingError && <div className="px-3 py-2 cc-banner-error text-[12px]">{wordingError}</div>}
            {(['en', 'fr', 'rw'] as const).map((loc) => (
              <div key={loc} className="space-y-2 pt-2 border-t border-[var(--cc-border)]">
                <div className="text-[11px] font-semibold uppercase text-[var(--cc-subtle)]">
                  {loc === 'en' ? 'English' : loc === 'fr' ? 'French' : 'Kinyarwanda'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <label className="block text-[11px] text-[var(--cc-muted)]">
                    Yes label ({loc.toUpperCase()})
                    <input
                      type="text"
                      required
                      value={wordingForm[`yes_label_${loc}`]}
                      onChange={(e) => setWordingForm((f) => ({ ...f, [`yes_label_${loc}`]: e.target.value }))}
                      className="mt-1 w-full h-8 px-2.5 cc-input text-[12px]"
                    />
                  </label>
                  <label className="block text-[11px] text-[var(--cc-muted)]">
                    No label ({loc.toUpperCase()})
                    <input
                      type="text"
                      required
                      value={wordingForm[`no_label_${loc}`]}
                      onChange={(e) => setWordingForm((f) => ({ ...f, [`no_label_${loc}`]: e.target.value }))}
                      className="mt-1 w-full h-8 px-2.5 cc-input text-[12px]"
                    />
                  </label>
                  <label className="block text-[11px] text-[var(--cc-muted)]">
                    Yes condition ({loc.toUpperCase()})
                    <input
                      type="text"
                      required
                      value={wordingForm[`yes_condition_${loc}`]}
                      onChange={(e) => setWordingForm((f) => ({ ...f, [`yes_condition_${loc}`]: e.target.value }))}
                      className="mt-1 w-full h-8 px-2.5 cc-input text-[12px]"
                    />
                  </label>
                  <label className="block text-[11px] text-[var(--cc-muted)]">
                    No condition ({loc.toUpperCase()})
                    <input
                      type="text"
                      required
                      value={wordingForm[`no_condition_${loc}`]}
                      onChange={(e) => setWordingForm((f) => ({ ...f, [`no_condition_${loc}`]: e.target.value }))}
                      className="mt-1 w-full h-8 px-2.5 cc-input text-[12px]"
                    />
                  </label>
                </div>
              </div>
            ))}
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setWordingOpen(false)}
                className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-8 px-3 cc-btn-primary text-[12px] cursor-pointer"
              >
                Save &amp; mark reviewed
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Unified Publish / Schedule Modal */}
      {scheduleOpen && (
        <div
          className="cc-glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setScheduleOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              setPubError(null);
              const closesAt = datetimeLocalToEpoch(schedCloses);
              const opensAt = publishMode === 'schedule' ? datetimeLocalToEpoch(schedOpens) : undefined;
              if (!closesAt || (publishMode === 'schedule' && !opensAt)) {
                setPubError('Enter valid opening and closing timestamps.');
                return;
              }
              setBusy(true);
              setActionError(null);
              setActionNotice(null);
              try {
                const res = await api.publishMarket(market.id, {
                  publish_mode: publishMode,
                  opens_at: opensAt ?? undefined,
                  closes_at: closesAt,
                  review_wording: pubReviewWording,
                });
                setScheduleOpen(false);
                setActionNotice(
                  res.status === 'scheduled'
                    ? 'Market scheduled for automatic opening.'
                    : 'Market published and now open for trading.'
                );
                await load();
                onDataChanged();
              } catch (err) {
                setPubError(formatApiError(err));
              } finally {
                setBusy(false);
              }
            }}
            className="w-full max-w-[460px] cc-card p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[16px] font-bold text-[var(--cc-ink)]">
                Publish market #{market.id}
              </h2>
              <button
                type="button"
                onClick={() => setScheduleOpen(false)}
                className="p-1 text-[var(--cc-subtle)] hover:text-[var(--cc-ink)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-[12px] text-[var(--cc-muted)]">
              Requires complete EN/FR/RW copy, 12 wording fields, and a future closing time.
            </p>
            {pubError && <div className="px-3 py-2 cc-banner-error text-[12px]">{pubError}</div>}
            <div className="grid grid-cols-2 gap-2 text-[12px]">
              <button
                type="button"
                onClick={() => setPublishMode('open_now')}
                className={`p-2.5 text-left rounded-[6px] border cursor-pointer ${
                  publishMode === 'open_now'
                    ? 'border-[var(--cc-primary)] bg-[var(--cc-accent-bg)] text-[var(--cc-ink)]'
                    : 'border-[var(--cc-border)] text-[var(--cc-muted)]'
                }`}
              >
                <div className="font-semibold">Publish live now</div>
                <div className="text-[11px] text-[var(--cc-subtle)] mt-0.5">
                  Open immediately for trading.
                </div>
              </button>
              <button
                type="button"
                onClick={() => setPublishMode('schedule')}
                className={`p-2.5 text-left rounded-[6px] border cursor-pointer ${
                  publishMode === 'schedule'
                    ? 'border-[var(--cc-primary)] bg-[var(--cc-accent-bg)] text-[var(--cc-ink)]'
                    : 'border-[var(--cc-border)] text-[var(--cc-muted)]'
                }`}
              >
                <div className="font-semibold">Schedule opening</div>
                <div className="text-[11px] text-[var(--cc-subtle)] mt-0.5">
                  Auto-open at set date/time.
                </div>
              </button>
            </div>
            {publishMode === 'schedule' && (
              <div>
                <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                  Opens (CAT)
                </label>
                <input
                  type="datetime-local"
                  value={schedOpens}
                  onChange={(e) => setSchedOpens(e.target.value)}
                  required
                  className="w-full h-9 px-3 cc-input text-[12px] cc-mono"
                />
              </div>
            )}
            <div>
              <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                Closes (CAT)
              </label>
              <input
                type="datetime-local"
                value={schedCloses}
                onChange={(e) => setSchedCloses(e.target.value)}
                required
                className="w-full h-9 px-3 cc-input text-[12px] cc-mono"
              />
            </div>
            {market.wording_complete !== false && !market.wording_reviewed && (
              <label className="inline-flex items-center gap-2 text-[12px] text-[var(--cc-muted)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={pubReviewWording}
                  onChange={(e) => setPubReviewWording(e.target.checked)}
                  className="accent-[var(--cc-primary)]"
                />
                Mark outcome wording as reviewed
              </label>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setScheduleOpen(false)}
                className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-8 px-3.5 cc-btn-primary text-[12px] disabled:opacity-50 cursor-pointer"
              >
                {busy
                  ? 'Publishing…'
                  : publishMode === 'schedule'
                    ? 'Confirm schedule'
                    : 'Publish live now'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Clone Modal */}
      {cloneOpen && (
        <div
          className="cc-glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setCloneOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              const opensAt = datetimeLocalToEpoch(cloneOpens);
              const closesAt = datetimeLocalToEpoch(cloneCloses);
              if (!opensAt || !closesAt) return;
              setCloneOpen(false);
              setBusy(true);
              setActionError(null);
              try {
                const res = await api.cloneMarket(market.id, {
                  opens_at: opensAt,
                  closes_at: closesAt,
                });
                onDataChanged();
                onNavigate(`/control/markets/${res.id}`);
              } catch (err) {
                setActionError(formatApiError(err));
              } finally {
                setBusy(false);
              }
            }}
            className="w-full max-w-[420px] cc-card p-5 space-y-4 shadow-xl"
          >
            <h2 className="text-[16px] font-bold text-[var(--cc-ink)]">
              Clone market #{market.id}
            </h2>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                New opens
              </label>
              <input
                type="datetime-local"
                value={cloneOpens}
                onChange={(e) => setCloneOpens(e.target.value)}
                required
                className="w-full h-9 px-3 cc-input text-[12px] cc-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                New closes
              </label>
              <input
                type="datetime-local"
                value={cloneCloses}
                onChange={(e) => setCloneCloses(e.target.value)}
                required
                className="w-full h-9 px-3 cc-input text-[12px] cc-mono"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCloneOpen(false)}
                className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
              >
                Cancel
              </button>
              <button type="submit" className="h-8 px-3 cc-btn-primary text-[12px] cursor-pointer">
                Create clone draft
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Clarification Modal */}
      {clarOpen && (
        <div
          className="cc-glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => setClarOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              setClarOpen(false);
              await runSimpleAction('Clarification added.', () =>
                api.addClarification(market.id, {
                  text: clarEn.trim(),
                  text_en: clarEn.trim(),
                  text_rw: clarRw.trim(),
                  text_fr: clarFr.trim(),
                })
              );
              setClarEn('');
              setClarRw('');
              setClarFr('');
            }}
            className="w-full max-w-[520px] cc-card p-5 space-y-3 shadow-xl"
          >
            <h2 className="text-[16px] font-bold text-[var(--cc-ink)]">Add rule clarification</h2>
            <p className="text-[12px] text-[var(--cc-muted)]">
              Required in all three languages (English, Kinyarwanda, French).
            </p>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                English
              </label>
              <textarea
                rows={2}
                required
                minLength={5}
                value={clarEn}
                onChange={(e) => setClarEn(e.target.value)}
                className="w-full p-2.5 cc-input text-[12px]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                Kinyarwanda
              </label>
              <textarea
                rows={2}
                required
                minLength={5}
                value={clarRw}
                onChange={(e) => setClarRw(e.target.value)}
                className="w-full p-2.5 cc-input text-[12px]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                French
              </label>
              <textarea
                rows={2}
                required
                minLength={5}
                value={clarFr}
                onChange={(e) => setClarFr(e.target.value)}
                className="w-full p-2.5 cc-input text-[12px]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setClarOpen(false)}
                className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
              >
                Cancel
              </button>
              <button type="submit" className="h-8 px-3 cc-btn-primary text-[12px] cursor-pointer">
                Publish clarification
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Draft Modal */}
      {editOpen && (
        <div
          className="cc-glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Edit draft market"
          onClick={() => setEditOpen(false)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              setEditError(null);
              const closesAt = datetimeLocalToEpoch(editCloses);
              if (!closesAt) {
                setEditError('Enter a valid closing timestamp.');
                return;
              }
              if (editTitle.trim().length < 10) {
                setEditError('Title must be at least 10 characters.');
                return;
              }
              if (editRules.trim().length < 20) {
                setEditError('Rules must be at least 20 characters.');
                return;
              }
              if (editSource.trim().length < 3) {
                setEditError('Official source must be at least 3 characters.');
                return;
              }
              setBusy(true);
              setActionError(null);
              setActionNotice(null);
              try {
                await api.editMarket(market.id, {
                  category: editCategory,
                  title: editTitle.trim(),
                  title_en: editTitle.trim(),
                  title_rw: editTitleRw.trim(),
                  title_fr: editTitleFr.trim(),
                  rules: editRules.trim(),
                  rules_en: editRules.trim(),
                  rules_rw: editRulesRw.trim(),
                  rules_fr: editRulesFr.trim(),
                  source: editSource.trim(),
                  closes_at: closesAt,
                  opens_at:
                    market.open_at && market.open_at > 0 && market.open_at < closesAt
                      ? market.open_at
                      : 0,
                  event_id: market.event_id ?? null,
                  real_money_eligible: editRealMoney,
                });
                setEditOpen(false);
                setActionNotice('Draft market updated.');
                await load();
                onDataChanged();
              } catch (err) {
                setEditError(formatApiError(err));
              } finally {
                setBusy(false);
              }
            }}
            className="w-full max-w-[640px] max-h-[90vh] overflow-y-auto cc-card p-5 space-y-3 shadow-xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[16px] font-bold text-[var(--cc-ink)]">
                Edit draft market #{market.id}
              </h2>
              <div className="flex items-center gap-2">
                {(!editTitleRw.trim() ||
                  !editTitleFr.trim() ||
                  !editRulesRw.trim() ||
                  !editRulesFr.trim()) && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!editTitleRw.trim()) setEditTitleRw(editTitle.trim());
                      if (!editTitleFr.trim()) setEditTitleFr(editTitle.trim());
                      if (!editRulesRw.trim()) setEditRulesRw(editRules.trim());
                      if (!editRulesFr.trim()) setEditRulesFr(editRules.trim());
                    }}
                    className="h-7 px-2.5 cc-btn-secondary text-[11px] cursor-pointer"
                  >
                    Copy EN to empty FR/RW
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setEditOpen(false)}
                  className="p-1 text-[var(--cc-subtle)] hover:text-[var(--cc-ink)] cursor-pointer"
                  aria-label="Close edit draft modal"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            {editError && <div className="px-3 py-2 cc-banner-error text-[12px]">{editError}</div>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
              <div>
                <label className="block font-semibold text-[var(--cc-muted)] mb-1">
                  Category *
                </label>
                <select
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  className="w-full h-9 px-2.5 cc-input"
                >
                  {EXCHANGE_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-[var(--cc-muted)] mb-1">
                  Closes at *
                </label>
                <input
                  type="datetime-local"
                  required
                  value={editCloses}
                  onChange={(e) => setEditCloses(e.target.value)}
                  className="w-full h-9 px-3 cc-input cc-mono"
                />
              </div>
            </div>
            <div className="text-[12px]">
              <label className="block font-semibold text-[var(--cc-muted)] mb-1">
                Title (English) *
              </label>
              <input
                type="text"
                required
                minLength={10}
                maxLength={160}
                value={editTitle}
                onChange={(e) => setEditTitle(e.target.value)}
                className="w-full h-9 px-3 cc-input"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
              <div>
                <label className="block font-semibold text-[var(--cc-muted)] mb-1">
                  Title (Kinyarwanda)
                </label>
                <input
                  type="text"
                  maxLength={160}
                  value={editTitleRw}
                  onChange={(e) => setEditTitleRw(e.target.value)}
                  className="w-full h-9 px-3 cc-input"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--cc-muted)] mb-1">
                  Title (French)
                </label>
                <input
                  type="text"
                  maxLength={160}
                  value={editTitleFr}
                  onChange={(e) => setEditTitleFr(e.target.value)}
                  className="w-full h-9 px-3 cc-input"
                />
              </div>
            </div>
            <div className="text-[12px]">
              <label className="block font-semibold text-[var(--cc-muted)] mb-1">
                Official source *
              </label>
              <input
                type="text"
                required
                minLength={3}
                maxLength={200}
                value={editSource}
                onChange={(e) => setEditSource(e.target.value)}
                className="w-full h-9 px-3 cc-input"
              />
            </div>
            <div className="text-[12px]">
              <label className="block font-semibold text-[var(--cc-muted)] mb-1">
                Rules (English) *
              </label>
              <textarea
                rows={3}
                required
                minLength={20}
                maxLength={2000}
                value={editRules}
                onChange={(e) => setEditRules(e.target.value)}
                className="w-full p-2.5 cc-input"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[12px]">
              <div>
                <label className="block font-semibold text-[var(--cc-muted)] mb-1">
                  Rules (Kinyarwanda)
                </label>
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={editRulesRw}
                  onChange={(e) => setEditRulesRw(e.target.value)}
                  className="w-full p-2.5 cc-input"
                />
              </div>
              <div>
                <label className="block font-semibold text-[var(--cc-muted)] mb-1">
                  Rules (French)
                </label>
                <textarea
                  rows={2}
                  maxLength={2000}
                  value={editRulesFr}
                  onChange={(e) => setEditRulesFr(e.target.value)}
                  className="w-full p-2.5 cc-input"
                />
              </div>
            </div>
            <label className="inline-flex items-center gap-2 text-[12px] text-[var(--cc-muted)] cursor-pointer">
              <input
                type="checkbox"
                checked={editRealMoney}
                onChange={(e) => setEditRealMoney(e.target.checked)}
              />
              Real-money eligible
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-8 px-3 cc-btn-primary text-[12px] disabled:opacity-60 cursor-pointer"
              >
                {busy ? 'Saving…' : 'Save draft changes'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
