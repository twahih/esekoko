import { describe, expect, it } from 'bun:test';
import { buildPublicPath, parsePublicRoute } from '../routes';
import { HttpClient } from '../api/client/httpClient';
import { loadApiConfig } from '../api/config/apiConfig';
import {
  createInitialState,
  loadState,
  saveState,
  signOutAccount,
  switchDemoAccount,
} from '../engine';

function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear() {
      map.clear();
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(map.keys())[index] ?? null;
    },
    removeItem(key: string) {
      map.delete(key);
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
  };
}

describe('Public market URL routing & refresh roundtrip', () => {
  it('parses and builds paths for every public marketplace route', () => {
    const cases = [
      { path: '/', route: { view: 'home' as const }, category: undefined },
      { path: '/?cat=Sports', route: { view: 'home' as const }, category: 'Sports' },
      { path: '/market/42', route: { view: 'market' as const, marketId: '42' } },
      {
        path: '/event/ev-cpi?market=m-1',
        route: { view: 'event' as const, eventId: 'ev-cpi', marketId: 'm-1' },
      },
      { path: '/portfolio', route: { view: 'portfolio' as const } },
      { path: '/wallet', route: { view: 'wallet' as const } },
      { path: '/account', route: { view: 'account' as const } },
      {
        path: '/suggestions?tab=submit&id=sug-9',
        route: { view: 'suggestions' as const, tab: 'submit' as const, suggestionId: 'sug-9' },
      },
      {
        path: '/social?tab=chats&user=u-1',
        route: { view: 'social' as const, tab: 'chats' as const, profileUserId: 'u-1' },
      },
      { path: '/help', route: { view: 'help' as const } },
      { path: '/legal/privacy', route: { view: 'legal' as const, page: 'privacy' as const } },
      { path: '/auth/signup', route: { view: 'auth' as const, mode: 'signup' as const } },
    ];

    for (const c of cases) {
      const url = new URL(c.path, 'http://localhost');
      const parsed = parsePublicRoute(url.pathname, url.search);
      expect(parsed.route).toEqual(c.route);
      if (c.category) {
        expect(parsed.category).toBe(c.category);
      }
      expect(buildPublicPath(parsed.route, parsed.category)).toBe(c.path);
    }
  });
});

describe('HttpClient per-tab sessionStorage Bearer isolation', () => {
  it('persists per-tab Bearer & CSRF tokens on login, isolates tabs, and preserves session on bad TOTP 401', async () => {
    const prevDesc = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const tabStorage = createMemoryStorage();
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      writable: true,
      value: {
        sessionStorage: tabStorage,
        location: { protocol: 'http:', host: 'localhost:3000' },
      },
    });

    try {
      const calls: Array<{
        url: string;
        auth: string | null;
        transport: string | null;
        csrf: string | null;
      }> = [];

      const mockFetch = async (input: string, init?: RequestInit): Promise<Response> => {
        const h = new Headers(init?.headers);
        calls.push({
          url: input,
          auth: h.get('Authorization'),
          transport: h.get('X-Session-Transport'),
          csrf: h.get('X-CSRF-Token'),
        });
        if (input.endsWith('/api/csrf')) {
          return new Response(JSON.stringify({ token: 'bootstrap-csrf' }), { status: 200 });
        }
        if (input.endsWith('/api/admin/login')) {
          return new Response(
            JSON.stringify({
              ok: true,
              role: 'owner',
              session_token: 'admin-tab-token-1',
              csrf_token: 'admin-tab-csrf-1',
            }),
            { status: 200 }
          );
        }
        if (input.endsWith('/api/admin/totp/step-up')) {
          return new Response(JSON.stringify({ detail: 'Wrong TOTP code' }), { status: 401 });
        }
        if (input.endsWith('/api/admin/me')) {
          return new Response(JSON.stringify({ id: 1, name: 'Admin 1', role: 'owner' }), {
            status: 200,
          });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      };

      const client = new HttpClient(
        loadApiConfig({
          mode: 'backend',
          csrfEnabled: true,
          sessionStorageKey: 'esekoko_control_tab_session_token',
        }),
        mockFetch
      );

      await client.post('/api/admin/login', { phone: '078', password: 'pw', totp_code: '123456' });
      expect(tabStorage.getItem('esekoko_control_tab_session_token')).toBe('admin-tab-token-1');
      expect(tabStorage.getItem('esekoko_control_tab_session_token:csrf')).toBe('admin-tab-csrf-1');

      // Simulated page refresh in the same tab restores token from sessionStorage automatically
      const refreshedClient = new HttpClient(
        loadApiConfig({
          mode: 'backend',
          csrfEnabled: true,
          sessionStorageKey: 'esekoko_control_tab_session_token',
        }),
        mockFetch
      );
      expect(refreshedClient.getSessionToken()).toBe('admin-tab-token-1');
      await refreshedClient.get('/api/admin/me');
      const meCall = calls.find((c) => c.url.endsWith('/api/admin/me'));
      expect(meCall?.transport).toBe('bearer');
      expect(meCall?.auth).toBe('Bearer admin-tab-token-1');

      // Wrong TOTP on step-up 401 must NOT clear the valid session token
      let stepUpErr: unknown = null;
      try {
        await refreshedClient.post('/api/admin/totp/step-up', { code: '000000' });
      } catch (e) {
        stepUpErr = e;
      }
      expect(stepUpErr).toBeTruthy();
      expect(refreshedClient.getSessionToken()).toBe('admin-tab-token-1');

      // Explicit logout clears tab storage
      await refreshedClient.post('/api/logout');
      expect(refreshedClient.getSessionToken()).toBe(null);
      expect(tabStorage.getItem('esekoko_control_tab_session_token')).toBe(null);
    } finally {
      if (prevDesc) {
        Object.defineProperty(globalThis, 'window', prevDesc);
      } else {
        delete (globalThis as Record<string, unknown>).window;
      }
    }
  });
});

describe('Mock mode per-tab account isolation', () => {
  it('keeps distinct mock accounts signed in across different tabs and restores them on refresh', () => {
    const prevWindowDesc = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const prevLocalDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');

    const sharedLocalStorage = createMemoryStorage();
    const tab1Session = createMemoryStorage();
    const tab2Session = createMemoryStorage();

    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      writable: true,
      value: sharedLocalStorage,
    });

    try {
      // Tab 1 signs in as demo_trader
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        writable: true,
        value: { sessionStorage: tab1Session },
      });
      let tab1State = switchDemoAccount(createInitialState(), 'demo_trader');
      tab1State = { ...tab1State, user: { ...tab1State.user, balance: 77_000 } };
      saveState(tab1State);

      // Brand-new Tab 2 starts signed out so it can pick a different account
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        writable: true,
        value: { sessionStorage: tab2Session },
      });
      const initialTab2 = loadState();
      expect(initialTab2.user.signedIn).toBe(false);

      // Tab 2 signs in as admin_reviewer (distinct account in same browser)
      let tab2State = switchDemoAccount(initialTab2, 'admin_reviewer');
      tab2State = { ...tab2State, user: { ...tab2State.user, balance: 91_000 } };
      saveState(tab2State);

      // Refresh Tab 1 -> MUST restore demo_trader with demo_trader's balance
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        writable: true,
        value: { sessionStorage: tab1Session },
      });
      const refreshedTab1 = loadState();
      expect(refreshedTab1.user.signedIn).toBe(true);
      expect(refreshedTab1.user.id).toBe('demo_trader');
      expect(refreshedTab1.user.balance).toBe(77_000);

      // Refresh Tab 2 -> MUST restore admin_reviewer with admin_reviewer's balance
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        writable: true,
        value: { sessionStorage: tab2Session },
      });
      const refreshedTab2 = loadState();
      expect(refreshedTab2.user.signedIn).toBe(true);
      expect(refreshedTab2.user.id).toBe('admin_reviewer');
      expect(refreshedTab2.user.balance).toBe(91_000);

      // Tab 2 signs out -> Tab 1 stays signed in
      const signedOutTab2 = signOutAccount(refreshedTab2);
      saveState(signedOutTab2);
      expect(loadState().user.signedIn).toBe(false);

      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        writable: true,
        value: { sessionStorage: tab1Session },
      });
      expect(loadState().user.signedIn).toBe(true);
      expect(loadState().user.id).toBe('demo_trader');
    } finally {
      if (prevWindowDesc) {
        Object.defineProperty(globalThis, 'window', prevWindowDesc);
      } else {
        delete (globalThis as Record<string, unknown>).window;
      }
      if (prevLocalDesc) {
        Object.defineProperty(globalThis, 'localStorage', prevLocalDesc);
      } else {
        delete (globalThis as Record<string, unknown>).localStorage;
      }
    }
  });
});
