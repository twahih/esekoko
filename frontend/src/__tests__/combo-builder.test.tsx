import { describe, expect, it } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BackendAdapter } from '../api/adapters/backendAdapter';
import { MockAdapter } from '../api/adapters/mockAdapter';
import { ExchangeServicesProvider, type ExchangeBackendBridge } from '../api/ExchangeServicesContext';
import type { HttpClient } from '../api/client/httpClient';
import { ComboBuilderModal } from '../components/ComboBuilderModal';
import { ComboLaunchButton } from '../components/ComboLaunchButton';
import { NbaTradeTicket } from '../components/nba/NbaTradeTicket';
import { createInitialState } from '../engine';
import type { NbaComboLeg, NbaGame, NbaTicketSelection } from '../sports/nbaTypes';

const decodeHtml = (s: string) =>
  s
    .replace(/&#x27;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');

const SAMPLE_LIVE_GAME: NbaGame = {
  id: 'be-101',
  awayTeam: 'NYK',
  homeTeam: 'BOS',
  awayProb: 40,
  homeProb: 62,
  awayScore: 76,
  homeScore: 81,
  status: 'live',
  livePeriod: 'Q3 6:20',
  dayKey: 'today',
  dayLabel: 'Today',
  dateTimeLabel: 'Today · 7:30 PM',
  volumeContracts: 2100,
  backendGameId: 101,
  backendMarketId: '10101',
  hasLiveQuote: true,
};

function makeLiveBridge(adapter: MockAdapter): ExchangeBackendBridge {
  return {
    services: { core: adapter },
    refreshAccount: async () => null,
    refreshMarkets: async () => {},
    notify: () => {},
  } as unknown as ExchangeBackendBridge;
}

describe('Kalshi-style Combo Builder & COMBO launch button', () => {
  it('renders standalone COMBO pill button with optional leg count badge', () => {
    const emptyHtml = renderToStaticMarkup(<ComboLaunchButton onClick={() => {}} />);
    expect(emptyHtml.includes('COMBO')).toBe(true);
    expect(emptyHtml.includes('Open Combo builder')).toBe(true);

    const activeHtml = renderToStaticMarkup(<ComboLaunchButton legCount={3} onClick={() => {}} />);
    expect(activeHtml.includes('COMBO')).toBe(true);
    expect(activeHtml.includes('3 legs selected')).toBe(true);
    expect(activeHtml.includes('>3<')).toBe(true);
  });

  it('renders standalone COMBO pill directly above NbaTradeTicket when onOpenComboBuilder is provided', () => {
    const sel: NbaTicketSelection = {
      id: 'sel-1',
      kind: 'market',
      eventTitle: 'NYK vs BOS',
      outcomeLabel: 'Celtics win',
      teamCode: 'BOS',
      color: '#007A33',
      yesProb: 62,
      subtitle: 'LIVE Q3 · NBA',
      side: 'yes',
      backendMarketId: '10101',
    };

    const stubBridge = {
      services: { core: { kind: 'backend' } },
      refreshAccount: async () => null,
      refreshMarkets: async () => {},
      notify: () => {},
    } as unknown as ExchangeBackendBridge;

    const html = renderToStaticMarkup(
      <ExchangeServicesProvider value={stubBridge}>
        <NbaTradeTicket
          selection={sel}
          comboLegs={[]}
          availableCash={25000}
          locale="en"
          onChangeSide={() => {}}
          onSubmitOrder={() => {}}
          onOpenComboBuilder={() => {}}
        />
      </ExchangeServicesProvider>
    );

    const comboLaunchIdx = html.indexOf('Open Combo builder');
    const reviewBtnIdx = html.indexOf('Review Buy');
    expect(comboLaunchIdx >= 0).toBe(true);
    expect(reviewBtnIdx > comboLaunchIdx).toBe(true);
  });

  it('renders full-screen Combo builder empty state, category strip, and honest Sample data badges', () => {
    const state = createInitialState();
    const html = decodeHtml(
      renderToStaticMarkup(
        <ComboBuilderModal
          open
          onClose={() => {}}
          state={state}
          locale="en"
          comboLegs={[]}
          backendNbaGames={[SAMPLE_LIVE_GAME]}
          onChangeComboLegs={() => {}}
        />
      )
    );

    expect(html.includes('Combo builder')).toBe(true);
    expect(html.includes('Pick 2+ markets')).toBe(true);
    expect(html.includes('No selections yet')).toBe(true);
    expect(html.includes('YOUR COMBO')).toBe(true);
    expect(html.includes('NBA')).toBe(true);
    expect(html.includes('Weather')).toBe(true);
    expect(html.includes('Finance')).toBe(true);
    expect(html.includes('Companies')).toBe(true);
    expect(html.includes('Sample data')).toBe(true);
    expect(html.includes('LIVE')).toBe(true);
    expect(html.includes('Search markets')).toBe(true);
    expect(html.includes('Close combo builder')).toBe(true);
  });

  it('renders active 2-leg combo slip with Combined chance and Place 2-leg Combo CTA', () => {
    const state = createInitialState();
    const openMarkets = state.markets.filter((m) => m.status === 'open');
    expect(openMarkets.length >= 2).toBe(true);
    const legs: NbaComboLeg[] = [
      {
        selectionId: `mkt:${openMarkets[0].id}`,
        eventTitle: openMarkets[0].title.en,
        outcomeLabel: 'Yes',
        color: '#00a86b',
        prob: openMarkets[0].lastYesPrice,
        side: 'yes',
        backendMarketId: openMarkets[0].id,
      },
      {
        selectionId: `mkt:${openMarkets[1].id}`,
        eventTitle: openMarkets[1].title.en,
        outcomeLabel: 'No',
        color: '#e5484d',
        prob: 100 - openMarkets[1].lastYesPrice,
        side: 'no',
        backendMarketId: openMarkets[1].id,
      },
    ];

    const adapter = new MockAdapter(() => state);
    const html = decodeHtml(
      renderToStaticMarkup(
        <ExchangeServicesProvider value={makeLiveBridge(adapter)}>
          <ComboBuilderModal
            open
            onClose={() => {}}
            state={state}
            locale="en"
            comboLegs={legs}
            onChangeComboLegs={() => {}}
          />
        </ExchangeServicesProvider>
      )
    );

    expect(html.includes('2 legs')).toBe(true);
    expect(html.includes('Combined chance')).toBe(true);
    expect(html.includes('Place 2-leg Combo')).toBe(true);
    expect(html.includes('Clear all')).toBe(true);
    expect(html.includes('FOK')).toBe(true);
    expect(html.includes('Post-only')).toBe(true);
  });

  it('blocks live execution when a combo contains a sample-data preview leg', () => {
    const state = createInitialState();
    const openMarket = state.markets.find((m) => m.status === 'open')!;
    const legs: NbaComboLeg[] = [
      {
        selectionId: `mkt:${openMarket.id}`,
        eventTitle: openMarket.title.en,
        outcomeLabel: 'Yes',
        color: '#00a86b',
        prob: openMarket.lastYesPrice,
        side: 'yes',
        backendMarketId: openMarket.id,
      },
      {
        selectionId: 'preview-epl-1',
        eventTitle: 'Sample EPL match',
        outcomeLabel: 'Arsenal win',
        color: '#EF0107',
        prob: 58,
        side: 'yes',
        backendMarketId: undefined,
      },
    ];

    const html = decodeHtml(
      renderToStaticMarkup(
        <ComboBuilderModal
          open
          onClose={() => {}}
          state={state}
          locale="en"
          comboLegs={legs}
          onChangeComboLegs={() => {}}
        />
      )
    );

    expect(html.includes('Sample data')).toBe(true);
    expect(html.includes('Remove Sample data legs to execute on the live orderbook.')).toBe(true);
  });

  it('executes MockAdapter.quoteCombo & atomic placeCombo and rejects invalid combos', async () => {
    let state = createInitialState();
    state = {
      ...state,
      user: { ...state.user, signedIn: true, balance: 50_000 },
    };
    const adapter = new MockAdapter(
      () => state,
      (next) => {
        state = next;
      }
    );
    const openMarkets = state.markets.filter((m) => m.status === 'open');
    const m1 = openMarkets[0].id;
    const m2 = openMarkets[1].id;

    // < 2 legs rejected
    const tooFew = await adapter.placeCombo([{ marketId: m1, side: 'yes', price: 50, qty: 2 }]);
    expect(tooFew.ok).toBe(false);

    // Duplicate market rejected
    const dup = await adapter.quoteCombo([
      { marketId: m1, side: 'yes', price: 50, qty: 2 },
      { marketId: m1, side: 'no', price: 50, qty: 2 },
    ]);
    expect(dup.ok).toBe(false);

    // Post-only crossing leg rolls back atomically (balance unchanged)
    const balanceBefore = state.user.balance;
    const crossing = await adapter.placeCombo([
      { marketId: m1, side: 'yes', price: 99, qty: 1, postOnly: true },
      { marketId: m2, side: 'no', price: 5, qty: 1 },
    ]);
    expect(crossing.ok).toBe(false);
    expect(state.user.balance).toBe(balanceBefore);

    // Valid quote
    const quote = await adapter.quoteCombo([
      { marketId: m1, side: 'yes', price: 45, qty: 2 },
      { marketId: m2, side: 'no', price: 40, qty: 2 },
    ]);
    expect(quote.ok).toBe(true);
    if (quote.ok && quote.data) {
      expect(quote.data.leg_count).toBe(2);
      expect(quote.data.total_cost).toBe(170);
      expect(quote.data.max_payout).toBe(400);
    }

    // Valid atomic 2-leg execution
    const placed = await adapter.placeCombo([
      { marketId: m1, side: 'yes', price: 45, qty: 2 },
      { marketId: m2, side: 'no', price: 40, qty: 2 },
    ]);
    expect(placed.ok).toBe(true);
    if (placed.ok && placed.data) {
      expect(placed.data.leg_count).toBe(2);
    }

    const list = await adapter.listCombos();
    expect(list.ok).toBe(true);
    if (list.ok && list.data) {
      expect(list.data.length).toBe(1);
    }
  });

  it('calls POST /api/sports/nba/combo/quote from BackendAdapter.quoteCombo', async () => {
    const calls: Array<{ url: string; body: unknown }> = [];
    const fakeHttp = {
      post: async (url: string, body: unknown) => {
        calls.push({ url, body });
        return {
          leg_count: 2,
          total_cost: 160,
          total_fee: 4,
          max_payout: 400,
          legs: [],
        };
      },
    } as unknown as HttpClient;

    const adapter = new BackendAdapter(fakeHttp);
    const res = await adapter.quoteCombo([
      { marketId: '11', side: 'yes', price: 40, qty: 2, tif: 'fok', postOnly: false },
      { marketId: '22', side: 'no', price: 40, qty: 2, tif: 'gtc', postOnly: true },
    ]);

    expect(res.ok).toBe(true);
    expect(calls.length).toBe(1);
    expect(calls[0].url).toBe('/api/sports/nba/combo/quote');
    const body = calls[0].body as { legs: Array<Record<string, unknown>> };
    expect(body.legs[0].market_id).toBe(11);
    expect(body.legs[0].tif).toBe('fok');
    expect(body.legs[1].post_only).toBe(true);
  });
});
