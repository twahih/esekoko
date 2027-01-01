import { describe, expect, it } from 'bun:test';
import { HttpClient } from '../api/client/httpClient';
import { loadApiConfig } from '../api/config/apiConfig';
import {
  ControlApi,
  type ConnectorsResponse,
  type DataSourcesResponse,
} from '../control/controlApi';

describe('Pre-retirement functional parity — ControlApi contracts', () => {
  it('binds all 17 newly wired parity endpoints with CSRF on mutations', async () => {
    const seen: Array<{ method: string; url: string; csrf: string | null; body?: string }> = [];
    const mockFetch = async (input: string, init?: RequestInit): Promise<Response> => {
      const headers = new Headers(init?.headers);
      seen.push({
        method: init?.method ?? 'GET',
        url: input,
        csrf: headers.get('X-CSRF-Token'),
        body: typeof init?.body === 'string' ? init.body : undefined,
      });
      if (input.endsWith('/api/csrf')) {
        return new Response(JSON.stringify({ token: 'parity-csrf' }), { status: 200 });
      }
      if (input.endsWith('/api/admin/data-sources')) {
        const res: DataSourcesResponse = {
          registry: {
            sportscore: {
              key: 'sportscore',
              name: 'SportScore Sports',
              schema: [{ key: 'competition_slug', label: 'Competition slug', type: 'text', required: true }],
              secret_fields: [],
              request_limits: { requests_per_day: 3000 },
            },
          },
          instances: [],
        };
        return new Response(JSON.stringify(res), { status: 200 });
      }
      if (input.endsWith('/api/admin/connectors')) {
        const res: ConnectorsResponse = {
          registry: [
            {
              id: 'generic_http_json',
              name: 'Generic HTTP JSON',
              status: 'verified',
              schema: [{ key: 'url', label: 'URL', type: 'url', required: true }],
              secret_fields: ['auth_header'],
            },
          ],
          instances: [],
        };
        return new Response(JSON.stringify(res), { status: 200 });
      }
      return new Response(JSON.stringify({ ok: true, id: 101, halted: [7], calendar: [], frozen_disputes: [] }), {
        status: 200,
      });
    };

    const api = new ControlApi(
      new HttpClient(loadApiConfig({ mode: 'backend', csrfEnabled: true }), mockFetch)
    );

    // Typed registry shapes
    const ds = await api.getDataSources();
    expect(ds.registry.sportscore.key).toBe('sportscore');
    const conn = await api.getConnectors();
    expect(conn.registry[0].id).toBe('generic_http_json');

    // Data sources CRUD & sync
    await api.createDataSource({
      source_key: 'dummy',
      name: 'Demo Source',
      enabled: true,
      config: { label: 'test' },
      request_limit: 500,
    });
    await api.updateDataSource(11, {
      source_key: 'dummy',
      name: 'Demo Source Updated',
      enabled: false,
      config: { label: 'test', api_token: '********' },
      request_limit: 500,
    });
    await api.syncDataSource(11);
    await api.syncDataSourceLive(11);

    // Rwanda RPL runner + BNR MPC halt
    await api.runRwandaSource('rpl', { target: 'fixtures', dry_run: true });
    await api.bnrMpcHalt({ market_id: 7, reason: 'Scheduled pre-MPC halt' });

    // Observations & Evidence
    await api.createObservation({
      source: 'nisr_cpi',
      series_code: 'CPI_URBAN_YOY',
      period: '2026-12',
      value: 5.2,
      unit: 'pct_yoy',
      source_url: 'https://statistics.gov.rw/cpi',
      raw_payload_id: 42,
    });
    await api.promoteObservation(88, {
      market_id: 7,
      evidence_copy: 'Urban CPI YoY 5.2%',
      checklist: {
        urban_index_confirmed: true,
        base_year_confirmed: true,
        html_pdf_parity_confirmed: true,
        threshold_inequality_confirmed: true,
        first_release_confirmed: true,
      },
    });
    await api.captureEvidence({ url: 'https://statistics.gov.rw/cpi' });
    expect(api.getEvidenceDownloadUrl(42).endsWith('/api/admin/evidence/42')).toBe(true);

    // Connectors lifecycle & proposals
    await api.createConnector({
      type: 'generic_http_json',
      name: 'Macro Oracle',
      enabled: true,
      config: { url: 'https://example.com/data.json' },
    });
    await api.updateConnector(5, {
      name: 'Macro Oracle v2',
      enabled: false,
      config: { url: 'https://example.com/data.json', auth_header: '********' },
    });
    await api.runConnector(5);
    await api.listConnectorRuns(5);
    await api.listConnectorProposals();
    await api.promoteConnectorProposal(19, { evidence_copy: 'Connector match' });

    // Publication calendar & draft edit
    await api.getPublicationCalendar();
    await api.editMarket(12, {
      category: 'Economy',
      title: 'Will Rwanda Urban CPI exceed 6.0%?',
      rules: 'Resolves YES if official Urban CPI YoY exceeds 6.0%.',
      source: 'NISR',
      closes_at: 1800000000,
    });

    const pairs = seen.map((s) => `${s.method} ${s.url.split('?')[0]}`);
    expect(pairs).toContain('POST /api/admin/data-sources');
    expect(pairs).toContain('PUT /api/admin/data-sources/11');
    expect(pairs).toContain('POST /api/admin/data-sources/11/sync');
    expect(pairs).toContain('POST /api/admin/data-sources/11/sync/live');
    expect(pairs).toContain('POST /api/admin/sources/rpl/run');
    expect(pairs).toContain('POST /api/admin/bnr/mpc-halt');
    expect(pairs).toContain('POST /api/admin/observations');
    expect(pairs).toContain('POST /api/admin/observations/88/promote');
    expect(pairs).toContain('POST /api/admin/evidence/capture');
    expect(pairs).toContain('POST /api/admin/connectors');
    expect(pairs).toContain('PUT /api/admin/connectors/5');
    expect(pairs).toContain('POST /api/admin/connectors/5/run');
    expect(pairs).toContain('GET /api/admin/connectors/5/runs');
    expect(pairs).toContain('GET /api/admin/connectors/proposals');
    expect(pairs).toContain('POST /api/admin/connectors/proposals/19/promote');
    expect(pairs).toContain('GET /api/admin/publication-calendar');
    expect(pairs).toContain('PUT /api/admin/markets/12');

    const mutations = seen.filter((s) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(s.method));
    expect(mutations.length).toBe(14);
    for (const mut of mutations) {
      expect(mut.csrf).toBe('parity-csrf');
    }
  });
});
