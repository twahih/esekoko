import { describe, expect, it } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import marketRulesJson from '../../../esekoko-brand/locales/market-rules.json';
import { BackendAdapter } from '../api/adapters/backendAdapter';
import { MockAdapter } from '../api/adapters/mockAdapter';
import type { HttpClient } from '../api/client/httpClient';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MarketCard } from '../components/MarketCard';
import { createInitialState } from '../engine';

describe('Slice 2 NISR CPI Pilot, Kalshi Buckets & Manual Ops', () => {
  it('configures Dec 2026 CPI mutually-exclusive 3-bucket event, 15d void horizon, and drafted pre-pilot markets', () => {
    const state = createInitialState();
    const bucketEvent = state.events.find((e) => e.id === 'dec-2026-cpi-buckets');
    expect(Boolean(bucketEvent)).toBe(true);
    expect(bucketEvent?.mutuallyExclusive).toBe(true);

    const bucketMarkets = state.markets.filter((m) => m.eventId === 'dec-2026-cpi-buckets');
    expect(bucketMarkets.length).toBe(3);
    expect(bucketMarkets.map((m) => m.shortLabel?.en)).toEqual(['≤ 22.0%', '22.1%–23.5%', '> 23.5%']);
    expect(bucketMarkets.every((m) => m.rules.en.includes('15 days after expected publication'))).toBe(
      true
    );

    const anchor = state.markets.find((m) => m.id === 'urban-inflation-dec-2026');
    const expectedPubMs = Date.parse('2027-01-10T10:00:00+02:00');
    expect(anchor?.closesAt).toBe(Date.parse('2027-01-08T23:59:00+02:00'));
    expect(anchor?.latestDeterminationAt).toBe(expectedPubMs + 15 * 86_400 * 1000);
    expect(anchor?.rules.en).toContain('15 days after expected publication');
    expect(anchor?.rules.fr).toContain('15 jours');

    // Drafted markets (BNR CBR, 3 RPL Season Champion markets, Urban Food CPI) excluded from open list
    expect(state.markets.some((m) => m.id === 'bnr-rate-hike-2027')).toBe(false);
    expect(state.markets.some((m) => m.id === 'urban-food-inflation-jan-2027')).toBe(false);
    expect(state.markets.some((m) => m.eventId === 'rpl-2026-27')).toBe(false);

    // Localized JSON uses 15-day horizon for Dec 2026 CPI and preserves inequality wording
    const anchorJson = (marketRulesJson as Array<Record<string, string>>)[0];
    expect(anchorJson.en).toContain('15 days');
    expect(anchorJson.en).toContain('strictly above 21.5%');
    expect(anchorJson.fr).toContain('dépasse strictement 21,5 %');
    expect(anchorJson.fr).toContain('15 jours');
    expect(anchorJson.rw).toContain('15');
  });

  it('renders Kalshi-style stacked bucket rows without any CC BY 4.0 attribution', () => {
    const state = createInitialState();
    const bucketEvent = state.events.find((e) => e.id === 'dec-2026-cpi-buckets')!;
    const bucketMarkets = state.markets.filter((m) => m.eventId === 'dec-2026-cpi-buckets');

    const html = renderToStaticMarkup(
      <MarketCard
        state={state}
        market={bucketMarkets[0]}
        event={bucketEvent}
        eventMarkets={bucketMarkets}
        locale="en"
        viewMode="prediction"
        isWatched={false}
        onToggleWatch={() => {}}
        onOpenMarket={() => {}}
        onQuickTrade={() => {}}
      />
    );

    expect(html).toContain('8 Jan 2027');
    expect(html).toContain('≤ 22.0%');
    expect(html).toContain('22.1%–23.5%');
    expect(html).toContain('&gt; 23.5%');
    expect(html).toContain('28%');
    expect(html).toContain('52%');
    expect(html).toContain('20%');
    expect(html).toContain('--series-1');
    expect(html).toContain('--series-2');
    expect(html).toContain('--series-3');
    expect(html.includes('CC BY 4.0')).toBe(false);
  });

  it('supports operator-triggered NISR CPI run & manual observations in MockAdapter and BackendAdapter', async () => {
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
    expect(ds.data?.registry.nisr_cpi?.default_refresh_seconds).toBe(0);
    expect(ds.data?.registry.nisr_cpi?.attribution?.required).toBe(false);

    const dry = await mock.adminRunNisrCpi({ period: '2026-11', dryRun: true });
    expect(dry.ok).toBe(true);
    expect(dry.data?.dry_run).toBe(true);
    expect(dry.data?.proposal_blocked).toBe(false);

    const liveRun = await mock.adminRunNisrCpi({ period: '2026-10', dryRun: false });
    expect(liveRun.ok).toBe(true);
    const archivedPayloadId = liveRun.data!.raw_payload!.id;

    const man = await mock.adminCreateObservation({
      source: 'nisr_cpi',
      seriesCode: 'RWA.CPI.URBAN.YOY',
      period: '2026-12',
      value: 22.8,
      momValue: 1.3,
      unit: 'pct_yoy',
      sourceUrl: 'https://statistics.gov.rw/cpi-dec-2026',
      rawPayloadId: archivedPayloadId,
    });
    expect(man.ok).toBe(true);
    expect(man.data?.value).toBe('22.8');

    const calls: Array<{ url: string; body: unknown }> = [];
    const stubHttp = {
      get: async <T,>(url: string) => ({ url } as unknown as T),
      post: async <T,>(url: string, body?: unknown) => {
        calls.push({ url, body });
        return { ok: true, id: 1 } as unknown as T;
      },
      patch: async <T,>() => ({} as T),
      delete: async <T,>() => ({} as T),
    } as unknown as HttpClient;

    const backend = new BackendAdapter(stubHttp);
    await backend.adminRunNisrCpi({ period: '2026-12', dryRun: true, fetchRemote: false });
    await backend.adminCreateObservation({
      source: 'nisr_cpi',
      seriesCode: 'RWA.CPI.URBAN.YOY',
      period: '2026-12',
      value: 22.8,
      rawPayloadId: 55,
      sourceUrl: 'https://statistics.gov.rw/cpi',
    });
    expect(calls[0].url).toBe('/api/admin/sources/nisr_cpi/run');
    expect(calls[1].url).toBe('/api/admin/observations');
    expect((calls[1].body as Record<string, unknown>).raw_payload_id).toBe(55);
  });

  it('enforces the 5-item CPI verification checklist in Control Centre SourcesWorkspace', () => {
    const src = readFileSync(
      resolve(dirname(fileURLToPath(import.meta.url)), '../control/components/SourcesWorkspace.tsx'),
      'utf-8'
    );
    expect(src).toContain('CPI_CHECKLIST_ITEMS');
    expect(src).toContain('urban_index_confirmed');
    expect(src).toContain('base_year_confirmed');
    expect(src).toContain('html_pdf_parity_confirmed');
    expect(src).toContain('threshold_inequality_confirmed');
    expect(src).toContain('first_release_confirmed');
  });
});
