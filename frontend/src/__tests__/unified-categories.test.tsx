import { describe, expect, it } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getCategoryConfig } from '../categoryConfig';
import { CategoryFilterToolbar, SortPopoverButton } from '../components/category/CategoryFilterToolbar';
import { CategoryGuidesSection } from '../components/category/CategoryGuidesSection';
import { CategoryLeftRail } from '../components/category/CategoryLeftRail';
import { HomeView } from '../components/HomeView';
import { ExchangeServicesProvider } from '../api/ExchangeServicesContext';
import { createInitialState } from '../engine';
import { countGroupedEvents } from '../utils/eventGrouping';
import type { Category, ExchangeState, Market } from '../types';

const makeMarket = (overrides: Partial<Market> & { id: string; category: Category; titleEn: string; source: string }): Market => {
  const base = createInitialState().markets[0];
  return {
    ...base,
    id: overrides.id,
    category: overrides.category,
    source: overrides.source,
    title: { en: overrides.titleEn, fr: overrides.titleEn, rw: overrides.titleEn },
    seriesCode: overrides.seriesCode,
    status: 'open',
    closesAt: Date.now() + 86_400_000 * 30,
  };
};

describe('Unified category pages & Sports Kalshi sort popover', () => {
  const nonSportsCategories: Category[] = [
    'Culture',
    'Economy',
    'Weather & farming',
    'Finance',
    'Companies',
    'Tech & business',
  ];

  it('standardizes Browse/All markets and real subcategories across all non-Sports categories', () => {
    for (const cat of nonSportsCategories) {
      const cfg = getCategoryConfig(cat);
      expect(cfg !== null).toBe(true);
      expect(cfg!.subFilters[0].id).toBe('all');
      expect(cfg!.subFilters[0].label.en).toBe('All markets');
      expect(cfg!.subFilters.length > 1).toBe(true);
    }

    const fxMarket = makeMarket({
      id: 'fx-1',
      category: 'Economy',
      titleEn: 'Will the dollar cost more than RWF 1,500 on 31 March 2027?',
      source: 'BNR exchange rate table',
    });
    const bnrRateMarket = makeMarket({
      id: 'bnr-1',
      category: 'Economy',
      titleEn: 'Will BNR hold the central bank policy rate at 6.5%?',
      source: 'National Bank of Rwanda',
    });
    const econ = getCategoryConfig('Economy')!;
    const fxFilter = econ.subFilters.find((f) => f.id === 'fx')!;
    const bnrFilter = econ.subFilters.find((f) => f.id === 'bnr')!;
    expect(fxFilter.match(fxMarket)).toBe(true);
    expect(bnrFilter.match(fxMarket)).toBe(false);
    expect(bnrFilter.match(bnrRateMarket)).toBe(true);

    const rabMarket = makeMarket({
      id: 'rab-1',
      category: 'Weather & farming',
      titleEn: 'Will Musanze record over 180mm rainfall during March 2027?',
      source: 'Rwanda Agriculture Board',
    });
    const weather = getCategoryConfig('Weather & farming')!;
    expect(weather.subFilters.find((f) => f.id === 'food')!.match(rabMarket)).toBe(true);

    const tbill = makeMarket({
      id: 'tb-1',
      category: 'Finance',
      titleEn: 'Will Rwanda 91-day T-Bill average yield exceed 7.50%?',
      source: 'BNR Treasury Bill Auction',
    });
    expect(getCategoryConfig('Finance')!.subFilters.find((f) => f.id === 'tbills')!.match(tbill)).toBe(true);

    const bok = makeMarket({
      id: 'bok-1',
      category: 'Companies',
      titleEn: 'Will BK Group PLC (BOK) close above RWF 760?',
      source: 'Rwanda Stock Exchange',
    });
    const mtn = makeMarket({
      id: 'mtn-1',
      category: 'Companies',
      titleEn: 'Will MTN Rwandacell PLC (MTNC) dividend exceed RWF 5.0?',
      source: 'Rwanda Stock Exchange',
    });
    const companies = getCategoryConfig('Companies')!;
    expect(companies.subFilters.find((f) => f.id === 'banks')!.match(bok)).toBe(true);
    expect(companies.subFilters.find((f) => f.id === 'banks')!.match(mtn)).toBe(false);
    expect(companies.subFilters.find((f) => f.id === 'telecoms')!.match(mtn)).toBe(true);
  });

  it('renders unified toolbar without Prediction/Trader or Combo controls, and Start time on Sports sort', () => {
    const toolbarHtml = renderToStaticMarkup(
      <CategoryFilterToolbar
        locale="en"
        sort="trending"
        reverseSort={false}
        frequencyFilter="all"
        statusFilter="open"
        listView={false}
        openMenu="more"
        onSetOpenMenu={() => {}}
        onSelectSort={() => {}}
        onToggleReverseSort={() => {}}
        onSelectFrequency={() => {}}
        onSelectStatus={() => {}}
        onToggleListView={() => {}}
      />
    );
    expect(toolbarHtml).toContain('List view');
    expect(toolbarHtml).toContain('Open markets');
    expect(toolbarHtml.includes('Prediction')).toBe(false);
    expect(toolbarHtml.includes('Trader')).toBe(false);
    expect(toolbarHtml.includes('Combo')).toBe(false);

    const sportsSortHtml = renderToStaticMarkup(
      <SortPopoverButton
        locale="en"
        sort="trending"
        reverseSort={false}
        includeStartTime
        open
        onToggleOpen={() => {}}
        onSelectSort={() => {}}
        onToggleReverse={() => {}}
      />
    );
    expect(sportsSortHtml).toContain('Start time');
    expect(sportsSortHtml).toContain('Trending');
    expect(sportsSortHtml).toContain('Volatile');
    expect(sportsSortHtml).toContain('50-50');
    expect(sportsSortHtml).toContain('Reverse sort');
  });

  it('renders the exact same Culture-style shell across Economy, Weather, Finance, Companies, Tech & business', () => {
    const base = createInitialState();
    const state: ExchangeState = {
      ...base,
      markets: [
        makeMarket({ id: 'c1', category: 'Culture', titleEn: 'Oscar Winner: Best Picture', source: 'Oscars' }),
        makeMarket({ id: 'e1', category: 'Economy', titleEn: 'Will inflation exceed 5%?', source: 'NISR CPI' }),
        makeMarket({ id: 'w1', category: 'Weather & farming', titleEn: 'Will rains exceed normal?', source: 'Meteo Rwanda' }),
        makeMarket({ id: 'f1', category: 'Finance', titleEn: 'Will T-Bill yield exceed 7.5%?', source: 'BNR Treasury Bill Auction' }),
        makeMarket({ id: 'co1', category: 'Companies', titleEn: 'Will BK Group PLC (BOK) rise?', source: 'RSE' }),
        makeMarket({ id: 't1', category: 'Tech & business', titleEn: 'Will RDB investment rise?', source: 'Rwanda Development Board' }),
      ],
      events: [],
    };
    const mockBridge = { services: { core: { kind: 'backend' as const } } };

    for (const cat of nonSportsCategories) {
      const html = renderToStaticMarkup(
        <ExchangeServicesProvider value={mockBridge as never}>
          <HomeView
            state={state}
            locale="en"
            selectedCategory={cat}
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
      expect(html).toContain('All markets');
      expect(html).toContain('aria-label="Display options"');
      expect(html).toContain('Frequency');
      expect(html).toContain('odds and guides');
      expect(html.includes('Open Combo builder')).toBe(false);
      expect(html.includes('Prediction mode')).toBe(false);
      if (cat === 'Culture') {
        expect(html).toContain('>Music</button>');
      } else {
        expect(html.includes('>Music</button>')).toBe(false);
      }
    }

    const railHtml = renderToStaticMarkup(
      <CategoryLeftRail
        config={getCategoryConfig('Economy')!}
        allCategoryMarkets={state.markets.filter((m) => m.category === 'Economy')}
        events={[]}
        subFilterId="inflation"
        expandedSubParents={{}}
        watchlistCount={0}
        locale="en"
        countGroupedEvents={countGroupedEvents}
        onSelectSubFilter={() => {}}
        onToggleParent={() => {}}
        onGoToSuggestions={() => {}}
        onOpenWatchlist={() => {}}
      />
    );
    expect(railHtml).toContain('Inflation &amp; CPI');

    const guidesHtml = renderToStaticMarkup(
      <CategoryGuidesSection
        categoryLabel="Finance"
        config={getCategoryConfig('Finance')!}
        allCategoryMarkets={state.markets.filter((m) => m.category === 'Finance')}
        events={[]}
        subFilterId="all"
        locale="en"
        countGroupedEvents={countGroupedEvents}
        onSelectSubFilter={() => {}}
        onGoToSuggestions={() => {}}
      />
    );
    expect(guidesHtml).toContain('Finance odds and guides');
  });

  it('defaults Sports landing page to All sports feed with Settings status popover', () => {
    const base = createInitialState();
    const rpl = makeMarket({
      id: 'rpl-home-1',
      category: 'Sports',
      titleEn: 'Al Hilal vs Rayon Sports',
      source: 'FERWAFA / Rwanda Premier League',
    });
    const state: ExchangeState = { ...base, markets: [rpl], events: [] };
    const mockBridge = { services: { core: { kind: 'backend' as const } } };

    const html = renderToStaticMarkup(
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
    expect(html).toContain('>Sports</h1>');
    expect(html).toContain('>All</span>');
    expect(html).toContain('Games (');
    expect(html).toContain('aria-label="Display options"');
    expect(html).toContain('Al Hilal vs Rayon Sports');
  });

  it('renders NBA and multi-outcome cards on Sports landing in unified focused NBA/Kalshi format', () => {
    const base = createInitialState();
    const nbaMarket: Market = {
      ...makeMarket({
        id: 'nba-home-1',
        category: 'Sports',
        titleEn: 'Who will win the NBA game: San Antonio Spurs vs Washington Wizards?',
        source: 'NBA.com',
      }),
      yesLabel: { en: 'Washington Wizards', fr: 'Washington Wizards', rw: 'Washington Wizards' },
      noLabel: { en: 'San Antonio Spurs', fr: 'San Antonio Spurs', rw: 'San Antonio Spurs' },
      askYes: 53,
      askNo: 49,
      bestYesBid: 51,
      bestNoBid: 47,
      midpointYes: 52,
      lastYesPrice: 52,
      volumeContracts: 0,
    };
    const state: ExchangeState = { ...base, markets: [nbaMarket], events: [] };
    const mockBridge = { services: { core: { kind: 'backend' as const } } };

    const html = renderToStaticMarkup(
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

    expect(html).toContain('/assets/sports/leagues/nba.png');
    expect(html.includes('/assets/sports/leagues/nba.svg')).toBe(false);
    expect(html).toContain('SA Spurs');
    expect(html).toContain('WAS Wizards');
    expect(html).toContain('Lines &amp; props →');
    expect(html).toContain('48%');
    expect(html).toContain('52%');
    expect(html).toContain('NEW');
  });
});
