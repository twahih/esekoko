import React from 'react';
import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { PredictionCard } from '../discovery/PredictionCard';
import {
  computePredictionBreakdown,
  formatPlainOdds,
  getDiscoveryCopy,
  getPredictionCopy,
  isPredictionCardVisible,
} from '../discovery/predictionMath';
import { YouTubeEmbedPlayer } from '../discovery/YouTubeEmbedPlayer';
import { EdgeSafeSwipe } from '../discovery/EdgeSafeSwipe';
import { FollowingView } from '../discovery/FollowingView';
import { formatSourceAttribution } from '../discovery/StoryDetailView';
import { WatchView } from '../discovery/WatchView';
import { buildPublicPath, parsePublicRoute } from '../routes';
import type { DiscoveryPredictionCard, DiscoveryWatchResponse } from '../discovery/types';
import type { ExchangeServices } from '../api/services';

const FUTURE_CLOSES = Math.floor(Date.now() / 1000) + 86400 * 5;

function makeCard(overrides: Partial<DiscoveryPredictionCard> = {}): DiscoveryPredictionCard {
  return {
    link_id: 1,
    target_type: 'event',
    target_id: 10,
    category: 'Sports',
    title_en: 'Who wins the derby?',
    title_fr: 'Qui gagne le derby ?',
    title_rw: 'Inde utsinda umukino?',
    closes_at: FUTURE_CLOSES,
    mutually_exclusive: true,
    fee_per_contract: 1,
    link_status: 'approved',
    market_status: 'open',
    options: [
      {
        market_id: 101,
        side: 'yes',
        label_en: 'Team A',
        label_fr: 'Équipe A',
        label_rw: 'Ikipe A',
        probability_pct: 50,
        ask_price: 50,
        has_resting_ask: true,
        fee_per_contract: 1,
      },
      {
        market_id: 102,
        side: 'yes',
        label_en: 'Team B',
        label_fr: 'Équipe B',
        label_rw: 'Ikipe B',
        probability_pct: 50,
        ask_price: 50,
        has_resting_ask: true,
        fee_per_contract: 1,
      },
    ],
    ...overrides,
  };
}

describe('Stage 3 — Discovery Routes', () => {
  it('parses and builds /news (with /today redirect alias), /story/:id, /watch, and /following paths', () => {
    expect(parsePublicRoute('/news')).toEqual({ route: { view: 'today', tab: 'for_you' } });
    expect(parsePublicRoute('/today')).toEqual({ route: { view: 'today', tab: 'for_you' } });
    expect(parsePublicRoute('/news', '?tab=latest&cat=Economy')).toEqual({
      route: { view: 'today', tab: 'latest' },
      category: 'Economy',
    });
    expect(parsePublicRoute('/story/42')).toEqual({ route: { view: 'story', storyId: '42' } });
    expect(parsePublicRoute('/watch')).toEqual({ route: { view: 'watch' } });
    expect(parsePublicRoute('/following')).toEqual({ route: { view: 'following' } });

    expect(buildPublicPath({ view: 'today', tab: 'following' }, 'Sports')).toBe(
      '/news?tab=following&cat=Sports'
    );
    expect(buildPublicPath({ view: 'story', storyId: '42' })).toBe('/story/42');
    expect(buildPublicPath({ view: 'watch' })).toBe('/watch');
    expect(buildPublicPath({ view: 'following' })).toBe('/following');
    // Existing root route MUST remain preserved as Markets home
    expect(parsePublicRoute('/')).toEqual({ route: { view: 'home' } });
  });
});

describe('Stage 3 — Prediction Card Strict Gate & Plain-Language Math', () => {
  it('hides card when unlinked, suggested, rejected, draft, paused, closed, settled, or expired', () => {
    expect(isPredictionCardVisible(null)).toBe(false);
    expect(isPredictionCardVisible(makeCard({ link_status: 'suggested' }))).toBe(false);
    expect(isPredictionCardVisible(makeCard({ link_status: 'rejected' }))).toBe(false);
    expect(isPredictionCardVisible(makeCard({ market_status: 'draft' }))).toBe(false);
    expect(isPredictionCardVisible(makeCard({ market_status: 'paused' }))).toBe(false);
    expect(isPredictionCardVisible(makeCard({ market_status: 'closed' }))).toBe(false);
    expect(isPredictionCardVisible(makeCard({ market_status: 'settled' }))).toBe(false);
    expect(
      isPredictionCardVisible(makeCard({ closes_at: Math.floor(Date.now() / 1000) - 10 }))
    ).toBe(false);
    expect(isPredictionCardVisible(makeCard({ options: [] }))).toBe(false);
    expect(isPredictionCardVisible(makeCard())).toBe(true);
  });

  it('formats plain-language odds and computes exact Cost / Possible return / Possible loss', () => {
    expect(formatPlainOdds(50, 'en')).toBe('about 1 in 2');
    expect(formatPlainOdds(50, 'fr')).toBe('environ 1 sur 2');
    expect(formatPlainOdds(50, 'rw')).toBe('hafi 1 kuri 2');

    const b = computePredictionBreakdown({ ask_price: 50, fee_per_contract: 1 }, 10);
    expect(b.subtotal).toBe(500);
    expect(b.totalFees).toBe(10);
    expect(b.cost).toBe(510);
    expect(b.possibleReturn).toBe(1000);
    expect(b.possibleProfit).toBe(490);
    expect(b.possibleLoss).toBe(510);
  });

  it('renders trilingual split-pill Prediction Card with percentages and suppresses invalid cards', () => {
    expect(
      renderToStaticMarkup(
        <PredictionCard
          card={makeCard({ link_status: 'suggested' })}
          locale="en"
          onOpenMarket={() => {}}
        />
      )
    ).toBe('');

    const cardWithQuestions = makeCard({
      question_en: 'Who do you think will win?',
      question_fr: 'Qui pensez-vous va gagner ?',
      question_rw: 'Utekereza ko ari inde uri butsinde?',
      context_line_en: 'Team A vs Team B, 90 minutes',
    });

    const enHtml = renderToStaticMarkup(
      <PredictionCard card={cardWithQuestions} locale="en" onOpenMarket={() => {}} />
    );
    expect(enHtml).toContain('Who do you think will win?');
    expect(enHtml).toContain('50%');
    expect(enHtml).toContain('Team A vs Team B, 90 minutes');
    expect(enHtml).toContain('data-testid="prediction-split-pill"');
    expect(enHtml.includes('about 1 in 2')).toBe(false);

    const frHtml = renderToStaticMarkup(
      <PredictionCard card={cardWithQuestions} locale="fr" onOpenMarket={() => {}} />
    );
    expect(frHtml).toContain('Qui pensez-vous va gagner ?');
    expect(frHtml).toContain('50%');

    const rwHtml = renderToStaticMarkup(
      <PredictionCard card={cardWithQuestions} locale="rw" onOpenMarket={() => {}} />
    );
    expect(rwHtml).toContain('Utekereza ko ari inde uri butsinde?');
    expect(rwHtml).toContain('50%');
  });
});

describe('Stage 3 — Watch Feed, YouTube Embed & Edge-Safe Swipe', () => {
  it('renders official youtube-nocookie iframe with no overlaid ads', () => {
    const html = renderToStaticMarkup(
      <YouTubeEmbedPlayer
        videoId="dQw4w9WgXcQ"
        canonicalUrl="https://www.youtube.com/watch?v=dQw4w9WgXcQ"
        title="Match highlights"
        locale="en"
      />
    );
    expect(html).toContain('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(html).toContain('referrerPolicy="strict-origin-when-cross-origin"');
    expect(html).toContain('data-testid="youtube-embed-player"');
  });

  it('renders hard "You\'re all caught up" end state when finite Watch batch completes', () => {
    const mockServices = {
      core: { kind: 'mock' },
      http: {},
    } as unknown as ExchangeServices;
    const completedBatch: DiscoveryWatchResponse = {
      batch_date: '2026-12-31',
      items: [
        {
          id: 1,
          watch_queue_item_id: 11,
          item_type: 'youtube_video',
          canonical_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          youtube_video_id: 'dQw4w9WgXcQ',
          title: 'Clip 1',
          excerpt: 'Highlights',
          language: 'en',
          publisher_name: 'Sports TV',
          attribution_text: 'Sports TV',
          author: '',
          published_at: Date.now() / 1000 - 3600,
          fetched_at: Date.now() / 1000 - 3600,
          is_test_data: true,
          status: 'published',
          batch_date: '2026-12-31',
          position: 0,
          completed: true,
          skipped: false,
        },
        {
          id: 2,
          watch_queue_item_id: 12,
          item_type: 'youtube_video',
          canonical_url: 'https://youtu.be/M7lc1UVf-VE',
          youtube_video_id: 'M7lc1UVf-VE',
          title: 'Clip 2',
          excerpt: 'Post-match reaction',
          language: 'en',
          publisher_name: 'Sports TV',
          attribution_text: 'Sports TV',
          author: '',
          published_at: Date.now() / 1000 - 1800,
          fetched_at: Date.now() / 1000 - 1800,
          is_test_data: true,
          status: 'published',
          batch_date: '2026-12-31',
          position: 1,
          completed: false,
          skipped: true,
        },
      ],
      total_count: 2,
      completed_count: 2,
      all_caught_up: true,
      finite: true,
    };
    const html = renderToStaticMarkup(
      <WatchView
        services={mockServices}
        locale="en"
        initialData={completedBatch}
        onBackToToday={() => {}}
        onOpenMarkets={() => {}}
        onOpenFollowing={() => {}}
        onOpenStory={() => {}}
      />
    );
    expect(html).toContain("You&#x27;re all caught up");
    expect(html).toContain(getDiscoveryCopy('en').backToToday);
    expect(html).toContain('data-testid="watch-caught-up-card"');
  });

  it('marks EdgeSafeSwipe container with 24px edge exclusion', () => {
    const html = renderToStaticMarkup(
      <EdgeSafeSwipe>
        <div>Content</div>
      </EdgeSafeSwipe>
    );
    expect(html).toContain('data-edge-safe-swipe="true"');
    expect(html).toContain('data-edge-exclusion="24"');
  });

  it('deduplicates repeated publisher/attribution strings cleanly', () => {
    expect(formatSourceAttribution('Newtimes', 'YouTube · Newtimes', 'youtube_video')).toBe('Newtimes · YouTube');
    expect(formatSourceAttribution('Newtimes', 'YouTube · Newtimes', 'article')).toBe('Newtimes');
    expect(formatSourceAttribution('RBA', 'RBA')).toBe('RBA');
    expect(formatSourceAttribution('The New Times', null)).toBe('The New Times');
  });

  it('renders FollowingView with coherent feed container and non-overflow layout', () => {
    const mockServices = {
      core: { kind: 'mock' },
      http: {},
    } as unknown as ExchangeServices;
    const html = renderToStaticMarkup(
      <FollowingView
        services={mockServices}
        locale="en"
        onBackToToday={() => {}}
        onOpenStory={() => {}}
        onOpenMarkets={() => {}}
      />
    );
    expect(html).toContain('Following');
    expect(html).toContain('Manage');
    expect(html).toContain('overflow-x-clip');
  });
});
