import { describe, expect, it } from 'bun:test';
import { HttpClient } from '../api/client/httpClient';
import { loadApiConfig } from '../api/config/apiConfig';
import { ControlApi } from '../control/controlApi';
import {
  EXCHANGE_CATEGORIES,
  mapSuggestionCategoryToExchange,
  SUGGESTION_TRANSITIONS,
} from '../control/format';
import { parseControlRoute } from '../control/routes';

describe('M2 — Control Centre Markets & Suggestions contracts', () => {
  it('includes all 7 exchange categories including Culture and Tech & business', () => {
    expect([...EXCHANGE_CATEGORIES]).toEqual([
      'Economy',
      'Sports',
      'Culture',
      'Weather & farming',
      'Finance',
      'Companies',
      'Tech & business',
    ]);
    expect(mapSuggestionCategoryToExchange('Tech & business')).toBe('Tech & business');
    expect(mapSuggestionCategoryToExchange('sports')).toBe('Sports');
    expect(mapSuggestionCategoryToExchange('Society')).toBe('Culture');
    expect(mapSuggestionCategoryToExchange('Banking & rates')).toBe('Finance');
  });

  it('mirrors backend suggestion transition rules accurately', () => {
    expect(SUGGESTION_TRANSITIONS.submitted).toContain('under_review');
    expect(SUGGESTION_TRANSITIONS.submitted).toContain('needs_clarification');
    expect(SUGGESTION_TRANSITIONS.approved).toEqual(['published', 'rejected']);
    expect(SUGGESTION_TRANSITIONS.rejected).toEqual([]);
    expect(SUGGESTION_TRANSITIONS.published).toEqual([]);
  });

  it('parses all M2 market and suggestion sub-routes cleanly', () => {
    expect(parseControlRoute('/control/markets').domain).toBe('markets');
    expect(parseControlRoute('/control/markets/new', '?suggestion_id=4&category=Tech+%26+business').section).toBe('new');
    expect(parseControlRoute('/control/markets/events').section).toBe('events');
    expect(parseControlRoute('/control/markets/nba').section).toBe('nba');
    expect(parseControlRoute('/control/markets/rpl').section).toBe('rpl');
    expect(parseControlRoute('/control/markets/42', '?tab=orderbook').entityId).toBe('42');
    expect(parseControlRoute('/control/suggestions/9').entityId).toBe('9');
  });

  it('binds all M2 Markets, Events, NBA, RPL, and Suggestions endpoints with CSRF', async () => {
    const seen: Array<{ method: string; url: string; csrf: string | null }> = [];
    const mockFetch = async (input: string, init?: RequestInit): Promise<Response> => {
      const headers = new Headers(init?.headers);
      seen.push({
        method: init?.method ?? 'GET',
        url: input,
        csrf: headers.get('X-CSRF-Token'),
      });
      if (input.endsWith('/api/csrf')) {
        return new Response(JSON.stringify({ token: 'm2-csrf' }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, items: [], page: { returned: 0, has_more: false, next_cursor: null } }), { status: 200 });
    };

    const api = new ControlApi(
      new HttpClient(loadApiConfig({ mode: 'backend', csrfEnabled: true }), mockFetch)
    );

    await api.listMarketsV2({ status: 'open', category: 'Tech & business', limit: 25 });
    await api.getMarketDetail(12);
    await api.createMarket({
      category: 'Tech & business',
      title: 'Will Rwanda launch 5G in Kigali by Q4 2027?',
      rules: 'Resolves YES upon official RURA announcement before end of 2027.',
      source: 'RURA',
      closes_at: 1800000000,
    });
    await api.pauseMarket(12);
    await api.closeMarket(12);
    await api.createEvent({ category: 'Economy', title: 'CPI Q1 2027', mutually_exclusive: true });
    await api.listNbaMarkets();
    await api.publishNbaMarkets({
      game_ids: [1, 2],
      fair_price: 50,
      spread: 6,
      size: 20,
      inventory_cap: 200,
      max_loss: 10000,
    });
    await api.listRplMatches();
    await api.runRplOperator({ target: 'fixtures', dry_run: true });
    await api.listSuggestions({ category: 'Tech & business', status: 'submitted' });
    await api.updateSuggestion(9, { status: 'under_review', admin_note: 'Reviewing source', note_visibility: 'internal' });

    const pairs = seen.map((s) => `${s.method} ${s.url.split('?')[0]}`);
    expect(pairs).toContain('GET /api/admin/v2/markets');
    expect(pairs).toContain('GET /api/markets/12');
    expect(pairs).toContain('POST /api/admin/markets');
    expect(pairs).toContain('POST /api/admin/markets/12/pause');
    expect(pairs).toContain('POST /api/admin/markets/12/close');
    expect(pairs).toContain('POST /api/admin/events');
    expect(pairs).toContain('GET /api/admin/nba/markets');
    expect(pairs).toContain('POST /api/admin/nba/markets/publish');
    expect(pairs).toContain('GET /api/rpl/matches');
    expect(pairs).toContain('POST /api/admin/sources/rpl/run');
    expect(pairs).toContain('GET /api/suggestions');
    expect(pairs).toContain('PATCH /api/suggestions/9');

    for (const mut of seen.filter((s) => ['POST', 'PUT', 'PATCH'].includes(s.method))) {
      expect(mut.csrf).toBe('m2-csrf');
    }
  });

  it('binds draft publish, wording suggestion, and bulk publish endpoints with CSRF', async () => {
    const seen: Array<{ method: string; url: string; body: string | null; csrf: string | null }> = [];
    const mockFetch = async (input: string, init?: RequestInit): Promise<Response> => {
      const headers = new Headers(init?.headers);
      seen.push({
        method: init?.method ?? 'GET',
        url: input,
        body: typeof init?.body === 'string' ? init.body : null,
        csrf: headers.get('X-CSRF-Token'),
      });
      if (input.endsWith('/api/csrf')) {
        return new Response(JSON.stringify({ token: 'pub-csrf' }), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, market_id: 38, suggestion: {} }), { status: 200 });
    };

    const api = new ControlApi(
      new HttpClient(loadApiConfig({ mode: 'backend', csrfEnabled: true }), mockFetch)
    );

    await api.suggestMarketWording(38);
    await api.publishMarket(38, { publish_mode: 'open_now', closes_at: 1800000000, review_wording: true });
    await api.bulkMarketLifecycle({
      market_ids: [38, 15],
      action: 'publish',
      reason: 'Verified drafts ready to open',
    });

    expect(seen.map((s) => `${s.method} ${s.url.split('?')[0]}`)).toEqual([
      'GET /api/admin/markets/38/wording-suggestion',
      'GET /api/csrf',
      'POST /api/admin/markets/38/publish',
      'POST /api/admin/v2/markets/bulk-lifecycle',
    ]);
    expect(JSON.parse(seen[2].body ?? '{}').publish_mode).toBe('open_now');
    expect(JSON.parse(seen[3].body ?? '{}').action).toBe('publish');
    expect(seen[2].csrf).toBe('pub-csrf');
    expect(seen[3].csrf).toBe('pub-csrf');
  });
});
