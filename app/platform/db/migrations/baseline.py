"""Canonical dual-dialect baseline revision and idempotent legacy SQLite stamping bridge."""
from __future__ import annotations

from typing import Any

from .... import db_core, migrations as legacy_migrations, pg
from ..dialect import is_postgres, table_exists

BASELINE_REVISION: str = "0001_esekoko_baseline"
LEGACY_SCHEMA_VERSION: int = 42


def _ensure_alembic_version_table(con: Any) -> None:
    con.execute(
        "CREATE TABLE IF NOT EXISTS alembic_version ("
        "version_num VARCHAR(32) NOT NULL PRIMARY KEY)"
    )


def current_alembic_version(con: Any) -> str | None:
    """Return the stamped Alembic revision string, or None if not yet stamped."""
    if not table_exists(con, "alembic_version"):
        return None
    row = con.execute("SELECT version_num FROM alembic_version LIMIT 1").fetchone()
    if row is None:
        return None
    return str(row["version_num"] if hasattr(row, "keys") or isinstance(row, dict) else row[0])


def stamp_legacy_sqlite_to_alembic(
    con: Any,
    *,
    revision: str = BASELINE_REVISION,
    min_legacy_version: int = LEGACY_SCHEMA_VERSION,
) -> bool:
    """Idempotently stamp an upgraded legacy `schema_migrations` database at the Alembic baseline.

    Returns True when a new stamp was written, False when already stamped or behind baseline.
    """
    if not table_exists(con, "schema_migrations"):
        return False
    row = con.execute("SELECT COALESCE(MAX(version), 0) FROM schema_migrations").fetchone()
    cur_ver = int(row[0] or 0) if row is not None else 0
    if cur_ver < min_legacy_version:
        return False
    _ensure_alembic_version_table(con)
    existing = current_alembic_version(con)
    if existing == revision:
        return False
    if existing is None:
        con.execute("INSERT INTO alembic_version (version_num) VALUES (?)", (revision,))
    else:
        con.execute("UPDATE alembic_version SET version_num = ?", (revision,))
    return True


def apply_baseline(con: Any, *, dialect: str | None = None) -> str:
    """Apply the single canonical baseline schema on either SQLite or PostgreSQL."""
    use_pg = (dialect == "postgres") if dialect is not None else is_postgres(con)
    if use_pg:
        raw = getattr(con, "_con", con)
        pg.init_schema(raw)
        _ensure_alembic_version_table(con)
        if current_alembic_version(con) is None:
            con.execute(
                "INSERT INTO alembic_version (version_num) VALUES (?)",
                (BASELINE_REVISION,),
            )
        return BASELINE_REVISION

    con.execute("PRAGMA journal_mode=WAL")
    con.executescript(db_core.SCHEMA)
    legacy_migrations.run(con)
    with db_core.tx(con):
        stamp_legacy_sqlite_to_alembic(con)
    return BASELINE_REVISION
