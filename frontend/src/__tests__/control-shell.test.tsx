import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HttpClient } from '../api/client/httpClient';
import { loadApiConfig } from '../api/config/apiConfig';
import { ControlApi } from '../control/controlApi';
import {
  buildBreadcrumbs,
  CONTROL_DOMAINS,
  CONTROL_LOGIN_PATH,
  CONTROL_NAV_GROUPS,
  parseControlRoute,
  searchEntityToControlPath,
} from '../control/routes';

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(TEST_DIR, '../../..');

describe('M1 — Control Centre shell, routing & API client', () => {
  it('defines all 12 primary domains across 4 operational groups', () => {
    expect(CONTROL_NAV_GROUPS.map((g) => g.id)).toEqual([
      'overview',
      'exchange',
      'customers',
      'integrity',
    ]);
    expect(CONTROL_DOMAINS.length).toBe(12);
    const ids = new Set(CONTROL_DOMAINS.map((d) => d.id));
    expect(ids).toEqual(
      new Set([
        'overview',
        'discovery',
        'markets',
        'trading',
        'resolutions',
        'users',
        'suggestions',
        'moderation',
        'finance',
        'sources',
        'health',
        'governance',
      ])
    );
    for (const domain of CONTROL_DOMAINS) {
      expect(domain.path.startsWith('/control')).toBe(true);
    }
  });

  it('parses /control routes, sub-sections, entity IDs, login, and unknown paths', () => {
    const overview = parseControlRoute('/control/');
    expect(overview.domain).toBe('overview');
    expect(overview.isLogin).toBe(false);
    expect(overview.notFound).toBe(false);

    const login = parseControlRoute(CONTROL_LOGIN_PATH);
    expect(login.isLogin).toBe(true);
    expect(login.notFound).toBe(false);

    const disputes = parseControlRoute('/control/resolutions/disputes');
    expect(disputes.domain).toBe('resolutions');
    expect(disputes.section).toBe('disputes');
    expect(disputes.entityId).toBe(null);
    expect(buildBreadcrumbs(disputes).map((c) => c.label)).toEqual([
      'Control Centre',
      'Resolutions & Disputes',
      'Disputes',
    ]);

    const userDetail = parseControlRoute('/control/users/42', '?tab=ledger');
    expect(userDetail.domain).toBe('users');
    expect(userDetail.entityId).toBe('42');
    expect(userDetail.section).toBe(null);
    expect(buildBreadcrumbs(userDetail).map((c) => c.label)).toEqual([
      'Control Centre',
      'Users & Accounts',
      '#42',
      'Ledger',
    ]);

    const tradingTab = parseControlRoute('/control/trading', '?tab=risk');
    expect(tradingTab.domain).toBe('trading');
    expect(tradingTab.query.get('tab')).toBe('risk');

    const unknown = parseControlRoute('/control/nonexistent');
    expect(unknown.notFound).toBe(true);
  });

  it('maps search entity types to dedicated Control Centre URLs', () => {
    expect(searchEntityToControlPath('users', 7)).toBe('/control/users/7');
    expect(searchEntityToControlPath('markets', 12)).toBe('/control/markets/12');
    expect(searchEntityToControlPath('disputes', 3)).toBe('/control/resolutions/disputes?q=3');
    expect(searchEntityToControlPath('ledger', 99)).toBe('/control/finance/ledger?q=99');
    expect(searchEntityToControlPath('suggestions', 15)).toBe('/control/suggestions/15');
    expect(searchEntityToControlPath('audit', 501)).toBe('/control/governance/audit?q=501');
    expect(searchEntityToControlPath('orders', 88)).toBe('/control/trading?tab=orders&q=88');
  });

  it('sends cookies and CSRF tokens through HttpClient for ControlApi calls', async () => {
    const calls: Array<{ url: string; method: string; credentials?: RequestCredentials; csrf?: string | null }> = [];
    const mockFetch = async (input: string, init?: RequestInit): Promise<Response> => {
      const headers = new Headers(init?.headers);
      calls.push({
        url: input,
        method: init?.method ?? 'GET',
        credentials: init?.credentials,
        csrf: headers.get('X-CSRF-Token'),
      });
      if (input.endsWith('/api/csrf')) {
        return new Response(JSON.stringify({ token: 'csrf-test-token' }), { status: 200 });
      }
      if (input.endsWith('/api/admin/me')) {
        return new Response(
          JSON.stringify({
            id: 1,
            name: 'Operator',
            phone: '+250780000001',
            role: 'owner',
            totp_enabled: true,
          }),
          { status: 200 }
        );
      }
      if (input.includes('/api/admin/search')) {
        return new Response(
          JSON.stringify({
            query: 'cpi',
            items: [],
            returned: 0,
            limit: 20,
            truncated: false,
            searched_types: ['markets'],
            excluded_by_permission: ['ledger'],
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ ok: true, role: 'owner' }), { status: 200 });
    };

    const client = new HttpClient(
      loadApiConfig({ mode: 'backend', csrfEnabled: true }),
      mockFetch
    );
    const api = new ControlApi(client);

    const me = await api.getAdminMe();
    expect(me.role).toBe('owner');

    const search = await api.search('cpi', 20);
    expect(search.excluded_by_permission).toEqual(['ledger']);

    await api.login({ phone: '+250780000001', password: 'secret', totp_code: '123456' });

    expect(calls.some((c) => c.url === '/api/csrf')).toBe(true);
    const loginCall = calls.find((c) => c.url === '/api/admin/login');
    expect(loginCall?.method).toBe('POST');
    expect(loginCall?.credentials).toBe('include');
    expect(loginCall?.csrf).toBe('csrf-test-token');
  });

  it('keeps control.html configured as a separate Vite entry point', () => {
    const viteConfig = readFileSync(resolve(ROOT_DIR, 'vite.config.ts'), 'utf-8');
    expect(viteConfig.includes("control: path.resolve(frontendDir, 'control.html')")).toBe(true);
    expect(viteConfig.includes("main: path.resolve(frontendDir, 'index.html')")).toBe(true);

    const controlHtml = readFileSync(resolve(ROOT_DIR, 'frontend/control.html'), 'utf-8');
    expect(controlHtml.includes('/src/control/main.tsx')).toBe(true);
    expect(controlHtml.includes('noindex, nofollow')).toBe(true);
  });
});
