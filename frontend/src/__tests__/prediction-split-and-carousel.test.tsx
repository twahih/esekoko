import React from 'react';
import { describe, expect, it } from 'bun:test';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { ClusterArticlesCarousel, SwipeableCardCarousel } from '../discovery/ClusterArticlesCarousel';
import { FeedItemCard } from '../discovery/FeedItemCard';
import { PredictionCard } from '../discovery/PredictionCard';
import { PredictionSplitControl } from '../discovery/PredictionSplitControl';
import { StoryDetailView } from '../discovery/StoryDetailView';
import { WatchView } from '../discovery/WatchView';
import type { ExchangeServices } from '../api/services';
import type { ExchangeState, Market } from '../types';
import type {
  DiscoveryContentItem,
  DiscoveryPredictionCard,
  DiscoveryStoryCluster,
  DiscoveryWatchResponse,
} from '../discovery/types';

const FUTURE_CLOSES = Math.floor(Date.now() / 1000) + 86400 * 7;
const ONE_HOUR_AGO = Math.floor(Date.now() / 1000) - 3600;

function makeLiveMarket(overrides: Partial<Market> = {}): Market {
  return {
    id: '501',
    eventId: 'ev-501',
    category: 'Sports',
    question: {
      en: 'APR FC vs Al Hilal SC',
      fr: 'APR FC vs Al Hilal SC',
      rw: 'APR FC vs Al Hilal SC',
    },
    rules: { en: '', fr: '', rw: '' },
    source: 'FERWAFA',
    closesAt: FUTURE_CLOSES,
    status: 'open',
    feePerContract: 1,
    volume: 1200,
    openInterest: 400,
    bestYesBid: 60,
    bestNoBid: 38,
    askYes: 62,
    askNo: 40,
    midpointYes: 61,
    lastYesPrice: 61,
    history: [],
    ...overrides,
  } as Market;
}

function makeExchangeState(
  markets: Market[],
  positions: ExchangeState['positions'] = {}
): ExchangeState {
  return {
    version: 1,
    user: {
      id: '1',
      name: 'Tester',
      phone: '+250780000000',
      cash: 50000,
      locked: 0,
      signedIn: true,
      isAdmin: false,
      phoneVerified: true,
    },
    markets,
    orders: [],
    positions,
    trades: [],
    ledger: [],
    comments: [],
  } as unknown as ExchangeState;
}

function makeCard(overrides: Partial<DiscoveryPredictionCard> = {}): DiscoveryPredictionCard {
  return {
    link_id: 99,
    target_type: 'market',
    target_id: 501,
    category: 'Sports',
    title_en: 'APR FC vs Al Hilal SC — APR FC to win (90 min)',
    title_fr: 'APR FC vs Al Hilal SC — Victoire APR FC (90 min)',
    title_rw: 'APR FC vs Al Hilal SC — Intsinzi ya APR FC (min 90)',
    question_en: 'Who do you think will win?',
    question_fr: 'Qui pensez-vous va gagner ?',
    question_rw: 'Utekereza ko ari inde uri butsinde?',
    context_line_en: 'APR FC vs Al Hilal SC, 90 minutes',
    context_line_fr: 'APR FC vs Al Hilal SC, 90 minutes',
    context_line_rw: 'APR FC vs Al Hilal SC, iminota 90',
    closes_at: FUTURE_CLOSES,
    mutually_exclusive: true,
    fee_per_contract: 1,
    link_status: 'approved',
    market_status: 'open',
    is_yes_no: false,
    options: [
      {
        market_id: 501,
        side: 'yes',
        label_en: 'APR FC',
        label_fr: 'APR FC',
        label_rw: 'APR FC',
        probability_pct: 60,
        ask_price: 60,
        has_resting_ask: true,
        fee_per_contract: 1,
        has_price: true,
      },
      {
        market_id: 501,
        side: 'no',
        label_en: 'Draw or Al Hilal SC',
        label_fr: 'Nul ou Al Hilal SC',
        label_rw: 'Kunganya cyangwa Al Hilal SC',
        probability_pct: 40,
        ask_price: 40,
        has_resting_ask: true,
        fee_per_contract: 1,
        has_price: true,
      },
    ],
    ...overrides,
  };
}

function makeItems(count: number): DiscoveryContentItem[] {
  return Array.from({ length: count }, (_, idx) => ({
    id: 100 + idx,
    item_type: 'article',
    canonical_url: `https://example.com/article-${idx + 1}`,
    title: `Source headline ${idx + 1}`,
    excerpt: `Summary excerpt from source ${idx + 1}.`,
    language: 'en',
    publisher_name: `Publisher ${idx + 1}`,
    attribution_text: `Publisher ${idx + 1}`,
    author: 'Desk',
    thumbnail_url: `https://example.com/images/article-${idx + 1}.jpg`,
    thumbnail_proxy_url: `/api/discovery/media/item/${100 + idx}`,
    published_at: ONE_HOUR_AGO - idx * 600,
    fetched_at: ONE_HOUR_AGO - idx * 600,
    cluster_id: 77,
    is_test_data: true,
    status: 'published',
  }));
}

describe('PredictionSplitControl — Design & Invariants', () => {
  it('stays completely category-agnostic with zero sports/category logic inside the component', () => {
    const srcPath = fileURLToPath(
      new URL('../discovery/PredictionSplitControl.tsx', import.meta.url)
    );
    const source = readFileSync(srcPath, 'utf-8');
    // Forbidden domain/category words inside the generic UI control
    expect(/\b90 minutes\b/i.test(source)).toBe(false);
    expect(/\bNext match\b/i.test(source)).toBe(false);
    expect(/\bSports\b/.test(source)).toBe(false);
    expect(/\bEconomy\b/.test(source)).toBe(false);
    expect(/\bCulture\b/.test(source)).toBe(false);
    expect(/\bAPR FC\b/.test(source)).toBe(false);
    expect(/\bAl Hilal\b/.test(source)).toBe(false);
    expect(/about 1 in/i.test(source)).toBe(false);
  });

  it('renders exact proportional fill width and dual-layer clip-path for 60/40 and uneven 5/95 splits', () => {
    const html60 = renderToStaticMarkup(
      <PredictionSplitControl
        question="Who do you think will win?"
        outcomes={[
          { id: 'a', label: 'APR FC', percentage: 60, marketId: '1', side: 'yes' },
          { id: 'b', label: 'Draw or Al Hilal', percentage: 40, marketId: '1', side: 'no' },
        ]}
        contextLine="APR FC vs Al Hilal SC, 90 minutes"
        status="open"
        locale="en"
      />
    );
    expect(html60).toContain('width:60%');
    expect(html60).toContain('clip-path:inset(0 40% 0 0)');
    expect(html60).toContain('border-t border-[var(--line)] pt-3.5');
    expect(html60).toContain('60%');
    expect(html60).toContain('40%');

    const html5 = renderToStaticMarkup(
      <PredictionSplitControl
        question="Who do you think will win?"
        outcomes={[
          { id: 'a', label: 'Underdog FC', percentage: 5, marketId: '2', side: 'yes' },
          { id: 'b', label: 'Draw or Giant United FC', percentage: 95, marketId: '2', side: 'no' },
        ]}
        status="open"
        locale="en"
      />
    );
    expect(html5).toContain('width:5%');
    expect(html5).toContain('clip-path:inset(0 95% 0 0)');
    expect(html5).toContain('5%');
    expect(html5).toContain('95%');
  });

  it('uses neutral balanced styling for Yes / No markets (data-neutral="true")', () => {
    const html = renderToStaticMarkup(
      <PredictionSplitControl
        question="Will inflation drop below 5% in Q2?"
        outcomes={[
          { id: 'y', label: 'Yes', percentage: 72, marketId: '10', side: 'yes' },
          { id: 'n', label: 'No', percentage: 28, marketId: '10', side: 'no' },
        ]}
        status="open"
        neutralPair
        locale="en"
      />
    );
    expect(html).toContain('data-neutral="true"');
    expect(html.includes('bg-[#2EE6A6]')).toBe(false);
    expect(html).toContain('72%');
    expect(html).toContain('28%');
  });

  it('shows localized "No price yet" when price is missing and never defaults to 50%', () => {
    const unpricedCard = makeCard({
      options: [
        {
          market_id: 501,
          side: 'yes',
          label_en: 'Option A',
          label_fr: 'Option A',
          label_rw: 'Amahitamo A',
          probability_pct: null,
          ask_price: null,
          has_resting_ask: false,
          has_price: false,
          fee_per_contract: 1,
        },
        {
          market_id: 501,
          side: 'no',
          label_en: 'Option B',
          label_fr: 'Option B',
          label_rw: 'Amahitamo B',
          probability_pct: null,
          ask_price: null,
          has_resting_ask: false,
          has_price: false,
          fee_per_contract: 1,
        },
      ],
    });
    const enHtml = renderToStaticMarkup(<PredictionCard card={unpricedCard} locale="en" />);
    expect(enHtml).toContain('No price yet');
    expect(enHtml.includes('50%')).toBe(false);

    const frHtml = renderToStaticMarkup(<PredictionCard card={unpricedCard} locale="fr" />);
    expect(frHtml).toContain('Pas encore de prix');

    const rwHtml = renderToStaticMarkup(<PredictionCard card={unpricedCard} locale="rw" />);
    expect(rwHtml).toContain('Nta giciro kiraboneka');
  });

  it('renders 3 outcomes as proportional rows and >3 outcomes as top 3 + "See all (N)"', () => {
    const threeHtml = renderToStaticMarkup(
      <PredictionSplitControl
        question="Match result"
        outcomes={[
          { id: '1', label: 'Home', percentage: 52, marketId: '1', side: 'yes' },
          { id: '2', label: 'Draw', percentage: 27, marketId: '2', side: 'yes' },
          { id: '3', label: 'Away', percentage: 21, marketId: '3', side: 'yes' },
        ]}
        status="open"
        locale="en"
      />
    );
    expect(threeHtml).toContain('data-testid="prediction-multi-rows"');
    expect(threeHtml).toContain('width:52%');
    expect(threeHtml).toContain('width:27%');
    expect(threeHtml).toContain('width:21%');
    expect(threeHtml.includes('prediction-see-all')).toBe(false);

    const fiveHtml = renderToStaticMarkup(
      <PredictionSplitControl
        question="Who wins the league?"
        outcomes={[
          { id: '1', label: 'Team Alpha', percentage: 10, marketId: '1', side: 'yes' },
          { id: '2', label: 'Team Beta', percentage: 45, marketId: '2', side: 'yes' },
          { id: '3', label: 'Team Gamma', percentage: 25, marketId: '3', side: 'yes' },
          { id: '4', label: 'Team Delta', percentage: 15, marketId: '4', side: 'yes' },
          { id: '5', label: 'Team Epsilon', percentage: 5, marketId: '5', side: 'yes' },
        ]}
        status="open"
        locale="en"
        onSeeAll={() => {}}
      />
    );
    expect(fiveHtml).toContain('Team Beta');
    expect(fiveHtml).toContain('Team Gamma');
    expect(fiveHtml).toContain('Team Delta');
    expect(fiveHtml.includes('Team Epsilon')).toBe(false);
    expect(fiveHtml).toContain('See all (5)');
  });

  it('disables buttons and displays status on paused, closed, and settled markets', () => {
    for (const st of ['paused', 'closed', 'settled'] as const) {
      const html = renderToStaticMarkup(
        <PredictionCard card={makeCard({ market_status: st })} locale="en" />
      );
      expect(html).toContain('data-testid="prediction-status-label"');
      expect(html).toContain('disabled=""');
    }
  });

  it('reads live odds and user pick directly from ExchangeState', () => {
    const liveState = makeExchangeState(
      [makeLiveMarket({ id: '501', midpointYes: 74, bestYesBid: 73, askYes: 75, askNo: 27 })],
      { '501': { marketId: '501', yes: 12, no: 0, yesCostTotal: 720, noCostTotal: 0 } }
    );
    const html = renderToStaticMarkup(
      <PredictionCard card={makeCard()} locale="en" exchangeState={liveState} />
    );
    // Live state overrides static snapshot (60%/40% -> 74%/26%)
    expect(html).toContain('74%');
    expect(html).toContain('26%');
    expect(html).toContain('width:74%');
    expect(html).toContain('Your pick: APR FC (12)');
    expect(html).toContain('aria-pressed="true"');
  });

  it('wraps long EN/FR/RW names cleanly without truncation or clipping classes on labels', () => {
    const longOutcome =
      'Association Sportive Internationale de la République et Développement Durable';
    const html = renderToStaticMarkup(
      <PredictionSplitControl
        question="Which organization leads the next phase?"
        outcomes={[
          { id: '1', label: longOutcome, percentage: 65, marketId: '1', side: 'yes' },
          { id: '2', label: 'Other Coalition', percentage: 35, marketId: '2', side: 'no' },
        ]}
        status="open"
        locale="fr"
      />
    );
    expect(html).toContain(longOutcome);
    expect(html).toContain('break-words');
    expect(html.includes('line-clamp-1')).toBe(false);
  });
});

describe('Whole-Card Swipeable Carousel & Cross-View Integration', () => {
  it('renders SwipeableCardCarousel with pinned 1/N counter, desktop arrow, pagination dots underneath, and EdgeSafeSwipe ignore flag', () => {
    const html = renderToStaticMarkup(
      <SwipeableCardCarousel
        slides={[<div>Slide A</div>, <div>Slide B</div>, <div>Slide C</div>]}
        slideKeys={['a', 'b', 'c']}
        locale="en"
        testId="hero-swipe"
      />
    );
    expect(html).toContain('data-swipe-ignore="true"');
    expect(html).toContain('data-testid="hero-swipe-counter"');
    expect(html).toContain('1 / 3');
    expect(html).toContain('data-testid="hero-swipe-next"');
    expect(html.includes('hero-swipe-prev')).toBe(false);
    expect(html).toContain('data-testid="hero-swipe-dot-0"');
    expect(html).toContain('data-testid="hero-swipe-dot-2"');
    expect(html).toContain('Slide A');
    expect(html).toContain('Slide C');
  });

  it('renders single-slide SwipeableCardCarousel and ClusterArticlesCarousel without dots or counter', () => {
    const swipeHtml = renderToStaticMarkup(
      <SwipeableCardCarousel
        slides={[<div>Only Slide</div>]}
        slideKeys={['only']}
        locale="en"
        testId="single-swipe"
      />
    );
    expect(swipeHtml.includes('single-swipe-dot-0')).toBe(false);
    expect(swipeHtml.includes('single-swipe-counter')).toBe(false);
    expect(swipeHtml).toContain('Only Slide');

    const clusterHtml = renderToStaticMarkup(
      <ClusterArticlesCarousel items={makeItems(1)} locale="en" variant="detail" />
    );
    expect(clusterHtml.includes('cluster-articles-carousel-dot-0')).toBe(false);
    expect(clusterHtml).toContain('Source headline 1');
  });

  it('makes the entire FeedItemCard swipeable with per-slide media and removes nested boxed carousel', () => {
    const cluster: DiscoveryStoryCluster = {
      id: 77,
      category: 'Sports',
      title_en: 'APR FC vs Al Hilal SC preview',
      title_fr: 'APR FC vs Al Hilal SC avant-match',
      title_rw: 'APR FC vs Al Hilal SC mbere y’umukino',
      summary_en: 'Both sides prepare for the match.',
      summary_fr: 'Les deux équipes se préparent.',
      summary_rw: 'Amakipe yombi ari kwitegura.',
      summary_origin: 'editorial',
      status: 'published',
      source_count: 3,
      publishers: ['Publisher 1', 'Publisher 2', 'Publisher 3'],
      first_seen_at: ONE_HOUR_AGO,
      last_updated_at: ONE_HOUR_AGO,
      published_at: ONE_HOUR_AGO,
      items: makeItems(3),
      entities: [],
      prediction_cards: [makeCard()],
      has_open_market_link: true,
      followed_match: false,
      community_posts: [],
    };
    const feedHtml = renderToStaticMarkup(
      <FeedItemCard
        cluster={cluster}
        locale="en"
        onOpenStory={() => {}}
        onToggleLike={() => {}}
        onToggleSave={() => {}}
        onReportStory={() => {}}
      />
    );
    // Nested mini-carousel box underneath summary is gone
    expect(feedHtml.includes('feed-sources-carousel-77')).toBe(false);
    // Whole-card swipe carousel wraps all 3 slides with their own images/headlines
    expect(feedHtml).toContain('data-testid="feed-card-carousel-77"');
    expect(feedHtml).toContain('data-testid="feed-card-carousel-77-slide-0"');
    expect(feedHtml).toContain('data-testid="feed-card-carousel-77-slide-1"');
    expect(feedHtml).toContain('data-testid="feed-card-carousel-77-slide-2"');
    expect(feedHtml).toContain('/api/discovery/media/item/100');
    expect(feedHtml).toContain('/api/discovery/media/item/101');
    expect(feedHtml).toContain('/api/discovery/media/item/102');
    expect(feedHtml).toContain('APR FC vs Al Hilal SC preview');
    expect(feedHtml).toContain('Source headline 2');
    expect(feedHtml).toContain('Source headline 3');
    expect(feedHtml).toContain('1 / 3');
    expect(feedHtml).toContain('data-testid="feed-card-carousel-77-dot-0"');
    expect(feedHtml).toContain('data-testid="feed-card-carousel-77-dot-2"');
    expect(feedHtml).toContain('prediction-split-pill');
    // Pagination dots appear before the stationary PredictionCard
    expect(
      feedHtml.indexOf('feed-card-carousel-77-dot-0') < feedHtml.indexOf('prediction-split-pill')
    ).toBe(true);

    // Single-article FeedItemCard renders zero carousel chrome or dots
    const singleCluster: DiscoveryStoryCluster = {
      ...cluster,
      id: 78,
      source_count: 1,
      publishers: ['Publisher 1'],
      items: makeItems(1),
    };
    const singleFeedHtml = renderToStaticMarkup(
      <FeedItemCard
        cluster={singleCluster}
        locale="en"
        onOpenStory={() => {}}
        onToggleLike={() => {}}
        onToggleSave={() => {}}
        onReportStory={() => {}}
      />
    );
    expect(singleFeedHtml.includes('feed-card-carousel-78-dot-0')).toBe(false);
    expect(singleFeedHtml.includes('feed-card-carousel-78-counter')).toBe(false);
    expect(singleFeedHtml.includes('feed-sources-carousel-78')).toBe(false);

    const watchData: DiscoveryWatchResponse = {
      batch_date: '2027-01-01',
      total_count: 1,
      completed_count: 0,
      all_caught_up: false,
      finite: true,
      items: [
        {
          id: 901,
          watch_queue_item_id: 1,
          batch_date: '2027-01-01',
          position: 0,
          completed: false,
          skipped: false,
          item_type: 'youtube_video',
          canonical_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          youtube_video_id: 'dQw4w9WgXcQ',
          title: 'Pre-match press conference',
          excerpt: 'Coach speaks before the derby',
          language: 'en',
          publisher_name: 'Rwanda Sports TV',
          attribution_text: 'YouTube',
          author: 'Host',
          published_at: ONE_HOUR_AGO,
          fetched_at: ONE_HOUR_AGO,
          is_test_data: true,
          status: 'published',
          linked_story_id: 77,
          prediction_cards: [makeCard()],
        },
      ],
    };
    const watchHtml = renderToStaticMarkup(
      <WatchView
        services={{ core: { kind: 'local' } } as unknown as ExchangeServices}
        locale="en"
        initialData={watchData}
        onBackToToday={() => {}}
        onOpenMarkets={() => {}}
        onOpenFollowing={() => {}}
        onOpenStory={() => {}}
      />
    );
    expect(watchHtml).toContain('prediction-split-pill');
    expect(watchHtml).toContain('Who do you think will win?');
    expect(watchHtml).toContain('60%');

    // Sanity check StoryDetailView exports properly alongside carousel
    expect(typeof StoryDetailView).toBe('function');
  });
});
