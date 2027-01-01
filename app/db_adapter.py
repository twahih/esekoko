"""Unified database connection adapter for SQLite and PostgreSQL request-path routing.

This module bridges SQLite-style idioms used across `app/main.py`, `app/control_centre.py`,
`app/engine.py`, `app/lifecycle.py`, and `app/social.py` onto PostgreSQL when
`DB_BACKEND=postgres`:

  1. `?` placeholders -> `%s` (outside single-quoted SQL literals)
  2. `INSERT OR IGNORE INTO ...` -> `INSERT INTO ... ON CONFLICT DO NOTHING`
  3. `PRAGMA table_info(<table>)` -> `information_schema.columns`
  4. `BEGIN IMMEDIATE` -> `BEGIN` + `pg_advisory_xact_lock(...)`
  5. `INSERT` statements without `RETURNING` -> append `RETURNING id` for `lastrowid`
     when targeting tables that carry a serial `id` primary key
  6. Dict + positional row wrapper (`CompatRow`) matching `sqlite3.Row` semantics

SQLite connections pass through unmodified so zero overhead is added to local/test runs.
"""
from __future__ import annotations

import os
import re
from contextlib import contextmanager
from typing import Any, Iterable, Sequence

from . import pg

try:
    from psycopg_pool import ConnectionPool  # type: ignore
except ImportError:
    ConnectionPool = None

# Transaction-scoped advisory lock key for serialising BEGIN IMMEDIATE equivalents on PG.
_PG_WRITE_LOCK_KEY = 7_290_041_101

_INSERT_OR_IGNORE_RE = re.compile(r"^\s*INSERT\s+OR\s+IGNORE\s+INTO\b", re.IGNORECASE)
_PRAGMA_TABLE_INFO_RE = re.compile(
    r"^\s*PRAGMA\s+table_info\s*\(\s*([A-Za-z_][A-Za-z0-9_]*)\s*\)\s*;?\s*$",
    re.IGNORECASE,
)
_PRAGMA_JOURNAL_MODE_RE = re.compile(
    r"^\s*PRAGMA\s+journal_mode\s*;?\s*$",
    re.IGNORECASE,
)
_PRAGMA_INTEGRITY_RE = re.compile(
    r"^\s*PRAGMA\s+integrity_check\s*;?\s*$",
    re.IGNORECASE,
)
_INSERT_TABLE_RE = re.compile(
    r"^\s*INSERT\s+(?:OR\s+IGNORE\s+)?INTO\s+([A-Za-z_][A-Za-z0-9_]*)\b",
    re.IGNORECASE,
)
_HAS_RETURNING_RE = re.compile(r"\bRETURNING\b", re.IGNORECASE)
_HAS_ON_CONFLICT_RE = re.compile(r"\bON\s+CONFLICT\b", re.IGNORECASE)

# Tables with BIGSERIAL `id` primary key (mirrors app/pg.py POSTGRES_SCHEMA).
TABLES_WITH_ID_PK: frozenset[str] = frozenset({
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
    "observations",
    "raw_payloads",
    "teams",
    "games",
    "standings",
    "market_links",
    "notifications",
    "push_subscriptions",
    "push_outbox",
    "push_deliveries",
    "social_posts",
    "social_comments",
    "social_reports",
    "social_chat_messages",
    "social_messages",
    "support_messages",
    "liquidity_profiles",
    "entities",
    "world_events",
    "story_clusters",
    "content_items",
    "content_links",
    "watch_queue_items",
    "agent_jobs",
    "ai_usage_ledger",
    "content_revisions",
})


class CompatRow:
    """Row wrapper supporting both key access (`row['id']`) and index access (`row[0]`)."""

    __slots__ = ("_data", "_keys", "_values")

    def __init__(self, data: dict[str, Any]):
        self._data = data
        self._keys = tuple(data.keys())
        self._values = tuple(data.values())

    def __getitem__(self, key: Any) -> Any:
        if isinstance(key, (int, slice)):
            return self._values[key]
        return self._data[key]

    def __contains__(self, key: object) -> bool:
        return key in self._data

    def __iter__(self):
        return iter(self._keys)

    def __len__(self) -> int:
        return len(self._data)

    def keys(self):
        return self._data.keys()

    def values(self):
        return self._data.values()

    def items(self):
        return self._data.items()

    def get(self, key: str, default: Any = None) -> Any:
        return self._data.get(key, default)

    def __repr__(self) -> str:
        return f"CompatRow({self._data!r})"


def _wrap_row(row: Any) -> Any:
    if row is None or isinstance(row, CompatRow):
        return row
    if isinstance(row, dict):
        return CompatRow(row)
    return row


def translate_sql(sql: str, *, dialect: str = "postgres") -> tuple[str, tuple[Any, ...] | None]:
    """Translate a SQLite-style SQL statement to PostgreSQL syntax.

    Returns `(translated_sql, override_params)` where `override_params` is set only when
    a PRAGMA statement is rewritten into a parameterized `information_schema` query.
    """
    if dialect != "postgres":
        return sql, None

    stripped = sql.strip()
    upper = stripped.upper().rstrip(";").strip()

    if upper == "BEGIN IMMEDIATE":
        return "BEGIN", None

    m_info = _PRAGMA_TABLE_INFO_RE.match(stripped)
    if m_info:
        table_name = m_info.group(1)
        return (
            "SELECT column_name AS name, data_type AS type "
            "FROM information_schema.columns "
            "WHERE table_schema = current_schema() AND table_name = %s "
            "ORDER BY ordinal_position",
            (table_name,),
        )

    if _PRAGMA_JOURNAL_MODE_RE.match(stripped):
        return "SELECT current_setting('wal_level') AS journal_mode", ()

    if _PRAGMA_INTEGRITY_RE.match(stripped):
        return "SELECT 'ok' AS integrity_check", ()

    is_insert_or_ignore = bool(_INSERT_OR_IGNORE_RE.match(stripped))
    if is_insert_or_ignore:
        translated = _INSERT_OR_IGNORE_RE.sub("INSERT INTO", stripped, count=1)
        if not _HAS_ON_CONFLICT_RE.search(translated):
            translated = translated.rstrip().rstrip(";") + " ON CONFLICT DO NOTHING"
        sql = translated

    sql = pg.translate_placeholders(sql)
    return sql, None


def _should_append_returning_id(sql: str) -> bool:
    if _HAS_RETURNING_RE.search(sql):
        return False
    m = _INSERT_TABLE_RE.match(sql)
    if not m:
        return False
    table = m.group(1).lower()
    if table not in TABLES_WITH_ID_PK:
        return False
    if _HAS_ON_CONFLICT_RE.search(sql):
        return False
    return True


class CursorResult:
    """Lightweight cursor wrapper providing sqlite3.Cursor-compatible methods."""

    def __init__(self, rows: list[Any], *, rowcount: int = 0, lastrowid: int | None = None):
        self._rows = rows
        self._pos = 0
        self.rowcount = rowcount
        self.lastrowid = lastrowid

    def fetchone(self) -> Any:
        if self._pos >= len(self._rows):
            return None
        row = self._rows[self._pos]
        self._pos += 1
        return row

    def fetchall(self) -> list[Any]:
        if self._pos >= len(self._rows):
            return []
        rest = self._rows[self._pos :]
        self._pos = len(self._rows)
        return rest

    def fetchmany(self, size: int | None = None) -> list[Any]:
        if size is None:
            return self.fetchall()
        end = min(len(self._rows), self._pos + max(0, size))
        chunk = self._rows[self._pos : end]
        self._pos = end
        return chunk

    def __iter__(self):
        return iter(self.fetchall())


class PostgresConnectionAdapter:
    """sqlite3-compatible wrapper around a psycopg v3 / psycopg2 connection."""

    dialect = "postgres"

    def __init__(self, raw_con: Any, *, release_fn=None):
        self._con = raw_con
        self._release_fn = release_fn
        self._in_tx = False
        self._closed = False

    def execute(self, sql: str, params: Sequence[Any] | Iterable[Any] | None = None) -> CursorResult:
        stripped = sql.strip()
        upper = stripped.upper().rstrip(";").strip()

        if upper == "BEGIN IMMEDIATE":
            with self._con.cursor() as cur:
                cur.execute("SELECT pg_advisory_xact_lock(%s)", (_PG_WRITE_LOCK_KEY,))
            self._in_tx = True
            return CursorResult([], rowcount=0)

        if upper == "COMMIT":
            self._con.commit()
            self._in_tx = False
            return CursorResult([], rowcount=0)

        if upper == "ROLLBACK":
            self._con.rollback()
            self._in_tx = False
            return CursorResult([], rowcount=0)

        translated, override_params = translate_sql(sql, dialect="postgres")
        use_params: Any = override_params if override_params is not None else tuple(params or ())

        auto_returning = _should_append_returning_id(translated)
        if auto_returning:
            translated = translated.rstrip().rstrip(";") + " RETURNING id"

        lastrowid: int | None = None
        rows: list[Any] = []
        rowcount = 0

        with self._con.cursor() as cur:
            cur.execute(translated, use_params)
            rowcount = cur.rowcount if cur.rowcount is not None else 0
            if cur.description is not None:
                fetched = cur.fetchall()
                rows = [_wrap_row(r) for r in fetched]
                if auto_returning and rows:
                    first = rows[0]
                    lastrowid = int(first["id"]) if "id" in first and first["id"] is not None else None
        return CursorResult(rows, rowcount=rowcount, lastrowid=lastrowid)

    def executemany(self, sql: str, seq_of_params: Iterable[Sequence[Any]]) -> CursorResult:
        translated, _ = translate_sql(sql, dialect="postgres")
        with self._con.cursor() as cur:
            cur.executemany(translated, list(seq_of_params))
            return CursorResult([], rowcount=cur.rowcount if cur.rowcount is not None else 0)

    def executescript(self, script: str) -> None:
        with self._con.cursor() as cur:
            cur.execute(script)
        if not self._in_tx:
            self._con.commit()

    def commit(self) -> None:
        self._con.commit()
        self._in_tx = False

    def rollback(self) -> None:
        self._con.rollback()
        self._in_tx = False

    def close(self) -> None:
        if self._closed:
            return
        self._closed = True
        if self._release_fn is not None:
            self._release_fn(self._con)
        else:
            self._con.close()


_POOL: Any = None
_POOL_DSN: str = ""


def pool_available() -> bool:
    return ConnectionPool is not None


def _get_pool(dsn: str):
    global _POOL, _POOL_DSN
    if ConnectionPool is None:
        return None
    if _POOL is not None and _POOL_DSN == dsn:
        return _POOL
    min_size = max(1, int(os.getenv("PG_POOL_MIN", "1") or 1))
    max_size = max(min_size, int(os.getenv("PG_POOL_MAX", "10") or 10))
    _POOL = ConnectionPool(conninfo=dsn, min_size=min_size, max_size=max_size, open=True)
    _POOL_DSN = dsn
    return _POOL


def is_pool_initialized() -> bool:
    return _POOL is not None


def open_postgres_connection(dsn: str | None = None) -> PostgresConnectionAdapter:
    """Open (or borrow from pool) a PostgreSQL connection wrapped for request handling."""
    target = dsn or pg.dsn_from_env()
    if not target:
        raise RuntimeError("PostgreSQL is not configured (set DATABASE_URL or PG_HOST)")
    pool = _get_pool(target)
    if pool is not None:
        raw = pool.getconn()
        return PostgresConnectionAdapter(raw, release_fn=lambda c: pool.putconn(c))
    raw = pg.connect(target)
    return PostgresConnectionAdapter(raw)


def table_columns(con: Any, table: str) -> set[str]:
    """Return column names for a table on either SQLite or PostgreSQL."""
    if getattr(con, "dialect", "sqlite") == "postgres":
        rows = con.execute(
            "SELECT column_name AS name FROM information_schema.columns "
            "WHERE table_schema = current_schema() AND table_name = ?",
            (table,),
        ).fetchall()
        return {row["name"] for row in rows}
    return {row["name"] for row in con.execute(f"PRAGMA table_info({table})").fetchall()}


def lock_rows_for_update(con: Any, table: str, where_sql: str, params: Sequence[Any] = ()) -> list[Any]:
    """Execute a SELECT ... FOR UPDATE on PostgreSQL; plain SELECT on SQLite (tx holds write lock)."""
    if table not in TABLES_WITH_ID_PK and table not in ("positions", "system_accounts", "meta", "risk_limits", "source_automation_gates"):
        raise ValueError(f"Unsupported lock target table: {table}")
    suffix = " FOR UPDATE" if getattr(con, "dialect", "sqlite") == "postgres" else ""
    return con.execute(f"SELECT * FROM {table} WHERE {where_sql}{suffix}", params).fetchall()


@contextmanager
def write_tx(con: Any):
    """Dialect-aware serialised write transaction context manager."""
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
