"""PostgreSQL adapter and schema definitions for horizontal multi-worker deployment.

Supports either DATABASE_URL or discrete PG_HOST / PG_PORT / PG_DB / PG_USER / PG_PASSWORD
environment variables. Uses psycopg (v3) if installed, otherwise psycopg2.
SQLite remains the default local/test backend when DATABASE_URL and PG_HOST are unset.
"""
import os
import re
from contextlib import contextmanager

try:
    import psycopg  # type: ignore
    from psycopg.rows import dict_row  # type: ignore
    _DRIVER = "psycopg"
except ImportError:
    psycopg = None
    dict_row = None
    try:
        import psycopg2  # type: ignore
        import psycopg2.extras  # type: ignore
        _DRIVER = "psycopg2"
    except ImportError:
        psycopg2 = None
        _DRIVER = None


POSTGRES_SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY, phone TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  pw_hash TEXT NOT NULL, is_admin INTEGER NOT NULL DEFAULT 0,
  admin_role TEXT NOT NULL DEFAULT 'owner',
  totp_secret TEXT, totp_enabled INTEGER NOT NULL DEFAULT 0 CHECK (totp_enabled IN (0,1)),
  phone_verified INTEGER NOT NULL DEFAULT 0 CHECK (phone_verified IN (0,1)),
  verification_code_hash TEXT, verification_expires DOUBLE PRECISION,
  password_reset_token_hash TEXT, password_reset_expires DOUBLE PRECISION,
  is_bot INTEGER NOT NULL DEFAULT 0 CHECK (is_bot IN (0,1)),
  kyc_status TEXT NOT NULL DEFAULT 'none', nid_hash TEXT UNIQUE, nid_last4 TEXT,
  balance BIGINT NOT NULL DEFAULT 0 CHECK (balance >= 0),
  deposit_limit BIGINT NOT NULL DEFAULT 100000, excluded_until DOUBLE PRECISION NOT NULL DEFAULT 0,
  created DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id BIGINT NOT NULL REFERENCES users(id),
  expires DOUBLE PRECISION NOT NULL,
  admin_2fa_verified INTEGER NOT NULL DEFAULT 0,
  admin_2fa_verified_at DOUBLE PRECISION,
  created DOUBLE PRECISION, user_agent TEXT, ip TEXT);
CREATE INDEX IF NOT EXISTS ix_sessions_user_exp ON sessions (user_id, expires);
CREATE TABLE IF NOT EXISTS events (
  id BIGSERIAL PRIMARY KEY, category TEXT NOT NULL, title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  title_rw TEXT, title_en TEXT, title_fr TEXT,
  description_rw TEXT, description_en TEXT, description_fr TEXT,
  mutually_exclusive INTEGER NOT NULL DEFAULT 0 CHECK (mutually_exclusive IN (0,1)),
  source_key TEXT,
  event_kind TEXT NOT NULL DEFAULT 'group',
  external_ref TEXT,
  starts_at DOUBLE PRECISION,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created DOUBLE PRECISION NOT NULL);
CREATE UNIQUE INDEX IF NOT EXISTS ix_events_external_ref
  ON events (external_ref) WHERE external_ref IS NOT NULL AND external_ref != '';
CREATE INDEX IF NOT EXISTS ix_events_source_key ON events (source_key, id);
CREATE TABLE IF NOT EXISTS markets (
  id BIGSERIAL PRIMARY KEY, event_id BIGINT REFERENCES events(id),
  category TEXT NOT NULL, title TEXT NOT NULL,
  title_rw TEXT, title_en TEXT, title_fr TEXT,
  rules TEXT NOT NULL, source TEXT NOT NULL, closes_at DOUBLE PRECISION NOT NULL,
  rules_rw TEXT, rules_en TEXT, rules_fr TEXT,
  status TEXT NOT NULL DEFAULT 'open', outcome TEXT, evidence TEXT,
  created DOUBLE PRECISION NOT NULL, open_at DOUBLE PRECISION NOT NULL DEFAULT 0,
  expected_publication_at DOUBLE PRECISION, latest_determination_at DOUBLE PRECISION,
  delay_policy TEXT NOT NULL DEFAULT '', revision_policy TEXT NOT NULL DEFAULT '',
  cancellation_policy TEXT NOT NULL DEFAULT '', void_due INTEGER NOT NULL DEFAULT 0,
  contract_type TEXT NOT NULL DEFAULT 'moneyline',
  line DOUBLE PRECISION,
  game_id BIGINT,
  outcome_key TEXT,
  short_label_en TEXT,
  short_label_rw TEXT,
  short_label_fr TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  real_money_eligible INTEGER NOT NULL DEFAULT 0 CHECK (real_money_eligible IN (0,1)),
  max_order_size INTEGER,
  halt_reason TEXT NOT NULL DEFAULT '',
  yes_label_en TEXT, yes_label_fr TEXT, yes_label_rw TEXT,
  no_label_en TEXT, no_label_fr TEXT, no_label_rw TEXT,
  yes_condition_en TEXT, yes_condition_fr TEXT, yes_condition_rw TEXT,
  no_condition_en TEXT, no_condition_fr TEXT, no_condition_rw TEXT,
  wording_reviewed INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS ix_markets_game ON markets (game_id, contract_type);
CREATE INDEX IF NOT EXISTS ix_markets_event_id ON markets (event_id, id);
CREATE TABLE IF NOT EXISTS orders (
  id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL REFERENCES users(id),
  market_id BIGINT NOT NULL REFERENCES markets(id),
  side TEXT NOT NULL CHECK (side IN ('yes','no')),
  price INTEGER NOT NULL CHECK (price BETWEEN 1 AND 99),
  qty INTEGER NOT NULL, remaining INTEGER NOT NULL CHECK (remaining >= 0),
  status TEXT NOT NULL DEFAULT 'open',
  time_in_force TEXT NOT NULL DEFAULT 'gtc',
  post_only INTEGER NOT NULL DEFAULT 0 CHECK (post_only IN (0,1)),
  created DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS ix_book ON orders (market_id, status, side, price);
CREATE INDEX IF NOT EXISTS ix_user_orders ON orders (user_id, status);
CREATE TABLE IF NOT EXISTS positions (
  user_id BIGINT NOT NULL REFERENCES users(id),
  market_id BIGINT NOT NULL REFERENCES markets(id),
  yes INTEGER NOT NULL DEFAULT 0 CHECK (yes >= 0),
  no INTEGER NOT NULL DEFAULT 0 CHECK (no >= 0),
  yes_cost_total BIGINT,
  no_cost_total BIGINT,
  yes_fee_total BIGINT,
  no_fee_total BIGINT,
  PRIMARY KEY (user_id, market_id));
CREATE INDEX IF NOT EXISTS ix_positions_market ON positions (market_id);
CREATE TABLE IF NOT EXISTS trades (
  id BIGSERIAL PRIMARY KEY, market_id BIGINT NOT NULL REFERENCES markets(id),
  yes_price INTEGER NOT NULL, qty INTEGER NOT NULL,
  taker_order BIGINT NOT NULL, maker_order BIGINT NOT NULL,
  created DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS system_accounts (
  name TEXT PRIMARY KEY, balance BIGINT NOT NULL CHECK (balance >= 0));
CREATE TABLE IF NOT EXISTS ledger (
  id BIGSERIAL PRIMARY KEY, user_id BIGINT, account TEXT NOT NULL,
  amount BIGINT NOT NULL, kind TEXT NOT NULL, ref TEXT,
  created DOUBLE PRECISION NOT NULL);
CREATE OR REPLACE FUNCTION isoko_reject_ledger_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'ledger is append-only';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS ledger_no_update ON ledger;
CREATE TRIGGER ledger_no_update BEFORE UPDATE ON ledger
  FOR EACH ROW EXECUTE FUNCTION isoko_reject_ledger_mutation();
DROP TRIGGER IF EXISTS ledger_no_delete ON ledger;
CREATE TRIGGER ledger_no_delete BEFORE DELETE ON ledger
  FOR EACH ROW EXECUTE FUNCTION isoko_reject_ledger_mutation();
CREATE TABLE IF NOT EXISTS payments (
  id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL REFERENCES users(id),
  direction TEXT NOT NULL CHECK (direction IN ('deposit','withdrawal')),
  amount BIGINT NOT NULL CHECK (amount > 0), reference TEXT UNIQUE NOT NULL,
  rail TEXT NOT NULL DEFAULT 'momo', account_hint TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending', created DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS combos (
  id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL REFERENCES users(id),
  status TEXT NOT NULL DEFAULT 'placed',
  leg_count INTEGER NOT NULL CHECK (leg_count >= 2),
  total_cost BIGINT NOT NULL DEFAULT 0,
  total_fee BIGINT NOT NULL DEFAULT 0,
  created DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS ix_combos_user ON combos (user_id, id);
CREATE TABLE IF NOT EXISTS combo_legs (
  id BIGSERIAL PRIMARY KEY, combo_id BIGINT NOT NULL REFERENCES combos(id),
  order_id BIGINT NOT NULL REFERENCES orders(id),
  market_id BIGINT NOT NULL REFERENCES markets(id),
  side TEXT NOT NULL CHECK (side IN ('yes','no')),
  price INTEGER NOT NULL, qty INTEGER NOT NULL,
  filled INTEGER NOT NULL DEFAULT 0,
  contract_type TEXT NOT NULL DEFAULT 'moneyline');
CREATE TABLE IF NOT EXISTS liquidity_profiles (
  id BIGSERIAL PRIMARY KEY,
  profile_key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category_scope TEXT NOT NULL DEFAULT 'all',
  mode TEXT NOT NULL DEFAULT 'automated'
    CHECK (mode IN ('disabled','manual','automated','hybrid')),
  default_fair_price INTEGER NOT NULL DEFAULT 50 CHECK (default_fair_price BETWEEN 2 AND 98),
  spread INTEGER NOT NULL DEFAULT 6 CHECK (spread BETWEEN 2 AND 98),
  quote_size INTEGER NOT NULL DEFAULT 20 CHECK (quote_size BETWEEN 1 AND 10000),
  max_order_size INTEGER CHECK (max_order_size IS NULL OR max_order_size BETWEEN 1 AND 10000),
  inventory_cap INTEGER NOT NULL DEFAULT 200 CHECK (inventory_cap BETWEEN 1 AND 100000),
  max_loss BIGINT NOT NULL DEFAULT 10000 CHECK (max_loss BETWEEN 1 AND 100000000),
  replenishment_enabled INTEGER NOT NULL DEFAULT 1 CHECK (replenishment_enabled IN (0,1)),
  is_default INTEGER NOT NULL DEFAULT 0 CHECK (is_default IN (0,1)),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','disabled')),
  created_by BIGINT,
  updated_by BIGINT,
  created_at DOUBLE PRECISION NOT NULL,
  updated_at DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS ix_liquidity_profiles_scope
  ON liquidity_profiles (category_scope, is_default, status);
CREATE TABLE IF NOT EXISTS market_makers (
  market_id BIGINT PRIMARY KEY, user_id BIGINT NOT NULL,
  fair_price INTEGER NOT NULL CHECK (fair_price BETWEEN 2 AND 98),
  spread INTEGER NOT NULL CHECK (spread BETWEEN 2 AND 98),
  size INTEGER NOT NULL CHECK (size BETWEEN 1 AND 10000),
  inventory_cap INTEGER NOT NULL CHECK (inventory_cap BETWEEN 1 AND 100000),
  max_loss BIGINT NOT NULL CHECK (max_loss BETWEEN 1 AND 100000000),
  loss_used BIGINT NOT NULL DEFAULT 0 CHECK (loss_used >= 0),
  profile_id BIGINT REFERENCES liquidity_profiles(id),
  mode TEXT NOT NULL DEFAULT 'automated',
  enabled INTEGER NOT NULL DEFAULT 1,
  paused INTEGER NOT NULL DEFAULT 0,
  override_profile INTEGER NOT NULL DEFAULT 0,
  max_order_size INTEGER,
  replenishment_enabled INTEGER NOT NULL DEFAULT 1,
  last_refreshed_at DOUBLE PRECISION,
  last_status TEXT NOT NULL DEFAULT 'idle',
  last_reason TEXT NOT NULL DEFAULT '',
  updated_at DOUBLE PRECISION,
  updated_by BIGINT);
CREATE INDEX IF NOT EXISTS ix_market_makers_profile ON market_makers (profile_id);
CREATE TABLE IF NOT EXISTS determinations (
  id BIGSERIAL PRIMARY KEY, market_id BIGINT NOT NULL REFERENCES markets(id),
  outcome TEXT NOT NULL CHECK (outcome IN ('yes','no','void')),
  observed_value TEXT NOT NULL, source_url TEXT NOT NULL, evidence_copy TEXT NOT NULL,
  proposer_id BIGINT NOT NULL,
  provider_mismatch INTEGER NOT NULL DEFAULT 0 CHECK (provider_mismatch IN (0,1)),
  approver_id BIGINT, status TEXT NOT NULL DEFAULT 'proposed',
  proposed_at DOUBLE PRECISION NOT NULL, approved_at DOUBLE PRECISION,
  dispute_until DOUBLE PRECISION,
  raw_payload_id BIGINT, evidence_sha256 TEXT, evidence_artifact_path TEXT,
  retrieved_at DOUBLE PRECISION, cross_check_status TEXT NOT NULL DEFAULT 'unverified',
  secondary_source TEXT, secondary_value TEXT, checklist_json TEXT,
  void_scope TEXT NOT NULL DEFAULT 'market' CHECK (void_scope IN ('market','event')));
CREATE INDEX IF NOT EXISTS ix_determination_market ON determinations (market_id, id);
CREATE TABLE IF NOT EXISTS disputes (
  id BIGSERIAL PRIMARY KEY, market_id BIGINT NOT NULL REFERENCES markets(id),
  determination_id BIGINT NOT NULL REFERENCES determinations(id),
  user_id BIGINT NOT NULL REFERENCES users(id), reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open', created DOUBLE PRECISION NOT NULL,
  resolved_by BIGINT, resolved_at DOUBLE PRECISION);
CREATE UNIQUE INDEX IF NOT EXISTS ix_one_open_dispute_per_user
  ON disputes (determination_id, user_id) WHERE status='open';
CREATE TABLE IF NOT EXISTS market_clarifications (
  id BIGSERIAL PRIMARY KEY, market_id BIGINT NOT NULL REFERENCES markets(id),
  author_id BIGINT NOT NULL, text TEXT NOT NULL,
  text_rw TEXT, text_en TEXT, text_fr TEXT, created DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS translation_reviews (
  locale TEXT NOT NULL CHECK (locale IN ('rw','en','fr')),
  content_key TEXT NOT NULL, reviewed INTEGER NOT NULL CHECK (reviewed IN (0,1)),
  updated DOUBLE PRECISION NOT NULL, PRIMARY KEY (locale, content_key));
CREATE TABLE IF NOT EXISTS market_audit (
  id BIGSERIAL PRIMARY KEY, market_id BIGINT NOT NULL, actor_id BIGINT,
  action TEXT NOT NULL, from_status TEXT, to_status TEXT, details TEXT NOT NULL,
  created DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS ix_market_audit ON market_audit (market_id, id);
CREATE OR REPLACE FUNCTION isoko_reject_audit_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit is append-only';
END;
$$ LANGUAGE plpgsql;
DROP TRIGGER IF EXISTS market_audit_no_update ON market_audit;
CREATE TRIGGER market_audit_no_update BEFORE UPDATE ON market_audit
  FOR EACH ROW EXECUTE FUNCTION isoko_reject_audit_mutation();
DROP TRIGGER IF EXISTS market_audit_no_delete ON market_audit;
CREATE TRIGGER market_audit_no_delete BEFORE DELETE ON market_audit
  FOR EACH ROW EXECUTE FUNCTION isoko_reject_audit_mutation();
CREATE TABLE IF NOT EXISTS settlement_adjustments (
  id BIGSERIAL PRIMARY KEY, market_id BIGINT NOT NULL, user_id BIGINT NOT NULL,
  amount BIGINT NOT NULL CHECK (amount != 0), reason TEXT NOT NULL,
  proposer_id BIGINT NOT NULL, approver_id BIGINT,
  status TEXT NOT NULL DEFAULT 'proposed', created DOUBLE PRECISION NOT NULL,
  approved_at DOUBLE PRECISION);
CREATE TABLE IF NOT EXISTS admin_audit (
  id BIGSERIAL PRIMARY KEY,
  actor_id BIGINT,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id BIGINT,
  details TEXT NOT NULL,
  created DOUBLE PRECISION NOT NULL,
  reason TEXT,
  outcome TEXT NOT NULL DEFAULT 'success',
  before_json TEXT,
  after_json TEXT,
  request_id TEXT
);
CREATE INDEX IF NOT EXISTS ix_admin_audit ON admin_audit (created, id);
DROP TRIGGER IF EXISTS admin_audit_no_update ON admin_audit;
CREATE TRIGGER admin_audit_no_update BEFORE UPDATE ON admin_audit
  FOR EACH ROW EXECUTE FUNCTION isoko_reject_audit_mutation();
DROP TRIGGER IF EXISTS admin_audit_no_delete ON admin_audit;
CREATE TRIGGER admin_audit_no_delete BEFORE DELETE ON admin_audit
  FOR EACH ROW EXECUTE FUNCTION isoko_reject_audit_mutation();
CREATE TABLE IF NOT EXISTS risk_limits (
  user_id BIGINT NOT NULL, market_id BIGINT NOT NULL,
  position_limit INTEGER NOT NULL CHECK (position_limit > 0),
  reason TEXT NOT NULL, actor_id BIGINT NOT NULL, created DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (user_id, market_id));
CREATE TABLE IF NOT EXISTS connectors (
  id BIGSERIAL PRIMARY KEY, type TEXT NOT NULL, name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  config_encrypted TEXT NOT NULL, last_run_at DOUBLE PRECISION, last_error TEXT,
  next_run_at DOUBLE PRECISION NOT NULL DEFAULT 0,
  created DOUBLE PRECISION NOT NULL, updated DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS connector_runs (
  id BIGSERIAL PRIMARY KEY, connector_id BIGINT NOT NULL REFERENCES connectors(id),
  status TEXT NOT NULL, started_at DOUBLE PRECISION NOT NULL,
  completed_at DOUBLE PRECISION, last_error TEXT, result TEXT);
CREATE INDEX IF NOT EXISTS ix_connector_runs ON connector_runs (connector_id, id);
CREATE TABLE IF NOT EXISTS connector_proposals (
  id BIGSERIAL PRIMARY KEY, connector_id BIGINT NOT NULL REFERENCES connectors(id),
  market_id BIGINT NOT NULL REFERENCES markets(id),
  proposed_outcome TEXT NOT NULL CHECK (proposed_outcome IN ('yes','no')),
  observed_value TEXT NOT NULL, raw_response TEXT NOT NULL, source_url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'proposed', created DOUBLE PRECISION NOT NULL,
  raw_payload_id BIGINT, promoted_determination_id BIGINT);
CREATE INDEX IF NOT EXISTS ix_connector_proposals ON connector_proposals (created, id);
CREATE TABLE IF NOT EXISTS webhooks (
  id BIGSERIAL PRIMARY KEY, url TEXT NOT NULL, secret_encrypted TEXT NOT NULL,
  event_types TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  created DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id BIGSERIAL PRIMARY KEY, webhook_id BIGINT NOT NULL REFERENCES webhooks(id),
  event TEXT NOT NULL, payload TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0, response_code INTEGER, last_error TEXT,
  created DOUBLE PRECISION NOT NULL, next_attempt_at DOUBLE PRECISION NOT NULL,
  completed_at DOUBLE PRECISION);
CREATE INDEX IF NOT EXISTS ix_webhook_deliveries ON webhook_deliveries (status, next_attempt_at);
CREATE TABLE IF NOT EXISTS api_keys (
  id BIGSERIAL PRIMARY KEY, name TEXT NOT NULL, key_hash TEXT UNIQUE NOT NULL,
  prefix TEXT NOT NULL, scopes TEXT NOT NULL, rate_limit INTEGER NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  created DOUBLE PRECISION NOT NULL, last_used_at DOUBLE PRECISION);
CREATE TABLE IF NOT EXISTS api_key_usage (
  key_id BIGINT NOT NULL, minute BIGINT NOT NULL, count INTEGER NOT NULL,
  PRIMARY KEY (key_id, minute));
CREATE TABLE IF NOT EXISTS suggestions (
  id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL REFERENCES users(id),
  question TEXT NOT NULL, description TEXT NOT NULL, category TEXT NOT NULL,
  determination_criteria TEXT NOT NULL, resolution_source TEXT NOT NULL DEFAULT '',
  target_close_at DOUBLE PRECISION,
  status TEXT NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted','under_review','needs_clarification','approved','rejected','published','withdrawn')),
  admin_note TEXT, clarification_response TEXT, published_market_id BIGINT,
  created DOUBLE PRECISION NOT NULL, updated DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS ix_suggestions_status ON suggestions (status, id);
CREATE TABLE IF NOT EXISTS suggestion_interests (
  suggestion_id BIGINT NOT NULL REFERENCES suggestions(id),
  user_id BIGINT NOT NULL REFERENCES users(id),
  created DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (suggestion_id, user_id));
CREATE TABLE IF NOT EXISTS suggestion_history (
  id BIGSERIAL PRIMARY KEY, suggestion_id BIGINT NOT NULL REFERENCES suggestions(id),
  actor_id BIGINT, from_status TEXT, to_status TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '', created DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS ix_suggestion_history ON suggestion_history (suggestion_id, id);
CREATE TABLE IF NOT EXISTS suggestion_notes (
  id BIGSERIAL PRIMARY KEY, suggestion_id BIGINT NOT NULL REFERENCES suggestions(id),
  author_id BIGINT NOT NULL, body TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'internal' CHECK (visibility IN ('internal','public')),
  created DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS ix_suggestion_notes ON suggestion_notes (suggestion_id, id);
CREATE TABLE IF NOT EXISTS price_alerts (
  id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL REFERENCES users(id),
  market_id BIGINT NOT NULL REFERENCES markets(id),
  side TEXT NOT NULL CHECK (side IN ('yes','no')),
  direction TEXT NOT NULL CHECK (direction IN ('above','below')),
  target_probability INTEGER NOT NULL CHECK (target_probability BETWEEN 1 AND 99),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','triggered')),
  triggered_at DOUBLE PRECISION, triggered_price INTEGER,
  push_enabled INTEGER NOT NULL DEFAULT 0 CHECK (push_enabled IN (0,1)),
  created DOUBLE PRECISION NOT NULL, updated DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS ix_price_alerts_user ON price_alerts (user_id, status, id);
CREATE INDEX IF NOT EXISTS ix_price_alerts_market ON price_alerts (market_id, status);
CREATE TABLE IF NOT EXISTS watchlist (
  user_id BIGINT NOT NULL REFERENCES users(id),
  market_id BIGINT NOT NULL REFERENCES markets(id),
  created DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (user_id, market_id));
CREATE TABLE IF NOT EXISTS data_sources (
  id BIGSERIAL PRIMARY KEY, source_key TEXT NOT NULL, name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0, archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0,1)),
  archived_at DOUBLE PRECISION, config_encrypted TEXT NOT NULL,
  health TEXT NOT NULL DEFAULT 'unknown', last_success DOUBLE PRECISION,
  last_error TEXT, requests_used_today INTEGER NOT NULL DEFAULT 0,
  request_day TEXT, request_limit INTEGER NOT NULL DEFAULT 3000,
  logo_url TEXT,
  created DOUBLE PRECISION NOT NULL, updated DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS ix_data_sources_archived ON data_sources (archived, enabled);
CREATE UNIQUE INDEX IF NOT EXISTS ux_data_sources_source_key ON data_sources (source_key);
CREATE TABLE IF NOT EXISTS sync_jobs (
  id BIGSERIAL PRIMARY KEY, source_id BIGINT NOT NULL REFERENCES data_sources(id),
  job_type TEXT NOT NULL, schedule_seconds INTEGER NOT NULL,
  next_run DOUBLE PRECISION NOT NULL, lease_owner TEXT,
  lease_expiry DOUBLE PRECISION, backoff_until DOUBLE PRECISION);
CREATE INDEX IF NOT EXISTS ix_sync_jobs_schedule ON sync_jobs (source_id, job_type, next_run);
CREATE TABLE IF NOT EXISTS sync_runs (
  id BIGSERIAL PRIMARY KEY, source_id BIGINT NOT NULL REFERENCES data_sources(id),
  job_type TEXT NOT NULL, started DOUBLE PRECISION NOT NULL,
  ended DOUBLE PRECISION, outcome TEXT, http_status INTEGER,
  requests_used INTEGER NOT NULL DEFAULT 0, records_changed INTEGER NOT NULL DEFAULT 0,
  error TEXT);
CREATE TABLE IF NOT EXISTS raw_payloads (
  id BIGSERIAL PRIMARY KEY, run_id BIGINT REFERENCES sync_runs(id),
  url TEXT NOT NULL, hash TEXT NOT NULL, sha256 TEXT,
  body TEXT NOT NULL, fetched DOUBLE PRECISION NOT NULL,
  artifact_path TEXT, http_status INTEGER, content_type TEXT, http_meta_json TEXT);
CREATE TABLE IF NOT EXISTS teams (
  id BIGSERIAL PRIMARY KEY, sport TEXT NOT NULL, league TEXT NOT NULL,
  name TEXT NOT NULL, abbreviation TEXT, provider_ref TEXT,
  updated DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS games (
  id BIGSERIAL PRIMARY KEY, sport TEXT NOT NULL, league TEXT NOT NULL,
  provider_ref TEXT, home_team_id BIGINT, away_team_id BIGINT,
  status TEXT, start_time DOUBLE PRECISION, home_score TEXT, away_score TEXT,
  updated DOUBLE PRECISION NOT NULL, provider_id TEXT, status_text TEXT,
  venue TEXT, periods_json TEXT, box_score_json TEXT,
  last_updated DOUBLE PRECISION, freshness TEXT,
  home_team_name TEXT, away_team_name TEXT, live_minute TEXT,
  season TEXT, matchweek INTEGER, postponed_from DOUBLE PRECISION,
  regulation_only INTEGER NOT NULL DEFAULT 1,
  source_key TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS ix_games_unique_provider_ref
  ON games (sport, league, provider_ref)
  WHERE provider_ref IS NOT NULL AND provider_ref != '';
CREATE INDEX IF NOT EXISTS ix_games_source_key ON games (source_key, status, id);
CREATE TABLE IF NOT EXISTS market_templates (
  template_key TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  event_kind TEXT NOT NULL,
  outcome_mode TEXT NOT NULL,
  resolution_source TEXT NOT NULL,
  title_pattern TEXT NOT NULL,
  rules_pattern TEXT NOT NULL,
  required_inputs_json TEXT NOT NULL DEFAULT '[]',
  default_open_offset_seconds INTEGER NOT NULL DEFAULT 0,
  default_close_offset_seconds INTEGER NOT NULL DEFAULT 0,
  default_real_money_eligible INTEGER NOT NULL DEFAULT 0,
  enabled INTEGER NOT NULL DEFAULT 1,
  description TEXT NOT NULL DEFAULT '',
  updated DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS standings (
  id BIGSERIAL PRIMARY KEY, sport TEXT NOT NULL, league TEXT NOT NULL,
  payload TEXT NOT NULL, updated DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS external_ids (
  source TEXT NOT NULL, entity_type TEXT NOT NULL,
  provider_id TEXT NOT NULL, entity_id BIGINT NOT NULL,
  PRIMARY KEY (source, entity_type, provider_id));
CREATE TABLE IF NOT EXISTS observations (
  id BIGSERIAL PRIMARY KEY, series_code TEXT NOT NULL, period TEXT,
  value TEXT, unit TEXT, published DOUBLE PRECISION,
  source TEXT NOT NULL, updated DOUBLE PRECISION NOT NULL,
  release_type TEXT NOT NULL DEFAULT 'first_published',
  raw_payload_id BIGINT, source_url TEXT, retrieved_at DOUBLE PRECISION);
CREATE UNIQUE INDEX IF NOT EXISTS ix_observations_unique_vintage
  ON observations (source, series_code, period, release_type);
CREATE TABLE IF NOT EXISTS market_links (
  id BIGSERIAL PRIMARY KEY, market_id BIGINT NOT NULL,
  entity_type TEXT NOT NULL, entity_id BIGINT, outcome TEXT,
  comparison TEXT, series_code TEXT, threshold_value DOUBLE PRECISION,
  upper_threshold_value DOUBLE PRECISION,
  unit TEXT, period TEXT, release_type TEXT NOT NULL DEFAULT 'first_published');
CREATE UNIQUE INDEX IF NOT EXISTS ux_market_links_game_outcome
  ON market_links (entity_type, entity_id, COALESCE(outcome, ''))
  WHERE entity_type='game' AND entity_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL,
  endpoint TEXT NOT NULL UNIQUE, p256dh TEXT NOT NULL, auth TEXT NOT NULL,
  locale TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('rw','en','fr')),
  expires DOUBLE PRECISION, active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  created DOUBLE PRECISION NOT NULL, updated DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS ix_push_subscriptions_user
  ON push_subscriptions (user_id, active, id);
CREATE TABLE IF NOT EXISTS push_outbox (
  event_id TEXT PRIMARY KEY, user_id BIGINT NOT NULL,
  event_type TEXT NOT NULL, entity_id TEXT NOT NULL,
  created DOUBLE PRECISION NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','processing','sent','failed')),
  attempts INTEGER NOT NULL DEFAULT 0, next_attempt DOUBLE PRECISION NOT NULL DEFAULT 0,
  lease_until DOUBLE PRECISION, last_error TEXT);
CREATE INDEX IF NOT EXISTS ix_push_outbox_due
  ON push_outbox (status, next_attempt, created);
CREATE TABLE IF NOT EXISTS push_deliveries (
  id BIGSERIAL PRIMARY KEY, event_id TEXT NOT NULL,
  subscription_id BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','sent','invalid','failed')),
  attempts INTEGER NOT NULL DEFAULT 0, next_attempt DOUBLE PRECISION NOT NULL DEFAULT 0,
  sent_at DOUBLE PRECISION, last_error TEXT,
  UNIQUE (event_id, subscription_id));
CREATE INDEX IF NOT EXISTS ix_push_deliveries_due
  ON push_deliveries (event_id, status, next_attempt);
CREATE TABLE IF NOT EXISTS social_posts (
  id BIGSERIAL PRIMARY KEY,
  target_type TEXT NOT NULL DEFAULT 'market' CHECK (target_type IN ('market','event','nba_game','global','cluster')),
  target_id TEXT NOT NULL, parent_id BIGINT REFERENCES social_posts(id),
  author_id BIGINT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL DEFAULT '', gif_url TEXT, gif_title TEXT, position_json TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','hidden')),
  hidden_reason TEXT, hidden_by BIGINT, hidden_at DOUBLE PRECISION,
  created DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS ix_social_posts_target ON social_posts (target_type, target_id, status, created);
CREATE INDEX IF NOT EXISTS ix_social_posts_parent ON social_posts (parent_id, status, created);
CREATE INDEX IF NOT EXISTS ix_social_posts_author ON social_posts (author_id, status, created);
CREATE TABLE IF NOT EXISTS social_likes (
  post_id BIGINT NOT NULL REFERENCES social_posts(id),
  user_id BIGINT NOT NULL REFERENCES users(id),
  created DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (post_id, user_id));
CREATE TABLE IF NOT EXISTS social_saves (
  post_id BIGINT NOT NULL REFERENCES social_posts(id),
  user_id BIGINT NOT NULL REFERENCES users(id),
  created DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (post_id, user_id));
CREATE TABLE IF NOT EXISTS social_blocks (
  blocker_id BIGINT NOT NULL REFERENCES users(id),
  blocked_user_id BIGINT NOT NULL REFERENCES users(id),
  created DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (blocker_id, blocked_user_id));
CREATE TABLE IF NOT EXISTS social_follows (
  follower_id BIGINT NOT NULL REFERENCES users(id),
  followed_user_id BIGINT NOT NULL REFERENCES users(id),
  created DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (follower_id, followed_user_id));
CREATE TABLE IF NOT EXISTS social_reports (
  id BIGSERIAL PRIMARY KEY, post_id BIGINT REFERENCES social_posts(id),
  target_type TEXT NOT NULL DEFAULT 'post' CHECK (target_type IN ('post','cluster')),
  cluster_id BIGINT REFERENCES story_clusters(id),
  reporter_id BIGINT NOT NULL REFERENCES users(id),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','resolved','dismissed')),
  resolved_by BIGINT, resolved_at DOUBLE PRECISION, note TEXT,
  created DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS ix_social_reports_status ON social_reports (status, created);
CREATE INDEX IF NOT EXISTS ix_social_reports_cluster ON social_reports (cluster_id, status, created);
CREATE TABLE IF NOT EXISTS social_story_likes (
  cluster_id BIGINT NOT NULL REFERENCES story_clusters(id),
  user_id BIGINT NOT NULL REFERENCES users(id),
  created DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (cluster_id, user_id));
CREATE INDEX IF NOT EXISTS ix_social_story_likes_user ON social_story_likes (user_id, created DESC);
CREATE TABLE IF NOT EXISTS social_story_saves (
  cluster_id BIGINT NOT NULL REFERENCES story_clusters(id),
  user_id BIGINT NOT NULL REFERENCES users(id),
  created DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (cluster_id, user_id));
CREATE INDEX IF NOT EXISTS ix_social_story_saves_user ON social_story_saves (user_id, created DESC);
CREATE TABLE IF NOT EXISTS social_chat_messages (
  id BIGSERIAL PRIMARY KEY,
  scope_type TEXT NOT NULL DEFAULT 'global' CHECK (scope_type IN ('market','event','nba_game','global')),
  scope_id TEXT NOT NULL, author_id BIGINT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL DEFAULT '', gif_url TEXT, gif_title TEXT, position_json TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','hidden')),
  created DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS ix_social_chat_scope ON social_chat_messages (scope_type, scope_id, status, id);
CREATE TABLE IF NOT EXISTS support_messages (
  id BIGSERIAL PRIMARY KEY, user_id BIGINT NOT NULL REFERENCES users(id),
  topic TEXT NOT NULL DEFAULT 'general', subject TEXT NOT NULL, body TEXT NOT NULL,
  locale TEXT NOT NULL DEFAULT 'en' CHECK (locale IN ('en','fr','rw')),
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','resolved')),
  admin_note TEXT NOT NULL DEFAULT '', resolved_by BIGINT, resolved_at DOUBLE PRECISION,
  created DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS ix_support_status ON support_messages (status, created);
CREATE TABLE IF NOT EXISTS social_chat_rooms (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'Sports',
  description TEXT NOT NULL DEFAULT '',
  scope_type TEXT NOT NULL DEFAULT 'global' CHECK (scope_type IN ('market','event','nba_game','global')),
  scope_id TEXT NOT NULL, created_by BIGINT, created DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS ix_social_rooms_cat ON social_chat_rooms (category, created);
CREATE TABLE IF NOT EXISTS social_chat_members (
  room_id TEXT NOT NULL REFERENCES social_chat_rooms(id),
  user_id BIGINT NOT NULL REFERENCES users(id),
  joined_at DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (room_id, user_id));
CREATE TABLE IF NOT EXISTS social_profile_settings (
  user_id BIGINT PRIMARY KEY REFERENCES users(id),
  bio TEXT NOT NULL DEFAULT '', leaderboard_opt_in INTEGER NOT NULL DEFAULT 0,
  updated DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS worker_leases (
  job_name TEXT PRIMARY KEY, lease_owner TEXT NOT NULL,
  lease_expiry DOUBLE PRECISION NOT NULL, updated DOUBLE PRECISION NOT NULL);
CREATE TABLE IF NOT EXISTS source_automation_gates (
  source_key TEXT PRIMARY KEY, auto_propose_enabled INTEGER NOT NULL DEFAULT 0,
  manual_confirmations_count INTEGER NOT NULL DEFAULT 0,
  required_confirmations INTEGER NOT NULL DEFAULT 6,
  shadow_parity_days INTEGER NOT NULL DEFAULT 0,
  always_manual INTEGER NOT NULL DEFAULT 0,
  consecutive_errors INTEGER NOT NULL DEFAULT 0,
  last_error TEXT, updated DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS ix_users_created_id ON users (created DESC, id DESC);
CREATE INDEX IF NOT EXISTS ix_users_kyc_status ON users (kyc_status, id);
CREATE INDEX IF NOT EXISTS ix_markets_status_closes ON markets (status, closes_at, id);
CREATE INDEX IF NOT EXISTS ix_markets_category_status ON markets (category, status, id);
CREATE INDEX IF NOT EXISTS ix_orders_created_id ON orders (created DESC, id DESC);
CREATE INDEX IF NOT EXISTS ix_orders_status_id ON orders (status, id DESC);
CREATE INDEX IF NOT EXISTS ix_trades_market ON trades (market_id, id);
CREATE INDEX IF NOT EXISTS ix_trades_market_id ON trades (market_id, id DESC);
CREATE INDEX IF NOT EXISTS ix_trades_created_id ON trades (created DESC, id DESC);
CREATE INDEX IF NOT EXISTS ix_ledger_user_id ON ledger (user_id, id DESC);
CREATE INDEX IF NOT EXISTS ix_ledger_account_id ON ledger (account, id DESC);
CREATE INDEX IF NOT EXISTS ix_ledger_created_id ON ledger (created DESC, id DESC);
CREATE INDEX IF NOT EXISTS ix_ledger_kind_id ON ledger (kind, id DESC);
CREATE INDEX IF NOT EXISTS ix_ledger_ref ON ledger (ref);
CREATE INDEX IF NOT EXISTS ix_payments_status_created ON payments (status, created DESC, id DESC);
CREATE INDEX IF NOT EXISTS ix_payments_user_id ON payments (user_id, id DESC);
CREATE INDEX IF NOT EXISTS ix_settlement_adjustments_status ON settlement_adjustments (status, id DESC);
CREATE INDEX IF NOT EXISTS ix_determinations_status_proposed ON determinations (status, proposed_at, id);
CREATE INDEX IF NOT EXISTS ix_disputes_status_created ON disputes (status, created DESC, id DESC);
CREATE INDEX IF NOT EXISTS ix_admin_audit_target ON admin_audit (target_type, target_id, id DESC);
CREATE INDEX IF NOT EXISTS ix_admin_audit_actor ON admin_audit (actor_id, id DESC);
CREATE INDEX IF NOT EXISTS ix_admin_audit_action ON admin_audit (action, id DESC);
CREATE INDEX IF NOT EXISTS ix_market_audit_created_id ON market_audit (created DESC, id DESC);
CREATE INDEX IF NOT EXISTS ix_market_audit_actor ON market_audit (actor_id, id DESC);
CREATE INDEX IF NOT EXISTS ix_sync_runs_source_id ON sync_runs (source_id, id DESC);
CREATE INDEX IF NOT EXISTS ix_webhook_deliveries_webhook_id ON webhook_deliveries (webhook_id, id DESC);
CREATE INDEX IF NOT EXISTS ix_observations_source_id ON observations (source, id DESC);
CREATE INDEX IF NOT EXISTS ix_observations_series_id ON observations (series_code, id DESC);
CREATE INDEX IF NOT EXISTS ix_raw_payloads_fetched_id ON raw_payloads (fetched DESC, id DESC);
CREATE INDEX IF NOT EXISTS ix_push_deliveries_status ON push_deliveries (status, id DESC);
CREATE TABLE IF NOT EXISTS notification_reads (
  user_id INTEGER NOT NULL,
  notification_id TEXT NOT NULL,
  read_at DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (user_id, notification_id));
CREATE INDEX IF NOT EXISTS ix_notification_reads_user ON notification_reads (user_id);
CREATE TABLE IF NOT EXISTS entities (
  id BIGSERIAL PRIMARY KEY,
  entity_type TEXT NOT NULL CHECK (entity_type IN ('team','league','company','institution','person','place','festival','metric')),
  slug TEXT UNIQUE NOT NULL,
  name_en TEXT NOT NULL,
  name_fr TEXT NOT NULL DEFAULT '',
  name_rw TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  logo_url TEXT,
  external_ref TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','hidden','archived')),
  created_at DOUBLE PRECISION NOT NULL,
  updated_at DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS ix_entities_type_cat ON entities (entity_type, category, status);
CREATE TABLE IF NOT EXISTS entity_aliases (
  entity_id BIGINT NOT NULL REFERENCES entities(id),
  alias TEXT NOT NULL,
  locale TEXT NOT NULL DEFAULT 'any',
  PRIMARY KEY (entity_id, alias, locale));
CREATE INDEX IF NOT EXISTS ix_entity_aliases_alias ON entity_aliases (alias);
CREATE TABLE IF NOT EXISTS world_events (
  id BIGSERIAL PRIMARY KEY,
  category TEXT NOT NULL,
  title_en TEXT NOT NULL,
  title_fr TEXT NOT NULL DEFAULT '',
  title_rw TEXT NOT NULL DEFAULT '',
  summary_en TEXT NOT NULL DEFAULT '',
  summary_fr TEXT NOT NULL DEFAULT '',
  summary_rw TEXT NOT NULL DEFAULT '',
  external_ref TEXT,
  starts_at DOUBLE PRECISION,
  ends_at DOUBLE PRECISION,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','cancelled','archived')),
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at DOUBLE PRECISION NOT NULL,
  updated_at DOUBLE PRECISION NOT NULL);
ALTER TABLE events ADD COLUMN IF NOT EXISTS world_event_id BIGINT REFERENCES world_events(id);
ALTER TABLE markets ADD COLUMN IF NOT EXISTS world_event_id BIGINT REFERENCES world_events(id);
CREATE TABLE IF NOT EXISTS story_clusters (
  id BIGSERIAL PRIMARY KEY,
  world_event_id BIGINT REFERENCES world_events(id),
  category TEXT NOT NULL,
  title_en TEXT NOT NULL,
  title_fr TEXT NOT NULL DEFAULT '',
  title_rw TEXT NOT NULL DEFAULT '',
  summary_en TEXT NOT NULL DEFAULT '',
  summary_fr TEXT NOT NULL DEFAULT '',
  summary_rw TEXT NOT NULL DEFAULT '',
  summary_origin TEXT NOT NULL DEFAULT 'editorial' CHECK (summary_origin IN ('editorial','ai_assisted')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','in_review','conflict','published','retracted','rejected')),
  lead_source_id BIGINT REFERENCES data_sources(id),
  source_count INTEGER NOT NULL DEFAULT 1,
  merged_into_cluster_id BIGINT REFERENCES story_clusters(id),
  first_seen_at DOUBLE PRECISION NOT NULL,
  last_updated_at DOUBLE PRECISION NOT NULL,
  published_at DOUBLE PRECISION,
  reviewed_by BIGINT REFERENCES users(id),
  reviewed_at DOUBLE PRECISION,
  category_lock INTEGER NOT NULL DEFAULT 0 CHECK (category_lock IN (0,1)));
CREATE INDEX IF NOT EXISTS ix_story_clusters_status_upd ON story_clusters (status, last_updated_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS ix_story_clusters_cat ON story_clusters (category, status, published_at DESC);
CREATE TABLE IF NOT EXISTS content_items (
  id BIGSERIAL PRIMARY KEY,
  item_type TEXT NOT NULL CHECK (item_type IN ('article','official_data','youtube_video','x_post')),
  data_source_id BIGINT REFERENCES data_sources(id),
  raw_payload_id BIGINT REFERENCES raw_payloads(id),
  canonical_url TEXT UNIQUE NOT NULL,
  external_id TEXT,
  content_hash TEXT NOT NULL,
  title TEXT NOT NULL,
  excerpt TEXT NOT NULL DEFAULT '',
  language TEXT NOT NULL DEFAULT 'en',
  publisher_name TEXT NOT NULL DEFAULT '',
  attribution_text TEXT NOT NULL DEFAULT '',
  author TEXT NOT NULL DEFAULT '',
  channel_id TEXT,
  duration_seconds INTEGER,
  thumbnail_url TEXT,
  embeddable INTEGER NOT NULL DEFAULT 1 CHECK (embeddable IN (0,1)),
  published_at DOUBLE PRECISION NOT NULL,
  fetched_at DOUBLE PRECISION NOT NULL,
  cluster_id BIGINT REFERENCES story_clusters(id),
  cluster_lock INTEGER NOT NULL DEFAULT 0 CHECK (cluster_lock IN (0,1)),
  ai_confidence DOUBLE PRECISION,
  deleted_upstream INTEGER NOT NULL DEFAULT 0 CHECK (deleted_upstream IN (0,1)),
  withdrawn INTEGER NOT NULL DEFAULT 0 CHECK (withdrawn IN (0,1)),
  withdrawn_at DOUBLE PRECISION,
  is_test_data INTEGER NOT NULL DEFAULT 0 CHECK (is_test_data IN (0,1)),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','in_review','conflict','published','retracted','rejected')));
CREATE INDEX IF NOT EXISTS ix_content_items_cluster ON content_items (cluster_id, published_at DESC);
CREATE INDEX IF NOT EXISTS ix_content_items_hash ON content_items (content_hash);
CREATE INDEX IF NOT EXISTS ix_content_items_type_status ON content_items (item_type, status, published_at DESC);
CREATE INDEX IF NOT EXISTS ix_content_items_withdrawn ON content_items (withdrawn, cluster_id);
CREATE TABLE IF NOT EXISTS content_links (
  id BIGSERIAL PRIMARY KEY,
  source_type TEXT NOT NULL CHECK (source_type IN ('cluster','content_item','observation')),
  source_id BIGINT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('entity','world_event','market','event')),
  target_id BIGINT NOT NULL,
  link_kind TEXT NOT NULL DEFAULT 'about' CHECK (link_kind IN ('about','official_release','prediction_card')),
  confidence DOUBLE PRECISION NOT NULL DEFAULT 1.0,
  origin TEXT NOT NULL DEFAULT 'human' CHECK (origin IN ('rule','ai_suggested','human')),
  approved_by BIGINT REFERENCES users(id),
  approved_at DOUBLE PRECISION,
  status TEXT NOT NULL DEFAULT 'suggested' CHECK (status IN ('suggested','approved','rejected')),
  created_at DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS ix_content_links_source ON content_links (source_type, source_id, status);
CREATE INDEX IF NOT EXISTS ix_content_links_target ON content_links (target_type, target_id, status);
CREATE TABLE IF NOT EXISTS user_follows (
  user_id BIGINT NOT NULL REFERENCES users(id),
  target_type TEXT NOT NULL CHECK (target_type IN ('entity','category','world_event')),
  target_id TEXT NOT NULL,
  created_at DOUBLE PRECISION NOT NULL,
  PRIMARY KEY (user_id, target_type, target_id));
CREATE TABLE IF NOT EXISTS watch_queue_items (
  id BIGSERIAL PRIMARY KEY,
  content_item_id BIGINT NOT NULL REFERENCES content_items(id),
  batch_date TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','published','archived')),
  curated_by BIGINT REFERENCES users(id),
  created_at DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS ix_watch_queue_batch ON watch_queue_items (batch_date, status, position);
CREATE TABLE IF NOT EXISTS user_watch_progress (
  user_id BIGINT NOT NULL REFERENCES users(id),
  watch_queue_item_id BIGINT NOT NULL REFERENCES watch_queue_items(id),
  completed_at DOUBLE PRECISION NOT NULL,
  skipped INTEGER NOT NULL DEFAULT 0 CHECK (skipped IN (0,1)),
  PRIMARY KEY (user_id, watch_queue_item_id));
CREATE TABLE IF NOT EXISTS agent_jobs (
  id BIGSERIAL PRIMARY KEY,
  job_type TEXT NOT NULL CHECK (job_type IN ('collect','process','cluster','link_suggest','conflict_check','x_sync_deletes')),
  payload_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','running','completed','failed','cancelled')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  run_after DOUBLE PRECISION NOT NULL,
  error TEXT,
  provider TEXT,
  model_version TEXT,
  created_at DOUBLE PRECISION NOT NULL,
  updated_at DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS ix_agent_jobs_status ON agent_jobs (status, run_after);
CREATE TABLE IF NOT EXISTS ai_usage_ledger (
  id BIGSERIAL PRIMARY KEY,
  service TEXT NOT NULL CHECK (service IN ('gemini','openai','anthropic','nvidia','openai_compatible','x_api')),
  model_or_endpoint TEXT NOT NULL,
  input_tokens_or_units INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_usd DOUBLE PRECISION NOT NULL DEFAULT 0.0,
  job_id BIGINT REFERENCES agent_jobs(id),
  created_at DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS ix_ai_usage_created ON ai_usage_ledger (service, created_at DESC);
CREATE TABLE IF NOT EXISTS content_revisions (
  id BIGSERIAL PRIMARY KEY,
  target_type TEXT NOT NULL,
  target_id BIGINT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('draft','edit','split','merge','approve','reject','retract','link','watch_curate')),
  actor_type TEXT NOT NULL DEFAULT 'human' CHECK (actor_type IN ('human','agent','system')),
  actor_id BIGINT,
  before_json TEXT,
  after_json TEXT,
  reason TEXT NOT NULL DEFAULT '',
  created_at DOUBLE PRECISION NOT NULL);
CREATE INDEX IF NOT EXISTS ix_content_revisions_target ON content_revisions (target_type, target_id, created_at DESC);
CREATE TABLE IF NOT EXISTS outbox_events (
  id BIGSERIAL PRIMARY KEY,
  event_id TEXT UNIQUE NOT NULL,
  event_type TEXT NOT NULL,
  aggregate_type TEXT NOT NULL,
  aggregate_id TEXT NOT NULL,
  payload_json TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','dispatched','failed')),
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 8,
  lease_owner TEXT,
  lease_until DOUBLE PRECISION,
  next_attempt_at DOUBLE PRECISION NOT NULL DEFAULT 0,
  last_error TEXT,
  created_at DOUBLE PRECISION NOT NULL,
  dispatched_at DOUBLE PRECISION);
CREATE INDEX IF NOT EXISTS ix_outbox_events_due ON outbox_events (status, next_attempt_at, lease_until);
CREATE INDEX IF NOT EXISTS ix_outbox_events_agg ON outbox_events (aggregate_type, aggregate_id, created_at DESC);
-- Stage 6 full-text & trigram search parity (tsvector GIN + pg_trgm)
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX IF NOT EXISTS ix_story_clusters_tsv ON story_clusters USING GIN (
  to_tsvector('simple', coalesce(title_en,'') || ' ' || coalesce(title_fr,'') || ' ' || coalesce(title_rw,'') || ' ' || coalesce(summary_en,'') || ' ' || coalesce(summary_fr,'') || ' ' || coalesce(summary_rw,'') || ' ' || coalesce(category,''))
);
CREATE INDEX IF NOT EXISTS ix_story_clusters_title_trgm ON story_clusters USING GIN (lower(coalesce(title_en,'')) gin_trgm_ops);
CREATE INDEX IF NOT EXISTS ix_content_items_tsv ON content_items USING GIN (
  to_tsvector('simple', coalesce(title,'') || ' ' || coalesce(excerpt,'') || ' ' || coalesce(publisher_name,'') || ' ' || coalesce(attribution_text,''))
);
CREATE INDEX IF NOT EXISTS ix_entities_tsv ON entities USING GIN (
  to_tsvector('simple', coalesce(name_en,'') || ' ' || coalesce(name_fr,'') || ' ' || coalesce(name_rw,'') || ' ' || coalesce(slug,'') || ' ' || coalesce(category,''))
);
CREATE INDEX IF NOT EXISTS ix_entities_name_trgm ON entities USING GIN (lower(coalesce(name_en,'')) gin_trgm_ops);
"""

_PLACEHOLDER_RE = re.compile(r"\?(?=(?:[^']*'[^']*')*[^']*$)")


def translate_placeholders(sql: str) -> str:
    """Convert SQLite `?` placeholders (outside single-quoted literals) to `%s`."""
    return _PLACEHOLDER_RE.sub("%s", sql)


def dsn_from_env(env=None) -> str:
    """Build a PostgreSQL DSN from DATABASE_URL or discrete PG_* env vars."""
    src = env if env is not None else os.environ
    url = (src.get("DATABASE_URL") or "").strip()
    if url:
        return url
    host = (src.get("PG_HOST") or "").strip()
    if not host:
        return ""
    port = (src.get("PG_PORT") or "5432").strip()
    dbname = (src.get("PG_DB") or src.get("PG_DATABASE") or "isoko").strip()
    user = (src.get("PG_USER") or "isoko").strip()
    password = src.get("PG_PASSWORD") or ""
    if password:
        return f"postgresql://{user}:{password}@{host}:{port}/{dbname}"
    return f"postgresql://{user}@{host}:{port}/{dbname}"


def is_configured(env=None) -> bool:
    return bool(dsn_from_env(env))


def driver_name() -> str | None:
    return _DRIVER


def connect(dsn: str | None = None):
    target = dsn or dsn_from_env()
    if not target:
        raise RuntimeError("PostgreSQL is not configured (set DATABASE_URL or PG_HOST)")
    if _DRIVER == "psycopg":
        return psycopg.connect(target, row_factory=dict_row)
    if _DRIVER == "psycopg2":
        return psycopg2.connect(target, cursor_factory=psycopg2.extras.RealDictCursor)
    raise RuntimeError(
        "PostgreSQL driver is not installed. Install `psycopg[binary,pool]` or `psycopg2-binary`."
    )


def init_schema(con) -> None:
    with con.cursor() as cur:
        cur.execute(POSTGRES_SCHEMA)
    con.commit()


@contextmanager
def tx(con):
    """Transaction context manager with automatic commit/rollback."""
    try:
        yield con
        con.commit()
    except BaseException:
        con.rollback()
        raise


def health(dsn: str | None = None) -> dict:
    configured = is_configured() if dsn is None else bool(dsn)
    if not configured:
        return {"backend": "postgres", "configured": False, "ok": False, "driver": _DRIVER}
    if _DRIVER is None:
        return {"backend": "postgres", "configured": True, "ok": False, "driver": None}
    try:
        con = connect(dsn)
        try:
            with con.cursor() as cur:
                cur.execute("SELECT 1 AS ok")
                row = cur.fetchone()
            return {"backend": "postgres", "configured": True, "ok": bool(row), "driver": _DRIVER}
        finally:
            con.close()
    except Exception as exc:
        return {"backend": "postgres", "configured": True, "ok": False, "driver": _DRIVER, "error": str(exc)}
