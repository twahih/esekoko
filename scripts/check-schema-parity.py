#!/usr/bin/env python3
"""Verify full schema parity across SQLite, PostgreSQL, db_adapter, and migrate_to_pg."""
from __future__ import annotations

import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.platform.db.schema_parity import check_schema_parity


def main() -> int:
    report = check_schema_parity()
    print(f"Schema parity check (SQLite={report.sqlite_table_count} core tables, PG={report.pg_table_count} tables):")
    print(f"  Status                 : {'OK' if report.ok else 'DRIFT DETECTED'}")
    print(f"  SQLite-only tables     : {list(report.sqlite_only_tables)}")
    print(f"  PG-only tables         : {list(report.pg_only_tables)}")
    print(f"  Column diffs           : {report.column_diffs}")
    print(f"  SQLite-only indexes    : {list(report.sqlite_only_indexes)}")
    print(f"  PG-only indexes        : {list(report.pg_only_indexes)}")
    print(f"  Missing TABLES_WITH_ID : {list(report.missing_from_id_pk)}")
    print(f"  Extra TABLES_WITH_ID   : {list(report.extra_in_id_pk)}")
    print(f"  Missing migrate_to_pg  : {list(report.missing_from_migrate_to_pg)}")
    return 0 if report.ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
