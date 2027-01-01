import { describe, expect, it } from 'bun:test';
import { BackendAdapter } from '../api/adapters/backendAdapter';
import { MockAdapter } from '../api/adapters/mockAdapter';
import type { HttpClient } from '../api/client/httpClient';
import { createInitialState } from '../engine';

describe('Rwanda Market Supply (Slices 3-6) frontend contracts & seed', () => {
  it('seeds open RPL Matchweek 16 3-way events, Finance T-Bill, and Companies BOK while keeping drafts excluded', () => {
    const state = createInitialState();

    // 2 upcoming 3-way RPL Matchweek 16 events (6 markets total)
    const mw16Events = state.events.filter(
      (e) => e.id === 'rpl-mw16-al-hilal-gorilla' || e.id === 'rpl-mw16-kiyovu-mukura'
    );
    expect(mw16Events.length).toBe(2);
    expect(mw16Events.every((e) => e.mutuallyExclusive)).toBe(true);

    const mw16Markets = state.markets.filter(
      (m) => m.eventId === 'rpl-mw16-al-hilal-gorilla' || m.eventId === 'rpl-mw16-kiyovu-mukura'
    );
    expect(mw16Markets.length).toBe(6);

    // Finance & Companies additions
    expect(state.markets.some((m) => m.id === 'bnr-tbill-91d-q1-2027' && m.category === 'Finance')).toBe(true);
    expect(state.markets.some((m) => m.id === 'rse-bok-760-q1-2027' && m.category === 'Companies')).toBe(true);

    // Drafted markets remain excluded from open markets
    expect(state.markets.some((m) => m.id === 'bnr-rate-hike-2027')).toBe(false);
    expect(state.markets.some((m) => m.id === 'urban-food-inflation-jan-2027')).toBe(false);
    expect(state.markets.some((m) => m.eventId === 'rpl-2026-27')).toBe(false);
  });

  it('supports RPL attribution, attribution policy (CPI none vs World Bank CC BY 4.0), BNR FX flag gate, and automation gates in MockAdapter', async () => {
    const base = createInitialState();
    let mockState = {
      ...base,
      user: { ...base.user, signedIn: true, isAdmin: true },
    };
    const mock = new MockAdapter(
      () => mockState,
      (next) => {
        mockState = next;
      }
    );

    const ds = await mock.adminGetDataSources();
    expect(ds.ok).toBe(true);
    expect(ds.data?.registry.nisr_cpi?.attribution?.required).toBe(false);
    expect(String(ds.data?.registry.nisr_cpi?.attribution?.text ?? '').includes('CC BY 4.0')).toBe(false);
    expect(ds.data?.registry.worldbank?.attribution?.required).toBe(true);
    expect(String(ds.data?.registry.worldbank?.attribution?.text ?? '')).toContain('CC BY 4.0');
    expect(Boolean(ds.data?.registry.rpl_official)).toBe(true);
    expect(Boolean(ds.data?.registry.bnr_fx)).toBe(true);
    expect(Boolean(ds.data?.registry.bnr_cbr)).toBe(true);
    expect(Boolean(ds.data?.registry.open_meteo)).toBe(true);
    expect(Boolean(ds.data?.registry.rse)).toBe(true);
    expect(Boolean(ds.data?.registry.rdb)).toBe(true);

    const rplRes = await mock.getRplMatches();
    expect(rplRes.ok).toBe(true);
    const attrText =
      typeof rplRes.data?.attribution === 'string'
        ? rplRes.data.attribution
        : String(rplRes.data?.attribution?.text ?? '');
    expect(attrText).toContain('Powered by SportScore');

    const runRpl = await mock.adminRunRplSource({ target: 'fixtures', dryRun: true });
    expect(runRpl.ok).toBe(true);

    const fxBlocked = await mock.adminRunBnrFx({ period: '2026-12-28', fetchRemote: true, dryRun: true });
    expect(fxBlocked.ok).toBe(false);
    expect(fxBlocked.status).toBe(403);

    const gates = await mock.adminGetAutomationGates();
    expect(gates.ok).toBe(true);
    expect((gates.data?.gates.length ?? 0) > 0).toBe(true);

    const blockedToggle = await mock.adminToggleAutomationGate('bnr_cbr', true);
    expect(blockedToggle.ok).toBe(false);
  });

  it('wires BackendAdapter endpoints for RPL matches, Rwanda source runners, and automation gates', async () => {
    const calls: Array<{ url: string; method: string }> = [];
    const client = {
      get: async <T,>(url: string) => {
        calls.push({ url, method: 'GET' });
        return { url } as unknown as T;
      },
      post: async <T,>(url: string) => {
        calls.push({ url, method: 'POST' });
        return { ok: true, id: 1 } as unknown as T;
      },
      patch: async <T,>() => ({} as T),
      delete: async <T,>() => ({} as T),
    } as unknown as HttpClient;

    const adapter = new BackendAdapter(client);
    await adapter.getRplMatches();
    await adapter.adminRunRplSource({ target: 'fixtures', dryRun: true });
    await adapter.adminRunBnrFx({ period: '2026-12', dryRun: true });
    await adapter.adminRunOpenMeteo({ period: '2026-12', dryRun: true });
    await adapter.adminRunRse({ period: '2026-12', dryRun: true });
    await adapter.adminRunWorldBank({ dryRun: true });
    await adapter.adminBnrMpcHalt({ reason: 'Pre-MPC halt' });
    await adapter.adminGetAutomationGates();
    await adapter.adminToggleAutomationGate('rpl_official', true);

    expect(calls).toEqual([
      { url: '/api/rpl/matches', method: 'GET' },
      { url: '/api/admin/sources/rpl/run', method: 'POST' },
      { url: '/api/admin/sources/bnr_fx/run', method: 'POST' },
      { url: '/api/admin/sources/open_meteo/run', method: 'POST' },
      { url: '/api/admin/sources/rse/run', method: 'POST' },
      { url: '/api/admin/sources/worldbank/run', method: 'POST' },
      { url: '/api/admin/bnr/mpc-halt', method: 'POST' },
      { url: '/api/admin/automation-gates', method: 'GET' },
      { url: '/api/admin/automation-gates/rpl_official', method: 'POST' },
    ]);
  });
});
