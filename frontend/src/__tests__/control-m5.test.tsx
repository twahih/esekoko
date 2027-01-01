import { describe, expect, it } from 'bun:test';
import { HttpClient } from '../api/client/httpClient';
import { loadApiConfig } from '../api/config/apiConfig';
import { ControlApi } from '../control/controlApi';
import { parseControlRoute } from '../control/routes';

describe('M5 — Control Centre Data Sources, Platform Health & Governance contracts', () => {
  it('parses all M5 sources, health, and governance sub-routes cleanly', () => {
    expect(parseControlRoute('/control/sources').domain).toBe('sources');
    expect(parseControlRoute('/control/sources/nisr-cpi').section).toBe('nisr-cpi');
    expect(parseControlRoute('/control/sources/rwanda').section).toBe('rwanda');
    expect(parseControlRoute('/control/sources/observations').section).toBe('observations');
    expect(parseControlRoute('/control/sources/evidence').section).toBe('evidence');
    expect(parseControlRoute('/control/sources/gates').section).toBe('gates');
    expect(parseControlRoute('/control/sources/connectors').section).toBe('connectors');

    expect(parseControlRoute('/control/health').domain).toBe('health');
    expect(parseControlRoute('/control/health/workers').section).toBe('workers');
    expect(parseControlRoute('/control/health/push').section).toBe('push');
    expect(parseControlRoute('/control/health/backups').section).toBe('backups');

    expect(parseControlRoute('/control/governance').domain).toBe('governance');
    expect(parseControlRoute('/control/governance/audit').section).toBe('audit');
    expect(parseControlRoute('/control/governance/integrations').section).toBe('integrations');
    expect(parseControlRoute('/control/governance/settings').section).toBe('settings');
    expect(parseControlRoute('/control/governance/security').section).toBe('security');
  });

  it('binds all M5 Sources, Evidence, Gates, Connectors, Audit, Webhooks, and API Keys endpoints with CSRF', async () => {
    const seen: Array<{ method: string; url: string; csrf: string | null }> = [];
    const mockFetch = async (input: string, init?: RequestInit): Promise<Response> => {
      const headers = new Headers(init?.headers);
      seen.push({
        method: init?.method ?? 'GET',
        url: input,
        csrf: headers.get('X-CSRF-Token'),
      });
      if (input.endsWith('/api/csrf')) {
        return new Response(JSON.stringify({ token: 'm5-csrf' }), { status: 200 });
      }
      return new Response(
        JSON.stringify({
          ok: true,
          items: [],
          page: { mode: 'cursor', limit: 25, returned: 0, has_more: false, next_cursor: null },
        }),
        { status: 200 }
      );
    };

    const api = new ControlApi(
      new HttpClient(loadApiConfig({ mode: 'backend', csrfEnabled: true }), mockFetch)
    );

    // Sources, Observations, Evidence, Gates & Connectors
    await api.getDataSources();
    await api.testDataSource(2);
    await api.listSourceRunsV2(2, { outcome: 'ok', limit: 20 });
    await api.runNisrCpi({ period: '2026-12', dry_run: true });
    await api.runRwandaSource('bnr_fx', { period: '2026-12', dry_run: true });
    await api.listObservationsV2({ source: 'nisr_cpi', limit: 25 });
    await api.listEvidence({ url_contains: 'statistics.gov.rw', limit: 25 });
    await api.verifyEvidence(55, 'Routine audit check');
    await api.getAutomationGates();
    await api.toggleAutomationGate('bnr_fx', false);
    await api.getConnectors();
    await api.testConnector(4);

    // Governance, Audit, Webhooks, API Keys & Settings
    await api.listAuditV2({ source: 'admin', limit: 25 });
    await api.listWebhooks();
    await api.createWebhook({
      url: 'https://example.com/hook',
      secret: '1234567890abcdef',
      event_types: ['market.settled'],
    });
    await api.testWebhook(9);
    await api.listWebhookDeliveries(9, { limit: 20 });
    await api.listApiKeys();
    await api.createApiKey({ name: 'Monitor', scopes: ['markets:read'], rate_limit: 60 });
    await api.revokeApiKey(3);
    await api.getApiKeyUsage(3, 24);
    await api.setLogosEnabled(true);

    const pairs = seen.map((s) => `${s.method} ${s.url.split('?')[0]}`);
    expect(pairs).toContain('GET /api/admin/data-sources');
    expect(pairs).toContain('POST /api/admin/data-sources/2/test');
    expect(pairs).toContain('GET /api/admin/v2/data-sources/2/runs');
    expect(pairs).toContain('POST /api/admin/sources/nisr_cpi/run');
    expect(pairs).toContain('POST /api/admin/sources/bnr_fx/run');
    expect(pairs).toContain('GET /api/admin/v2/observations');
    expect(pairs).toContain('GET /api/admin/evidence');
    expect(pairs).toContain('POST /api/admin/evidence/55/verify');
    expect(pairs).toContain('GET /api/admin/automation-gates');
    expect(pairs).toContain('POST /api/admin/automation-gates/bnr_fx');
    expect(pairs).toContain('GET /api/admin/connectors');
    expect(pairs).toContain('POST /api/admin/connectors/4/test');
    expect(pairs).toContain('GET /api/admin/v2/audit');
    expect(pairs).toContain('GET /api/admin/webhooks');
    expect(pairs).toContain('POST /api/admin/webhooks');
    expect(pairs).toContain('POST /api/admin/webhooks/9/test');
    expect(pairs).toContain('GET /api/admin/webhooks/9/deliveries');
    expect(pairs).toContain('GET /api/admin/api-keys');
    expect(pairs).toContain('POST /api/admin/api-keys');
    expect(pairs).toContain('DELETE /api/admin/api-keys/3');
    expect(pairs).toContain('GET /api/admin/api-keys/3/usage');
    expect(pairs).toContain('POST /api/admin/settings/logos');

    const mutations = seen.filter((s) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(s.method));
    expect(mutations.length).toBe(11);
    for (const mut of mutations) {
      expect(mut.csrf).toBe('m5-csrf');
    }
  });
});
