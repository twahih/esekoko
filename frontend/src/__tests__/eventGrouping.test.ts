import { describe, expect, test } from 'bun:test';
import type { Market, MarketEvent } from '../types';
import {
  countGroupedEvents,
  groupMarketsToDisplayItems,
  resolveEventForMarket,
  sortEventMarkets,
} from '../utils/eventGrouping';

function makeMarket(overrides: Partial<Market> & { id: string }): Market {
  const { id, ...rest } = overrides;
  return {
    id,
    category: 'Sports',
    title: { en: `Market ${id}`, rw: `Isoko ${id}`, fr: `Marché ${id}` },
    rules: { en: 'Official resolution rules.', rw: 'Amategeko.', fr: 'Règles officielles.' },
    source: 'Official Source',
    closesAt: Date.now() + 86_400_000,
    latestDeterminationAt: Date.now() + 172_800_000,
    delayPolicy: 'Follow published rules.',
    revisionPolicy: 'First published governs.',
    cancellationPolicy: 'Void if cancelled.',
    status: 'open',
    volumeContracts: 100,
    history: [{ ts: Date.now(), yes: 50 }],
    clarifications: [],
    lastYesPrice: 50,
    ...rest,
  };
}

describe('Canonical Event -> Market -> Outcome grouping & sorting', () => {
  test('groups 3 RPL fixture outcome markets into one fixture_3way event ordered Home -> Draw -> Away', () => {
    const ev: MarketEvent = {
      id: 'ev-rpl-1',
      category: 'Sports',
      title: { en: 'APR FC vs Rayon Sports', rw: 'APR FC na Rayon Sports', fr: 'APR FC vs Rayon Sports' },
      kicker: { en: 'Rwanda Premier League', rw: 'Rwanda Premier League', fr: 'Rwanda Premier League' },
      description: { en: 'Matchweek 16', rw: 'Matchweek 16', fr: 'Matchweek 16' },
      mutuallyExclusive: true,
      marketIds: ['m-away', 'm-draw', 'm-home'],
      eventKind: 'fixture',
    };
    const away = makeMarket({
      id: 'm-away',
      eventId: 'ev-rpl-1',
      gameId: '388',
      outcomeKey: 'away',
      shortLabel: { en: 'Rayon Sports', rw: 'Rayon Sports', fr: 'Rayon Sports' },
      volumeContracts: 120,
      lastYesPrice: 31,
    });
    const draw = makeMarket({
      id: 'm-draw',
      eventId: 'ev-rpl-1',
      gameId: '388',
      outcomeKey: 'draw',
      shortLabel: { en: 'Draw', rw: 'Kunganya', fr: 'Match nul' },
      volumeContracts: 80,
      lastYesPrice: 27,
    });
    const home = makeMarket({
      id: 'm-home',
      eventId: 'ev-rpl-1',
      gameId: '388',
      outcomeKey: 'home',
      shortLabel: { en: 'APR FC', rw: 'APR FC', fr: 'APR FC' },
      volumeContracts: 200,
      lastYesPrice: 42,
    });

    const items = groupMarketsToDisplayItems([away, draw, home], [ev]);
    expect(items.length).toBe(1);
    expect(items[0].kind).toBe('fixture_3way');
    expect(items[0].totalVolume).toBe(400);
    expect(items[0].markets.map((m) => m.outcomeKey)).toEqual(['home', 'draw', 'away']);
    expect(items[0].primaryMarket.id).toBe('m-home');
    expect(countGroupedEvents([away, draw, home], [ev])).toBe(1);
  });

  test('groups NBA games with synthetic parent event fallback when event record absent and orders Weather/CPI numeric thresholds ascending', () => {
    const nbaMarket = makeMarket({
      id: 'nba-1',
      gameId: '991',
      outcomeKey: 'moneyline',
      game: {
        id: '991',
        sport: 'basketball',
        league: 'national-basketball-association',
        status: 'upcoming',
        statusText: 'Scheduled',
        startTime: 1800000000,
        homeTeamName: 'Boston Celtics',
        awayTeamName: 'Miami Heat',
        homeScore: null,
        awayScore: null,
        liveMinute: null,
        matchweek: null,
        season: '2026-27',
        providerRef: 'nba:991',
      },
    });
    const wHi = makeMarket({
      id: 'w-20',
      eventId: 'ev-weather-1',
      category: 'Weather & farming',
      outcomeKey: 'bucket',
      thresholdValue: 20,
      shortLabel: { en: '20+ mm', rw: '20+ mm', fr: '20+ mm' },
      volumeContracts: 50,
    });
    const wLo = makeMarket({
      id: 'w-0',
      eventId: 'ev-weather-1',
      category: 'Weather & farming',
      outcomeKey: 'bucket',
      thresholdValue: 0,
      shortLabel: { en: '< 5 mm', rw: '< 5 mm', fr: '< 5 mm' },
      volumeContracts: 30,
    });
    const wMid = makeMarket({
      id: 'w-5',
      eventId: 'ev-weather-1',
      category: 'Weather & farming',
      outcomeKey: 'bucket',
      thresholdValue: 5,
      upperThresholdValue: 20,
      shortLabel: { en: '5 – 20 mm', rw: '5 – 20 mm', fr: '5 – 20 mm' },
      volumeContracts: 70,
    });

    const items = groupMarketsToDisplayItems([nbaMarket, wHi, wLo, wMid], []);
    expect(items.length).toBe(2);
    expect(items[0].kind).toBe('fixture_binary');
    expect(items[0].event?.title.en).toBe('Boston Celtics vs Miami Heat');

    expect(items[1].kind).toBe('event_multi');
    expect(items[1].markets.map((m) => m.id)).toEqual(['w-0', 'w-5', 'w-20']);
    expect(items[1].totalVolume).toBe(150);
  });

  test('resolveEventForMarket gathers all siblings and sortEventMarkets handles mixed ids cleanly', () => {
    const cpiEv: MarketEvent = {
      id: 'ev-cpi',
      category: 'Economy',
      title: { en: 'Rwanda Urban CPI YoY — 2027-01', rw: 'CPI', fr: 'CPI' },
      kicker: { en: 'Economy', rw: 'Ubukungu', fr: 'Économie' },
      description: { en: 'NISR CPI release', rw: 'NISR CPI', fr: 'NISR CPI' },
      mutuallyExclusive: true,
      marketIds: ['302', '301', '303'],
      eventKind: 'indicator',
    };
    const b1 = makeMarket({ id: '301', eventId: 'ev-cpi', category: 'Economy', thresholdValue: 0 });
    const b2 = makeMarket({ id: '302', eventId: 'ev-cpi', category: 'Economy', thresholdValue: 5 });
    const b3 = makeMarket({ id: '303', eventId: 'ev-cpi', category: 'Economy', thresholdValue: 6.5 });
    const sorted = sortEventMarkets([b3, b1, b2]);
    expect(sorted.map((m) => m.id)).toEqual(['301', '302', '303']);

    const resolved = resolveEventForMarket(b2, [cpiEv], [b3, b1, b2]);
    expect(resolved.event?.id).toBe('ev-cpi');
    expect(resolved.eventMarkets.map((m) => m.id)).toEqual(['301', '302', '303']);
  });
});
