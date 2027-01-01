"""Regression tests for the 7-part operational & Control Centre remediation."""
from __future__ import annotations

import os
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import (
    ai_pipeline,
    connectors,
    db,
    env_loader,
    main,
    migrations,
    secrets_tool,
)
from app.config import Settings
from app.sources import rss_atom, runner, youtube_api


SAMPLE_RSS_XML = """<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Rwanda Dispatch</title>
    <link>https://example.com/</link>
    <item>
      <title>Kigali export corridor expands capacity</title>
      <link>https://example.com/news/export-corridor</link>
      <guid>item-export-1</guid>
      <pubDate>Tue, 29 Dec 2026 09:00:00 GMT</pubDate>
      <description>Kigali regional export logistics hub opens new cold-chain facility.</description>
    </item>
    <item>
      <title>Rwanda tech hub announces regional fund</title>
      <link>https://example.com/news/tech-hub-fund</link>
      <guid>item-tech-2</guid>
      <pubDate>Tue, 29 Dec 2026 08:00:00 GMT</pubDate>
      <description>Startups across Kigali gain access to seed grants for agritech.</description>
    </item>
  </channel>
</rss>
"""


def _setup_app(tmp_path: Path, **extra):
    path = str(tmp_path / "ops_remediation.db")
    bdir = str(tmp_path / "backups")
    settings = Settings(
        db_path=path,
        mode="play",
        csrf_required=0,
        backup_directory=bdir,
        admin_step_up_ttl_seconds=300,
        **extra,
    )
    app = main.create_app(settings)
    return path, bdir, settings, app


def _make_admin(path: str, app, phone: str, role: str, name: str = "Admin", *, step_up: bool = True):
    client = TestClient(app)
    res = client.post(
        "/api/register",
        json={"phone": phone, "name": name, "password": "password1", "adult": True},
    )
    assert res.status_code == 200, res.text
    norm_phone = res.json()["phone"] if "phone" in res.json() else f"250{phone.lstrip('0')}"
    con = db.connect(path)
    secret = main.totp_secret()
    con.execute(
        "UPDATE users SET is_admin=1,admin_role=?,totp_secret=?,totp_enabled=1 WHERE phone=?",
        (role, secret, norm_phone),
    )
    con.commit()
    user_id = int(con.execute("SELECT id FROM users WHERE phone=?", (norm_phone,)).fetchone()[0])
    con.close()
    login = client.post(
        "/api/admin/login",
        json={"phone": norm_phone, "password": "password1", "totp_code": main.totp_code(secret)},
    )
    assert login.status_code == 200, login.text
    if step_up:
        su = client.post("/api/admin/totp/step-up", json={"code": main.totp_code(secret)})
        assert su.status_code == 200, su.text
    return client, user_id


def _register_user(app, phone: str, name: str = "Reader"):
    client = TestClient(app)
    res = client.post(
        "/api/register",
        json={"phone": phone, "name": name, "password": "password1", "adult": True},
    )
    assert res.status_code == 200, res.text
    return client


def test_rss_scheduling_upgrade_manual_and_pruning(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(connectors, "safe_url", lambda url: url)
    path, _, settings, app = _setup_app(tmp_path)
    admin, _ = _make_admin(path, app, "0780000101", "super_admin")

    # 1. Create RSS source -> automatically creates 1800s discovery_poll sync_jobs row
    add_res = admin.post(
        "/api/admin/v2/discovery/sources",
        json={
            "name": "Example Dispatch",
            "feed_url": "https://feeds.example.org/rss.xml",
            "feed_kind": "official_rss",
            "publisher_name": "Example Dispatch",
            "default_category": "Economy",
            "language": "en",
            "reason": "Test RSS scheduling",
        },
    )
    assert add_res.status_code == 200, add_res.text
    source_id = add_res.json()["id"]

    con = db.connect(path)
    try:
        job = con.execute(
            "SELECT * FROM sync_jobs WHERE source_id=? AND job_type='discovery_poll'",
            (source_id,),
        ).fetchone()
        assert job is not None
        assert int(job["schedule_seconds"]) == 1800
    finally:
        con.close()

    # 2. Edit poll interval to 600s -> updates sync_jobs
    up1 = admin.patch(
        f"/api/admin/v2/discovery/sources/{source_id}",
        json={"poll_interval_seconds": 600, "reason": "Tighten schedule"},
    )
    assert up1.status_code == 200, up1.text
    con = db.connect(path)
    try:
        job = con.execute(
            "SELECT schedule_seconds FROM sync_jobs WHERE source_id=? AND job_type='discovery_poll'",
            (source_id,),
        ).fetchone()
        assert job is not None and int(job["schedule_seconds"]) == 600
    finally:
        con.close()

    # 3. Edit poll interval to 0 (Manual) -> removes sync_jobs and marks schedule_mode='manual'
    up2 = admin.patch(
        f"/api/admin/v2/discovery/sources/{source_id}",
        json={"poll_interval_seconds": 0, "reason": "Switch to manual"},
    )
    assert up2.status_code == 200, up2.text
    detail = admin.get(f"/api/admin/v2/discovery/sources/{source_id}")
    assert detail.status_code == 200
    assert detail.json()["schedule_mode"] == "manual"
    assert detail.json()["next_run"] is None

    # 4. Restore 900s schedule, delete job to simulate legacy DB upgrade, verify m039 backfills
    up3 = admin.patch(
        f"/api/admin/v2/discovery/sources/{source_id}",
        json={"poll_interval_seconds": 900, "reason": "Restore scheduled polling"},
    )
    assert up3.status_code == 200
    con = db.connect(path)
    try:
        with db.tx(con):
            con.execute("DELETE FROM sync_jobs WHERE source_id=?", (source_id,))
        with db.tx(con):
            migrations.m039_source_lifecycle_and_withdrawal(con)
        job = con.execute(
            "SELECT schedule_seconds FROM sync_jobs WHERE source_id=? AND job_type='discovery_poll'",
            (source_id,),
        ).fetchone()
        assert job is not None and int(job["schedule_seconds"]) == 900
    finally:
        con.close()

    # 5. Sources overview marks manual-only sources with schedule_label='Manual'
    ov = admin.get("/api/admin/v2/sources/overview")
    assert ov.status_code == 200, ov.text
    items_by_key = {item["source_key"]: item for item in ov.json()["sources"]}
    assert items_by_key["nisr_cpi"]["schedule_mode"] == "manual"
    assert items_by_key["nisr_cpi"]["schedule_label"] == "Manual"

    # 6. Prune old sync_runs safely: keep min_keep_per_source & raw_payloads.run_id refs
    con = db.connect(path)
    try:
        now = time.time()
        old_ts = now - 30 * 86400.0
        with db.tx(con):
            con.execute("DELETE FROM sync_runs WHERE source_id=?", (source_id,))
            old_ids = []
            for idx in range(6):
                rid = int(
                    con.execute(
                        "INSERT INTO sync_runs (source_id, job_type, started, ended, outcome, http_status) "
                        "VALUES (?, 'scheduled-discovery_poll', ?, ?, 'success', 200)",
                        (source_id, old_ts + idx, old_ts + idx + 1),
                    ).lastrowid
                )
                old_ids.append(rid)
            # Protect the oldest run via raw_payloads.run_id
            con.execute(
                "INSERT INTO raw_payloads (run_id, url, hash, body, fetched) "
                "VALUES (?, 'https://feeds.example.org/rss.xml', 'abc123', 'xml', ?)",
                (old_ids[0], old_ts),
            )
            deleted = runner.prune_sync_runs(con, retain_days=14, min_keep_per_source=2, now=now)
        # 6 old runs - 2 newest kept - 1 referenced by raw_payloads = 3 deleted
        assert deleted == 3
        rem_ids = {
            int(r[0])
            for r in con.execute("SELECT id FROM sync_runs WHERE source_id=?", (source_id,)).fetchall()
        }
        assert old_ids[0] in rem_ids
        assert old_ids[-1] in rem_ids and old_ids[-2] in rem_ids
    finally:
        con.close()


def test_missing_keys_and_failed_test_or_fetch_record_health_and_runs(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setattr(connectors, "safe_url", lambda url: url)
    path, _, _, app = _setup_app(tmp_path)
    admin, _ = _make_admin(path, app, "0780000102", "super_admin")

    monkeypatch.delenv("YOUTUBE_API_KEY", raising=False)
    monkeypatch.delenv("YOUTUBE_DATA_API_KEY", raising=False)
    monkeypatch.delenv("X_BEARER_TOKEN", raising=False)
    monkeypatch.delenv("TWITTER_BEARER_TOKEN", raising=False)

    yt_add = admin.post(
        "/api/admin/v2/discovery/sources",
        json={
            "name": "NoKey YouTube",
            "feed_kind": "youtube_api",
            "channel_ref": "UC1234567890123456789012",
            "default_category": "Culture",
            "language": "en",
        },
    )
    assert yt_add.status_code == 200, yt_add.text
    yt_id = yt_add.json()["id"]

    # Missing YouTube API key -> /test reports ok=False AND records health='error' + sync_runs row
    yt_test = admin.post(f"/api/admin/v2/discovery/sources/{yt_id}/test")
    assert yt_test.status_code == 200, yt_test.text
    assert yt_test.json()["ok"] is False
    yt_detail = admin.get(f"/api/admin/v2/discovery/sources/{yt_id}").json()
    assert yt_detail["health"] == "error"
    assert "YOUTUBE_API_KEY" in (yt_detail["last_error"] or "")
    assert yt_detail["runs"] and yt_detail["runs"][0]["outcome"] == "error"

    # Missing X bearer token -> /ingest fails AND records health='error' + sync_runs row
    x_add = admin.post(
        "/api/admin/v2/discovery/sources",
        json={
            "name": "NoKey X",
            "feed_kind": "x_api",
            "x_handle": "@RwandaGov",
            "default_category": "Economy",
            "language": "en",
        },
    )
    assert x_add.status_code == 200, x_add.text
    x_id = x_add.json()["id"]
    x_ing = admin.post(f"/api/admin/v2/discovery/sources/{x_id}/ingest", json={})
    assert x_ing.status_code == 503
    x_detail = admin.get(f"/api/admin/v2/discovery/sources/{x_id}").json()
    assert x_detail["health"] == "error"
    assert "X_BEARER_TOKEN" in (x_detail["last_error"] or "")
    assert x_detail["runs"] and x_detail["runs"][0]["outcome"] == "error"

    # Failed RSS robots / fetch records health='error' + sync_runs row
    rss_add = admin.post(
        "/api/admin/v2/discovery/sources",
        json={
            "name": "Blocked RSS",
            "feed_kind": "official_rss",
            "feed_url": "https://blocked.example.org/rss.xml",
            "publisher_name": "Blocked Org",
            "default_category": "Economy",
            "language": "en",
        },
    )
    assert rss_add.status_code == 200, rss_add.text
    rss_id = rss_add.json()["id"]

    monkeypatch.setattr(
        rss_atom,
        "check_robots_allowed",
        lambda *_a, **_kw: (_ for _ in ()).throw(rss_atom.RssAtomError("robots.txt disallowed")),
    )
    rss_test = admin.post(f"/api/admin/v2/discovery/sources/{rss_id}/test")
    assert rss_test.status_code == 400
    monkeypatch.setattr(
        rss_atom,
        "fetch_and_ingest_feed",
        lambda *_a, **_kw: (_ for _ in ()).throw(rss_atom.RssAtomError("Upstream 502 error")),
    )
    rss_ing = admin.post(f"/api/admin/v2/discovery/sources/{rss_id}/ingest", json={})
    assert rss_ing.status_code == 400
    rss_detail = admin.get(f"/api/admin/v2/discovery/sources/{rss_id}").json()
    assert rss_detail["health"] == "error"
    assert "Upstream 502" in (rss_detail["last_error"] or "")
    assert len(rss_detail["runs"]) >= 2
    assert rss_detail["runs"][0]["outcome"] == "error"


def test_backoff_all_discovery_sources_and_sportscore_live(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setattr(connectors, "safe_url", lambda url: url)
    path, _, settings, app = _setup_app(tmp_path)
    admin, _ = _make_admin(path, app, "0780000103", "super_admin")

    # 1. Failing runner job sets exponential backoff_until and prevents immediate re-execution
    add_res = admin.post(
        "/api/admin/v2/discovery/sources",
        json={
            "name": "Backoff RSS",
            "feed_kind": "official_rss",
            "feed_url": "https://backoff.example.org/rss.xml",
            "publisher_name": "Backoff Org",
            "default_category": "Economy",
            "language": "en",
        },
    )
    assert add_res.status_code == 200, add_res.text
    sid = add_res.json()["id"]
    con = db.connect(path)
    try:
        src = con.execute("SELECT * FROM data_sources WHERE id=?", (sid,)).fetchone()
        job = con.execute("SELECT * FROM sync_jobs WHERE source_id=?", (sid,)).fetchone()
        calls = {"n": 0}

        def _failing_handler(*_a, **_kw):
            calls["n"] += 1
            raise RuntimeError("transient network failure")

        res1 = runner.run_source_job(
            con, src, job, handler=_failing_handler, secret_key=settings.connector_secret_key, now=time.time() + 10
        )
        assert res1["status"] == "error"
        assert res1["backoff_until"] > time.time()
        assert calls["n"] == 1

        src2 = con.execute("SELECT * FROM data_sources WHERE id=?", (sid,)).fetchone()
        job2 = con.execute("SELECT * FROM sync_jobs WHERE source_id=?", (sid,)).fetchone()
        assert job2["backoff_until"] is not None
        res2 = runner.run_source_job(
            con, src2, job2, handler=_failing_handler, secret_key=settings.connector_secret_key, now=time.time() + 15
        )
        assert res2["status"] == "backed_off"
        assert calls["n"] == 1
    finally:
        con.close()

    # 2. SportScore live polling: stale 'live' game (>6h) must NOT keep 20s;
    #    fresh live game on success keeps 20s; error backs off and resets schedule_seconds=900
    worker_helpers = main._build_worker_helpers(settings)
    run_worker_once = worker_helpers["process_data_source_jobs_with_connection"]

    con = db.connect(path)
    try:
        now = time.time()
        sp_row = con.execute("SELECT id FROM data_sources WHERE source_key='sportscore'").fetchone()
        if sp_row is None:
            enc_sp = connectors.encrypt_config({"competition_slug": "national-basketball-association"}, settings.connector_secret_key)
            with db.tx(con):
                sp_id = int(
                    con.execute(
                        "INSERT INTO data_sources (source_key, name, enabled, config_encrypted, health, request_limit, created, updated) "
                        "VALUES ('sportscore', 'SportScore NBA', 1, ?, 'unknown', 3000, ?, ?)",
                        (enc_sp, now, now),
                    ).lastrowid
                )
        else:
            sp_id = int(sp_row["id"])
        with db.tx(con):
            # Disable RSS job so worker only executes SportScore live
            con.execute("UPDATE data_sources SET enabled=0 WHERE id=?", (sid,))
            con.execute("UPDATE data_sources SET enabled=1 WHERE id=?", (sp_id,))
            con.execute(
                "INSERT INTO sync_jobs (source_id, job_type, schedule_seconds, next_run, backoff_until) "
                "VALUES (?, 'live', 20, ?, NULL)",
                (sp_id, now - 5),
            ) if not con.execute(
                "SELECT 1 FROM sync_jobs WHERE source_id=? AND job_type='live'", (sp_id,)
            ).fetchone() else con.execute(
                "UPDATE sync_jobs SET next_run=?, backoff_until=NULL, schedule_seconds=20 "
                "WHERE source_id=? AND job_type='live'",
                (now - 5, sp_id),
            )
            con.execute(
                "INSERT INTO sync_jobs (source_id, job_type, schedule_seconds, next_run, backoff_until) "
                "VALUES (?, 'full', 21600, ?, NULL)",
                (sp_id, now + 3600),
            ) if not con.execute(
                "SELECT 1 FROM sync_jobs WHERE source_id=? AND job_type='full'", (sp_id,)
            ).fetchone() else con.execute(
                "UPDATE sync_jobs SET next_run=?, backoff_until=NULL "
                "WHERE source_id=? AND job_type='full'",
                (now + 3600, sp_id),
            )

        monkeypatch.setattr(main.sportscore, "fixtures", lambda *_a, **_kw: {"data": []})
        monkeypatch.setattr(main.sportscore, "standings", lambda *_a, **_kw: {"data": []})
        monkeypatch.setattr(main.sportscore, "live", lambda: {"data": []})
        # Feed a stale 'live' game started 7 hours ago -> must NOT keep 20s polling
        monkeypatch.setattr(
            main.sportscore,
            "normalize_matches",
            lambda _p: [
                {
                    "provider_ref": "stale-live-1",
                    "competition_slug": "national-basketball-association",
                    "home": "LAL",
                    "away": "BOS",
                    "home_score": 50,
                    "away_score": 48,
                    "status": "live",
                    "status_text": "Q3",
                    "start_time": now - 7 * 3600,
                }
            ],
        )

        run_worker_once(con)
        live_job = con.execute(
            "SELECT schedule_seconds, backoff_until FROM sync_jobs WHERE source_id=? AND job_type='live'",
            (sp_id,),
        ).fetchone()
        assert int(live_job["schedule_seconds"]) == 900
        assert live_job["backoff_until"] is None

        # Now feed a fresh live game -> healthy success switches schedule_seconds to 20
        with db.tx(con):
            con.execute(
                "UPDATE sync_jobs SET next_run=?, backoff_until=NULL WHERE source_id=? AND job_type='live'",
                (now - 5, sp_id),
            )
        monkeypatch.setattr(
            main.sportscore,
            "normalize_matches",
            lambda _p: [
                {
                    "provider_ref": "fresh-live-2",
                    "competition_slug": "national-basketball-association",
                    "home": "MIA",
                    "away": "NYK",
                    "home_score": 22,
                    "away_score": 19,
                    "status": "live",
                    "status_text": "Q1",
                    "start_time": now - 300,
                }
            ],
        )
        run_worker_once(con)
        live_job2 = con.execute(
            "SELECT schedule_seconds, backoff_until FROM sync_jobs WHERE source_id=? AND job_type='live'",
            (sp_id,),
        ).fetchone()
        assert int(live_job2["schedule_seconds"]) == 20
        assert live_job2["backoff_until"] is None

        # On SportScore live error -> backoff_until is set and schedule_seconds resets to 900
        with db.tx(con):
            con.execute(
                "UPDATE sync_jobs SET next_run=?, backoff_until=NULL WHERE source_id=? AND job_type='live'",
                (now - 5, sp_id),
            )
        monkeypatch.setattr(
            main.sportscore,
            "live",
            lambda: (_ for _ in ()).throw(RuntimeError("SportScore 503")),
        )
        run_worker_once(con)
        live_job3 = con.execute(
            "SELECT schedule_seconds, backoff_until FROM sync_jobs WHERE source_id=? AND job_type='live'",
            (sp_id,),
        ).fetchone()
        assert int(live_job3["schedule_seconds"]) == 900
        assert live_job3["backoff_until"] is not None and float(live_job3["backoff_until"]) > now
    finally:
        con.close()


def test_duplicate_source_rejection_and_existing_flagging(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setattr(connectors, "safe_url", lambda url: url)
    path, _, settings, app = _setup_app(tmp_path)
    admin, _ = _make_admin(path, app, "0780000104", "super_admin")

    # 1. RSS duplicate rejected on create and edit (case & trailing slash canonicalized)
    r1 = admin.post(
        "/api/admin/v2/discovery/sources",
        json={
            "name": "Official Feed A",
            "feed_kind": "official_rss",
            "feed_url": "https://feeds.example.com/Daily/",
            "publisher_name": "Publisher A",
            "default_category": "Economy",
            "language": "en",
        },
    )
    assert r1.status_code == 200, r1.text
    r_dup = admin.post(
        "/api/admin/v2/discovery/sources",
        json={
            "name": "Official Feed B",
            "feed_kind": "official_rss",
            "feed_url": "https://FEEDS.EXAMPLE.COM/Daily",
            "publisher_name": "Publisher B",
            "default_category": "Economy",
            "language": "en",
        },
    )
    assert r_dup.status_code == 409

    # 2. YouTube channel & X handle duplicates rejected on create
    yt1 = admin.post(
        "/api/admin/v2/discovery/sources",
        json={
            "name": "YT One",
            "feed_kind": "youtube_api",
            "channel_ref": "UCt6xcbKhUohgLai1kTIfxyA",
            "default_category": "Culture",
            "language": "rw",
        },
    )
    assert yt1.status_code == 200
    yt_dup = admin.post(
        "/api/admin/v2/discovery/sources",
        json={
            "name": "YT Two",
            "feed_kind": "youtube_api",
            "channel_ref": "https://www.youtube.com/channel/UCt6xcbKhUohgLai1kTIfxyA",
            "default_category": "Culture",
            "language": "rw",
        },
    )
    assert yt_dup.status_code == 409

    x1 = admin.post(
        "/api/admin/v2/discovery/sources",
        json={
            "name": "X One",
            "feed_kind": "x_api",
            "x_handle": "@BNR_Rwanda",
            "default_category": "Finance",
            "language": "en",
        },
    )
    assert x1.status_code == 200
    x_dup = admin.post(
        "/api/admin/v2/discovery/sources",
        json={
            "name": "X Two",
            "feed_kind": "x_api",
            "x_handle": "https://x.com/bnr_rwanda",
            "default_category": "Finance",
            "language": "en",
        },
    )
    assert x_dup.status_code == 409

    # 3. Edit into another source's URL fails with 409
    r2 = admin.post(
        "/api/admin/v2/discovery/sources",
        json={
            "name": "Unique Feed C",
            "feed_kind": "official_rss",
            "feed_url": "https://feeds.example.com/unique",
            "publisher_name": "Publisher C",
            "default_category": "Economy",
            "language": "en",
        },
    )
    assert r2.status_code == 200
    r2_edit_dup = admin.patch(
        f"/api/admin/v2/discovery/sources/{r2.json()['id']}",
        json={"feed_url": "https://feeds.example.com/Daily", "reason": "Duplicate edit test"},
    )
    assert r2_edit_dup.status_code == 409

    # 4. Pre-existing legacy duplicate rows are surfaced (duplicate_groups & duplicate_of_ids) and NEVER auto-deleted
    con = db.connect(path)
    try:
        now = time.time()
        enc = connectors.encrypt_config(
            {
                "feed_url": "https://legacy-dup.example.org/rss",
                "feed_kind": "official_rss",
                "publisher_name": "Legacy Dup",
                "default_category": "Economy",
                "language": "en",
            },
            settings.connector_secret_key,
        )
        with db.tx(con):
            d1 = int(
                con.execute(
                    "INSERT INTO data_sources (source_key, name, enabled, config_encrypted, health, created, updated) "
                    "VALUES ('rss_atom_leg1', 'Legacy 1', 1, ?, 'healthy', ?, ?)",
                    (enc, now, now),
                ).lastrowid
            )
            d2 = int(
                con.execute(
                    "INSERT INTO data_sources (source_key, name, enabled, config_encrypted, health, created, updated) "
                    "VALUES ('rss_atom_leg2', 'Legacy 2', 1, ?, 'healthy', ?, ?)",
                    (enc, now, now),
                ).lastrowid
            )
    finally:
        con.close()

    listed = admin.get("/api/admin/v2/discovery/sources").json()
    by_id = {s["id"]: s for s in listed["items"]}
    assert d1 in by_id and d2 in by_id
    assert by_id[d1]["duplicate_of_ids"] == [d2]
    assert by_id[d2]["duplicate_of_ids"] == [d1]
    assert any(set(g["source_ids"]) == {d1, d2} for g in listed["duplicate_groups"])


def test_dotenv_and_idempotent_secrets_rotation(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    # 1. dotenv loading: ignores KEY= empty entries, populates unset/blank vars
    env_file = tmp_path / ".env"
    env_file.write_text(
        "# Comment line\n"
        "ESEKOKO_TEST_FILLED=hello_world\n"
        "ESEKOKO_TEST_QUOTED='quoted_secret_val'\n"
        "ESEKOKO_TEST_BLANK=\n"
        "export ESEKOKO_TEST_EXPORTED=exported_val\n",
        encoding="utf-8",
    )
    monkeypatch.delenv("ESEKOKO_TEST_FILLED", raising=False)
    monkeypatch.delenv("ESEKOKO_TEST_QUOTED", raising=False)
    monkeypatch.setenv("ESEKOKO_TEST_BLANK", "")
    monkeypatch.delenv("ESEKOKO_TEST_EXPORTED", raising=False)

    env_loader.load_dotenv(env_file)
    assert os.environ["ESEKOKO_TEST_FILLED"] == "hello_world"
    assert os.environ["ESEKOKO_TEST_QUOTED"] == "quoted_secret_val"
    assert os.environ["ESEKOKO_TEST_EXPORTED"] == "exported_val"
    assert os.environ["ESEKOKO_TEST_BLANK"] == ""

    # 2. Idempotent secret rotation with backup + re-encryption + ID_PEPPER untouched
    db_file = tmp_path / "rot.db"
    bdir = tmp_path / "rot_backups"
    rot_env = tmp_path / ".env.rot"
    rot_env.write_text("ID_PEPPER=original-pepper-must-stay\n", encoding="utf-8")

    old_key = "dev-only-connector-key"
    monkeypatch.setenv("CONNECTOR_SECRET_KEY", old_key)
    settings = Settings(db_path=str(db_file), mode="play", csrf_required=0, connector_secret_key=old_key)
    main.create_app(settings)

    con = db.connect(str(db_file))
    try:
        now = time.time()
        src_enc = connectors.encrypt_config({"api_key": "secret-yt-key-123"}, old_key)
        llm_enc = connectors.encrypt_config({"provider": "nvidia", "api_key": "nvapi-secret"}, old_key)
        wh_enc = connectors.encrypt_config({"hmac_secret": "wh-secret"}, old_key)
        with db.tx(con):
            con.execute(
                "INSERT INTO data_sources (source_key, name, enabled, config_encrypted, health, created, updated) "
                "VALUES ('youtube_data_api_rot', 'Rot YT', 1, ?, 'unknown', ?, ?)",
                (src_enc, now, now),
            )
            con.execute(
                "INSERT INTO connectors (type, name, enabled, config_encrypted, created, updated) "
                "VALUES ('dummy_rot', 'Rot Conn', 1, ?, ?, ?)",
                (src_enc, now, now),
            )
            con.execute(
                "INSERT INTO webhooks (url, secret_encrypted, event_types, enabled, created) "
                "VALUES ('https://hook.example.org/wh', ?, 'settlement', 1, ?)",
                (wh_enc, now),
            )
            con.execute(
                "INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)",
                (ai_pipeline.META_CONFIG_KEY, llm_enc),
            )
    finally:
        con.close()

    monkeypatch.delenv("CONNECTOR_SECRET_KEY", raising=False)
    res1 = secrets_tool.rotate_connector_key(db_path=db_file, env_path=rot_env, backup_dir=bdir)
    assert res1["generated_new_key"] is True
    assert Path(res1["backup_file"]).is_file()
    assert Path(res1["backup_file"] + ".sha256").is_file()
    assert res1["reencrypted"]["data_sources"] >= 1
    assert res1["reencrypted"]["connectors"] >= 1
    assert res1["reencrypted"]["webhooks"] >= 1
    assert res1["reencrypted"]["meta_llm"] == 1

    env_after_1 = dict(env_loader.parse_env_file(rot_env))
    new_key = env_after_1["CONNECTOR_SECRET_KEY"]
    assert secrets_tool.is_strong_connector_key(new_key)
    assert env_after_1["ID_PEPPER"] == "original-pepper-must-stay"

    # Re-run safely (idempotent) -> keeps same strong key and re-encrypts 0 rows
    monkeypatch.delenv("CONNECTOR_SECRET_KEY", raising=False)
    res2 = secrets_tool.rotate_connector_key(db_path=db_file, env_path=rot_env, backup_dir=bdir)
    assert res2["generated_new_key"] is False
    assert sum(res2["reencrypted"].values()) == 0
    assert res2["already_encrypted_with_target"] >= 4

    con = db.connect(str(db_file))
    try:
        r_src = con.execute("SELECT config_encrypted FROM data_sources WHERE source_key='youtube_data_api_rot'").fetchone()
        assert connectors.decrypt_config(r_src["config_encrypted"], new_key)["api_key"] == "secret-yt-key-123"
        r_llm = con.execute("SELECT value FROM meta WHERE key=?", (ai_pipeline.META_CONFIG_KEY,)).fetchone()
        assert connectors.decrypt_config(r_llm["value"], new_key)["api_key"] == "nvapi-secret"
    finally:
        con.close()


def test_awaiting_result_queue_and_two_admin_approval(tmp_path: Path):
    path, _, _, app = _setup_app(tmp_path)
    resolver1, r1_id = _make_admin(path, app, "0780000106", "resolver", name="Resolver One")
    resolver2, _ = _make_admin(path, app, "0780000107", "resolution_approver", name="Resolver Two")

    con = db.connect(path)
    try:
        now = time.time()
        with db.tx(con):
            # 1. Closed overdue market with NO determination -> MUST appear
            m_due = int(
                con.execute(
                    "INSERT INTO markets (category, title, rules, source, status, closes_at, latest_determination_at, "
                    "yes_label_en, no_label_en, created) "
                    "VALUES ('Economy', 'Overdue Closed Market', 'Official rule.', 'NISR', 'closed', ?, ?, 'Yes', 'No', ?)",
                    (now - 7200, now - 3600, now - 80000),
                ).lastrowid
            )
            # 2. Closed market with rejected determination -> MUST still appear
            m_rej = int(
                con.execute(
                    "INSERT INTO markets (category, title, rules, source, status, closes_at, latest_determination_at, "
                    "yes_label_en, no_label_en, created) "
                    "VALUES ('Economy', 'Rejected Det Closed Market', 'Official rule.', 'BNR', 'closed', ?, ?, 'Yes', 'No', ?)",
                    (now - 1800, now + 3600, now - 60000),
                ).lastrowid
            )
            con.execute(
                "INSERT INTO determinations (market_id, outcome, observed_value, source_url, evidence_copy, proposer_id, status, proposed_at) "
                "VALUES (?, 'yes', '6.5%', 'https://bnr.rw', 'MPC release', ?, 'rejected', ?)",
                (m_rej, r1_id, now - 600),
            )
            # 3. Closed market with proposed determination -> MUST NOT appear
            m_prop = int(
                con.execute(
                    "INSERT INTO markets (category, title, rules, source, status, closes_at, latest_determination_at, "
                    "yes_label_en, no_label_en, created) "
                    "VALUES ('Economy', 'Proposed Det Closed Market', 'Official rule.', 'BNR', 'closed', ?, ?, 'Yes', 'No', ?)",
                    (now - 3600, now + 3600, now - 70000),
                ).lastrowid
            )
            det_prop_id = int(
                con.execute(
                    "INSERT INTO determinations (market_id, outcome, observed_value, source_url, evidence_copy, proposer_id, status, proposed_at) "
                    "VALUES (?, 'yes', '7.0%', 'https://bnr.rw', 'MPC release', ?, 'proposed', ?)",
                    (m_prop, r1_id, now - 300),
                ).lastrowid
            )
    finally:
        con.close()

    q_res = resolver1.get("/api/admin/determinations/awaiting")
    assert q_res.status_code == 200, q_res.text
    items = q_res.json()["items"]
    ids = [i["id"] for i in items]
    assert ids == [m_due, m_rej]
    assert items[0]["overdue"] is True
    assert items[1]["overdue"] is False

    # Two-admin approval still blocks proposer from self-approving
    self_approve = resolver1.post(f"/api/admin/markets/{m_prop}/determinations/{det_prop_id}/approve")
    assert self_approve.status_code == 403
    assert "different admin" in self_approve.text.lower()

    other_approve = resolver2.post(f"/api/admin/markets/{m_prop}/determinations/{det_prop_id}/approve")
    assert other_approve.status_code == 200, other_approve.text


def test_discovery_source_lifecycle_withdrawal_audit_and_rbac(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
):
    monkeypatch.setattr(connectors, "safe_url", lambda url: url)
    monkeypatch.setattr(
        youtube_api,
        "resolve_channel",
        lambda _ref, **_kw: {
            "channel_id": "UC9988776655443322110099",
            "uploads_playlist_id": "UU9988776655443322110099",
            "channel_title": "Canary YT",
            "canonical_url": "https://www.youtube.com/channel/UC9988776655443322110099",
        },
    )
    path, _, _, app = _setup_app(tmp_path)
    admin, _ = _make_admin(path, app, "0780000108", "super_admin")
    content_op, _ = _make_admin(path, app, "0780000109", "content_operator")
    readonly, _ = _make_admin(path, app, "0780000110", "read_only")
    reader = _register_user(app, "0780000111", "Public Reader")

    SECRET_CANARY = "AIzaSyCanarySecretShouldNeverLeak12345"

    # 1. Create YouTube source with custom secret key -> verify masked retrieval + runs
    add_res = admin.post(
        "/api/admin/v2/discovery/sources",
        json={
            "name": "Canary YT",
            "feed_kind": "youtube_api",
            "channel_ref": "UC9988776655443322110099",
            "default_category": "Economy",
            "language": "en",
            "api_key": SECRET_CANARY,
            "max_results": 12,
        },
    )
    assert add_res.status_code == 200, add_res.text
    yt_id = add_res.json()["id"]
    assert SECRET_CANARY not in add_res.text

    detail = admin.get(f"/api/admin/v2/discovery/sources/{yt_id}")
    assert detail.status_code == 200
    assert detail.json()["config"]["has_custom_secret"] is True
    assert SECRET_CANARY not in detail.text

    # Blank api_key preserves secret; clear_secret removes it
    patch_keep = admin.patch(
        f"/api/admin/v2/discovery/sources/{yt_id}",
        json={"max_results": 15, "api_key": "", "reason": "Preserve existing secret"},
    )
    assert patch_keep.status_code == 200
    assert patch_keep.json()["config"]["has_custom_secret"] is True
    assert patch_keep.json()["config"]["max_results"] == 15

    patch_clear = admin.patch(
        f"/api/admin/v2/discovery/sources/{yt_id}",
        json={"clear_secret": True, "reason": "Clear custom secret"},
    )
    assert patch_clear.status_code == 200
    assert patch_clear.json()["config"]["has_custom_secret"] is False

    # Archive & Restore lifecycle
    arch = admin.post(f"/api/admin/v2/discovery/sources/{yt_id}/archive", json={"reason": "Archive test"})
    assert arch.status_code == 200
    assert arch.json()["archived"] is True
    cannot_enable = admin.patch(
        f"/api/admin/v2/discovery/sources/{yt_id}",
        json={"enabled": True, "reason": "Try enabling archived"},
    )
    assert cannot_enable.status_code == 400
    rest = admin.post(
        f"/api/admin/v2/discovery/sources/{yt_id}/restore",
        json={"enable": True, "reason": "Restore and enable"},
    )
    assert rest.status_code == 200
    assert rest.json()["archived"] is False and rest.json()["enabled"] is True

    # 2. RSS source ingest -> publish clusters -> test item withdrawal & restore + source delete preservation
    rss_res = admin.post(
        "/api/admin/v2/discovery/sources",
        json={
            "name": "Editorial RSS",
            "feed_kind": "official_rss",
            "feed_url": "https://example.com/feed.xml",
            "publisher_name": "Rwanda Dispatch",
            "default_category": "Economy",
            "language": "en",
            "api_key": SECRET_CANARY,
        },
    )
    assert rss_res.status_code == 200
    rss_id = rss_res.json()["id"]

    ing = admin.post(
        f"/api/admin/v2/discovery/sources/{rss_id}/ingest",
        json={"xml_payload": SAMPLE_RSS_XML, "is_test_data": False},
    )
    assert ing.status_code == 200, ing.text
    assert ing.json()["items_created"] == 2

    q_items = admin.get("/api/admin/v2/discovery/queue?bucket=needs_review").json()["items"]
    cluster_ids = sorted(c["id"] for c in q_items)
    assert len(cluster_ids) >= 2

    for cid in cluster_ids:
        pub = content_op.post(
            f"/api/admin/v2/discovery/clusters/{cid}/decision",
            json={"action": "approve_publish", "reason": "Publish for Today feed test"},
        )
        assert pub.status_code == 200, pub.text

    feed_before = reader.get("/api/discovery/feed").json()["clusters"]
    assert len(feed_before) >= 2

    # Link a market to the first cluster so item 1 is market-linked
    con = db.connect(path)
    try:
        item_rows = con.execute(
            "SELECT id, cluster_id FROM content_items WHERE data_source_id=? ORDER BY id ASC",
            (rss_id,),
        ).fetchall()
        item1_id = int(item_rows[0]["id"])
        cluster1_id = int(item_rows[0]["cluster_id"])
        item2_id = int(item_rows[1]["id"])
        cluster2_id = int(item_rows[1]["cluster_id"])
        with db.tx(con):
            mkt_id = int(
                con.execute(
                    "INSERT INTO markets (category, title, rules, source, status, closes_at, created) "
                    "VALUES ('Economy', 'Kigali Export Corridor Target', 'Official rule.', 'NISR', 'open', ?, ?)",
                    (time.time() + 86400, time.time()),
                ).lastrowid
            )
            con.execute(
                "INSERT INTO content_links (source_type, source_id, target_type, target_id, link_kind, status, approved_at, created_at) "
                "VALUES ('cluster', ?, 'market', ?, 'prediction_card', 'approved', ?, ?)",
                (cluster1_id, mkt_id, time.time(), time.time()),
            )
    finally:
        con.close()

    # RBAC: read_only cannot withdraw items or edit/delete sources
    assert readonly.post(
        "/api/admin/v2/discovery/items/withdraw",
        json={"item_ids": [item2_id], "reason": "Should be forbidden"},
    ).status_code == 403
    assert readonly.delete(f"/api/admin/v2/discovery/sources/{rss_id}?reason=forbidden").status_code == 403

    # Withdraw item2 -> hidden from public feed & search, linked market untouched, does NOT resurrect on re-ingest
    wd = admin.post(
        "/api/admin/v2/discovery/items/withdraw",
        json={"item_ids": [item2_id], "reason": "Withdraw second story item"},
    )
    assert wd.status_code == 200, wd.text
    assert item2_id in wd.json()["withdrawn_item_ids"]
    assert cluster2_id in wd.json()["retracted_cluster_ids"]

    feed_after_wd = reader.get("/api/discovery/feed").json()["clusters"]
    visible_cluster_ids = {c["id"] for c in feed_after_wd}
    assert cluster2_id not in visible_cluster_ids
    assert cluster1_id in visible_cluster_ids

    search_after_wd = reader.get("/api/discovery/search?q=agritech").json()
    assert all(c["id"] != cluster2_id for c in search_after_wd.get("stories", search_after_wd.get("items", [])))

    re_ing = admin.post(
        f"/api/admin/v2/discovery/sources/{rss_id}/ingest",
        json={"xml_payload": SAMPLE_RSS_XML, "is_test_data": False},
    )
    assert re_ing.status_code == 200
    assert re_ing.json()["items_created"] == 0
    feed_after_reing = reader.get("/api/discovery/feed").json()["clusters"]
    assert cluster2_id not in {c["id"] for c in feed_after_reing}

    # Restore item2 -> becomes visible again
    rst = admin.post(
        "/api/admin/v2/discovery/items/restore",
        json={"item_ids": [item2_id], "reason": "Restore withdrawn item"},
    )
    assert rst.status_code == 200
    assert cluster2_id in {c["id"] for c in reader.get("/api/discovery/feed").json()["clusters"]}

    # Delete-preview & Delete source -> disposable item2 deleted, market-linked item1 preserved (data_source_id=NULL)
    prev = admin.get(f"/api/admin/v2/discovery/sources/{rss_id}/delete-preview")
    assert prev.status_code == 200
    pj = prev.json()
    assert pj["preserved_items_count"] == 1
    assert pj["disposable_items_count"] == 1

    del_res = admin.delete(f"/api/admin/v2/discovery/sources/{rss_id}?reason=Clean+up+source")
    assert del_res.status_code == 200, del_res.text
    assert del_res.json()["deleted_items_count"] == 1
    assert del_res.json()["preserved_items_count"] == 1

    con = db.connect(path)
    try:
        kept = con.execute("SELECT id, data_source_id FROM content_items WHERE id=?", (item1_id,)).fetchone()
        gone = con.execute("SELECT id FROM content_items WHERE id=?", (item2_id,)).fetchone()
        mkt_still = con.execute("SELECT id, status FROM markets WHERE id=?", (mkt_id,)).fetchone()
        assert kept is not None and kept["data_source_id"] is None
        assert gone is None
        assert mkt_still is not None and mkt_still["status"] == "open"
        runs_left = con.execute("SELECT COUNT(*) FROM sync_runs WHERE source_id=?", (rss_id,)).fetchone()[0]
        assert runs_left == 0
    finally:
        con.close()

    # Diagnostics export is sanitized (no secret keys, no phone/nid_hash PII)
    diag = admin.get("/api/admin/health/diagnostics")
    assert diag.status_code == 200, diag.text
    diag_txt = diag.text
    assert SECRET_CANARY not in diag_txt
    assert "0780000111" not in diag_txt
    assert "250780000111" not in diag_txt
    assert diag.json()["redacted"] is True
