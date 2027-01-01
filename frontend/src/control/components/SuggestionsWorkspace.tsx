import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ArrowRight, RefreshCw, Search } from 'lucide-react';
import {
  ControlApi,
  formatApiError,
  type AdminProfile,
  type SuggestionItem,
} from '../controlApi';
import {
  EXCHANGE_CATEGORIES,
  formatEpoch,
  humanizeStatus,
  mapSuggestionCategoryToExchange,
  statusTextTone,
  SUGGESTION_STATUSES,
  SUGGESTION_TRANSITIONS,
} from '../format';
import type { ParsedControlRoute } from '../routes';
import { PageHeader, StatusBanner } from './ui';

interface SuggestionsWorkspaceProps {
  route: ParsedControlRoute;
  api: ControlApi;
  admin: AdminProfile;
  onNavigate: (path: string) => void;
  onDataChanged: () => void;
}

export function SuggestionsWorkspace({
  route,
  api,
  admin,
  onNavigate,
  onDataChanged,
}: SuggestionsWorkspaceProps) {
  const canTriage =
    admin.role === 'owner' ||
    admin.role === 'platform_admin' ||
    admin.role === 'market_creator';

  const [statusFilter, setStatusFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<SuggestionItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selectedId, setSelectedId] = useState<number | null>(() => {
    const id = Number(route.entityId ?? 0);
    return Number.isInteger(id) && id > 0 ? id : null;
  });

  const [noteBody, setNoteBody] = useState('');
  const [noteVisibility, setNoteVisibility] = useState<'internal' | 'public'>('internal');
  const [targetStatus, setTargetStatus] = useState('');
  const [linkedMarketId, setLinkedMarketId] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listSuggestions({
        status: statusFilter || undefined,
        category: categoryFilter || undefined,
        q: appliedSearch.trim() || undefined,
        page,
        page_size: 25,
      });
      setItems(res.items);
      setTotal(res.total);
      setSelectedId((prev) => {
        if (prev && res.items.some((s) => s.id === prev)) return prev;
        return res.items[0]?.id ?? null;
      });
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setLoading(false);
    }
  }, [api, statusFilter, categoryFilter, appliedSearch, page]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const id = Number(route.entityId ?? 0);
    if (Number.isInteger(id) && id > 0) setSelectedId(id);
  }, [route.entityId]);

  const selected = items.find((s) => s.id === selectedId) ?? null;

  useEffect(() => {
    if (!selected) return;
    setTargetStatus(selected.status);
    setLinkedMarketId(selected.published_market_id ? String(selected.published_market_id) : '');
    setNoteBody('');
    setNotice(null);
  }, [selected?.id, selected?.status, selected?.published_market_id]);

  const allowedNext = selected ? SUGGESTION_TRANSITIONS[selected.status] ?? [] : [];

  async function handleUpdate(e: FormEvent) {
    e.preventDefault();
    if (!selected) return;
    setError(null);
    setNotice(null);
    if (targetStatus === 'published' && !linkedMarketId.trim()) {
      setError('Link an existing market ID before marking a suggestion published.');
      return;
    }
    setBusy(true);
    try {
      const updated = await api.updateSuggestion(selected.id, {
        ...(targetStatus && targetStatus !== selected.status ? { status: targetStatus } : {}),
        ...(noteBody.trim() ? { admin_note: noteBody.trim(), note_visibility: noteVisibility } : {}),
        ...(targetStatus === 'published' && linkedMarketId.trim()
          ? { published_market_id: Number(linkedMarketId.trim()) }
          : {}),
      });
      setItems((prev) => prev.map((it) => (it.id === updated.id ? updated : it)));
      setNoteBody('');
      setNotice(`Suggestion #${updated.id} updated.`);
      onDataChanged();
    } catch (err) {
      setError(formatApiError(err));
    } finally {
      setBusy(false);
    }
  }

  function handleConvertToMarket(s: SuggestionItem) {
    const params = new URLSearchParams({
      suggestion_id: String(s.id),
      category: mapSuggestionCategoryToExchange(s.category),
      title: s.question,
      rules: s.determination_criteria || s.description || '',
      source: s.resolution_source || '',
    });
    if (s.target_close_at) {
      params.set('closes_at', String(Math.floor(s.target_close_at)));
    }
    onNavigate(`/control/markets/new?${params.toString()}`);
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Market requests"
        subtitle="Review community market requests submitted from Social, request clarification, or promote to draft listings."
        actions={
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="cc-btn-secondary inline-flex items-center gap-1.5 h-8 px-3 text-[12px] cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        }
      />

      <div className="cc-card p-3 flex flex-wrap items-center gap-2.5">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPage(1);
            setAppliedSearch(searchInput);
          }}
          className="flex items-center gap-1.5 flex-1 min-w-[200px]"
        >
          <div className="relative flex-1">
            <Search className="h-3.5 w-3.5 text-[var(--cc-subtle)] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search question, description, or category…"
              className="cc-input w-full h-8 pl-8 pr-2.5 text-[12px]"
            />
          </div>
          <button type="submit" className="cc-btn-secondary h-8 px-3 text-[12px] cursor-pointer">
            Filter
          </button>
        </form>

        <select
          aria-label="Category filter"
          value={categoryFilter}
          onChange={(e) => {
            setPage(1);
            setCategoryFilter(e.target.value);
          }}
          className="cc-input h-8 px-2.5 text-[12px]"
        >
          <option value="">All categories</option>
          {EXCHANGE_CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>

        <select
          aria-label="Status filter"
          value={statusFilter}
          onChange={(e) => {
            setPage(1);
            setStatusFilter(e.target.value);
          }}
          className="cc-input h-8 px-2.5 text-[12px]"
        >
          <option value="">All statuses</option>
          {SUGGESTION_STATUSES.map((st) => (
            <option key={st} value={st}>
              {humanizeStatus(st)}
            </option>
          ))}
        </select>
      </div>

      {error && <StatusBanner tone="error">{error}</StatusBanner>}
      {notice && <StatusBanner tone="ok">{notice}</StatusBanner>}

      <div className="grid grid-cols-1 lg:grid-cols-[340px_1fr] gap-5 items-start">
        <section className="cc-card overflow-hidden">
          <div className="px-4 py-2.5 cc-card-header bg-[var(--cc-surface-subtle)] flex items-center justify-between text-[11px] font-semibold text-[var(--cc-subtle)] uppercase tracking-[0.04em]">
            <span>Queue ({total})</span>
            <span className="cc-mono">Page {page}</span>
          </div>
          <div className="divide-y divide-[var(--cc-border)] max-h-[620px] overflow-y-auto">
            {items.length === 0 ? (
              <div className="p-6 text-center text-[12px] text-[var(--cc-muted)]">
                {loading ? 'Loading proposals…' : 'No proposals match these filters.'}
              </div>
            ) : (
              items.map((s) => {
                const active = s.id === selected?.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(s.id);
                      onNavigate(`/control/suggestions/${s.id}`);
                    }}
                    className={`w-full px-4 py-3 text-left cursor-pointer cc-transition ${
                      active
                        ? 'bg-[var(--cc-surface-subtle)]'
                        : 'hover:bg-[var(--cc-surface-hover)]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="cc-mono text-[var(--cc-subtle)]">
                        #{s.id} · {s.category}
                      </span>
                      <span className={`cc-mono font-semibold ${statusTextTone(s.status)}`}>
                        {humanizeStatus(s.status)}
                      </span>
                    </div>
                    <div className="mt-1 text-[13px] font-medium text-[var(--cc-ink)] line-clamp-2">
                      {s.question}
                    </div>
                    <div className="mt-1 text-[11px] text-[var(--cc-muted)]">
                      {s.author_name || `Trader #${s.user_id}`} · {s.interest_count} interested
                    </div>
                  </button>
                );
              })
            )}
          </div>
          {total > 25 && (
            <div className="px-3 py-2 border-t border-[var(--cc-border)] bg-[var(--cc-surface-subtle)] flex items-center justify-between text-[11px]">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="cc-btn-secondary px-2 py-1 disabled:opacity-50 cursor-pointer"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={page * 25 >= total}
                onClick={() => setPage((p) => p + 1)}
                className="cc-btn-secondary px-2 py-1 disabled:opacity-50 cursor-pointer"
              >
                Next
              </button>
            </div>
          )}
        </section>

        <section className="cc-card p-5 space-y-5">
          {!selected ? (
            <div className="py-12 text-center text-[13px] text-[var(--cc-muted)]">
              Select a proposal from the queue to review criteria and triage status.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--cc-border)] pb-4">
                <div className="min-w-0 max-w-[680px]">
                  <div className="text-[11px] cc-mono text-[var(--cc-subtle)] flex flex-wrap gap-2">
                    <span>Proposal #{selected.id}</span>
                    <span>·</span>
                    <span>{selected.category}</span>
                    <span>·</span>
                    <span className={`font-semibold ${statusTextTone(selected.status)}`}>
                      {humanizeStatus(selected.status)}
                    </span>
                  </div>
                  <h2 className="mt-1.5 text-[18px] font-bold text-[var(--cc-ink)]">
                    {selected.question}
                  </h2>
                  <div className="mt-1 text-[12px] text-[var(--cc-muted)]">
                    Submitted by{' '}
                    <span className="text-[var(--cc-ink)] font-medium">{selected.author_name}</span> on{' '}
                    <span className="cc-mono">{formatEpoch(selected.created)}</span> ·{' '}
                    <span className="cc-mono">{selected.interest_count}</span> trader interest(s)
                  </div>
                </div>

                {canTriage && (
                  <button
                    type="button"
                    onClick={() => handleConvertToMarket(selected)}
                    className="cc-btn-secondary inline-flex items-center gap-1.5 h-8 px-3 text-[12px] cursor-pointer shrink-0"
                  >
                    Convert to market draft
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[13px]">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
                    Description
                  </div>
                  <p className="mt-1 text-[var(--cc-ink)] whitespace-pre-wrap">
                    {selected.description || '—'}
                  </p>
                </div>
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
                    Proposed determination criteria
                  </div>
                  <p className="mt-1 text-[var(--cc-ink)] whitespace-pre-wrap">
                    {selected.determination_criteria || '—'}
                  </p>
                </div>
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
                    Resolution source
                  </div>
                  <p className="mt-1 cc-mono text-[12px] text-[var(--cc-ink)] break-all">
                    {selected.resolution_source ? (
                      /^https?:\/\//i.test(selected.resolution_source.trim()) ? (
                        <a
                          href={selected.resolution_source.trim()}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-[var(--cc-nominal)] underline"
                        >
                          {selected.resolution_source.trim()}
                        </a>
                      ) : (
                        selected.resolution_source
                      )
                    ) : (
                      '—'
                    )}
                  </p>
                </div>
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)]">
                    Target close
                  </div>
                  <p className="mt-1 cc-mono text-[12px] text-[var(--cc-ink)]">
                    {formatEpoch(selected.target_close_at)}
                  </p>
                </div>
              </div>

              {selected.clarification_response && (
                <div className="cc-card-subtle p-3 text-[12px]">
                  <div className="font-semibold text-[var(--cc-ink)]">
                    Submitter clarification response
                  </div>
                  <p className="mt-1 text-[var(--cc-muted)]">{selected.clarification_response}</p>
                </div>
              )}

              {selected.published_market_id && (
                <div className="text-[12px] text-[var(--cc-nominal)]">
                  Linked published market:{' '}
                  <button
                    type="button"
                    onClick={() => onNavigate(`/control/markets/${selected.published_market_id}`)}
                    className="cc-mono font-semibold underline cursor-pointer"
                  >
                    #{selected.published_market_id}
                  </button>
                </div>
              )}

              {canTriage && (
                <form onSubmit={handleUpdate} className="pt-4 border-t border-[var(--cc-border)] space-y-3">
                  <div className="text-[13px] font-semibold text-[var(--cc-ink)]">
                    Triage & review note
                  </div>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)] mb-1">
                        Status
                      </label>
                      <select
                        value={targetStatus}
                        onChange={(e) => setTargetStatus(e.target.value)}
                        className="cc-input w-full h-9 px-2.5 text-[12px]"
                      >
                        <option value={selected.status}>
                          {humanizeStatus(selected.status)} (current)
                        </option>
                        {allowedNext.map((st) => (
                          <option key={st} value={st}>
                            {humanizeStatus(st)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)] mb-1">
                        Note visibility
                      </label>
                      <select
                        value={noteVisibility}
                        onChange={(e) => setNoteVisibility(e.target.value as 'internal' | 'public')}
                        className="cc-input w-full h-9 px-2.5 text-[12px]"
                      >
                        <option value="internal">Internal (operators only)</option>
                        <option value="public">Public (visible to submitter)</option>
                      </select>
                    </div>
                    {targetStatus === 'published' && (
                      <div>
                        <label className="block text-[11px] font-semibold uppercase tracking-[0.04em] text-[var(--cc-subtle)] mb-1">
                          Linked market ID *
                        </label>
                        <input
                          type="number"
                          min={1}
                          required
                          value={linkedMarketId}
                          onChange={(e) => setLinkedMarketId(e.target.value)}
                          className="cc-input w-full h-9 px-3 cc-mono text-[12px]"
                        />
                      </div>
                    )}
                  </div>
                  <textarea
                    rows={3}
                    value={noteBody}
                    onChange={(e) => setNoteBody(e.target.value)}
                    placeholder="Optional review note or clarification request…"
                    className="cc-input w-full p-2.5 text-[12px]"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="cc-btn-primary h-8 px-3.5 text-[12px] disabled:opacity-60 cursor-pointer"
                  >
                    {busy ? 'Saving…' : 'Save triage update'}
                  </button>
                </form>
              )}

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 pt-4 border-t border-[var(--cc-border)]">
                <div>
                  <h3 className="text-[12px] font-semibold text-[var(--cc-ink)] mb-2">
                    Notes ({selected.notes.length})
                  </h3>
                  {selected.notes.length === 0 ? (
                    <p className="text-[12px] text-[var(--cc-muted)]">No notes recorded yet.</p>
                  ) : (
                    <div className="space-y-2">
                      {selected.notes.map((n) => (
                        <div key={n.id} className="cc-card-subtle p-2.5 text-[12px]">
                          <div className="cc-mono text-[11px] text-[var(--cc-subtle)]">
                            {n.visibility === 'public' ? 'Public' : 'Internal'} · {n.author_name ?? 'Operator'} ·{' '}
                            {formatEpoch(n.created)}
                          </div>
                          <div className="mt-1 text-[var(--cc-ink)]">{n.body}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="text-[12px] font-semibold text-[var(--cc-ink)] mb-2">
                    Status history ({selected.history.length})
                  </h3>
                  {selected.history.length === 0 ? (
                    <p className="text-[12px] text-[var(--cc-muted)]">No transitions recorded.</p>
                  ) : (
                    <div className="space-y-2">
                      {selected.history.map((h) => (
                        <div key={h.id} className="text-[12px] border-l border-[var(--cc-border-strong)] pl-3">
                          <div className="cc-mono text-[11px] text-[var(--cc-subtle)]">
                            {formatEpoch(h.created)}
                          </div>
                          <div className="font-medium text-[var(--cc-ink)]">
                            {h.from_status ? humanizeStatus(h.from_status) : 'Initial'} →{' '}
                            {humanizeStatus(h.to_status)}
                          </div>
                          {h.note && <div className="text-[var(--cc-muted)]">{h.note}</div>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
