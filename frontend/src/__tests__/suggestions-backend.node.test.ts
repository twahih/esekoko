import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BackendAdapter } from '../api/adapters/backendAdapter';
import { loadApiConfig } from '../api/config/apiConfig';
import { HttpClient } from '../api/client/httpClient';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function suggestionRecord(overrides: Record<string, unknown> = {}) {
  return {
    id: 7,
    user_id: 12,
    author_name: 'Synthetic trader',
    question: 'Will Kigali host the BAL Finals in 2028?',
    description: 'Resolves yes if the official league schedule names Kigali.',
    category: 'Sports',
    determination_criteria: 'Use the official BAL schedule published for the season.',
    resolution_source: 'https://bal.nba.com',
    target_close_at: 1830290400,
    status: 'published',
    admin_note: null,
    clarification_response: null,
    published_market_id: 41,
    interest_count: 3,
    interested_by_me: true,
    history: [{
      id: 2,
      actor_id: 5,
      from_status: 'approved',
      to_status: 'published',
      note: 'Linked to the market created separately.',
      created: 1800000000,
    }],
    notes: [{
      id: 4,
      author_id: 5,
      author_name: 'Synthetic admin',
      body: 'Internal review note.',
      visibility: 'internal',
      created: 1800000010,
    }],
    created: 1799999000,
    updated: 1800000010,
    ...overrides,
  };
}

test('backend suggestion adapter maps records and uses the existing API contracts', async () => {
  const requests: Array<{ path: string; method: string; body: Record<string, unknown> | null }> = [];
  const fetchImpl = async (input: string, init?: RequestInit): Promise<Response> => {
    const url = new URL(input);
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string'
      ? JSON.parse(init.body) as Record<string, unknown>
      : null;
    requests.push({ path: `${url.pathname}${url.search}`, method, body });

    if (url.pathname === '/api/suggestions' && method === 'GET') {
      return jsonResponse({
        items: [suggestionRecord()],
        total: 1,
        page: 1,
        page_size: 100,
      });
    }
    if (url.pathname === '/api/suggestions' && method === 'POST') {
      return jsonResponse(suggestionRecord({ id: 8, status: 'submitted' }));
    }
    if (url.pathname.endsWith('/interest')) {
      return jsonResponse({ ok: true, interested_by_me: false, interest_count: 2 });
    }
    if (url.pathname === '/api/suggestions/7') {
      return jsonResponse(suggestionRecord({ status: 'approved' }));
    }
    return jsonResponse({ detail: 'Unexpected request' }, 404);
  };
  const config = loadApiConfig({
    mode: 'backend',
    baseUrl: 'http://suggestions.test',
    csrfEnabled: false,
  });
  const adapter = new BackendAdapter(new HttpClient(config, fetchImpl));

  const listed = await adapter.listSuggestions({ pagination: { page: 1, pageSize: 100 } });
  assert.equal(listed.ok, true);
  const suggestion = listed.data?.items[0];
  assert.equal(suggestion?.status, 'listed');
  assert.equal(suggestion?.submitterId, '12');
  assert.equal(suggestion?.interestCount, 3);
  assert.equal(suggestion?.interestedByMe, true);
  assert.equal(suggestion?.linkedMarketId, '41');
  assert.equal(suggestion?.history?.[0].toStatus, 'listed');
  assert.equal(suggestion?.notes?.[0].text, 'Internal review note.');

  const created = await adapter.createSuggestion?.({
    question: 'Will Kigali host the BAL Finals in 2028?',
    description: 'Resolves yes if the official league schedule names Kigali.',
    category: 'Sports',
    determinationCriteria: 'Use the official BAL schedule published for the season.',
    resolutionSource: 'https://bal.nba.com',
    closingDate: '2027-12-31',
  });
  assert.equal(created?.ok, true);
  assert.equal(created?.data?.id, '8');
  const createRequest = requests.find((request) => request.method === 'POST' && request.path === '/api/suggestions');
  assert.equal(createRequest?.body?.determination_criteria, 'Use the official BAL schedule published for the season.');
  assert.ok(typeof createRequest?.body?.target_close_at === 'number');

  const interest = await adapter.toggleSuggestionInterest?.('7');
  assert.deepEqual(interest?.data, { interestedByMe: false, interestCount: 2 });

  const updated = await adapter.updateSuggestion?.('7', {
    status: 'approved',
    adminNote: 'Approved for later market creation.',
    noteVisibility: 'internal',
  });
  assert.equal(updated?.data?.status, 'approved');
  const updateRequest = requests.find((request) => request.method === 'PATCH');
  assert.equal(updateRequest?.body?.status, 'approved');
  assert.equal(updateRequest?.body?.admin_note, 'Approved for later market creation.');
  assert.equal(updateRequest?.body?.note_visibility, 'internal');
});

test('backend suggestion adapter surfaces authorization failures', async () => {
  const adapter = new BackendAdapter(new HttpClient(
    loadApiConfig({
      mode: 'backend',
      baseUrl: 'http://suggestions.test',
      csrfEnabled: false,
    }),
    async () => jsonResponse({ detail: 'TOTP verification is required' }, 403)
  ));

  const result = await adapter.updateSuggestion?.('7', { status: 'approved' });
  assert.equal(result?.ok, false);
  assert.equal(result?.status, 403);
  assert.equal(result?.error, 'TOTP verification is required');
});
