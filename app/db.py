"""SQLite storage. All money is integer RWF. All writes go through `tx`."""
import json
import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at REAL NOT NULL);
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, phone TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
  pw_hash TEXT NOT NULL, is_admin INTEGER NOT NULL DEFAULT 0,
  admin_role TEXT NOT NULL DEFAULT 'owner',
  totp_secret TEXT, totp_enabled INTEGER NOT NULL DEFAULT 0 CHECK (totp_enabled IN (0,1)),
  kyc_status TEXT NOT NULL DEFAULT 'none', nid_hash TEXT UNIQUE, nid_last4 TEXT,
  balance INTEGER NOT NULL DEFAULT 0 CHECK (balance >= 0),
  deposit_limit INTEGER NOT NULL, excluded_until REAL NOT NULL DEFAULT 0,
  created REAL NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, expires REAL NOT NULL,
  admin_2fa_verified INTEGER NOT NULL DEFAULT 0,
  admin_2fa_verified_at REAL,
  created REAL, user_agent TEXT, ip TEXT);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY, category TEXT NOT NULL, title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  title_rw TEXT, title_en TEXT, title_fr TEXT,
  description_rw TEXT, description_en TEXT, description_fr TEXT,
  mutually_exclusive INTEGER NOT NULL DEFAULT 0
    CHECK (mutually_exclusive IN (0,1)), created REAL NOT NULL);
CREATE TABLE IF NOT EXISTS markets (
  id INTEGER PRIMARY KEY, event_id INTEGER, category TEXT NOT NULL, title TEXT NOT NULL,
  title_rw TEXT, title_en TEXT, title_fr TEXT,
  rules TEXT NOT NULL, source TEXT NOT NULL, closes_at REAL NOT NULL,
  rules_rw TEXT, rules_en TEXT, rules_fr TEXT,
  status TEXT NOT NULL DEFAULT 'open', outcome TEXT, evidence TEXT,
  created REAL NOT NULL, open_at REAL NOT NULL DEFAULT 0,
  expected_publication_at REAL, latest_determination_at REAL,
  delay_policy TEXT NOT NULL DEFAULT '', revision_policy TEXT NOT NULL DEFAULT '',
  cancellation_policy TEXT NOT NULL DEFAULT '', void_due INTEGER NOT NULL DEFAULT 0,
  contract_type TEXT NOT NULL DEFAULT 'moneyline',
  line REAL,
  game_id INTEGER,
  real_money_eligible INTEGER NOT NULL DEFAULT 0 CHECK (real_money_eligible IN (0,1)));
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, market_id INTEGER NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('yes','no')),
  price INTEGER NOT NULL CHECK (price BETWEEN 1 AND 99),
  qty INTEGER NOT NULL, remaining INTEGER NOT NULL CHECK (remaining >= 0),
  status TEXT NOT NULL DEFAULT 'open',
  time_in_force TEXT NOT NULL DEFAULT 'gtc',
  post_only INTEGER NOT NULL DEFAULT 0 CHECK (post_only IN (0,1)),
  created REAL NOT NULL);
CREATE INDEX IF NOT EXISTS ix_book ON orders (market_id, status, side, price);
CREATE INDEX IF NOT EXISTS ix_user_orders ON orders (user_id, status);
CREATE TABLE IF NOT EXISTS positions (
  user_id INTEGER NOT NULL, market_id INTEGER NOT NULL,
  yes INTEGER NOT NULL DEFAULT 0 CHECK (yes >= 0),
  no INTEGER NOT NULL DEFAULT 0 CHECK (no >= 0),
  yes_cost_total INTEGER,
  no_cost_total INTEGER,
  PRIMARY KEY (user_id, market_id));
CREATE TABLE IF NOT EXISTS trades (
  id INTEGER PRIMARY KEY, market_id INTEGER NOT NULL, yes_price INTEGER NOT NULL,
  qty INTEGER NOT NULL, taker_order INTEGER NOT NULL, maker_order INTEGER NOT NULL,
  created REAL NOT NULL);
CREATE INDEX IF NOT EXISTS ix_trades_market ON trades (market_id, id);
CREATE TABLE IF NOT EXISTS system_accounts (
  name TEXT PRIMARY KEY, balance INTEGER NOT NULL CHECK (balance >= 0));
CREATE TABLE IF NOT EXISTS ledger (
  id INTEGER PRIMARY KEY, user_id INTEGER, account TEXT NOT NULL,
  amount INTEGER NOT NULL, kind TEXT NOT NULL, ref TEXT, created REAL NOT NULL);
CREATE TRIGGER IF NOT EXISTS ledger_no_update BEFORE UPDATE ON ledger
  BEGIN SELECT RAISE(ABORT, 'ledger is append-only'); END;
CREATE TRIGGER IF NOT EXISTS ledger_no_delete BEFORE DELETE ON ledger
  BEGIN SELECT RAISE(ABORT, 'ledger is append-only'); END;
CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('deposit','withdrawal')),
  amount INTEGER NOT NULL CHECK (amount > 0), reference TEXT UNIQUE NOT NULL,
  rail TEXT NOT NULL DEFAULT 'momo', account_hint TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending', created REAL NOT NULL);
CREATE TABLE IF NOT EXISTS combos (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'placed',
  leg_count INTEGER NOT NULL CHECK (leg_count >= 2),
  total_cost INTEGER NOT NULL DEFAULT 0,
  total_fee INTEGER NOT NULL DEFAULT 0,
  created REAL NOT NULL);
CREATE TABLE IF NOT EXISTS combo_legs (
  id INTEGER PRIMARY KEY, combo_id INTEGER NOT NULL,
  order_id INTEGER NOT NULL, market_id INTEGER NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('yes','no')),
  price INTEGER NOT NULL, qty INTEGER NOT NULL,
  filled INTEGER NOT NULL DEFAULT 0,
  contract_type TEXT NOT NULL DEFAULT 'moneyline',
  FOREIGN KEY(combo_id) REFERENCES combos(id));
CREATE TABLE IF NOT EXISTS market_makers (
  market_id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL,
  fair_price INTEGER NOT NULL CHECK (fair_price BETWEEN 2 AND 98),
  spread INTEGER NOT NULL CHECK (spread BETWEEN 2 AND 98),
  size INTEGER NOT NULL CHECK (size BETWEEN 1 AND 10000),
  inventory_cap INTEGER NOT NULL CHECK (inventory_cap BETWEEN 1 AND 100000),
  max_loss INTEGER NOT NULL CHECK (max_loss BETWEEN 1 AND 100000000),
  loss_used INTEGER NOT NULL DEFAULT 0 CHECK (loss_used >= 0));
CREATE TABLE IF NOT EXISTS determinations (
  id INTEGER PRIMARY KEY, market_id INTEGER NOT NULL, outcome TEXT NOT NULL
    CHECK (outcome IN ('yes','no','void')), observed_value TEXT NOT NULL,
  source_url TEXT NOT NULL, evidence_copy TEXT NOT NULL, proposer_id INTEGER NOT NULL,
  provider_mismatch INTEGER NOT NULL DEFAULT 0 CHECK (provider_mismatch IN (0,1)),
  approver_id INTEGER, status TEXT NOT NULL DEFAULT 'proposed',
  proposed_at REAL NOT NULL, approved_at REAL, dispute_until REAL,
  raw_payload_id INTEGER, evidence_sha256 TEXT, evidence_artifact_path TEXT,
  retrieved_at REAL, cross_check_status TEXT NOT NULL DEFAULT 'unverified',
  secondary_source TEXT, secondary_value TEXT, checklist_json TEXT,
  void_scope TEXT NOT NULL DEFAULT 'market' CHECK (void_scope IN ('market','event')));
CREATE INDEX IF NOT EXISTS ix_determination_market ON determinations (market_id, id);
CREATE TABLE IF NOT EXISTS disputes (
  id INTEGER PRIMARY KEY, market_id INTEGER NOT NULL, determination_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open',
  created REAL NOT NULL, resolved_by INTEGER, resolved_at REAL);
CREATE UNIQUE INDEX IF NOT EXISTS ix_one_open_dispute_per_user
  ON disputes (determination_id, user_id) WHERE status='open';
CREATE TABLE IF NOT EXISTS market_clarifications (
  id INTEGER PRIMARY KEY, market_id INTEGER NOT NULL, author_id INTEGER NOT NULL,
  text TEXT NOT NULL, text_rw TEXT, text_en TEXT, text_fr TEXT, created REAL NOT NULL);
CREATE TABLE IF NOT EXISTS translation_reviews (
  locale TEXT NOT NULL CHECK (locale IN ('rw','en','fr')),
  content_key TEXT NOT NULL, reviewed INTEGER NOT NULL CHECK (reviewed IN (0,1)),
  updated REAL NOT NULL, PRIMARY KEY (locale, content_key));
CREATE TABLE IF NOT EXISTS market_audit (
  id INTEGER PRIMARY KEY, market_id INTEGER NOT NULL, actor_id INTEGER,
  action TEXT NOT NULL, from_status TEXT, to_status TEXT, details TEXT NOT NULL,
  created REAL NOT NULL);
CREATE INDEX IF NOT EXISTS ix_market_audit ON market_audit (market_id, id);
CREATE TRIGGER IF NOT EXISTS market_audit_no_update BEFORE UPDATE ON market_audit
  BEGIN SELECT RAISE(ABORT, 'market audit is append-only'); END;
CREATE TRIGGER IF NOT EXISTS market_audit_no_delete BEFORE DELETE ON market_audit
  BEGIN SELECT RAISE(ABORT, 'market audit is append-only'); END;
CREATE TABLE IF NOT EXISTS settlement_adjustments (
  id INTEGER PRIMARY KEY, market_id INTEGER NOT NULL, user_id INTEGER NOT NULL,
  amount INTEGER NOT NULL CHECK (amount != 0), reason TEXT NOT NULL,
  proposer_id INTEGER NOT NULL, approver_id INTEGER,
  status TEXT NOT NULL DEFAULT 'proposed', created REAL NOT NULL, approved_at REAL);
CREATE TABLE IF NOT EXISTS admin_audit (
  id INTEGER PRIMARY KEY, actor_id INTEGER, action TEXT NOT NULL,
  target_type TEXT NOT NULL, target_id INTEGER, details TEXT NOT NULL,
  created REAL NOT NULL,
  reason TEXT,
  outcome TEXT NOT NULL DEFAULT 'success',
  before_json TEXT,
  after_json TEXT,
  request_id TEXT);
CREATE INDEX IF NOT EXISTS ix_admin_audit ON admin_audit (created, id);
CREATE TRIGGER IF NOT EXISTS admin_audit_no_update BEFORE UPDATE ON admin_audit
  BEGIN SELECT RAISE(ABORT, 'admin audit is append-only'); END;
CREATE TRIGGER IF NOT EXISTS admin_audit_no_delete BEFORE DELETE ON admin_audit
  BEGIN SELECT RAISE(ABORT, 'admin audit is append-only'); END;
CREATE TABLE IF NOT EXISTS risk_limits (
  user_id INTEGER NOT NULL, market_id INTEGER NOT NULL,
  position_limit INTEGER NOT NULL CHECK (position_limit > 0),
  reason TEXT NOT NULL, actor_id INTEGER NOT NULL, created REAL NOT NULL,
  PRIMARY KEY (user_id, market_id));
CREATE TABLE IF NOT EXISTS connectors (
  id INTEGER PRIMARY KEY, type TEXT NOT NULL, name TEXT NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  config_encrypted TEXT NOT NULL, last_run_at REAL, last_error TEXT,
  next_run_at REAL NOT NULL DEFAULT 0, created REAL NOT NULL, updated REAL NOT NULL);
CREATE TABLE IF NOT EXISTS connector_runs (
  id INTEGER PRIMARY KEY, connector_id INTEGER NOT NULL, status TEXT NOT NULL,
  started_at REAL NOT NULL, completed_at REAL, last_error TEXT, result TEXT);
CREATE INDEX IF NOT EXISTS ix_connector_runs ON connector_runs (connector_id, id);
CREATE TABLE IF NOT EXISTS connector_proposals (
  id INTEGER PRIMARY KEY, connector_id INTEGER NOT NULL, market_id INTEGER NOT NULL,
  proposed_outcome TEXT NOT NULL CHECK (proposed_outcome IN ('yes','no')),
  observed_value TEXT NOT NULL, raw_response TEXT NOT NULL, source_url TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'proposed', created REAL NOT NULL,
  raw_payload_id INTEGER, promoted_determination_id INTEGER);
CREATE INDEX IF NOT EXISTS ix_connector_proposals ON connector_proposals (created, id);
CREATE TABLE IF NOT EXISTS webhooks (
  id INTEGER PRIMARY KEY, url TEXT NOT NULL, secret_encrypted TEXT NOT NULL,
  event_types TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1
    CHECK (enabled IN (0,1)), created REAL NOT NULL);
CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id INTEGER PRIMARY KEY, webhook_id INTEGER NOT NULL, event TEXT NOT NULL,
  payload TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0, response_code INTEGER,
  last_error TEXT, created REAL NOT NULL, next_attempt_at REAL NOT NULL,
  completed_at REAL);
CREATE INDEX IF NOT EXISTS ix_webhook_deliveries ON webhook_deliveries (status, next_attempt_at);
CREATE TABLE IF NOT EXISTS api_keys (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, key_hash TEXT UNIQUE NOT NULL,
  prefix TEXT NOT NULL, scopes TEXT NOT NULL, rate_limit INTEGER NOT NULL,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1)),
  created REAL NOT NULL, last_used_at REAL);
CREATE TABLE IF NOT EXISTS api_key_usage (
  key_id INTEGER NOT NULL, minute INTEGER NOT NULL, count INTEGER NOT NULL,
  PRIMARY KEY (key_id, minute));
CREATE TABLE IF NOT EXISTS suggestions (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  question TEXT NOT NULL,
  description TEXT NOT NULL,
  category TEXT NOT NULL,
  determination_criteria TEXT NOT NULL,
  resolution_source TEXT NOT NULL DEFAULT '',
  target_close_at REAL,
  status TEXT NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted','under_review','needs_clarification','approved','rejected','published','withdrawn')),
  admin_note TEXT,
  clarification_response TEXT,
  published_market_id INTEGER,
  created REAL NOT NULL,
  updated REAL NOT NULL);
CREATE INDEX IF NOT EXISTS ix_suggestions_status ON suggestions (status, id);
CREATE TABLE IF NOT EXISTS suggestion_interests (
  suggestion_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  created REAL NOT NULL,
  PRIMARY KEY (suggestion_id, user_id));
CREATE TABLE IF NOT EXISTS suggestion_history (
  id INTEGER PRIMARY KEY,
  suggestion_id INTEGER NOT NULL,
  actor_id INTEGER,
  from_status TEXT,
  to_status TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created REAL NOT NULL);
CREATE INDEX IF NOT EXISTS ix_suggestion_history ON suggestion_history (suggestion_id, id);
CREATE TABLE IF NOT EXISTS suggestion_notes (
  id INTEGER PRIMARY KEY,
  suggestion_id INTEGER NOT NULL,
  author_id INTEGER NOT NULL,
  body TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'internal' CHECK (visibility IN ('internal','public')),
  created REAL NOT NULL);
CREATE INDEX IF NOT EXISTS ix_suggestion_notes ON suggestion_notes (suggestion_id, id);
CREATE TABLE IF NOT EXISTS price_alerts (
  id INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL,
  market_id INTEGER NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('yes','no')),
  direction TEXT NOT NULL CHECK (direction IN ('above','below')),
  target_probability INTEGER NOT NULL CHECK (target_probability BETWEEN 1 AND 99),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','triggered')),
  triggered_at REAL,
  triggered_price INTEGER,
  created REAL NOT NULL,
  updated REAL NOT NULL);
CREATE INDEX IF NOT EXISTS ix_price_alerts_user ON price_alerts (user_id, status, id);
CREATE INDEX IF NOT EXISTS ix_price_alerts_market ON price_alerts (market_id, status);
CREATE TABLE IF NOT EXISTS watchlist (
  user_id INTEGER NOT NULL,
  market_id INTEGER NOT NULL,
  created REAL NOT NULL,
  PRIMARY KEY (user_id, market_id));
CREATE TABLE IF NOT EXISTS worker_leases (
  job_name TEXT PRIMARY KEY,
  lease_owner TEXT NOT NULL,
  lease_expiry REAL NOT NULL,
  updated REAL NOT NULL);
"""

LOCALES = ("rw", "en", "fr")


def _localized_seed_content():
    locale_directory = Path(__file__).resolve().parent.parent / "esekoko-brand" / "locales"
    title_file = locale_directory / "market-titles.json"
    rules_file = locale_directory / "market-rules.json"
    titles = {}
    rules = {}
    if title_file.exists():
        with title_file.open(encoding="utf-8") as file:
            titles = {row["en"]: row for row in json.load(file) if isinstance(row, dict) and "en" in row}
    if rules_file.exists():
        with rules_file.open(encoding="utf-8") as file:
            rules = {row["en_title"]: row for row in json.load(file)
                     if isinstance(row, dict) and "en_title" in row}
    return titles, rules


class _TrackedConnection(sqlite3.Connection):
    """SQLite Connection carrying `_db_path` and per-connection metadata cache."""

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._db_path: str | None = None
        self._table_cols_cache: dict[str, frozenset[str]] = {}


def connect(path):
    con = sqlite3.connect(
        path,
        timeout=15,
        isolation_level=None,
        check_same_thread=False,
        factory=_TrackedConnection,
    )
    con._db_path = str(path)
    con.row_factory = sqlite3.Row
    con.execute("PRAGMA busy_timeout=15000")
    con.execute("PRAGMA synchronous=NORMAL")
    return con


def open_connection(settings):
    """Open a request-scoped connection for the configured backend (sqlite or postgres)."""
    if getattr(settings, "db_backend", "sqlite") == "postgres":
        from . import db_adapter
        return db_adapter.open_postgres_connection(settings.database_url or None)
    return connect(settings.db_path)


def init_for_settings(settings):
    """Initialize schema & mode invariants for either SQLite or PostgreSQL."""
    if getattr(settings, "db_backend", "sqlite") == "postgres":
        from . import db_adapter, pg
        con = db_adapter.open_postgres_connection(settings.database_url or None)
        try:
            pg.init_schema(con._con)
            with tx(con):
                con.execute("INSERT OR IGNORE INTO system_accounts VALUES ('collateral', 0)")
                con.execute("INSERT OR IGNORE INTO system_accounts VALUES ('fees', 0)")
                con.execute("INSERT OR IGNORE INTO meta VALUES ('mode', ?)", (settings.mode,))
                con.execute("INSERT OR IGNORE INTO meta VALUES ('liquidity_bot_enabled', '0')")
                con.execute("INSERT OR IGNORE INTO meta VALUES ('trading_emergency_stop', '0')")
                con.execute("INSERT OR IGNORE INTO meta VALUES ('nba_live_position_limit', '100')")
                con.execute("INSERT OR IGNORE INTO meta VALUES ('logos_enabled', '1')")
            stored = con.execute("SELECT value FROM meta WHERE key='mode'").fetchone()[0]
        finally:
            con.close()
        if stored != settings.mode:
            raise RuntimeError(f"Database was created in '{stored}' mode; use a new database for '{settings.mode}'")
        return
    init(settings.db_path, settings.mode)


@contextmanager
def tx(con):
    """One serialised write transaction: everything commits, or nothing does."""
    if getattr(con, "dialect", "sqlite") == "postgres":
        con.execute("BEGIN IMMEDIATE")
        try:
            yield con
        except BaseException:
            con.rollback()
            raise
        else:
            con.commit()
        return
    con.execute("BEGIN IMMEDIATE")
    try:
        yield con
    except BaseException:
        con.execute("ROLLBACK")
        raise
    else:
        con.execute("COMMIT")


def is_locked_error(exc: BaseException) -> bool:
    """Return True when an exception represents SQLite writer lock contention."""
    if isinstance(exc, sqlite3.OperationalError):
        msg = str(exc).lower()
        return "locked" in msg or "busy" in msg
    return False


def assert_not_in_transaction(con, context: str) -> None:
    """Fail fast if external network or disk-write I/O is attempted inside a write tx."""
    if con is not None and bool(getattr(con, "in_transaction", False)):
        raise RuntimeError(f"{context} must not be called inside a database transaction")


def tx_retry(con, fn, *, max_attempts: int = 4, base_delay: float = 0.05):
    """Execute a short write transaction, retrying briefly on SQLite lock contention."""
    import random

    attempts = max(1, int(max_attempts))
    last_exc: BaseException | None = None
    for attempt in range(attempts):
        try:
            with tx(con):
                return fn(con)
        except Exception as exc:
            if not is_locked_error(exc) or attempt >= attempts - 1:
                raise
            last_exc = exc
            time.sleep(base_delay * (2 ** attempt) + random.uniform(0.0, base_delay))
    if last_exc is not None:
        raise last_exc



def init(path, mode):
    from . import engine

    engine.clear_table_columns_cache(str(path))
    con = connect(path)
    con.execute("PRAGMA journal_mode=WAL")
    con.executescript(SCHEMA)
    from . import migrations
    migrations.run(con)
    column_additions = {
        "events": {
            "title_rw": "TEXT", "title_en": "TEXT", "title_fr": "TEXT",
            "description_rw": "TEXT", "description_en": "TEXT", "description_fr": "TEXT",
        },
        "markets": {
            "title_rw": "TEXT", "title_en": "TEXT", "title_fr": "TEXT",
            "rules_rw": "TEXT", "rules_en": "TEXT", "rules_fr": "TEXT",
        },
        "determinations": {
            "provider_mismatch": "INTEGER NOT NULL DEFAULT 0",
        },
        "market_clarifications": {
            "text_rw": "TEXT", "text_en": "TEXT", "text_fr": "TEXT",
        },
    }
    for table, additions_for_table in column_additions.items():
        columns = {row["name"] for row in con.execute(f"PRAGMA table_info({table})")}
        for name, declaration in additions_for_table.items():
            if name not in columns:
                con.execute(f"ALTER TABLE {table} ADD COLUMN {name} {declaration}")
    market_columns = {row["name"] for row in con.execute("PRAGMA table_info(markets)")}
    if "event_id" not in market_columns:
        con.execute("ALTER TABLE markets ADD COLUMN event_id INTEGER REFERENCES events(id)")
    additions = {
        "open_at": "REAL NOT NULL DEFAULT 0",
        "expected_publication_at": "REAL",
        "latest_determination_at": "REAL",
        "delay_policy": "TEXT NOT NULL DEFAULT ''",
        "revision_policy": "TEXT NOT NULL DEFAULT ''",
        "cancellation_policy": "TEXT NOT NULL DEFAULT ''",
        "void_due": "INTEGER NOT NULL DEFAULT 0",
        "yes_label_en": "TEXT",
        "yes_label_fr": "TEXT",
        "yes_label_rw": "TEXT",
        "no_label_en": "TEXT",
        "no_label_fr": "TEXT",
        "no_label_rw": "TEXT",
        "yes_condition_en": "TEXT",
        "yes_condition_fr": "TEXT",
        "yes_condition_rw": "TEXT",
        "no_condition_en": "TEXT",
        "no_condition_fr": "TEXT",
        "no_condition_rw": "TEXT",
        "wording_reviewed": "INTEGER NOT NULL DEFAULT 0",
    }
    for name, declaration in additions.items():
        if name not in market_columns:
            con.execute(f"ALTER TABLE markets ADD COLUMN {name} {declaration}")
    user_columns = {row["name"] for row in con.execute("PRAGMA table_info(users)")}
    if "is_bot" not in user_columns:
        con.execute("ALTER TABLE users ADD COLUMN is_bot INTEGER NOT NULL DEFAULT 0")
    if "admin_role" not in user_columns:
        con.execute("ALTER TABLE users ADD COLUMN admin_role TEXT NOT NULL DEFAULT 'owner'")
    if "totp_secret" not in user_columns:
        con.execute("ALTER TABLE users ADD COLUMN totp_secret TEXT")
    if "totp_enabled" not in user_columns:
        con.execute("ALTER TABLE users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0")
    session_columns = {row["name"] for row in con.execute("PRAGMA table_info(sessions)")}
    if "admin_2fa_verified_at" not in session_columns:
        con.execute("ALTER TABLE sessions ADD COLUMN admin_2fa_verified_at REAL")
    event_columns = {row["name"] for row in con.execute("PRAGMA table_info(events)")}
    if "mutually_exclusive" not in event_columns:
        con.execute("ALTER TABLE events ADD COLUMN mutually_exclusive INTEGER NOT NULL DEFAULT 0")
    with tx(con):
        localized_titles, localized_rules = _localized_seed_content()
        for row in con.execute("SELECT * FROM events").fetchall():
            title_translation = localized_titles.get(row["title"], {})
            description_translation = {
                "rw": "Ibisubizo by'iri soko bisobanura ibizaba kuri shampiyona.",
                "en": row["description"],
                "fr": "Les résultats de ce marché portent sur le championnat.",
            } if row["description"] == "Mutually exclusive champion outcomes." else {}
            translated = {}
            for locale in LOCALES:
                title_value = title_translation.get(locale) or row["title"]
                description_value = description_translation.get(locale) or row["description"]
                translated[f"title_{locale}"] = (
                    row[f"title_{locale}"] if row[f"title_{locale}"] is not None
                    else title_value if row["title_en"] is None else ""
                )
                translated[f"description_{locale}"] = (
                    row[f"description_{locale}"] if row[f"description_{locale}"] is not None
                    else description_value if row["description_en"] is None else ""
                )
            con.execute(
                "UPDATE events SET title_rw=?,title_en=?,title_fr=?,description_rw=?,"
                "description_en=?,description_fr=? WHERE id=?",
                (translated["title_rw"], translated["title_en"], translated["title_fr"],
                 translated["description_rw"], translated["description_en"],
                 translated["description_fr"], row["id"]),
            )
        for row in con.execute("SELECT * FROM markets").fetchall():
            title_translation = localized_titles.get(row["title"], {})
            rule_translation = localized_rules.get(row["title"], {})
            for locale in LOCALES:
                title_value = (
                    row[f"title_{locale}"] if row[f"title_{locale}"] is not None
                    else title_translation.get(locale) or row["title"] if row["title_en"] is None
                    else ""
                )
                rule_value = (
                    row[f"rules_{locale}"] if row[f"rules_{locale}"] is not None
                    else rule_translation.get(locale) or row["rules"] if row["rules_en"] is None
                    else ""
                )
                con.execute(
                    f"UPDATE markets SET title_{locale}=?,rules_{locale}=? WHERE id=?",
                    (title_value, rule_value, row["id"]),
                )
                for content_type in ("title", "rules"):
                    content_key = f"market.{row['id']}.{content_type}"
                    reviewed = int(locale == "en")
                    con.execute(
                        "INSERT OR IGNORE INTO translation_reviews (locale,content_key,reviewed,updated) "
                        "VALUES (?,?,?,?)",
                        (locale, content_key, reviewed, time.time()),
                    )
        for row in con.execute("SELECT * FROM market_clarifications").fetchall():
            for locale in LOCALES:
                value = (
                    row[f"text_{locale}"] if row[f"text_{locale}"] is not None
                    else row["text"] if row["text_en"] is None else ""
                )
                con.execute(
                    f"UPDATE market_clarifications SET text_{locale}=? WHERE id=?",
                    (value, row["id"]),
                )
                con.execute(
                    "INSERT OR IGNORE INTO translation_reviews (locale,content_key,reviewed,updated) "
                    "VALUES (?,?,?,?)",
                    (locale, f"clarification.{row['id']}.text", int(locale == "en"), time.time()),
                )
        for row in con.execute("SELECT * FROM events").fetchall():
            for content_type in ("title", "description"):
                content_key = f"event.{row['id']}.{content_type}"
                for locale in LOCALES:
                    con.execute(
                        "INSERT OR IGNORE INTO translation_reviews (locale,content_key,reviewed,updated) "
                        "VALUES (?,?,?,?)",
                        (locale, content_key, int(locale == "en"), time.time()),
                    )
        con.execute("INSERT OR IGNORE INTO system_accounts VALUES ('collateral', 0), ('fees', 0)")
        con.execute("INSERT OR IGNORE INTO meta VALUES ('mode', ?)", (mode,))
        con.execute("INSERT OR IGNORE INTO meta VALUES ('liquidity_bot_enabled', '0')")
        con.execute("INSERT OR IGNORE INTO meta VALUES ('trading_emergency_stop', '0')")
        con.execute("INSERT OR IGNORE INTO meta VALUES ('nba_live_position_limit', '100')")
        con.execute("INSERT OR IGNORE INTO meta VALUES ('logos_enabled', '1')")
        con.execute(
            "UPDATE markets SET status=CASE WHEN outcome='void' THEN 'voided' ELSE 'settled' END "
            "WHERE status='resolved'")
        con.execute(
            "UPDATE markets SET latest_determination_at=closes_at+5184000 "
            "WHERE latest_determination_at IS NULL")
        con.execute(
            "UPDATE markets SET delay_policy='Follow the existing published market rules.' "
            "WHERE delay_policy=''")
        con.execute(
            "UPDATE markets SET revision_policy='Follow the existing published market rules.' "
            "WHERE revision_policy=''")
        con.execute(
            "UPDATE markets SET cancellation_policy='Follow the existing published market rules.' "
            "WHERE cancellation_policy=''")
        for market in con.execute(
            "SELECT id, status FROM markets WHERE NOT EXISTS "
            "(SELECT 1 FROM market_audit a WHERE a.market_id=markets.id)"
        ).fetchall():
            con.execute(
                "INSERT INTO market_audit (market_id, action, from_status, to_status, details, created) "
                "VALUES (?,'migration-baseline',NULL,?,'{}',?)",
                (market["id"], market["status"], time.time()))
        # Backfill open_at strictly from real market_audit records transitioning to 'open'.
        # Markets without an 'open' audit record (e.g. drafts or migration-baseline only) stay unset (0.0 -> null in API).
        con.execute(
            "UPDATE markets "
            "SET open_at = ("
            "  SELECT MIN(a.created) FROM market_audit a "
            "  WHERE a.market_id = markets.id "
            "    AND a.to_status = 'open' "
            "    AND a.action <> 'migration-baseline' "
            "    AND a.created > 0"
            ") "
            "WHERE (open_at IS NULL OR open_at <= 0) "
            "  AND EXISTS ("
            "    SELECT 1 FROM market_audit a "
            "    WHERE a.market_id = markets.id "
            "      AND a.to_status = 'open' "
            "      AND a.action <> 'migration-baseline' "
            "      AND a.created > 0"
            "  )"
        )
    stored = con.execute("SELECT value FROM meta WHERE key='mode'").fetchone()[0]
    engine.clear_table_columns_cache(str(path))
    con.close()
    if stored != mode:
        # Play balances must never turn into real money.
        raise RuntimeError(f"Database was created in '{stored}' mode; use a new database for '{mode}'")


def post(con, amount, kind, *, user_id=None, account="user", ref=None):
    """Move money into (+) or out of (-) a user or system account and record it."""
    if amount == 0:
        return
    if account == "user":
        con.execute("UPDATE users SET balance = balance + ? WHERE id = ?", (amount, user_id))
    elif account != "external":
        con.execute("UPDATE system_accounts SET balance = balance + ? WHERE name = ?", (amount, account))
    con.execute("INSERT INTO ledger (user_id, account, amount, kind, ref, created) VALUES (?,?,?,?,?,?)",
                (user_id, account, amount, kind, ref, time.time()))


def health(con):
    ledger_sum = con.execute("SELECT COALESCE(SUM(amount),0) FROM ledger").fetchone()[0]
    user_mismatches = con.execute(
        "SELECT COUNT(*) FROM users u WHERE u.balance<>("
        "SELECT COALESCE(SUM(amount),0) FROM ledger l "
        "WHERE l.user_id=u.id AND l.account='user')").fetchone()[0]
    system_mismatches = con.execute(
        "SELECT COUNT(*) FROM system_accounts s WHERE s.balance<>("
        "SELECT COALESCE(SUM(amount),0) FROM ledger l "
        "WHERE l.account=s.name)").fetchone()[0]
    schema_version = con.execute(
        "SELECT COALESCE(MAX(version),0) FROM schema_migrations").fetchone()[0]
    return {
        "ok": ledger_sum == 0 and user_mismatches == 0 and system_mismatches == 0,
        "ledger_sum": ledger_sum,
        "user_mismatches": user_mismatches,
        "system_mismatches": system_mismatches,
        "schema_version": schema_version,
    }
