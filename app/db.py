"""SQLite storage & schema bootstrap. All money is integer RWF. All writes go through `tx`."""
import json
import time
from pathlib import Path

from . import db_core
from .db_core import (
    LOCALES,
    SCHEMA,
    _TrackedConnection,
    assert_not_in_transaction,
    clear_table_columns_cache,
    connect,
    health,
    is_locked_error,
    open_connection,
    post,
    tx,
    tx_retry,
)

__all__ = [
    "LOCALES",
    "SCHEMA",
    "_TrackedConnection",
    "assert_not_in_transaction",
    "clear_table_columns_cache",
    "connect",
    "health",
    "init",
    "init_for_settings",
    "is_locked_error",
    "open_connection",
    "post",
    "tx",
    "tx_retry",
]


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
            rules = {
                row["en_title"]: row
                for row in json.load(file)
                if isinstance(row, dict) and "en_title" in row
            }
    return titles, rules


def init_for_settings(settings):
    """Initialize schema & mode invariants for either SQLite or PostgreSQL."""
    if getattr(settings, "db_backend", "sqlite") == "postgres":
        from . import db_adapter, pg
        from .platform.db.migrations import stamp_legacy_sqlite_to_alembic
        con = db_adapter.open_postgres_connection(settings.database_url or None)
        try:
            pg.init_schema(con._con)
            with tx(con):
                con.execute(
                    "INSERT INTO system_accounts (name, balance) VALUES ('collateral', 0) "
                    "ON CONFLICT (name) DO NOTHING"
                )
                con.execute(
                    "INSERT INTO system_accounts (name, balance) VALUES ('fees', 0) "
                    "ON CONFLICT (name) DO NOTHING"
                )
                con.execute(
                    "INSERT INTO meta (key, value) VALUES ('mode', ?) "
                    "ON CONFLICT (key) DO NOTHING",
                    (settings.mode,),
                )
                con.execute(
                    "INSERT INTO meta (key, value) VALUES ('liquidity_bot_enabled', '0') "
                    "ON CONFLICT (key) DO NOTHING"
                )
                con.execute(
                    "INSERT INTO meta (key, value) VALUES ('trading_emergency_stop', '0') "
                    "ON CONFLICT (key) DO NOTHING"
                )
                con.execute(
                    "INSERT INTO meta (key, value) VALUES ('nba_live_position_limit', '100') "
                    "ON CONFLICT (key) DO NOTHING"
                )
                con.execute(
                    "INSERT INTO meta (key, value) VALUES ('logos_enabled', '1') "
                    "ON CONFLICT (key) DO NOTHING"
                )
                stamp_legacy_sqlite_to_alembic(con)
            stored = con.execute("SELECT value FROM meta WHERE key='mode'").fetchone()[0]
        finally:
            con.close()
        if stored != settings.mode:
            raise RuntimeError(f"Database was created in '{stored}' mode; use a new database for '{settings.mode}'")
        return
    init(settings.db_path, settings.mode)


def init(path, mode):
    from . import migrations

    db_core.clear_table_columns_cache(str(path))
    con = connect(path)
    con.execute("PRAGMA journal_mode=WAL")
    con.executescript(SCHEMA)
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
    from .platform.db import dialect
    from .platform.db.migrations import stamp_legacy_sqlite_to_alembic

    for table, additions_for_table in column_additions.items():
        columns = dialect.table_columns(con, table)
        for name, declaration in additions_for_table.items():
            if name not in columns:
                con.execute(f"ALTER TABLE {table} ADD COLUMN {name} {declaration}")
    market_columns = dialect.table_columns(con, "markets")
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
    user_columns = dialect.table_columns(con, "users")
    if "is_bot" not in user_columns:
        con.execute("ALTER TABLE users ADD COLUMN is_bot INTEGER NOT NULL DEFAULT 0")
    if "admin_role" not in user_columns:
        con.execute("ALTER TABLE users ADD COLUMN admin_role TEXT NOT NULL DEFAULT 'owner'")
    if "totp_secret" not in user_columns:
        con.execute("ALTER TABLE users ADD COLUMN totp_secret TEXT")
    if "totp_enabled" not in user_columns:
        con.execute("ALTER TABLE users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0")
    session_columns = dialect.table_columns(con, "sessions")
    if "admin_2fa_verified_at" not in session_columns:
        con.execute("ALTER TABLE sessions ADD COLUMN admin_2fa_verified_at REAL")
    event_columns = dialect.table_columns(con, "events")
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
                        "INSERT INTO translation_reviews (locale,content_key,reviewed,updated) "
                        "VALUES (?,?,?,?) "
                        "ON CONFLICT (locale, content_key) DO NOTHING",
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
                    "INSERT INTO translation_reviews (locale,content_key,reviewed,updated) "
                    "VALUES (?,?,?,?) "
                    "ON CONFLICT (locale, content_key) DO NOTHING",
                    (locale, f"clarification.{row['id']}.text", int(locale == "en"), time.time()),
                )
        for row in con.execute("SELECT * FROM events").fetchall():
            for content_type in ("title", "description"):
                content_key = f"event.{row['id']}.{content_type}"
                for locale in LOCALES:
                    con.execute(
                        "INSERT INTO translation_reviews (locale,content_key,reviewed,updated) "
                        "VALUES (?,?,?,?) "
                        "ON CONFLICT (locale, content_key) DO NOTHING",
                        (locale, content_key, int(locale == "en"), time.time()),
                    )
        con.execute(
            "INSERT INTO system_accounts (name, balance) VALUES ('collateral', 0), ('fees', 0) "
            "ON CONFLICT (name) DO NOTHING"
        )
        con.execute(
            "INSERT INTO meta (key, value) VALUES ('mode', ?) ON CONFLICT (key) DO NOTHING",
            (mode,),
        )
        con.execute(
            "INSERT INTO meta (key, value) VALUES ('liquidity_bot_enabled', '0') ON CONFLICT (key) DO NOTHING"
        )
        con.execute(
            "INSERT INTO meta (key, value) VALUES ('trading_emergency_stop', '0') ON CONFLICT (key) DO NOTHING"
        )
        con.execute(
            "INSERT INTO meta (key, value) VALUES ('nba_live_position_limit', '100') ON CONFLICT (key) DO NOTHING"
        )
        con.execute(
            "INSERT INTO meta (key, value) VALUES ('logos_enabled', '1') ON CONFLICT (key) DO NOTHING"
        )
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
        stamp_legacy_sqlite_to_alembic(con)
    stored = con.execute("SELECT value FROM meta WHERE key='mode'").fetchone()[0]
    db_core.clear_table_columns_cache(str(path))
    con.close()
    if stored != mode:
        # Play balances must never turn into real money.
        raise RuntimeError(f"Database was created in '{stored}' mode; use a new database for '{mode}'")

