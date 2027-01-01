import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  BadgeCheck,
  Calendar,
  ChevronDown,
  ChevronUp,
  FileText,
  Flag,
  Heart,
  MessageSquarePlus,
  Scale,
  Search,
  ThumbsUp,
  X,
} from 'lucide-react';
import type {
  ExchangeState,
  Market,
  MarketSuggestion,
  SuggestionCategory,
  SuggestionStatus,
} from '../../types';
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
} from '../../suggestions';
import { useOptionalBackendBridge } from '../../api/ExchangeServicesContext';
import { fetchAllSuggestions, replaceBackendSuggestions } from '../../api/suggestionState';
import { formatKigaliDate, formatKigaliTime, translate, type Locale } from '../../i18n';

export type RequestMarketModalView = 'create' | 'browse';

type SortMode = 'supported' | 'newest' | 'updated';

interface RequestMarketModalProps {
  open: boolean;
  onClose: () => void;
  state: ExchangeState;
  onStateChange: React.Dispatch<React.SetStateAction<ExchangeState>>;
  locale?: Locale;
  initialView?: RequestMarketModalView;
  focusSuggestionId?: string;
  onOpenMarket?: (market: Market) => void;
  onNotify?: (message: string) => void;
  onRequireAuth?: () => void;
}

const STEPS = ['TITLE', 'CASE', 'SETTLEMENT'] as const;

const STATUS_COLOR: Record<SuggestionStatus, string> = {
  submitted: 'text-[var(--muted)]',
  under_review: 'text-[#00E096]',
  needs_clarification: 'text-[#FBBF24]',
  approved: 'text-[#00E096]',
  rejected: 'text-[#F87171]',
  listed: 'text-[#00E096]',
  withdrawn: 'text-[var(--muted)]',
};

function isSafeHttpUrl(value: string): boolean {
  try {
    const u = new URL(value.trim());
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Kalshi-aligned 3-step Request Market modal (TITLE -> CASE -> SETTLEMENT)
 * combined with the full Community Requests workflow from SuggestionsView:
 * duplicate detection, category selection, settlement criteria, upvote/interest
 * toggle, search/filter/sort, clarification replies, withdrawal, and status history.
 */
export const RequestMarketModal: React.FC<RequestMarketModalProps> = ({
  open,
  onClose,
  state,
  onStateChange,
  locale = 'en',
  initialView = 'create',
  focusSuggestionId,
  onOpenMarket,
  onNotify,
  onRequireAuth,
}) => {
  const bridge = useOptionalBackendBridge();
  const suggestionsApi = bridge?.services.suggestions;
  const isBackend =
    bridge?.services.core.kind === 'backend' && suggestionsApi?.kind === 'backend';

  const [view, setView] = useState<RequestMarketModalView>(initialView);
  const [step, setStep] = useState(0);

  // Create wizard state
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<SuggestionCategory>('Economy');
  const [description, setDescription] = useState('');
  const [resolutionSource, setResolutionSource] = useState('');
  const [criteria, setCriteria] = useState('');
  const [criteriaTouched, setCriteriaTouched] = useState(false);
  const [closingDate, setClosingDate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Community browser state (merged from SuggestionsView)
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All' | SuggestionCategory>('All');
  const [sortBy, setSortBy] = useState<SortMode>('supported');
  const [expandedId, setExpandedId] = useState<string | null>(focusSuggestionId ?? null);
  const [clarifyReply, setClarifyReply] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [pendingSuggestionId, setPendingSuggestionId] = useState<string | null>(null);

  const reloadSuggestions = useCallback(async () => {
    if (!isBackend || !suggestionsApi) return true;
    setIsLoading(true);
    setLoadError(null);
    const result = await fetchAllSuggestions(suggestionsApi);
    setIsLoading(false);
    if (!result.ok || !result.data) {
      setLoadError(result.error ?? 'Could not load market requests.');
      return false;
    }
    onStateChange((prev) => replaceBackendSuggestions(prev, result.data ?? []));
    return true;
  }, [isBackend, onStateChange, suggestionsApi]);

  useEffect(() => {
    if (!open) return;
    setView(initialView);
    setStep(0);
    setTitle('');
    setCategory('Economy');
    setDescription('');
    setResolutionSource('');
    setCriteria('');
    setCriteriaTouched(false);
    setClosingDate('');
    setError(null);
    setExpandedId(focusSuggestionId ?? null);
    if (isBackend) {
      void reloadSuggestions();
    }
  }, [open, initialView, focusSuggestionId, isBackend, reloadSuggestions]);

  // Keep settlement criteria auto-synced with a clean editable draft until the user edits it
  const buildDraftCriteria = useCallback(() => {
    const cleanQ = title.trim().replace(/\?+$/, '');
    const src = resolutionSource.trim() || 'the specified official source';
    const close = closingDate ? ` on or before ${closingDate}` : '';
    if (!cleanQ) return '';
    return `Resolves YES if ${src} confirms "${cleanQ}"${close}. Resolves NO otherwise.`;
  }, [title, resolutionSource, closingDate]);

  useEffect(() => {
    if (step === 2 && !criteriaTouched) {
      setCriteria(buildDraftCriteria());
    }
  }, [step, criteriaTouched, buildDraftCriteria]);

  const duplicateMatches = useMemo(
    () => (step === 0 ? findDuplicates(state, title) : []),
    [state, title, step]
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

  if (!open) return null;

  const minTitleLen = isBackend ? 8 : 15;
  const minCaseLen = isBackend ? 10 : 20;
  const minCriteriaLen = isBackend ? 10 : 20;

  const handleNext = () => {
    setError(null);
    if (step === 0) {
      const clean = title.trim();
      if (clean.length < minTitleLen) {
        setError(`Please enter a clear market question (at least ${minTitleLen} characters).`);
        return;
      }
      if (!clean.endsWith('?')) {
        setTitle(`${clean}?`);
      }
      setStep(1);
      return;
    }
    if (step === 1) {
      if (description.trim().length < minCaseLen) {
        setError(`Tell us why this market is interesting (at least ${minCaseLen} characters).`);
        return;
      }
      if (!criteriaTouched) {
        setCriteria(buildDraftCriteria());
      }
      setStep(2);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (step < 2) {
      handleNext();
      return;
    }
    if (!state.user.signedIn) {
      onRequireAuth?.();
      onNotify?.('Sign in to request a new market.');
      return;
    }
    const finalQuestion = title.trim().endsWith('?') ? title.trim() : `${title.trim()}?`;
    const cleanSource = resolutionSource.trim();
    const cleanCloseDate = closingDate.trim();
    if (cleanSource.length < 3) {
      setError('Please provide an official settlement source (e.g. https://www.bnr.rw).');
      return;
    }
    if (!cleanCloseDate) {
      setError('Please pick a close date for this market.');
      return;
    }
    const finalCriteria = (criteria.trim() || buildDraftCriteria()).trim();
    if (finalCriteria.length < minCriteriaLen) {
      setError(`Describe objective settlement criteria (at least ${minCriteriaLen} characters).`);
      return;
    }

    setSubmitting(true);
    try {
      if (isBackend && suggestionsApi?.createSuggestion) {
        const res = await suggestionsApi.createSuggestion({
          question: finalQuestion,
          description: description.trim(),
          category,
          closingDate: closingDate || undefined,
          resolutionSource: resolutionSource.trim() || undefined,
          determinationCriteria: finalCriteria,
        });
        if (!res.ok || !res.data) {
          setError(res.error ?? 'Could not submit market request.');
          return;
        }
        await reloadSuggestions();
        await bridge?.refreshMarkets();
        setExpandedId(res.data.id);
        setView('browse');
        onNotify?.('Market request submitted for review.');
        return;
      }
      if (bridge?.services.core.kind === 'backend') {
        setError('Market requests are not configured on this backend adapter.');
        return;
      }
      const res = submitSuggestion(state, {
        question: finalQuestion,
        description: description.trim(),
        category,
        closingDate: closingDate || undefined,
        resolutionSource: resolutionSource.trim() || undefined,
        determinationCriteria: finalCriteria,
      });
      if (!res.ok) {
        setError(res.error ?? 'Could not submit market request.');
        return;
      }
      onStateChange(res.state);
      setExpandedId(res.suggestion?.id ?? null);
      setView('browse');
      onNotify?.('Market request submitted for review.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleInterest = async (s: MarketSuggestion) => {
    if (!state.user.signedIn) {
      onRequireAuth?.();
      return;
    }
    if (isBackend) {
      if (!suggestionsApi?.toggleSuggestionInterest) return;
      setPendingSuggestionId(s.id);
      const result = await suggestionsApi.toggleSuggestionInterest(s.id);
      if (!result.ok || !result.data) {
        setPendingSuggestionId(null);
        onNotify?.(result.error ?? 'Could not update interest.');
        return;
      }
      await reloadSuggestions();
      setPendingSuggestionId(null);
      onNotify?.(
        result.data.interestedByMe
          ? translate(locale, 'sug.interestAdded')
          : translate(locale, 'sug.interestRemoved')
      );
      return;
    }
    const res = toggleInterest(state, s.id);
    if (!res.ok) {
      onNotify?.(res.error ?? translate(locale, 'state.error'));
      return;
    }
    onStateChange(res.state);
    onNotify?.(
      res.added
        ? translate(locale, 'sug.interestAdded')
        : translate(locale, 'sug.interestRemoved')
    );
  };

  const handleWithdraw = async (id: string) => {
    if (isBackend) {
      if (!suggestionsApi?.updateSuggestion) return;
      setPendingSuggestionId(id);
      const result = await suggestionsApi.updateSuggestion(id, { status: 'withdrawn' });
      if (!result.ok) {
        setPendingSuggestionId(null);
        onNotify?.(result.error ?? 'Could not withdraw request.');
        return;
      }
      await reloadSuggestions();
      setPendingSuggestionId(null);
      onNotify?.('Market request withdrawn.');
      return;
    }
    const res = withdrawSuggestion(state, id);
    if (!res.ok) {
      onNotify?.(res.error ?? translate(locale, 'state.error'));
      return;
    }
    onStateChange(res.state);
    onNotify?.('Market request withdrawn.');
  };

  const handleClarifyReply = async (id: string) => {
    const text = clarifyReply[id] ?? '';
    if (text.trim().length < 10) {
      onNotify?.('Please enter at least 10 characters for your response.');
      return;
    }
    if (isBackend) {
      if (!suggestionsApi?.updateSuggestion) return;
      setPendingSuggestionId(id);
      const result = await suggestionsApi.updateSuggestion(id, {
        status: 'submitted',
        clarificationResponse: text.trim(),
      });
      if (!result.ok) {
        setPendingSuggestionId(null);
        onNotify?.(result.error ?? 'Could not send clarification.');
        return;
      }
      const refreshed = await reloadSuggestions();
      setPendingSuggestionId(null);
      if (refreshed) setClarifyReply((prev) => ({ ...prev, [id]: '' }));
      onNotify?.('Clarification sent back for review.');
      return;
    }
    const res = respondToClarification(state, id, text);
    if (!res.ok) {
      onNotify?.(res.error ?? translate(locale, 'state.error'));
      return;
    }
    setClarifyReply((prev) => ({ ...prev, [id]: '' }));
    onStateChange(res.state);
    onNotify?.('Clarification sent back for review.');
  };

  const statusText = (st: SuggestionStatus) =>
    translate(locale, `sug.status.${st}` as never);

  const communityCount = state.suggestions.length;

  return (
    <div
      className="glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Request market"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className={`w-full overflow-hidden rounded-[22px] border border-white/15 bg-[#101C16]/94 bg-[linear-gradient(180deg,rgba(226,250,239,0.05)_0%,rgba(226,250,239,0)_32%)] text-white shadow-[inset_0_1px_0_rgba(226,250,239,0.10),0_22px_50px_-14px_rgba(0,0,0,0.72)] backdrop-blur-md transition-all ${
          view === 'browse' ? 'max-w-[640px]' : 'max-w-[510px]'
        } max-h-[90vh] flex flex-col`}
      >
        {/* Top bar: close X + 3-segment Kalshi progress bar (create) or header (browse) */}
        <div className="shrink-0 px-6 pt-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rounded-full p-1 text-white/60 transition-colors hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>

            {view === 'create' ? (
              <div className="grid flex-1 grid-cols-3 gap-2.5">
                {STEPS.map((label, idx) => (
                  <div key={label} className="space-y-1.5">
                    <div
                      className={`h-[3px] rounded-full transition-colors ${
                        idx <= step ? 'bg-[#00E096]' : 'bg-white/15'
                      }`}
                    />
                    <div
                      className={`text-[10px] font-extrabold tracking-wider ${
                        idx <= step ? 'text-white' : 'text-white/40'
                      }`}
                    >
                      {label}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex flex-1 items-center justify-between gap-2">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-white/60">
                  Community requests ({communityCount})
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setView('create');
                    setStep(0);
                    setError(null);
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#00E096] px-3.5 text-xs font-extrabold text-[#042318] transition-opacity hover:opacity-95"
                >
                  <span>New request</span>
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Body */}
        {view === 'create' ? (
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="flex min-h-0 flex-1 flex-col overflow-y-auto px-6 pb-6 pt-5"
          >
            <div className="flex items-start justify-between gap-3">
              <h2 className="heading-tight text-[28px] font-extrabold leading-tight tracking-tight text-white">
                Request market
              </h2>
              <button
                type="button"
                onClick={() => setView('browse')}
                className="mt-1 shrink-0 rounded-full border border-white/15 px-3 py-1 text-[11px] font-bold text-white/75 transition-colors hover:border-white/30 hover:text-white"
              >
                Community{communityCount > 0 ? ` (${communityCount})` : ''}
              </button>
            </div>

            {step === 0 && (
              <div className="mt-5 space-y-5">
                <div className="space-y-4 text-[14px] leading-snug text-white/90">
                  <div className="flex items-start gap-3">
                    <MessageSquarePlus className="mt-0.5 h-[18px] w-[18px] shrink-0 text-[#00E096]" />
                    <span>
                      Build a market that you want to trade. For example: &ldquo;Will BNR cut the
                      central bank rate this quarter?&rdquo;
                    </span>
                  </div>
                  <div className="flex items-start gap-3">
                    <Flag className="mt-0.5 h-[18px] w-[18px] shrink-0 text-[#00E096]" />
                    <span>
                      We can&apos;t list markets that are related to war, terrorism, and
                      assassination.
                    </span>
                  </div>
                  <div className="flex items-start gap-3">
                    <Heart className="mt-0.5 h-[18px] w-[18px] shrink-0 text-[#00E096]" />
                    <span>
                      If we like your market and it follows the market guidelines, we will list it!
                    </span>
                  </div>
                </div>

                <label className="block rounded-[12px] border border-white/20 bg-transparent px-4 py-3 transition-colors focus-within:border-[#00E096]">
                  <span className="block text-[11px] font-semibold text-white/55">
                    Market title
                  </span>
                  <input
                    type="text"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Will BNR cut the central bank rate this quarter?"
                    className="mt-1 w-full bg-transparent text-[15px] text-white placeholder:text-white/35 focus:outline-none"
                    autoFocus
                  />
                </label>

                {duplicateMatches.length > 0 && (
                  <div className="rounded-[12px] border border-[#FBBF24]/30 bg-[#FBBF24]/10 p-3 text-xs">
                    <div className="font-bold text-[#FBBF24]">
                      Similar {duplicateMatches.some((d) => d.kind === 'market') ? 'markets or requests' : 'requests'} already exist:
                    </div>
                    <div className="mt-2 space-y-1.5">
                      {duplicateMatches.slice(0, 3).map((d) => (
                        <div
                          key={`${d.kind}-${d.id}`}
                          className="flex items-center justify-between gap-2 text-white/85"
                        >
                          <span className="truncate">
                            {d.kind === 'market' ? 'Market' : 'Request'}: {d.title}
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              if (d.kind === 'market') {
                                const mk = state.markets.find((m) => m.id === d.id);
                                if (mk && onOpenMarket) {
                                  onClose();
                                  onOpenMarket(mk);
                                }
                              } else {
                                setExpandedId(d.id);
                                setView('browse');
                              }
                            }}
                            className="shrink-0 font-bold text-[#00E096] hover:underline"
                          >
                            {d.kind === 'market' ? 'Open' : 'Support'}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}

            {step === 1 && (
              <div className="mt-5 space-y-4">
                <div className="space-y-3.5 text-[14px] leading-snug text-white/90">
                  <div className="flex items-start gap-3">
                    <Scale className="mt-0.5 h-[18px] w-[18px] shrink-0 text-[#00E096]" />
                    <span>Tell us why this market is interesting!</span>
                  </div>
                  <div className="flex items-start gap-3">
                    <FileText className="mt-0.5 h-[18px] w-[18px] shrink-0 text-[#00E096]" />
                    <span>
                      Pro tip: add relevant articles, headlines, tweets, data, or anecdotes to
                      strengthen your case!
                    </span>
                  </div>
                </div>

                <label className="block rounded-[12px] border border-white/20 bg-transparent px-4 py-3 transition-colors focus-within:border-[#00E096]">
                  <span className="block text-[11px] font-semibold text-white/55">
                    Your case
                  </span>
                  <textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    rows={5}
                    placeholder="Make your case!"
                    className="mt-1.5 w-full resize-y bg-transparent text-[15px] text-white placeholder:text-white/35 focus:outline-none"
                    autoFocus
                  />
                </label>

                <label className="block rounded-[12px] border border-white/20 bg-transparent px-4 py-2.5 transition-colors focus-within:border-[#00E096]">
                  <span className="block text-[11px] font-semibold text-white/55">
                    Category
                  </span>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value as SuggestionCategory)}
                    className="mt-1 w-full bg-[#14181D] text-[14px] font-semibold text-white focus:outline-none"
                  >
                    {SUGGESTION_CATEGORIES.map((c) => (
                      <option key={c} value={c} className="bg-[#14181D] text-white">
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            {step === 2 && (
              <div className="mt-5 space-y-4">
                <div className="space-y-3.5 text-[14px] leading-snug text-white/90">
                  <div className="flex items-start gap-3">
                    <BadgeCheck className="mt-0.5 h-[18px] w-[18px] shrink-0 text-[#00E096]" />
                    <span>
                      Specify the settlement source to determine the outcome. E.g. nisr.gov.rw,
                      bnr.rw, ferwafa.rw
                    </span>
                  </div>
                  <div className="flex items-start gap-3">
                    <Calendar className="mt-0.5 h-[18px] w-[18px] shrink-0 text-[#00E096]" />
                    <span>
                      Pick a close date, which is the date (and time) at which we close the market!
                    </span>
                  </div>
                </div>

                <label className="block rounded-[12px] border border-white/20 bg-transparent px-4 py-3 transition-colors focus-within:border-[#00E096]">
                  <span className="block text-[11px] font-semibold text-white/55">
                    Settlement source <span className="text-[#00E096]">*</span>
                  </span>
                  <input
                    type="text"
                    required
                    value={resolutionSource}
                    onChange={(e) => setResolutionSource(e.target.value)}
                    placeholder="https://example.com"
                    className="mt-1 w-full bg-transparent text-[15px] text-white placeholder:text-white/35 focus:outline-none"
                    autoFocus
                  />
                </label>

                <label className="block rounded-[12px] border border-white/20 bg-transparent px-4 py-3 transition-colors focus-within:border-[#00E096]">
                  <span className="block text-[11px] font-semibold text-white/55">
                    Close date <span className="text-[#00E096]">*</span>
                  </span>
                  <input
                    type="date"
                    required
                    min={new Date().toISOString().slice(0, 10)}
                    value={closingDate}
                    onChange={(e) => setClosingDate(e.target.value)}
                    className="mt-1 w-full bg-transparent text-[15px] text-white [color-scheme:dark] focus:outline-none"
                  />
                </label>

                <label className="block rounded-[12px] border border-white/15 bg-white/[0.02] px-4 py-2.5 transition-colors focus-within:border-[#00E096]">
                  <span className="block text-[11px] font-semibold text-white/55">
                    Settlement criteria (editable)
                  </span>
                  <textarea
                    value={criteria}
                    onChange={(e) => {
                      setCriteriaTouched(true);
                      setCriteria(e.target.value);
                    }}
                    rows={2}
                    placeholder="Resolves YES if the official source confirms the outcome on or before the close date."
                    className="mt-1 w-full resize-none bg-transparent text-[13px] leading-snug text-white/90 placeholder:text-white/30 focus:outline-none"
                  />
                </label>
              </div>
            )}

            {error && (
              <div className="mt-4 rounded-[10px] border border-[#EF4444]/40 bg-[#EF4444]/10 px-3.5 py-2.5 text-xs font-semibold text-[#F87171]">
                {error}
              </div>
            )}

            <div className="mt-7 grid grid-cols-2 gap-3 pt-1">
              <button
                type="button"
                onClick={() => (step === 0 ? onClose() : setStep((s) => s - 1))}
                className="h-12 rounded-full border border-white/20 text-[15px] font-bold text-white transition-colors hover:bg-white/10"
              >
                {step === 0 ? 'Cancel' : 'Back'}
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="h-12 rounded-full bg-[#00E096] text-[15px] font-bold text-[#042318] transition-opacity hover:opacity-95 disabled:opacity-50"
              >
                {submitting ? 'Submitting…' : step < 2 ? 'Next' : 'Request'}
              </button>
            </div>
          </form>
        ) : (
          /* COMMUNITY REQUESTS BROWSER (merged best features from SuggestionsView) */
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-6 pb-6 pt-4">
            <div className="shrink-0 space-y-3">
              <p className="text-xs text-white/60">
                Support market requests from the community, reply to reviewer questions, or open
                listed markets.
              </p>

              <div className="flex flex-col gap-2 sm:flex-row">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/40" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search requests..."
                    className="h-10 w-full rounded-full border border-white/15 bg-white/[0.04] pl-8 pr-3 text-base text-white placeholder:text-white/40 focus:border-[#00E096] focus:outline-none sm:h-9 sm:text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2 sm:flex sm:shrink-0">
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value as 'All' | SuggestionCategory)}
                    aria-label="Filter category"
                    className="h-10 min-w-0 rounded-full border border-white/15 bg-[#14181D] px-3 text-xs font-semibold text-white focus:border-[#00E096] focus:outline-none sm:h-9"
                  >
                    <option value="All">All categories</option>
                    {SUGGESTION_CATEGORIES.map((c) => (
                      <option key={c} value={c} className="bg-[#14181D]">
                        {c}
                      </option>
                    ))}
                  </select>
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as SortMode)}
                    aria-label="Sort requests"
                    className="h-10 min-w-0 rounded-full border border-white/15 bg-[#14181D] px-3 text-xs font-semibold text-white focus:border-[#00E096] focus:outline-none sm:h-9"
                  >
                    <option value="supported">Most supported</option>
                    <option value="newest">Newest</option>
                    <option value="updated">Recently updated</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="mt-4 min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1">
              {isBackend && isLoading ? (
                <div className="py-10 text-center text-xs text-white/50">
                  Loading community requests...
                </div>
              ) : loadError ? (
                <div className="rounded-[12px] border border-[#EF4444]/30 bg-[#EF4444]/10 p-4 text-center text-xs text-[#F87171]">
                  <p>{loadError}</p>
                  <button
                    type="button"
                    onClick={() => void reloadSuggestions()}
                    className="mt-2 rounded-full border border-white/20 px-3 py-1 font-bold text-white"
                  >
                    Retry
                  </button>
                </div>
              ) : filteredSuggestions.length === 0 ? (
                <div className="rounded-[14px] border border-white/10 bg-white/[0.02] px-4 py-10 text-center">
                  <div className="text-sm font-bold text-white">No market requests yet</div>
                  <p className="mt-1 text-xs text-white/55">
                    Be the first to request a market with an objective official source.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setView('create');
                      setStep(0);
                    }}
                    className="mt-4 h-9 rounded-full bg-[#00E096] px-4 text-xs font-extrabold text-[#042318]"
                  >
                    Request market
                  </button>
                </div>
              ) : (
                filteredSuggestions.map((s) => {
                  const count = getInterestCount(state, s.id);
                  const interested = state.user.signedIn
                    ? hasUserExpressedInterest(state, s.id, state.user.id)
                    : false;
                  const canVote = INTEREST_ALLOWED_STATUSES.includes(s.status);
                  const isSubmitter = state.user.signedIn && state.user.id === s.submitterId;
                  const canWithdraw =
                    isSubmitter && ALLOWED_TRANSITIONS[s.status].includes('withdrawn');
                  const expanded = expandedId === s.id;
                  const history =
                    s.history && s.history.length > 0
                      ? [...s.history].sort((a, b) => b.createdAt - a.createdAt)
                      : state.suggestionHistory
                          .filter((h) => h.suggestionId === s.id)
                          .sort((a, b) => b.createdAt - a.createdAt);
                  const linkedMarket = s.linkedMarketId
                    ? state.markets.find((m) => m.id === s.linkedMarketId)
                    : undefined;

                  return (
                    <article
                      key={s.id}
                      className="rounded-[14px] border border-white/10 bg-white/[0.03] p-3.5"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-white/55">
                            <span className="font-bold text-white/80">{s.category}</span>
                            <span aria-hidden="true">·</span>
                            <span className={`font-bold ${STATUS_COLOR[s.status]}`}>
                              {statusText(s.status)}
                            </span>
                            {s.closingDate && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span>Closes {s.closingDate}</span>
                              </>
                            )}
                          </div>
                          <h3 className="mt-1 text-sm font-bold leading-snug text-white">
                            {s.question}
                          </h3>
                          <p className="mt-1 text-xs leading-relaxed text-white/65 line-clamp-2">
                            {s.description}
                          </p>
                        </div>

                        <div className="flex shrink-0 flex-col items-end gap-1.5">
                          {canVote ? (
                            <button
                              type="button"
                              aria-label={interested ? 'Withdraw interest' : "I'm interested"}
                              onClick={() => void handleToggleInterest(s)}
                              disabled={pendingSuggestionId === s.id}
                              className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[11px] font-bold transition-colors ${
                                interested
                                  ? 'border-[#00E096] bg-[#00E096] text-[#042318]'
                                  : 'border-white/20 text-white hover:bg-white/10'
                              }`}
                            >
                              <ThumbsUp className="h-3 w-3" />
                              <span>{count}</span>
                            </button>
                          ) : linkedMarket && onOpenMarket ? (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onOpenMarket(linkedMarket);
                              }}
                              className="inline-flex h-8 items-center gap-1 rounded-full bg-[#00E096] px-3 text-[11px] font-extrabold text-[#042318]"
                            >
                              <span>Trade</span>
                              <ArrowRight className="h-3 w-3" />
                            </button>
                          ) : (
                            <span className="text-[11px] font-bold text-white/50">
                              {count} {count === 1 ? 'vote' : 'votes'}
                            </span>
                          )}
                        </div>
                      </div>

                      {s.status === 'rejected' && s.rejectionReason && (
                        <div className="mt-2.5 rounded-[8px] border border-[#EF4444]/30 bg-[#EF4444]/10 px-3 py-2 text-[11px] text-[#F87171]">
                          <strong>Rejected:</strong> {s.rejectionReason}
                        </div>
                      )}

                      {s.status === 'needs_clarification' && s.clarificationRequest && (
                        <div className="mt-2.5 space-y-2 rounded-[8px] border border-[#FBBF24]/30 bg-[#FBBF24]/10 p-2.5 text-[11px]">
                          <div className="font-bold text-[#FBBF24]">
                            Clarification requested:
                          </div>
                          <p className="text-white/85">{s.clarificationRequest}</p>
                          {isSubmitter && (
                            <div className="flex gap-2">
                              <input
                                type="text"
                                value={clarifyReply[s.id] ?? ''}
                                onChange={(e) =>
                                  setClarifyReply((prev) => ({
                                    ...prev,
                                    [s.id]: e.target.value,
                                  }))
                                }
                                placeholder="Reply to reviewer..."
                                className="h-8 flex-1 rounded-full border border-white/20 bg-black/30 px-3 text-[11px] text-white placeholder:text-white/40 focus:border-[#00E096] focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => void handleClarifyReply(s.id)}
                                disabled={pendingSuggestionId === s.id}
                                className="h-8 rounded-full bg-[#00E096] px-3 text-[11px] font-extrabold text-[#042318]"
                              >
                                Send
                              </button>
                            </div>
                          )}
                        </div>
                      )}

                      <div className="mt-2.5 flex items-center justify-between border-t border-white/10 pt-2">
                        <button
                          type="button"
                          onClick={() => setExpandedId(expanded ? null : s.id)}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-white/60 hover:text-white"
                        >
                          <span>{expanded ? 'Hide details' : 'Details & history'}</span>
                          {expanded ? (
                            <ChevronUp className="h-3 w-3" />
                          ) : (
                            <ChevronDown className="h-3 w-3" />
                          )}
                        </button>
                        {canWithdraw && (
                          <button
                            type="button"
                            onClick={() => void handleWithdraw(s.id)}
                            disabled={pendingSuggestionId === s.id}
                            className="text-[11px] font-bold text-[#F87171] hover:underline"
                          >
                            Withdraw
                          </button>
                        )}
                      </div>

                      {expanded && (
                        <div className="mt-2.5 space-y-2 border-t border-white/10 pt-2.5 text-[11px] text-white/75">
                          <div>
                            <span className="font-bold text-white/55">Settlement source: </span>
                            {s.resolutionSource ? (
                              isSafeHttpUrl(s.resolutionSource) ? (
                                <a
                                  href={s.resolutionSource}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[#00E096] underline"
                                >
                                  {s.resolutionSource}
                                </a>
                              ) : (
                                <span>{s.resolutionSource}</span>
                              )
                            ) : (
                              <span>—</span>
                            )}
                          </div>
                          <div>
                            <span className="font-bold text-white/55">Criteria: </span>
                            <span>{s.determinationCriteria}</span>
                          </div>
                          {history.length > 0 && (
                            <div className="space-y-1 pt-1">
                              <div className="font-bold text-white/55">Status history</div>
                              {history.map((h) => (
                                <div key={h.id} className="text-[10px] text-white/60">
                                  <span className="font-semibold text-white/85">
                                    {statusText(h.toStatus)}
                                  </span>{' '}
                                  · {formatKigaliDate(h.createdAt, locale)}{' '}
                                  {formatKigaliTime(h.createdAt)}
                                  {h.note ? ` — ${h.note}` : ''}
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
