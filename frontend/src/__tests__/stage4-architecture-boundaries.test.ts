import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createEmptyBackendState,
  getAvailableCash,
  getPosition,
  getReservedCash,
  markAllNotificationsRead,
  markNotificationsRead,
  otherSide,
  PAYOUT,
} from '../shared/stateSelectors';
import { ControlApi, controlApi, discoveryApi } from '../api/domains';
import { ControlApi as LegacyControlApi } from '../control/controlApi';
import { DISCOVERY_STREAM_PATH } from '../discovery/discoveryApi';
import { formatMult } from '../features/trading/ticket/ticketConfig';
import { getDelta, getVolatility, inferMarketFrequency } from '../features/markets/home/homeMetrics';
import type { Market } from '../types';

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(TEST_DIR, '../../..');

describe('Stage 4 — Frontend architecture boundaries & unified API domains', () => {
  it('exposes unified API domains with identical ControlApi and discovery exports', () => {
    expect(ControlApi).toBe(LegacyControlApi);
    expect(controlApi.ControlApi).toBe(ControlApi);
    expect(discoveryApi.DISCOVERY_STREAM_PATH).toBe(DISCOVERY_STREAM_PATH);
    expect(DISCOVERY_STREAM_PATH).toBe('/api/discovery/stream');

    const api = new ControlApi();
    expect(typeof api.getAdminMe).toBe('function');
    expect(typeof api.listMarketsV2).toBe('function');
    expect(typeof api.getFinanceOverview).toBe('function');
    expect(typeof api.getDataSources).toBe('function');
    expect(typeof api.getTradingOverview).toBe('function');
    expect(typeof api.getDiscoveryOverview).toBe('function');
  });

  it('removes direct engine.ts imports from App.tsx and keeps release stubbing wired', () => {
    const appSrc = readFileSync(resolve(ROOT_DIR, 'frontend/src/App.tsx'), 'utf-8');
    expect(/from\s+['"]\.\/engine['"]/.test(appSrc)).toBe(false);
    expect(appSrc).toContain("./shared/stateSelectors");
    expect(appSrc).toContain("./api/adapters/localExchangeFallback");

    const viteSrc = readFileSync(resolve(ROOT_DIR, 'vite.config.ts'), 'utf-8');
    expect(viteSrc).toContain('localExchangeFallback');
    expect(viteSrc).toContain('localExchangeStub');
  });

  it('computes pure state selectors without importing engine.ts demo logic', () => {
    expect(PAYOUT).toBe(100);
    expect(otherSide('yes')).toBe('no');
    expect(otherSide('no')).toBe('yes');

    const s = createEmptyBackendState();
    s.user.id = 'u1';
    s.user.balance = 5000;
    s.positions['m1'] = {
      marketId: 'm1',
      yes: 10,
      no: 0,
      yesCostTotal: 500,
      noCostTotal: 0,
    };
    s.orders = [
      // Closing order against held YES requires 0 cash reserve
      {
        id: 'o1',
        marketId: 'm1',
        userId: 'u1',
        side: 'no',
        price: 40,
        qty: 10,
        remaining: 10,
        status: 'open',
        createdAt: 1,
      },
      // Opening order requires remaining * (price + fee)
      {
        id: 'o2',
        marketId: 'm2',
        userId: 'u1',
        side: 'yes',
        price: 50,
        qty: 20,
        remaining: 20,
        status: 'open',
        createdAt: 2,
      },
    ];

    expect(getPosition(s, 'm1').yes).toBe(10);
    expect(getPosition(s, 'missing').yes).toBe(0);
    expect(getReservedCash(s)).toBe(20 * (50 + s.feePerContract));
    expect(getAvailableCash(s)).toBe(5000 - 20 * (50 + s.feePerContract));

    s.notifications = [
      { id: 'n1', userId: 'u1', title: 'Filled', body: 'ok', read: false, createdAt: 1 },
      { id: 'n2', userId: 'u1', title: 'Open', body: 'ok', read: false, createdAt: 2 },
    ];
    const readOne = markNotificationsRead(s, ['n1']);
    expect(readOne.notifications.find((n) => n.id === 'n1')?.read).toBe(true);
    expect(readOne.notifications.find((n) => n.id === 'n2')?.read).toBe(false);
    const readAll = markAllNotificationsRead(readOne);
    expect(readAll.notifications.every((n) => n.read)).toBe(true);
  });

  it('keeps extracted ticket and home metric helpers pure and accurate', () => {
    expect(formatMult(50)).toBe('2.00x');
    expect(formatMult(10)).toBe('10.0x');
    expect(formatMult(0)).toBe('—');

    const sampleMarket = {
      lastYesPrice: 60,
      history: [
        { t: 1, yes: 45 },
        { t: 2, yes: 70 },
        { t: 3, yes: 60 },
      ],
      period: 'Weekly close',
      title: { en: 'Sample weekly market', fr: '', rw: '' },
    } as unknown as Market;

    expect(getDelta(sampleMarket)).toBe(15);
    expect(getVolatility(sampleMarket)).toBe(25);
    expect(inferMarketFrequency(sampleMarket)).toBe('weekly');
  });
});
