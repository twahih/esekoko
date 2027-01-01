export type DiscoveryTab = 'for_you' | 'latest' | 'following' | 'saved';
export type ContentItemType = 'article' | 'official_data' | 'youtube_video' | 'x_post';

export interface DiscoveryEntity {
  id: number;
  entity_type: string;
  slug: string;
  name_en: string;
  name_fr: string;
  name_rw: string;
  category: string;
  logo_url?: string | null;
  is_followed: boolean;
}

export interface DiscoveryContentItem {
  id: number;
  item_type: ContentItemType;
  data_source_id?: number | null;
  source_logo_url?: string | null;
  canonical_url: string;
  external_id?: string | null;
  youtube_video_id?: string | null;
  title: string;
  excerpt: string;
  language: string;
  publisher_name: string;
  attribution_text: string;
  author: string;
  channel_id?: string | null;
  duration_seconds?: number | null;
  thumbnail_url?: string | null;
  thumbnail_proxy_url?: string | null;
  published_at: number;
  fetched_at: number;
  cluster_id?: number | null;
  is_test_data: boolean;
  status: string;
  watch_queue_item_id?: number | null;
  embeddable?: boolean;
}

export interface DiscoveryPredictionOption {
  market_id: number;
  side: 'yes' | 'no';
  label_en: string;
  label_fr: string;
  label_rw: string;
  /** Integer 0..100 probability, or null when no live price exists yet. */
  probability_pct: number | null;
  has_price?: boolean;
  ask_price: number | null;
  has_resting_ask: boolean;
  fee_per_contract: number;
}

export interface DiscoveryPredictionUserPick {
  market_id: number;
  side: 'yes' | 'no';
  qty: number;
  label_en?: string;
  label_fr?: string;
  label_rw?: string;
}

export interface DiscoveryPredictionCard {
  link_id: number;
  target_type: 'market' | 'event';
  target_id: number;
  event_id?: number | null;
  category: string;
  title_en: string;
  title_fr: string;
  title_rw: string;
  question_en?: string;
  question_fr?: string;
  question_rw?: string;
  context_line_en?: string;
  context_line_fr?: string;
  context_line_rw?: string;
  is_yes_no?: boolean;
  link_relevance?: 'match' | 'team_next_match' | 'direct';
  has_price?: boolean;
  price_source?: string;
  closes_at: number;
  mutually_exclusive: boolean;
  fee_per_contract: number;
  options: DiscoveryPredictionOption[];
  user_pick?: DiscoveryPredictionUserPick | null;
  // Optional client-side gating fields used by unit tests / strict guards
  link_status?: 'suggested' | 'approved' | 'rejected';
  market_status?: 'draft' | 'open' | 'paused' | 'closed' | 'determined' | 'settled' | 'voided';
}

export interface DiscoveryCommunityPost {
  id: number;
  target_type: string;
  target_id: string;
  parent_id?: number | null;
  body: string;
  author_name: string;
  author_id?: number;
  author_handle?: string;
  likes_count?: number;
  reply_count?: number;
  liked_by_me?: boolean;
  saved_by_me?: boolean;
  status?: string;
  replies?: DiscoveryCommunityPost[];
  created: number;
}

export interface DiscoveryOfficialObservation {
  id: number;
  series_code: string;
  period: string;
  value_num?: number | null;
  value_text?: string | null;
  unit: string;
  release_type: string;
  source_url: string;
  published_at?: number | null;
  attribution?: string;
}

export interface DiscoveryStoryCluster {
  id: number;
  world_event_id?: number | null;
  category: string;
  title_en: string;
  title_fr: string;
  title_rw: string;
  summary_en: string;
  summary_fr: string;
  summary_rw: string;
  summary_origin: 'editorial' | 'ai_assisted';
  status: string;
  source_count: number;
  publishers: string[];
  publisher_logo_url?: string | null;
  first_seen_at: number;
  last_updated_at: number;
  published_at: number;
  items: DiscoveryContentItem[];
  entities: DiscoveryEntity[];
  prediction_cards: DiscoveryPredictionCard[];
  has_open_market_link: boolean;
  followed_match: boolean;
  community_posts: DiscoveryCommunityPost[];
  official_observations?: DiscoveryOfficialObservation[];
  redirected_from_cluster_id?: number;
  likes_count?: number;
  saves_count?: number;
  comments_count?: number;
  liked_by_me?: boolean;
  saved_by_me?: boolean;
  sensitive_blocked?: boolean;
  category_lock?: number | boolean;
}

export interface DiscoveryKeyDate {
  market_id: number;
  category: string;
  title_en: string;
  title_fr: string;
  title_rw: string;
  closes_at: number;
}

export interface DiscoveryFeedResponse {
  tab: DiscoveryTab;
  category: string;
  total: number;
  clusters: DiscoveryStoryCluster[];
  key_dates: DiscoveryKeyDate[];
  latest_official_data: DiscoveryOfficialObservation[];
  latest_watch_clips: DiscoveryContentItem[];
  community_highlights: DiscoveryCommunityPost[];
  follows_count: number;
  followed_categories: string[];
  ai_status: 'off' | 'active';
  ranking_policy: string;
  next_cursor?: string | null;
  has_more?: boolean;
  diversity_cap?: number;
  search_engine?: 'fts5' | 'tsvector' | string;
  cache_hit?: boolean;
}

export interface DiscoveryWatchItem extends DiscoveryContentItem {
  watch_queue_item_id: number;
  batch_date: string;
  position: number;
  completed: boolean;
  skipped: boolean;
  completed_at?: number | null;
  linked_story_id?: number | null;
  linked_story_title_en?: string | null;
  linked_story_title_fr?: string | null;
  linked_story_title_rw?: string | null;
  saved_by_me?: boolean;
  prediction_cards?: DiscoveryPredictionCard[];
}

export interface DiscoveryWatchResponse {
  batch_date: string;
  items: DiscoveryWatchItem[];
  focus_item?: DiscoveryWatchItem | null;
  total_count: number;
  completed_count: number;
  all_caught_up: boolean;
  finite: boolean;
}

export interface DiscoveryFollowsResponse {
  entities: DiscoveryEntity[];
  categories: string[];
  world_events: string[];
  all_categories: Array<{ key: string; is_followed: boolean }>;
}

export interface DiscoveryEntitiesResponse {
  entities: DiscoveryEntity[];
  categories: Array<{ key: string; is_followed: boolean }>;
}

export interface DiscoveryContextResponse {
  market_id?: number | null;
  event_id?: number | null;
  stories: DiscoveryStoryCluster[];
}

export interface DiscoverySearchMarketHit {
  market_id: number;
  category: string;
  source: string;
  title_en: string;
  title_fr: string;
  title_rw: string;
  probability_pct: number;
  ask_yes?: number | null;
  ask_no?: number | null;
  closes_at: number;
}

export interface DiscoverySearchResponse {
  query: string;
  search_engine?: 'fts5' | 'tsvector' | string;
  next_cursor?: string | null;
  has_more?: boolean;
  stories: DiscoveryStoryCluster[];
  entities: DiscoveryEntity[];
  topics: Array<{ key: string; is_followed: boolean }>;
  markets: DiscoverySearchMarketHit[];
}

