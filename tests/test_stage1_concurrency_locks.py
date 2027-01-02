"""Stage 1 concurrency & locking regression tests.

Covers:
1. No network or disk I/O inside any SQLite write transaction (assert_not_in_transaction
   enforcement across all worker steps, sources, connectors, evidence, and AI functions,
   plus live verification that con.in_transaction is False during fetchers/LLM calls and
   that concurrent writers are not blocked by slow I/O).
2. Market closing and settlement never wait behind slow AI or external fetch steps.
3. AI draft and conflict-check run as deduplicated background jobs with visible status
   and secret-redacted failure messages.
4. Worker heartbeat works for embedded & standalone modes, standalone callbacks include
   NBA + data source jobs, Control Centre health & SSE posture report worker stop/stale,
   GET endpoints do not mutate market lifecycle, and PRAGMA synchronous is tuned to NORMAL (1).
"""
from __future__ import annotations

import asyncio
import json
import threading
import time
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app import ai_pipeline, connectors, db, evidence, main, worker
from app.config import Settings
from app.sources import (
    bnr_fx,
    culture,
    nisr_cpi,
    open_meteo,
    rpl_official,
    rse,
    rss_atom,
    worldbank,
    x_api,
    youtube_api,
)

FAKE_KEY = "nvapi-Stage1TestSecretKeyDoNotLeak99999"


class _MockResponse:
    def __init__(self, status_code: int, payload: dict[str, Any]):
        self.status_code = status_code
        self._payload = payload
        self.text = json.dumps(payload)
        self.content = self.text.encode("utf-8")

    def json(self) -> dict[str, Any]:
        return self._payload


def _setup_app(tmp_path: Path, name: str = "stage1.db"):
    db_path = str(tmp_path / name)
    bdir = str(tmp_path / "backups")
    settings = Settings(
        db_path=db_path,
        mode="play",
        csrf_required=0,
        backup_directory=bdir,
        admin_step_up_ttl_seconds=300,
    )
    app = main.create_app(settings)
    return db_path, settings, app


def _make_admin(db_path: str, app, phone: str, role: str = "super_admin", name: str = "Admin") -> TestClient:
    client = TestClient(app)
    r = client.post(
        "/api/register",
        json={"phone": phone, "name": name, "password": "Password123!", "adult": True},
    )
    assert r.status_code == 200, r.text
    norm_phone = r.json().get("phone") or f"250{phone.lstrip('0')}"
    con = db.connect(db_path)
    secret = main.totp_secret()
    con.execute(
        "UPDATE users SET is_admin=1, admin_role=?, totp_secret=?, totp_enabled=1 WHERE phone=?",
        (role, secret, norm_phone),
    )
    con.commit()
    con.close()
    login = client.post(
        "/api/admin/login",
        json={"phone": norm_phone, "password": "Password123!", "totp_code": main.totp_code(secret)},
    )
    assert login.status_code == 200, login.text
    step = client.post("/api/admin/totp/step-up", json={"code": main.totp_code(secret)})
    assert step.status_code == 200, step.text
    return client


def _seed_cluster(con, *, status: str = "in_review", suffix: str = "s1") -> int:
    now = time.time()
    cur = con.execute(
        "INSERT INTO story_clusters "
        "(category, title_en, title_fr, title_rw, summary_en, summary_fr, summary_rw, "
        "summary_origin, status, source_count, first_seen_at, last_updated_at) "
        "VALUES ('Economy', ?, '', '', ?, '', '', 'editorial', ?, 1, ?, ?)",
        (
            f"BNR holds rate at 6.5% ({suffix})",
            "National Bank of Rwanda MPC held its policy rate at 6.5 percent.",
            status,
            now,
            now,
        ),
    )
    cid = int(cur.lastrowid)
    con.execute(
        "INSERT INTO content_items "
        "(item_type, canonical_url, external_id, content_hash, title, excerpt, language, "
        "publisher_name, attribution_text, author, published_at, fetched_at, cluster_id, status) "
        "VALUES ('official_data', ?, ?, ?, ?, ?, 'en', 'BNR', 'Source: BNR', 'Desk', ?, ?, ?, ?)",
        (
            f"https://bnr.rw/mpc-{suffix}",
            f"ext-{suffix}",
            f"hash-{cid}-{suffix}",
            f"BNR rate decision {suffix}",
            "BNR kept the Central Bank Rate unchanged at 6.5%.",
            now - 120,
            now - 60,
            cid,
            status,
        ),
    )
    return cid


def _enable_test_llm(con, secret_key: str) -> None:
    cfg = ai_pipeline.save_stored_config(
        con,
        secret_key=secret_key,
        provider="nvidia",
        model="meta/llama-3.3-70b-instruct",
        api_key=FAKE_KEY,
        enabled=True,
        actor_id=1,
    )
    assert cfg["enabled"] is True


# ---------------------------------------------------------------------------
# 1. No network or file I/O inside write transactions
# ---------------------------------------------------------------------------

def test_all_io_and_source_entrypoints_refuse_open_transaction(tmp_path: Path):
    db_path, settings, _app = _setup_app(tmp_path, "tx_guard.db")
    con = db.connect(db_path)
    try:
        cid = _seed_cluster(con, suffix="guard")
        con.commit()
        archive_dir = str(tmp_path / "evidence")

        with db.tx(con):
            assert con.in_transaction
            calls: list[tuple[str, Any]] = [
                ("ai_draft_cluster", lambda: ai_pipeline.ai_draft_cluster(con, cluster_id=cid, secret_key=settings.connector_secret_key)),
                ("ai_conflict_check_cluster", lambda: ai_pipeline.ai_conflict_check_cluster(con, cluster_id=cid, secret_key=settings.connector_secret_key)),
                ("run_kinyarwanda_benchmark", lambda: ai_pipeline.run_kinyarwanda_benchmark(con, secret_key=settings.connector_secret_key)),
                ("process_pending_agent_jobs", lambda: ai_pipeline.process_pending_agent_jobs(con, secret_key=settings.connector_secret_key)),
                ("connectors.run_connector", lambda: connectors.run_connector(con, 1, settings.connector_secret_key)),
                ("connectors.process_due", lambda: connectors.process_due(con, settings.connector_secret_key)),
                ("connectors.process_webhook_deliveries", lambda: connectors.process_webhook_deliveries(con, settings.connector_secret_key)),
                ("evidence.capture_url_snapshot", lambda: evidence.capture_url_snapshot(con, "https://example.org", archive_dir=archive_dir, fetcher=lambda _u: None)),
                ("evidence.store_raw_payload", lambda: evidence.store_raw_payload(con, None, "https://example.org", b"hello", archive_dir=archive_dir, save_artifact=True)),
                ("x_api.ingest_account", lambda: x_api.ingest_account(con, account_input="testacct", bearer_token="tok")),
                ("x_api.sync_deletions", lambda: x_api.sync_deletions(con, bearer_token="tok")),
                ("youtube_api.ingest_channel", lambda: youtube_api.ingest_channel(con, channel_input="@testchan", api_key="ytkey")),
                ("rss_atom.fetch_and_ingest_feed", lambda: rss_atom.fetch_and_ingest_feed(con, feed_url="https://example.org/rss.xml")),
                ("nisr_cpi.run_nisr_cpi", lambda: nisr_cpi.run_nisr_cpi(con, period="2026-11", html_bytes=b"<html></html>", archive_dir=archive_dir)),
                ("rpl_official.run_rpl_official", lambda: rpl_official.run_rpl_official(con, html_bytes=b"<html></html>", archive_dir=archive_dir)),
                ("bnr_fx.run_bnr_fx", lambda: bnr_fx.run_bnr_fx(con, raw_bytes=b"{}", bypass_feature_flag=True, archive_dir=archive_dir)),
                ("bnr_fx.run_bnr_cbr", lambda: bnr_fx.run_bnr_cbr(con, period="2027-Q1", raw_bytes=b"CBR 6.5%", archive_dir=archive_dir)),
                ("open_meteo.run_open_meteo", lambda: open_meteo.run_open_meteo(con, period="2026-11-01", raw_bytes=b"{}", archive_dir=archive_dir)),
                ("rse.run_rse", lambda: rse.run_rse(con, period="2026-11-01", html_bytes=b"<html></html>", archive_dir=archive_dir)),
                ("worldbank.run_worldbank", lambda: worldbank.run_worldbank(con, raw_bytes=b"[]", archive_dir=archive_dir)),
                ("culture.run_culture", lambda: culture.run_culture(con, period="2026-11-01", use_test_snapshot=True, test_value=100, archive_dir=archive_dir)),
            ]
            for name, fn in calls:
                with pytest.raises(RuntimeError, match="transaction"):
                    fn()
    finally:
        con.close()


def test_fetchers_run_outside_transaction_and_never_block_concurrent_writers(tmp_path: Path, monkeypatch):
    db_path, settings, _app = _setup_app(tmp_path, "nonblocking.db")
    con = db.connect(db_path)
    try:
        with db.tx(con):
            cid = _seed_cluster(con, suffix="nonblock")
            _enable_test_llm(con, settings.connector_secret_key)

        in_tx_states: list[bool] = []
        writer_errors: list[str] = []
        writer_done = threading.Event()

        def _concurrent_writer() -> None:
            wcon = db.connect(db_path)
            try:
                def _write(c):
                    c.execute(
                        "INSERT INTO meta (key, value) VALUES ('stage1_concurrent_check', 'ok') "
                        "ON CONFLICT(key) DO UPDATE SET value=excluded.value"
                    )
                db.tx_retry(wcon, _write)
            except Exception as exc:
                writer_errors.append(repr(exc))
            finally:
                wcon.close()
                writer_done.set()

        def _slow_llm_post(_method: str, url: str, *, headers=None, content=None, timeout=None, follow_redirects=False, **_extra):
            # Must NOT be inside a write transaction while talking to external LLM!
            in_tx_states.append(bool(con.in_transaction))
            t = threading.Thread(target=_concurrent_writer)
            t.start()
            assert writer_done.wait(timeout=1.5), "Concurrent SQLite writer blocked behind LLM call!"
            time.sleep(0.15)
            return _MockResponse(
                200,
                {
                    "choices": [
                        {
                            "message": {
                                "content": json.dumps(
                                    {
                                        "title_en": "BNR keeps policy rate at 6.5% in Q2",
                                        "title_fr": "La BNR maintient son taux directeur à 6,5 % au T2",
                                        "title_rw": "BNR yagumishije inyungu fatizo kuri 6.5% mu gihembwe cya 2",
                                        "summary_en": "The National Bank of Rwanda MPC maintained its policy rate at 6.5%.",
                                        "summary_fr": "Le comité de politique monétaire de la BNR a maintenu son taux à 6,5 %.",
                                        "summary_rw": "Komite ya politiki y'ifaranga ya BNR yagumishije igipimo kuri 6.5%.",
                                        "category": "Economy",
                                        "suggested_links": [],
                                    }
                                )
                            }
                        }
                    ],
                    "usage": {"prompt_tokens": 50, "completion_tokens": 40},
                },
            )

        from app import http_safe
        monkeypatch.setattr(ai_pipeline, "validate_llm_base_url", lambda url, **_kw: url)
        monkeypatch.setattr(http_safe, "pooled_request", _slow_llm_post)

        draft = ai_pipeline.ai_draft_cluster(
            con,
            cluster_id=cid,
            secret_key=settings.connector_secret_key,
            actor_id=1,
        )
        assert draft["cluster"]["id"] == cid
        assert draft["cluster"]["title_en"] == "BNR keeps policy rate at 6.5% in Q2"
        assert in_tx_states == [False]
        assert writer_errors == []
        row = con.execute("SELECT value FROM meta WHERE key='stage1_concurrent_check'").fetchone()
        assert row is not None and row["value"] == "ok"

        # Also verify source & evidence disk I/O run outside tx
        archive_dir = str(tmp_path / "ev_archive")
        rss_xml = (
            b'<?xml version="1.0" encoding="UTF-8"?>'
            b'<rss version="2.0"><channel><title>Kigali News</title>'
            b'<item><title>Rwanda inflation slows</title><link>https://example.org/n1</link>'
            b'<description>Official report published today.</description></item></channel></rss>'
        )
        rss_in_tx: list[bool] = []

        def _rss_fetcher(fetch_url: str, **_kw):
            rss_in_tx.append(bool(con.in_transaction))
            body = b"User-agent: *\nAllow: /\n" if fetch_url.endswith("robots.txt") else rss_xml
            return type(
                "Resp",
                (),
                {
                    "status_code": 200,
                    "content": body,
                    "text": body.decode("utf-8"),
                    "headers": {"Content-Type": "application/rss+xml"},
                },
            )()

        rss_res = rss_atom.fetch_and_ingest_feed(
            con,
            feed_url="https://example.org/feed.xml",
            publisher_name="Example News",
            robots_text="User-agent: *\nAllow: /\n",
            fetcher=_rss_fetcher,
        )
        assert rss_res["items_created"] == 1
        assert rss_in_tx and all(v is False for v in rss_in_tx)

        snap = evidence.capture_url_snapshot(
            con,
            "https://statistics.gov.rw/cpi.pdf",
            archive_dir=archive_dir,
            fetcher=lambda _u: type(
                "Resp",
                (),
                {"content": b"%PDF-1.4\n%test\n", "status_code": 200, "headers": {"content-type": "application/pdf"}},
            )(),
        )
        assert snap["artifact_path"]
        assert not con.in_transaction
    finally:
        con.close()


# ---------------------------------------------------------------------------
# 2. Market closing and settlement must not wait behind slow AI / fetch
# ---------------------------------------------------------------------------

def test_lifecycle_closing_and_settlement_never_wait_behind_slow_ai_or_sources(tmp_path: Path, monkeypatch):
    db_path, settings, _app = _setup_app(tmp_path, "lifecycle_fast.db")
    con = db.connect(db_path)
    try:
        now = time.time()
        with db.tx(con):
            # Seed overdue open market -> must transition to closed
            open_mid = con.execute(
                "INSERT INTO markets (category, title, rules, source, closes_at, status, created) "
                "VALUES ('Economy', 'Overdue close market', 'Rules are explicit and valid.', 'BNR', ?, 'open', ?)",
                (now - 60, now - 3600),
            ).lastrowid

            # Seed overdue determined market -> must transition to settled
            uid1 = con.execute(
                "INSERT INTO users (phone, name, pw_hash, deposit_limit, created) "
                "VALUES ('250780001001', 'Trader1', 'x', 100000, ?)",
                (now,),
            ).lastrowid
            uid2 = con.execute(
                "INSERT INTO users (phone, name, pw_hash, deposit_limit, created) "
                "VALUES ('250780001002', 'Trader2', 'x', 100000, ?)",
                (now,),
            ).lastrowid
            a1 = con.execute(
                "INSERT INTO users (phone, name, pw_hash, deposit_limit, is_admin, admin_role, created) "
                "VALUES ('250780001003', 'Prop', 'x', 100000, 1, 'owner', ?)",
                (now,),
            ).lastrowid
            a2 = con.execute(
                "INSERT INTO users (phone, name, pw_hash, deposit_limit, is_admin, admin_role, created) "
                "VALUES ('250780001004', 'Appr', 'x', 100000, 1, 'resolver', ?)",
                (now,),
            ).lastrowid
            for uid in (uid1, uid2):
                db.post(con, 20_000, "deposit", user_id=uid, ref=f"stage1:{uid}")
                db.post(con, -20_000, "deposit", account="external", ref=f"stage1:{uid}")

            settle_mid = con.execute(
                "INSERT INTO markets (category, title, rules, source, closes_at, status, created) "
                "VALUES ('Economy', 'Overdue settle market', 'Rules are explicit and valid.', 'BNR', ?, 'open', ?)",
                (now + 3600, now - 3600),
            ).lastrowid
            from app import engine
            engine.place_order(con, uid1, settle_mid, "yes", 60, 5, fee=1)
            engine.place_order(con, uid2, settle_mid, "no", 40, 5, fee=1)
            con.execute("UPDATE markets SET status='determined' WHERE id=?", (settle_mid,))
            con.execute(
                "INSERT INTO determinations (market_id, outcome, observed_value, source_url, evidence_copy, "
                "proposer_id, approver_id, status, proposed_at, approved_at, dispute_until) "
                "VALUES (?, 'yes', '6.5%', 'https://bnr.rw', 'Official communiqué', ?, ?, 'approved', ?, ?, ?)",
                (settle_mid, a1, a2, now - 300, now - 200, now - 10),
            )

            # Seed pending AI job & LLM config so _ai_loop runs immediately
            cid = _seed_cluster(con, suffix="slow")
            _enable_test_llm(con, settings.connector_secret_key)
            enq = ai_pipeline.enqueue_cluster_ai_job(
                con, cluster_id=cid, job_type="process", actor_id=a1
            )
            assert enq["job_id"] > 0
    finally:
        con.close()

    slow_ai_started = threading.Event()
    slow_sources_started = threading.Event()
    release_slow = threading.Event()
    lifecycle_finished_at: list[float] = []

    def _very_slow_llm(*_a, **_kw):
        slow_ai_started.set()
        release_slow.wait(timeout=3.0)
        return _MockResponse(200, {"choices": [{"message": {"content": "{}"}}], "usage": {}})

    def _very_slow_sources(_db_path: str):
        slow_sources_started.set()
        release_slow.wait(timeout=3.0)

    from app import http_safe
    monkeypatch.setattr(ai_pipeline, "validate_llm_base_url", lambda url, **_kw: url)
    monkeypatch.setattr(http_safe, "pooled_request", _very_slow_llm)

    rt = worker.WorkerRuntime(
        settings,
        mode="standalone",
        process_data_sources_fn=_very_slow_sources,
    )

    t0 = time.monotonic()

    async def _exercise():
        task = asyncio.create_task(rt.run_forever(poll_seconds=0.05))
        try:
            deadline = time.time() + 1.5
            while time.time() < deadline:
                if slow_ai_started.is_set() and slow_sources_started.is_set():
                    check = db.connect(db_path)
                    try:
                        m1 = check.execute("SELECT status FROM markets WHERE id=?", (open_mid,)).fetchone()
                        m2 = check.execute("SELECT status, outcome FROM markets WHERE id=?", (settle_mid,)).fetchone()
                        if m1["status"] == "closed" and m2["status"] == "settled":
                            lifecycle_finished_at.append(time.monotonic() - t0)
                            break
                    finally:
                        check.close()
                await asyncio.sleep(0.05)
        finally:
            release_slow.set()
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass

    asyncio.run(_exercise())
    assert lifecycle_finished_at, "Lifecycle did not complete while slow AI/source steps were blocked"
    assert lifecycle_finished_at[0] < 1.5, (
        f"Lifecycle waited behind slow AI/source steps (elapsed={lifecycle_finished_at[0]:.2f}s)"
    )

    verify_con = db.connect(db_path)
    try:
        m1_after = verify_con.execute("SELECT status FROM markets WHERE id=?", (open_mid,)).fetchone()
        m2_after = verify_con.execute("SELECT status, outcome FROM markets WHERE id=?", (settle_mid,)).fetchone()
        assert m1_after["status"] == "closed"
        assert m2_after["status"] == "settled"
        assert m2_after["outcome"] == "yes"
        assert db.health(verify_con)["ok"] is True
    finally:
        verify_con.close()


# ---------------------------------------------------------------------------
# 3. AI draft & conflict check background jobs + deduplication + secret safety
# ---------------------------------------------------------------------------

def test_ai_draft_and_conflict_jobs_queue_dedup_and_redact_failures(tmp_path: Path, monkeypatch):
    db_path, settings, app = _setup_app(tmp_path, "ai_jobs.db")
    admin = _make_admin(db_path, app, "0782000111", role="super_admin")

    con = db.connect(db_path)
    try:
        with db.tx(con):
            cid = _seed_cluster(con, status="published", suffix="jobs")
            _enable_test_llm(con, settings.connector_secret_key)
    finally:
        con.close()

    # Queue AI draft twice -> HTTP 202, second call deduplicated with same job_id
    d1 = admin.post(f"/api/admin/v2/discovery/clusters/{cid}/ai-draft", json={})
    assert d1.status_code == 202, d1.text
    b1 = d1.json()
    assert b1["status"] == "pending"
    assert b1["deduplicated"] is False

    d2 = admin.post(f"/api/admin/v2/discovery/clusters/{cid}/ai-draft", json={})
    assert d2.status_code == 202, d2.text
    b2 = d2.json()
    assert b2["deduplicated"] is True
    assert b2["job_id"] == b1["job_id"]

    # Queue conflict check twice -> HTTP 202, second call deduplicated
    c1 = admin.post(f"/api/admin/v2/discovery/clusters/{cid}/ai-conflict-check", json={})
    assert c1.status_code == 202, c1.text
    cb1 = c1.json()
    assert cb1["status"] == "pending"
    assert cb1["deduplicated"] is False

    c2 = admin.post(f"/api/admin/v2/discovery/clusters/{cid}/ai-conflict-check", json={})
    assert c2.status_code == 202, c2.text
    cb2 = c2.json()
    assert cb2["deduplicated"] is True
    assert cb2["job_id"] == cb1["job_id"]

    con = db.connect(db_path)
    try:
        rows = con.execute(
            "SELECT id, payload_json FROM agent_jobs WHERE status IN ('pending','running')"
        ).fetchall()
        matching = [r for r in rows if json.loads(r["payload_json"]).get("cluster_id") == cid]
        assert len(matching) == 2
    finally:
        con.close()

    jobs_res = admin.get(f"/api/admin/v2/discovery/clusters/{cid}/ai-jobs")
    assert jobs_res.status_code == 200
    assert len(jobs_res.json()["jobs"]) == 2
    assert all(j["status"] == "pending" for j in jobs_res.json()["jobs"])

    monkeypatch.setattr(ai_pipeline, "validate_llm_base_url", lambda url, **_kw: url)

    def _ok_llm(*args, headers=None, content=None, json_arg=None, timeout=None, follow_redirects=False, **_extra):
        prompt = content.decode("utf-8", errors="replace") if isinstance(content, (bytes, bytearray)) else str(json_arg or content or "")
        if "conflict" in prompt.lower() or "contradict" in prompt.lower():
            resp_text = json.dumps(
                {"conflict_detected": False, "confidence": 0.92, "summary": "No conflict across active stories."}
            )
        else:
            resp_text = json.dumps(
                {
                    "title_en": "BNR keeps policy rate at 6.5%",
                    "title_fr": "La BNR maintient le taux directeur à 6,5 %",
                    "title_rw": "BNR yagumishije igipimo kuri 6.5%",
                    "summary_en": "BNR Monetary Policy Committee maintained the policy rate at 6.5%.",
                    "summary_fr": "Le comité de la BNR a maintenu le taux directeur à 6,5 %.",
                    "summary_rw": "Komite ya BNR yagumishije igipimo cya politiki y'ifaranga kuri 6.5%.",
                    "category": "Economy",
                    "suggested_links": [],
                }
            )
        return _MockResponse(200, {"choices": [{"message": {"content": resp_text}}], "usage": {"prompt_tokens": 20, "completion_tokens": 20}})

    from app import http_safe
    monkeypatch.setattr(http_safe, "pooled_request", _ok_llm)
    rt = worker.WorkerRuntime(settings, mode="standalone")
    summary = rt.run_ai_jobs_step()
    assert summary["processed"] == 2
    assert summary["failed"] == 0

    jobs_after = admin.get(f"/api/admin/v2/discovery/clusters/{cid}/ai-jobs")
    assert jobs_after.status_code == 200
    assert {j["status"] for j in jobs_after.json()["jobs"]} == {"completed"}

    # Failure case: secret key appearing in exception must be redacted in agent_jobs & API output
    def _failing_llm(*_a, **_kw):
        raise RuntimeError(f"upstream rejected Bearer {FAKE_KEY} due to quota")

    monkeypatch.setattr(http_safe, "pooled_request", _failing_llm)
    d3 = admin.post(f"/api/admin/v2/discovery/clusters/{cid}/ai-draft", json={})
    assert d3.status_code == 202
    fail_summary = rt.run_ai_jobs_step()
    assert fail_summary["failed"] == 1
    jobs_err = admin.get(f"/api/admin/v2/discovery/clusters/{cid}/ai-jobs").json()["jobs"]
    latest = jobs_err[0]
    assert latest["status"] in ("pending", "failed")
    assert latest["attempts"] >= 1
    assert FAKE_KEY not in (latest.get("error") or "")
    assert "REDACTED" in (latest.get("error") or "")


# ---------------------------------------------------------------------------
# 4. Heartbeat, standalone callbacks, safe GETs, synchronous=NORMAL
# ---------------------------------------------------------------------------

def test_worker_heartbeat_callbacks_sse_and_synchronous_full(tmp_path: Path, monkeypatch):
    db_path, settings, app = _setup_app(tmp_path, "heartbeat.db")
    admin = _make_admin(db_path, app, "0783000111", role="super_admin")

    con = db.connect(db_path)
    try:
        sync_mode = con.execute("PRAGMA synchronous").fetchone()[0]
        assert int(sync_mode) == 1, f"Expected PRAGMA synchronous=NORMAL (1), got {sync_mode}"

        # Before any heartbeat: stopped
        h0 = worker.get_worker_health(con)
        assert h0["worker_status"] == "stopped"
        assert h0["worker_mode"] == "unknown"

        # Standalone heartbeat transitions healthy -> stale -> stopped by age
        rt_standalone = worker.WorkerRuntime(settings, mode="standalone", owner="test-standalone")
        now = time.time()
        rt_standalone.record_heartbeat(con, now=now)
        h_ok = worker.get_worker_health(con, now=now + 2.0)
        assert h_ok["worker_status"] == "healthy"
        assert h_ok["worker_mode"] == "standalone"

        h_stale = worker.get_worker_health(con, now=now + 20.0)
        assert h_stale["worker_status"] == "stale"

        h_stopped = worker.get_worker_health(con, now=now + 90.0)
        assert h_stopped["worker_status"] == "stopped"

        # Embedded heartbeat reports worker_mode='embedded'
        rt_embedded = worker.WorkerRuntime(settings, mode="embedded", owner="test-embedded")
        rt_embedded.record_heartbeat(con, now=now)
        h_emb = worker.get_worker_health(con, now=now + 1.0)
        assert h_emb["worker_status"] == "healthy"
        assert h_emb["worker_mode"] == "embedded"
    finally:
        con.close()

    # Standalone callbacks must both be wired (not None)
    sync_nba_fn, process_sources_fn = main.build_worker_callbacks(settings)
    assert callable(sync_nba_fn)
    assert callable(process_sources_fn)

    # Set heartbeat stopped in DB while embedded worker env is disabled so /api/health,
    # /api/admin/health/workers, and SSE stream consistently report worker_status='stopped'
    monkeypatch.setenv("WORKER_EMBEDDED", "0")
    con = db.connect(db_path)
    try:
        with db.tx(con):
            con.execute(
                "UPDATE worker_leases SET updated=?, lease_expiry=? WHERE job_name=?",
                (time.time() - 120.0, time.time() - 100.0, worker.WORKER_HEARTBEAT_JOB),
            )
    finally:
        con.close()

    pub_health = admin.get("/api/health")
    assert pub_health.status_code == 200
    assert pub_health.json()["worker"]["worker_status"] == "stopped"

    workers_health = admin.get("/api/admin/health/workers")
    assert workers_health.status_code == 200
    assert workers_health.json()["worker_status"] == "stopped"
    assert workers_health.json()["worker_mode"] == "embedded"

    sse_res = admin.get("/api/admin/v2/stream?max_events=1")
    assert sse_res.status_code == 200
    assert "worker_status" in sse_res.text
    assert '"stopped"' in sse_res.text

    # GET /api/markets must NOT run lifecycle_tick or close an overdue open market
    con = db.connect(db_path)
    try:
        with db.tx(con):
            mid = con.execute(
                "INSERT INTO markets (category, title, rules, source, closes_at, status, created) "
                "VALUES ('Economy', 'Safe GET test market', 'Explicit rule text.', 'BNR', ?, 'open', ?)",
                (time.time() - 120, time.time() - 3600),
            ).lastrowid
    finally:
        con.close()

    list_res = admin.get("/api/markets")
    assert list_res.status_code == 200
    detail_res = admin.get(f"/api/markets/{mid}")
    assert detail_res.status_code == 200
    # View projection shows closed past closes_at, while stored DB row stays untouched (GET must not mutate lifecycle)
    assert detail_res.json()["status"] == "closed"
    con = db.connect(db_path)
    try:
        db_row = con.execute("SELECT status FROM markets WHERE id=?", (mid,)).fetchone()
        assert db_row["status"] == "open"
        audit_cnt = con.execute("SELECT COUNT(*) FROM market_audit WHERE market_id=?", (mid,)).fetchone()[0]
        assert audit_cnt == 0
    finally:
        con.close()
