"""Stage 3 stdlib tests: dual-dialect schema parity, Alembic baseline bridge, and zero-regex dialect helpers."""
from __future__ import annotations

import os
import pathlib
import sys
import tempfile
import types
import unittest

for _mod_name in ("fastapi", "pydantic", "cryptography", "cryptography.fernet", "pypdf", "httpx"):
    try:
        __import__(_mod_name)
    except ModuleNotFoundError:
        if _mod_name == "fastapi":
            _m = types.ModuleType("fastapi")
            _m.HTTPException = type("HTTPException", (Exception,), {})
            sys.modules.setdefault("fastapi", _m)
        elif _mod_name == "pydantic":
            _m = types.ModuleType("pydantic")
            _m.BaseModel = type("BaseModel", (), {})
            _m.Field = lambda *a, **k: None
            _m.ConfigDict = dict
            sys.modules.setdefault("pydantic", _m)
        elif _mod_name == "cryptography":
            sys.modules.setdefault("cryptography", types.ModuleType("cryptography"))
        elif _mod_name == "cryptography.fernet":
            _f = types.ModuleType("cryptography.fernet")
            _f.Fernet = type("Fernet", (), {"__init__": lambda self, k: None})
            _f.InvalidToken = type("InvalidToken", (Exception,), {})
            sys.modules.setdefault("cryptography.fernet", _f)
        elif _mod_name == "pypdf":
            _p = types.ModuleType("pypdf")
            _p.PdfReader = type("PdfReader", (), {})
            sys.modules.setdefault("pypdf", _p)
        elif _mod_name == "httpx":
            _h = types.ModuleType("httpx")
            _h.HTTPError = type("HTTPError", (Exception,), {})
            _h.TimeoutException = type("TimeoutException", (Exception,), {})
            _h.TransportError = type("TransportError", (Exception,), {})
            _h.get = lambda *a, **k: None
            _h.post = lambda *a, **k: None
            _h.request = lambda *a, **k: None
            _h.stream = lambda *a, **k: None
            sys.modules.setdefault("httpx", _h)

from app import db, db_adapter
from app.modules.clearing.infrastructure import SqlClearingRepository
from app.modules.trading.infrastructure import SqlTradingRepository
from app.platform.db import dialect
from app.platform.db.migrations import (
    BASELINE_REVISION,
    LEGACY_SCHEMA_VERSION,
    apply_baseline,
    current_alembic_version,
    stamp_legacy_sqlite_to_alembic,
)
from app.platform.db.schema_parity import check_schema_parity


class _RecordingPostgresConnection:
    """Minimal fake PostgreSQL connection recording emitted SQL without regex translation."""

    dialect = "postgres"

    def __init__(self, rows=None):
        self.queries: list[tuple[str, tuple]] = []
        self._rows = list(rows or [])

    def execute(self, sql: str, params=()):
        self.queries.append((sql, tuple(params)))
        rows = self._rows

        class _Cur:
            lastrowid = None

            def fetchone(self_inner):
                return rows[0] if rows else None

            def fetchall(self_inner):
                return list(rows)

        return _Cur()


class Stage3SchemaParityAndAlembicTests(unittest.TestCase):
    def test_sqlite_postgres_schema_parity_is_exact(self) -> None:
        report = check_schema_parity()
        self.assertEqual(report.sqlite_table_count, report.pg_table_count)
        self.assertEqual(report.sqlite_only_tables, ())
        self.assertEqual(report.pg_only_tables, ())
        self.assertEqual(report.column_diffs, {})
        self.assertEqual(report.sqlite_only_indexes, ())
        self.assertEqual(report.pg_only_indexes, ())
        self.assertEqual(report.missing_from_id_pk, ())
        self.assertEqual(report.extra_in_id_pk, ())
        self.assertEqual(report.missing_from_migrate_to_pg, ())
        self.assertTrue(report.ok)

    def test_push_outbox_not_in_tables_with_id_pk(self) -> None:
        # Regression guard: push_outbox has TEXT PK `event_id`, never BIGSERIAL `id`.
        self.assertNotIn("push_outbox", db_adapter.TABLES_WITH_ID_PK)
        self.assertNotIn("notifications", db_adapter.TABLES_WITH_ID_PK)
        self.assertNotIn("social_comments", db_adapter.TABLES_WITH_ID_PK)
        self.assertNotIn("social_messages", db_adapter.TABLES_WITH_ID_PK)

    def test_alembic_files_and_idempotent_legacy_sqlite_stamping(self) -> None:
        root = pathlib.Path(__file__).resolve().parent.parent
        self.assertTrue((root / "alembic.ini").is_file())
        self.assertTrue((root / "app/platform/db/migrations/env.py").is_file())
        self.assertTrue(
            (root / "app/platform/db/migrations/versions/0001_esekoko_baseline.py").is_file()
        )

        with tempfile.TemporaryDirectory() as tmp:
            path = os.path.join(tmp, "legacy.db")
            con = db.connect(path)
            try:
                # Fresh legacy db behind baseline must NOT be stamped prematurely
                con.execute(
                    "CREATE TABLE schema_migrations "
                    "(version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at REAL NOT NULL)"
                )
                con.execute(
                    "INSERT INTO schema_migrations VALUES (?, 'old', 1.0)",
                    (LEGACY_SCHEMA_VERSION - 1,),
                )
                self.assertFalse(stamp_legacy_sqlite_to_alembic(con))
                self.assertIsNone(current_alembic_version(con))

                # Upgrade to baseline stamps alembic_version cleanly and idempotently
                rev = apply_baseline(con, dialect="sqlite")
                self.assertEqual(rev, BASELINE_REVISION)
                self.assertEqual(current_alembic_version(con), BASELINE_REVISION)
                with db.tx(con):
                    self.assertFalse(stamp_legacy_sqlite_to_alembic(con))
                count = con.execute("SELECT COUNT(*) FROM alembic_version").fetchone()[0]
                self.assertEqual(count, 1)
                self.assertTrue(dialect.table_exists(con, "outbox_events"))
                self.assertFalse(dialect.table_exists(con, "no_such_table_xyz"))
            finally:
                con.close()

            # db.init also leaves alembic_version stamped at BASELINE_REVISION
            path2 = os.path.join(tmp, "init.db")
            db.init(path2, "play")
            con2 = db.connect(path2)
            try:
                self.assertEqual(current_alembic_version(con2), BASELINE_REVISION)
            finally:
                con2.close()


class Stage3DialectCleanRepositoryTests(unittest.TestCase):
    def test_dialect_helpers_emit_native_postgres_sql_without_regex(self) -> None:
        pg_con = _RecordingPostgresConnection(rows=[{"id": 77, "balance": 5000}])
        self.assertTrue(dialect.is_postgres(pg_con))
        self.assertEqual(dialect.placeholder(pg_con), "%s")

        new_id = dialect.insert_returning_id(pg_con, "orders", ("user_id", "qty"), (1, 10))
        self.assertEqual(new_id, 77)
        sql, params = pg_con.queries[-1]
        self.assertIn("VALUES (%s, %s) RETURNING id", sql)
        self.assertEqual(params, (1, 10))

        dialect.table_exists(pg_con, "outbox_events")
        self.assertIn("information_schema.tables", pg_con.queries[-1][0])

        dialect.lock_row_for_update(pg_con, "users", "id=?", (1,), columns="balance")
        self.assertTrue(pg_con.queries[-1][0].endswith("FOR UPDATE"))

        with self.assertRaises(ValueError):
            dialect.lock_for_update(pg_con, "not_a_real_table", "1=1")

    def test_repositories_issue_explicit_for_update_on_postgres(self) -> None:
        pg_con = _RecordingPostgresConnection(
            rows=[{"id": 9, "balance": 1200, "status": "pending", "direction": "deposit", "amount": 500, "user_id": 1, "reference": "r1"}]
        )
        uow = types.SimpleNamespace(con=pg_con)

        trading_repo = SqlTradingRepository()
        self.assertEqual(trading_repo.get_user_balance(uow, 1), 1200)
        self.assertTrue(pg_con.queries[-1][0].endswith("FOR UPDATE"))

        trading_repo.list_matching_makers(uow, market_id=5, side="no", min_price=40)
        self.assertTrue(pg_con.queries[-1][0].endswith("FOR UPDATE"))

        clearing_repo = SqlClearingRepository()
        payment = clearing_repo.get_pending_payment(uow, 9)
        self.assertIsNotNone(payment)
        self.assertTrue(pg_con.queries[-1][0].endswith("FOR UPDATE"))


if __name__ == "__main__":
    unittest.main()
