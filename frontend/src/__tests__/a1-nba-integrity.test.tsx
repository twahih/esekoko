import { describe, expect, it } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ExchangeServicesProvider,
  type ExchangeBackendBridge,
} from '../api/ExchangeServicesContext';
import { HomeView } from '../components/HomeView';
import { LiveNbaCard } from '../components/nba/LiveNbaCard';
import { NbaGameDetailView } from '../components/nba/NbaGameDetailView';
import { NbaHubView } from '../components/nba/NbaHubView';
import { createInitialState } from '../engine';
import {
  countLiveSportEvents,
  resolveActiveNbaGames,
  resolveActiveNbaTickerItems,
} from '../sports/nbaBackendBridge';
import { NBA_GAMES, NBA_SCOREBOARD_TICKER } from '../sports/nbaMockData';
import type { NbaGame } from '../sports/nbaTypes';

const INITIAL_STATE = createInitialState();

const BACKEND_LIVE_GAME: NbaGame = {
  id: 'be-101',
  backendGameId: 101,
  backendMarketId: '501',
  dayKey: 'today',
  dayLabel: 'Later today',
  dateTimeLabel: 'Dec 28 @ 8:00 PM',
  status: 'live',
  livePeriod: 'Q2 6:14',
  awayTeam: 'LAL',
  homeTeam: 'BOS',
  awayScore: 48,
  homeScore: 52,
  awayProb: 44,
  homeProb: 56,
  volumeContracts: 320,
  tradersLabel: '320 vol',
  hasLiveQuote: true,
};

function makeBackendBridge(overrides?: Partial<ExchangeBackendBridge['services']['core']>) {
  return {
    services: {
      core: {
        kind: 'backend',
        getNbaGames: async () => ({ ok: true, data: { games: [], last_updated: 0, attribution: '' } }),
        getNbaGame: async () => ({ ok: false, error: 'Game not found' }),
        ...overrides,
      },
    },
    refreshAccount: async () => null,
    refreshMarkets: async () => {},
    notify: () => {},
  } as unknown as ExchangeBackendBridge;
}

describe('A1 — NBA sample/live-data integrity', () => {
  it('returns empty games, empty ticker, and 0 live events in backend mode when backend feed is empty', () => {
    expect(resolveActiveNbaGames(true, [], NBA_GAMES).length).toBe(0);
    expect(resolveActiveNbaTickerItems(true, [], NBA_SCOREBOARD_TICKER).length).toBe(0);
    expect(
      countLiveSportEvents({
        isBackendMode: true,
        backendLiveNbaCount: 0,
        sampleGames: NBA_GAMES,
        sampleLeagues: [{ subtitle: 'LIVE · Q3' }],
      })
    ).toBe(0);
  });

  it('preserves genuine backend-fed live games and counts in backend mode', () => {
    const games = resolveActiveNbaGames(true, [BACKEND_LIVE_GAME], NBA_GAMES);
    expect(games.length).toBe(1);
    expect(games[0].id).toBe('be-101');

    const ticker = resolveActiveNbaTickerItems(true, [BACKEND_LIVE_GAME], NBA_SCOREBOARD_TICKER);
    expect(ticker.length).toBe(1);
    expect(ticker[0].nbaGameId).toBe('be-101');
    expect(ticker[0].awayValue).toBe('48');
    expect(ticker[0].homeValue).toBe('52');

    expect(
      countLiveSportEvents({
        isBackendMode: true,
        backendLiveNbaCount: 1,
        sampleGames: NBA_GAMES,
        sampleLeagues: [{ subtitle: 'LIVE · Q3' }],
      })
    ).toBe(1);
  });

  it('keeps sample games and ticker available in mock mode', () => {
    expect(resolveActiveNbaGames(false, [], NBA_GAMES).length).toBe(NBA_GAMES.length);
    expect(resolveActiveNbaTickerItems(false, [], NBA_SCOREBOARD_TICKER).length).toBe(
      NBA_SCOREBOARD_TICKER.length
    );
    expect(
      countLiveSportEvents({
        isBackendMode: false,
        backendLiveNbaCount: 0,
        sampleGames: NBA_GAMES,
        sampleLeagues: [{ subtitle: 'LIVE · Q3' }],
      }) > 0
    ).toBe(true);
  });

  it('does not render Happening now or pulsing LIVE badges on HomeView in backend mode with an empty NBA feed', () => {
    const bridge = makeBackendBridge();
    const html = renderToStaticMarkup(
      <ExchangeServicesProvider value={bridge}>
        <HomeView
          state={INITIAL_STATE}
          locale="en"
          selectedCategory="All"
          searchQuery=""
          viewMode="prediction"
          watchlist={[]}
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

    expect(html.includes('Happening now')).toBe(false);
    expect(html.includes('animate-ping')).toBe(false);
  });

  it('labels mock-mode Happening now as Sample data instead of a pulsing LIVE badge', () => {
    const html = renderToStaticMarkup(
      <HomeView
        state={INITIAL_STATE}
        locale="en"
        selectedCategory="All"
        searchQuery=""
        viewMode="prediction"
        watchlist={[]}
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
    );

    expect(html.includes('Happening now')).toBe(true);
    expect(html.includes('Sample data')).toBe(true);
    expect(html.includes('animate-ping')).toBe(false);
  });

  it('renders honest empty state and zero sample games in NbaHubView when backend feed is empty', () => {
    const bridge = makeBackendBridge();
    const html = renderToStaticMarkup(
      <ExchangeServicesProvider value={bridge}>
        <NbaHubView
          locale="en"
          selectedSelectionId=""
          backendGames={[]}
          onSelectOutcome={() => {}}
          onOpenGame={() => {}}
        />
      </ExchangeServicesProvider>
    );

    expect(html.includes('No live NBA games')).toBe(true);
    expect(html.includes('No NBA markets are published right now.')).toBe(true);
    expect(html.includes('Happening now')).toBe(false);
    expect(html.includes('animate-ping')).toBe(false);
  });

  it('renders genuine backend-fed live game in NbaHubView when present', () => {
    const bridge = makeBackendBridge();
    const html = renderToStaticMarkup(
      <ExchangeServicesProvider value={bridge}>
        <NbaHubView
          locale="en"
          selectedSelectionId=""
          backendGames={[BACKEND_LIVE_GAME]}
          onSelectOutcome={() => {}}
          onOpenGame={() => {}}
        />
      </ExchangeServicesProvider>
    );

    expect(html.includes('Live NBA API')).toBe(true);
    expect(html.includes('Happening now')).toBe(true);
    expect(html.includes('Q2 6:14')).toBe(true);
    expect(html.includes('320')).toBe(true);
  });

  it('does not fall back to sample NBA game details in NbaGameDetailView when backend mode has not loaded the game', () => {
    const bridge = makeBackendBridge();
    const html = renderToStaticMarkup(
      <ExchangeServicesProvider value={bridge}>
        <NbaGameDetailView
          gameId="be-999"
          locale="en"
          traderHandle="Tester"
          selectedSelectionId=""
          backendGames={[]}
          onSelectOutcome={() => {}}
          onOpenGame={() => {}}
          onBack={() => {}}
        />
      </ExchangeServicesProvider>
    );

    expect(html.includes('Loading NBA game from the backend')).toBe(true);
    expect(html.includes('5.3K')).toBe(false);
    expect(html.includes('animate-ping')).toBe(false);
  });

  it('does not fabricate comment counts or volume on LiveNbaCard when absent', () => {
    const bareGame: NbaGame = {
      ...BACKEND_LIVE_GAME,
      volumeContracts: 0,
      hasLiveQuote: false,
      commentsLabel: undefined,
      tradersLabel: undefined,
    };
    const html = renderToStaticMarkup(
      <LiveNbaCard game={bareGame} onOpenGame={() => {}} />
    );

    expect(html.includes('No trades yet')).toBe(true);
    expect(html.includes('1.2K')).toBe(false);
    expect(html.includes('Live book')).toBe(false);
  });

  it('excludes unlinked and draft-only backend NBA games from public lists, ticker, and NbaHubView', () => {
    const unlinked: NbaGame = {
      ...BACKEND_LIVE_GAME,
      id: 'be-202',
      backendGameId: 202,
      backendMarketId: undefined,
      awayTeam: 'WAS',
      homeTeam: 'TOR',
      marketStatus: undefined,
      marketDraft: false,
      status: 'upcoming',
    };
    const draftOnly: NbaGame = {
      ...BACKEND_LIVE_GAME,
      id: 'be-203',
      backendGameId: 203,
      backendMarketId: '503',
      awayTeam: 'MIA',
      homeTeam: 'CHI',
      marketStatus: 'draft',
      marketDraft: true,
      status: 'upcoming',
    };
    const published: NbaGame = {
      ...BACKEND_LIVE_GAME,
      id: 'be-204',
      backendGameId: 204,
      backendMarketId: '504',
      awayTeam: 'NOP',
      homeTeam: 'DET',
      marketStatus: 'open',
      marketDraft: false,
      status: 'upcoming',
    };

    const filtered = resolveActiveNbaGames(true, [unlinked, draftOnly, published], NBA_GAMES);
    expect(filtered.map((g) => g.id)).toEqual(['be-204']);

    const ticker = resolveActiveNbaTickerItems(true, [unlinked, draftOnly, published], NBA_SCOREBOARD_TICKER);
    expect(ticker.map((t) => t.nbaGameId)).toEqual(['be-204']);

    const bridge = makeBackendBridge();
    const html = renderToStaticMarkup(
      <ExchangeServicesProvider value={bridge}>
        <NbaHubView
          locale="en"
          selectedSelectionId=""
          backendGames={[unlinked, draftOnly, published]}
          onSelectOutcome={() => {}}
          onOpenGame={() => {}}
        />
      </ExchangeServicesProvider>
    );
    expect(html.includes('NOP Pelicans vs DET Pistons')).toBe(true);
    expect(html.includes('WAS Wizards vs TOR Raptors')).toBe(false);
    expect(html.includes('MIA Heat vs CHI Bulls')).toBe(false);
  });
});
