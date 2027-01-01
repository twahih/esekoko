import { describe, expect, it } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { applyBackendAccountSnapshot } from '../api/syncBackendState';
import type { BackendMeResponse } from '../api/contracts';
import { MarketCard } from '../components/MarketCard';
import { createInitialState, getBestBid } from '../engine';
import { formatKigaliDate, formatKigaliTime, formatPrice, formatVolumeContracts } from '../i18n';
import { toTimestampMs } from '../utils/time';
import { getMarketPrices, isMarketOpenForTrading } from '../utils/marketPricing';

describe('Part A data correctness & shared source-of-truth helpers', () => {
  it('Symptom 1: derives best bid from market askNo/askYes when state.orders lacks public book', () => {
    const base = createInitialState();
    const market = {
      ...base.markets[0],
      id: '99',
      lastYesPrice: 37,
      askYes: 36,
      askNo: 68,
    };
    const state = { ...base, markets: [market], orders: [] };
    // Best YES bid = 100 - best NO ask = 100 - 68 = 32
    expect(getBestBid(state, '99', 'yes')).toBe(32);
    // Best NO bid = 100 - best YES ask = 100 - 36 = 64
    expect(getBestBid(state, '99', 'no')).toBe(64);

    const prices = getMarketPrices(state, market);
    expect(prices.bestYesAsk).toBe(36);
    expect(prices.bestNoAsk).toBe(68);
    expect(prices.bestYesBid).toBe(32);
    expect(prices.bestNoBid).toBe(64);
    expect(prices.midpointYes).toBe(34);
    expect(prices.spreadYes).toBe(4);
    expect(prices.isTwoSided).toBe(true);
    expect(prices.isOneSided).toBe(false);
  });

  it('Symptom 2: normalizes Unix seconds to ms and rejects 0/unset timestamps (no 1970 dates)', () => {
    // Real Unix seconds from isoko.db (Dec 29, 2026)
    const sec = 1798583659.654;
    expect(toTimestampMs(0)).toBe(null);
    expect(toTimestampMs(null)).toBe(null);
    expect(toTimestampMs(undefined)).toBe(null);
    expect(toTimestampMs(sec)).toBe(1798583659654);

    const formatted = formatKigaliDate(sec, 'en');
    expect(formatted).toContain('2026');
    expect(formatted.includes('1970')).toBe(false);
    expect(/^\d{2}:\d{2}$/.test(formatKigaliTime(sec))).toBe(true);
    expect(formatKigaliDate(0, 'en')).toBe('—');
  });

  it('Symptom 5: formats contract volume WITHOUT falsely prefixing RWF', () => {
    const base = createInitialState();
    const market = { ...base.markets[0], volumeContracts: 578, status: 'open' as const };
    const html = renderToStaticMarkup(
      <MarketCard
        state={{ ...base, markets: [market] }}
        market={market}
        locale="en"
        viewMode="prediction"
        isWatched={false}
        onToggleWatch={() => {}}
        onOpenMarket={() => {}}
        onQuickTrade={() => {}}
      />
    );
    expect(html.includes('RWF 578 vol')).toBe(false);
    expect(html).toContain('578');
    expect(formatVolumeContracts(578, 'en')).toContain('578');
    expect(formatVolumeContracts(578, 'en').includes('RWF')).toBe(false);
    expect(formatPrice(36, 'en')).toBe('RWF 36');
    expect(formatPrice(36, 'fr')).toBe('36 RWF');
  });

  it('Symptom 6: treats expired or closed markets as not open for trading', () => {
    const base = createInitialState();
    const futureClose = Date.now() + 3600_000;
    const pastClose = Date.now() - 3600_000;
    expect(
      isMarketOpenForTrading({ ...base.markets[0], status: 'open', closesAt: futureClose })
    ).toBe(true);
    expect(
      isMarketOpenForTrading({ ...base.markets[0], status: 'open', closesAt: pastClose })
    ).toBe(false);
    expect(
      isMarketOpenForTrading({ ...base.markets[0], status: 'closed', closesAt: futureClose })
    ).toBe(false);
    expect(
      isMarketOpenForTrading({ ...base.markets[0], status: 'settled', closesAt: futureClose })
    ).toBe(false);
  });

  it('Symptom 8: preserves real created timestamp for open orders from /api/me', () => {
    const base = createInitialState();
    const orderCreatedSec = 1798583659;
    const me = {
      id: 42,
      name: 'Sync Trader',
      phone: '250780000042',
      balance: 10000,
      available: 9000,
      kyc_status: 'verified',
      deposit_limit: 100000,
      excluded_until: 0,
      is_admin: 0,
      phone_verified: 1,
      positions: [],
      orders: [
        {
          id: 501,
          market_id: 16,
          side: 'yes',
          price: 40,
          remaining: 10,
          created: orderCreatedSec,
          title: 'Test',
        },
      ],
      history: [],
      payments: [],
    } as unknown as BackendMeResponse;
    const next = applyBackendAccountSnapshot(base, me);
    const synced = next.orders.find((o) => o.id === '501');
    expect(Boolean(synced)).toBe(true);
    expect(synced!.createdAt).toBe(orderCreatedSec * 1000);
  });
});
