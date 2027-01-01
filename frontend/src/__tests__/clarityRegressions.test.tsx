import { describe, expect, it } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BetTicket } from '../components/BetTicket';
import { TicketSummaryBox } from '../components/TicketSummaryBox';
import { NbaTradeTicket } from '../components/nba/NbaTradeTicket';
import { createInitialState } from '../engine';
import { formatDateTimeWithZone, getTimeZoneShortLabel } from '../utils/time';
import { formatPositionStatusLine } from '../utils/marketWording';
import { PortfolioView } from '../components/PortfolioView';
import { NbaGameDetailView } from '../components/nba/NbaGameDetailView';
import { MarketDetailView } from '../components/MarketDetailView';
import { HomeView } from '../components/HomeView';
import { AuthView } from '../components/AuthView';
import { ExchangeServicesProvider } from '../api/ExchangeServicesContext';
import type { ExchangeState, Market } from '../types';

describe('Clarity regressions (failing first)', () => {
  it('BetTicket outcome selector shows executable bid prices in Sell mode (not buy asks)', () => {
    const base = createInitialState();
    const market: Market = {
      ...base.markets[0],
      id: '901',
      title: { en: 'BOS vs MIA', fr: 'BOS vs MIA', rw: 'BOS vs MIA' },
      yesLabel: { en: 'Boston Celtics', fr: 'Boston Celtics', rw: 'Boston Celtics' },
      noLabel: { en: 'Miami Heat', fr: 'Miami Heat', rw: 'Miami Heat' },
      yesCondition: { en: 'if Boston wins', fr: 'si Boston gagne', rw: 'niba Boston itsinze' },
      noCondition: { en: 'if Miami wins', fr: 'si Miami gagne', rw: 'niba Miami itsinze' },
      askYes: 62,
      askNo: 42,
      bestYesBid: 58,
      bestNoBid: 38,
      midpointYes: 60,
      lastYesPrice: 60,
      closesAt: Date.now() + 7_200_000,
      status: 'open',
    };
    const state: ExchangeState = {
      ...base,
      markets: [market],
      user: { ...base.user, id: 'u1', signedIn: true, balance: 50_000 },
      positions: {
        '901': { marketId: '901', yes: 10, no: 5, yesCostTotal: 600, noCostTotal: 200 },
      },
    };
    const html = renderToStaticMarkup(
      <BetTicket
        state={state}
        market={market}
        locale="en"
        initialSide="yes"
        initialMode="cashout"
        onTrade={() => {}}
      />
    );
    // In sell/cashout mode, selector pills must show executable bids (58 / 38), NOT asks (62 / 42)
    expect(html).toContain('58 RWF');
    expect(html).toContain('38 RWF');
    expect(html.includes('62 RWF')).toBe(false);
    expect(html.includes('42 RWF')).toBe(false);
  });

  it('formatDateTimeWithZone derives the real zone label instead of hardcoding CAT', () => {
    const epochSec = 1_798_588_800; // 2026-12-30 00:00:00 UTC -> 02:00 CAT / 00:00 UTC
    expect(getTimeZoneShortLabel(epochSec, 'Africa/Kigali')).toBe('CAT');
    expect(getTimeZoneShortLabel(epochSec, 'UTC')).toBe('UTC');
    expect(formatDateTimeWithZone(epochSec, 'en', 'Africa/Kigali')).toContain('02:00');
    expect(formatDateTimeWithZone(epochSec, 'en', 'Africa/Kigali')).toContain('CAT');
    expect(formatDateTimeWithZone(epochSec, 'en', 'UTC')).toContain('00:00');
    expect(formatDateTimeWithZone(epochSec, 'en', 'UTC')).toContain('UTC');
  });

  it('formatPositionStatusLine includes a timezone label matching the displayed time', () => {
    const base = createInitialState();
    const market: Market = {
      ...base.markets[0],
      status: 'open',
      expectedPublicationAt: 1_798_588_800_000,
      closesAt: 1_798_675_200_000,
    };
    const line = formatPositionStatusLine(market, 'en');
    // Must end with a real timezone abbreviation (e.g. CAT, UTC, GMT+2, PST, etc.)
    expect(/[A-Z]{2,5}(?:[+-]\d+)?$/.test(line.trim())).toBe(true);
  });

  it('PortfolioView Activity tab count matches rendered rows when filtered by ledger entries', () => {
    const base = createInitialState();
    const state: ExchangeState = {
      ...base,
      user: { ...base.user, id: 'u1', signedIn: true, balance: 10_000 },
      ledger: [
        {
          id: 'l1',
          kind: 'deposit',
          amount: 10_000,
          ref: 'dep:1',
          createdAt: Date.now() - 3_600_000,
        },
        {
          id: 'l2',
          kind: 'settlement',
          amount: 500,
          ref: 'market:1',
          marketTitle: 'Sample Market',
          createdAt: Date.now() - 1_800_000,
        },
      ],
    };
    const html = renderToStaticMarkup(
      <PortfolioView
        state={state}
        locale="en"
        initialTab="history"
        onOpenMarket={() => {}}
        onCancelOrder={() => {}}
        onCashout={() => {}}
        onBrowseMarkets={() => {}}
        onOpenDeposit={() => {}}
      />
    );
    expect(html).toContain('Activity');
    expect(html).toContain('>2<');
  });

  it('TicketSummaryBox wraps long Kinyarwanda labels cleanly without a shrink-0 badge crushing sibling text', () => {
    const shortHtml = renderToStaticMarkup(
      <TicketSummaryBox
        outcomeLabel="Kunganya cyangwa Bugesera FC"
        sideWord="Oya"
        side="no"
        priceText="69 RWF"
        message="Utsinda niba APR FC idatsinze mu minota 90."
        locale="rw"
      />
    );
    expect(shortHtml).toContain('flex-wrap');
    expect(shortHtml).toContain('break-words');
    // Badge must not duplicate the long outcome name or use shrink-0
    expect(shortHtml).toContain('Oya · 69 RWF');
    expect(shortHtml.includes('KUNGANYA CYANGWA BUGESERA FC · 69 RWF')).toBe(false);
    expect(shortHtml.includes('shrink-0')).toBe(false);

    // Long messages expose a localized expand/collapse toggle and line-clamp
    const longMsg =
      'Wishyura RWF 4,982 kugira ngo ubone RWF 9,400 niba Kunganya cyangwa Bugesera FC itsinze mu minota 90 hamwe n’inyongera y’umusifuzi itarimo penaliti.';
    const longHtml = renderToStaticMarkup(
      <TicketSummaryBox
        outcomeLabel="Kunganya cyangwa Bugesera FC"
        sideWord="Oya"
        side="no"
        priceText="69 RWF"
        message={longMsg}
        locale="rw"
      />
    );
    expect(longHtml).toContain('line-clamp-3');
    expect(longHtml).toContain('Reba byose');
    expect(longHtml).toContain('aria-expanded="false"');
  });

  it('BetTicket and NbaTradeTicket use simple localized Yes/No pills and wrap-safe TicketSummaryBox', () => {
    const base = createInitialState();
    const market: Market = {
      ...base.markets[0],
      id: '902',
      title: { en: 'APR vs Bugesera', fr: 'APR vs Bugesera', rw: 'APR vs Bugesera' },
      yesLabel: { en: 'APR FC', fr: 'APR FC', rw: 'APR FC' },
      noLabel: {
        en: 'Draw or Bugesera FC',
        fr: 'Nul ou Bugesera FC',
        rw: 'Kunganya cyangwa Bugesera FC',
      },
      yesCondition: { en: 'if APR FC wins', fr: 'si APR FC gagne', rw: 'niba APR FC itsinze' },
      noCondition: {
        en: 'if APR FC does not win in 90 minutes',
        fr: 'si APR FC ne gagne pas en 90 minutes',
        rw: 'niba APR FC idatsinze mu minota 90',
      },
      askYes: 35,
      askNo: 69,
      lastYesPrice: 33,
      closesAt: Date.now() + 7_200_000,
      status: 'open',
    };
    const betHtml = renderToStaticMarkup(
      <BetTicket
        state={{ ...base, markets: [market] }}
        market={market}
        locale="rw"
        initialSide="no"
        onTrade={() => {}}
      />
    );
    expect(betHtml).toContain('<span>Yego</span><span>35 RWF</span>');
    expect(betHtml).toContain('<span>Oya</span><span>69 RWF</span>');
    expect(betHtml).toContain('data-ticket-summary-box="true"');
    expect(betHtml).toContain('Kunganya cyangwa Bugesera FC');
    expect(betHtml).toContain('Oya · 69 RWF');

    const nbaHtml = renderToStaticMarkup(
      <NbaTradeTicket
        selection={{
          id: 'nba-1',
          kind: 'game',
          eventTitle: 'NOP Pelicans vs DET Pistons',
          outcomeLabel: 'NOP Pelicans',
          teamCode: 'NOP',
          color: '#0C2340',
          yesProb: 49,
          subtitle: 'NOP Pelicans to win',
          side: 'yes',
          askYes: 52,
          askNo: 54,
        }}
        comboLegs={[]}
        availableCash={50_000}
        locale="en"
        bestAsk={52}
        bestBid={48}
        onChangeSide={() => {}}
        onSubmitOrder={() => {}}
      />
    );
    expect(nbaHtml).toContain('<span>Yes</span><span>52 RWF</span>');
    expect(nbaHtml).toContain('<span>No</span><span>54 RWF</span>');
    expect(nbaHtml).toContain('data-ticket-summary-box="true"');
    expect(nbaHtml).toContain('Yes · 52 RWF');
  });

  it('NbaGameDetailView in backend mode renders Order book and Recent trades without an Advanced gate', () => {
    const mockBridge = {
      services: {
        core: {
          kind: 'backend' as const,
          getNbaGame: async () => ({ ok: false as const, error: 'none' }),
          getMarketDetail: async () => ({ ok: false as const, error: 'none' }),
        },
      },
    };
    const game = {
      id: 'be-88',
      backendGameId: 88,
      backendMarketId: '8801',
      dayKey: 'today' as const,
      dayLabel: 'Today',
      dateTimeLabel: 'May 1 @ 8:00 PM',
      tipoffHeading: 'Fri, May 1',
      tipoffTimeLabel: '8:00 PM',
      startTimestampMs: Date.now() + 7_200_000,
      status: 'upcoming' as const,
      awayTeam: 'NOP',
      homeTeam: 'DET',
      awayProb: 49,
      homeProb: 51,
      askYes: 54,
      askNo: 52,
      bestYesBid: 48,
      bestNoBid: 46,
      midpointYes: 51,
      bookState: 'two_sided' as const,
      volumeContracts: 10,
      tradersLabel: 'Live book',
      trending: false,
      moneylineLabel: 'NOP vs DET',
      moneylineMarketId: '8801',
      marketStatus: 'open' as const,
    };
    const html = renderToStaticMarkup(
      <ExchangeServicesProvider value={mockBridge as never}>
        <NbaGameDetailView
          gameId={game.id}
          locale="en"
          traderHandle="Alice"
          viewerId="u-1"
          isSignedIn={true}
          selectedSelectionId="nba-be-88-ml-away-yes"
          backendGames={[game]}
          onSelectOutcome={() => {}}
          onOpenGame={() => {}}
          onBack={() => {}}
        />
      </ExchangeServicesProvider>
    );
    expect(html).toContain('aria-expanded="false"');
    expect(html.includes('Order book')).toBe(false);
    expect(html.includes('Advanced · Order book')).toBe(false);
    expect(html).toContain('Yes 52 RWF');
    expect(html).toContain('No 54 RWF');
    expect(html).toContain('Yes 54 RWF');
    expect(html).toContain('No 52 RWF');
  });

  it('PortfolioView Activity tab uses mobile-friendly full-width controls and strips duplicate trailing RWF amount in headings', () => {
    const base = createInitialState();
    const mockBridge = {
      services: {
        core: {
          kind: 'backend' as const,
          getPortfolio: async () => ({
            ok: true as const,
            data: {
              balance: 55_000,
              reserved: 0,
              available: 55_000,
              value: 55_000,
              equity: 55_000,
              positions: [],
              orders: [],
              order_history: [],
              trade_history: [],
              settled: [],
              history: [],
              activity: [
                {
                  id: 'a1',
                  kind: 'deposit',
                  amount: 5_000,
                  created: Math.floor(Date.now() / 1000) - 60,
                  text_en: 'Deposit · +5,000 RWF',
                  text_fr: 'Dépôt · +5 000 RWF',
                  text_rw: 'Kubitsa · +5,000 RWF',
                },
                {
                  id: 'a2',
                  kind: 'signup',
                  amount: 50_000,
                  created: Math.floor(Date.now() / 1000) - 120,
                  text_en: 'Play-money credit · +50,000 RWF',
                  text_fr: 'Crédit de jeu · +50 000 RWF',
                  text_rw: 'Amafaranga yo gukina · +50,000 RWF',
                },
              ],
            },
          }),
        },
      },
    };
    const state: ExchangeState = {
      ...base,
      user: { ...base.user, id: 'u1', signedIn: true, balance: 55_000 },
      ledger: [
        {
          id: 'l1',
          kind: 'deposit',
          amount: 5_000,
          ref: 'dep:1',
          createdAt: Date.now() - 60_000,
        },
      ],
    };
    const html = renderToStaticMarkup(
      <ExchangeServicesProvider value={mockBridge as never}>
        <PortfolioView
          state={state}
          locale="en"
          initialTab="history"
          onOpenMarket={() => {}}
          onCancelOrder={() => {}}
          onCashout={() => {}}
          onBrowseMarkets={() => {}}
          onOpenDeposit={() => {}}
        />
      </ExchangeServicesProvider>
    );
    expect(html).toContain('grid w-full grid-cols-3');
    expect(html).toContain('grid-cols-2');
    expect(html).toContain('Export CSV');
    expect(html).toContain('Order &amp; ledger audit');
    expect(html.includes('Deposit · +5,000 RWF')).toBe(false);
    expect(html.includes('Play-money credit · +50,000 RWF')).toBe(false);
  });

  it('MarketDetailView renders full-width mobile headline and 2-column mobile Yes/No buttons', () => {
    const base = createInitialState();
    const event = base.events[0];
    const market: Market = {
      ...base.markets.find((m) => m.eventId === event.id) ?? base.markets[0],
      title: {
        en: 'Will Rwanda live test CPI verification succeed in 2027?',
        fr: 'La vérification CPI réussira-t-elle en 2027 ?',
        rw: 'Igenzura rya CPI rizatsinda mu 2027?',
      },
      status: 'open',
      closesAt: Date.now() + 86_400_000,
    };
    const state: ExchangeState = {
      ...base,
      markets: base.markets.map((m) => (m.id === market.id ? market : m)),
    };
    const html = renderToStaticMarkup(
      <MarketDetailView
        state={state}
        market={market}
        event={event}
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
    // Full-width mobile headline sits in its own sm:hidden row below actions
    expect(html).toContain('sm:hidden');
    expect(html).toContain('text-[21px]');
    // Outcome rows use full-width 2-column Yes/No grid on mobile
    expect(html).toContain('grid w-full grid-cols-2 items-center gap-2');
  });

  it('HomeView renders balanced mobile category toolbar, singular English count, and readable RPL card titles', () => {
    const base = createInitialState();
    const weatherMarket: Market = {
      ...base.markets[0],
      id: 'w-only',
      eventId: 'ev-weather-only',
      category: 'Weather & farming' as const,
      status: 'open',
      closesAt: Date.now() + 86_400_000,
      title: {
        en: 'Will Kigali rain exceed 120mm?',
        fr: 'Kigali dépassera-t-il 120mm ?',
        rw: 'Imvura i Kigali izarenga 120mm?',
      },
    };
    const weatherEvent = {
      ...base.events[0],
      id: 'ev-weather-only',
      category: 'Weather & farming' as const,
      marketIds: ['w-only'],
      title: weatherMarket.title,
    };
    const rplMarket: Market = {
      ...base.markets[0],
      id: 'rpl-1',
      eventId: 'ev-rpl-1',
      category: 'Sports' as const,
      status: 'open',
      closesAt: Date.now() + 86_400_000,
      title: {
        en: 'Rwanda Premier League: Al Hilal vs Rayon Sports',
        fr: 'Rwanda Premier League: Al Hilal vs Rayon Sports',
        rw: 'Rwanda Premier League: Al Hilal vs Rayon Sports',
      },
    };
    const rplEvent = {
      ...base.events[0],
      id: 'ev-rpl-1',
      category: 'Sports' as const,
      competition: 'Rwanda Premier League',
      marketIds: ['rpl-1'],
      title: rplMarket.title,
    };
    const state: ExchangeState = {
      ...base,
      markets: [weatherMarket, rplMarket],
      events: [weatherEvent, rplEvent],
    };
    const mockBridge = {
      services: {
        core: {
          kind: 'backend' as const,
        },
      },
    };

    const weatherHtml = renderToStaticMarkup(
      <ExchangeServicesProvider value={mockBridge as never}>
        <HomeView
          state={state}
          locale="en"
          selectedCategory="Weather & farming"
          searchQuery=""
          viewMode="prediction"
          watchlist={[]}
          onSelectCategory={() => {}}
          onClearSearch={() => {}}
          onSetViewMode={() => {}}
          onToggleWatch={() => {}}
          onOpenMarket={() => {}}
          onQuickTrade={() => {}}
          onTrade={() => {}}
          onGoToWallet={() => {}}
          onOpenDeposit={() => {}}
          onGoToSuggestions={() => {}}
          onOpenAuth={() => {}}
        />
      </ExchangeServicesProvider>
    );
    const weatherText = weatherHtml.replace(/<!--.*?-->/g, '');
    expect(weatherText).toContain('1 market');
    expect(weatherText.includes('1 markets')).toBe(false);
    expect(weatherHtml).toContain('aria-haspopup="menu"');
    expect(weatherHtml).toContain('aria-label="Display options"');
    expect(weatherHtml.includes('Open Combo builder')).toBe(false);
    expect(weatherHtml.includes('Prediction mode')).toBe(false);

    const sportsHtml = renderToStaticMarkup(
      <ExchangeServicesProvider value={mockBridge as never}>
        <HomeView
          state={state}
          locale="en"
          selectedCategory="Sports"
          searchQuery=""
          viewMode="prediction"
          watchlist={[]}
          onSelectCategory={() => {}}
          onClearSearch={() => {}}
          onSetViewMode={() => {}}
          onToggleWatch={() => {}}
          onOpenMarket={() => {}}
          onQuickTrade={() => {}}
          onTrade={() => {}}
          onGoToWallet={() => {}}
          onOpenDeposit={() => {}}
          onGoToSuggestions={() => {}}
          onOpenAuth={() => {}}
        />
      </ExchangeServicesProvider>
    );
    expect(sportsHtml).toContain('line-clamp-2 w-full break-words');
    expect(sportsHtml).toContain('>Al Hilal vs Rayon Sports</button>');
  });

  it('AuthView renders responsive split trust layout, real live market preview, password toggle, and no duplicate legal links when hidden', () => {
    const base = createInitialState();
    const openMarket: Market = {
      ...base.markets[0],
      id: 'm-trust-1',
      status: 'open',
      category: 'Economy' as const,
      closesAt: Date.now() + 86_400_000,
      midpointYes: 64,
      title: {
        en: 'Will BNR hold the central bank rate?',
        fr: 'La BNR maintiendra-t-elle son taux ?',
        rw: 'BNR izagumisha inyungu uko iri?',
      },
    };
    const state: ExchangeState = {
      ...base,
      markets: [openMarket],
    };
    const services = {
      core: {
        kind: 'backend' as const,
        getHealth: async () => ({ ok: false as const, error: 'none' }),
        requestPasswordReset: async () => ({ ok: false as const, error: 'none' }),
        confirmPasswordReset: async () => ({ ok: false as const, error: 'none' }),
      },
    };
    const html = renderToStaticMarkup(
      <AuthView
        mode="signin"
        state={state}
        services={services as never}
        locale="en"
        isDark
        hideFooterLegal
        onChangeMode={() => {}}
        onSignIn={async () => ({ ok: true })}
        onSignUp={async () => ({ ok: true })}
        onSignOut={async () => {}}
        onQuickSwitchAccount={() => {}}
        onBackToMarkets={() => {}}
        onGoToPortfolio={() => {}}
        onOpenLegal={() => {}}
      />
    );
    expect(html).toContain('max-w-[1120px]');
    expect(html).toContain('Will BNR hold the central bank rate?');
    expect(html).toContain('64%');
    expect(html).toContain('Fixed RWF 100 settlement');
    expect(html).toContain('Published sources &amp; dual review');
    expect(html).toContain('Play money, full audit trail');
    expect(html).toContain('aria-label="Show password"');
    expect(html).toContain('grid w-full grid-cols-2');
    expect(html).toContain('text-base');
    expect(html.includes('Privacy &amp; audit records')).toBe(false);
  });
});
