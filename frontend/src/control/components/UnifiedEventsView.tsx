import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Zap,
} from 'lucide-react';
import {
  ControlApi,
  formatApiError,
  type MarketTemplateItem,
  type UnifiedEventItem,
  type UnifiedEventsResponse,
} from '../controlApi';
import { formatEpoch, formatSourceName, humanizeStatus, statusTextTone } from '../format';
import { ModalShell, StatusBanner } from './ui';

interface UnifiedEventsViewProps {
  api: ControlApi;
  canMutate: boolean;
  initialCompetition?: string;
  initialSourceKey?: string;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}

function eligibilityTone(status: string): string {
  switch (status) {
    case 'ready':
      return 'text-[var(--cc-nominal)]';
    case 'has_markets':
      return 'text-[var(--cc-info)]';
    case 'finished':
      return 'text-[var(--cc-subtle)]';
    case 'cancelled':
    case 'missing_schedule':
      return 'text-[var(--cc-warning)]';
    default:
      return 'text-[var(--cc-muted)]';
  }
}

function eligibilityLabel(status: string): string {
  switch (status) {
    case 'ready':
      return 'Ready for markets';
    case 'has_markets':
      return 'Markets linked';
    case 'finished':
      return 'Finished';
    case 'cancelled':
      return 'Cancelled';
    case 'missing_schedule':
      return 'Missing schedule';
    default:
      return humanizeStatus(status);
  }
}

export function UnifiedEventsView({
  api,
  canMutate,
  initialCompetition = '',
  initialSourceKey = '',
  onNavigate,
  onDataChanged,
}: UnifiedEventsViewProps) {
  const [items, setItems] = useState<UnifiedEventItem[]>([]);
  const [total, setTotal] = useState(0);
  const [mode, setMode] = useState('play');
  const [summary, setSummary] = useState<UnifiedEventsResponse['summary']>({
    total: 0,
    fixtures: 0,
    groups: 0,
    ready: 0,
    has_markets: 0,
    missing_schedule: 0,
    finished: 0,
  });
  const [categories, setCategories] = useState<string[]>([]);
  const [competitions, setCompetitions] = useState<string[]>([]);
  const [sourcesList, setSourcesList] = useState<string[]>([]);
  const [matchweeks, setMatchweeks] = useState<number[]>([]);
  const [templates, setTemplates] = useState<MarketTemplateItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeHasDrafts, setNoticeHasDrafts] = useState(false);

  // Filters & sorting
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<'' | 'fixture' | 'group'>('');
  const [category, setCategory] = useState('');
  const [competition, setCompetition] = useState(initialCompetition);
  const [sourceKey, setSourceKey] = useState(initialSourceKey);
  const [status, setStatus] = useState('');
  const [eligibility, setEligibility] = useState('');
  const [matchweek, setMatchweek] = useState('');
  const [sort, setSort] = useState('actionable');

  // Pagination
  const [pageSize, setPageSize] = useState(25);
  const [page, setPage] = useState(0);

  // Selection
  const [selectedIds, setSelectedIds] = useState<Set<number>>(new Set());
  const [selectAllFiltered, setSelectAllFiltered] = useState(false);

  // Single-fixture creation modal state
  const [selectedEvent, setSelectedEvent] = useState<UnifiedEventItem | null>(null);
  const [chosenTemplate, setChosenTemplate] = useState('');
  const [creationMode, setCreationMode] = useState<'draft' | 'auto'>('draft');
  const [realMoneyEligible, setRealMoneyEligible] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Batch confirmation modal state
  const [batchOpen, setBatchOpen] = useState(false);
  const [batchMode, setBatchMode] = useState<'draft' | 'auto'>('auto');
  const [batchScope, setBatchScope] = useState<'selected' | 'filtered'>('selected');
  const [batchRealMoney, setBatchRealMoney] = useState(false);
  const [batchIncludeFinished, setBatchIncludeFinished] = useState(false);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchError, setBatchError] = useState<string | null>(null);

  // Create group modal state
  const [groupOpen, setGroupOpen] = useState(false);
  const [groupTitle, setGroupTitle] = useState('');
  const [groupCategory, setGroupCategory] = useState('Weather & farming');
  const [groupExclusive, setGroupExclusive] = useState(true);
  const [groupBusy, setGroupBusy] = useState(false);
  const [groupError, setGroupError] = useState<string | null>(null);

  useEffect(() => {
    setCompetition(initialCompetition);
    setPage(0);
  }, [initialCompetition]);

  useEffect(() => {
    setSourceKey(initialSourceKey);
    setPage(0);
  }, [initialSourceKey]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [evRes, tplRes] = await Promise.all([
        api.listUnifiedEvents({
          q: q || undefined,
          kind: kind || undefined,
          category: category || undefined,
          competition: competition || undefined,
          source_key: sourceKey || undefined,
          status: status || undefined,
          eligibility: eligibility || undefined,
          matchweek: matchweek ? Number(matchweek) : undefined,
          sort,
          limit: pageSize,
          offset: page * pageSize,
        }),
        api.getMarketTemplates(),
      ]);
      setItems(evRes.items);
      setTotal(evRes.total);
      if (evRes.mode) setMode(evRes.mode);
      if (evRes.summary) setSummary(evRes.summary);
      setCategories(evRes.filters.categories ?? []);
      setCompetitions(evRes.filters.competitions ?? []);
      setSourcesList(evRes.filters.sources ?? []);
      setMatchweeks(evRes.filters.matchweeks ?? []);
      setTemplates(tplRes.templates ?? []);
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [api, q, kind, category, competition, sourceKey, status, eligibility, matchweek, sort, pageSize, page]);

  useEffect(() => {
    void load();
  }, [load]);

  const resetFilterAndPage = useCallback((fn: () => void) => {
    fn();
    setPage(0);
    setSelectedIds(new Set());
    setSelectAllFiltered(false);
  }, []);

  const pageFixtures = useMemo(
    () => items.filter((i) => i.event_kind === 'fixture'),
    [items]
  );

  const allPageSelected =
    pageFixtures.length > 0 && pageFixtures.every((f) => selectedIds.has(f.entity_id));

  function toggleRow(id: number) {
    setSelectAllFiltered(false);
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function toggleSelectPage() {
    setSelectAllFiltered(false);
    if (allPageSelected) {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const f of pageFixtures) next.delete(f.entity_id);
        return next;
      });
    } else {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        for (const f of pageFixtures) next.add(f.entity_id);
        return next;
      });
    }
  }

  function clearSelection() {
    setSelectedIds(new Set());
    setSelectAllFiltered(false);
  }

  function openCreateModal(ev: UnifiedEventItem, initialMode: 'draft' | 'auto') {
    setSelectedEvent(ev);
    setChosenTemplate(ev.template_key || 'football_3way_90m');
    setCreationMode(initialMode);
    setRealMoneyEligible(false);
    setCreateError(null);
  }

  function openBatchModal(scope: 'selected' | 'filtered', modeChoice: 'draft' | 'auto') {
    setBatchScope(scope);
    setBatchMode(modeChoice);
    setBatchRealMoney(false);
    setBatchIncludeFinished(false);
    setBatchError(null);
    setBatchOpen(true);
  }

  async function submitCreateSingle(e: FormEvent) {
    e.preventDefault();
    if (!selectedEvent) return;
    setCreating(true);
    setCreateError(null);
    setNotice(null);
    setNoticeHasDrafts(false);
    try {
      const res = await api.createMarketsFromEvent(
        selectedEvent.event_kind,
        selectedEvent.entity_id,
        {
          template_key: chosenTemplate,
          creation_mode: creationMode,
          real_money_eligible: realMoneyEligible,
        }
      );
      if (res.created.length > 0) {
        const openedCount = res.opened ?? 0;
        const draftCount = res.created.filter((m) => m.status === 'draft').length;
        setNoticeHasDrafts(draftCount > 0);
        setNotice(
          openedCount > 0
            ? `Auto-created and opened ${openedCount} market(s) for "${selectedEvent.title}".`
            : `Created ${res.created.length} draft market(s) for "${selectedEvent.title}".`
        );
      } else {
        setNotice(`All markets from this template already exist for "${selectedEvent.title}".`);
      }
      setSelectedEvent(null);
      await load();
      onDataChanged();
    } catch (err) {
      setCreateError(formatApiError(err));
    } finally {
      setCreating(false);
    }
  }

  async function submitBatch(e: FormEvent) {
    e.preventDefault();
    setBatchBusy(true);
    setBatchError(null);
    setNotice(null);
    setNoticeHasDrafts(false);
    try {
      const useFiltered = batchScope === 'filtered' || selectAllFiltered;
      const res = await api.batchCreateMarketsFromEvents({
        entity_ids: useFiltered ? undefined : Array.from(selectedIds),
        apply_to_filtered: useFiltered,
        q: q || undefined,
        category: category || undefined,
        competition: competition || undefined,
        source_key: sourceKey || undefined,
        status: status || undefined,
        eligibility: eligibility || undefined,
        matchweek: matchweek ? Number(matchweek) : undefined,
        creation_mode: batchMode,
        real_money_eligible: batchRealMoney,
        include_finished: batchIncludeFinished,
      });
      setBatchOpen(false);
      clearSelection();
      if (res.markets_created === 0) {
        setNotice(
          `No new markets created (${res.skipped_fixtures.length} fixture(s) skipped because markets already exist or fixture is finished).`
        );
      } else if (res.markets_opened > 0) {
        setNotice(
          `Auto-created ${res.markets_created} market(s) across ${res.fixtures_processed} fixture(s) (${res.markets_opened} opened live in play mode` +
            (res.skipped_fixtures.length > 0 ? `, ${res.skipped_fixtures.length} skipped).` : ').')
        );
      } else {
        setNoticeHasDrafts(true);
        setNotice(
          `Created ${res.markets_created} draft market(s) across ${res.fixtures_processed} fixture(s)` +
            (res.skipped_fixtures.length > 0 ? ` (${res.skipped_fixtures.length} skipped).` : '.')
        );
      }
      await load();
      onDataChanged();
    } catch (err) {
      setBatchError(formatApiError(err));
    } finally {
      setBatchBusy(false);
    }
  }

  async function submitNewGroup(e: FormEvent) {
    e.preventDefault();
    if (!groupTitle.trim()) return;
    setGroupBusy(true);
    setGroupError(null);
    try {
      await api.createEvent({
        category: groupCategory,
        title: groupTitle.trim(),
        mutually_exclusive: groupExclusive,
      });
      setGroupOpen(false);
      setGroupTitle('');
      setNotice(`Created event group "${groupTitle.trim()}".`);
      await load();
      onDataChanged();
    } catch (err) {
      setGroupError(formatApiError(err));
    } finally {
      setGroupBusy(false);
    }
  }

  const fixtureTemplates = templates.filter((t) => t.event_kind === 'fixture');
  const activeTemplate = templates.find((t) => t.template_key === chosenTemplate);
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const rangeStart = total === 0 ? 0 : page * pageSize + 1;
  const rangeEnd = Math.min(total, (page + 1) * pageSize);
  const hasFilters = Boolean(q || kind || category || competition || sourceKey || status || eligibility || matchweek);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[18px] font-semibold text-[var(--cc-ink)]">Event Catalogue</h2>
          <p className="text-[12px] text-[var(--cc-muted)] mt-0.5">
            Manage imported sports fixtures (NBA, Rwanda Premier League) and Kalshi-style event groups. Select games or filter below to draft or auto-create markets explicitly.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {canMutate && total > 0 && kind !== 'group' && (
            <button
              type="button"
              onClick={() => openBatchModal('filtered', 'auto')}
              className="cc-btn-primary h-8 px-3 text-[12px] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Zap className="w-3.5 h-3.5" />
              Auto-create filtered
            </button>
          )}
          {canMutate && (
            <button
              type="button"
              onClick={() => setGroupOpen(true)}
              className="cc-btn-secondary h-8 px-3 text-[12px] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New group event
            </button>
          )}
          <button
            type="button"
            onClick={() => void load()}
            className="cc-btn-secondary h-8 px-3 text-[12px] inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Compact interactive summary strip */}
      {summary && (
        <div className="cc-card px-4 py-3 grid grid-cols-2 sm:grid-cols-5 gap-4 text-[12px]">
          <button
            type="button"
            onClick={() => resetFilterAndPage(() => { setKind(''); setEligibility(''); })}
            className="text-left hover:opacity-80 cursor-pointer"
          >
            <div className="text-[11px] text-[var(--cc-subtle)]">Total events</div>
            <div className="text-[16px] font-semibold cc-mono tabular-nums text-[var(--cc-ink)] mt-0.5">
              {summary.total}
            </div>
          </button>
          <button
            type="button"
            onClick={() => resetFilterAndPage(() => { setKind('fixture'); setEligibility('ready'); })}
            className="text-left hover:opacity-80 cursor-pointer"
          >
            <div className="text-[11px] text-[var(--cc-subtle)]">Ready for markets</div>
            <div className="text-[16px] font-semibold cc-mono tabular-nums text-[var(--cc-nominal)] mt-0.5">
              {summary.ready}
            </div>
          </button>
          <button
            type="button"
            onClick={() => resetFilterAndPage(() => { setKind('fixture'); setEligibility('has_markets'); })}
            className="text-left hover:opacity-80 cursor-pointer"
          >
            <div className="text-[11px] text-[var(--cc-subtle)]">Markets linked</div>
            <div className="text-[16px] font-semibold cc-mono tabular-nums text-[var(--cc-info)] mt-0.5">
              {summary.has_markets}
            </div>
          </button>
          <button
            type="button"
            onClick={() => resetFilterAndPage(() => { setKind('fixture'); setEligibility('missing_schedule'); })}
            className="text-left hover:opacity-80 cursor-pointer"
          >
            <div className="text-[11px] text-[var(--cc-subtle)]">Missing schedule</div>
            <div className="text-[16px] font-semibold cc-mono tabular-nums text-[var(--cc-warning)] mt-0.5">
              {summary.missing_schedule}
            </div>
          </button>
          <button
            type="button"
            onClick={() => resetFilterAndPage(() => { setKind('group'); setEligibility(''); })}
            className="text-left hover:opacity-80 cursor-pointer"
          >
            <div className="text-[11px] text-[var(--cc-subtle)]">Event groups</div>
            <div className="text-[16px] font-semibold cc-mono tabular-nums text-[var(--cc-ink)] mt-0.5">
              {summary.groups}
            </div>
          </button>
        </div>
      )}

      {notice && (
        <StatusBanner tone="ok">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>{notice}</span>
            {noticeHasDrafts && (
              <button
                type="button"
                onClick={() => onNavigate('/control/markets?status=draft')}
                className="font-semibold underline hover:opacity-80 whitespace-nowrap cursor-pointer"
              >
                Review &amp; publish drafts →
              </button>
            )}
          </div>
        </StatusBanner>
      )}
      {error && <StatusBanner tone="error">{error}</StatusBanner>}

      {/* Filters toolbar */}
      <div className="cc-card p-3 flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-[var(--cc-subtle)] absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={q}
            onChange={(e) => resetFilterAndPage(() => setQ(e.target.value))}
            placeholder="Search team, event, ID (e.g. rpl:388), matchweek…"
            className="cc-input w-full h-8 pl-8 pr-2.5 text-[12px]"
          />
        </div>
        <select
          value={kind}
          onChange={(e) => resetFilterAndPage(() => setKind(e.target.value as '' | 'fixture' | 'group'))}
          className="cc-input h-8 px-2.5 text-[12px]"
        >
          <option value="">All types</option>
          <option value="fixture">Fixtures</option>
          <option value="group">Groups</option>
        </select>
        <select
          value={sourceKey}
          onChange={(e) => resetFilterAndPage(() => setSourceKey(e.target.value))}
          className="cc-input h-8 px-2.5 text-[12px]"
        >
          <option value="">All sources</option>
          {sourcesList.map((s) => (
            <option key={s} value={s}>
              {formatSourceName(s)}
            </option>
          ))}
        </select>
        <select
          value={competition}
          onChange={(e) => resetFilterAndPage(() => setCompetition(e.target.value))}
          className="cc-input h-8 px-2.5 text-[12px]"
        >
          <option value="">All competitions</option>
          {competitions.map((comp) => (
            <option key={comp} value={comp}>
              {comp}
            </option>
          ))}
        </select>
        {matchweeks.length > 0 && (
          <select
            value={matchweek}
            onChange={(e) => resetFilterAndPage(() => setMatchweek(e.target.value))}
            className="cc-input h-8 px-2.5 text-[12px]"
          >
            <option value="">All matchweeks</option>
            {matchweeks.map((mw) => (
              <option key={mw} value={String(mw)}>
                MW {mw}
              </option>
            ))}
          </select>
        )}
        <select
          value={eligibility}
          onChange={(e) => resetFilterAndPage(() => setEligibility(e.target.value))}
          className="cc-input h-8 px-2.5 text-[12px]"
        >
          <option value="">All eligibility</option>
          <option value="ready">Ready for markets</option>
          <option value="has_markets">Markets linked</option>
          <option value="missing_schedule">Missing schedule</option>
          <option value="finished">Finished</option>
        </select>
        <select
          value={status}
          onChange={(e) => resetFilterAndPage(() => setStatus(e.target.value))}
          className="cc-input h-8 px-2.5 text-[12px]"
        >
          <option value="">All statuses</option>
          <option value="upcoming">Upcoming</option>
          <option value="live">Live</option>
          <option value="finished">Finished</option>
          <option value="postponed">Postponed</option>
          <option value="grouped">Grouped</option>
        </select>
        <select
          aria-label="Event sort order"
          value={sort}
          onChange={(e) => resetFilterAndPage(() => setSort(e.target.value))}
          className="cc-input h-8 px-2.5 text-[12px]"
        >
          <option value="actionable">Actionable first</option>
          <option value="schedule_asc">Schedule: soonest</option>
          <option value="schedule_desc">Schedule: latest</option>
          <option value="newest">Recently updated</option>
          <option value="status">Eligibility</option>
          <option value="title">Title A–Z</option>
        </select>
        {hasFilters && (
          <button
            type="button"
            onClick={() =>
              resetFilterAndPage(() => {
                setQ('');
                setKind('');
                setCategory('');
                setCompetition('');
                setSourceKey('');
                setStatus('');
                setEligibility('');
                setMatchweek('');
              })
            }
            className="text-[12px] text-[var(--cc-muted)] hover:text-[var(--cc-ink)] px-2 whitespace-nowrap cursor-pointer"
          >
            Clear filters
          </button>
        )}
      </div>

      {/* Contextual selection / bulk bar */}
      {canMutate && (selectedIds.size > 0 || selectAllFiltered) && (
        <div className="cc-card px-4 py-2.5 bg-[var(--cc-surface-subtle)] flex flex-wrap items-center justify-between gap-3 text-[12px]">
          <div className="flex flex-wrap items-center gap-2 text-[var(--cc-ink)]">
            <span className="font-semibold cc-mono tabular-nums">
              {selectAllFiltered ? total : selectedIds.size}
            </span>
            <span>fixture(s) selected</span>
            {!selectAllFiltered && allPageSelected && total > pageFixtures.length && (
              <button
                type="button"
                onClick={() => setSelectAllFiltered(true)}
                className="text-[var(--cc-accent)] hover:underline font-medium cursor-pointer"
              >
                Select all {total} matching filters
              </button>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openBatchModal(selectAllFiltered ? 'filtered' : 'selected', 'auto')}
              className="cc-btn-primary h-7 px-3 text-[11px] inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
            >
              <Zap className="w-3 h-3" />
              Auto-create markets
            </button>
            <button
              type="button"
              onClick={() => openBatchModal(selectAllFiltered ? 'filtered' : 'selected', 'draft')}
              className="cc-btn-secondary h-7 px-3 text-[11px] whitespace-nowrap cursor-pointer"
            >
              Create draft markets
            </button>
            <button
              type="button"
              onClick={clearSelection}
              className="text-[11px] text-[var(--cc-muted)] hover:text-[var(--cc-ink)] px-2 cursor-pointer"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      <div className="cc-card overflow-hidden">
        <div className="px-4 py-2.5 border-b border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] flex flex-wrap items-center justify-between gap-2 text-[12px]">
          <span className="text-[var(--cc-muted)] tabular-nums">
            Showing{' '}
            <span className="cc-mono font-semibold text-[var(--cc-ink)]">
              {total === 0 ? 0 : `${rangeStart}–${rangeEnd}`}
            </span>{' '}
            of <span className="cc-mono font-semibold text-[var(--cc-ink)]">{total}</span> events
          </span>
          <div className="flex items-center gap-2 text-[11px] text-[var(--cc-muted)]">
            <label htmlFor="events-page-size">Rows per page</label>
            <select
              id="events-page-size"
              value={pageSize}
              onChange={(e) => resetFilterAndPage(() => setPageSize(Number(e.target.value)))}
              className="cc-input h-7 px-2 text-[11px] cc-mono"
            >
              {[10, 25, 50, 100].map((sz) => (
                <option key={sz} value={sz}>
                  {sz}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="cc-table-head text-[11px] font-semibold">
                <th className="pl-3 pr-1.5 py-2.5 w-8">
                  <input
                    type="checkbox"
                    aria-label="Select all fixtures on this page"
                    checked={allPageSelected}
                    disabled={pageFixtures.length === 0}
                    onChange={toggleSelectPage}
                    className="cursor-pointer"
                  />
                </th>
                <th className="px-2.5 py-2.5">Event / Fixture</th>
                <th className="px-2.5 py-2.5 whitespace-nowrap">Competition &amp; Source</th>
                <th className="px-2.5 py-2.5 whitespace-nowrap">Schedule (CAT)</th>
                <th className="px-2.5 py-2.5 whitespace-nowrap">Status</th>
                <th className="px-2.5 py-2.5 whitespace-nowrap">Linked markets</th>
                <th className="pl-2.5 pr-3 py-2.5 text-right whitespace-nowrap">Action</th>
              </tr>
            </thead>
            <tbody className="cc-table-body text-[12px]">
              {loading && items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-[var(--cc-muted)]">
                    Loading events…
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center">
                    <div className="text-[var(--cc-ink)] font-medium">
                      {hasFilters ? 'No events match your current filters.' : 'No events imported yet.'}
                    </div>
                    <div className="text-[12px] text-[var(--cc-muted)] mt-1">
                      {hasFilters
                        ? 'Try clearing filters or switching competition/status.'
                        : 'Import fixtures from Data Sources (SportScore NBA or Rwanda Premier League) or create a group event.'}
                    </div>
                    {!hasFilters && (
                      <button
                        type="button"
                        onClick={() => onNavigate('/control/sources')}
                        className="cc-btn-secondary h-8 px-3 text-[12px] mt-3 cursor-pointer"
                      >
                        Open Data Sources
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                items.map((ev) => {
                  const isFixture = ev.event_kind === 'fixture';
                  const checked = isFixture && (selectAllFiltered || selectedIds.has(ev.entity_id));
                  const canQuickAuto =
                    isFixture &&
                    canMutate &&
                    !['finished', 'final', 'ft', 'cancelled', 'canceled'].includes(ev.status);
                  const showShortExtId = ev.external_id && !ev.external_id.startsWith('/');
                  const showSecondaryEligibility =
                    Boolean(ev.eligibility_status) &&
                    ev.eligibility_status !== ev.status &&
                    !(ev.status === 'finished' && ev.eligibility_status === 'finished');
                  return (
                    <tr
                      key={`${ev.event_kind}:${ev.entity_id}`}
                      className={`cc-table-row ${checked ? 'bg-[var(--cc-surface-subtle)]' : ''}`}
                    >
                      <td className="pl-3 pr-1.5 py-2.5">
                        {isFixture ? (
                          <input
                            type="checkbox"
                            aria-label={`Select ${ev.title}`}
                            checked={checked}
                            onChange={() => toggleRow(ev.entity_id)}
                            className="cursor-pointer"
                          />
                        ) : (
                          <span className="text-[var(--cc-subtle)]">—</span>
                        )}
                      </td>
                      <td className="px-2.5 py-2.5 max-w-[270px]" title={ev.external_id}>
                        <div className="font-medium text-[var(--cc-ink)] flex items-center gap-1.5">
                          {isFixture ? (
                            <Calendar className="w-3.5 h-3.5 text-[var(--cc-subtle)] shrink-0" />
                          ) : (
                            <Layers className="w-3.5 h-3.5 text-[var(--cc-subtle)] shrink-0" />
                          )}
                          <span className="truncate">{ev.title}</span>
                        </div>
                        <div className="text-[11px] text-[var(--cc-subtle)] mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          {showShortExtId && <span className="cc-mono">{ev.external_id}</span>}
                          {ev.matchweek != null && <span>MW {ev.matchweek}</span>}
                          {ev.season && <span>{ev.season}</span>}
                          {ev.home_score != null && ev.away_score != null && (
                            <span className="cc-mono font-semibold text-[var(--cc-ink)] tabular-nums">
                              {ev.home_score}–{ev.away_score}
                            </span>
                          )}
                          {ev.rescheduled && (
                            <span className="text-[var(--cc-warning)] font-medium">Rescheduled</span>
                          )}
                        </div>
                      </td>
                      <td className="px-2.5 py-2.5">
                        <div className="text-[var(--cc-ink)] whitespace-nowrap">{ev.competition}</div>
                        <div className="text-[11px] text-[var(--cc-subtle)] whitespace-nowrap">
                          {formatSourceName(ev.source_key)}
                        </div>
                      </td>
                      <td className="px-2.5 py-2.5 cc-mono text-[var(--cc-muted)] whitespace-nowrap tabular-nums">
                        {ev.start_time ? formatEpoch(ev.start_time) : '—'}
                      </td>
                      <td className="px-2.5 py-2.5 whitespace-nowrap">
                        <div className={`font-medium ${statusTextTone(ev.status)}`}>
                          {humanizeStatus(ev.status)}
                        </div>
                        {showSecondaryEligibility && (
                          <div className={`text-[11px] ${eligibilityTone(ev.eligibility_status)}`}>
                            {eligibilityLabel(ev.eligibility_status)}
                          </div>
                        )}
                      </td>
                      <td className="px-2.5 py-2.5">
                        {ev.linked_markets.length === 0 ? (
                          <span className="text-[var(--cc-subtle)]">None</span>
                        ) : (
                          <div className="flex flex-wrap gap-x-2 gap-y-1">
                            {ev.linked_markets.slice(0, 3).map((m) => (
                              <button
                                key={m.id}
                                type="button"
                                onClick={() => onNavigate(`/control/markets/${m.id}`)}
                                className="inline-flex items-center gap-1 cc-mono text-[11px] hover:underline cursor-pointer tabular-nums whitespace-nowrap"
                              >
                                <span className="text-[var(--cc-info)]">#{m.id}</span>
                                <span className={`font-sans text-[10px] font-semibold ${statusTextTone(m.status)}`}>
                                  {humanizeStatus(m.status)}
                                </span>
                              </button>
                            ))}
                            {ev.linked_markets.length > 3 && (
                              <span className="text-[11px] text-[var(--cc-subtle)] whitespace-nowrap">
                                +{ev.linked_markets.length - 3} more
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="pl-2.5 pr-3 py-2.5 text-right whitespace-nowrap">
                        {isFixture ? (
                          canMutate ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => openCreateModal(ev, canQuickAuto ? 'auto' : 'draft')}
                                className={
                                  canQuickAuto
                                    ? 'cc-btn-secondary h-7 px-2.5 text-[11px] font-semibold text-[var(--cc-primary)] whitespace-nowrap shrink-0 cursor-pointer'
                                    : 'cc-btn-secondary h-7 px-2.5 text-[11px] whitespace-nowrap shrink-0 cursor-pointer'
                                }
                              >
                                {canQuickAuto
                                  ? ev.market_count > 0
                                    ? 'Add markets'
                                    : 'Create markets'
                                  : ev.market_count > 0
                                    ? 'Add drafts'
                                    : 'Create drafts'}
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  onNavigate(
                                    `/control/markets/new?mode=fixture&kind=fixture&id=${ev.entity_id}&template=${encodeURIComponent(ev.template_key || '')}`
                                  )
                                }
                                className="cc-btn-secondary h-7 px-2 text-[11px] whitespace-nowrap shrink-0 cursor-pointer"
                              >
                                Builder
                              </button>
                            </div>
                          ) : (
                            <span className="text-[var(--cc-subtle)]">Creator only</span>
                          )
                        ) : (
                          <button
                            type="button"
                            onClick={() => onNavigate(`/control/markets/new?mode=event&event_id=${ev.entity_id}`)}
                            className="cc-btn-secondary h-7 px-2.5 text-[11px] whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            Add market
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

        {/* Real pagination footer */}
        <div className="px-4 py-2.5 border-t border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] flex flex-wrap items-center justify-between gap-2 text-[12px]">
          <span className="text-[var(--cc-muted)] tabular-nums">
            Page <span className="cc-mono font-semibold text-[var(--cc-ink)]">{page + 1}</span> of{' '}
            <span className="cc-mono font-semibold text-[var(--cc-ink)]">{totalPages}</span>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page === 0 || loading}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="cc-btn-secondary h-7 px-2.5 text-[12px] inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              Previous
            </button>
            <button
              type="button"
              disabled={page + 1 >= totalPages || loading}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              className="cc-btn-secondary h-7 px-2.5 text-[12px] inline-flex items-center gap-1 disabled:opacity-40 cursor-pointer"
            >
              Next
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Single fixture create modal */}
      <ModalShell
        open={Boolean(selectedEvent)}
        title={
          selectedEvent
            ? `${creationMode === 'auto' ? 'Auto-create markets' : 'Create draft market(s)'} — ${selectedEvent.title}`
            : ''
        }
        onClose={() => setSelectedEvent(null)}
        maxWidthClass="max-w-[560px]"
      >
        {selectedEvent && (
          <form onSubmit={submitCreateSingle} className="space-y-4 text-[12px]">
            {createError && <StatusBanner tone="error">{createError}</StatusBanner>}
            <div className="p-3 rounded-[4px] border border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] space-y-1">
              <div className="font-medium text-[var(--cc-ink)]">{selectedEvent.competition}</div>
              <div className="text-[11px] text-[var(--cc-muted)]">
                Fixture ID: <span className="cc-mono">{selectedEvent.external_id}</span>
                {selectedEvent.matchweek != null ? ` · Matchweek ${selectedEvent.matchweek}` : ''}
                {selectedEvent.start_time ? ` · ${formatEpoch(selectedEvent.start_time)}` : ''}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--cc-subtle)] mb-1.5">
                Creation mode
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCreationMode('auto')}
                  className={`p-2.5 text-left rounded-[4px] border text-[12px] cursor-pointer ${
                    creationMode === 'auto'
                      ? 'border-[var(--cc-accent)] bg-[var(--cc-surface-subtle)] text-[var(--cc-ink)]'
                      : 'border-[var(--cc-border)] text-[var(--cc-muted)]'
                  }`}
                >
                  <div className="font-semibold">Auto-create &amp; open</div>
                  <div className="text-[11px] text-[var(--cc-subtle)] mt-0.5">
                    {mode === 'play'
                      ? 'Creates and opens with default quotes (play mode).'
                      : 'Creates drafts pending live approval.'}
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setCreationMode('draft')}
                  className={`p-2.5 text-left rounded-[4px] border text-[12px] cursor-pointer ${
                    creationMode === 'draft'
                      ? 'border-[var(--cc-accent)] bg-[var(--cc-surface-subtle)] text-[var(--cc-ink)]'
                      : 'border-[var(--cc-border)] text-[var(--cc-muted)]'
                  }`}
                >
                  <div className="font-semibold">Draft only</div>
                  <div className="text-[11px] text-[var(--cc-subtle)] mt-0.5">
                    Review rules &amp; schedule before publishing.
                  </div>
                </button>
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[var(--cc-subtle)] mb-1">
                Market template
              </label>
              <select
                value={chosenTemplate}
                onChange={(e) => setChosenTemplate(e.target.value)}
                className="cc-input w-full h-9 px-2.5 text-[12px]"
              >
                {fixtureTemplates.map((tpl) => (
                  <option key={tpl.template_key} value={tpl.template_key}>
                    {tpl.name} ({tpl.outcome_mode === 'three_way_90m' ? '3 binary markets' : '1 binary market'})
                  </option>
                ))}
              </select>
            </div>

            {activeTemplate && (
              <div className="p-3 rounded-[4px] border border-[var(--cc-border)] space-y-1.5">
                <div className="text-[11px] font-semibold text-[var(--cc-subtle)]">
                  What will be created
                </div>
                {activeTemplate.outcome_mode === 'three_way_90m' ? (
                  <ul className="list-disc pl-4 space-y-0.5 text-[var(--cc-ink)]">
                    <li>{selectedEvent.home_team} to win (90 min)</li>
                    <li>Draw (90 min)</li>
                    <li>{selectedEvent.away_team} to win (90 min)</li>
                  </ul>
                ) : (
                  <div className="text-[var(--cc-ink)]">
                    Who will win: {selectedEvent.away_team} vs {selectedEvent.home_team}?
                  </div>
                )}
                <div className="text-[11px] text-[var(--cc-muted)] pt-1">
                  Official resolution source: {activeTemplate.resolution_source}
                </div>
              </div>
            )}

            <label className="inline-flex items-center gap-2 text-[var(--cc-muted)] cursor-pointer">
              <input
                type="checkbox"
                checked={realMoneyEligible}
                onChange={(e) => setRealMoneyEligible(e.target.checked)}
              />
              Mark eligible for real money (leave unchecked for play-only)
            </label>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--cc-border)]">
              <button
                type="button"
                onClick={() => setSelectedEvent(null)}
                className="cc-btn-secondary h-8 px-3 text-[12px] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creating || !chosenTemplate}
                className="cc-btn-primary h-8 px-3.5 text-[12px] disabled:opacity-60 cursor-pointer"
              >
                {creating
                  ? 'Creating…'
                  : creationMode === 'auto'
                    ? 'Auto-create market(s)'
                    : 'Create draft market(s)'}
              </button>
            </div>
          </form>
        )}
      </ModalShell>

      {/* Batch auto-create / draft modal */}
      <ModalShell
        open={batchOpen}
        title={batchMode === 'auto' ? 'Auto-create markets (batch)' : 'Create draft markets (batch)'}
        onClose={() => setBatchOpen(false)}
        maxWidthClass="max-w-[520px]"
      >
        <form onSubmit={submitBatch} className="space-y-4 text-[12px]">
          {batchError && <StatusBanner tone="error">{batchError}</StatusBanner>}
          <div className="p-3 rounded-[4px] border border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] space-y-1">
            <div className="font-semibold text-[var(--cc-ink)]">
              {batchScope === 'filtered' || selectAllFiltered
                ? `All matching filtered fixtures (${total} total events shown under current filters)`
                : `${selectedIds.size} selected fixture(s)`}
            </div>
            <div className="text-[11px] text-[var(--cc-muted)]">
              Each fixture automatically uses its league template: NBA → 2-way moneyline, Rwanda Premier League → 3-way (Home / Draw / Away, 90 min). Existing outcomes are skipped safely.
            </div>
          </div>

          <div className="space-y-2 text-[var(--cc-muted)]">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={batchRealMoney}
                onChange={(e) => setBatchRealMoney(e.target.checked)}
              />
              Mark created markets eligible for real money
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={batchIncludeFinished}
                onChange={(e) => setBatchIncludeFinished(e.target.checked)}
              />
              Include finished fixtures (creates drafts only)
            </label>
          </div>

          {batchMode === 'auto' && mode === 'play' && (
            <div className="text-[11px] text-[var(--cc-info)]">
              Play mode: upcoming NBA and Rwanda Premier League markets will be created and opened immediately with balanced default quotes.
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--cc-border)]">
            <button
              type="button"
              onClick={() => setBatchOpen(false)}
              className="cc-btn-secondary h-8 px-3 text-[12px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={batchBusy}
              className="cc-btn-primary h-8 px-3.5 text-[12px] disabled:opacity-60 cursor-pointer"
            >
              {batchBusy
                ? 'Processing…'
                : batchMode === 'auto'
                  ? 'Run auto-create'
                  : 'Create drafts'}
            </button>
          </div>
        </form>
      </ModalShell>

      {/* New group event modal */}
      <ModalShell
        open={groupOpen}
        title="New group event"
        onClose={() => setGroupOpen(false)}
        maxWidthClass="max-w-[480px]"
      >
        <form onSubmit={submitNewGroup} className="space-y-3 text-[12px]">
          {groupError && <StatusBanner tone="error">{groupError}</StatusBanner>}
          <div>
            <label className="block text-[11px] font-semibold text-[var(--cc-subtle)] mb-1">
              Title *
            </label>
            <input
              type="text"
              required
              minLength={3}
              value={groupTitle}
              onChange={(e) => setGroupTitle(e.target.value)}
              placeholder="e.g. Kigali Rainfall — January 2027"
              className="cc-input w-full h-9 px-2.5 text-[12px]"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold text-[var(--cc-subtle)] mb-1">
              Category
            </label>
            <select
              value={groupCategory}
              onChange={(e) => setGroupCategory(e.target.value)}
              className="cc-input w-full h-9 px-2.5 text-[12px]"
            >
              {['Weather & farming', 'Economy', 'Finance', 'Sports', 'Culture', 'Companies', 'Tech & business'].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <label className="inline-flex items-center gap-2 text-[var(--cc-muted)] cursor-pointer">
            <input
              type="checkbox"
              checked={groupExclusive}
              onChange={(e) => setGroupExclusive(e.target.checked)}
            />
            Mutually exclusive outcomes (e.g. inflation range buckets)
          </label>
          <div className="flex justify-end gap-2 pt-2 border-t border-[var(--cc-border)]">
            <button
              type="button"
              onClick={() => setGroupOpen(false)}
              className="cc-btn-secondary h-8 px-3 text-[12px] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={groupBusy}
              className="cc-btn-primary h-8 px-3.5 text-[12px] disabled:opacity-60 cursor-pointer"
            >
              {groupBusy ? 'Creating…' : 'Create group'}
            </button>
          </div>
        </form>
      </ModalShell>
    </div>
  );
}

export function MarketTemplatesView({
  api,
  onNavigate,
}: {
  api: ControlApi;
  onNavigate: (path: string) => void;
}) {
  const [templates, setTemplates] = useState<MarketTemplateItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api
      .getMarketTemplates()
      .then((res) => {
        if (active) setTemplates(res.templates);
      })
      .catch((err) => {
        if (active) setError(formatApiError(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [api]);

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[18px] font-semibold text-[var(--cc-ink)]">Market Templates</h2>
        <p className="text-[12px] text-[var(--cc-muted)] mt-0.5">
          Standardized definitions used to turn events and official data releases into consistent, auditable markets.
        </p>
      </div>

      {error && <StatusBanner tone="error">{error}</StatusBanner>}

      {loading ? (
        <div className="cc-card p-8 text-center text-[12px] text-[var(--cc-muted)]">
          Loading market templates…
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
          {templates.map((tpl) => (
            <div key={tpl.template_key} className="cc-card p-4 flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[14px] font-semibold text-[var(--cc-ink)]">{tpl.name}</div>
                    <div className="text-[11px] text-[var(--cc-subtle)] cc-mono mt-0.5">
                      {tpl.template_key} · {tpl.category} ·{' '}
                      {tpl.event_kind === 'fixture' ? 'Sports fixture' : 'Group / numeric release'}
                    </div>
                  </div>
                  <span className="text-[11px] font-medium text-[var(--cc-muted)] whitespace-nowrap">
                    {humanizeStatus(tpl.outcome_mode)}
                  </span>
                </div>
                <p className="text-[12px] text-[var(--cc-muted)]">{tpl.description}</p>
                <div className="p-2.5 rounded-[4px] bg-[var(--cc-surface-subtle)] border border-[var(--cc-border)] text-[11px] space-y-1">
                  <div>
                    <span className="text-[var(--cc-subtle)]">Resolution source: </span>
                    <span className="text-[var(--cc-ink)] font-medium">{tpl.resolution_source}</span>
                  </div>
                  <div>
                    <span className="text-[var(--cc-subtle)]">Title pattern: </span>
                    <span className="cc-mono text-[var(--cc-ink)]">{tpl.title_pattern}</span>
                  </div>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2 border-t border-[var(--cc-border)]">
                <button
                  type="button"
                  onClick={() =>
                    onNavigate(
                      tpl.event_kind === 'fixture'
                        ? '/control/markets/events'
                        : '/control/sources/observations'
                    )
                  }
                  className="cc-btn-secondary h-7 px-2.5 text-[11px] cursor-pointer"
                >
                  {tpl.event_kind === 'fixture' ? 'Use in Event Catalogue' : 'Open Imported data'}
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onNavigate(
                      `/control/markets/new?template=${encodeURIComponent(tpl.template_key)}&category=${encodeURIComponent(tpl.category)}`
                    )
                  }
                  className="cc-btn-primary h-7 px-2.5 text-[11px] cursor-pointer"
                >
                  Use in Builder
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
