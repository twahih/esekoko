"""M6 PostgreSQL request-path adapter and parity tests.

Offline unit tests always run without PostgreSQL installed. Live PostgreSQL 16
concurrency, trigger, and request-path tests run whenever `TEST_DATABASE_URL` is
configured in the environment.
"""
from __future__ import annotations

import os
import re
import threading
import time

import pytest

from app import db, db_adapter, pg
from app.config import Settings


class _FakeCursor:
    def __init__(self, rows=None, rowcount=0):
        self.rows = rows or []
        self.rowcount = rowcount
        self.description = [("id",)] if rows else None
        self.last_query = None
        self.last_params = None

    def execute(self, sql, params=None):
        self.last_query = sql
        self.last_params = params

    def fetchall(self):
        return list(self.rows)

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc, tb):
        return False


class _FakeRawCon:
    def __init__(self):
        self.queries = []
        self.commits = 0
        self.rollbacks = 0

    def cursor(self):
        con = self

        class _RecordingCursor(_FakeCursor):
            def execute(self, sql, params=None):
                con.queries.append((sql, params))
                self.last_query = sql
                self.last_params = params
                if "RETURNING id" in sql:
                    self.description = [("id",)]
                    self.rows = [{"id": 42}]
                    self.rowcount = 1
                elif sql.strip().upper().startswith("SELECT"):
                    self.description = [("name",)]
                    self.rows = [{"name": "id"}]
                    self.rowcount = 1
                else:
                    self.description = None
                    self.rows = []
                    self.rowcount = 1

        return _RecordingCursor()

    def commit(self):
        self.commits += 1

    def rollback(self):
        self.rollbacks += 1

    def close(self):
        pass


def test_translate_sql_placeholders_and_sqlite_idioms():
    # Leaves ? inside single-quoted string literals untouched.
    sql, override = db_adapter.translate_sql(
        "SELECT * FROM markets WHERE title='Ready?' AND status=? AND category=?"
    )
    assert override is None
    assert sql == "SELECT * FROM markets WHERE title='Ready?' AND status=%s AND category=%s"

    # INSERT OR IGNORE -> ON CONFLICT DO NOTHING (once).
    sql, override = db_adapter.translate_sql(
        "INSERT OR IGNORE INTO watchlist (user_id, market_id, created) VALUES (?, ?, ?)"
    )
    assert override is None
    assert sql == (
        "INSERT INTO watchlist (user_id, market_id, created) "
        "VALUES (%s, %s, %s) ON CONFLICT DO NOTHING"
    )

    # Does not duplicate ON CONFLICT if already supplied.
    sql, _ = db_adapter.translate_sql(
        "INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?) ON CONFLICT (key) DO NOTHING"
    )
    assert sql.count("ON CONFLICT") == 1

    # PRAGMA table_info -> parameterized information_schema query.
    sql, override = db_adapter.translate_sql("PRAGMA table_info(sessions)")
    assert override == ("sessions",)
    assert "information_schema.columns" in sql
    assert "table_name = %s" in sql

    # PRAGMA journal_mode / integrity_check / BEGIN IMMEDIATE.
    sql_jm, override_jm = db_adapter.translate_sql("PRAGMA journal_mode")
    assert override_jm == ()
    assert "wal_level" in sql_jm

    sql_ic, override_ic = db_adapter.translate_sql("PRAGMA integrity_check")
    assert override_ic == ()
    assert "'ok'" in sql_ic

    sql_bi, _ = db_adapter.translate_sql("BEGIN IMMEDIATE")
    assert sql_bi == "BEGIN"

    # SQLite dialect is a no-op pass-through.
    orig = "SELECT * FROM users WHERE id=?"
    assert db_adapter.translate_sql(orig, dialect="sqlite") == (orig, None)


def test_compat_row_and_cursor_result_semantics():
    row = db_adapter.CompatRow({"id": 7, "name": "Kigali", "balance": 1000})
    assert row["id"] == 7
    assert row[0] == 7
    assert row[1] == "Kigali"
    assert row[:2] == (7, "Kigali")
    assert "name" in row
    assert "missing" not in row
    assert row.get("missing", "fallback") == "fallback"
    assert list(row.keys()) == ["id", "name", "balance"]
    assert list(row.values()) == [7, "Kigali", 1000]
    assert len(row) == 3

    cur = db_adapter.CursorResult([row, db_adapter.CompatRow({"id": 8})], rowcount=2, lastrowid=8)
    assert cur.lastrowid == 8
    assert cur.rowcount == 2
    assert cur.fetchone()["id"] == 7
    assert [r["id"] for r in cur.fetchall()] == [8]
    assert cur.fetchone() is None


def test_adapter_returning_id_and_advisory_lock_and_allowlist():
    raw = _FakeRawCon()
    con = db_adapter.PostgresConnectionAdapter(raw)

    # BEGIN IMMEDIATE translates to BEGIN (row-level FOR UPDATE locking, zero global advisory lock).
    with db_adapter.write_tx(con):
        res = con.execute(
            "INSERT INTO admin_audit (actor_id, action, target_type, details, created) VALUES (?,?,?,?,?)",
            (1, "test", "system", "{}", time.time()),
        )
        assert res.lastrowid == 42
        cols = db_adapter.table_columns(con, "sessions")
        assert "id" in cols
        db_adapter.lock_rows_for_update(con, "users", "id = ?", (1,))

    assert any(q[0] == "BEGIN" for q in raw.queries)
    assert not any("pg_advisory_xact_lock" in q[0] for q in raw.queries)
    assert any("RETURNING id" in q[0] for q in raw.queries)
    assert any("FOR UPDATE" in q[0] for q in raw.queries)
    assert raw.commits == 1
    assert raw.rollbacks == 0

    # Non-allowlisted tables are rejected before building SQL.
    with pytest.raises(ValueError):
        db_adapter.lock_rows_for_update(con, "users; DROP TABLE users", "1=1")

    # No RETURNING id appended for tables without serial id or with ON CONFLICT.
    assert db_adapter._should_append_returning_id("INSERT INTO meta (key, value) VALUES (%s, %s)") is False
    assert db_adapter._should_append_returning_id(
        "INSERT INTO users (phone) VALUES (%s) ON CONFLICT DO NOTHING"
    ) is False
    assert db_adapter._should_append_returning_id(
        "INSERT INTO users (phone) VALUES (%s) RETURNING id"
    ) is False


def test_postgres_schema_covers_bigserial_tables_and_step_up_column():
    # Every BIGSERIAL PRIMARY KEY table in POSTGRES_SCHEMA must be listed in TABLES_WITH_ID_PK.
    bigserial_tables = set(
        re.findall(
            r"CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+(\w+)\s*\(\s*id\s+BIGSERIAL\s+PRIMARY\s+KEY",
            pg.POSTGRES_SCHEMA,
            re.IGNORECASE,
        )
    )
    assert bigserial_tables, "Expected BIGSERIAL tables in POSTGRES_SCHEMA"
    missing = bigserial_tables - db_adapter.TABLES_WITH_ID_PK
    assert not missing, f"Tables missing from TABLES_WITH_ID_PK: {sorted(missing)}"

    # Migration 25 parity: sessions.admin_2fa_verified_at must exist in PG schema.
    sessions_block = re.search(
        r"CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+sessions\s*\((.*?)\);",
        pg.POSTGRES_SCHEMA,
        re.DOTALL | re.IGNORECASE,
    )
    assert sessions_block is not None
    assert "admin_2fa_verified_at" in sessions_block.group(1)


def test_settings_validate_postgres_backend(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("PG_HOST", raising=False)

    # Missing DSN fails loudly.
    bad = Settings(db_backend="postgres", mode="play")
    with pytest.raises(RuntimeError, match="DATABASE_URL|PG_HOST"):
        bad.validate()

    # Providing DATABASE_URL satisfies validation (no longer hard-blocked).
    monkeypatch.setenv("DATABASE_URL", "postgresql://esekoko:secret@localhost:5432/esekoko")
    good = Settings(db_backend="postgres", mode="play")
    good.validate()


@pytest.mark.skipif(not os.getenv("TEST_DATABASE_URL"), reason="TEST_DATABASE_URL not set")
def test_live_postgres_schema_triggers_and_concurrency():
    dsn = os.environ["TEST_DATABASE_URL"]
    raw = pg.connect(dsn)
    try:
        pg.init_schema(raw)
    finally:
        raw.close()

    con = db_adapter.open_postgres_connection(dsn)
    try:
        cols = db_adapter.table_columns(con, "sessions")
        assert "admin_2fa_verified_at" in cols

        phone = f"250789{int(time.time() * 1000) % 1000000:06d}"
        with db_adapter.write_tx(con):
            uid = con.execute(
                "INSERT INTO users (phone, name, pw_hash, balance, deposit_limit, excluded_until, created) "
                "VALUES (?, ?, ?, ?, ?, ?, ?)",
                (phone, "PG Test", "hash", 10_000, 100_000, 0, time.time()),
            ).lastrowid
            assert uid is not None
            lid = con.execute(
                "INSERT INTO ledger (user_id, account, amount, kind, ref, created) VALUES (?,?,?,?,?,?)",
                (uid, "user", 10_000, "deposit", f"pg-dep-{uid}", time.time()),
            ).lastrowid
            assert lid is not None

        # Append-only trigger rejects UPDATE / DELETE on ledger.
        with pytest.raises(Exception, match="append-only"):
            con.execute("UPDATE ledger SET amount = 0 WHERE id = ?", (lid,))
        con.rollback()
        with pytest.raises(Exception, match="append-only"):
            con.execute("DELETE FROM ledger WHERE id = ?", (lid,))
        con.rollback()

        # Concurrent debits serialized through write_tx + lock_rows_for_update never go negative.
        errors = []
        debited = []

        def _debit():
            worker = db_adapter.open_postgres_connection(dsn)
            try:
                with db_adapter.write_tx(worker):
                    rows = db_adapter.lock_rows_for_update(worker, "users", "id = ?", (uid,))
                    bal = int(rows[0]["balance"])
                    if bal >= 6_000:
                        worker.execute("UPDATE users SET balance = balance - 6000 WHERE id = ?", (uid,))
                        debited.append(1)
            except Exception as exc:
                errors.append(exc)
            finally:
                worker.close()

        t1 = threading.Thread(target=_debit)
        t2 = threading.Thread(target=_debit)
        t1.start()
        t2.start()
        t1.join()
        t2.join()
        assert not errors, errors
        assert len(debited) == 1
        final_bal = int(con.execute("SELECT balance FROM users WHERE id = ?", (uid,)).fetchone()["balance"])
        assert final_bal == 4_000
    finally:
        con.close()


def test_sqlite_health_reports_m6_integration_honestly(tmp_path):
    from fastapi.testclient import TestClient
    from app import main

    path = str(tmp_path / "m6.db")
    settings = Settings(db_path=path, mode="play", csrf_required=0, backup_directory=str(tmp_path / "b"))
    app = main.create_app(settings)
    client = TestClient(app)
    res = client.post("/api/register", json={
        "phone": "0782600001", "name": "Owner", "password": "password1", "adult": True,
    })
    assert res.status_code == 200
    con = db.connect(path)
    secret = main.totp_secret()
    con.execute(
        "UPDATE users SET is_admin=1,admin_role='owner',totp_secret=?,totp_enabled=1 WHERE phone='250782600001'",
        (secret,),
    )
    con.commit()
    con.close()
    assert client.post("/api/admin/login", json={
        "phone": "250782600001", "password": "password1", "totp_code": main.totp_code(secret),
    }).status_code == 200

    body = client.get("/api/admin/health/postgres").json()
    assert body["active_backend"] == "sqlite"
    assert body["capabilities"]["request_path_integrated"] is True
    assert body["capabilities"]["concurrency_verified_on_pg"] is False
    assert "password" not in str(body).lower()
    assert "postgresql://" not in str(body).lower()
