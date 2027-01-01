import { describe, expect, it } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BetTicket } from '../components/BetTicket';
import { makeNbaGameSelection } from '../components/nba/LiveNbaCard';
import { NbaTradeTicket } from '../components/nba/NbaTradeTicket';
import { createInitialState } from '../engine';
import type { ExchangeState, Market, MarketEvent } from '../types';
import type { NbaGame } from '../sports/nbaTypes';
import { getMarketEntityLogo, getTicketOutcomeLogo } from '../utils/entityLogos';
import { resolveMarketTicketHeader } from '../components/TicketHeader';

const BASE_STATE = createInitialState();

function makeTestMarket(overrides: Partial<Market>): Market {
  return {
    ...BASE_STATE.markets[0],
    id: '990',
    status: 'open',
    closesAt: Date.now() + 86_400_000,
    askYes: 55,
    askNo: 48,
    bestYesBid: 52,
    bestNoBid: 45,
    midpointYes: 53,
    lastYesPrice: 53,
    ...overrides,
  };
}

describe('Entity logo resolution & Kalshi-aligned TicketHeader consistency', () => {
  it('resolves subject-first RPL club crests, Draw emblem, NISR SVG, BK Group before RSE, and null fallback', () => {
    const gorillaMarket = makeTestMarket({
      id: 'rpl-gor',
      category: 'Sports',
      source: 'FERWAFA / Rwanda Premier League',
      shortLabel: { en: 'GORILLA FC', fr: 'GORILLA FC', rw: 'GORILLA FC' },
      title: {
        en: 'Will Gorilla FC defeat Al Hilal SC?',
        fr: 'Gorilla FC battra-t-il Al Hilal SC ?',
        rw: 'Gorilla FC izatsinda Al Hilal SC?',
      },
      outcomeKey: 'away',
      game: {
        id: 'game-442',
        sport: 'Soccer',
        league: 'rwanda-premier-league',
        homeTeamName: 'Al Hilal SC',
        awayTeamName: 'Gorilla FC',
        status: 'upcoming',
        statusText: 'Upcoming',
        startTime: Date.now() + 86_400_000,
      } as Market['game'],
    });
    expect(getTicketOutcomeLogo(gorillaMarket)?.src).toBe('/assets/sports/clubs/gorilla.svg');

    // Even without shortLabel/game metadata, "Will Gorilla FC defeat Al Hilal SC?" must resolve Gorilla (not Al Hilal)
    const subjectOnlyGorilla = makeTestMarket({
      id: 'rpl-gor-2',
      category: 'Sports',
      source: 'FERWAFA',
      shortLabel: undefined,
      yesLabel: undefined,
      title: {
        en: 'Will Gorilla FC defeat Al Hilal SC?',
        fr: 'Will Gorilla FC defeat Al Hilal SC?',
        rw: 'Will Gorilla FC defeat Al Hilal SC?',
      },
    });
    expect(getTicketOutcomeLogo(subjectOnlyGorilla)?.src).toBe('/assets/sports/clubs/gorilla.svg');

    const drawMarket = makeTestMarket({
      id: 'rpl-draw',
      category: 'Sports',
      source: 'FERWAFA',
      outcomeKey: 'draw',
      shortLabel: { en: 'Draw', fr: 'Match nul', rw: 'Kunganya' },
      title: {
        en: 'Will Al Hilal SC vs Gorilla FC end in a draw?',
        fr: 'Match nul ?',
        rw: 'Umukino uzarangira banganyije?',
      },
    });
    expect(getTicketOutcomeLogo(drawMarket)?.src).toBe('/assets/sports/draw.svg');

    const kiyovuMarket = makeTestMarket({
      id: 'rpl-kiy',
      category: 'Sports',
      shortLabel: { en: 'KIYOVU SPORTS', fr: 'KIYOVU SPORTS', rw: 'KIYOVU SPORTS' },
      title: {
        en: 'Will Kiyovu Sports defeat Mukura VS?',
        fr: 'Kiyovu ?',
        rw: 'Kiyovu ?',
      },
    });
    expect(getTicketOutcomeLogo(kiyovuMarket)?.src).toBe('/assets/sports/clubs/kiyovu.svg');

    const cpiMarket = makeTestMarket({
      id: 'econ-cpi',
      category: 'Economy',
      source: 'NISR Urban CPI Monthly Release',
      shortLabel: { en: '<= 22%', fr: '<= 22%', rw: '<= 22%' },
      title: {
        en: 'NISR Urban CPI December 2026 inflation <= 22%?',
        fr: 'IPC urbain NISR <= 22% ?',
        rw: 'CPI ya NISR <= 22%?',
      },
    });
    expect(getTicketOutcomeLogo(cpiMarket)?.src).toBe('/assets/companies/nisr.svg');
    expect(getMarketEntityLogo(cpiMarket)?.src).toBe('/assets/companies/nisr.svg');

    const bokMarket = makeTestMarket({
      id: 'cmp-bok',
      category: 'Companies',
      source: 'Rwanda Stock Exchange',
      shortLabel: {
        en: 'BK Group PLC (BOK) close above RWF 760 on the RS',
        fr: 'BK Group PLC (BOK)',
        rw: 'BK Group PLC (BOK)',
      },
      title: {
        en: 'Will BK Group PLC (BOK) close above RWF 760 on the RSE?',
        fr: 'BK Group PLC (BOK) clôturera-t-il au-dessus de 760 RWF ?',
        rw: 'BK Group PLC (BOK) izafunga hejuru ya RWF 760?',
      },
    });
    // Company logo (bk.ico) wins over exchange source (rse.png)
    expect(getTicketOutcomeLogo(bokMarket)?.src).toBe('/assets/companies/bk.ico');

    const genericMarket = makeTestMarket({
      id: 'gen-1',
      category: 'Weather & farming',
      source: 'Rwanda Agricultural Board',
      shortLabel: undefined,
      title: {
        en: 'Will Musanze record over 180mm rainfall during March 2027?',
        fr: 'Pluie Musanze > 180mm ?',
        rw: 'Imvura i Musanze izarenga 180mm?',
      },
    });
    expect(getTicketOutcomeLogo(genericMarket)).toBe(null);
    expect(getMarketEntityLogo(genericMarket)).toBe(null);
  });

  it('resolves Kalshi-aligned stacked TicketHeader for grouped fixtures, multi-outcome events, and binary markets', () => {
    const rplEvent: MarketEvent = {
      id: 'ev-rpl-hil-gor',
      category: 'Sports',
      eventKind: 'fixture',
      title: {
        en: 'Rwanda Premier League: Al Hilal SC vs Gorilla FC (8 Jan 2027)',
        fr: 'Rwanda Premier League: Al Hilal SC vs Gorilla FC (8 Jan 2027)',
        rw: 'Rwanda Premier League: Al Hilal SC vs Gorilla FC (8 Jan 2027)',
      },
      kicker: { en: 'Sports', fr: 'Sports', rw: 'Imikino' },
      description: { en: 'Matchweek 16', fr: 'Journée 16', rw: 'Umunsi wa 16' },
      mutuallyExclusive: true,
      marketIds: ['rpl-h', 'rpl-d', 'rpl-a'],
    };
    const homeMarket = makeTestMarket({
      id: 'rpl-h',
      eventId: rplEvent.id,
      eventKind: 'fixture',
      category: 'Sports',
      source: 'FERWAFA',
      outcomeKey: 'home',
      shortLabel: { en: 'AL HILAL SC', fr: 'AL HILAL SC', rw: 'AL HILAL SC' },
      title: {
        en: 'Will Al Hilal SC defeat Gorilla FC?',
        fr: 'Will Al Hilal SC defeat Gorilla FC?',
        rw: 'Will Al Hilal SC defeat Gorilla FC?',
      },
    });
    const drawMarket = makeTestMarket({
      id: 'rpl-d',
      eventId: rplEvent.id,
      eventKind: 'fixture',
      category: 'Sports',
      source: 'FERWAFA',
      outcomeKey: 'draw',
      shortLabel: { en: 'Draw', fr: 'Match nul', rw: 'Kunganya' },
      title: { en: 'Draw', fr: 'Match nul', rw: 'Kunganya' },
    });
    const awayMarket = makeTestMarket({
      id: 'rpl-a',
      eventId: rplEvent.id,
      eventKind: 'fixture',
      category: 'Sports',
      source: 'FERWAFA',
      outcomeKey: 'away',
      shortLabel: { en: 'GORILLA FC', fr: 'GORILLA FC', rw: 'GORILLA FC' },
      title: {
        en: 'Will Gorilla FC defeat Al Hilal SC?',
        fr: 'Will Gorilla FC defeat Al Hilal SC?',
        rw: 'Will Gorilla FC defeat Al Hilal SC?',
      },
    });

    const stateWithEvent: ExchangeState = {
      ...BASE_STATE,
      events: [rplEvent],
      markets: [homeMarket, drawMarket, awayMarket],
    };

    const drawHtml = renderToStaticMarkup(
      <BetTicket state={stateWithEvent} market={drawMarket} locale="en" onTrade={() => {}} />
    );
    expect(drawHtml).toContain('data-ticket-header="true"');
    expect(drawHtml).toContain('Al Hilal SC vs Gorilla FC');
    expect(drawHtml).toContain('/assets/sports/draw.svg');
    expect(drawHtml).toContain('>Draw<');

    const awayHtml = renderToStaticMarkup(
      <BetTicket state={stateWithEvent} market={awayMarket} locale="en" onTrade={() => {}} />
    );
    expect(awayHtml).toContain('Al Hilal SC vs Gorilla FC');
    expect(awayHtml).toContain('/assets/sports/clubs/gorilla.svg');
    expect(awayHtml).toContain('>GORILLA FC<');

    // Standalone binary market uses full title on Line 2 (not clipped 48-char shortLabel) + entity logo
    const binaryMarket = makeTestMarket({
      id: 'bin-bok',
      eventId: undefined,
      category: 'Companies',
      source: 'Rwanda Stock Exchange',
      shortLabel: {
        en: 'BK Group PLC (BOK) close above RWF 760 on the RS',
        fr: 'BK Group PLC (BOK)',
        rw: 'BK Group PLC (BOK)',
      },
      title: {
        en: 'Will BK Group PLC (BOK) close above RWF 760 on the RSE?',
        fr: 'BK Group PLC ?',
        rw: 'BK Group PLC ?',
      },
    });
    const binaryHeader = resolveMarketTicketHeader({
      market: binaryMarket,
      event: undefined,
      eventMarkets: [binaryMarket],
      locale: 'en',
    });
    expect(binaryHeader.eventTitle).toBe('Rwanda Stock Exchange');
    expect(binaryHeader.outcomeTitle).toBe('Will BK Group PLC (BOK) close above RWF 760 on the RSE?');
    expect(binaryHeader.isBinaryQuestion).toBe(true);

    const binaryHtml = renderToStaticMarkup(
      <BetTicket
        state={{ ...BASE_STATE, markets: [binaryMarket], events: [] }}
        market={binaryMarket}
        locale="en"
        onTrade={() => {}}
      />
    );
    const headerSlice = binaryHtml.slice(
      binaryHtml.indexOf('data-ticket-header="true"'),
      binaryHtml.indexOf('role="button"') >= 0 ? undefined : binaryHtml.indexOf('rounded-full bg-[var(--field)]')
    );
    expect(binaryHtml).toContain('data-ticket-header="true"');
    expect(headerSlice).toContain('Rwanda Stock Exchange');
    expect(headerSlice).toContain('Will BK Group PLC (BOK) close above RWF 760 on the RSE?');
    expect(headerSlice).toContain('/assets/companies/bk.ico');
    expect(headerSlice.includes('on the RS<')).toBe(false);
  });

  it('renders identical Kalshi stacked TicketHeader inside NbaTradeTicket with concise team label', () => {
    const game: NbaGame = {
      id: 'be-tor',
      awayTeam: 'WAS',
      homeTeam: 'TOR',
      awayProb: 14,
      homeProb: 86,
      askYes: 86,
      askNo: 15,
      bestYesBid: 84,
      bestNoBid: 13,
      midpointYes: 85,
      status: 'live',
      livePeriod: '1ST - 0:08',
      dayKey: 'today',
      dayLabel: 'Today',
      dateTimeLabel: 'LIVE',
      volumeContracts: 500,
      backendGameId: 90,
      backendMarketId: '9001',
      hasLiveQuote: true,
    };
    const sel = makeNbaGameSelection(game, 'home', 'yes');
    expect(sel.eventTitle).toBe('WAS Wizards vs TOR Raptors');
    expect(sel.outcomeLabel).toBe('TOR Raptors');

    const html = renderToStaticMarkup(
      <NbaTradeTicket
        selection={sel}
        comboLegs={[]}
        availableCash={50_000}
        locale="en"
        marketStatus="open"
        bestAsk={86}
        bestBid={84}
        onChangeSide={() => {}}
        onSubmitOrder={() => {}}
      />
    );
    expect(html).toContain('data-ticket-header="true"');
    expect(html).toContain('WAS Wizards vs TOR Raptors');
    expect(html).toContain('/assets/sports/nba/TOR.png');
    expect(html).toContain('>TOR Raptors<');
  });
});
