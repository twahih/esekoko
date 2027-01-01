import { describe, expect, it } from 'bun:test';
import { HttpClient } from '../api/client/httpClient';
import { loadApiConfig } from '../api/config/apiConfig';
import { ControlApi } from '../control/controlApi';
import { parseControlRoute } from '../control/routes';

describe('M3 — Control Centre Resolutions & Financial Integrity contracts', () => {
  it('parses all M3 resolution and finance sub-routes cleanly', () => {
    const resHome = parseControlRoute('/control/resolutions');
    expect(resHome.domain).toBe('resolutions');
    expect(resHome.section).toBe(null);
    expect(resHome.entityId).toBe(null);
    expect(resHome.notFound).toBe(false);

    const resDisputes = parseControlRoute('/control/resolutions/disputes');
    expect(resDisputes.domain).toBe('resolutions');
    expect(resDisputes.section).toBe('disputes');
    expect(resDisputes.entityId).toBe(null);

    const resOverdue = parseControlRoute('/control/resolutions/overdue');
    expect(resOverdue.domain).toBe('resolutions');
    expect(resOverdue.section).toBe('overdue');
    expect(resOverdue.entityId).toBe(null);

    const resMarket = parseControlRoute('/control/resolutions/42');
    expect(resMarket.domain).toBe('resolutions');
    expect(resMarket.section).toBe(null);
    expect(resMarket.entityId).toBe('42');

    const finHome = parseControlRoute('/control/finance');
    expect(finHome.domain).toBe('finance');
    expect(finHome.section).toBe(null);
    expect(finHome.entityId).toBe(null);
    expect(finHome.notFound).toBe(false);

    const finLedger = parseControlRoute('/control/finance/ledger', '?q=trade-9');
    expect(finLedger.domain).toBe('finance');
    expect(finLedger.section).toBe('ledger');
    expect(finLedger.query.get('q')).toBe('trade-9');

    const finPayments = parseControlRoute('/control/finance/payments');
    expect(finPayments.domain).toBe('finance');
    expect(finPayments.section).toBe('payments');

    const finAdjustments = parseControlRoute('/control/finance/adjustments');
    expect(finAdjustments.domain).toBe('finance');
    expect(finAdjustments.section).toBe('adjustments');
  });

  it('binds all M3 Resolutions, Disputes, Finance, Ledger, Payments, and Adjustments endpoints with CSRF', async () => {
    const seen: Array<{ method: string; url: string; csrf: string | null }> = [];
    const mockFetch = async (input: string, init?: RequestInit): Promise<Response> => {
      const headers = new Headers(init?.headers);
      seen.push({
        method: init?.method ?? 'GET',
        url: input,
        csrf: headers.get('X-CSRF-Token'),
      });
      if (input.endsWith('/api/csrf')) {
        return new Response(JSON.stringify({ token: 'm3-csrf' }), { status: 200 });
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

    // Resolutions & Disputes
    await api.listDeterminations({ status: 'proposed', limit: 25, include_total: true });
    await api.proposeDetermination(42, {
      outcome: 'yes',
      observed_value: '21.5%',
      source_url: 'https://statistics.gov.rw/publication/cpi',
      evidence_copy: 'Urban YoY CPI 21.5%',
      raw_payload_id: 7,
    });
    await api.approveDetermination(42, 101);
    await api.rejectDetermination(42, 101, 'Source mismatch observed');
    await api.approveDeterminationsBulk([{ market_id: 42, determination_id: 101 }]);
    await api.listDisputes({ status: 'open', market_id: 42, limit: 25 });
    await api.decideDispute(42, 55, { action: 'uphold', reason: 'Verified correction in PDF' });

    // Financial Integrity, Ledger, Payments & Adjustments
    await api.getFinanceInvestigations(100_000);
    await api.getFinanceOverview();
    await api.runReconcile();
    await api.listLedger({ account: 'cash', ref: 'trade-9', limit: 25 });
    await api.getLedgerDetail(88);
    await api.listPayments({ status: 'pending', direction: 'deposit', limit: 25 });
    await api.listAdjustments({ status: 'proposed', market_id: 42, limit: 25 });
    await api.proposeAdjustment(42, {
      user_id: 7,
      amount: 500,
      reason: 'Correction after settled dispute review',
    });
    await api.approveAdjustment(42, 19);

    const pairs = seen.map((s) => `${s.method} ${s.url.split('?')[0]}`);
    expect(pairs).toContain('GET /api/admin/determinations');
    expect(pairs).toContain('POST /api/admin/markets/42/determine');
    expect(pairs).toContain('POST /api/admin/markets/42/determinations/101/approve');
    expect(pairs).toContain('POST /api/admin/markets/42/determinations/101/reject');
    expect(pairs).toContain('POST /api/admin/determinations/approve-bulk');
    expect(pairs).toContain('GET /api/admin/disputes');
    expect(pairs).toContain('POST /api/admin/markets/42/disputes/55');
    expect(pairs).toContain('GET /api/admin/finance/investigations');
    expect(pairs).toContain('GET /api/admin/finance');
    expect(pairs).toContain('POST /api/admin/reconcile');
    expect(pairs).toContain('GET /api/admin/ledger');
    expect(pairs).toContain('GET /api/admin/ledger/88');
    expect(pairs).toContain('GET /api/admin/payments');
    expect(pairs).toContain('GET /api/admin/adjustments');
    expect(pairs).toContain('POST /api/admin/markets/42/adjustments');
    expect(pairs).toContain('POST /api/admin/markets/42/adjustments/19/approve');

    const mutations = seen.filter((s) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(s.method));
    expect(mutations.length).toBe(8);
    for (const mut of mutations) {
      expect(mut.csrf).toBe('m3-csrf');
    }

    const invUrl = seen.find((s) => s.url.startsWith('/api/admin/finance/investigations'))?.url ?? '';
    expect(invUrl).toContain('large_threshold=100000');
  });
});
