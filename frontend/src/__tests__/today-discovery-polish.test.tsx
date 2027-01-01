import React from 'react';
import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { getCategoryLabel } from '../categoryConfig';
import { mapBackendNotification } from '../api/adapters/backendAdapter';
import { FeedItemCard } from '../discovery/FeedItemCard';
import { PredictionCard } from '../discovery/PredictionCard';
import { YouTubeEmbedPlayer } from '../discovery/YouTubeEmbedPlayer';
import { WatchView } from '../discovery/WatchView';
import {
  cleanPublisherLabel,
  formatFullRelativeTime,
  formatLanguageLabel,
  getDiscoveryCopy,
  getPublisherInitials,
} from '../discovery/predictionMath';
import { buildPublicPath, parsePublicRoute } from '../routes';
import type { ExchangeServices } from '../api/services';
import type {
  DiscoveryPredictionCard,
  DiscoveryStoryCluster,
  DiscoveryWatchResponse,
} from '../discovery/types';

const FUTURE_CLOSES = Math.floor(Date.now() / 1000) + 86400 * 5;
const TWO_HOURS_AGO = Math.floor(Date.now() / 1000) - 7200;

function makePredictionCard(): DiscoveryPredictionCard {
  return {
    link_id: 7,
    target_type: 'event',
    target_id: 22,
    category: 'Sports',
    title_en: 'Who wins Friday?',
    title_fr: 'Qui gagne vendredi ?',
    title_rw: 'Inde utsinda kuwa gatanu?',
    question_en: 'Who do you think will win?',
    question_fr: 'Qui pensez-vous va gagner ?',
    question_rw: 'Utekereza ko ari inde uri butsinde?',
    closes_at: FUTURE_CLOSES,
    mutually_exclusive: true,
    fee_per_contract: 1,
    link_status: 'approved',
    market_status: 'open',
    options: [
      {
        market_id: 201,
        side: 'yes',
        label_en: 'Home',
        label_fr: 'Domicile',
        label_rw: 'Iruhande rw’iwabo',
        probability_pct: 40,
        ask_price: 40,
        has_resting_ask: true,
        fee_per_contract: 1,
      },
      {
        market_id: 202,
        side: 'yes',
        label_en: 'Draw',
        label_fr: 'Nul',
        label_rw: 'Kunganya',
        probability_pct: 30,
        ask_price: 30,
        has_resting_ask: true,
        fee_per_contract: 1,
      },
      {
        market_id: 203,
        side: 'yes',
        label_en: 'Away',
        label_fr: 'Extérieur',
        label_rw: 'Ahandi',
        probability_pct: 30,
        ask_price: 30,
        has_resting_ask: true,
        fee_per_contract: 1,
      },
    ],
  };
}

function makeCluster(overrides: Partial<DiscoveryStoryCluster> = {}): DiscoveryStoryCluster {
  return {
    id: 12,
    category: 'Sports',
    title_en: 'Squad named for Friday match',
    title_fr: 'Groupe annoncé pour vendredi',
    title_rw: 'Ikipe y’uyu wa gatanu yatangajwe',
    summary_en: 'Coach confirmed 22 players. Subscribe https://youtu.be/xyz @handle_rw',
    summary_fr: 'Le coach a confirmé 22 joueurs.',
    summary_rw: 'Umutoza yemeje abakinnyi 22.',
    summary_origin: 'editorial',
    status: 'published',
    source_count: 1,
    publishers: ['Auto from Youtube'],
    first_seen_at: TWO_HOURS_AGO,
    last_updated_at: TWO_HOURS_AGO,
    published_at: TWO_HOURS_AGO,
    items: [
      {
        id: 55,
        item_type: 'youtube_video',
        canonical_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        youtube_video_id: 'dQw4w9WgXcQ',
        title: 'Squad named for Friday match',
        excerpt: 'Coach confirmed 22 players.',
        language: 'rw',
        publisher_name: 'Auto from Youtube',
        attribution_text: 'YouTube',
        author: 'Host',
        published_at: TWO_HOURS_AGO,
        fetched_at: TWO_HOURS_AGO,
        cluster_id: 12,
        is_test_data: false,
        status: 'published',
        embeddable: true,
      },
    ],
    entities: [],
    prediction_cards: [makePredictionCard()],
    has_open_market_link: true,
    followed_match: false,
    community_posts: [],
    likes_count: 4,
    comments_count: 2,
    liked_by_me: true,
    saved_by_me: false,
    sensitive_blocked: false,
    ...overrides,
  };
}

describe('Today Discovery Polish — Helpers & Routes', () => {
  it('cleans machine publisher prefixes and builds initials', () => {
    expect(cleanPublisherLabel('Auto from Youtube', 'youtube_video')).toBe('YouTube');
    expect(getPublisherInitials('Isango Star 91.5 FM')).toBe('IS');
    expect(getPublisherInitials('Press')).toBe('P');
  });

  it('formats language and full relative time in EN/FR/RW', () => {
    expect(formatLanguageLabel('rw', 'en')).toBe('Kinyarwanda');
    expect(formatLanguageLabel('fr', 'fr')).toBe('Français');
    expect(formatLanguageLabel('en', 'rw')).toBe('Icyongereza');
    expect(formatFullRelativeTime(TWO_HOURS_AGO, 'en')).toContain('hour');
    expect(formatFullRelativeTime(TWO_HOURS_AGO, 'fr')).toContain('heure');
    expect(formatFullRelativeTime(TWO_HOURS_AGO, 'rw')).toContain('amasaha');
  });

  it('localizes Uncategorised label cleanly', () => {
    expect(getCategoryLabel('Uncategorised', 'en')).toBe('Uncategorised');
    expect(getCategoryLabel('Uncategorised', 'fr')).toBe('Non classé');
    expect(getCategoryLabel('Uncategorised', 'rw')).toBe('Bidafite icyiciro');
  });

  it('parses and builds /watch deep-link query params', () => {
    expect(parsePublicRoute('/watch', '?item=55&v=dQw4w9WgXcQ&t=42')).toEqual({
      route: { view: 'watch', itemId: '55', videoId: 'dQw4w9WgXcQ', startSeconds: 42 },
    });
    expect(
      buildPublicPath({ view: 'watch', itemId: '55', videoId: 'dQw4w9WgXcQ', startSeconds: 42 })
    ).toBe('/watch?item=55&v=dQw4w9WgXcQ&t=42');
  });

  it('maps discovery and social notifications cleanly', () => {
    const reply = mapBackendNotification({
      id: 'reply:1',
      type: 'comment_reply',
      cluster_id: 12,
      title: 'Story title',
      reply_body: 'Nice point!',
      author_handle: 'Bob',
      created: TWO_HOURS_AGO,
    });
    expect(reply.clusterId).toBe('12');
    expect(reply.body).toContain('Bob: Nice point!');

    const story = mapBackendNotification({
      id: 'story:12',
      type: 'followed_story',
      cluster_id: 12,
      title: 'New story',
      created: TWO_HOURS_AGO,
    });
    expect(story.clusterId).toBe('12');
    expect(story.title).toBe('New in topics you follow');
  });
});

describe('Today Discovery Polish — Components', () => {
  it('renders clean FeedItemCard with avatar, subline, Video badge, inline PredictionCard, and action bar', () => {
    const html = renderToStaticMarkup(
      <FeedItemCard
        cluster={makeCluster()}
        locale="en"
        onOpenStory={() => {}}
        onToggleLike={() => {}}
        onToggleSave={() => {}}
        onReportStory={() => {}}
      />
    );
    expect(html.includes('Auto from Youtube')).toBe(false);
    expect(html.includes('https://youtu.be/xyz')).toBe(false);
    expect(html.includes('@handle_rw')).toBe(false);
    expect(html).toContain('YouTube');
    expect(html).toContain('Kinyarwanda');
    expect(html).toContain('Video');
    expect(html).toContain('Who do you think will win?');
    expect(html).toContain('Like');
    expect(html).toContain('Comment');
    expect(html).toContain('Save');
    expect(html).toContain('Share');
  });

  it('hides PredictionCard when sensitive_blocked is true', () => {
    const html = renderToStaticMarkup(
      <FeedItemCard
        cluster={makeCluster({ sensitive_blocked: true })}
        locale="en"
        onOpenStory={() => {}}
        onToggleLike={() => {}}
        onToggleSave={() => {}}
        onReportStory={() => {}}
      />
    );
    expect(html.includes('Who do you think will win?')).toBe(false);
  });

  it('renders YouTubeEmbedPlayer fallback when embeddable is false', () => {
    const html = renderToStaticMarkup(
      <YouTubeEmbedPlayer
        videoId="dQw4w9WgXcQ"
        title="Sample clip"
        canonicalUrl="https://www.youtube.com/watch?v=dQw4w9WgXcQ"
        locale="en"
        embeddable={false}
      />
    );
    expect(html).toContain('Cannot embed');
    expect(html).toContain('Open on YouTube');
    expect(html.includes('<iframe')).toBe(false);
  });

  it('renders YouTubeEmbedPlayer poster in Data Saver mode', () => {
    const html = renderToStaticMarkup(
      <YouTubeEmbedPlayer
        videoId="dQw4w9WgXcQ"
        title="Sample clip"
        canonicalUrl="https://www.youtube.com/watch?v=dQw4w9WgXcQ"
        locale="en"
        dataSaver
        autoEmbed
      />
    );
    expect(html).toContain('Data Saver');
    expect(html.includes('<iframe')).toBe(false);
  });

  it('renders inline PredictionCard with proportional outcome rows and percentages', () => {
    const html = renderToStaticMarkup(
      <PredictionCard card={makePredictionCard()} locale="en" inlineFeed />
    );
    expect(html).toContain('Who do you think will win?');
    expect(html).toContain('Home');
    expect(html).toContain('Draw');
    expect(html).toContain('Away');
    expect(html).toContain('40%');
    expect(html).toContain('30%');
    expect(html).toContain('data-testid="prediction-multi-rows"');
    expect(html.includes('about 1 in 3')).toBe(false);
  });

  it('renders WatchView focus_item above queue and keeps finite caught-up state', () => {
    const initialData: DiscoveryWatchResponse = {
      batch_date: '2026-12-31',
      total_count: 1,
      completed_count: 0,
      all_caught_up: false,
      finite: true,
      focus_item: {
        id: 99,
        watch_queue_item_id: 0,
        batch_date: '2026-12-31',
        position: 0,
        completed: false,
        skipped: false,
        item_type: 'youtube_video',
        canonical_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        youtube_video_id: 'dQw4w9WgXcQ',
        title: 'Focused clip',
        excerpt: 'From Today feed',
        language: 'en',
        publisher_name: 'Channel X',
        attribution_text: 'YouTube',
        author: 'Channel X',
        published_at: TWO_HOURS_AGO,
        fetched_at: TWO_HOURS_AGO,
        is_test_data: false,
        status: 'published',
        linked_story_id: 12,
        saved_by_me: true,
      },
      items: [
        {
          id: 100,
          watch_queue_item_id: 1,
          batch_date: '2026-12-31',
          position: 1,
          completed: false,
          skipped: false,
          item_type: 'youtube_video',
          canonical_url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
          youtube_video_id: 'aqz-KE-bpKQ',
          title: 'Daily clip',
          excerpt: 'Curated',
          language: 'en',
          publisher_name: 'Channel Y',
          attribution_text: 'YouTube',
          author: 'Channel Y',
          published_at: TWO_HOURS_AGO,
          fetched_at: TWO_HOURS_AGO,
          is_test_data: false,
          status: 'published',
          linked_story_id: 13,
          saved_by_me: false,
        },
      ],
    };
    const fakeServices = { core: { kind: 'local' } } as unknown as ExchangeServices;
    const html = renderToStaticMarkup(
      <WatchView
        services={fakeServices}
        locale="en"
        focusItemId="99"
        startSeconds={35}
        initialData={initialData}
        onBackToToday={() => {}}
        onOpenMarkets={() => {}}
        onOpenFollowing={() => {}}
        onOpenStory={() => {}}
      />
    );
    expect(html).toContain('Focused clip');
    expect(html).toContain('Daily clip');
    expect(html).toContain('1 of 1');
    expect(html.replace(/&#x27;/g, "'")).toContain(getDiscoveryCopy('en').caughtUpTitle);
  });
});
