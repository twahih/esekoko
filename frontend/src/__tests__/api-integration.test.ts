import { describe, expect, it } from 'bun:test';
import { createInitialState, switchDemoAccount } from '../engine';
import { HttpClient, ApiError } from '../api/client/httpClient';
import { BackendAdapter, mapBackendGovernance, mapBackendMarket, mapBackendNotification } from '../api/adapters/backendAdapter';
import { MockAdapter } from '../api/adapters/mockAdapter';
import { createExchangeServices } from '../api/services';
import { loadApiConfig } from '../api/config/apiConfig';
import { resolveFeatureFlags } from '../api/config/featureFlags';
import { RealtimeClient } from '../api/realtime/realtimeClient';
import { applyBackendAccountSnapshot } from '../api/syncBackendState';
import type { ExchangeEvent } from '../api/realtime/eventTypes';
import {
  buildLiveScoreboardTicker,
  extractBackendStandings,
  mapBackendNbaGame,
} from '../sports/nbaBackendBridge';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('API Config, Feature Flags & Safety Guards', () => {
  it('enforces play-money safety flags across mock and backend modes', () => {
    const mockCfg = loadApiConfig({ mode: 'mock' });
    expect(mockCfg.playMoneyOnly).toBe(true);
    expect(mockCfg.csrfEnabled).toBe(false);
    expect(mockCfg.realtime.sseUrl).toBe('/api/markets/stream');

    const backendCfg = loadApiConfig({ mode: 'backend', baseUrl: 'http://localhost:8000' });
    expect(backendCfg.playMoneyOnly).toBe(true);

    const mockFlags = resolveFeatureFlags('mock');
    expect(mockFlags.liveCoreExchange).toBe(false);
    expect(mockFlags.liveNotifications).toBe(false);
    expect(mockFlags.liveRealtimeStream).toBe(false);
    expect(mockFlags.realMoneyEnabled).toBe(false);

    const backendFlags = resolveFeatureFlags('backend');
    expect(backendFlags.liveCoreExchange).toBe(true);
    expect(backendFlags.liveNotifications).toBe(true);
    expect(backendFlags.liveRealtimeStream).toBe(true);
    expect(backendFlags.liveSuggestions).toBe(true);
    expect(backendFlags.liveMultiRailPayments).toBe(true);
    expect(backendFlags.enableAdminPortalModules).toBe(true);
    expect(backendFlags.enablePhoneVerification).toBe(true);
    expect(backendFlags.enablePasswordReset).toBe(true);
    expect(backendFlags.realMoneyEnabled).toBe(false);
  });

  it('routes core, notifications, and suggestions to appropriate adapters', () => {
    const state = createInitialState();
    const mockServices = createExchangeServices({
      getState: () => state,
      configOverrides: { mode: 'mock' },
    });
    expect(mockServices.core.kind).toBe('mock');
    expect(mockServices.notifications.kind).toBe('mock');
    expect(mockServices.suggestions.kind).toBe('mock');

    const backendServices = createExchangeServices({
      getState: () => state,
      configOverrides: { mode: 'backend', baseUrl: 'http://localhost:8000' },
    });
    expect(backendServices.core.kind).toBe('backend');
    expect(backendServices.notifications.kind).toBe('backend');
    expect(backendServices.suggestions.kind).toBe('backend');
  });
});

describe('HttpClient CSRF Bootstrap, Retry & Error Handling', () => {
  it('bootstraps CSRF token once, attaches X-CSRF-Token on mutations, and retries on 403 CSRF mismatch', async () => {
    const calls: Array<{ url: string; method: string; csrfHeader: string | null }> = [];
    let csrfCounter = 0;

    const client = new HttpClient(
      loadApiConfig({ mode: 'backend', baseUrl: 'http://localhost:8000', csrfEnabled: true }),
      async (url, init) => {
        const method = init?.method ?? 'GET';
        const headers = new Headers(init?.headers);
        const tokenHeader = headers.get('X-CSRF-Token');
        calls.push({ url, method, csrfHeader: tokenHeader });

        if (url.endsWith('/api/csrf')) {
          csrfCounter += 1;
          return jsonResponse({ token: `csrf_${csrfCounter}` });
        }

        if (url.endsWith('/api/orders') && tokenHeader === 'csrf_1') {
          return jsonResponse({ detail: 'Invalid CSRF token' }, 403);
        }

        return jsonResponse({ ok: true, id: 42 });
      }
    );

    const firstRes = await client.post<{ ok: boolean; id: number }>('/api/orders', { side: 'yes' });
    expect(firstRes.ok).toBe(true);
    expect(csrfCounter).toBe(2);
    expect(calls.map((c) => `${c.method}:${c.csrfHeader}`)).toEqual([
      'GET:null',
      'POST:csrf_1',
      'GET:null',
      'POST:csrf_2',
    ]);

    const secondRes = await client.put<{ ok: boolean }>('/api/admin/connectors/1', { name: 'A' });
    expect(secondRes.ok).toBe(true);
    expect(csrfCounter).toBe(2);
    expect(calls[calls.length - 1]?.csrfHeader).toBe('csrf_2');
  });

  it('retries safe GET requests on transient 503 and exposes typed ApiError', async () => {
    let attempts = 0;
    const client = new HttpClient(
      loadApiConfig({
        mode: 'backend',
        baseUrl: 'http://localhost:8000',
        retryAttempts: 2,
        retryBaseDelayMs: 5,
      }),
      async () => {
        attempts += 1;
        if (attempts < 2) return jsonResponse({ detail: 'Temporarily busy' }, 503);
        return jsonResponse({ status: 'healthy', database: { wal: true } });
      }
    );

    const health = await client.get<{ status: string }>('/api/health');
    expect(health.status).toBe('healthy');
    expect(attempts).toBe(2);

    const failClient = new HttpClient(
      loadApiConfig({ mode: 'backend', baseUrl: 'http://localhost:8000', retryAttempts: 0 }),
      async () => jsonResponse({ detail: 'Forbidden role', code: 'forbidden' }, 403)
    );
    await expect(failClient.get('/api/admin/dashboard')).rejects.toBeInstanceOf(ApiError);
  });
});

describe('BackendAdapter Contract Bindings & Domain Mapping', () => {
  it('maps trilingual backend markets and live notification payloads cleanly', () => {
    const market = mapBackendMarket({
      id: 7,
      event_id: 2,
      category: 'Economy',
      title: 'Fallback title',
      title_rw: 'Umutwe mu Kinyarwanda',
      title_en: 'English Market Title',
      title_fr: 'Titre Francais',
      rules: 'Exact rule',
      source: 'BNR',
      closes_at: 1800000000,
      open_at: 1700000000,
      expected_publication_at: null,
      latest_determination_at: null,
      delay_policy: '',
      revision_policy: '',
      cancellation_policy: '',
      void_due: 0,
      outcome: null,
      evidence: null,
      event_title: 'Macro',
      event_mutually_exclusive: false,
      status: 'open',
      volume: 1200,
      last: 64,
      ask_yes: 65,
      ask_no: 36,
    });
    expect(market.id).toBe('7');
    expect(market.title.rw).toBe('Umutwe mu Kinyarwanda');
    expect(market.title.fr).toBe('Titre Francais');
    expect(market.lastYesPrice).toBe(64);

    const notif = mapBackendNotification({
      id: 'n1',
      type: 'filled',
      market_id: 7,
      title: 'BNR CBR',
      created: 1700000500,
      quantity: 12,
      price: 60,
    });
    expect(notif.marketId).toBe('7');
    expect(notif.title).toBe('Order filled');
    expect(notif.body).toContain('Filled 12 contracts @ RWF 60');
  });

  it('binds phone verification, password reset, admin TOTP login, dashboard, and multi-rail deposit', async () => {
    const requests: Array<{ path: string; body?: unknown }> = [];
    const http = new HttpClient(
      loadApiConfig({ mode: 'backend', baseUrl: 'http://localhost:8000', csrfEnabled: false }),
      async (url, init) => {
        const path = new URL(url).pathname;
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        requests.push({ path, body });
        if (path === '/api/phone-verification/start') return jsonResponse({ ok: true, code: '123456' });
        if (path === '/api/password-reset/request') return jsonResponse({ ok: true, token: 'RST-99' });
        if (path === '/api/admin/login') return jsonResponse({ ok: true, role: 'owner' });
        if (path === '/api/admin/dashboard') {
          return jsonResponse({
            active_users: 10,
            volume: 200,
            open_interest: 50,
            fees: 400,
            bot_profit_loss: 1200,
            pending_tasks: { kyc: 1 },
            integrations: {},
            ledger: { zero_sum: true, balances_match: true, user_mismatches: 0, system_mismatches: 0 },
          });
        }
        return jsonResponse({ ok: true });
      }
    );

    const adapter = new BackendAdapter(http);
    const startRes = await adapter.startPhoneVerification();
    expect(startRes.ok && startRes.data?.code).toBe('123456');

    const resetRes = await adapter.requestPasswordReset('0788000001');
    expect(resetRes.ok && resetRes.data?.token).toBe('RST-99');

    const adminRes = await adapter.adminLogin({
      phone: '0788000099',
      password: 'secret',
      totpCode: '654321',
    });
    expect(adminRes.ok && adminRes.data?.role).toBe('owner');
    expect(requests.find((r) => r.path === '/api/admin/login')?.body).toEqual({
      phone: '0788000099',
      password: 'secret',
      totp_code: '654321',
    });

    const dash = await adapter.adminDashboard();
    expect(dash.ok && dash.data?.ledger.zero_sum).toBe(true);

    const airtelRes = await adapter.deposit({ amount: 5000, method: 'airtel' });
    expect(airtelRes.ok).toBe(true);
    expect(requests.find((r) => r.path === '/api/deposit')?.body).toEqual({
      amount: 5000,
      rail: 'airtel',
      method: 'airtel',
      account_hint: '',
    });
  });

  it('maps viewer dispute flags and forwards optional trilingual market/clarification fields', async () => {
    const gov = mapBackendGovernance({
      id: 9,
      event_id: null,
      category: 'Economy',
      title: 'Test Market',
      rules: 'Exact rule text here.',
      source: 'BNR',
      closes_at: 1800000000,
      open_at: 0,
      expected_publication_at: null,
      latest_determination_at: null,
      delay_policy: 'Follow rules',
      revision_policy: 'First release',
      cancellation_policy: 'Void',
      void_due: 0,
      outcome: null,
      evidence: null,
      event_title: null,
      event_mutually_exclusive: false,
      status: 'determined',
      volume: 100,
      last: 55,
      ask_yes: 56,
      ask_no: 45,
      book: { yes: [], no: [] },
      history: [],
      determination: null,
      viewer_has_traded: true,
      viewer_disputed: false,
      can_dispute: true,
      disputes: [],
      adjustments: [],
      clarifications: [],
      audit: [],
    });
    expect(gov.viewerHasTraded).toBe(true);
    expect(gov.viewerDisputed).toBe(false);
    expect(gov.canDispute).toBe(true);

    const captured: Array<{ path: string; body: Record<string, unknown> }> = [];
    const http = new HttpClient(
      loadApiConfig({ mode: 'backend', baseUrl: 'http://localhost:8000', csrfEnabled: false }),
      async (url, init) => {
        captured.push({
          path: new URL(url).pathname,
          body: init?.body ? JSON.parse(String(init.body)) : {},
        });
        return jsonResponse({ id: 101, status: 'draft' });
      }
    );
    const adapter = new BackendAdapter(http);
    await adapter.adminCreateMarket({
      category: 'Economy',
      title: 'Will inflation drop below 5%?',
      titleRw: 'Ibiciro bizagabanuka munsi ya 5%?',
      titleFr: 'L’inflation descendra-t-elle sous 5 % ?',
      rules: 'Official NISR urban CPI release decides this market.',
      rulesRw: 'Itangazo rya NISR ni ryo rirebwa.',
      source: 'NISR',
      closesAtMs: 1800000000000,
    });
    await adapter.adminAddClarification(101, 'Clarified release date', {
      textRw: 'Itariki y’itangazo yasobanuwe',
    });

    expect(captured[0].body.title_rw).toBe('Ibiciro bizagabanuka munsi ya 5%?');
    expect(captured[0].body.title_fr).toBe('L’inflation descendra-t-elle sous 5 % ?');
    expect(captured[0].body.rules_rw).toBe('Itangazo rya NISR ni ryo rirebwa.');
    expect(captured[1].body.text_rw).toBe('Itariki y’itangazo yasobanuwe');
  });
});

describe('MockAdapter Scenarios, Two-Admin Governance & Risk Controls', () => {
  it('supports scenario modes (error / empty / normal) cleanly', async () => {
    let state = createInitialState();
    const adapter = new MockAdapter(
      () => state,
      (next) => {
        state = next;
      }
    );

    adapter.setScenario('error');
    const errRes = await adapter.listMarkets();
    expect(errRes.ok).toBe(false);
    expect(errRes.status).toBe(503);

    adapter.setScenario('empty');
    const emptySuggestions = await adapter.listSuggestions();
    expect(emptySuggestions.ok && emptySuggestions.data?.items.length).toBe(0);

    adapter.setScenario('normal');
    const normalMarkets = await adapter.listMarkets();
    expect(normalMarkets.ok && (normalMarkets.data?.length ?? 0) > 0).toBe(true);
  });

  it('requires authentication on protected actions until signed in, then enforces verification, stop, and 2-admin determination', async () => {
    let state = createInitialState();
    expect(state.user.signedIn).toBe(false);
    const adapter = new MockAdapter(
      () => state,
      (next) => {
        state = next;
      }
    );

    const unauthVerify = await adapter.verifyPhone('123456');
    expect(unauthVerify.ok).toBe(false);
    expect(unauthVerify.status).toBe(401);

    const unauthOrder = await adapter.placeOrder({
      marketId: state.markets[0].id,
      side: 'yes',
      price: 50,
      qty: 1,
    });
    expect(unauthOrder.ok).toBe(false);
    expect(unauthOrder.status).toBe(401);

    // Authenticate as Demo Trader
    state = switchDemoAccount(state, 'demo_trader');
    expect(state.user.signedIn).toBe(true);

    const badVerify = await adapter.verifyPhone('000000');
    expect(badVerify.ok).toBe(false);
    const goodVerify = await adapter.verifyPhone('123456');
    expect(goodVerify.ok).toBe(true);

    const reqReset = await adapter.requestPasswordReset(state.accounts[0].phone);
    expect(reqReset.ok && reqReset.data?.token).toBeTruthy();
    expect((reqReset.data?.token?.length ?? 0) >= 20).toBe(true);
    const confReset = await adapter.confirmPasswordReset(reqReset.data!.token!, 'NewPassword123');
    expect(confReset.ok).toBe(true);

    const portfolioRes = await adapter.getPortfolio();
    expect(portfolioRes.ok).toBe(true);
    expect((portfolioRes.data?.value ?? 0) >= (portfolioRes.data?.balance ?? 0)).toBe(true);

    // Switch to admin_reviewer
    state = switchDemoAccount(state, 'admin_reviewer');
    const marketId = state.markets[0].id;

    // Propose determination by admin 1
    const prop = await adapter.adminProposeDetermination(marketId, {
      outcome: 'yes',
      observedValue: '6.2%',
      sourceUrl: 'https://www.bnr.rw/',
      evidenceCopy: 'Official BNR statement confirming outcome threshold.',
    });
    expect(prop.ok && prop.data?.id).toBeTruthy();

    // Same admin cannot self-approve
    const selfApprove = await adapter.adminApproveDetermination(marketId, prop.data!.id);
    expect(selfApprove.ok).toBe(false);
    expect(selfApprove.status).toBe(403);

    // Second admin approves cleanly
    state = {
      ...state,
      accounts: [
        ...state.accounts,
        {
          id: 'admin_approver',
          name: 'Second Admin Resolver',
          phone: '078 999 8888',
          password: 'admin',
          isAdmin: true,
          createdAt: Date.now(),
        },
      ],
    };
    state = switchDemoAccount(state, 'admin_approver');
    const secondApprove = await adapter.adminApproveDetermination(marketId, prop.data!.id);
    expect(secondApprove.ok && secondApprove.data?.status).toBe('determined');

    // Emergency stop blocks new trading
    const stopRes = await adapter.adminSetEmergencyStop(true, 'Volatility halt');
    expect(stopRes.ok && stopRes.data?.enabled).toBe(true);

    state = switchDemoAccount(state, state.accounts[0].id);
    const blockedOrder = await adapter.placeOrder({
      marketId,
      side: 'yes',
      price: 50,
      qty: 1,
    });
    expect(blockedOrder.ok).toBe(false);
    expect(blockedOrder.status).toBe(503);
  });

  it('supports connectors, webhooks, and partner API keys lifecycle in MockAdapter', async () => {
    let state = switchDemoAccount(createInitialState(), 'admin_reviewer');
    const adapter = new MockAdapter(
      () => state,
      (next) => {
        state = next;
      }
    );

    const connCreated = await adapter.adminCreateConnector({
      type: 'http_json',
      name: 'NISR Macro Feed',
      enabled: true,
      config: { url: 'https://statistics.gov.rw/api/cpi.json' },
    });
    expect(connCreated.ok && connCreated.data?.id).toBeTruthy();

    const runRes = await adapter.adminRunConnector(connCreated.data!.id);
    expect(runRes.ok).toBe(true);
    const runsRes = await adapter.adminGetConnectorRuns(connCreated.data!.id);
    expect(runsRes.ok && (runsRes.data?.length ?? 0) >= 1).toBe(true);

    const dashRes = await adapter.adminDashboard();
    expect(dashRes.ok).toBe(true);
    expect(typeof dashRes.data?.pending_tasks.kyc).toBe('number');
    expect(typeof dashRes.data?.pending_tasks.closed_markets).toBe('number');
    expect(typeof dashRes.data?.pending_tasks.open_disputes).toBe('number');
    expect(typeof dashRes.data?.pending_tasks.adjustments).toBe('number');

    const badHook = await adapter.adminCreateWebhook({
      url: 'https://partner.example.org/hook',
      secret: 'short_sec',
      eventTypes: ['market.settled'],
    });
    expect(badHook.ok).toBe(false);

    const hookCreated = await adapter.adminCreateWebhook({
      url: 'https://partner.example.org/hook',
      secret: 'whsec_test_1234567890',
      eventTypes: ['market.settled'],
    });
    expect(hookCreated.ok && hookCreated.data?.id).toBeTruthy();

    const keyCreated = await adapter.adminCreateApiKey({
      name: 'Read-only feed',
      scopes: ['markets:read'],
      rateLimit: 60,
    });
    expect(keyCreated.ok && keyCreated.data?.key.startsWith('esekoko_')).toBe(true);
    const revoked = await adapter.adminRevokeApiKey(keyCreated.data!.id);
    expect(revoked.ok).toBe(true);
  });
});

describe('RealtimeClient Named SSE & Deduplication', () => {
  it('parses FastAPI named "markets" SSE frames and deduplicates repeated event IDs', () => {
    const received: ExchangeEvent[] = [];
    const listeners = new Map<string, Array<(evt: Event) => void>>();

    const fakeEventSource = {
      onopen: null as (() => void) | null,
      onmessage: null as ((evt: MessageEvent) => void) | null,
      onerror: null as (() => void) | null,
      close() {},
      addEventListener(type: string, fn: (evt: Event) => void) {
        const list = listeners.get(type) ?? [];
        list.push(fn);
        listeners.set(type, list);
      },
    } as unknown as EventSource;

    const cfg = loadApiConfig({ mode: 'backend', baseUrl: 'http://localhost:8000' }).realtime;
    const client = new RealtimeClient({
      config: { ...cfg, transport: 'sse' },
      liveEnabled: true,
      sseFactory: () => fakeEventSource,
    });

    client.subscribe('market.price_changed', (evt) => received.push(evt));
    client.start();
    fakeEventSource.onopen?.(new Event('open'));

    const marketListeners = listeners.get('markets') ?? [];
    expect(marketListeners.length).toBe(1);

    const ssePayload = JSON.stringify([
      { id: 12, last: 71, ask_yes: 72, status: 'open', volume: 540 },
    ]);
    marketListeners[0]({ data: ssePayload } as unknown as Event);
    expect(received.length).toBe(1);
    expect(received[0].entity_id).toBe('12');
    expect((received[0].data as { lastYesPrice?: number }).lastYesPrice).toBe(71);

    const acceptedFirst = client.ingest({
      event_id: 'evt_dup_test',
      type: 'market.price_changed',
      entity_id: '12',
      timestamp: '2026-01-01T00:00:00Z',
      data: { lastYesPrice: 73 },
    });
    const acceptedSecond = client.ingest({
      event_id: 'evt_dup_test',
      type: 'market.price_changed',
      entity_id: '12',
      timestamp: '2026-01-01T00:00:00Z',
      data: { lastYesPrice: 73 },
    });
    expect(acceptedFirst).toBe(true);
    expect(acceptedSecond).toBe(false);
    expect(client.getSnapshot().dedupedCount).toBe(1);

    client.stop();
  });
});

describe('applyBackendAccountSnapshot', () => {
  it('merges authoritative /api/me positions, open orders, ledger, and notifications while preserving markets and suggestions', () => {
    const initial = createInitialState();
    const firstMarketId = Number(initial.markets[0].id) || 1;
    const initialSuggestionsCount = initial.suggestions.length;

    const merged = applyBackendAccountSnapshot(
      {
        ...initial,
        markets: [{ ...initial.markets[0], id: String(firstMarketId) }],
      },
      {
        id: 42,
        name: 'Aline Uwase',
        phone: '0788001122',
        balance: 85000,
        available: 80000,
        kyc_status: 'verified',
        deposit_limit: 200000,
        excluded_until: 0,
        is_admin: false,
        phone_verified: true,
        positions: [{ user_id: 42, market_id: firstMarketId, yes: 12, no: 0, title: 'Sample' }],
        orders: [
          {
            id: 9001,
            market_id: firstMarketId,
            side: 'yes',
            price: 55,
            remaining: 5,
            title: 'Sample',
          },
        ],
        history: [
          { amount: 50000, kind: 'deposit', created: 1730000000 },
          { amount: -6000, kind: 'trade_fill', created: 1730000100 },
          { amount: -1000, kind: 'withdrawal', created: 1730000200 },
        ],
        payments: [],
      },
      [
        {
          id: 'n_1',
          userId: 'backend',
          marketId: String(firstMarketId),
          title: 'Order filled',
          body: 'Filled 12 contracts',
          read: false,
          createdAt: 1730000100000,
        },
      ]
    );

    expect(merged.user.id).toBe('42');
    expect(merged.user.signedIn).toBe(true);
    expect(merged.user.balance).toBe(85000);
    expect(merged.user.dailyDepositLimit).toBe(200000);
    expect(merged.user.phoneVerified).toBe(true);
    expect(merged.positions[String(firstMarketId)]?.yes).toBe(12);
    expect(merged.orders.some((o) => o.id === '9001' && o.userId === '42' && o.remaining === 5)).toBe(true);
    expect(merged.ledger.map((l) => l.kind)).toEqual(['deposit', 'trade', 'withdraw']);
    expect(merged.notifications.length).toBe(1);
    expect(merged.notifications[0]?.userId).toBe('42');
    expect(merged.suggestions.length).toBe(initialSuggestionsCount);
  });
});

describe('Orderbook/History Mapping, Payment Refresh & Request Cancellation', () => {
  it('preserves live book depth and converts history unix seconds to ms in mapBackendGovernance', () => {
    const gov = mapBackendGovernance({
      id: 15,
      event_id: null,
      category: 'Economy',
      title: 'Live Book Test',
      rules: 'Rules text for testing live book and history.',
      source: 'BNR',
      closes_at: 1800000000,
      open_at: 0,
      expected_publication_at: null,
      latest_determination_at: null,
      delay_policy: 'Follow rules',
      revision_policy: 'First release',
      cancellation_policy: 'Void',
      void_due: 0,
      outcome: null,
      evidence: null,
      event_title: null,
      event_mutually_exclusive: false,
      status: 'open',
      volume: 320,
      last: 61,
      ask_yes: 62,
      ask_no: 39,
      book: { yes: [[60, 25], [58, 40]], no: [[38, 15]] },
      history: [[1730000000, 52], [1730003600, 61]],
      determination: null,
      disputes: [],
      adjustments: [],
      clarifications: [],
      audit: [],
    });
    expect(gov.book?.yes).toEqual([[60, 25], [58, 40]]);
    expect(gov.book?.no).toEqual([[38, 15]]);
    expect(gov.history).toEqual([
      { ts: 1730000000000, yes: 52 },
      { ts: 1730003600000, yes: 61 },
    ]);
  });

  it('binds POST /api/payments/{id}/refresh and supports AbortSignal cancellation', async () => {
    const http = new HttpClient(
      loadApiConfig({ mode: 'backend', baseUrl: 'http://localhost:8000', csrfEnabled: false, retryAttempts: 0 }),
      async (url, init) => {
        if (init?.signal?.aborted) {
          const abortErr = new Error('Aborted');
          abortErr.name = 'AbortError';
          throw abortErr;
        }
        if (new URL(url).pathname === '/api/payments/77/refresh') {
          return jsonResponse({ status: 'success' });
        }
        return jsonResponse({ ok: true });
      }
    );
    const adapter = new BackendAdapter(http);
    const refreshed = await adapter.refreshPayment(77);
    expect(refreshed.ok && refreshed.data?.status).toBe('success');

    const controller = new AbortController();
    controller.abort();
    let caught: unknown = null;
    try {
      await http.get('/api/markets', { signal: controller.signal });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ApiError);
    expect((caught as ApiError).status).toBe(408);
  });
});

describe('Remote Commit 8da59bb Parity (NBA, Data Sources, Logos, Bulk Determinations, Live Risk, TOTP Replace)', () => {
  it('binds all 16 new FastAPI routes and TOTP replace flag in BackendAdapter', async () => {
    const calls: Array<{ method: string; path: string; search: string; body?: unknown }> = [];
    const http = new HttpClient(
      loadApiConfig({ mode: 'backend', baseUrl: 'http://localhost:8000', csrfEnabled: false }),
      async (url, init) => {
        const parsed = new URL(url);
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ method: init?.method ?? 'GET', path: parsed.pathname, search: parsed.search, body });
        if (parsed.pathname === '/api/nba/games') {
          return jsonResponse({ games: [], last_updated: 0, attribution: { text: 'SportScore' } });
        }
        if (parsed.pathname === '/api/nba/games/101') {
          return jsonResponse({ id: 101, status: 'live', freshness: 'fresh', attribution: {} });
        }
        if (parsed.pathname === '/api/nba/standings') {
          return jsonResponse({ tables: [], last_updated: null, freshness: 'unavailable', attribution: {} });
        }
        if (parsed.pathname === '/api/admin/data-sources') {
          return jsonResponse({ registry: {}, instances: [] });
        }
        if (parsed.pathname === '/api/admin/data-sources/5/runs') {
          return jsonResponse([]);
        }
        if (parsed.pathname === '/api/admin/determinations/pending') {
          return jsonResponse([]);
        }
        if (parsed.pathname === '/api/admin/nba/markets') {
          return jsonResponse([]);
        }
        if (parsed.pathname === '/api/admin/nba/markets/publish') {
          return jsonResponse({ published: [{ game_id: 1, market_id: 10 }], updated: [] });
        }
        if (parsed.pathname === '/api/admin/nba/live-risk') {
          return jsonResponse({ position_limit: 50 });
        }
        if (parsed.pathname === '/api/admin/settings/logos') {
          return jsonResponse({ enabled: false });
        }
        if (parsed.pathname === '/api/admin/determinations/approve-bulk') {
          return jsonResponse({ approved: [{ market_id: 1, determination_id: 2, dispute_until: 999 }] });
        }
        if (parsed.pathname === '/api/admin/totp/enable') {
          return jsonResponse({ ok: true, replacement_required: true, secret: 'NEWSEC', uri: 'otpauth://...' });
        }
        return jsonResponse({ ok: true, id: 5 });
      }
    );

    const adapter = new BackendAdapter(http);
    expect((await adapter.getNbaGames('2026-12-27')).ok).toBe(true);
    expect((await adapter.getNbaGame(101)).ok).toBe(true);
    expect((await adapter.getNbaStandings()).ok).toBe(true);
    expect((await adapter.adminGetDataSources()).ok).toBe(true);
    expect((await adapter.adminCreateDataSource({
      sourceKey: 'sportscore',
      name: 'SportScore NBA',
      enabled: true,
      config: { competition_slug: 'national-basketball-association' },
      requestLimit: 1000,
    })).ok).toBe(true);
    expect((await adapter.adminUpdateDataSource(5, {
      sourceKey: 'sportscore',
      name: 'SportScore NBA',
      enabled: false,
      config: { competition_slug: 'national-basketball-association' },
      requestLimit: 1000,
    })).ok).toBe(true);
    expect((await adapter.adminTestDataSource(5)).ok).toBe(true);
    expect((await adapter.adminSyncDataSource(5)).ok).toBe(true);
    expect((await adapter.adminSyncDataSourceLive(5)).ok).toBe(true);
    expect((await adapter.adminGetDataSourceRuns(5)).ok).toBe(true);
    expect((await adapter.adminSetLogosEnabled(false)).data?.enabled).toBe(false);
    expect((await adapter.adminGetPendingDeterminations()).ok).toBe(true);
    expect((await adapter.adminApproveDeterminationsBulk([{ marketId: 1, determinationId: 2 }])).ok).toBe(true);
    expect((await adapter.adminGetNbaMarkets()).ok).toBe(true);
    expect((await adapter.adminPublishNbaMarkets({
      gameIds: [1],
      fairPrice: 55,
      spread: 6,
      size: 20,
      inventoryCap: 200,
      maxLoss: 10000,
    })).ok).toBe(true);
    expect((await adapter.adminSetNbaLiveRisk(50)).data?.position_limit).toBe(50);
    expect((await adapter.adminTotpEnable('123456', true)).data?.replacement_required).toBe(true);

    const routesHit = calls.map((c) => `${c.method} ${c.path}`);
    expect(routesHit).toContain('GET /api/nba/games');
    expect(routesHit).toContain('GET /api/nba/games/101');
    expect(routesHit).toContain('GET /api/nba/standings');
    expect(routesHit).toContain('GET /api/admin/data-sources');
    expect(routesHit).toContain('POST /api/admin/data-sources');
    expect(routesHit).toContain('PUT /api/admin/data-sources/5');
    expect(routesHit).toContain('POST /api/admin/data-sources/5/test');
    expect(routesHit).toContain('POST /api/admin/data-sources/5/sync');
    expect(routesHit).toContain('POST /api/admin/data-sources/5/sync/live');
    expect(routesHit).toContain('GET /api/admin/data-sources/5/runs');
    expect(routesHit).toContain('POST /api/admin/settings/logos');
    expect(routesHit).toContain('GET /api/admin/determinations/pending');
    expect(routesHit).toContain('POST /api/admin/determinations/approve-bulk');
    expect(routesHit).toContain('GET /api/admin/nba/markets');
    expect(routesHit).toContain('POST /api/admin/nba/markets/publish');
    expect(routesHit).toContain('POST /api/admin/nba/live-risk');
    expect(calls.find((c) => c.path === '/api/admin/totp/enable')?.body).toEqual({
      code: '123456',
      replace: true,
    });
    expect(calls.find((c) => c.path === '/api/nba/games')?.search).toBe('?date=2026-12-27');
  });

  it('supports data sources, logos, NBA bulk publish/live risk, and 2-admin bulk determination approval in MockAdapter', async () => {
    let state = switchDemoAccount(createInitialState(), 'admin_reviewer');
    const adapter = new MockAdapter(
      () => state,
      (next) => {
        state = next;
      }
    );

    const dsList = await adapter.adminGetDataSources();
    expect(dsList.ok && (dsList.data?.instances.length ?? 0) >= 1).toBe(true);
    const sportSource = dsList.data!.instances[0];
    expect((await adapter.adminSyncDataSourceLive(sportSource.id)).ok).toBe(true);
    expect(((await adapter.adminGetDataSourceRuns(sportSource.id)).data?.length ?? 0) >= 2).toBe(true);

    expect((await adapter.adminSetLogosEnabled(false)).data?.enabled).toBe(false);
    expect((await adapter.getConfig()).data?.logos_enabled).toBe(false);

    expect((await adapter.adminSetNbaLiveRisk(75)).data?.position_limit).toBe(75);
    expect((await adapter.adminGetSettings()).data?.nba_live_position_limit).toBe(75);

    const nbaGames = await adapter.getNbaGames();
    expect(nbaGames.ok && (nbaGames.data?.games.length ?? 0) >= 1).toBe(true);
    const draftGame = (await adapter.adminGetNbaMarkets()).data!.find((g) => g.market_status === 'draft');
    expect(draftGame).toBeTruthy();
    const pub = await adapter.adminPublishNbaMarkets({
      gameIds: [draftGame!.game_id],
      fairPrice: 54,
      spread: 6,
      size: 25,
      inventoryCap: 250,
      maxLoss: 15000,
    });
    expect(pub.ok && pub.data?.published.length).toBe(1);

    // Two-admin bulk determination approval
    const marketId = state.markets[0].id;
    const prop = await adapter.adminProposeDetermination(marketId, {
      outcome: 'no',
      observedValue: '4.1%',
      sourceUrl: 'https://statistics.gov.rw/',
      evidenceCopy: 'Official release below threshold.',
    });
    expect(prop.ok).toBe(true);
    const pending = await adapter.adminGetPendingDeterminations();
    expect(pending.ok && pending.data?.length).toBe(1);
    const item = pending.data![0];

    const selfBulk = await adapter.adminApproveDeterminationsBulk([
      { marketId: item.market_id, determinationId: item.id },
    ]);
    expect(selfBulk.ok).toBe(false);
    expect(selfBulk.status).toBe(403);

    state = {
      ...state,
      accounts: [
        ...state.accounts,
        {
          id: 'admin_approver_2',
          name: 'Second Bulk Approver',
          phone: '078 999 7777',
          password: 'admin',
          isAdmin: true,
          createdAt: Date.now(),
        },
      ],
    };
    state = switchDemoAccount(state, 'admin_approver_2');
    const approved = await adapter.adminApproveDeterminationsBulk([
      { marketId: item.market_id, determinationId: item.id },
    ]);
    expect(approved.ok && approved.data?.approved.length).toBe(1);
  });

  it('maps live /api/nba/games and /api/nba/standings payloads with backendMarketId for ticket trading', () => {
    const mapped = mapBackendNbaGame({
      id: 42,
      provider_id: 'sp-42',
      provider_ref: 'knicks-vs-celtics',
      status: 'live',
      status_text: 'Q3 4:12',
      start_time: new Date().toISOString(),
      home_score: 88,
      away_score: 84,
      live_minute: '3RD · 4:12',
      periods: null,
      home_team_name: 'Boston Celtics',
      away_team_name: 'New York Knicks',
      venue: 'TD Garden',
      last_updated: Math.floor(Date.now() / 1000),
      freshness: 'fresh',
      market: {
        id: 707,
        event_id: 12,
        event_title: null,
        event_mutually_exclusive: false,
        category: 'Sports',
        title: 'Boston Celtics win vs New York Knicks',
        rules: 'Official NBA score',
        source: 'SportScore',
        open_at: Math.floor(Date.now() / 1000) - 3600,
        closes_at: Math.floor(Date.now() / 1000) + 3600,
        expected_publication_at: null,
        latest_determination_at: null,
        delay_policy: 'Official feed rules apply.',
        revision_policy: 'Official feed wins.',
        cancellation_policy: 'Void if cancelled.',
        status: 'open',
        outcome: null,
        evidence: null,
        ask_yes: 64,
        ask_no: 38,
        last: 63,
        volume: 1450,
        void_due: 0,
      },
      market_draft: false,
    });

    expect(mapped.id).toBe('be-42');
    expect(mapped.backendGameId).toBe(42);
    expect(mapped.backendMarketId).toBe('707');
    expect(mapped.homeTeam).toBe('BOS');
    expect(mapped.awayTeam).toBe('NYK');
    expect(mapped.status).toBe('live');
    expect(mapped.homeProb).toBe(63);
    expect(mapped.awayProb).toBe(37);
    expect(mapped.homeProb + mapped.awayProb).toBe(100);
    expect(mapped.askYes).toBe(64);
    expect(mapped.askNo).toBe(38);
    expect(mapped.volumeContracts).toBe(1450);

    const eastRows = extractBackendStandings(
      {
        tables: [
          {
            name: 'Eastern Conference',
            rows: [{ team_name: 'Boston Celtics', wins: 31, losses: 9, streak: 'W4', last_10: '8-2' }],
          },
          {
            name: 'Western Conference',
            rows: [{ team_name: 'Oklahoma City Thunder', wins: 33, losses: 6, streak: 'W6', last_10: '9-1' }],
          },
        ],
        last_updated: Math.floor(Date.now() / 1000),
        freshness: 'fresh',
        attribution: { text: 'Powered by SportScore', link: 'https://sportscore.com/', required: true },
      },
      'East'
    );
    expect(eastRows.length).toBe(1);
    expect(eastRows[0].code).toBe('BOS');
    expect(eastRows[0].wins).toBe(31);
  });

  it('handles finished SportScore games, unquoted orderbooks, ticker ordering, and empty streak strings accurately', () => {
    const finishedGame = mapBackendNbaGame({
      id: 201,
      provider_id: 'sp-201',
      provider_ref: 'blazers-pistons',
      status: 'finished',
      status_text: 'Final',
      start_time: '2026-12-28T01:00:00Z',
      home_score: 104,
      away_score: 97,
      live_minute: null,
      periods: null,
      home_team_name: 'Detroit Pistons',
      away_team_name: 'Portland Trail Blazers',
      venue: 'Little Caesars Arena',
      last_updated: Math.floor(Date.now() / 1000),
      freshness: 'fresh',
      market: {
        id: 801,
        event_id: null,
        event_title: null,
        event_mutually_exclusive: false,
        category: 'Sports',
        title: 'Detroit Pistons vs Portland Trail Blazers',
        rules: 'Official NBA score',
        source: 'SportScore',
        open_at: 0,
        closes_at: 0,
        expected_publication_at: null,
        latest_determination_at: null,
        delay_policy: '',
        revision_policy: '',
        cancellation_policy: '',
        status: 'closed',
        outcome: null,
        evidence: null,
        ask_yes: null,
        ask_no: null,
        last: null,
        volume: 0,
        void_due: 0,
      },
      market_draft: false,
    });

    expect(finishedGame.status).toBe('final');
    expect(finishedGame.homeTeam).toBe('DET');
    expect(finishedGame.awayTeam).toBe('POR');
    expect(finishedGame.homeScore).toBe(104);
    expect(finishedGame.awayScore).toBe(97);
    expect(finishedGame.homeProb).toBe(99);
    expect(finishedGame.awayProb).toBe(1);
    expect(finishedGame.hasLiveQuote).toBe(false);
    expect(finishedGame.tradersLabel).toBe('Final · SportScore');

    const unquotedUpcoming = mapBackendNbaGame({
      id: 202,
      provider_id: 'sp-202',
      provider_ref: 'nuggets-heat',
      status: 'upcoming',
      status_text: 'Scheduled',
      start_time: '2026-12-30T00:30:00Z',
      home_score: null,
      away_score: null,
      live_minute: null,
      periods: null,
      home_team_name: 'Miami Heat',
      away_team_name: 'Denver Nuggets',
      venue: 'Kaseya Center',
      last_updated: Math.floor(Date.now() / 1000),
      freshness: 'fresh',
      market: {
        id: 802,
        event_id: null,
        event_title: null,
        event_mutually_exclusive: false,
        category: 'Sports',
        title: 'Miami Heat vs Denver Nuggets',
        rules: 'Official NBA score',
        source: 'SportScore',
        open_at: 0,
        closes_at: 0,
        expected_publication_at: null,
        latest_determination_at: null,
        delay_policy: '',
        revision_policy: '',
        cancellation_policy: '',
        status: 'open',
        outcome: null,
        evidence: null,
        ask_yes: null,
        ask_no: null,
        last: null,
        volume: 0,
        void_due: 0,
      },
      market_fair_price: 58,
      market_draft: false,
    });

    expect(unquotedUpcoming.status).toBe('upcoming');
    expect(unquotedUpcoming.hasLiveQuote).toBe(false);
    expect(unquotedUpcoming.homeProb).toBe(58);
    expect(unquotedUpcoming.awayProb).toBe(42);
    expect(unquotedUpcoming.tradersLabel).toBe('No quotes yet');

    const liveGame = mapBackendNbaGame({
      id: 203,
      provider_id: 'sp-203',
      provider_ref: 'lakers-suns',
      status: 'live',
      status_text: 'Q2 5:10',
      start_time: new Date().toISOString(),
      home_score: 52,
      away_score: 49,
      live_minute: 'Q2 5:10',
      periods: null,
      home_team_name: 'Phoenix Suns',
      away_team_name: 'Los Angeles Lakers',
      venue: 'Footprint Center',
      last_updated: Math.floor(Date.now() / 1000),
      freshness: 'fresh',
      market: null,
      market_draft: true,
    });

    const ticker = buildLiveScoreboardTicker([finishedGame, unquotedUpcoming, liveGame]);
    expect(ticker.map((t) => `${t.status}:${t.awayCode}-${t.homeCode}`)).toEqual([
      'live:LAL-PHX',
      'upcoming:DEN-MIA',
      'final:POR-DET',
    ]);
    expect(ticker[0].timeOrStatus).toBe('LIVE');
    expect(ticker[1].awayValue).toBe('—');
    expect(ticker[2].timeOrStatus).toBe('FINAL');
    expect(ticker[2].awayValue).toBe('97');
    expect(ticker[2].homeValue).toBe('104');

    const standingsRows = extractBackendStandings(
      {
        tables: [
          {
            group: 'Eastern Conference',
            rows: [{ team: 'Detroit Pistons', w: 22, l: 10, streak: '', l10: '' }],
          },
        ],
        last_updated: Math.floor(Date.now() / 1000),
        freshness: 'fresh',
        attribution: { text: 'SportScore' },
      },
      'East'
    );
    expect(standingsRows[0].code).toBe('DET');
    expect(standingsRows[0].streak).toBe('—');
    expect(standingsRows[0].last10).toBe('—');
  });
});




