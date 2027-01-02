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
import { FeaturedCarousel, type FeaturedSlide } from '../components/FeaturedCarousel';
import { PortfolioView } from '../components/PortfolioView';
import { WalletView } from '../components/WalletView';
import { buildPublicPath, parsePublicRoute } from '../routes';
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
  it('renders a consistent 5-tab MobileBottomDock (News, Explore, Positions, Wallet, More) across primary and secondary views', () => {
    const homeDockHtml = renderToStaticMarkup(
      <MobileScrollChromeProvider>
        <MobileBottomDock
          route={{ view: 'home' }}
          locale="en"
          liveEventCount={2}
          openPositionsCount={1}
          onExplore={() => {}}
          onToday={() => {}}
          onPortfolio={() => {}}
          onWallet={() => {}}
          onMore={() => {}}
        />
      </MobileScrollChromeProvider>
    );

    expect(homeDockHtml).toContain('grid-cols-5');
    expect(homeDockHtml).toContain('min-h-[48px]');
    expect(homeDockHtml).toContain('News');
    expect(homeDockHtml).toContain('Explore');
    expect(homeDockHtml).toContain('Positions');
    expect(homeDockHtml).toContain('Wallet');
    expect(homeDockHtml).toContain('More');
    const newsIdx = homeDockHtml.indexOf('data-testid="mobile-dock-today"');
    const exploreIdx = homeDockHtml.indexOf('data-testid="mobile-dock-explore"');
    const positionsIdx = homeDockHtml.indexOf('data-testid="mobile-dock-portfolio"');
    const walletIdx = homeDockHtml.indexOf('data-testid="mobile-dock-wallet"');
    const moreIdx = homeDockHtml.indexOf('data-testid="mobile-dock-more"');
    expect(newsIdx > -1 && newsIdx < exploreIdx).toBe(true);
    expect(exploreIdx < positionsIdx && positionsIdx < walletIdx && walletIdx < moreIdx).toBe(true);
    expect(homeDockHtml).toContain('data-testid="mobile-dock-explore" aria-current="page"');
    expect(homeDockHtml).toContain('data-testid="mobile-dock-portfolio"');
    expect(homeDockHtml).toContain('data-testid="mobile-dock-wallet"');
    expect(homeDockHtml).toContain('data-testid="mobile-dock-more"');

    const todayDockHtml = renderToStaticMarkup(
      <MobileScrollChromeProvider>
        <MobileBottomDock
          route={{ view: 'today', tab: 'for_you' }}
          locale="en"
          onExplore={() => {}}
          onToday={() => {}}
          onPortfolio={() => {}}
          onWallet={() => {}}
          onMore={() => {}}
        />
      </MobileScrollChromeProvider>
    );
    expect(todayDockHtml).toContain('data-testid="mobile-dock-today" aria-current="page"');
    expect(todayDockHtml).toContain('Explore');
    expect(todayDockHtml).toContain('Wallet');

    const watchlistDockHtml = renderToStaticMarkup(
      <MobileScrollChromeProvider>
        <MobileBottomDock
          route={{ view: 'watchlist' }}
          locale="en"
          onExplore={() => {}}
          onToday={() => {}}
          onPortfolio={() => {}}
          onWallet={() => {}}
          onMore={() => {}}
        />
      </MobileScrollChromeProvider>
    );
    expect(watchlistDockHtml).toContain('data-testid="mobile-dock-more" aria-current="page"');
  });

  it('renders MobileAppHeader with avatar chip on root routes and predictable Back button on secondary pages', () => {
    const rootHeaderHtml = renderToStaticMarkup(
      <MobileScrollChromeProvider>
        <MobileAppHeader
          logoSrc="/logo/lockup-light.svg"
          signedIn
          userInitials="AK"
          unreadCount={1}
          locale="en"
          sectionLabel="Wallet"
          alwaysShowSectionLabel
          showWalletChip={false}
          totalCash={50_000}
          onOpenMenu={() => {}}
          onLogoClick={() => {}}
          onOpenWallet={() => {}}
          onOpenSearch={() => {}}
          onOpenNotifications={() => {}}
        />
      </MobileScrollChromeProvider>
    );
    expect(rootHeaderHtml).toContain('AK');
    expect(rootHeaderHtml).toContain('Wallet');
    expect(rootHeaderHtml.includes('data-testid="header-total-cash"')).toBe(false);
    expect(rootHeaderHtml.includes('data-testid="mobile-header-back"')).toBe(false);

    const secondaryHeaderHtml = renderToStaticMarkup(
      <MobileScrollChromeProvider>
        <MobileAppHeader
          logoSrc="/logo/lockup-light.svg"
          signedIn
          userInitials="AK"
          unreadCount={0}
          locale="en"
          sectionLabel="Watchlist"
          alwaysShowSectionLabel
          showBack
          onBack={() => {}}
          showWalletChip
          totalCash={50_000}
          onOpenMenu={() => {}}
          onLogoClick={() => {}}
          onOpenWallet={() => {}}
          onOpenSearch={() => {}}
          onOpenNotifications={() => {}}
        />
      </MobileScrollChromeProvider>
    );
    expect(secondaryHeaderHtml).toContain('data-testid="mobile-header-back"');
    expect(secondaryHeaderHtml).toContain('Watchlist');
    expect(secondaryHeaderHtml).toContain('data-testid="header-total-cash"');
  });

  it('renders unified MobileMoreSheet and DesktopMoreMenu keeping Watchlist, Social, Account & Preferences accessible from anywhere', () => {
    const baseMoreProps = {
      locale: 'en' as const,
      liveEventCount: 3,
      route: { view: 'watchlist' } as const,
      userName: 'Alice Kalisa',
      userInitials: 'AK',
      availableCash: 42_000,
      watchlistCount: 4,
      isDark: true,
      viewMode: 'prediction' as const,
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
      onAccount: () => {},
      onToggleTheme: () => {},
      onCycleLocale: () => {},
      onToggleViewMode: () => {},
      onSignOut: () => {},
      onSuggest: () => {},
      onOpenHelp: () => {},
      onOpenLegal: () => {},
    };

    const mobileMoreHtml = renderToStaticMarkup(
      <MobileScrollChromeProvider>
        <MobileMoreSheet open onClose={() => {}} {...baseMoreProps} />
      </MobileScrollChromeProvider>
    );
    expect(mobileMoreHtml).toContain('data-testid="mobile-more-account-card"');
    expect(mobileMoreHtml).toContain('Alice Kalisa');
    expect(mobileMoreHtml).toContain('data-testid="mobile-more-quick-deposit"');
    expect(mobileMoreHtml).toContain('data-testid="mobile-more-quick-watchlist"');
    expect(mobileMoreHtml).toContain('data-testid="mobile-more-quick-live"');
    expect(mobileMoreHtml).toContain('DISCOVER &amp; COMMUNITY');
    expect(mobileMoreHtml).toContain('ACCOUNT &amp; PREFERENCES');
    expect(mobileMoreHtml).toContain('RULES &amp; HELP');
    expect(mobileMoreHtml).toContain('Sign out');
    expect(mobileMoreHtml).toContain('Watchlist');
    expect(mobileMoreHtml).toContain('Social');

    const desktopMoreHtml = renderToStaticMarkup(
      <DesktopMoreMenu {...baseMoreProps} />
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
          locale="en"
          onExplore={() => {}}
          onToday={() => {}}
          onPortfolio={() => {}}
          onWallet={() => {}}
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

  it('parses and builds dedicated /watchlist route without leaking cat=Watchlist into home or today', () => {
    expect(parsePublicRoute('/watchlist')).toEqual({ route: { view: 'watchlist' } });
    expect(parsePublicRoute('/', '?cat=Watchlist')).toEqual({ route: { view: 'watchlist' } });
    expect(buildPublicPath({ view: 'watchlist' })).toBe('/watchlist');
    expect(buildPublicPath({ view: 'home' }, 'Watchlist')).toBe('/');
  });

  it('renders unified WalletView hero balance card with Available, Committed, and 24h limit strip', () => {
    const base = createInitialState();
    const stateWithCash = {
      ...base,
      user: {
        ...base.user,
        balance: 50_000,
        dailyDepositLimit: 100_000,
        depositedToday: 10_000,
      },
    };
    const html = renderToStaticMarkup(
      <WalletView
        state={stateWithCash}
        locale="en"
        onDeposit={() => {}}
        onWithdraw={() => {}}
        onUpdateLimit={() => {}}
        onToggleBreak={() => {}}
        onResetDemo={() => {}}
        onOpenPortfolioOrders={() => {}}
        onOpenAccount={() => {}}
      />
    );

    expect(html).toContain('data-testid="wallet-hero-card"');
    expect(html).toContain('Total cash');
    expect(html).toContain('Committed in orders');
    expect(html).toContain('24h deposit limit');
    expect(html).toContain('Deposit');
    expect(html).toContain('Withdraw');
  });

  it('renders PortfolioView with spec-accurate labels, zero-button rows, and Open/Pending/Closed tabs', () => {
    const base = createInitialState();
    const openMarket = base.markets.find((m) => m.status === 'open') ?? base.markets[0];
    const stateWithPos = {
      ...base,
      positions: {
        [openMarket.id]: {
          marketId: openMarket.id,
          yes: 10,
          no: 0,
          yesCostTotal: 450,
          noCostTotal: 0,
          yesFeeTotal: 12,
          noFeeTotal: 0,
          yesCostInclFee: 462,
          noCostInclFee: 0,
        },
      },
    };

    const html = renderToStaticMarkup(
      <PortfolioView
        state={stateWithPos}
        locale="en"
        onOpenMarket={() => {}}
        onCancelOrder={() => {}}
        onCashout={() => {}}
        onBrowseMarkets={() => {}}
        onOpenDeposit={() => {}}
        onOpenWallet={() => {}}
        onSharePosition={() => {}}
      />
    );

    expect(html).toContain('data-testid="portfolio-hero-card"');
    expect(html).toContain('data-testid="portfolio-total-value"');
    expect(html).toContain('data-testid="open-cash-breakdown"');
    expect(html).toContain('data-testid="open-activity-button"');
    expect(html).toContain('Market value');
    expect(html).toContain('Total cost');
    expect(html).toContain('Cash-out estimate');
    expect(html).toContain('Most you can lose');
    expect(html).toContain(`data-testid="position-row-${openMarket.id}-yes"`);
    expect(html).toContain('data-testid="position-detail-share"');
    expect(html).toContain('Positions');
    expect(html).toContain('Cash');
    expect(html).toContain('Reserved');
    expect(html).toContain('Open');
    expect(html).toContain('Pending');
    expect(html).toContain('Closed');
  });

  it('renders mobile FeaturedCarousel as horizontal peeking cards without a chart and keeps chart for desktop', () => {
    const base = createInitialState();
    const openMarkets = base.markets.filter((m) => m.status === 'open').slice(0, 3);
    const slides: FeaturedSlide[] = openMarkets.map((m) => ({
      id: `slide-${m.id}`,
      markets: [m],
      primaryMarket: m,
    }));

    const html = renderToStaticMarkup(
      <FeaturedCarousel
        state={base}
        slides={slides}
        locale="en"
        onOpenMarket={() => {}}
        onQuickTrade={() => {}}
      />
    );

    const desktopSplitMarker = '<div class="hidden rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-5 md:block lg:p-6">';
    const splitIndex = html.indexOf(desktopSplitMarker);
    expect(splitIndex > 0).toBe(true);

    const mobileHtml = html.slice(0, splitIndex);
    const desktopHtml = html.slice(splitIndex);

    expect(mobileHtml).toContain('data-testid="mobile-featured-carousel"');
    expect(mobileHtml).toContain('data-testid="mobile-carousel-dots"');
    expect(mobileHtml).toContain('snap-x snap-mandatory');
    expect(mobileHtml).toContain('w-[85vw]');
    expect(mobileHtml).toContain('x</span>');
    expect(mobileHtml).toContain('%</button>');
    // Mobile carousel must not contain the StepLineChart polyline/path SVG
    expect(mobileHtml.includes('esekoko')).toBe(false);
    expect(mobileHtml.includes('<polyline')).toBe(false);
    expect(desktopHtml).toContain('esekoko');
  });
});
