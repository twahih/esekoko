import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, ChevronDown, ChevronUp, Search, ThumbsUp, X } from 'lucide-react';
import {
  ALLOWED_TRANSITIONS,
  findDuplicates,
  getInterestCount,
  hasUserExpressedInterest,
  INTEREST_ALLOWED_STATUSES,
  respondToClarification,
  submitSuggestion,
  SUGGESTION_CATEGORIES,
  toggleInterest,
  withdrawSuggestion,
} from '../suggestions';
import { formatKigaliDate, formatKigaliTime, translate, type Locale } from '../i18n';
import type {
  ExchangeState,
  Market,
  MarketSuggestion,
  SuggestionCategory,
  SuggestionStatus,
} from '../types';

type SortMode = 'supported' | 'newest' | 'updated';

interface SuggestionsViewProps {
  state: ExchangeState;
  locale: Locale;
  initialTab?: 'explore' | 'submit';
  focusSuggestionId?: string;
  onStateChange: (next: ExchangeState) => void;
  onNotify: (msg: string) => void;
  onRequireAuth: () => void;
  onOpenMarket: (market: Market) => void;
}

const STATUS_COLOR: Record<SuggestionStatus, string> = {
  submitted: 'text-[var(--muted)]',
  under_review: 'text-[var(--yes)]',
  needs_clarification: 'text-[#B45309] dark:text-[#FBBF24]',
  approved: 'text-[var(--primary)]',
  rejected: 'text-[var(--no)]',
  listed: 'text-[var(--primary)]',
  withdrawn: 'text-[var(--muted)]',
};

export const SuggestionsView: React.FC<SuggestionsViewProps> = ({
  state,
  locale,
  initialTab = 'explore',
  focusSuggestionId,
  onStateChange,
  onNotify,
  onRequireAuth,
  onOpenMarket,
}) => {
  const [tab, setTab] = useState<'explore' | 'submit'>(initialTab);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All' | SuggestionCategory>('All');
  const [sortBy, setSortBy] = useState<SortMode>('supported');
  const [expandedId, setExpandedId] = useState<string | null>(focusSuggestionId ?? null);
  const [visibleCount, setVisibleCount] = useState(10);
  const [clarifyReply, setClarifyReply] = useState<Record<string, string>>({});

  // Submission form state
  const [question, setQuestion] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<SuggestionCategory>('Economy');
  const [closingDate, setClosingDate] = useState('');
  const [resolutionSource, setResolutionSource] = useState('');
  const [determinationCriteria, setDeterminationCriteria] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const duplicateMatches = useMemo(
    () => findDuplicates(state, question),
    [state, question]
  );

  const filteredSuggestions = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = state.suggestions.filter((s) => {
      const matchesCat = categoryFilter === 'All' || s.category === categoryFilter;
      const matchesQ =
        !q ||
        s.question.toLowerCase().includes(q) ||
        s.description.toLowerCase().includes(q) ||
        (s.resolutionSource?.toLowerCase().includes(q) ?? false);
      return matchesCat && matchesQ;
    });

    return list.sort((a, b) => {
      if (sortBy === 'supported') {
        const diff = getInterestCount(state, b.id) - getInterestCount(state, a.id);
        return diff !== 0 ? diff : b.createdAt - a.createdAt;
      }
      if (sortBy === 'newest') return b.createdAt - a.createdAt;
      return b.updatedAt - a.updatedAt;
    });
  }, [state, search, categoryFilter, sortBy]);

  const displayedSuggestions = filteredSuggestions.slice(0, visibleCount);

  const handleToggleInterest = (s: MarketSuggestion) => {
    if (!state.user.signedIn) {
      onRequireAuth();
      return;
    }
    const res = toggleInterest(state, s.id);
    if (!res.ok) {
      onNotify(res.error ?? translate(locale, 'state.error'));
      return;
    }
    onStateChange(res.state);
    onNotify(
      res.added
        ? translate(locale, 'sug.interestAdded')
        : translate(locale, 'sug.interestRemoved')
    );
  };

  const handleWithdraw = (id: string) => {
    const res = withdrawSuggestion(state, id);
    if (!res.ok) {
      onNotify(res.error ?? translate(locale, 'state.error'));
      return;
    }
    onStateChange(res.state);
    onNotify('Suggestion withdrawn.');
  };

  const handleClarifyReply = (id: string) => {
    const text = clarifyReply[id] ?? '';
    const res = respondToClarification(state, id, text);
    if (!res.ok) {
      onNotify(res.error ?? translate(locale, 'state.error'));
      return;
    }
    setClarifyReply((prev) => ({ ...prev, [id]: '' }));
    onStateChange(res.state);
    onNotify('Clarification sent back for review.');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!state.user.signedIn) {
      onRequireAuth();
      return;
    }
    const res = submitSuggestion(state, {
      question,
      description,
      category,
      closingDate,
      resolutionSource,
      determinationCriteria,
    });
    if (!res.ok) {
      setFormError(res.error ?? 'Could not submit suggestion.');
      return;
    }
    onStateChange(res.state);
    setQuestion('');
    setDescription('');
    setClosingDate('');
    setResolutionSource('');
    setDeterminationCriteria('');
    setTab('explore');
    setExpandedId(res.suggestion?.id ?? null);
    onNotify('Suggestion submitted for administrator review.');
  };

  const statusText = (st: SuggestionStatus) =>
    translate(locale, `sug.status.${st}` as never);

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
     transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="mx-auto max-w-4xl space-y-6 pb-24 lg:pb-12"
    >
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="heading-tight text-2xl text-[var(--text)] sm:text-[30px]">
            {translate(locale, 'sug.title')}
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {translate(locale, 'sug.subtitle')}
          </p>
        </div>

        {/* Primary view switch: Explore vs Submit */}
        <div className="inline-flex rounded-[8px] bg-[var(--field)] p-1 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setTab('explore')}
            className={`h-9 whitespace-nowrap rounded-[6px] px-3.5 text-xs font-bold transition-colors ${
              tab === 'explore'
                ? 'bg-[var(--surface)] text-[var(--text)]'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {translate(locale, 'sug.tabExplore')}
          </button>
          <button
            type="button"
            onClick={() => setTab('submit')}
            className={`h-9 whitespace-nowrap rounded-[6px] px-3.5 text-xs font-bold transition-colors ${
              tab === 'submit'
                ? 'bg-[var(--surface)] text-[var(--text)]'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {translate(locale, 'sug.tabSubmit')}
          </button>
        </div>
      </div>

      {/* Clear disclaimer distinguishing suggestions from tradable markets */}
      <div className="border-y border-[var(--line)] py-2.5 text-xs text-[var(--muted)]">
        {translate(locale, 'sug.disclaimer')}
      </div>

      {/* EXPLORE VIEW */}
      {tab === 'explore' && (
        <div className="space-y-4">
          {/* Controls */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={translate(locale, 'search')}
                className="h-10 w-full rounded-[8px] bg-[var(--field)] pl-9 pr-8 text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label={translate(locale, 'home.clearSearch')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)]"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value as 'All' | SuggestionCategory)}
                aria-label="Filter category"
                className="h-10 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] focus:outline-none"
              >
                <option value="All">{translate(locale, 'category.all')}</option>
                {SUGGESTION_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortMode)}
                aria-label="Sort suggestions"
                className="h-10 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] focus:outline-none"
              >
                <option value="supported">Most supported</option>
                <option value="newest">Newest</option>
                <option value="updated">Recently updated</option>
              </select>
            </div>
          </div>

          {/* Empty state (truthful â€” no fabricated production suggestions!) */}
          {displayedSuggestions.length === 0 ? (
            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-12 text-center">
              <h2 className="heading-tight text-lg text-[var(--text)]">
                {translate(locale, 'sug.emptyTitle')}
              </h2>
              <p className="mx-auto mt-1.5 max-w-md text-sm text-[var(--muted)]">
                {translate(locale, 'sug.emptyBody')}
              </p>
              <button
                type="button"
                onClick={() => setTab('submit')}
                className="mt-5 inline-flex h-10 items-center justify-center rounded-[8px] bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
              >
                {translate(locale, 'sug.submitCta')}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {displayedSuggestions.map((s) => {
                const count = getInterestCount(state, s.id);
                const interested = state.user.signedIn
                  ? hasUserExpressedInterest(state, s.id, state.user.id)
                  : false;
                const canVote = INTEREST_ALLOWED_STATUSES.includes(s.status);
                const isSubmitter = state.user.signedIn && state.user.id === s.submitterId;
                const canWithdraw =
                  isSubmitter && ALLOWED_TRANSITIONS[s.status].includes('withdrawn');
                const expanded = expandedId === s.id;
                const history = state.suggestionHistory
                  .filter((h) => h.suggestionId === s.id)
                  .sort((a, b) => b.createdAt - a.createdAt);
                const linkedMarket = s.linkedMarketId
                  ? state.markets.find((m) => m.id === s.linkedMarketId)
                  : undefined;

                return (
                  <article
                    key={s.id}
                    className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-5"
                  >
                    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
                      <div className="min-w-0 flex-1">
                        {/* Unboxed metadata row */}
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-[var(--muted)]">
                          <span className="font-bold text-[var(--text)]">{s.category}</span>
                          <span aria-hidden="true">·</span>
                          <span className={`font-bold ${STATUS_COLOR[s.status]}`}>
                            {statusText(s.status)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{formatKigaliDate(s.createdAt, locale)}</span>
                          {s.closingDate && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>Closes {s.closingDate}</span>
                            </>
                          )}
                        </div>

                        <h3 className="heading-tight mt-1.5 text-base leading-snug text-[var(--text)] sm:text-lg">
                          {s.question}
                        </h3>

                        <p className="mt-1.5 text-sm leading-relaxed text-[var(--muted)]">
                          {s.description}
                        </p>

                        {s.resolutionSource && (
                          <div className="mt-2 text-xs text-[var(--muted)]">
                            {translate(locale, 'market.source')}:{' '}
                            <span className="font-medium text-[var(--text)]">
                              {s.resolutionSource}
                            </span>
                          </div>
                        )}
                      </div>

                      {/* Community interest action (clearly separate from price/order buttons!) */}
                      <div className="flex shrink-0 items-center justify-between gap-3 sm:flex-col sm:items-end">
                        <div className="text-left sm:text-right">
                          <div className="heading-tight text-lg text-[var(--text)]">{count}</div>
                          <div className="text-[11px] font-medium text-[var(--muted)]">
                            {count === 1 ? 'person interested' : 'people interested'}
                          </div>
                        </div>

                        {canVote ? (
                          <button
                            type="button"
                            onClick={() => handleToggleInterest(s)}
                            className={`inline-flex h-9 items-center gap-1.5 rounded-[8px] border px-3 text-xs font-bold transition-colors whitespace-nowrap ${
                              interested
                                ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]'
                                : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--field)]'
                            }`}
                          >
                            <ThumbsUp className="h-3.5 w-3.5" />
                            <span>
                              {interested
                                ? translate(locale, 'sug.withdrawInterest')
                                : translate(locale, 'sug.interested')}
                            </span>
                          </button>
                        ) : linkedMarket ? (
                          <button
                            type="button"
                            onClick={() => onOpenMarket(linkedMarket)}
                            className="inline-flex h-9 items-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-3 text-xs font-bold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)] whitespace-nowrap"
                          >
                            <span>Open market</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </div>
                    </div>

                    {/* Clarification / Rejection callouts */}
                    {s.status === 'rejected' && s.rejectionReason && (
                      <div className="mt-3 rounded-[8px] bg-[var(--no-bg)] px-3.5 py-2.5 text-xs text-[var(--no)]">
                        <span className="font-bold">Rejection reason:</span> {s.rejectionReason}
                      </div>
                    )}

                    {s.status === 'needs_clarification' && s.clarificationRequest && (
                      <div className="mt-3 space-y-2 rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] p-3 text-xs">
                        <div className="font-bold text-[var(--text)]">
                          Clarification requested by reviewer:
                        </div>
                        <p className="text-[var(--muted)]">{s.clarificationRequest}</p>
                        {isSubmitter && (
                          <div className="flex flex-col gap-2 pt-1 sm:flex-row">
                            <input
                              type="text"
                              value={clarifyReply[s.id] ?? ''}
                              onChange={(e) =>
                                setClarifyReply((prev) => ({ ...prev, [s.id]: e.target.value }))
                              }
                              placeholder="Provide the requested clarification..."
                              className="h-9 flex-1 rounded-[6px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs text-[var(--text)] focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => handleClarifyReply(s.id)}
                              className="h-9 rounded-[6px] bg-[var(--primary)] px-3.5 text-xs font-bold text-[var(--on-primary)] whitespace-nowrap"
                            >
                              Send response
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Expand / withdraw footer */}
                    <div className="mt-3 flex items-center justify-between border-t border-[var(--line)] pt-2.5">
                      <button
                        type="button"
                        onClick={() => setExpandedId(expanded ? null : s.id)}
                        className="inline-flex items-center gap-1 text-xs font-bold text-[var(--muted)] hover:text-[var(--text)]"
                      >
                        <span>{expanded ? 'Hide details' : 'Details & status history'}</span>
                        {expanded ? (
                          <ChevronUp className="h-3.5 w-3.5" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5" />
                        )}
                      </button>

                      {canWithdraw && (
                        <button
                          type="button"
                          onClick={() => handleWithdraw(s.id)}
                          className="text-xs font-bold text-[var(--no)] hover:underline"
                        >
                          Withdraw suggestion
                        </button>
                      )}
                    </div>

                    {expanded && (
                      <div className="mt-3 space-y-3 border-t border-[var(--line)] pt-3 text-xs">
                        <div>
                          <div className="font-bold text-[var(--muted)]">
                            Objective determination criteria
                          </div>
                          <p className="mt-1 leading-relaxed text-[var(--text)]">
                            {s.determinationCriteria}
                          </p>
                        </div>

                        <div>
                          <div className="font-bold text-[var(--muted)]">Status history</div>
                          <div className="mt-1.5 divide-y divide-[var(--line)]/60">
                            {history.map((h) => (
                              <div key={h.id} className="py-1.5">
                                <span className="font-bold text-[var(--text)]">
                                  {statusText(h.toStatus)}
                                </span>
                                <span className="mx-1.5 text-[var(--muted)]">·</span>
                                <span className="text-[var(--muted)]">
                                  {formatKigaliDate(h.createdAt, locale)} {formatKigaliTime(h.createdAt)}
                                </span>
                                <div className="mt-0.5 text-[var(--muted)]">{h.note}</div>
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}

              {filteredSuggestions.length > visibleCount && (
                <button
                  type="button"
                  onClick={() => setVisibleCount((n) => n + 10)}
                  className="h-10 w-full rounded-[8px] border border-[var(--line)] bg-[var(--surface)] text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
                >
                  Load more ({filteredSuggestions.length - visibleCount} remaining)
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* SUBMIT VIEW */}
      {tab === 'submit' && (
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,0.9fr)]">
          <form
            onSubmit={handleSubmit}
            className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5"
          >
            {!state.user.signedIn && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-xs">
                <span className="text-[var(--text)]">
                  Sign in is required to submit a suggestion.
                </span>
                <button
                  type="button"
                  onClick={onRequireAuth}
                  className="font-bold text-[var(--primary)] hover:underline"
                >
                  {translate(locale, 'nav.signIn')}
                </button>
              </div>
            )}

            <div>
              <label htmlFor="sug-question" className="text-xs font-bold text-[var(--muted)]">
                Market question *
              </label>
              <input
                id="sug-question"
                type="text"
                required
                value={question}
                onChange={(e) => {
                  setQuestion(e.target.value);
                  setFormError(null);
                }}
                placeholder="Will Rwanda's annual inflation rate exceed 6% in December 2027?"
                className="mt-1.5 h-11 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
              />
            </div>

            {duplicateMatches.length > 0 && (
              <div className="rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] p-3 text-xs">
                <div className="font-bold text-[var(--text)]">
                  Similar existing items detected
                </div>
                <ul className="mt-1.5 space-y-1 text-[var(--muted)]">
                  {duplicateMatches.map((d) => (
                    <li key={`${d.kind}_${d.id}`}>
                      <span className="font-bold text-[var(--text)]">
                        {d.kind === 'market' ? 'Live market' : 'Suggestion'}:
                      </span>{' '}
                      {d.title}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <div>
              <label htmlFor="sug-desc" className="text-xs font-bold text-[var(--muted)]">
                Description and rationale *
              </label>
              <textarea
                id="sug-desc"
                required
                rows={3}
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  setFormError(null);
                }}
                placeholder="Why is this question timely and relevant to traders?"
                className="mt-1.5 w-full resize-none rounded-[8px] border border-[var(--line)] bg-[var(--field)] p-3 text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="sug-category" className="text-xs font-bold text-[var(--muted)]">
                  Category *
                </label>
                <select
                  id="sug-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as SuggestionCategory)}
                  className="mt-1.5 h-11 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm text-[var(--text)] focus:outline-none"
                >
                  {SUGGESTION_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="sug-close" className="text-xs font-bold text-[var(--muted)]">
                  Proposed closing date (optional)
                </label>
                <input
                  id="sug-close"
                  type="date"
                  value={closingDate}
                  onChange={(e) => setClosingDate(e.target.value)}
                  className="mt-1.5 h-11 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm text-[var(--text)] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="sug-source" className="text-xs font-bold text-[var(--muted)]">
                Suggested official resolution source (optional)
              </label>
              <input
                id="sug-source"
                type="text"
                value={resolutionSource}
                onChange={(e) => setResolutionSource(e.target.value)}
                placeholder="e.g. NISR, National Bank of Rwanda, FERWAFA"
                className="mt-1.5 h-11 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="sug-criteria" className="text-xs font-bold text-[var(--muted)]">
                How can the outcome be objectively determined? *
              </label>
              <textarea
                id="sug-criteria"
                required
                rows={3}
                value={determinationCriteria}
                onChange={(e) => {
                  setDeterminationCriteria(e.target.value);
                  setFormError(null);
                }}
                placeholder="Specify the exact Yes condition, public evidence source, and handling of revisions or delays."
                className="mt-1.5 w-full resize-none rounded-[8px] border border-[var(--line)] bg-[var(--field)] p-3 text-sm text-[var(--text)] placeholder:text-[var(--muted)] focus:outline-none"
              />
            </div>

            {formError && (
              <div className="rounded-[8px] bg-[var(--no-bg)] px-3 py-2 text-xs font-medium text-[var(--no)]">
                {formError}
              </div>
            )}

            <button
              type="submit"
              className="flex h-12 w-full items-center justify-center rounded-[8px] bg-[var(--primary)] px-4 text-sm font-bold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
            >
              {translate(locale, 'sug.submitCta')}
            </button>
          </form>

          {/* Guidelines panel */}
          <aside className="space-y-4 rounded-[12px] border border-[var(--line)] bg-[var(--surface-subtle)] p-5 text-xs leading-relaxed">
            <h2 className="heading-tight text-sm text-[var(--text)]">
              Guidelines for strong market questions
            </h2>

            <div className="rounded-[8px] border border-[var(--line)] bg-[var(--surface)] p-3">
              <div className="text-[11px] font-bold text-[var(--muted)]">Well-formed example</div>
              <p className="mt-1 font-bold text-[var(--text)]">
                "Will Rwanda's annual inflation rate exceed 6% in December 2027?"
              </p>
            </div>

            <ul className="space-y-2 text-[var(--muted)]">
              <li>â€¢ Clearly defined Yes / No outcome.</li>
              <li>â€¢ Objectively verifiable settlement condition.</li>
              <li>â€¢ Credible official source of evidence.</li>
              <li>â€¢ Clear determination or closing date.</li>
              <li>â€¢ No ambiguous or subjective wording.</li>
            </ul>

            <p className="border-t border-[var(--line)] pt-3 text-[var(--muted)]">
              Suggestions are reviewed by Esekoko administrators before any market is created. Popularity alone never approves or publishes a market.
            </p>
          </aside>
        </div>
      )}
    </motion.div>
  );
};
