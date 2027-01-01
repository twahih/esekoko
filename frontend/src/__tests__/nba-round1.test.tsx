import { describe, expect, it } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ExchangeServicesProvider, type ExchangeBackendBridge } from '../api/ExchangeServicesContext';
import { DepositModal } from '../components/DepositModal';
import { CompaniesHubView } from '../components/hubs/CompaniesHubView';
import { FinanceHubView } from '../components/hubs/FinanceHubView';
import { WeatherHubView } from '../components/hubs/WeatherHubView';
import { makeNbaGameSelection } from '../components/nba/LiveNbaCard';
import { NbaGameDetailView } from '../components/nba/NbaGameDetailView';
import { NbaTradeTicket } from '../components/nba/NbaTradeTicket';
import { LeagueHubView } from '../components/sports/LeagueHubView';
import { WalletView } from '../components/WalletView';
import { createInitialState } from '../engine';
import { translate, type Locale } from '../i18n';
import type { NbaGame, NbaTicketSelection } from '../sports/nbaTypes';

const decodeHtml = (s: string) =>
  s
    .replace(/&#x27;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');

const SAMPLE_LIVE_GAME: NbaGame = {
  id: 'be-42',
  awayTeam: 'NYK',
  homeTeam: 'BOS',
  awayProb: 37,
  homeProb: 63,
  askYes: 64,
  askNo: 38,
  bestYesBid: 62,
  bestNoBid: 36,
  midpointYes: 63,
  awayScore: 84,
  homeScore: 88,
  status: 'live',
  livePeriod: 'Q3 4:12',
  dayKey: 'today',
  dayLabel: 'Today',
  dateTimeLabel: 'Today · 7:30 PM',
  volumeContracts: 1450,
  backendGameId: 42,
  backendMarketId: '707',
  hasLiveQuote: true,
};

const INITIAL_STATE = createInitialState();

const LOCALES: Locale[] = ['en', 'rw', 'fr'];

describe('Round 1 Item 1 & Addendum: No fake orders, NBA Away maps to Buy No, unimplemented items stay visible and disabled', () => {
  it('maps NBA Away selection to side=no on the home binary market (backendMarketId)', () => {
    const awayYes = makeNbaGameSelection(SAMPLE_LIVE_GAME, 'away', 'yes');
    const awayNo = makeNbaGameSelection(SAMPLE_LIVE_GAME, 'away', 'no');
    const homeYes = makeNbaGameSelection(SAMPLE_LIVE_GAME, 'home', 'yes');
    const homeNo = makeNbaGameSelection(SAMPLE_LIVE_GAME, 'home', 'no');

    expect(awayYes.backendMarketId).toBe('707');
    expect(awayYes.side).toBe('no');
    expect(100 - awayYes.yesProb).toBe(37);
    expect(awayYes.outcomeLabel.toLowerCase()).toContain('knicks');
    expect(awayYes.yesProb + (100 - awayYes.yesProb)).toBe(100);

    expect(awayNo.backendMarketId).toBe('707');
    expect(awayNo.side).toBe('yes');

    expect(homeYes.backendMarketId).toBe('707');
    expect(homeYes.side).toBe('yes');
    expect(homeYes.yesProb).toBe(63);
    expect(SAMPLE_LIVE_GAME.awayProb + SAMPLE_LIVE_GAME.homeProb).toBe(100);

    expect(homeNo.backendMarketId).toBe('707');
    expect(homeNo.side).toBe('no');
  });

  it('renders spreads, totals, ranges, team totals, player props, game lines, and game props as interactive selections', () => {
    for (const locale of LOCALES) {
      const comingSoon = translate(locale, 'badge.comingSoon');
      const html = renderToStaticMarkup(
        <NbaGameDetailView
          gameId="nba-nyk-bos"
          locale={locale}
          traderHandle="Tester"
          selectedSelectionId="nba-nyk-bos:BOS"
          onSelectOutcome={() => {}}
          onOpenGame={() => {}}
          onBack={() => {}}
        />
      );

      expect(html.includes('Spread and Total')).toBe(true);
      expect(html.includes('Ranges')).toBe(true);
      expect(html.includes('Team Totals')).toBe(true);
      expect(html.includes('Player Props')).toBe(true);
      expect(html.includes('Game Lines')).toBe(true);
      expect(html.includes('Game Props')).toBe(true);
      expect(html.includes(comingSoon)).toBe(false);
    }
  });

  it('enables Combo, FOK, and Post-only controls in NbaTradeTicket across all 3 locales', () => {
    const previewSelection: NbaTicketSelection = {
      id: 'preview-1',
      kind: 'market',
      eventTitle: 'NYK vs BOS',
      outcomeLabel: 'Celtics win',
      teamCode: 'BOS',
      color: '#007A33',
      yesProb: 64,
      subtitle: 'LIVE Q3 · NBA',
      side: 'yes',
      backendMarketId: undefined,
    };

    for (const locale of LOCALES) {
      const comingSoon = translate(locale, 'badge.comingSoon');
      const previewHtml = renderToStaticMarkup(
        <NbaTradeTicket
          selection={previewSelection}
          comboLegs={[]}
          availableCash={10000}
          locale={locale}
          initialOrderMode="limit"
          onChangeSide={() => {}}
          onSubmitOrder={() => {}}
        />
      );

      expect(previewHtml.includes('Combo')).toBe(true);
      expect(previewHtml.includes('Add to Combo')).toBe(true);
      expect(previewHtml.includes('Fill or kill')).toBe(true);
      expect(previewHtml.includes('Submit as resting order only')).toBe(true);
      expect(previewHtml.includes(comingSoon)).toBe(false);
    }

    const liveAwaySelection = makeNbaGameSelection(SAMPLE_LIVE_GAME, 'away');
    const stubBridge = {
      services: { core: { kind: 'backend' } },
      refreshAccount: async () => null,
      refreshMarkets: async () => {},
      notify: () => {},
    } as unknown as ExchangeBackendBridge;

    const liveHtml = renderToStaticMarkup(
      <ExchangeServicesProvider value={stubBridge}>
        <NbaTradeTicket
          selection={liveAwaySelection}
          comboLegs={[]}
          availableCash={10000}
          locale="en"
          onChangeSide={() => {}}
          onSubmitOrder={() => {}}
        />
      </ExchangeServicesProvider>
    );

    expect(liveHtml.includes('Unavailable — no live market')).toBe(false);
    expect(liveHtml.includes('Review Buy')).toBe(true);
    expect(liveHtml.includes('38 RWF')).toBe(true);
  });

  it('shows Sample data and disables trading in NbaTradeTicket when sampleDataOnly is true', () => {
    const sampleSelection: NbaTicketSelection = {
      id: 'sample-1',
      kind: 'market',
      eventTitle: 'Sample EPL match',
      outcomeLabel: 'Home win',
      teamCode: 'MUN',
      color: '#DA291C',
      yesProb: 55,
      subtitle: 'Premier League',
      side: 'yes',
      backendMarketId: '999',
    };

    for (const locale of LOCALES) {
      const html = decodeHtml(
        renderToStaticMarkup(
          <NbaTradeTicket
            selection={sampleSelection}
            comboLegs={[]}
            availableCash={10000}
            locale={locale}
            sampleDataOnly
            onChangeSide={() => {}}
            onSubmitOrder={() => {}}
          />
        )
      );
      expect(html.includes(translate(locale, 'badge.sampleData'))).toBe(true);
      expect(html.includes(translate(locale, 'notice.sampleDataDisabled'))).toBe(true);
      expect(html.includes('disabled=""')).toBe(true);
    }
  });

  it('enables Airtel, Bank, and Card alongside MTN MoMo with no Coming soon badge in DepositModal and WalletView', () => {
    for (const locale of LOCALES) {
      const comingSoon = translate(locale, 'badge.comingSoon');
      const modalHtml = decodeHtml(
        renderToStaticMarkup(
          <DepositModal
            state={INITIAL_STATE}
            availableCash={25000}
            locale={locale}
            onClose={() => {}}
            onDeposit={() => true}
            onWithdraw={() => true}
            onOpenFullWallet={() => {}}
          />
        )
      );
      expect(modalHtml.includes(translate(locale, 'wallet.method.momo'))).toBe(true);
      expect(modalHtml.includes(translate(locale, 'wallet.method.airtel'))).toBe(true);
      expect(modalHtml.includes(translate(locale, 'wallet.method.bank'))).toBe(true);
      expect(modalHtml.includes(translate(locale, 'wallet.method.card'))).toBe(true);
      expect(modalHtml.includes(comingSoon)).toBe(false);

      const walletHtml = decodeHtml(
        renderToStaticMarkup(
          <WalletView
            state={INITIAL_STATE}
            locale={locale}
            onDeposit={() => {}}
            onWithdraw={() => {}}
            onUpdateLimit={() => {}}
            onToggleBreak={() => {}}
            onResetDemo={() => {}}
          />
        )
      );
      expect(walletHtml.includes(translate(locale, 'wallet.method.momo'))).toBe(true);
      expect(walletHtml.includes(translate(locale, 'wallet.method.airtel'))).toBe(true);
      expect(walletHtml.includes(translate(locale, 'wallet.method.bank'))).toBe(true);
      expect(walletHtml.includes(translate(locale, 'wallet.method.card'))).toBe(true);
      expect(walletHtml.includes(comingSoon)).toBe(false);
    }
  });

  it('marks Weather, Finance, Companies, and non-NBA league pages as Sample data, disables trading, and shows nothing as live', () => {
    for (const locale of LOCALES) {
      const sampleLabel = translate(locale, 'badge.sampleData');
      const sampleNotice = translate(locale, 'notice.sampleDataDisabled');

      const views = [
        renderToStaticMarkup(
          <WeatherHubView
            state={INITIAL_STATE}
            locale={locale}
            liveMarkets={[]}
            selectedSelectionId=""
            activeLiveMarketId={null}
            watchlistCount={0}
            onSelectPreviewOutcome={() => {}}
            onSelectLiveMarket={() => {}}
            onOpenMarket={() => {}}
            onSelectWatchlist={() => {}}
          />
        ),
        renderToStaticMarkup(
          <FinanceHubView
            state={INITIAL_STATE}
            locale={locale}
            liveMarkets={[]}
            selectedSelectionId=""
            activeLiveMarketId={null}
            watchlistCount={0}
            onSelectPreviewOutcome={() => {}}
            onSelectLiveMarket={() => {}}
            onOpenMarket={() => {}}
            onSelectWatchlist={() => {}}
          />
        ),
        renderToStaticMarkup(
          <CompaniesHubView
            state={INITIAL_STATE}
            locale={locale}
            liveMarkets={[]}
            selectedSelectionId=""
            activeLiveMarketId={null}
            watchlistCount={0}
            onSelectPreviewOutcome={() => {}}
            onSelectLiveMarket={() => {}}
            onOpenMarket={() => {}}
            onSelectWatchlist={() => {}}
          />
        ),
        renderToStaticMarkup(
          <LeagueHubView leagueId="epl" locale={locale} selectedSelectionId="" />
        ),
        renderToStaticMarkup(
          <LeagueHubView leagueId="nfl" locale={locale} selectedSelectionId="" />
        ),
      ].map(decodeHtml);

      for (const html of views) {
        expect(html.includes(sampleLabel)).toBe(true);
        expect(html.includes(sampleNotice)).toBe(true);
        expect(html.includes('Live Exchange')).toBe(false);
        expect(html.includes('animate-ping')).toBe(false);
        expect(/\bLIVE\b/.test(html)).toBe(false);
        expect(html.includes('disabled=""')).toBe(true);
      }
    }
  });
});
