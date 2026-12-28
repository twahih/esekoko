import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Search, Shield } from 'lucide-react';
import {
  addAdminReviewNote,
  convertSuggestionToMarket,
  getInterestCount,
  SUGGESTION_CATEGORIES,
  transitionSuggestionStatus,
} from '../suggestions';
import { formatKigaliDate, formatKigaliTime, translate, type Locale } from '../i18n';
import type {
  Category,
  ExchangeState,
  Market,
  SuggestionCategory,
  SuggestionStatus,
} from '../types';

interface AdminSuggestionsViewProps {
  state: ExchangeState;
  locale: Locale;
  onStateChange: (next: ExchangeState) => void;
  onNotify: (msg: string) => void;
  onOpenMarket: (market: Market) => void;
  onSwitchToAdmin: () => void;
  onOpenOpsAdmin?: () => void;
}

const ALL_STATUSES: SuggestionStatus[] = [
  'submitted',
  'under_review',
  'needs_clarification',
  'approved',
  'rejected',
  'listed',
  'withdrawn',
];

const MARKET_CATEGORIES: Category[] = [
  'Economy',
  'Sports',
  'Weather & farming',
  'Finance',
  'Companies',
];

export const AdminSuggestionsView: React.FC<AdminSuggestionsViewProps> = ({
  state,
  locale,
  onStateChange,
  onNotify,
  onOpenMarket,
  onSwitchToAdmin,
  onOpenOpsAdmin,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | SuggestionStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<'All' | SuggestionCategory>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(
    state.suggestions[0]?.id ?? null
  );
  const [actionReason, setActionReason] = useState('');
  const [internalNote, setInternalNote] = useState('');

  // Market conversion draft fields
  const [convertCategory, setConvertCategory] = useState<Category>('Economy');
  const [convertSource, setConvertSource] = useState('');
  const [convertCloseDate, setConvertCloseDate] = useState('2027-12-31');
  const [convertPrice, setConvertPrice] = useState(50);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return state.suggestions
      .filter((s) => {
        const matchStatus = statusFilter === 'all' || s.status === statusFilter;
        const matchCat = categoryFilter === 'All' || s.category === categoryFilter;
        const matchQ =
          !q ||
          s.question.toLowerCase().includes(q) ||
          s.submitterName.toLowerCase().includes(q) ||
          s.description.toLowerCase().includes(q);
        return matchStatus && matchCat && matchQ;
      })
      .sort((a, b) => getInterestCount(state, b.id) - getInterestCount(state, a.id));
  }, [state, statusFilter, categoryFilter, searchQuery]);

  const mapSuggestionCategory = (cat: SuggestionCategory): Category => {
    const match = MARKET_CATEGORIES.find((m) => m.toLowerCase() === cat.toLowerCase());
    return match ?? 'Economy';
  };

  const selected = useMemo(() => {
    if (selectedId) {
      const found = state.suggestions.find((s) => s.id === selectedId);
      if (found) return found;
    }
    return filtered[0] ?? null;
  }, [state.suggestions, selectedId, filtered]);

  if (!state.user.signedIn || !state.user.isAdmin) {
    return (
      <div className="mx-auto max-w-lg rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-8 text-center">
        <Shield className="mx-auto h-7 w-7 text-[var(--muted)]" />
        <h1 className="heading-tight mt-3 text-xl text-[var(--text)]">
          {translate(locale, 'sug.adminRequiredTitle')}
        </h1>
        <p className="mt-1.5 text-sm text-[var(--muted)]">
          {translate(locale, 'sug.adminRequiredBody')}
        </p>
        <button
          type="button"
          onClick={onSwitchToAdmin}
          className="mt-5 h-10 rounded-[8px] bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)] hover:bg-[var(--primary-hover)]"
        >
          {translate(locale, 'sug.switchAdminBtn')}
        </button>
      </div>
    );
  }

  const handleTransition = (toStatus: SuggestionStatus) => {
    if (!selected) return;
    const res = transitionSuggestionStatus(state, selected.id, toStatus, actionReason);
    if (!res.ok) {
      onNotify(res.error ?? translate(locale, 'state.error'));
      return;
    }
    onStateChange(res.state);
    setActionReason('');
    onNotify(`Suggestion moved to ${translate(locale, `sug.status.${toStatus}` as never)}.`);
  };

  const handleAddNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const res = addAdminReviewNote(state, selected.id, internalNote);
    if (!res.ok) {
      onNotify(res.error ?? 'Could not save note.');
      return;
    }
    onStateChange(res.state);
    setInternalNote('');
    onNotify('Internal review note recorded.');
  };

  const handleConvert = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const res = convertSuggestionToMarket(state, selected.id, {
      marketCategory: convertCategory,
      source: convertSource || selected.resolutionSource || '',
      closesDate: convertCloseDate || selected.closingDate || '2027-12-31',
      initialYesPrice: convertPrice,
    });
    if (!res.ok) {
      onNotify(res.error ?? 'Could not convert suggestion.');
      return;
    }
    onStateChange(res.state);
    onNotify('Approved suggestion converted into a live tradable market.');
  };

  const statusText = (st: SuggestionStatus) =>
    translate(locale, `sug.status.${st}` as never);

  const selectedHistory = selected
    ? state.suggestionHistory
        .filter((h) => h.suggestionId === selected.id)
        .sort((a, b) => b.createdAt - a.createdAt)
    : [];
  const selectedNotes = selected
    ? state.suggestionNotes
        .filter((n) => n.suggestionId === selected.id)
        .sort((a, b) => b.createdAt - a.createdAt)
    : [];

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-5 pb-24 lg:pb-12"
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="heading-tight text-2xl text-[var(--text)] sm:text-[30px]">
            {translate(locale, 'sug.adminTitle')}
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {filtered.length} of {state.suggestions.length} proposals · Approval authorises market creation; it does not auto-publish.
          </p>
        </div>

        {onOpenOpsAdmin && (
          <div className="inline-flex shrink-0 rounded-[8px] border border-[var(--line)] bg-[var(--field)] p-0.5">
            <button
              type="button"
              onClick={onOpenOpsAdmin}
              className="h-8 rounded-[6px] px-3 text-xs font-bold text-[var(--muted)] transition-colors hover:text-[var(--text)] whitespace-nowrap"
            >
              Exchange Ops
            </button>
            <button
              type="button"
              className="h-8 rounded-[6px] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] shadow-xs whitespace-nowrap"
            >
              Suggestion Queue
            </button>
          </div>
        )}
      </div>

      {/* Filter bar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--line)] pb-4">
        <div className="relative min-w-[200px] max-w-[360px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search question, submitter, or rationale..."
            className="h-9 w-full rounded-[8px] bg-[var(--field)] pl-9 pr-3 text-xs text-[var(--text)] focus:outline-none"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | SuggestionStatus)}
          className="h-9 shrink-0 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)]"
        >
          <option value="all">All statuses</option>
          {ALL_STATUSES.map((st) => (
            <option key={st} value={st}>
              {statusText(st)}
            </option>
          ))}
        </select>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as 'All' | SuggestionCategory)}
          className="h-9 shrink-0 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)]"
        >
          <option value="All">{translate(locale, 'category.all')}</option>
          {SUGGESTION_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-6 py-12 text-center text-sm text-[var(--muted)]">
          No community suggestions match the selected filters. Submit a proposal from Suggest a Market to test the admin review queue.
        </div>
      ) : (
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
          {/* Queue list */}
          <div className="min-w-0 divide-y divide-[var(--line)] overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
            {filtered.map((s) => {
              const active = selected?.id === s.id;
              const count = getInterestCount(state, s.id);
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    setSelectedId(s.id);
                    setConvertCategory(mapSuggestionCategory(s.category));
                    setConvertSource(s.resolutionSource ?? '');
                    setConvertCloseDate(s.closingDate ?? '2027-12-31');
                    setConvertPrice(50);
                    setActionReason('');
                  }}
                  className={`block w-full px-4 py-3.5 text-left transition-colors ${
                    active ? 'bg-[var(--field)]' : 'hover:bg-[var(--field)]/50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
                    <span className="font-bold text-[var(--text)]">{statusText(s.status)}</span>
                    <span>{count} interested</span>
                  </div>
                  <div className="mt-1 text-sm font-bold leading-snug text-[var(--text)]">
                    {s.question}
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--muted)]">
                    {s.category} · {s.submitterName}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Detail reviewer panel */}
          {selected && (
            <div className="space-y-5 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
              <div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
                  <span className="font-bold text-[var(--text)]">{selected.category}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-bold text-[var(--primary)]">
                    {statusText(selected.status)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{getInterestCount(state, selected.id)} interested</span>
                </div>
                <h2 className="heading-tight mt-1.5 text-xl text-[var(--text)]">
                  {selected.question}
                </h2>
                <div className="mt-1 text-xs text-[var(--muted)]">
                  Submitted by <strong className="text-[var(--text)]">{selected.submitterName}</strong> ·{' '}
                  {formatKigaliDate(selected.createdAt, locale)}
                </div>
              </div>

              <div className="space-y-3 border-t border-[var(--line)] pt-4 text-sm">
                <div>
                  <div className="text-xs font-bold text-[var(--muted)]">Description & rationale</div>
                  <p className="mt-0.5 text-[var(--text)]">{selected.description}</p>
                </div>
                <div>
                  <div className="text-xs font-bold text-[var(--muted)]">
                    Objective determination criteria
                  </div>
                  <p className="mt-0.5 text-[var(--text)]">{selected.determinationCriteria}</p>
                </div>
                <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                  <div className="min-w-0">
                    <div className="font-bold text-[var(--muted)]">Resolution source</div>
                    <div className="mt-0.5 break-words text-[var(--text)]">
                      {selected.resolutionSource || 'Not specified'}
                    </div>
                  </div>
                  <div className="min-w-0">
                    <div className="font-bold text-[var(--muted)]">Proposed close date</div>
                    <div className="mt-0.5 tabular-nums text-[var(--text)]">
                      {selected.closingDate || 'Not specified'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Admin decision actions */}
              {selected.status !== 'rejected' &&
                selected.status !== 'withdrawn' &&
                selected.status !== 'listed' && (
                  <div className="space-y-3 border-t border-[var(--line)] pt-4">
                    <label htmlFor="admin-reason" className="text-xs font-bold text-[var(--muted)]">
                      Clarification prompt or rejection reason (required for reject / clarify)
                    </label>
                    <textarea
                      id="admin-reason"
                      rows={2}
                      value={actionReason}
                      onChange={(e) => setActionReason(e.target.value)}
                      placeholder="Explain why the proposal needs changes or cannot be accepted..."
                      className="w-full resize-none rounded-[8px] border border-[var(--line)] bg-[var(--field)] p-2.5 text-xs text-[var(--text)] focus:outline-none"
                    />
                    <div className="flex flex-wrap gap-2">
                      {selected.status === 'submitted' && (
                        <button
                          type="button"
                          onClick={() => handleTransition('under_review')}
                          className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
                        >
                          Move to review
                        </button>
                      )}
                      {selected.status !== 'approved' && (
                        <button
                          type="button"
                          onClick={() => handleTransition('needs_clarification')}
                          className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
                        >
                          Request clarification
                        </button>
                      )}
                      {selected.status !== 'approved' && (
                        <button
                          type="button"
                          onClick={() => handleTransition('approved')}
                          className="h-9 rounded-[8px] bg-[var(--primary)] px-3 text-xs font-bold text-[var(--on-primary)] hover:bg-[var(--primary-hover)]"
                        >
                          Approve
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleTransition('rejected')}
                        className="h-9 rounded-[8px] bg-[var(--no-bg)] px-3 text-xs font-bold text-[var(--no)] hover:bg-[var(--no-bg-hover)]"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                )}

              {/* Convert Approved -> Listed Market workflow */}
              {selected.status === 'approved' && (
                <form
                  onSubmit={handleConvert}
                  className="space-y-3 rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] p-4"
                >
                  <div className="text-xs font-extrabold text-[var(--text)]">
                    Create tradable market from approved suggestion
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <div>
                      <label className="text-[11px] font-bold text-[var(--muted)]">
                        Exchange category
                      </label>
                      <select
                        value={convertCategory}
                        onChange={(e) => setConvertCategory(e.target.value as Category)}
                        className="mt-1 h-9 w-full rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-2 text-xs text-[var(--text)]"
                      >
                        {MARKET_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-[var(--muted)]">
                        Initial Yes price (%)
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={90}
                        value={convertPrice}
                        onChange={(e) => setConvertPrice(Number(e.target.value))}
                        className="mt-1 h-9 w-full rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-2 text-xs text-[var(--text)]"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-[var(--muted)]">
                        Official source
                      </label>
                      <input
                        type="text"
                        value={convertSource || selected.resolutionSource || ''}
                        onChange={(e) => setConvertSource(e.target.value)}
                        placeholder="Official publication"
                        className="mt-1 h-9 w-full rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-2 text-xs text-[var(--text)]"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-[var(--muted)]">
                        Closing date
                      </label>
                      <input
                        type="date"
                        value={convertCloseDate}
                        onChange={(e) => setConvertCloseDate(e.target.value)}
                        className="mt-1 h-9 w-full rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-2 text-xs text-[var(--text)]"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    className="h-10 w-full rounded-[8px] bg-[var(--primary)] text-xs font-bold text-[var(--on-primary)] hover:bg-[var(--primary-hover)]"
                  >
                    Publish as Listed Market
                  </button>
                </form>
              )}

              {selected.status === 'listed' && selected.linkedMarketId && (
                <div className="flex items-center justify-between rounded-[8px] bg-[var(--field)] px-3.5 py-2.5 text-xs">
                  <span className="text-[var(--text)]">
                    Listed by <strong>{selected.convertedByAdminName}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const m = state.markets.find((mk) => mk.id === selected.linkedMarketId);
                      if (m) onOpenMarket(m);
                    }}
                    className="font-bold text-[var(--primary)] hover:underline"
                  >
                    Open market
                  </button>
                </div>
              )}

              {/* Internal review notes */}
              <div className="space-y-2.5 border-t border-[var(--line)] pt-4">
                <div className="text-xs font-bold text-[var(--muted)]">
                  Internal review notes ({selectedNotes.length})
                </div>
                <form onSubmit={handleAddNote} className="flex gap-2">
                  <input
                    type="text"
                    value={internalNote}
                    onChange={(e) => setInternalNote(e.target.value)}
                    placeholder="Add internal note (admin only)..."
                    className="h-9 flex-1 rounded-[6px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs text-[var(--text)] focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="h-9 rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
                  >
                    Save
                  </button>
                </form>
                {selectedNotes.map((n) => (
                  <div
                    key={n.id}
                    className="rounded-[8px] bg-[var(--surface-subtle)] px-3 py-2 text-xs"
                  >
                    <div className="font-bold text-[var(--text)]">
                      {n.adminName} · {formatKigaliDate(n.createdAt, locale)}
                    </div>
                    <p className="mt-0.5 text-[var(--muted)]">{n.text}</p>
                  </div>
                ))}
              </div>

              {/* Append-only History */}
              <div className="border-t border-[var(--line)] pt-4">
                <div className="text-xs font-bold text-[var(--muted)]">Audit history</div>
                <div className="mt-2 divide-y divide-[var(--line)]/60 text-xs">
                  {selectedHistory.map((h) => (
                    <div key={h.id} className="py-1.5">
                      <span className="font-bold text-[var(--text)]">
                        {statusText(h.toStatus)}
                      </span>
                      <span className="mx-1.5 text-[var(--muted)]">·</span>
                      <span className="text-[var(--muted)]">
                        {h.actorName} · {formatKigaliDate(h.createdAt, locale)}{' '}
                        {formatKigaliTime(h.createdAt)}
                      </span>
                      <div className="mt-0.5 text-[var(--muted)]">{h.note}</div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </motion.div>
  );
};
