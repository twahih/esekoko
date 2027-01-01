import { describe, expect, it } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ExchangeServicesProvider,
  type ExchangeBackendBridge,
} from '../api/ExchangeServicesContext';
import { getCategoryConfig } from '../categoryConfig';
import { HomeView } from '../components/HomeView';
import { NbaGameDetailView } from '../components/nba/NbaGameDetailView';
import { NbaTradeTicket } from '../components/nba/NbaTradeTicket';
import { createInitialState } from '../engine';
import {
  findNbaGameForMarket,
  formatNbaMarketDisplayTitle,
  isNbaGameMarket,
  isRplMarket,
} from '../sports/nbaBackendBridge';
import type { NbaGame, NbaTicketSelection } from '../sports/nbaTypes';
import type { Market } from '../types';

const BASE_STATE = createInitialState();

function makeNbaBinaryMarket(overrides: Partial<Market> = {}): Market {
  return {
    id: '88',
    category: 'Sports',
    title: {
      en: 'Who will win the NBA game: Indiana Pacers vs Denver Nuggets?',
      rw: 'Ninde uzatsinda umukino wa NBA: Indiana Pacers vs Denver Nuggets?',
      fr: 'Qui gagnera le match NBA : Indiana Pacers vs Denver Nuggets ?',
    },
    rules: {
      en: 'YES if Denver Nuggets wins this game, including overtime. NO if Indiana Pacers wins. NBA.com is the official source for the final score.',
      rw: 'YEGO iyo Denver Nuggets itsinze.',
      fr: 'OUI si Denver Nuggets gagne.',
    },
    source: 'NBA.com official final score',
    closesAt: Date.UTC(2026, 11, 29, 3, 0),
    latestDeterminationAt: Date.UTC(2026, 11, 31, 0, 0),
    delayPolicy: 'Standard NBA 48-hour postponement window.',
    revisionPolicy: 'Official NBA.com final box score.',
    cancellationPolicy: 'Voided if postponed beyond 48 hours.',
    status: 'open',
    lastYesPrice: 50,
    askYes: 50,
    askNo: 50,
    volumeContracts: 0,
    clarifications: [],
    history: [{ ts: Date.UTC(2026, 11, 28, 12, 0), yes: 50 }],
    ...overrides,
  };
}

const RPL_MARKET: Market = {
  id: '901',
  eventId: 'rpl-2026-27',
  category: 'Sports',
  shortLabel: {
    en: 'APR FC to win',
    rw: 'APR FC kwegukana igikombe',
    fr: 'APR FC champion',
  },
  title: {
    en: 'Will APR FC win the 2026-27 Rwanda Premier League?',
    rw: 'APR FC izatwara shampiyona 2026-27?',
    fr: 'APR FC gagnera-t-il la Rwanda Premier League 2026-27 ?',
  },
  rules: {
    en: 'Settles YES if FERWAFA declares APR FC league champion.',
    rw: 'YEGO niba APR FC itwaye igikombe.',
    fr: 'OUI si APR FC est champion.',
  },
  source: 'FERWAFA / Rwanda Premier League',
  closesAt: Date.UTC(2027, 4, 30, 18, 0),
  latestDeterminationAt: Date.UTC(2027, 5, 2, 18, 0),
  delayPolicy: 'Follows official FERWAFA rescheduling.',
  revisionPolicy: 'Official FERWAFA table.',
  cancellationPolicy: 'Voided if season is abandoned.',
  status: 'open',
  lastYesPrice: 46,
  askYes: 48,
  askNo: 54,
  volumeContracts: 410,
  clarifications: [],
  history: [{ ts: Date.UTC(2026, 11, 20), yes: 46 }],
};

const BACKEND_CHI_ATL_GAME: NbaGame = {
  id: 'be-310',
  backendGameId: 310,
  backendMarketId: '104',
  dayKey: 'today',
  dayLabel: 'Later today',
  dateTimeLabel: 'Dec 29 @ 2:30 AM',
  status: 'upcoming',
  venue: 'State Farm Arena',
  awayTeam: 'CHI',
  homeTeam: 'ATL',
  awayProb: 43,
  homeProb: 57,
  volumeContracts: 120,
  tradersLabel: '120 vol',
  hasLiveQuote: true,
  marketStatus: 'halted',
};

function makeBackendBridge(overrides?: Partial<ExchangeBackendBridge['services']['core']>) {
  return {
    services: {
      core: {
        kind: 'backend',
        getNbaGames: async () => ({ ok: true, data: { games: [], last_updated: 0, attribution: '' } }),
        getNbaGame: async () => ({ ok: false, error: 'Not found' }),
        getMarketDetail: async () => ({ ok: false, error: 'Unavailable' }),
        ...overrides,
      },
    },
    refreshAccount: async () => null,
    refreshMarkets: async () => {},
    notify: () => {},
  } as unknown as ExchangeBackendBridge;
}

describe('NBA Market Unification & Sports Cleanup', () => {
  it('strictly classifies NBA game markets vs Rwanda Premier League markets across filters', () => {
    const pacersNuggets = makeNbaBinaryMarket();
    const localizedNba = makeNbaBinaryMarket({
      id: '89',
      source: 'Official Score Feed',
      title: {
        en: 'Who will win the NBA game: Chicago Bulls vs Atlanta Hawks?',
        rw: 'Ninde uzatsinda umukino wa NBA: Chicago Bulls vs Atlanta Hawks?',
        fr: 'Qui gagnera le match NBA : Chicago Bulls vs Atlanta Hawks ?',
      },
    });

    expect(isNbaGameMarket(pacersNuggets)).toBe(true);
    expect(isNbaGameMarket(localizedNba)).toBe(true);
    expect(isNbaGameMarket(RPL_MARKET)).toBe(false);

    expect(isRplMarket(RPL_MARKET)).toBe(true);
    expect(isRplMarket(pacersNuggets)).toBe(false);
    expect(isRplMarket(localizedNba)).toBe(false);

    expect(formatNbaMarketDisplayTitle(pacersNuggets, 'en')).toBe('IND Pacers vs DEN Nuggets');

    const sportsCat = getCategoryConfig('Sports');
    expect(Boolean(sportsCat)).toBe(true);
    const rplFilter = sportsCat!.subFilters.find((f) => f.id === 'rpl')!;
    const nbaFilter = sportsCat!.subFilters.find((f) => f.id === 'nba')!;
    expect(rplFilter.match(RPL_MARKET)).toBe(true);
    expect(rplFilter.match(pacersNuggets)).toBe(false);
    expect(nbaFilter.match(pacersNuggets)).toBe(true);
    expect(nbaFilter.match(RPL_MARKET)).toBe(false);
  });

  it('resolves matching NbaGame records by backendMarketId, team codes, or clean market fallback', () => {
    const bullsHawks = makeNbaBinaryMarket({
      id: '104',
      title: {
        en: 'Who will win the NBA game: Chicago Bulls vs Atlanta Hawks?',
        rw: 'Ninde uzatsinda umukino wa NBA: Chicago Bulls vs Atlanta Hawks?',
        fr: 'Qui gagnera le match NBA : Chicago Bulls vs Atlanta Hawks ?',
      },
    });
    const byId = findNbaGameForMarket(bullsHawks, [BACKEND_CHI_ATL_GAME]);
    expect(byId?.id).toBe('be-310');

    const pacersNuggets = makeNbaBinaryMarket({ id: '88', askYes: 62, askNo: 39 });
    const fallback = findNbaGameForMarket(pacersNuggets, [BACKEND_CHI_ATL_GAME]);
    expect(fallback?.id).toBe('be-mkt-88');
    expect(fallback?.awayTeam).toBe('IND');
    expect(fallback?.homeTeam).toBe('DEN');
    expect(fallback?.backendMarketId).toBe('88');
  });

  it('keeps Trending Home and Sports Rwanda Premier League free of raw "Who will win the NBA game:" clutter', () => {
    const pacersNuggets = makeNbaBinaryMarket();
    const bullsHawks = makeNbaBinaryMarket({
      id: '104',
      title: {
        en: 'Who will win the NBA game: Chicago Bulls vs Atlanta Hawks?',
        rw: 'Ninde uzatsinda umukino wa NBA: Chicago Bulls vs Atlanta Hawks?',
        fr: 'Qui gagnera le match NBA : Chicago Bulls vs Atlanta Hawks ?',
      },
    });

    const backendState = {
      ...BASE_STATE,
      markets: [
        ...BASE_STATE.markets.filter((m) => m.category !== 'Sports'),
        RPL_MARKET,
        pacersNuggets,
        bullsHawks,
      ],
    };

    const bridge = makeBackendBridge();

    const trendingHtml = renderToStaticMarkup(
      <ExchangeServicesProvider value={bridge}>
        <HomeView
          state={backendState}
          locale="en"
          selectedCategory="All"
          searchQuery=""
          viewMode="prediction"
          watchlist={[]}
          initialBackendNbaGames={[BACKEND_CHI_ATL_GAME]}
          onSelectCategory={() => {}}
          onClearSearch={() => {}}
          onSetViewMode={() => {}}
          onToggleWatch={() => {}}
          onOpenMarket={() => {}}
          onQuickTrade={() => {}}
          onTrade={() => ({ ok: false, error: 'none' })}
          onGoToWallet={() => {}}
          onOpenDeposit={() => {}}
          onGoToSuggestions={() => {}}
          onOpenAuth={() => {}}
        />
      </ExchangeServicesProvider>
    );

    expect(trendingHtml.includes('Who will win the NBA game:')).toBe(false);
    expect(trendingHtml.includes('CHI Bulls vs ATL Hawks')).toBe(true);

    const sportsHtml = renderToStaticMarkup(
      <ExchangeServicesProvider value={bridge}>
        <HomeView
          state={backendState}
          locale="en"
          selectedCategory="Sports"
          searchQuery=""
          viewMode="prediction"
          watchlist={[]}
          initialBackendNbaGames={[BACKEND_CHI_ATL_GAME]}
          onSelectCategory={() => {}}
          onClearSearch={() => {}}
          onSetViewMode={() => {}}
          onToggleWatch={() => {}}
          onOpenMarket={() => {}}
          onQuickTrade={() => {}}
          onTrade={() => ({ ok: false, error: 'none' })}
          onGoToWallet={() => {}}
          onOpenDeposit={() => {}}
          onGoToSuggestions={() => {}}
          onOpenAuth={() => {}}
        />
      </ExchangeServicesProvider>
    );

    expect(sportsHtml.includes('Rwanda Premier League')).toBe(true);
    expect(sportsHtml.includes('APR FC to win')).toBe(true);
    expect(sportsHtml.includes('Who will win the NBA game:')).toBe(false);
    expect(sportsHtml.includes('line-clamp-2 w-full break-words')).toBe(true);
  });

  it('renders clean backend NBA game detail without WAS/CLE leakage or fabricated props, and disables halted trading', () => {
    const bullsHawksMarket = makeNbaBinaryMarket({
      id: '104',
      status: 'closed',
      title: {
        en: 'Who will win the NBA game: Chicago Bulls vs Atlanta Hawks?',
        rw: 'Ninde uzatsinda umukino wa NBA: Chicago Bulls vs Atlanta Hawks?',
        fr: 'Qui gagnera le match NBA : Chicago Bulls vs Atlanta Hawks ?',
      },
      rules: {
        en: 'YES if Atlanta Hawks wins this game, including overtime. NO if Chicago Bulls wins.',
        rw: 'YEGO iyo Atlanta Hawks itsinze.',
        fr: 'OUI si Atlanta Hawks gagne.',
      },
    });
    const bridge = makeBackendBridge();

    const detailHtml = renderToStaticMarkup(
      <ExchangeServicesProvider value={bridge}>
        <NbaGameDetailView
          gameId="be-mkt-104"
          locale="en"
          traderHandle="Tester"
          selectedSelectionId="be-mkt-104:ATL"
          backendGames={[BACKEND_CHI_ATL_GAME]}
          linkedMarket={bullsHawksMarket}
          onSelectOutcome={() => {}}
          onOpenGame={() => {}}
          onBack={() => {}}
        />
      </ExchangeServicesProvider>
    );

    expect(detailHtml.includes('CHI Bulls vs ATL Hawks')).toBe(true);
    expect(detailHtml.includes('aria-expanded="false"')).toBe(true);
    expect(detailHtml.includes('Order book')).toBe(false);
    expect(detailHtml.includes('Cleveland')).toBe(false);
    expect(detailHtml.includes('Cavaliers')).toBe(false);
    expect(detailHtml.includes('Jordan Poole')).toBe(false);
    expect(detailHtml.includes('5.9K')).toBe(false);
    expect(detailHtml.includes('26DEC27')).toBe(false);
    expect(detailHtml.includes('Spread and Total')).toBe(false);
    expect(detailHtml.includes('Player Props')).toBe(false);

    const selection: NbaTicketSelection = {
      id: 'be-mkt-104:ATL',
      kind: 'game',
      eventTitle: 'Bulls vs Hawks',
      outcomeLabel: 'Hawks win',
      teamCode: 'ATL',
      color: '#E03A3E',
      yesProb: 57,
      subtitle: 'Dec 29 @ 2:30 AM · NBA',
      side: 'yes',
      backendMarketId: '104',
    };

    const ticketHtml = renderToStaticMarkup(
      <ExchangeServicesProvider value={bridge}>
        <NbaTradeTicket
          selection={selection}
          comboLegs={[]}
          availableCash={50000}
          locale="en"
          marketStatus="halted"
          onChangeSide={() => {}}
          onSubmitOrder={() => {}}
        />
      </ExchangeServicesProvider>
    );

    expect(ticketHtml.includes('Trading is temporarily paused on this market.')).toBe(true);
    expect(ticketHtml.includes('disabled=""')).toBe(true);
  });
});
