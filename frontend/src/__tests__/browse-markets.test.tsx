import { describe, expect, it } from 'bun:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createInitialState } from '../engine';
import { buildPublicPath, parsePublicRoute } from '../routes';
import { MockAdapter } from '../api/adapters/mockAdapter';
import { BrowseMarketsView } from '../components/BrowseMarketsView';
import { CategoryFilterToolbar } from '../components/category/CategoryFilterToolbar';

describe('Browse Markets route, pagination, and toolbar', () => {
  it('parses and builds /markets route cleanly', () => {
    const parsed = parsePublicRoute('/markets', '');
    expect(parsed.route.view).toBe('browse');
    expect(buildPublicPath({ view: 'browse' })).toBe('/markets');
  });

  it('paginates and filters via MockExchangeAdapter.browseMarkets', async () => {
    let state = createInitialState();
    const adapter = new MockAdapter(
      () => state,
      (next) => {
        state = next;
      },
    );

    const p1 = await adapter.browseMarkets({ status: 'all', limit: 2, offset: 0 });
    expect(p1.ok).toBe(true);
    expect((p1.data?.items.length ?? 0) <= 2).toBe(true);
    expect((p1.data?.total ?? 0) > 2).toBe(true);
    expect(p1.data?.hasMore).toBe(true);

    const p2 = await adapter.browseMarkets({ status: 'all', limit: 2, offset: 2 });
    expect(p2.ok).toBe(true);
    const keys1 = new Set(p1.data!.items.map((x) => x.groupKey));
    for (const item of p2.data!.items) {
      expect(keys1.has(item.groupKey)).toBe(false);
    }

    const noSports = await adapter.browseMarkets({
      status: 'all',
      hideSports: true,
      limit: 60,
    });
    expect(noSports.ok).toBe(true);
    for (const item of noSports.data!.items) {
      for (const m of item.markets) {
        expect(m.category.toLowerCase() === 'sports').toBe(false);
      }
    }
  });

  it('renders BrowseMarketsView with 3-column grid, Load more, and NO Prediction/Trader or Combo', () => {
    const state = createInitialState();
    const html = renderToStaticMarkup(
      <BrowseMarketsView
        state={state}
        locale="en"
        searchQuery=""
        viewMode="prediction"
        watchlist={[]}
        pageSize={2}
        onClearSearch={() => {}}
        onToggleWatch={() => {}}
        onOpenMarket={() => {}}
        onQuickTrade={() => {}}
      />,
    );

    expect(html).toContain('Browse Markets');
    expect(html).toContain('Trending');
    expect(html).toContain('Frequency');
    expect(html).toContain('All categories');
    expect(html).toContain('lg:grid-cols-3');
    expect(html).toContain('Load more');
    expect(html.includes('Prediction mode')).toBe(false);
    expect(html.includes('Trader mode')).toBe(false);
    expect(html.includes('Combo')).toBe(false);
  });

  it('renders extended Frequency, All categories, and Hide sports popovers without Prediction/Trader', () => {
    const baseProps = {
      locale: 'en' as const,
      sort: 'trending' as const,
      reverseSort: false,
      frequencyFilter: 'all' as const,
      statusFilter: 'open' as const,
      listView: false,
      extendedFrequency: true,
      categoryFilter: {
        value: 'all',
        allLabel: 'All categories',
        options: [
          { value: 'Economy', label: 'Economy' },
          { value: 'Sports', label: 'Sports' },
        ],
        onChange: () => {},
      },
      hideSports: {
        checked: false,
        onToggle: () => {},
      },
      onSetOpenMenu: () => {},
      onSelectSort: () => {},
      onToggleReverseSort: () => {},
      onSelectFrequency: () => {},
      onSelectStatus: () => {},
      onToggleListView: () => {},
    };

    const freqHtml = renderToStaticMarkup(<CategoryFilterToolbar {...baseProps} openMenu="frequency" />);
    expect(freqHtml).toContain('15 Min');
    expect(freqHtml).toContain('Hourly');
    expect(freqHtml).toContain('Quarterly');
    expect(freqHtml).toContain('Annually');

    const catHtml = renderToStaticMarkup(<CategoryFilterToolbar {...baseProps} openMenu="category" />);
    expect(catHtml).toContain('All categories');
    expect(catHtml).toContain('Economy');
    expect(catHtml).toContain('Sports');

    const moreHtml = renderToStaticMarkup(<CategoryFilterToolbar {...baseProps} openMenu="more" />);
    expect(moreHtml).toContain('Hide sports');
    expect(moreHtml).toContain('List view');
    expect(moreHtml).toContain('Open markets');
    expect(moreHtml).toContain('Closed markets');
    expect(moreHtml.includes('Prediction mode')).toBe(false);
    expect(moreHtml.includes('Trader mode')).toBe(false);
  });
});
