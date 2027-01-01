import React from 'react';
import { describe, expect, it } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ExchangeServices } from '../api/services';
import { CommentsBottomSheet } from '../discovery/CommentsBottomSheet';
import { FeedItemCard } from '../discovery/FeedItemCard';
import {
  formatCleanAttribution,
  resolveContentImageSrc,
  resolveSourceLogoSrc,
} from '../discovery/mediaUrl';
import { SourceLogo } from '../discovery/SourceLogo';
import { YouTubeEmbedPlayer } from '../discovery/YouTubeEmbedPlayer';
import type { DiscoveryStoryCluster } from '../discovery/types';

const TWO_HOURS_AGO = Math.floor(Date.now() / 1000) - 7200;

function makeArticleCluster(
  overrides: Partial<DiscoveryStoryCluster> = {}
): DiscoveryStoryCluster {
  return {
    id: 42,
    category: 'Sports',
    title_en: 'African Rally Championship expands to five rounds',
    title_fr: 'Le championnat africain de rallye passe à cinq manches',
    title_rw: 'Irushanwa rya Rally ryagutse',
    summary_en: 'Five rounds across Kenya, Uganda, Rwanda, Tanzania and Zambia.',
    summary_fr: 'Cinq manches en Afrique de l’Est.',
    summary_rw: 'Amazunguka atanu mu karere.',
    summary_origin: 'editorial',
    status: 'published',
    source_count: 3,
    publishers: ['The New Times'],
    publisher_logo_url: '/api/discovery/source-logos/src_7_abc123.png',
    first_seen_at: TWO_HOURS_AGO,
    last_updated_at: TWO_HOURS_AGO,
    published_at: TWO_HOURS_AGO,
    items: [
      {
        id: 101,
        item_type: 'article',
        data_source_id: 7,
        source_logo_url: '/api/discovery/source-logos/src_7_abc123.png',
        canonical_url: 'https://www.newtimes.co.rw/article/42',
        title: 'African Rally Championship expands to five rounds',
        excerpt: 'Five rounds across East Africa.',
        language: 'en',
        publisher_name: 'The New Times',
        attribution_text: 'The New Times · YouTube',
        author: 'Reporter',
        thumbnail_url: 'https://www.newtimes.co.rw/images/rally.jpg',
        thumbnail_proxy_url: '/api/discovery/media/item/101',
        published_at: TWO_HOURS_AGO,
        fetched_at: TWO_HOURS_AGO,
        cluster_id: 42,
        is_test_data: false,
        status: 'published',
      },
    ],
    entities: [],
    prediction_cards: [],
    has_open_market_link: false,
    followed_match: false,
    community_posts: [],
    likes_count: 5,
    comments_count: 8,
    liked_by_me: false,
    saved_by_me: false,
    sensitive_blocked: false,
    ...overrides,
  };
}

describe('Discover mediaUrl helpers', () => {
  it('prefers same-origin proxy URLs for CSP-safe article images', () => {
    expect(
      resolveContentImageSrc({
        id: 101,
        thumbnail_url: 'https://www.newtimes.co.rw/images/rally.jpg',
        thumbnail_proxy_url: '/api/discovery/media/item/101',
      })
    ).toBe('/api/discovery/media/item/101');

    expect(
      resolveContentImageSrc({
        id: 202,
        thumbnail_url: 'https://example.org/photo.jpg',
      })
    ).toBe('/api/discovery/media/item/202');

    expect(resolveContentImageSrc({ id: 303, thumbnail_url: null })).toBe(null);
  });

  it('resolves uploaded and proxied source logos safely', () => {
    expect(resolveSourceLogoSrc('/api/discovery/source-logos/src_7_a.png', 7)).toBe(
      '/api/discovery/source-logos/src_7_a.png'
    );
    expect(resolveSourceLogoSrc('https://www.newtimes.co.rw/logo.png', 7)).toBe(
      '/api/discovery/media/source/7'
    );
    expect(resolveSourceLogoSrc(null, 7)).toBe(null);
  });

  it('strips YouTube attribution from non-video articles and deduplicates Source: prefix', () => {
    expect(formatCleanAttribution('The New Times', 'The New Times · YouTube', 'article')).toBe(
      'The New Times'
    );
    expect(formatCleanAttribution('The New Times', 'The New Times · YouTube', 'youtube_video')).toBe(
      'The New Times · YouTube'
    );
    expect(formatCleanAttribution('The Update', 'Source: The Update', 'article')).toBe(
      'The Update'
    );
  });
});

describe('SourceLogo component', () => {
  it('renders real logo image when provided and monogram fallback when missing', () => {
    const withLogo = renderToStaticMarkup(
      <SourceLogo name="The New Times" logoUrl="/api/discovery/source-logos/nt.png" size="md" />
    );
    expect(withLogo).toContain('<img');
    expect(withLogo).toContain('/api/discovery/source-logos/nt.png');
    expect(withLogo).toContain('referrerPolicy="no-referrer"');

    const fallback = renderToStaticMarkup(<SourceLogo name="The New Times" size="md" />);
    expect(fallback.includes('<img')).toBe(false);
    expect(fallback).toContain('TN');
  });
});

describe('FeedItemCard & CommentsBottomSheet', () => {
  it('renders real logo, CSP-safe article photo, multi-source count, and no YouTube on articles', () => {
    const html = renderToStaticMarkup(
      <FeedItemCard
        cluster={makeArticleCluster()}
        locale="en"
        onOpenStory={() => {}}
        onOpenComments={() => {}}
        onToggleLike={() => {}}
        onToggleSave={() => {}}
        onReportStory={() => {}}
      />
    );
    expect(html).toContain('/api/discovery/source-logos/src_7_abc123.png');
    expect(html).toContain('/api/discovery/media/item/101');
    expect(html).toContain('3 sources');
    expect(html.includes('YouTube')).toBe(false);
    expect(html).toContain('Comment');
  });

  it('renders designed editorial placeholder when article has no image', () => {
    const cluster = makeArticleCluster({
      items: [
        {
          ...makeArticleCluster().items[0],
          thumbnail_url: null,
          thumbnail_proxy_url: null,
        },
      ],
    });
    const html = renderToStaticMarkup(
      <FeedItemCard
        cluster={cluster}
        locale="en"
        onOpenStory={() => {}}
        onOpenComments={() => {}}
        onToggleLike={() => {}}
        onToggleSave={() => {}}
        onReportStory={() => {}}
      />
    );
    expect(html).toContain('editorial-placeholder-42');
    expect(html).toContain('aspect-video');
    expect(html).toContain('The New Times');
    expect(html).toContain('African Rally Championship expands to five rounds');
  });

  it('renders CommentsBottomSheet with count, sort toggle, emoji row, and composer when open', () => {
    const fakeServices = { core: { kind: 'local' } } as unknown as ExchangeServices;
    const closedHtml = renderToStaticMarkup(
      <CommentsBottomSheet
        open={false}
        cluster={makeArticleCluster()}
        services={fakeServices}
        locale="en"
        onClose={() => {}}
      />
    );
    expect(closedHtml).toBe('');

    const openHtml = renderToStaticMarkup(
      <CommentsBottomSheet
        open
        cluster={makeArticleCluster({ comments_count: 8 })}
        services={fakeServices}
        locale="en"
        currentUserId={1}
        currentUserName="Alice"
        onOpenStory={() => {}}
        onClose={() => {}}
      />
    );
    expect(openHtml).toContain('comments-bottom-sheet');
    expect(openHtml).toContain('comments-sort-toggle');
    expect(openHtml).toContain('What do you think of this?');
    expect(openHtml).toContain('🔥');
    expect(openHtml).toContain('❤️');
    expect(openHtml).toContain('Read');

    const drawerHtml = renderToStaticMarkup(
      <CommentsBottomSheet
        open
        variant="drawer"
        cluster={makeArticleCluster({ comments_count: 3 })}
        services={fakeServices}
        locale="en"
        onClose={() => {}}
      />
    );
    expect(drawerHtml).toContain('data-variant="drawer"');
    expect(drawerHtml).toContain('md:justify-end');
    expect(drawerHtml).toContain('motion-reduce:transition-none');
  });

  it('accepts same-origin Discovery media proxy thumbnail in YouTubeEmbedPlayer', () => {
    const html = renderToStaticMarkup(
      <YouTubeEmbedPlayer
        videoId="dQw4w9WgXcQ"
        title="Match highlight"
        canonicalUrl="https://www.youtube.com/watch?v=dQw4w9WgXcQ"
        thumbnailUrl="/api/discovery/media/item/99"
        locale="en"
        inlineMode
      />
    );
    expect(html).toContain('<img');
    expect(html).toContain('/api/discovery/media/item/99');
  });
});
