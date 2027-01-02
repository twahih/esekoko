"""CLI utility to copy an existing SQLite eSokoko database into PostgreSQL.

Usage:
    DATABASE_URL=postgresql://user:pass@localhost:5432/isoko \
        python3 -m app.migrate_to_pg --sqlite data/isoko.db
"""
import argparse
import sqlite3
import sys

from . import pg

TABLES_IN_ORDER = [
    "meta",
    "schema_migrations",
    "users",
    "sessions",
    "events",
    "markets",
    "orders",
    "positions",
    "trades",
    "system_accounts",
    "ledger",
    "payments",
    "combos",
    "combo_legs",
    "liquidity_profiles",
    "market_makers",
    "determinations",
    "disputes",
    "market_clarifications",
    "translation_reviews",
    "market_audit",
    "settlement_adjustments",
    "admin_audit",
    "risk_limits",
    "connectors",
    "connector_runs",
    "connector_proposals",
    "webhooks",
    "webhook_deliveries",
    "api_keys",
    "api_key_usage",
    "suggestions",
    "suggestion_interests",
    "suggestion_history",
    "suggestion_notes",
    "price_alerts",
    "watchlist",
    "data_sources",
    "sync_jobs",
    "sync_runs",
    "raw_payloads",
    "teams",
    "games",
    "standings",
    "external_ids",
    "observations",
    "market_links",
    "push_subscriptions",
    "push_outbox",
    "push_deliveries",
    "social_posts",
    "social_likes",
    "social_saves",
    "social_story_likes",
    "social_story_saves",
    "social_blocks",
    "social_follows",
    "social_reports",
    "social_chat_messages",
    "support_messages",
    "social_chat_rooms",
    "social_chat_members",
    "social_profile_settings",
    "worker_leases",
    "source_automation_gates",
    "market_templates",
    "notification_reads",
    "entities",
    "entity_aliases",
    "world_events",
    "story_clusters",
    "content_items",
    "content_links",
    "watch_queue_items",
    "user_watch_progress",
    "user_follows",
    "agent_jobs",
    "ai_usage_ledger",
    "content_revisions",
    "outbox_events",
]


def _sqlite_tables(con: sqlite3.Connection) -> set[str]:
    return {
        row[0]
        for row in con.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    }


def migrate(sqlite_path: str, dsn: str | None = None) -> dict[str, int]:
    src = sqlite3.connect(sqlite_path, timeout=15)
    src.row_factory = sqlite3.Row
    dst = pg.connect(dsn)
    counts: dict[str, int] = {}
    try:
        pg.init_schema(dst)
        existing = _sqlite_tables(src)
        with pg.tx(dst):
            with dst.cursor() as cur:
                for table in TABLES_IN_ORDER:
                    if table not in existing:
                        counts[table] = 0
                        continue
                    rows = src.execute(f"SELECT * FROM {table}").fetchall()
                    if not rows:
                        counts[table] = 0
                        continue
                    cols = list(rows[0].keys())
                    cur.execute(
                        "SELECT column_name FROM information_schema.columns WHERE table_name = %s",
                        (table,),
                    )
                    pg_cols = {
                        (r["column_name"] if isinstance(r, dict) else r[0])
                        for r in cur.fetchall()
                    }
                    shared = [c for c in cols if c in pg_cols]
                    if not shared:
                        counts[table] = 0
                        continue
                    col_list = ", ".join(shared)
                    placeholders = ", ".join(["%s"] * len(shared))
                    insert_sql = (
                        f"INSERT INTO {table} ({col_list}) VALUES ({placeholders}) "
                        f"ON CONFLICT DO NOTHING"
                    )
                    for row in rows:
                        cur.execute(insert_sql, tuple(row[c] for c in shared))
                    counts[table] = len(rows)

                # Reset sequences for serial primary keys
                for table in (
                    "users",
                    "events",
                    "markets",
                    "orders",
                    "trades",
                    "ledger",
                    "payments",
                    "combos",
                    "combo_legs",
                    "determinations",
                    "disputes",
                    "market_clarifications",
                    "market_audit",
                    "settlement_adjustments",
                    "admin_audit",
                    "connectors",
                    "connector_runs",
                    "connector_proposals",
                    "webhooks",
                    "webhook_deliveries",
                    "api_keys",
                    "suggestions",
                    "suggestion_history",
                    "suggestion_notes",
                    "price_alerts",
                    "data_sources",
                    "sync_jobs",
                    "sync_runs",
                    "raw_payloads",
                    "teams",
                    "games",
                    "standings",
                    "observations",
                    "market_links",
                    "push_subscriptions",
                    "push_deliveries",
                    "social_posts",
                    "social_reports",
                    "social_chat_messages",
                    "support_messages",
                    "outbox_events",
                ):
                    if counts.get(table, 0) > 0:
                        cur.execute(
                            f"SELECT setval(pg_get_serial_sequence('{table}', 'id'), "
                            f"COALESCE((SELECT MAX(id) FROM {table}), 1))"
                        )

                # Verify zero-sum ledger invariant
                cur.execute("SELECT COALESCE(SUM(amount), 0) AS total FROM ledger")
                row = cur.fetchone()
                total = row["total"] if isinstance(row, dict) else row[0]
                if total != 0:
                    raise RuntimeError(f"Ledger zero-sum check failed after migration: sum={total}")
        return counts
    finally:
        src.close()
        dst.close()


def main(argv=None):
    parser = argparse.ArgumentParser(description="Migrate SQLite DB to PostgreSQL")
    parser.add_argument("--sqlite", required=True, help="Path to source SQLite database file")
    parser.add_argument("--dsn", default=None, help="PostgreSQL DSN (defaults to DATABASE_URL)")
    args = parser.parse_args(argv)
    counts = migrate(args.sqlite, args.dsn)
    for table, count in counts.items():
        print(f"{table}: {count}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
