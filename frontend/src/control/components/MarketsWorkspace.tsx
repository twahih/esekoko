import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Plus, RefreshCw, Search, Upload, X } from 'lucide-react';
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
  MARKET_STATUSES,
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

type MarketPreset = 'all' | 'open' | 'closing_soon' | 'paused' | 'draft' | 'settled';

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
  onNavigate,
  onDataChanged,
}: {
  api: ControlApi;
  canMutate: boolean;
  initialQuery: string;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}) {
  const [preset, setPreset] = useState<MarketPreset>('all');
  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [sort, setSort] = useState<'id_desc' | 'closes_asc' | 'closes_desc'>('id_desc');
  const [searchInput, setSearchInput] = useState(initialQuery);
  const [appliedQuery, setAppliedQuery] = useState(initialQuery);

  const [rows, setRows] = useState<MarketCatalogRow[]>([]);
  const [total, setTotal] = useState<number | null>(null);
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
  const [bulkAction, setBulkAction] = useState<'pause' | 'resume' | 'close' | null>(null);
  const [bulkReason, setBulkReason] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkNotice, setBulkNotice] = useState<string | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);

  function applyPreset(next: MarketPreset) {
    setPreset(next);
    if (next === 'all') {
      setStatusFilter('');
      setSort('id_desc');
    } else if (next === 'open') {
      setStatusFilter('open');
      setSort('id_desc');
    } else if (next === 'closing_soon') {
      setStatusFilter('open');
      setSort('closes_asc');
    } else if (next === 'paused') {
      setStatusFilter('paused');
      setSort('id_desc');
    } else if (next === 'draft') {
      setStatusFilter('draft');
      setSort('id_desc');
    } else if (next === 'settled') {
      setStatusFilter('settled');
      setSort('id_desc');
    }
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
      setBulkNotice(
        `Batch ${bulkAction}: ${processedCount} updated${
          skippedCount > 0 ? `, ${skippedCount} skipped` : ''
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

  const presetItems: Array<{ id: MarketPreset; label: string }> = [
    { id: 'all', label: 'All' },
    { id: 'open', label: 'Open' },
    { id: 'closing_soon', label: 'Closing soonest' },
    { id: 'paused', label: 'Paused' },
    { id: 'draft', label: 'Drafts' },
    { id: 'settled', label: 'Settled' },
  ];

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
                className="inline-flex items-center gap-1.5 h-8 px-3 cc-btn-secondary text-[12px] font-semibold cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5" />
                Import CSV
              </button>
              <button
                type="button"
                onClick={() => onNavigate('/control/markets/new')}
                className="inline-flex items-center gap-1.5 h-8 px-3 cc-btn-primary text-[12px] cursor-pointer cc-transition"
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
            className="inline-flex items-center gap-1.5 h-8 px-3 cc-btn-secondary text-[12px] font-semibold disabled:opacity-60 cursor-pointer"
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
              className={`h-7 px-2.5 rounded-[5px] text-[11px] font-semibold cursor-pointer cc-transition ${
                preset === p.id
                  ? 'bg-[var(--cc-accent-bg)] text-[var(--cc-primary)] border border-[var(--cc-accent-border)]'
                  : 'text-[var(--cc-muted)] hover:bg-[var(--cc-surface-subtle)] border border-transparent'
              }`}
            >
              {p.label}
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
            aria-label="Status filter"
            value={statusFilter}
            onChange={(e) => {
              setPreset('all');
              setStatusFilter(e.target.value);
            }}
            className="h-8 px-2.5 cc-input text-[12px]"
          >
            <option value="">All statuses</option>
            {MARKET_STATUSES.map((st) => (
              <option key={st} value={st}>
                {humanizeStatus(st)}
              </option>
            ))}
          </select>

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
              setPreset('all');
              setSort(e.target.value as 'id_desc' | 'closes_asc' | 'closes_desc');
            }}
            className="h-8 px-2.5 cc-input text-[12px]"
          >
            <option value="id_desc">Newest first</option>
            <option value="closes_asc">Closing soonest</option>
            <option value="closes_desc">Closing latest</option>
          </select>
        </div>
      </div>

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

      {/* Table: tight column proportions so zero desktop clipping occurs */}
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
                <th className="px-3 h-9 w-[58px]">ID</th>
                <th className="px-3 h-9">Contract</th>
                <th className="px-3 h-9 whitespace-nowrap">Category</th>
                <th className="px-3 h-9 whitespace-nowrap">Status</th>
                <th className="px-3 h-9 whitespace-nowrap">Closes (CAT)</th>
                <th className="px-3 h-9 whitespace-nowrap">Source</th>
                <th className="px-3 h-9 text-right whitespace-nowrap">Orders / Vol</th>
                <th className="px-3 h-9 text-right whitespace-nowrap">Eligibility</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                    Loading markets…
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-[var(--cc-subtle)]">
                    No markets match these filters.
                  </td>
                </tr>
              ) : (
                rows.map((m) => (
                  <tr
                    key={m.id}
                    onClick={() => onNavigate(`/control/markets/${m.id}`)}
                    className="h-10 cc-table-row cursor-pointer"
                  >
                    <td
                      className="pl-3 pr-1"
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
                    <td className="px-3 cc-mono text-[var(--cc-subtle)] whitespace-nowrap">
                      #{m.id}
                    </td>
                    <td className="px-3 font-medium text-[var(--cc-ink)] max-w-[280px]">
                      <div className="truncate">{m.title}</div>
                      {(m.wording_complete === false || m.wording_reviewed === false) && (
                        <span className="mt-0.5 inline-block text-[10px] font-semibold text-[var(--cc-warning)]">
                          {m.wording_complete === false ? 'Wording missing' : 'Wording needs review'}
                        </span>
                      )}
                    </td>
                    <td className="px-3 text-[var(--cc-muted)] whitespace-nowrap">
                      {m.category}
                    </td>
                    <td
                      className={`px-3 font-semibold whitespace-nowrap ${statusTextTone(
                        m.status
                      )}`}
                    >
                      {humanizeStatus(m.status)}
                    </td>
                    <td className="px-3 cc-mono text-[var(--cc-muted)] whitespace-nowrap">
                      {formatShortEpoch(m.closes_at)}
                    </td>
                    <td className="px-3 text-[var(--cc-muted)] max-w-[140px] truncate">
                      {m.source}
                    </td>
                    <td className="px-3 text-right cc-mono text-[var(--cc-ink)] whitespace-nowrap">
                      {m.open_order_count} /{' '}
                      <span className="text-[var(--cc-muted)]">{m.trade_volume_contracts}</span>
                    </td>
                    <td className="px-3 text-right text-[11px] font-medium whitespace-nowrap">
                      <span
                        className={
                          m.real_money_eligible
                            ? 'text-[var(--cc-nominal)]'
                            : 'text-[var(--cc-subtle)]'
                        }
                      >
                        {m.real_money_eligible ? 'Real money' : 'Simulation'}
                      </span>
                    </td>
                  </tr>
                ))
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
  api,
  canMutate,
  onNavigate,
  onDataChanged,
}: {
  marketId: number;
  initialTab: string;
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

  // Schedule & clone dialogs
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [schedOpens, setSchedOpens] = useState('');
  const [schedCloses, setSchedCloses] = useState('');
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
                onClick={() => {
                  setWordingError(null);
                  setWordingForm({
                    yes_label_en: market.yes_label?.en || '',
                    yes_label_fr: market.yes_label?.fr || '',
                    yes_label_rw: market.yes_label?.rw || '',
                    no_label_en: market.no_label?.en || '',
                    no_label_fr: market.no_label?.fr || '',
                    no_label_rw: market.no_label?.rw || '',
                    yes_condition_en: market.yes_condition?.en || '',
                    yes_condition_fr: market.yes_condition?.fr || '',
                    yes_condition_rw: market.yes_condition?.rw || '',
                    no_condition_en: market.no_condition?.en || '',
                    no_condition_fr: market.no_condition?.fr || '',
                    no_condition_rw: market.no_condition?.rw || '',
                  });
                  setWordingOpen(true);
                }}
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
                  onClick={() => {
                    setEditError(null);
                    setEditCategory(market.category || 'Economy');
                    setEditTitle(market.title_en || market.title || '');
                    setEditTitleRw(market.title_rw || '');
                    setEditTitleFr(market.title_fr || '');
                    setEditRules(market.rules_en || market.rules || '');
                    setEditRulesRw(market.rules_rw || '');
                    setEditRulesFr(market.rules_fr || '');
                    setEditSource(market.source || '');
                    setEditCloses(epochToDatetimeLocal(market.closes_at));
                    setEditRealMoney(Boolean(market.real_money_eligible));
                    setEditOpen(true);
                  }}
                  className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
                >
                  Edit draft
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setScheduleOpen(true)}
                  className="h-8 px-3 cc-btn-primary text-[12px] cursor-pointer"
                >
                  Schedule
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
            <h2 className="text-[16px] font-bold text-[var(--cc-ink)]">
              Outcome labels & win conditions — #{market.id}
            </h2>
            <p className="text-[12px] text-[var(--cc-muted)]">
              Required in English, French, and Kinyarwanda before publishing. Write short plain conditions (for example: &ldquo;if the measure is above 10% for Q4&rdquo;).
            </p>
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
                Save & mark reviewed
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Schedule Modal */}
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
              const opensAt = datetimeLocalToEpoch(schedOpens);
              const closesAt = datetimeLocalToEpoch(schedCloses);
              if (!opensAt || !closesAt) {
                setActionError('Enter valid opening and closing timestamps.');
                return;
              }
              setScheduleOpen(false);
              await runSimpleAction('Market scheduled.', () =>
                api.scheduleMarket(market.id, { opens_at: opensAt, closes_at: closesAt })
              );
            }}
            className="w-full max-w-[420px] cc-card p-5 space-y-4 shadow-xl"
          >
            <h2 className="text-[16px] font-bold text-[var(--cc-ink)]">
              Schedule market #{market.id}
            </h2>
            <p className="text-[12px] text-[var(--cc-muted)]">
              All three languages (English, Kinyarwanda, French) must be filled before scheduling.
            </p>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                Opens
              </label>
              <input
                type="datetime-local"
                value={schedOpens}
                onChange={(e) => setSchedOpens(e.target.value)}
                required
                className="w-full h-9 px-3 cc-input text-[12px] cc-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[var(--cc-muted)] mb-1">
                Closes
              </label>
              <input
                type="datetime-local"
                value={schedCloses}
                onChange={(e) => setSchedCloses(e.target.value)}
                required
                className="w-full h-9 px-3 cc-input text-[12px] cc-mono"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setScheduleOpen(false)}
                className="h-8 px-3 cc-btn-secondary text-[12px] cursor-pointer"
              >
                Cancel
              </button>
              <button type="submit" className="h-8 px-3 cc-btn-primary text-[12px] cursor-pointer">
                Confirm schedule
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
            <div className="flex items-center justify-between">
              <h2 className="text-[16px] font-bold text-[var(--cc-ink)]">
                Edit draft market #{market.id}
              </h2>
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                className="p-1 text-[var(--cc-subtle)] hover:text-[var(--cc-ink)] cursor-pointer"
                aria-label="Close edit draft modal"
              >
                <X className="h-4 w-4" />
              </button>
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
