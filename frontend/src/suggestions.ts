import type {
  AppNotification,
  Category,
  ExchangeState,
  Market,
  MarketSuggestion,
  SuggestionCategory,
  SuggestionStatus,
} from './types';
import { PAYOUT } from './shared/stateSelectors';

export const SUGGESTION_CATEGORIES: SuggestionCategory[] = [
  'Politics',
  'Economy',
  'Sports',
  'Business',
  'Technology',
  'Society',
  'Other',
];

export const INTEREST_ALLOWED_STATUSES: SuggestionStatus[] = [
  'submitted',
  'under_review',
  'needs_clarification',
  'approved',
];

/** Strict allowed administrative/submitter transitions matching the lifecycle spec */
export const ALLOWED_TRANSITIONS: Record<SuggestionStatus, SuggestionStatus[]> = {
  submitted: ['under_review', 'needs_clarification', 'approved', 'rejected', 'withdrawn'],
  under_review: ['needs_clarification', 'approved', 'rejected', 'withdrawn'],
  needs_clarification: ['under_review', 'approved', 'rejected', 'withdrawn'],
  approved: ['listed', 'rejected'],
  rejected: [],
  listed: [],
  withdrawn: [],
};

const STOP_WORDS = new Set([
  'the',
  'and',
  'for',
  'will',
  'with',
  'that',
  'this',
  'from',
  'into',
  'more',
  'than',
  'over',
  'under',
  'before',
  'after',
  'above',
  'below',
  'have',
  'what',
  'when',
  'does',
  'been',
  'rwanda',
]);

function tokenize(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 3 && !STOP_WORDS.has(w))
  );
}

function similarity(a: string, b: string): number {
  const normA = a.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const normB = b.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  if (!normA || !normB) return 0;
  if (normA === normB) return 1;
  const setA = tokenize(a);
  const setB = tokenize(b);
  if (setA.size === 0 || setB.size === 0) return 0;
  let overlap = 0;
  for (const w of setA) {
    if (setB.has(w)) overlap++;
  }
  const union = setA.size + setB.size - overlap;
  return union === 0 ? 0 : overlap / union;
}

export interface DuplicateMatch {
  kind: 'market' | 'suggestion';
  id: string;
  title: string;
  score: number;
  status: string;
}

export function findDuplicates(
  state: ExchangeState,
  question: string,
  excludeSuggestionId?: string
): DuplicateMatch[] {
  if (question.trim().length < 12) return [];
  const matches: DuplicateMatch[] = [];

  for (const m of state.markets) {
    const score = Math.max(
      similarity(question, m.title.en),
      similarity(question, m.title.rw),
      similarity(question, m.title.fr)
    );
    if (score >= 0.45) {
      matches.push({
        kind: 'market',
        id: m.id,
        title: m.title.en,
        score,
        status: m.status,
      });
    }
  }

  for (const s of state.suggestions) {
    if (s.id === excludeSuggestionId || s.status === 'withdrawn') continue;
    const score = similarity(question, s.question);
    if (score >= 0.45) {
      matches.push({
        kind: 'suggestion',
        id: s.id,
        title: s.question,
        score,
        status: s.status,
      });
    }
  }

  return matches.sort((a, b) => b.score - a.score).slice(0, 4);
}

/** Derived interest count from suggestionInterests table (never a mutable counter!) */
export function getInterestCount(state: ExchangeState, suggestionId: string): number {
  const suggestion = state.suggestions.find((item) => item.id === suggestionId);
  if (suggestion?.interestCount !== undefined) return suggestion.interestCount;
  let count = 0;
  for (const i of state.suggestionInterests) {
    if (i.suggestionId === suggestionId) count++;
  }
  return count;
}

export function hasUserExpressedInterest(
  state: ExchangeState,
  suggestionId: string,
  userId: string
): boolean {
  const suggestion = state.suggestions.find((item) => item.id === suggestionId);
  if (suggestion?.interestedByMe !== undefined) return suggestion.interestedByMe;
  return state.suggestionInterests.some(
    (i) => i.suggestionId === suggestionId && i.userId === userId
  );
}

export interface SuggestionInput {
  question: string;
  description: string;
  category: SuggestionCategory;
  closingDate?: string;
  resolutionSource?: string;
  determinationCriteria: string;
}

export interface SuggestionActionResult {
  ok: boolean;
  error?: string;
  suggestion?: MarketSuggestion;
  duplicates?: DuplicateMatch[];
  state: ExchangeState;
}

export function submitSuggestion(
  prevState: ExchangeState,
  input: SuggestionInput
): SuggestionActionResult {
  if (!prevState.user.signedIn) {
    return { ok: false, error: 'Sign in required to submit a market suggestion.', state: prevState };
  }

  const question = input.question.trim();
  const description = input.description.trim();
  const determinationCriteria = input.determinationCriteria.trim();
  const resolutionSource = input.resolutionSource?.trim() || undefined;
  const closingDate = input.closingDate?.trim() || undefined;

  if (question.length < 15 || !question.endsWith('?')) {
    return {
      ok: false,
      error: 'Please enter a clear Yes/No question (at least 15 characters) ending with a question mark.',
      state: prevState,
    };
  }
  if (description.length < 20) {
    return {
      ok: false,
      error: 'Please provide a short description and rationale (at least 20 characters).',
      state: prevState,
    };
  }
  if (!resolutionSource || resolutionSource.length < 3) {
    return {
      ok: false,
      error: 'Please provide an official settlement source.',
      state: prevState,
    };
  }
  if (!closingDate) {
    return {
      ok: false,
      error: 'Please pick a close date for this market.',
      state: prevState,
    };
  }
  if (determinationCriteria.length < 20) {
    return {
      ok: false,
      error: 'Please explain how the outcome can be objectively determined (at least 20 characters).',
      state: prevState,
    };
  }
  if (!SUGGESTION_CATEGORIES.includes(input.category)) {
    return { ok: false, error: 'Please select a valid category.', state: prevState };
  }

  const now = Date.now();
  // Lightweight submission throttling: max 1 suggestion per 15 seconds per user
  const recent = prevState.suggestions.find(
    (s) => s.submitterId === prevState.user.id && now - s.createdAt < 15_000
  );
  if (recent) {
    return {
      ok: false,
      error: 'Please wait a few seconds before submitting another suggestion.',
      state: prevState,
    };
  }

  const exactDup = findDuplicates(prevState, question).filter((d) => d.score >= 0.8);
  if (exactDup.length > 0) {
    return {
      ok: false,
      error: 'A very similar market or suggestion already exists.',
      duplicates: exactDup,
      state: prevState,
    };
  }

  const suggestionId = `sug_${now}_${Math.floor(Math.random() * 10000)}`;
  const suggestion: MarketSuggestion = {
    id: suggestionId,
    question,
    description,
    category: input.category,
    closingDate,
    resolutionSource,
    determinationCriteria,
    submitterId: prevState.user.id,
    submitterName: prevState.user.name,
    status: 'submitted',
    createdAt: now,
    updatedAt: now,
  };

  return {
    ok: true,
    suggestion,
    state: {
      ...prevState,
      suggestions: [suggestion, ...prevState.suggestions],
      suggestionHistory: [
        {
          id: `sh_${now}_${Math.floor(Math.random() * 10000)}`,
          suggestionId,
          actorId: prevState.user.id,
          actorName: prevState.user.name,
          fromStatus: null,
          toStatus: 'submitted',
          note: 'Suggestion submitted.',
          createdAt: now,
        },
        ...prevState.suggestionHistory,
      ],
    },
  };
}

export function toggleInterest(
  prevState: ExchangeState,
  suggestionId: string
): { ok: boolean; error?: string; added?: boolean; state: ExchangeState } {
  if (!prevState.user.signedIn) {
    return { ok: false, error: 'Sign in to register your interest.', state: prevState };
  }
  const suggestion = prevState.suggestions.find((s) => s.id === suggestionId);
  if (!suggestion) {
    return { ok: false, error: 'Suggestion not found.', state: prevState };
  }

  const already = prevState.suggestionInterests.some(
    (i) => i.suggestionId === suggestionId && i.userId === prevState.user.id
  );

  if (already) {
    return {
      ok: true,
      added: false,
      state: {
        ...prevState,
        suggestionInterests: prevState.suggestionInterests.filter(
          (i) => !(i.suggestionId === suggestionId && i.userId === prevState.user.id)
        ),
      },
    };
  }

  if (!INTEREST_ALLOWED_STATUSES.includes(suggestion.status)) {
    return {
      ok: false,
      error: 'Interest cannot be expressed on rejected, withdrawn, or listed suggestions.',
      state: prevState,
    };
  }

  return {
    ok: true,
    added: true,
    state: {
      ...prevState,
      suggestionInterests: [
        ...prevState.suggestionInterests,
        { suggestionId, userId: prevState.user.id, createdAt: Date.now() },
      ],
    },
  };
}

export function withdrawSuggestion(
  prevState: ExchangeState,
  suggestionId: string
): SuggestionActionResult {
  if (!prevState.user.signedIn) {
    return { ok: false, error: 'Sign in required.', state: prevState };
  }
  const suggestion = prevState.suggestions.find((s) => s.id === suggestionId);
  if (!suggestion) return { ok: false, error: 'Suggestion not found.', state: prevState };
  if (suggestion.submitterId !== prevState.user.id) {
    return { ok: false, error: 'Only the submitter can withdraw this suggestion.', state: prevState };
  }
  if (!ALLOWED_TRANSITIONS[suggestion.status].includes('withdrawn')) {
    return {
      ok: false,
      error: 'This suggestion can no longer be withdrawn.',
      state: prevState,
    };
  }

  const now = Date.now();
  const updated: MarketSuggestion = {
    ...suggestion,
    status: 'withdrawn',
    updatedAt: now,
  };

  return {
    ok: true,
    suggestion: updated,
    state: {
      ...prevState,
      suggestions: prevState.suggestions.map((s) => (s.id === suggestionId ? updated : s)),
      suggestionHistory: [
        {
          id: `sh_${now}_${Math.floor(Math.random() * 10000)}`,
          suggestionId,
          actorId: prevState.user.id,
          actorName: prevState.user.name,
          fromStatus: suggestion.status,
          toStatus: 'withdrawn',
          note: 'Withdrawn by submitter.',
          createdAt: now,
        },
        ...prevState.suggestionHistory,
      ],
    },
  };
}

export function respondToClarification(
  prevState: ExchangeState,
  suggestionId: string,
  responseText: string
): SuggestionActionResult {
  if (!prevState.user.signedIn) return { ok: false, error: 'Sign in required.', state: prevState };
  const clean = responseText.trim();
  if (clean.length < 10) {
    return {
      ok: false,
      error: 'Please write a brief clarification (at least 10 characters).',
      state: prevState,
    };
  }
  const suggestion = prevState.suggestions.find((s) => s.id === suggestionId);
  if (!suggestion) return { ok: false, error: 'Suggestion not found.', state: prevState };
  if (suggestion.submitterId !== prevState.user.id) {
    return { ok: false, error: 'Only the submitter can respond.', state: prevState };
  }
  if (suggestion.status !== 'needs_clarification') {
    return { ok: false, error: 'This suggestion is not awaiting clarification.', state: prevState };
  }

  const now = Date.now();
  const updated: MarketSuggestion = {
    ...suggestion,
    submitterResponse: clean,
    status: 'under_review',
    updatedAt: now,
  };

  return {
    ok: true,
    suggestion: updated,
    state: {
      ...prevState,
      suggestions: prevState.suggestions.map((s) => (s.id === suggestionId ? updated : s)),
      suggestionHistory: [
        {
          id: `sh_${now}_${Math.floor(Math.random() * 10000)}`,
          suggestionId,
          actorId: prevState.user.id,
          actorName: prevState.user.name,
          fromStatus: 'needs_clarification',
          toStatus: 'under_review',
          note: `Submitter clarification: ${clean}`,
          createdAt: now,
        },
        ...prevState.suggestionHistory,
      ],
    },
  };
}

function makeNotification(
  userId: string,
  suggestionId: string,
  title: string,
  body: string,
  now: number
): AppNotification {
  return {
    id: `notif_${now}_${Math.floor(Math.random() * 10000)}`,
    userId,
    suggestionId,
    title,
    body,
    read: false,
    createdAt: now,
  };
}

export function transitionSuggestionStatus(
  prevState: ExchangeState,
  suggestionId: string,
  toStatus: SuggestionStatus,
  note: string = ''
): SuggestionActionResult {
  if (!prevState.user.signedIn || !prevState.user.isAdmin) {
    return { ok: false, error: 'Administrator authorisation required.', state: prevState };
  }
  const suggestion = prevState.suggestions.find((s) => s.id === suggestionId);
  if (!suggestion) return { ok: false, error: 'Suggestion not found.', state: prevState };
  if (!ALLOWED_TRANSITIONS[suggestion.status].includes(toStatus)) {
    return {
      ok: false,
      error: `Transition from ${suggestion.status} to ${toStatus} is not permitted.`,
      state: prevState,
    };
  }
  const cleanNote = note.trim();
  if (toStatus === 'rejected' && cleanNote.length < 5) {
    return { ok: false, error: 'A rejection reason is required.', state: prevState };
  }
  if (toStatus === 'needs_clarification' && cleanNote.length < 5) {
    return { ok: false, error: 'Please explain what clarification is needed.', state: prevState };
  }

  const now = Date.now();
  const updated: MarketSuggestion = {
    ...suggestion,
    status: toStatus,
    rejectionReason: toStatus === 'rejected' ? cleanNote : suggestion.rejectionReason,
    clarificationRequest:
      toStatus === 'needs_clarification' ? cleanNote : suggestion.clarificationRequest,
    updatedAt: now,
  };

  const notifTitleMap: Partial<Record<SuggestionStatus, string>> = {
    under_review: 'Suggestion under review',
    needs_clarification: 'Clarification requested',
    approved: 'Suggestion approved',
    rejected: 'Suggestion not accepted',
  };

  const notifTitle = notifTitleMap[toStatus];
  const notifications = notifTitle
    ? [
        makeNotification(
          suggestion.submitterId,
          suggestionId,
          notifTitle,
          cleanNote ? `${suggestion.question} — ${cleanNote}` : suggestion.question,
          now
        ),
        ...prevState.notifications,
      ]
    : prevState.notifications;

  return {
    ok: true,
    suggestion: updated,
    state: {
      ...prevState,
      suggestions: prevState.suggestions.map((s) => (s.id === suggestionId ? updated : s)),
      suggestionHistory: [
        {
          id: `sh_${now}_${Math.floor(Math.random() * 10000)}`,
          suggestionId,
          actorId: prevState.user.id,
          actorName: prevState.user.name,
          fromStatus: suggestion.status,
          toStatus,
          note: cleanNote || `Status updated to ${toStatus}.`,
          createdAt: now,
        },
        ...prevState.suggestionHistory,
      ],
      notifications,
    },
  };
}

export function addAdminReviewNote(
  prevState: ExchangeState,
  suggestionId: string,
  text: string
): SuggestionActionResult {
  if (!prevState.user.signedIn || !prevState.user.isAdmin) {
    return { ok: false, error: 'Administrator authorisation required.', state: prevState };
  }
  const clean = text.trim();
  if (clean.length < 3) {
    return { ok: false, error: 'Note cannot be empty.', state: prevState };
  }
  const now = Date.now();
  return {
    ok: true,
    state: {
      ...prevState,
      suggestionNotes: [
        {
          id: `sn_${now}_${Math.floor(Math.random() * 10000)}`,
          suggestionId,
          adminId: prevState.user.id,
          adminName: prevState.user.name,
          text: clean,
          createdAt: now,
        },
        ...prevState.suggestionNotes,
      ],
    },
  };
}

function mapSuggestionCategoryToMarketCategory(cat: SuggestionCategory): Category {
  if (cat === 'Economy') return 'Economy';
  if (cat === 'Sports') return 'Sports';
  if (cat === 'Society') return 'Culture';
  if (cat === 'Business' || cat === 'Technology') return 'Companies';
  return 'Economy';
}

export function convertSuggestionToMarket(
  prevState: ExchangeState,
  suggestionId: string,
  params: {
    marketCategory: Category;
    source: string;
    closesDate: string;
    initialYesPrice: number;
  }
): { ok: boolean; error?: string; market?: Market; state: ExchangeState } {
  if (!prevState.user.signedIn || !prevState.user.isAdmin) {
    return { ok: false, error: 'Administrator authorisation required.', state: prevState };
  }
  const suggestion = prevState.suggestions.find((s) => s.id === suggestionId);
  if (!suggestion) return { ok: false, error: 'Suggestion not found.', state: prevState };
  if (suggestion.status !== 'approved') {
    return {
      ok: false,
      error: 'Only approved suggestions can be converted into markets.',
      state: prevState,
    };
  }

  const now = Date.now();
  const closesAt = params.closesDate
    ? new Date(params.closesDate).getTime()
    : now + 90 * 86400 * 1000;
  const fairYes = Math.max(10, Math.min(90, Math.round(params.initialYesPrice || 50)));
  const marketId = `community_${now}`;
  const cat = params.marketCategory || mapSuggestionCategoryToMarketCategory(suggestion.category);

  const market: Market = {
    id: marketId,
    category: cat,
    title: {
      en: suggestion.question,
      rw: suggestion.question,
      fr: suggestion.question,
    },
    rules: {
      en: suggestion.determinationCriteria,
      rw: suggestion.determinationCriteria,
      fr: suggestion.determinationCriteria,
    },
    source: params.source.trim() || suggestion.resolutionSource || 'Official public source',
    closesAt,
    latestDeterminationAt: closesAt + 60 * 86400 * 1000,
    delayPolicy: 'Follow the published market rules and wait up to 60 days after closing.',
    revisionPolicy: 'Use the first official publication unless the rules say otherwise.',
    cancellationPolicy: 'Void if the event is cancelled and the rules do not define another outcome.',
    status: 'open',
    volumeContracts: 0,
    lastYesPrice: fairYes,
    clarifications: [],
    history: [
      { ts: now - 3600_000, yes: fairYes },
      { ts: now, yes: fairYes },
    ],
  };

  // Seed initial resting maker depth so the new market is immediately quotable
  const makerOrders = [
    {
      id: `mk_${marketId}_y_0`,
      userId: 'house_liquidity_maker',
      marketId,
      side: 'yes' as const,
      price: Math.max(1, fairYes - 2),
      qty: 200,
      remaining: 200,
      status: 'open' as const,
      createdAt: now,
    },
    {
      id: `mk_${marketId}_n_0`,
      userId: 'house_liquidity_maker',
      marketId,
      side: 'no' as const,
      price: Math.max(1, PAYOUT - fairYes - 2),
      qty: 200,
      remaining: 200,
      status: 'open' as const,
      createdAt: now,
    },
  ];

  const updatedSuggestion: MarketSuggestion = {
    ...suggestion,
    status: 'listed',
    linkedMarketId: marketId,
    convertedByAdminId: prevState.user.id,
    convertedByAdminName: prevState.user.name,
    updatedAt: now,
  };

  return {
    ok: true,
    market,
    state: {
      ...prevState,
      markets: [market, ...prevState.markets],
      orders: [...prevState.orders, ...makerOrders],
      suggestions: prevState.suggestions.map((s) =>
        s.id === suggestionId ? updatedSuggestion : s
      ),
      suggestionHistory: [
        {
          id: `sh_${now}_${Math.floor(Math.random() * 10000)}`,
          suggestionId,
          actorId: prevState.user.id,
          actorName: prevState.user.name,
          fromStatus: 'approved',
          toStatus: 'listed',
          note: `Converted into tradable market (${marketId}) by ${prevState.user.name}.`,
          createdAt: now,
        },
        ...prevState.suggestionHistory,
      ],
      notifications: [
        makeNotification(
          suggestion.submitterId,
          suggestionId,
          'Suggestion listed as a market',
          `${suggestion.question} is now live for trading on Esekoko.`,
          now
        ),
        ...prevState.notifications,
      ],
    },
  };
}
