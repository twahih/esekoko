import { describe, expect, it } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { NbaTradeTicket } from '../components/nba/NbaTradeTicket';
import { BetTicket } from '../components/BetTicket';
import { NbaGameDetailView } from '../components/nba/NbaGameDetailView';
import { MarketDetailView } from '../components/MarketDetailView';
import { HomeView } from '../components/HomeView';
import { PortfolioView } from '../components/PortfolioView';
import { formatEpoch, formatShortEpoch } from '../control/format';
import { createInitialState } from '../engine';
import { makeNbaGameSelection } from '../components/nba/LiveNbaCard';
import type { ExchangeState, Market } from '../types';
import { ExchangeServicesProvider } from '../api/ExchangeServicesContext';
import type { BackendPortfolioResponse } from '../api/contracts';
import type { ExchangeServices } from '../api/services';

function makeNbaGameFixture() {
  const futureMs = Date.now() + 7_200_000;
  return {
    id: 'be-77',
    backendGameId: 77,
    backendMarketId: '7701',
    dayKey: 'today' as const,
    dayLabel: 'Later today',
    dateTimeLabel: 'May 1 @ 8:00 PM',
    tipoffHeading: 'Fri, May 1',
    tipoffTimeLabel: '8:00 PM',
    startTimestampMs: futureMs,
    status: 'upcoming' as const,
    awayTeam: 'NYK',
    homeTeam: 'BOS',
    awayProb: 45,
    homeProb: 55,
    askYes: 58,
    askNo: 48,
    bestYesBid: 52,
    bestNoBid: 42,
    midpointYes: 55,
    bookState: 'two_sided' as const,
    volumeContracts: 0,
    tradersLabel: 'Live book',
    trending: false,
    moneylineLabel: 'BOS vs NYK',
    moneylineMarketId: '7701',
    marketStatus: 'open' as const,
  };
}

describe('Clarity round: ticket, outcome buttons, wording, positions, activity, CAT timezone', () => {
  it('NbaTradeTicket uses executable ask (58 RWF) for buy instead of midpoint (55 RWF) and avoids Scheduled NBA in summary', () => {
    const game = makeNbaGameFixture();
    const sel = makeNbaGameSelection(game, 'home', 'yes');
    const html = renderToStaticMarkup(
      <NbaTradeTicket
        selection={sel}
        comboLegs={[]}
        availableCash={100_000}
        locale="en"
        marketStatus="open"
        heldYes={10}
        heldNo={0}
        bestBid={52}
        bestAsk={58}
        onChangeSide={() => {}}
        onSubmitOrder={() => {}}
      />
    );
    // Must show executable ask 58 RWF, never midpoint 55 RWF in Price per contract or buy pill
    expect(html).toContain('58 RWF');
    expect(html.includes('>55 RWF<')).toBe(false);
    expect(html.includes('Scheduled · NBA')).toBe(false);
    expect(html.toLowerCase()).toContain('bos');
  });

  it('NbaTradeTicket does not invent an executable ask when bestAsk is null', () => {
    const game = makeNbaGameFixture();
    const sel = makeNbaGameSelection(game, 'home', 'yes');
    const html = renderToStaticMarkup(
      <NbaTradeTicket
        selection={sel}
        comboLegs={[]}
        availableCash={100_000}
        locale="en"
        marketStatus="open"
        heldYes={0}
        heldNo={0}
        bestBid={null}
        bestAsk={null}
        onChangeSide={() => {}}
        onSubmitOrder={() => {}}
      />
    );
    expect(html.includes('55 RWF')).toBe(false);
    expect(html).toContain('—');
  });

  it('NbaGameDetailView shows both Yes and No buttons inline per team and omits fabricated Arena', () => {
    const game = makeNbaGameFixture();
    const base = createInitialState();
    const market: Market = {
      ...base.markets[0],
      id: '7701',
      category: 'Sports',
      status: 'open',
      askYes: 58,
      askNo: 48,
      bestYesBid: 52,
      bestNoBid: 42,
      midpointYes: 55,
      lastYesPrice: 55,
      closesAt: Date.now() + 7_200_000,
    };
    const html = renderToStaticMarkup(
      <NbaGameDetailView
        gameId={game.id}
        locale="en"
        traderHandle="Alice"
        viewerId="u-1"
        isSignedIn={true}
        selectedSelectionId={`nba-${game.id}-ml-home-yes`}
        backendGames={[game]}
        linkedMarket={market}
        onSelectOutcome={() => {}}
        onOpenGame={() => {}}
        onBack={() => {}}
      />
    );
    // Both Yes and No buttons are shown inline per team by default (Kalshi style)
    expect(html).toContain('Yes 58 RWF');
    expect(html).toContain('No 48 RWF');
    expect(html.includes('ADVANCED ·')).toBe(false);
    // Must not invent "Boston Arena" when venue is undefined
    expect(html.includes('Boston Arena')).toBe(false);
    // Must not use EAT or UTC labels
    expect(/\b(UTC|EAT)\b/.test(html)).toBe(false);
  });

  it('MarketDetailView shows both Yes and No buttons inline and Order Book by default', () => {
    const base = createInitialState();
    const multiEvent = base.events.find((e) => e.mutuallyExclusive && base.markets.filter((m) => m.eventId === e.id).length > 1)!;
    const legs = base.markets.filter((m) => m.eventId === multiEvent.id);
    const first = legs[0];
    const html = renderToStaticMarkup(
      <MarketDetailView
        state={base}
        market={first}
        event={multiEvent}
        locale="en"
        isWatched={false}
        onToggleWatch={() => {}}
        onShare={() => {}}
        onSelectMarket={() => {}}
        onOpenRelatedMarket={() => {}}
        onBack={() => {}}
        onTrade={() => {}}
        onOpenMobileTicket={() => {}}
      />
    );
    // Multi-outcome table shows both Yes and No buttons inline for every row and Order book collapsed by default
    const cleanHtml = html.replace(/<!--[\s\S]*?-->/g, '');
    const yesBtnMatches = cleanHtml.match(/>Yes\s+(?:RWF\s+\d+|\d+\s+RWF|—)</g) ?? [];
    const noBtnMatches = cleanHtml.match(/>No\s+(?:RWF\s+\d+|\d+\s+RWF|—)</g) ?? [];
    expect(yesBtnMatches.length >= legs.length).toBe(true);
    expect(noBtnMatches.length >= legs.length).toBe(true);
    expect(cleanHtml).toContain('aria-expanded="false"');
    expect(cleanHtml.includes('Order book')).toBe(false);
    expect(cleanHtml.includes('Advanced · Order book')).toBe(false);
    expect(/\b(UTC|EAT)\b/.test(cleanHtml)).toBe(false);
  });

  it('PortfolioView leads with Cash-out (after fees), Paid (incl. fees), Cash-out P/L and puts Mark under Advanced', () => {
    const base = createInitialState();
    const market: Market = {
      ...base.markets[0],
      id: '55',
      title: { en: 'BOS vs MIA', fr: 'BOS vs MIA', rw: 'BOS vs MIA' },
      yesLabel: { en: 'Boston Celtics', fr: 'Boston Celtics', rw: 'Boston Celtics' },
      noLabel: { en: 'Miami Heat', fr: 'Miami Heat', rw: 'Miami Heat' },
      yesCondition: { en: 'if Boston wins', fr: 'si Boston gagne', rw: 'niba Boston itsinze' },
      noCondition: { en: 'if Miami wins', fr: 'si Miami gagne', rw: 'niba Miami itsinze' },
      lastYesPrice: 70,
      askYes: 62,
      askNo: 42,
      bestYesBid: 58,
      bestNoBid: 38,
      midpointYes: 60,
      closesAt: Date.now() + 7_200_000,
      status: 'open',
    };
    const state: ExchangeState = {
      ...base,
      markets: [market],
      user: { ...base.user, id: '10', signedIn: true, balance: 90_000 },
      positions: {
        '55': { marketId: '55', yes: 10, no: 0, yesCostTotal: 600, noCostTotal: 0 },
      },
    };
    const pf: BackendPortfolioResponse = {
      balance: 90_000,
      reserved: 0,
      available: 90_000,
      marked_value: 600,
      cashout_value: 570,
      cost_paid_total: 610,
      cashout_pnl: -40,
      value: 90_600,
      equity: 90_600,
      profit_loss: -40,
      counts: {
        open_positions: 1,
        open_position_sides: 1,
        open_orders: 0,
        orders_total: 2,
        trades_total: 2,
        ledger_total: 4,
        settled_total: 0,
        activity_total: 2,
      },
      positions: [
        {
          id: 55,
          category: 'Sports',
          title: 'BOS vs MIA',
          title_en: 'BOS vs MIA',
          title_fr: 'BOS vs MIA',
          title_rw: 'BOS vs MIA',
          rules: 'Rules',
          source: 'NBA',
          closes_at: Math.floor(Date.now() / 1000) + 7200,
          status: 'open',
          last: 60,
          ask_yes: 62,
          ask_no: 42,
          best_yes_bid: 58,
          best_no_bid: 38,
          midpoint_yes: 60,
          volume: 20,
          yes: 10,
          no: 0,
          yes_cost_total: 600,
          no_cost_total: 0,
          yes_cost_incl_fee: 610,
          no_cost_incl_fee: 0,
          cost_total: 600,
          cost_paid_total: 610,
          unrealized_pnl: 0,
          chance: 60,
          mark_value: 600,
          cashout_value: 570,
          cashout_pnl: -40,
          cashout: {
            market_id: 55,
            side: 'yes',
            requested: 10,
            contracts: 10,
            average_price: 57,
            fee: 10,
            receive: 570,
            unfilled: 0,
          },
        } as unknown as BackendPortfolioResponse['positions'][number],
      ],
      orders: [],
      order_history: [],
      trade_history: [],
      settled: [],
      history: [],
      activity: [
        {
          id: 'act-1',
          kind: 'cashout',
          market_id: 55,
          side: 'yes',
          contracts: 5,
          net_receive: 285,
          fee: 5,
          cost_paid: 305,
          pnl: -20,
          amount: 285,
          created: Math.floor(Date.now() / 1000) - 60,
          text_en: 'Cashed out 5 Boston Celtics on BOS vs MIA',
          text_fr: 'Encaissé 5 Boston Celtics sur BOS vs MIA',
          text_rw: 'Wagurishije 5 Boston Celtics kuri BOS vs MIA',
        },
        {
          id: 'act-2',
          kind: 'buy',
          market_id: 55,
          side: 'yes',
          contracts: 15,
          net_receive: null,
          fee: 15,
          cost_paid: 915,
          pnl: null,
          amount: -915,
          created: Math.floor(Date.now() / 1000) - 120,
          text_en: 'Bought 15 Boston Celtics on BOS vs MIA',
          text_fr: 'Acheté 15 Boston Celtics sur BOS vs MIA',
          text_rw: 'Waguze 15 Boston Celtics kuri BOS vs MIA',
        },
      ],
    };
    const mockBridge = {
      services: {
        core: {
          kind: 'backend' as const,
          getPortfolio: async () => ({ ok: true as const, data: pf }),
        },
      },
    } as unknown as { services: ExchangeServices };

    const htmlOpen = renderToStaticMarkup(
      <ExchangeServicesProvider value={mockBridge as never}>
        <PortfolioView
          state={state}
          locale="en"
          initialTab="open"
          onOpenMarket={() => {}}
          onCancelOrder={() => {}}
          onCashout={() => {}}
          onBrowseMarkets={() => {}}
        />
      </ExchangeServicesProvider>
    );
    // Cash-out first layout (Mark label hidden inside Advanced by default)
    expect(htmlOpen.includes('>Mark<')).toBe(false);
    expect(htmlOpen).toContain('Cash-out');

    // Activity tab renders unified Cashed out item (and never "matching opposite")
    const htmlActivity = renderToStaticMarkup(
      <ExchangeServicesProvider value={mockBridge as never}>
        <PortfolioView
          state={state}
          locale="en"
          initialTab="history"
          onOpenMarket={() => {}}
          onCancelOrder={() => {}}
          onCashout={() => {}}
          onBrowseMarkets={() => {}}
        />
      </ExchangeServicesProvider>
    );
    expect(htmlActivity.includes('matching opposite')).toBe(false);
  });

  it('Control Centre formatters display Kigali CAT instead of UTC', () => {
    const epoch = 1_798_588_800; // 2026-12-30 00:00:00 UTC -> 02:00:00 CAT
    expect(formatEpoch(epoch)).toContain('CAT');
    expect(formatEpoch(epoch).includes('UTC')).toBe(false);
    expect(formatShortEpoch(epoch)).toContain('CAT');
    expect(formatShortEpoch(epoch).includes('UTC')).toBe(false);
  });
});
