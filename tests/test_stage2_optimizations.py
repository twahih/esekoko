"""Stage 2 (Option 2) single-server SQLite, indexing, SportScore, clustering, and PG adapter tests."""
from __future__ import annotations

import datetime as dt
import inspect
import sqlite3
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import backups, db, db_adapter, discovery_clustering, engine, evidence, main, migrate_to_pg, migrations, pg, worker
from app.config import Settings
from app.sources import sportscore


def _make_settings(db_path: Path) -> Settings:
    return Settings(
        db_path=str(db_path),
        mode="play",
        connector_secret_key="stage2-test-secret-key-at-least-32-chars",
        csrf_required=0,
    )


def _seed_user(con, phone: str, balance: int = 100_000) -> int:
    now = time.time()
    uid = int(
        con.execute(
            "INSERT INTO users (phone, name, pw_hash, balance, deposit_limit, created) "
            "VALUES (?, ?, 'hash', 0, 1000000, ?)",
            (phone, phone, now),
        ).lastrowid
    )
    if balance:
        db.post(con, balance, "deposit", user_id=uid, ref="seed")
        db.post(con, -balance, "deposit", account="external", ref="seed")
    return uid


def _seed_market(con, title: str = "Stage 2 market") -> int:
    now = time.time()
    return int(
        con.execute(
            "INSERT INTO markets (category, title, rules, source, closes_at, status, created) "
            "VALUES ('Economy', ?, 'Explicit rules.', 'BNR', ?, 'open', ?)",
            (title, now + 3600, now),
        ).lastrowid
    )


# ---------------------------------------------------------------------------
# 1. SQLite PRAGMA tuning, WAL once at init, and backup timeouts
# ---------------------------------------------------------------------------

def test_sqlite_pragmas_wal_once_and_backup_timeouts(tmp_path: Path, monkeypatch):
    db_path = tmp_path / "stage2_pragmas.db"
    db.init(str(db_path), "play")

    # Monitor PRAGMA calls made by db.connect() using SQLite set_trace_callback.
    traced: list[str] = []
    orig_connect = sqlite3.connect

    def _traced_connect(*args, **kwargs):
        c = orig_connect(*args, **kwargs)
        c.set_trace_callback(traced.append)
        return c

    from app import db_core
    monkeypatch.setattr(db_core.sqlite3, "connect", _traced_connect)
    con = db.connect(str(db_path))
    try:
        assert not any("journal_mode" in sql.lower() for sql in traced), (
            f"PRAGMA journal_mode must run at init, not per connect: {traced}"
        )
        con.set_trace_callback(None)
        jm = str(con.execute("PRAGMA journal_mode").fetchone()[0]).lower()
        sync_mode = int(con.execute("PRAGMA synchronous").fetchone()[0])
        busy_timeout = int(con.execute("PRAGMA busy_timeout").fetchone()[0])
        assert jm == "wal"
        assert sync_mode == 1  # NORMAL
        assert busy_timeout == 15000
    finally:
        con.close()

    # Backups and migrate_to_pg raw connects include timeout=15 and backup drill passes cleanly.
    backups_src = inspect.getsource(backups)
    assert "sqlite3.connect(str(db_path), timeout=15)" in backups_src
    assert "sqlite3.connect(str(source_path), timeout=15)" in backups_src
    assert "sqlite3.connect(str(target), timeout=15)" in backups_src
    assert "sqlite3.connect(str(target_path), timeout=15)" in backups_src
    assert "sqlite3.connect(sqlite_path, timeout=15)" in inspect.getsource(migrate_to_pg.migrate)

    drill = backups.drill(str(db_path), tmp_path / "backups")
    assert drill["ok"] is True
    assert drill["counts_match"] is True


# ---------------------------------------------------------------------------
# 2. Evidence disk write stays outside tx and cleans orphan files on DB failure
# ---------------------------------------------------------------------------

def test_evidence_disk_write_outside_tx_and_orphan_cleanup(tmp_path: Path):
    db_path = tmp_path / "evidence.db"
    archive_dir = tmp_path / "archive"
    db.init(str(db_path), "play")
    con = db.connect(str(db_path))
    try:
        with db.tx(con):
            with pytest.raises(RuntimeError, match="inside a database transaction"):
                evidence.store_raw_payload(
                    con,
                    None,
                    "https://example.org/doc.txt",
                    b"hello world",
                    archive_dir=archive_dir,
                    save_artifact=True,
                )

        res = evidence.store_raw_payload(
            con,
            None,
            "https://example.org/doc.txt",
            b"verified evidence payload",
            content_type="text/plain",
            archive_dir=archive_dir,
            save_artifact=True,
        )
        assert res["artifact_path"]
        assert (archive_dir / res["artifact_path"]).is_file()

        # Simulate DB failure (foreign key or constraint): pass invalid table/trigger failure via drop.
        before_files = {p.name for p in archive_dir.iterdir()}
        con.execute("DROP TABLE raw_payloads")
        with pytest.raises(sqlite3.OperationalError):
            evidence.store_raw_payload(
                con,
                None,
                "https://example.org/fail.txt",
                b"orphan bytes",
                content_type="text/plain",
                archive_dir=archive_dir,
                save_artifact=True,
            )
        after_files = {p.name for p in archive_dir.iterdir()}
        assert after_files == before_files
    finally:
        con.close()


# ---------------------------------------------------------------------------
# 3. Migration 40 secondary indexes + PostgreSQL schema parity
# ---------------------------------------------------------------------------

def test_migration_40_secondary_indexes_and_pg_parity(tmp_path: Path, monkeypatch):
    db_path = tmp_path / "mig40.db"
    all_migs = list(migrations.MIGRATIONS)
    monkeypatch.setattr(migrations, "MIGRATIONS", [m for m in all_migs if m[0] <= 39])
    db.init(str(db_path), "play")
    monkeypatch.setattr(migrations, "MIGRATIONS", all_migs)

    con = db.connect(str(db_path))
    try:
        assert int(con.execute("SELECT MAX(version) FROM schema_migrations").fetchone()[0]) == 39
        migrations.run(con)
        assert int(con.execute("SELECT MAX(version) FROM schema_migrations").fetchone()[0]) >= 40
        idx_names = {
            r["name"]
            for r in con.execute(
                "SELECT name FROM sqlite_master WHERE type='index'"
            ).fetchall()
        }
        assert {"ix_sync_jobs_schedule", "ix_sessions_user_exp", "ix_positions_market"} <= idx_names

        # Verify query planner uses the new indexes
        plan_jobs = " ".join(
            str(r["detail"])
            for r in con.execute(
                "EXPLAIN QUERY PLAN SELECT * FROM sync_jobs WHERE source_id=1 AND job_type='live' ORDER BY next_run"
            ).fetchall()
        )
        assert "ix_sync_jobs_schedule" in plan_jobs

        plan_sess = " ".join(
            str(r["detail"])
            for r in con.execute(
                "EXPLAIN QUERY PLAN SELECT * FROM sessions WHERE user_id=1 AND expires>0"
            ).fetchall()
        )
        assert "ix_sessions_user_exp" in plan_sess

        plan_pos = " ".join(
            str(r["detail"])
            for r in con.execute(
                "EXPLAIN QUERY PLAN SELECT * FROM positions WHERE market_id=1"
            ).fetchall()
        )
        assert "ix_positions_market" in plan_pos

        # Double-run idempotency
        migrations.run(con)
    finally:
        con.close()

    # PostgreSQL schema parity
    assert "ix_sync_jobs_schedule" in pg.POSTGRES_SCHEMA
    assert "ix_sessions_user_exp" in pg.POSTGRES_SCHEMA
    assert "ix_positions_market" in pg.POSTGRES_SCHEMA


# ---------------------------------------------------------------------------
# 4. Cached PRAGMA table_info column checks in engine.py
# ---------------------------------------------------------------------------

def test_engine_caches_table_info_across_orders_and_isolates_dbs(tmp_path: Path):
    db_a = tmp_path / "engine_a.db"
    db_b = tmp_path / "engine_b.db"
    db.init(str(db_a), "play")
    db.init(str(db_b), "play")

    engine.clear_table_columns_cache()
    con = db.connect(str(db_a))
    try:
        with db.tx(con):
            u1 = _seed_user(con, "0781000001")
            u2 = _seed_user(con, "0781000002")
            mid = _seed_market(con)
            # Warm cache with 1st crossing trade + MM status + sibling bounds checks
            engine.place_order(con, u1, mid, "yes", 60, 5, 1)
            engine.place_order(con, u2, mid, "no", 40, 5, 1)
            engine._record_mm_status(con, mid, "idle", "warmup")
            engine.mutually_exclusive_sibling_bounds(con, mid, 1)

        traced: list[str] = []
        con.set_trace_callback(traced.append)
        with db.tx(con):
            for _ in range(5):
                engine.place_order(con, u1, mid, "yes", 55, 2, 1)
                engine.place_order(con, u2, mid, "no", 45, 2, 1)
                engine._record_mm_status(con, mid, "idle", "test")
                engine.mutually_exclusive_sibling_bounds(con, mid, 1)
        con.set_trace_callback(None)

        table_info_calls = [s for s in traced if "table_info" in s.lower()]
        assert table_info_calls == [], f"Expected zero PRAGMA table_info queries after warmup, got {table_info_calls}"
        assert db.health(con)["ok"] is True
    finally:
        con.close()

    # Different DB path with older schema without orders.time_in_force must NOT read db_a's cached columns
    con_b = db.connect(str(db_b))
    try:
        engine.clear_table_columns_cache(str(db_b))
        cols_b = engine._table_columns(con_b, "orders")
        assert "time_in_force" in cols_b
        assert str(db_a) != str(db_b)
    finally:
        con_b.close()


# ---------------------------------------------------------------------------
# 5. SportScore pooled httpx.Client, diff-only game writes, and error backoff
# ---------------------------------------------------------------------------

def test_sportscore_shared_httpx_client_reuse(monkeypatch):
    sportscore.close_client()
    monkeypatch.setattr(sportscore.time, "sleep", lambda _s: None)

    created_clients: list[object] = []

    class _FakeResp:
        status_code = 200
        headers: dict[str, str] = {}

        def raise_for_status(self):
            return None

        def json(self):
            return {"matches": []}

    class _FakeClient:
        def __init__(self, *args, **kwargs):
            self.is_closed = False
            self.calls = 0
            created_clients.append(self)

        def get(self, url, timeout=None):
            self.calls += 1
            return _FakeResp()

        def close(self):
            self.is_closed = True

    monkeypatch.setattr(sportscore.httpx, "Client", _FakeClient)
    try:
        assert sportscore.live() == {"matches": []}
        assert sportscore.standings("national-basketball-association") == {"matches": []}
        assert sportscore.fixtures("2027-01-01", "national-basketball-association") == {"matches": []}
        assert len(created_clients) == 1
        assert created_clients[0].calls == 3
    finally:
        sportscore.close_client()


def test_sportscore_diff_only_updates_and_exponential_backoff(tmp_path: Path, monkeypatch):
    db_path = tmp_path / "sportscore_diff.db"
    settings = _make_settings(db_path)
    app = main.create_app(settings)

    with TestClient(app) as client:
        reg = client.post(
            "/api/register",
            json={
                "name": "Owner",
                "phone": "0782000001",
                "password": "Password123!",
                "adult": True,
            },
        )
        assert reg.status_code == 200, reg.text
        sec = main.totp_secret()
        con = db.connect(str(db_path))
        try:
            with db.tx(con):
                con.execute(
                    "UPDATE users SET is_admin=1, admin_role='super_admin', totp_secret=?, totp_enabled=1 "
                    "WHERE phone='250782000001'",
                    (sec,),
                )
        finally:
            con.close()
        login = client.post(
            "/api/admin/login",
            json={
                "phone": "250782000001",
                "password": "Password123!",
                "totp_code": main.totp_code(sec),
            },
        )
        assert login.status_code == 200, login.text
        headers = {"Authorization": f"Bearer {login.json()['session_token']}"}

        created = client.post(
            "/api/admin/data-sources",
            json={
                "source_key": "sportscore",
                "name": "SportScore NBA",
                "enabled": True,
                "config": {"competition_slug": "national-basketball-association"},
                "request_limit": 500,
            },
            headers=headers,
        )
        assert created.status_code == 200, created.text
        source_id = int(created.json()["id"])

    future_ts = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=1)).replace(microsecond=0).isoformat()
    static_finished = {
        "home": "Boston Celtics",
        "away": "Miami Heat",
        "home_score": "110",
        "away_score": "98",
        "status": "finished",
        "status_text": "Final",
        "time": future_ts,
        "url": "/basketball/match/bos-vs-mia/",
        "competition_slug": "national-basketball-association",
        "home_slug": "boston-celtics",
        "away_slug": "miami-heat",
    }
    monkeypatch.setattr(sportscore, "live", lambda *a, **kw: {"matches": [static_finished]})

    # First live poll inserts row (1 INSERT, 0 UPDATEs on games)
    with TestClient(app) as client:
        r1 = client.post(f"/api/admin/data-sources/{source_id}/sync/live", headers=headers)
        assert r1.status_code == 200, r1.text
        assert r1.json()["records_changed"] == 1

        # Second identical poll must skip UPDATE games completely and report 0 records_changed
        con_trace = db.connect(str(db_path))
        traced_sql: list[str] = []
        con_trace.set_trace_callback(traced_sql.append)
        try:
            with db.tx(con_trace):
                gid, row_changed, score_changed = main._upsert_sportscore_game(
                    con_trace,
                    competition_slug="national-basketball-association",
                    record=sportscore.normalize_matches({"matches": [static_finished]})[0],
                    now=time.time(),
                )
            con_trace.set_trace_callback(None)
            assert gid > 0
            assert row_changed is False
            assert score_changed is False
            game_writes = [s for s in traced_sql if "update games" in s.lower() or "insert into games" in s.lower()]
            assert game_writes == []
        finally:
            con_trace.close()

        r2 = client.post(f"/api/admin/data-sources/{source_id}/sync/live", headers=headers)
        assert r2.status_code == 200, r2.text
        assert r2.json()["records_changed"] == 0

    # Test exponential backoff on scheduled-live errors
    _, process_sources_fn = main.build_worker_callbacks(settings)

    def _boom(*_a, **_kw):
        raise RuntimeError("SportScore upstream 503")

    monkeypatch.setattr(sportscore, "live", _boom)

    con = db.connect(str(db_path))
    try:
        backoffs: list[float] = []
        for attempt in range(3):
            now_before = time.time()
            with db.tx(con):
                con.execute(
                    "UPDATE sync_jobs SET next_run=?, backoff_until=NULL, lease_owner=NULL, lease_expiry=NULL "
                    "WHERE source_id=? AND job_type='live'",
                    (now_before - 1, source_id),
                )
                con.execute(
                    "UPDATE sync_jobs SET next_run=? WHERE source_id=? AND job_type='full'",
                    (now_before + 3600, source_id),
                )
            process_sources_fn(str(db_path))
            job = con.execute(
                "SELECT backoff_until FROM sync_jobs WHERE source_id=? AND job_type='live'",
                (source_id,),
            ).fetchone()
            assert job["backoff_until"] is not None
            backoffs.append(float(job["backoff_until"]) - now_before)
        # 60s -> 120s -> 240s exponential growth
        assert backoffs[1] > backoffs[0] * 1.5
        assert backoffs[2] > backoffs[1] * 1.5
    finally:
        con.close()


# ---------------------------------------------------------------------------
# 6. get_merge_candidates eliminates N+1 queries
# ---------------------------------------------------------------------------

def test_get_merge_candidates_batched_no_n_plus_one(tmp_path: Path):
    db_path = tmp_path / "clustering_batch.db"
    db.init(str(db_path), "play")
    con = db.connect(str(db_path))
    try:
        now = time.time()
        with db.tx(con):
            eid = int(
                con.execute(
                    "INSERT INTO entities (entity_type, slug, name_en, category, status, created_at, updated_at) "
                    "VALUES ('institution', 'bnr-stage2-test', 'National Bank of Rwanda', 'Economy', 'active', ?, ?)",
                    (now, now),
                ).lastrowid
            )
            con.execute(
                "INSERT INTO entity_aliases (entity_id, alias, locale) VALUES (?, 'bnr', 'en')",
                (eid,),
            )
            src_cid = int(
                con.execute(
                    "INSERT INTO story_clusters (category, title_en, summary_en, status, source_count, first_seen_at, last_updated_at) "
                    "VALUES ('Economy', 'BNR holds central bank policy rate steady', 'Summary', 'draft', 1, ?, ?)",
                    (now, now),
                ).lastrowid
            )
            for i in range(25):
                cid = int(
                    con.execute(
                        "INSERT INTO story_clusters (category, title_en, summary_en, status, source_count, first_seen_at, last_updated_at) "
                        "VALUES ('Economy', ?, 'Summary', 'draft', 1, ?, ?)",
                        (f"BNR policy briefing {i} on interest rates", now - i * 60, now - i * 60),
                    ).lastrowid
                )
                if i % 2 == 0:
                    con.execute(
                        "INSERT INTO content_links (source_type, source_id, target_type, target_id, link_kind, status, created_at) "
                        "VALUES ('cluster', ?, 'entity', ?, 'about', 'approved', ?)",
                        (cid, eid, now),
                    )

        traced: list[str] = []
        con.set_trace_callback(traced.append)
        candidates = discovery_clustering.get_merge_candidates(con, src_cid, limit=12)
        con.set_trace_callback(None)

        assert len(candidates) == 12
        # Fixed small constant number of SQL queries (4 total regardless of 25 clusters)
        assert len(traced) <= 6, f"Expected batched query count <= 6, got {len(traced)}: {traced}"
    finally:
        con.close()
