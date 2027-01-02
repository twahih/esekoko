"""Automated SQLite <-> PostgreSQL schema parity verifier."""
from __future__ import annotations

import os
import re
import tempfile
from dataclasses import dataclass, field
from typing import Any

from ... import db, db_adapter, migrate_to_pg, pg

# PostgreSQL-only GIN full-text / trigram indexes replacing SQLite FTS5 virtual tables.
PG_ONLY_SEARCH_INDEXES: frozenset[str] = frozenset(
    {
        "ix_content_items_tsv",
        "ix_entities_name_trgm",
        "ix_entities_tsv",
        "ix_story_clusters_title_trgm",
        "ix_story_clusters_tsv",
    }
)


@dataclass(frozen=True)
class SchemaParityReport:
    sqlite_table_count: int
    pg_table_count: int
    sqlite_only_tables: tuple[str, ...] = ()
    pg_only_tables: tuple[str, ...] = ()
    column_diffs: dict[str, dict[str, list[str]]] = field(default_factory=dict)
    sqlite_only_indexes: tuple[str, ...] = ()
    pg_only_indexes: tuple[str, ...] = ()
    missing_from_id_pk: tuple[str, ...] = ()
    extra_in_id_pk: tuple[str, ...] = ()
    missing_from_migrate_to_pg: tuple[str, ...] = ()

    @property
    def ok(self) -> bool:
        return not any(
            (
                self.sqlite_only_tables,
                self.pg_only_tables,
                self.column_diffs,
                self.sqlite_only_indexes,
                self.pg_only_indexes,
                self.missing_from_id_pk,
                self.extra_in_id_pk,
                self.missing_from_migrate_to_pg,
            )
        )


def _split_top_level(sql_body: str) -> list[str]:
    parts: list[str] = []
    buf: list[str] = []
    depth = 0
    in_single_quote = False
    for ch in sql_body:
        if ch == "'":
            in_single_quote = not in_single_quote
            buf.append(ch)
        elif in_single_quote:
            buf.append(ch)
        elif ch == "(":
            depth += 1
            buf.append(ch)
        elif ch == ")":
            depth -= 1
            buf.append(ch)
        elif ch == "," and depth == 0:
            item = "".join(buf).strip()
            if item:
                parts.append(item)
            buf = []
        else:
            buf.append(ch)
    tail = "".join(buf).strip()
    if tail:
        parts.append(tail)
    return parts


def parse_postgres_schema(schema_sql: str = pg.POSTGRES_SCHEMA) -> dict[str, Any]:
    """Parse table columns, BIGSERIAL `id` tables, and indexes from `pg.POSTGRES_SCHEMA`."""
    tables: dict[str, set[str]] = {}
    bigserial_id_tables: set[str] = set()
    for match in re.finditer(
        r"CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+(\w+)\s*\((.*?)\);",
        schema_sql,
        re.S | re.I,
    ):
        table = match.group(1).lower()
        cols: set[str] = set()
        for part in _split_top_level(match.group(2)):
            cleaned = re.sub(r"--[^\n]*", "", part).strip()
            if not cleaned:
                continue
            first = cleaned.split()[0].upper()
            if first in ("PRIMARY", "UNIQUE", "CHECK", "FOREIGN", "CONSTRAINT"):
                continue
            cols.add(cleaned.split()[0].lower())
            if re.match(r"id\s+BIGSERIAL\s+PRIMARY\s+KEY\b", cleaned, re.I):
                bigserial_id_tables.add(table)
        tables[table] = cols

    for match in re.finditer(
        r"ALTER\s+TABLE\s+(\w+)\s+ADD\s+COLUMN\s+IF\s+NOT\s+EXISTS\s+(\w+)",
        schema_sql,
        re.I,
    ):
        tables.setdefault(match.group(1).lower(), set()).add(match.group(2).lower())

    indexes = {
        name.lower()
        for name in re.findall(
            r"CREATE\s+(?:UNIQUE\s+)?INDEX\s+IF\s+NOT\s+EXISTS\s+(\w+)",
            schema_sql,
            re.I,
        )
    }
    return {
        "tables": tables,
        "bigserial_id_tables": bigserial_id_tables,
        "indexes": indexes,
    }


def inspect_sqlite_schema(db_path: str | None = None) -> dict[str, Any]:
    """Inspect core (non-FTS shadow, non-alembic) tables and indexes on SQLite."""
    if db_path is None:
        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "parity.db")
            db.init(path, "play")
            return inspect_sqlite_schema(path)
    con = db.connect(db_path)
    try:
        tables: dict[str, set[str]] = {}
        for (tbl,) in con.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
        ).fetchall():
            if re.search(r"_fts($|_)", tbl) or tbl == "alembic_version":
                continue
            tables[tbl.lower()] = {
                row["name"].lower() for row in con.execute(f"PRAGMA table_info({tbl})").fetchall()
            }
        indexes = {
            row[0].lower()
            for row in con.execute(
                "SELECT name FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%'"
            ).fetchall()
        }
        return {"tables": tables, "indexes": indexes}
    finally:
        con.close()


def check_schema_parity(sqlite_db_path: str | None = None) -> SchemaParityReport:
    """Compare initialized SQLite schema against `pg.POSTGRES_SCHEMA`, `db_adapter`, and `migrate_to_pg`."""
    sq = inspect_sqlite_schema(sqlite_db_path)
    pg_info = parse_postgres_schema()

    sq_tables: dict[str, set[str]] = sq["tables"]
    pg_tables: dict[str, set[str]] = pg_info["tables"]
    pg_bigserial: set[str] = pg_info["bigserial_id_tables"]

    sq_only = tuple(sorted(set(sq_tables) - set(pg_tables)))
    pg_only = tuple(sorted(set(pg_tables) - set(sq_tables)))
    col_diffs: dict[str, dict[str, list[str]]] = {}
    for tbl in sorted(set(sq_tables) & set(pg_tables)):
        s_miss = sorted(sq_tables[tbl] - pg_tables[tbl])
        p_miss = sorted(pg_tables[tbl] - sq_tables[tbl])
        if s_miss or p_miss:
            col_diffs[tbl] = {"sqlite_only": s_miss, "pg_only": p_miss}

    sq_idx: set[str] = sq["indexes"]
    pg_idx: set[str] = pg_info["indexes"] - PG_ONLY_SEARCH_INDEXES
    sq_only_idx = tuple(sorted(sq_idx - pg_idx))
    pg_only_idx = tuple(sorted(pg_idx - sq_idx))

    id_pk_set = {t.lower() for t in db_adapter.TABLES_WITH_ID_PK}
    missing_id_pk = tuple(sorted(pg_bigserial - id_pk_set))
    extra_id_pk = tuple(sorted(id_pk_set - pg_bigserial))
    missing_mig = tuple(sorted(set(pg_tables) - {t.lower() for t in migrate_to_pg.TABLES_IN_ORDER}))

    return SchemaParityReport(
        sqlite_table_count=len(sq_tables),
        pg_table_count=len(pg_tables),
        sqlite_only_tables=sq_only,
        pg_only_tables=pg_only,
        column_diffs=col_diffs,
        sqlite_only_indexes=sq_only_idx,
        pg_only_indexes=pg_only_idx,
        missing_from_id_pk=missing_id_pk,
        extra_in_id_pk=extra_id_pk,
        missing_from_migrate_to_pg=missing_mig,
    )
