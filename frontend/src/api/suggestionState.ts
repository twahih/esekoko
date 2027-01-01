import type { ExchangeApiAdapter } from './contracts';
import type { ApiResult } from './contracts';
import type { ExchangeState, MarketSuggestion } from '../types';

export async function fetchAllSuggestions(
  api: ExchangeApiAdapter
): Promise<ApiResult<MarketSuggestion[]>> {
  const items: MarketSuggestion[] = [];
  let page = 1;
  let total = 0;

  do {
    const result = await api.listSuggestions({
      pagination: { page, pageSize: 100 },
    });
    if (!result.ok || !result.data) {
      return {
        ok: false,
        error: result.error ?? 'Could not load suggestions.',
        status: result.status,
        source: result.source,
      };
    }

    items.push(...result.data.items);
    total = result.data.total;
    if (result.data.items.length === 0) break;
    page += 1;
  } while (items.length < total);

  return { ok: true, data: items, source: 'backend' };
}

export function replaceBackendSuggestions(
  state: ExchangeState,
  suggestions: MarketSuggestion[]
): ExchangeState {
  return {
    ...state,
    suggestions,
    suggestionHistory: suggestions.flatMap((suggestion) => suggestion.history ?? []),
    suggestionNotes: suggestions.flatMap((suggestion) => suggestion.notes ?? []),
    suggestionInterests: suggestions.flatMap((suggestion) =>
      suggestion.interestedByMe
        ? [{ suggestionId: suggestion.id, userId: state.user.id, createdAt: 0 }]
        : []
    ),
  };
}
