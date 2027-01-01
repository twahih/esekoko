import React from 'react';
import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { CategorySubtopicPillGrid } from '../components/mobile/CategorySubtopicPillGrid';
import { DisabledOAuthButton } from '../components/mobile/DisabledOAuthButton';
import { MobileAppHeader } from '../components/mobile/MobileAppHeader';
import { MobileAuthSplash } from '../components/mobile/MobileAuthSplash';
import { MobileBottomDock } from '../components/mobile/MobileBottomDock';
import { MobileKalshiTradeSheet } from '../components/mobile/MobileKalshiTradeSheet';
import { MobileScrollChromeContext, MobileScrollChromeProvider } from '../components/mobile/MobileScrollChrome';
import { OutcomeDetailSheet } from '../components/mobile/OutcomeDetailSheet';
import { SportsLeaguePickerSheet } from '../components/mobile/SportsLeaguePickerSheet';
import { DesktopMoreMenu, MobileMoreSheet } from '../components/MoreMenu';
import { FloatingSearchPill, SearchOverlaySheet } from '../components/mobile/FloatingSearchPill';
import { NbaGameDetailView } from '../components/nba/NbaGameDetailView';
import { NbaTradeTicket } from '../components/nba/NbaTradeTicket';
import { makeNbaGameSelection } from '../components/nba/LiveNbaCard';
import { MarketDetailView } from '../components/MarketDetailView';
import { createInitialState } from '../engine';
import type { ExchangeServices } from '../api/services';
import type { Market } from '../types';

function makeFixtureGame() {
  const futureMs = Date.now() + 7_200_000;
  return {
    id: 'be-88',
    backendGameId: 88,
    backendMarketId: '8801',
    dayKey: 'today' as const,
    dayLabel: 'Later today',
    dateTimeLabel: 'May 1 @ 8:00 PM',
    tipoffHeading: 'Fri, May 1',
    tipoffTimeLabel: '8:00 PM',
    startTimestampMs: futureMs,
    status: 'upcoming' as const,
    awayTeam: 'ORL',
    homeTeam: 'IND',
    awayProb: 47,
    homeProb: 53,
    askYes: 55,
    askNo: 48,
    bestYesBid: 52,
    bestNoBid: 45,
    midpointYes: 53,
    bookState: 'two_sided' as const,
    volumeContracts: 1200,
    tradersLabel: 'Live book',
    trending: true,
    moneylineLabel: 'IND vs ORL',
    moneylineMarketId: '8801',
    marketStatus: 'open' as const,
  };
}

describe('Mobile-First Redesign Components', () => {
  it('switches 5-slot MobileBottomDock between Markets (Explore, Live, Deposit, Portfolio, More) and Discover (Today, Following, Search, Watch, More)', () => {
    const marketsDockHtml = renderToStaticMarkup(
      <MobileScrollChromeProvider>
        <MobileBottomDock
          route={{ view: 'home' }}
          surface="markets"
          locale="en"
          liveEventCount={2}
          onExplore={() => {}}
          onLive={() => {}}
          onDeposit={() => {}}
          onPortfolio={() => {}}
          onToday={() => {}}
          onFollowing={() => {}}
          onWatch={() => {}}
          onSearch={() => {}}
          onMore={() => {}}
        />
      </MobileScrollChromeProvider>
    );

    expect(marketsDockHtml).toContain('grid-cols-5');
    expect(marketsDockHtml).toContain('Explore');
    expect(marketsDockHtml).toContain('Live');
    expect(marketsDockHtml).toContain('Deposit');
    expect(marketsDockHtml).toContain('Portfolio');
    expect(marketsDockHtml).toContain('More');
    expect(marketsDockHtml).toContain('data-testid="mobile-dock-deposit"');
    expect(marketsDockHtml).toContain('data-testid="mobile-dock-more"');
    expect(marketsDockHtml.includes('Social')).toBe(false);
    expect(marketsDockHtml.includes('data-testid="mobile-dock-explore" aria-current="page"')).toBe(false);

    const browseDockHtml = renderToStaticMarkup(
      <MobileScrollChromeProvider>
        <MobileBottomDock
          route={{ view: 'browse' }}
          surface="markets"
          locale="en"
          liveEventCount={2}
          onExplore={() => {}}
          onLive={() => {}}
          onDeposit={() => {}}
          onPortfolio={() => {}}
          onToday={() => {}}
          onFollowing={() => {}}
          onWatch={() => {}}
          onSearch={() => {}}
          onMore={() => {}}
        />
      </MobileScrollChromeProvider>
    );
    expect(browseDockHtml).toContain('data-testid="mobile-dock-explore" aria-current="page"');

    const discoverDockHtml = renderToStaticMarkup(
      <MobileScrollChromeProvider>
        <MobileBottomDock
          route={{ view: 'today', tab: 'for_you' }}
          surface="discover"
          locale="en"
          onExplore={() => {}}
          onLive={() => {}}
          onDeposit={() => {}}
          onPortfolio={() => {}}
          onToday={() => {}}
          onFollowing={() => {}}
          onWatch={() => {}}
          onSearch={() => {}}
          onMore={() => {}}
        />
      </MobileScrollChromeProvider>
    );

    expect(discoverDockHtml).toContain('grid-cols-5');
    expect(discoverDockHtml).toContain('Today');
    expect(discoverDockHtml).toContain('Following');
    expect(discoverDockHtml).toContain('Search');
    expect(discoverDockHtml).toContain('Watch');
    expect(discoverDockHtml).toContain('More');
    expect(discoverDockHtml).toContain('data-testid="mobile-dock-today"');
    expect(discoverDockHtml).toContain('data-testid="mobile-dock-search"');
    expect(discoverDockHtml).toContain('data-testid="mobile-dock-more"');
  });

  it('renders contextual MobileMoreSheet and DesktopMoreMenu keeping Social & surface switchers', () => {
    const baseMoreProps = {
      locale: 'en' as const,
      liveEventCount: 3,
      route: { view: 'home' } as const,
      onToday: () => {},
      onFollowing: () => {},
      onWatch: () => {},
      onSearch: () => {},
      onMarkets: () => {},
      onLive: () => {},
      onDeposit: () => {},
      onPortfolio: () => {},
      onSocial: () => {},
      onWatchlist: () => {},
      onWallet: () => {},
      onSuggest: () => {},
      onOpenHelp: () => {},
      onOpenLegal: () => {},
    };

    const marketsMoreHtml = renderToStaticMarkup(
      <MobileScrollChromeProvider>
        <MobileMoreSheet open onClose={() => {}} surface="markets" {...baseMoreProps} />
      </MobileScrollChromeProvider>
    );
    expect(marketsMoreHtml).toContain('DISCOVER');
    expect(marketsMoreHtml).toContain('Today');
    expect(marketsMoreHtml).toContain('COMMUNITY');
    expect(marketsMoreHtml).toContain('Social');

    const discoverMoreHtml = renderToStaticMarkup(
      <MobileScrollChromeProvider>
        <MobileMoreSheet open onClose={() => {}} surface="discover" {...baseMoreProps} />
      </MobileScrollChromeProvider>
    );
    expect(discoverMoreHtml).toContain('MARKETS');
    expect(discoverMoreHtml).toContain('Live Sports');
    expect(discoverMoreHtml).toContain('Social');

    const desktopMoreHtml = renderToStaticMarkup(
      <DesktopMoreMenu surface="markets" {...baseMoreProps} />
    );
    expect(desktopMoreHtml).toContain('data-testid="desktop-more-trigger"');
    expect(desktopMoreHtml).toContain('More');
  });

  it('omits overlapping FloatingSearchPill and renders unified SearchOverlaySheet scopes', () => {
    const pillHtml = renderToStaticMarkup(
      <MobileScrollChromeProvider>
        <FloatingSearchPill
          visible
          locale="en"
          searchQuery=""
          onOpenSearch={() => {}}
        />
      </MobileScrollChromeProvider>
    );
    expect(pillHtml).toBe('');

    const base = createInitialState();
    const mockServices = { core: { kind: 'mock' }, http: {} } as unknown as ExchangeServices;
    const sheetHtml = renderToStaticMarkup(
      <MobileScrollChromeProvider>
        <SearchOverlaySheet
          open
          onClose={() => {}}
          services={mockServices}
          state={base}
          markets={base.markets}
          locale="en"
          searchQuery=""
          onSearchChange={() => {}}
          onSelectStory={() => {}}
          onSelectMarket={() => {}}
          onSelectMarketById={() => {}}
          onSelectCategory={() => {}}
          onBrowseAll={() => {}}
        />
      </MobileScrollChromeProvider>
    );

    expect(sheetHtml).toContain('data-testid="unified-search-input"');
    expect(sheetHtml).toContain('Stories');
    expect(sheetHtml).toContain('People &amp; Topics');
    expect(sheetHtml).toContain('Markets');
  });

  it('hides MobileAppHeader and MobileBottomDock inside focused detail views', () => {
    const focusedContext = {
      scrollY: 0,
      chromeVisible: true,
      isCollapsedDetail: false,
      overlayCount: 0,
      focusedDetailCount: 1,
      inputFocused: false,
      keyboardInset: 0,
      pushOverlay: () => () => {},
      pushFocusedDetail: () => () => {},
      setInputFocused: () => {},
      resetChrome: () => {},
    };

    const html = renderToStaticMarkup(
      <MobileScrollChromeContext.Provider value={focusedContext}>
        <MobileAppHeader
          locale="en"
          logoSrc="/logo/lockup-light.svg"
          signedIn={false}
          unreadCount={0}
          onOpenMenu={() => {}}
          onLogoClick={() => {}}
          onOpenNotifications={() => {}}
          onSignInClick={() => {}}
        />
        <MobileBottomDock
          route={{ view: 'today', tab: 'for_you' }}
          surface="discover"
          locale="en"
          onExplore={() => {}}
          onLive={() => {}}
          onDeposit={() => {}}
          onPortfolio={() => {}}
          onToday={() => {}}
          onFollowing={() => {}}
          onWatch={() => {}}
          onSearch={() => {}}
          onMore={() => {}}
        />
      </MobileScrollChromeContext.Provider>
    );

    expect(html).toBe('');
  });

  it('renders 2-row CategorySubtopicPillGrid for non-Sports categories', () => {
    const html = renderToStaticMarkup(
      <CategorySubtopicPillGrid
        items={[
          { key: 'all', label: 'All', count: 12 },
          { key: 'music', label: 'Music', count: 5 },
          { key: 'movies', label: 'Movies', count: 4 },
          { key: 'awards', label: 'Awards', count: 3 },
        ]}
        selectedKey="all"
        onSelect={() => {}}
      />
    );

    expect(html).toContain('data-testid="category-subtopic-pill-grid"');
    expect(html).toContain('grid-rows-2');
    expect(html).toContain('Music');
    expect(html).toContain('Movies');
    expect(html).toContain('Awards');
  });

  it('renders DisabledOAuthButton visibly disabled behind feature flag', () => {
    const html = renderToStaticMarkup(<DisabledOAuthButton locale="en" variant="solid" />);

    expect(html).toContain('data-testid="google-oauth-button"');
    expect(html).toContain('aria-disabled="true"');
    expect(html).toContain('Continue with Google');
    expect(html).toContain('Coming soon');
  });

  it('renders MobileAuthSplash with phone-first primary CTA and disabled Google option', () => {
    const html = renderToStaticMarkup(
      <MobileAuthSplash
        locale="en"
        logoSrc="/logo/lockup-light.svg"
        onCreateAccount={() => {}}
        onSignIn={() => {}}
        onOpenLegal={() => {}}
      />
    );

    expect(html).toContain('data-testid="mobile-auth-splash"');
    expect(html).toContain('Create account with phone');
    expect(html).toContain('Have an account? Log in');
    expect(html).toContain('aria-disabled="true"');
  });

  it('renders SportsLeaguePickerSheet cleanly with configured leagues', () => {
    const html = renderToStaticMarkup(
      <MobileScrollChromeProvider>
        <SportsLeaguePickerSheet
          open
          onClose={() => {}}
          locale="en"
          selectedLeague="all"
          onSelectLeague={() => {}}
          leagues={[
            { key: 'all', label: 'All sports', count: 14 },
            { key: 'rpl', label: 'Rwanda Premier League', count: 8 },
            { key: 'nba', label: 'NBA', count: 6 },
          ]}
        />
      </MobileScrollChromeProvider>
    );

    expect(html).toContain('data-testid="sports-league-picker-sheet"');
    expect(html).toContain('Rwanda Premier League');
    expect(html).toContain('NBA');
  });

  it('renders OutcomeDetailSheet ORDER BOOK and RULES tabs matching Kalshi popover', () => {
    const bookHtml = renderToStaticMarkup(
      <MobileScrollChromeProvider>
        <OutcomeDetailSheet
          open
          onClose={() => {}}
          outcomeTitle="ORL Magic"
          subtitle="ORL Magic vs IND Pacers"
          book={{
            yes: [[45, 200], [44, 150]],
            no: [[52, 180], [50, 120]],
          }}
          yesProb={47}
          yesAsk={48}
          noAsk={55}
          yesBid={45}
          noBid={52}
          lastTradedPrice={47}
          locale="en"
          initialTab="book"
          onTrade={() => {}}
        />
      </MobileScrollChromeProvider>
    );

    expect(bookHtml).toContain('RULES');
    expect(bookHtml).toContain('ORDER BOOK');
    expect(bookHtml).toContain('CHART');
    expect(bookHtml).toContain('Bid / Ask');
    expect(bookHtml).toContain('Shares');
    expect(bookHtml).toContain('Total');
    expect(bookHtml).toContain('Last traded');

    const rulesHtml = renderToStaticMarkup(
      <MobileScrollChromeProvider>
        <OutcomeDetailSheet
          open
          onClose={() => {}}
          outcomeTitle="ORL Magic"
          subtitle="ORL Magic vs IND Pacers"
          source="NBA · Official league feed"
          resolvesYesLine="ORL Magic wins the game."
          locale="en"
          initialTab="rules"
          onTrade={() => {}}
        />
      </MobileScrollChromeProvider>
    );

    expect(rulesHtml).toContain('Insider trading is prohibited');
    expect(rulesHtml).toContain('Resolves Yes if');
    expect(rulesHtml).toContain('Help center');
    expect(rulesHtml).toContain('Read full rules');
  });

  it('renders MobileKalshiTradeSheet with RWF mode selector, keypad, Read rules, and slide track', () => {
    const html = renderToStaticMarkup(
      <MobileScrollChromeProvider>
        <MobileKalshiTradeSheet
          open
          onClose={() => {}}
          eventTitle="ORL Magic vs IND Pacers"
          outcomeTitle="ORL Magic"
          selectedSide="yes"
          onChangeSide={() => {}}
          yesAsk={48}
          noAsk={55}
          yesChance={47}
          availableCash={25_000}
          locale="en"
          isSports
          onReadRules={() => {}}
          onSubmitOrder={() => {}}
        />
      </MobileScrollChromeProvider>
    );

    expect(html).toContain('data-testid="mobile-kalshi-trade-sheet"');
    expect(html).toContain('RWF');
    expect(html).toContain('Read rules');
    expect(html).toContain('00');
    expect(html).toContain('Slide to buy Yes');
  });

  it('renders Kalshi mobile detail structure on NbaGameDetailView and MarketDetailView', () => {
    const game = makeFixtureGame();
    const base = createInitialState();
    const market: Market = {
      ...base.markets[0],
      id: '8801',
      category: 'Sports',
      status: 'open',
      askYes: 55,
      askNo: 48,
      bestYesBid: 52,
      bestNoBid: 45,
      midpointYes: 53,
      lastYesPrice: 53,
      closesAt: Date.now() + 7_200_000,
    };

    const nbaHtml = renderToStaticMarkup(
      <MobileScrollChromeProvider>
        <NbaGameDetailView
          gameId={game.id}
          locale="en"
          traderHandle="Alice"
          viewerId="u-1"
          isSignedIn
          availableCash={25_000}
          selectedSelectionId={`nba-${game.id}-ml-home-yes`}
          backendGames={[game]}
          linkedMarket={market}
          onSelectOutcome={() => {}}
          onOpenGame={() => {}}
          onBack={() => {}}
        />
      </MobileScrollChromeProvider>
    );

    expect(nbaHtml).toContain('data-testid="nba-collapsed-header"');
    expect(nbaHtml).toContain('data-testid="nba-mobile-ticker-strip"');
    expect(nbaHtml).toContain('data-testid="nba-mobile-comment-bar"');
    expect(nbaHtml).toContain('data-testid="nba-mobile-markets-list"');
    expect(nbaHtml).toContain('data-testid="nba-mobile-sticky-trade-bar"');

    const marketHtml = renderToStaticMarkup(
      <MobileScrollChromeProvider>
        <MarketDetailView
          state={{ ...base, markets: [market] }}
          market={market}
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
      </MobileScrollChromeProvider>
    );

    expect(marketHtml).toContain('data-testid="market-mobile-comment-bar"');
    expect(marketHtml).toContain('data-testid="market-mobile-markets-list"');
    expect(marketHtml).toContain('data-testid="market-mobile-sticky-trade-bar"');
    expect(nbaHtml).toContain('translate-y-0 opacity-100 pointer-events-auto');
    expect(marketHtml).toContain('translate-y-0 opacity-100 pointer-events-auto');

    const hiddenChromeContext = {
      scrollY: 400,
      chromeVisible: false,
      isCollapsedDetail: true,
      overlayCount: 0,
      focusedDetailCount: 1,
      inputFocused: false,
      keyboardInset: 0,
      pushOverlay: () => () => {},
      pushFocusedDetail: () => () => {},
      setInputFocused: () => {},
      resetChrome: () => {},
    };

    const hiddenNbaHtml = renderToStaticMarkup(
      <MobileScrollChromeContext.Provider value={hiddenChromeContext}>
        <NbaGameDetailView
          gameId={game.id}
          locale="en"
          traderHandle="Alice"
          viewerId="u-1"
          isSignedIn
          availableCash={25_000}
          selectedSelectionId={`nba-${game.id}-ml-home-yes`}
          backendGames={[game]}
          linkedMarket={market}
          onSelectOutcome={() => {}}
          onOpenGame={() => {}}
          onBack={() => {}}
        />
      </MobileScrollChromeContext.Provider>
    );

    const hiddenMarketHtml = renderToStaticMarkup(
      <MobileScrollChromeContext.Provider value={hiddenChromeContext}>
        <MarketDetailView
          state={{ ...base, markets: [market] }}
          market={market}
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
      </MobileScrollChromeContext.Provider>
    );

    expect(hiddenNbaHtml).toContain('translate-y-full opacity-0 pointer-events-none');
    expect(hiddenMarketHtml).toContain('translate-y-full opacity-0 pointer-events-none');
  });

  it('aligns NbaTradeTicket YES/NO pills to the displayed away team to avoid NO wording contradiction', () => {
    const game = makeFixtureGame();
    // Backing away team (ORL) maps to side: 'no' on the home-win backend market
    const awayWinSel = makeNbaGameSelection(game, 'away', 'yes');
    expect(awayWinSel.side).toBe('no');

    const html = renderToStaticMarkup(
      <NbaTradeTicket
        selection={awayWinSel}
        comboLegs={[]}
        availableCash={25_000}
        locale="en"
        marketStatus="open"
        heldYes={0}
        heldNo={0}
        bestBid={45}
        bestAsk={48}
        onChangeSide={() => {}}
        onSubmitOrder={() => {}}
      />
    );

    // Must highlight the YES green pill (not red NO pill) when backing ORL Magic
    expect(html).toContain('bg-[#00A870]');
    expect(html).toContain('ORL Magic');
    expect(html.includes('NO · 48 RWF')).toBe(false);
  });
});
