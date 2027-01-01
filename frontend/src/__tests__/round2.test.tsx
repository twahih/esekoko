import { describe, expect, it } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { resolveFeatureFlags } from '../api/config/featureFlags';
import { BackendAdapter, mapBackendGovernance } from '../api/adapters/backendAdapter';
import type { HttpClient } from '../api/client/httpClient';
import type { BackendMarketDetail, BackendMeResponse } from '../api/contracts';
import { applyBackendAccountSnapshot } from '../api/syncBackendState';
import { PortfolioView } from '../components/PortfolioView';
import { createInitialState } from '../engine';

describe('Fix Round 2 frontend contracts & rendering', () => {
  it('Item 1: uses authoritative position cost from /api/me and shows unavailable for legacy null cost', () => {
    const base = createInitialState();
    const market = base.markets[0];
    const me = {
      id: 77,
      name: 'Cost Trader',
      phone: '250780000077',
      balance: 20_000,
      available: 20_000,
      kyc_status: 'verified',
      deposit_limit: 100_000,
      excluded_until: 0,
      is_admin: 0,
      phone_verified: 1,
      positions: [
        {
          user_id: 77,
          market_id: Number(market.id) || 1,
          yes: 10,
          no: 0,
          yes_cost_total: 420,
          no_cost_total: 0,
          title: market.title.en,
        },
      ],
      orders: [],
      history: [],
      payments: [],
    } as unknown as BackendMeResponse;

    // Ensure matching market id exists in base state
    const stateWithNumeric = {
      ...base,
      markets: [{ ...market, id: String(me.positions[0].market_id), lastYesPrice: 65 }],
      positions: {},
    };
    const hydrated = applyBackendAccountSnapshot(stateWithNumeric, me);
    const pos = hydrated.positions[String(me.positions[0].market_id)];
    expect(pos.yesCostTotal).toBe(420);
    expect(pos.noCostTotal).toBe(0);

    // Legacy null cost must NEVER be invented from current mark price
    const legacyMe = {
      ...me,
      positions: [
        {
          ...me.positions[0],
          yes_cost_total: null,
          no_cost_total: 0,
        },
      ],
    } as unknown as BackendMeResponse;
    const legacyState = applyBackendAccountSnapshot(stateWithNumeric, legacyMe);
    expect(legacyState.positions[String(me.positions[0].market_id)].yesCostTotal).toBe(null);

    const html = renderToStaticMarkup(
      <PortfolioView
        state={legacyState}
        locale="en"
        onOpenMarket={() => {}}
        onCancelOrder={() => {}}
        onCashout={() => {}}
        onBrowseMarkets={() => {}}
      />
    );
    expect(html.toLowerCase()).toContain('unavailable');
  });

  it('Item 4: maps recent_trades from backend market detail', () => {
    const detail = {
      id: 9,
      category: 'Economy',
      title: 'Test Market',
      rules: 'Rules',
      source: 'BNR',
      closes_at: 1_800_000_000,
      status: 'open',
      outcome: null,
      evidence: null,
      last: 61,
      ask_yes: 62,
      ask_no: 40,
      volume: 120,
      book: { yes: [[60, 10]], no: [[38, 10]] },
      history: [[1_700_000_000, 61]],
      recent_trades: [
        { id: 501, yes_price: 61, qty: 12, taker_side: 'yes', created: 1_700_000_123 },
      ],
      determination: null,
      disputes: [],
      adjustments: [],
      clarifications: [],
      audit: [],
    } as unknown as BackendMarketDetail;

    const mapped = mapBackendGovernance(detail);
    expect(mapped.recentTrades !== undefined).toBe(true);
    expect(mapped.recentTrades?.length).toBe(1);
    expect(mapped.recentTrades?.[0]).toEqual({
      id: '501',
      marketId: '9',
      yesPrice: 61,
      takerSide: 'yes',
      qty: 12,
      createdAt: 1_700_000_123_000,
    });
  });

  it('Item 5: enables liveSuggestions in backend mode and binds server price alerts API', async () => {
    expect(resolveFeatureFlags('backend').liveSuggestions).toBe(true);
    expect(resolveFeatureFlags('mock').liveSuggestions).toBe(false);

    const calls: Array<{ method: string; path: string; body?: unknown }> = [];
    const fakeHttp = {
      get: async (path: string) => {
        calls.push({ method: 'GET', path });
        return [];
      },
      post: async (path: string, body?: unknown) => {
        calls.push({ method: 'POST', path, body });
        return {
          id: 1,
          user_id: 7,
          market_id: 3,
          market_title: 'BNR rate',
          side: 'yes',
          direction: 'above',
          target_probability: 70,
          status: 'active',
          push_enabled: true,
          created: 1_700_000_000,
        };
      },
      patch: async (path: string, body?: unknown) => {
        calls.push({ method: 'PATCH', path, body });
        return {
          id: 1,
          user_id: 7,
          market_id: 3,
          market_title: 'BNR rate',
          side: 'yes',
          direction: 'above',
          target_probability: 70,
          status: 'paused',
          push_enabled: true,
          created: 1_700_000_000,
        };
      },
      delete: async (path: string) => {
        calls.push({ method: 'DELETE', path });
        return { ok: true };
      },
    } as unknown as HttpClient;

    const adapter = new BackendAdapter(fakeHttp);
    expect((await adapter.listPriceAlerts()).ok).toBe(true);
    expect(
      (
        await adapter.createPriceAlert({
          marketId: '3',
          side: 'yes',
          direction: 'above',
          targetProbability: 70,
          pushEnabled: true,
        })
      ).ok
    ).toBe(true);
    expect((await adapter.updatePriceAlert('1', { status: 'paused' })).ok).toBe(true);
    expect((await adapter.deletePriceAlert('1')).ok).toBe(true);

    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      'GET /api/alerts',
      'POST /api/alerts',
      'PATCH /api/alerts/1',
      'DELETE /api/alerts/1',
    ]);
  });
});
