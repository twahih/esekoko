"""Zero-regex dialect helpers unifying SQLite (WAL) and PostgreSQL (MVCC/FOR UPDATE) repositories."""
from __future__ import annotations

from typing import Any, Sequence

from ... import db_adapter, db_core

# Tables permitted as explicit row-lock targets on PostgreSQL (`SELECT ... FOR UPDATE`).
LOCKABLE_TABLES: frozenset[str] = db_adapter.TABLES_WITH_ID_PK | frozenset(
    {
        "positions",
        "system_accounts",
        "meta",
        "risk_limits",
        "source_automation_gates",
        "worker_leases",
        "sessions",
        "push_outbox",
    }
)


def is_postgres(con: Any) -> bool:
    """Return True when `con` targets PostgreSQL."""
    return getattr(con, "dialect", "sqlite") == "postgres"


def placeholder(con: Any) -> str:
    """Return the native DB-API bind placeholder for `con` (`%s` on PG, `?` on SQLite)."""
    return "%s" if is_postgres(con) else "?"


def table_exists(con: Any, table: str) -> bool:
    """Check whether `table` exists without raw `sqlite_master` queries in callers."""
    if is_postgres(con):
        row = con.execute(
            "SELECT 1 FROM information_schema.tables "
            "WHERE table_schema = current_schema() AND table_name = ? LIMIT 1",
            (table,),
        ).fetchone()
    else:
        row = con.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name=? LIMIT 1",
            (table,),
        ).fetchone()
    return row is not None


def table_columns(con: Any, table: str) -> frozenset[str]:
    """Return cached column names for `table` on either SQLite or PostgreSQL."""
    return db_core._table_columns(con, table)


def insert_returning_id(
    con: Any,
    table: str,
    columns: Sequence[str],
    values: Sequence[Any],
    *,
    pk_col: str = "id",
) -> int | None:
    """Insert a row and return its generated primary key without regex `RETURNING` rewriting."""
    if not columns:
        raise ValueError("columns must not be empty")
    if len(columns) != len(values):
        raise ValueError("columns and values length mismatch")
    col_sql = ", ".join(columns)
    ph = placeholder(con)
    marks = ", ".join(ph for _ in columns)
    if is_postgres(con):
        row = con.execute(
            f"INSERT INTO {table} ({col_sql}) VALUES ({marks}) RETURNING {pk_col}",
            tuple(values),
        ).fetchone()
        if row is None:
            return None
        val = row[pk_col] if isinstance(row, dict) or hasattr(row, "keys") else row[0]
        return int(val) if val is not None else None
    cur = con.execute(
        f"INSERT INTO {table} ({col_sql}) VALUES ({marks})",
        tuple(values),
    )
    return int(cur.lastrowid) if cur.lastrowid is not None else None


def lock_for_update(
    con: Any,
    table: str,
    where_sql: str,
    params: Sequence[Any] = (),
    *,
    columns: str = "*",
) -> list[Any]:
    """Run explicit `SELECT ... FOR UPDATE` on PostgreSQL; plain `SELECT` on SQLite (under `BEGIN IMMEDIATE`)."""
    if table not in LOCKABLE_TABLES:
        raise ValueError(f"Unsupported lock target table: {table!r}")
    suffix = " FOR UPDATE" if is_postgres(con) else ""
    return con.execute(
        f"SELECT {columns} FROM {table} WHERE {where_sql}{suffix}",
        tuple(params),
    ).fetchall()


def lock_row_for_update(
    con: Any,
    table: str,
    where_sql: str,
    params: Sequence[Any] = (),
    *,
    columns: str = "*",
) -> Any | None:
    """Return a single locked row (or None) with `FOR UPDATE` on PostgreSQL."""
    rows = lock_for_update(con, table, where_sql, params, columns=columns)
    return rows[0] if rows else None
