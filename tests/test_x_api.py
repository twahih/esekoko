"""Stage 4 tests: Official X (Twitter) API v2 connector, billing cap, deletion sync & AI exclusion."""
from __future__ import annotations

import json
import time
from pathlib import Path
from typing import Any

import httpx
import pytest
from fastapi.testclient import TestClient

from app import cache as cache_mod
from app import connectors, db, main
from app.config import Settings
from app.sources import REGISTRY, rss_atom, runner, x_api

FAKE_BEARER = "AAAAAAAAAAAAAAAAAAAAATestSecretBearerTokenNeverExpose999"
BNR_USER_ID = "2841928371"


def _setup_app(tmp_path: Path, *, budget_usd: float = 12.0):
    path = str(tmp_path / "x_stage4.db")
    bdir = str(tmp_path / "backups")
    settings = Settings(
        db_path=path,
        mode="play",
        csrf_required=0,
        backup_directory=bdir,
        admin_step_up_ttl_seconds=300,
        x_monthly_budget_usd=budget_usd,
    )
    app = main.create_app(settings)
    return path, settings, app


def _make_admin(path: str, app, phone: str, role: str, name: str = "Admin"):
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
    con.close()
    login = client.post(
        "/api/admin/login",
        json={"phone": norm_phone, "password": "password1", "totp_code": main.totp_code(secret)},
    )
    assert login.status_code == 200, login.text
    step_up = client.post("/api/admin/totp/step-up", json={"code": main.totp_code(secret)})
    assert step_up.status_code == 200, step_up.text
    return client


def _register_reader(app, phone: str, name: str = "Reader"):
    client = TestClient(app)
    res = client.post(
        "/api/register",
        json={"phone": phone, "name": name, "password": "password1", "adult": True},
    )
    assert res.status_code == 200, res.text
    return client


def _bnr_user_payload() -> dict[str, Any]:
    return {
        "data": {
            "id": BNR_USER_ID,
            "name": "National Bank of Rwanda",
            "username": "CentralBankRw",
            "verified": True,
            "profile_image_url": "https://pbs.twimg.com/profile_images/bnr_normal.jpg",
        }
    }


def _bnr_tweets_payload(posts: list[dict[str, Any]]) -> dict[str, Any]:
    newest = max((str(p["id"]) for p in posts), key=lambda s: int(s)) if posts else ""
    oldest = min((str(p["id"]) for p in posts), key=lambda s: int(s)) if posts else ""
    return {
        "data": posts,
        "meta": {
            "result_count": len(posts),
            **({"newest_id": newest, "oldest_id": oldest} if posts else {}),
        },
    }


def test_parse_x_account_references_and_compliance_guards():
    assert x_api.parse_account_reference("@CentralBankRw")["username"] == "CentralBankRw"
    assert x_api.parse_account_reference("CentralBankRw")["canonical_input"] == "https://x.com/CentralBankRw"
    assert x_api.parse_account_reference("https://x.com/CentralBankRw/status/123")["username"] == "CentralBankRw"
    assert x_api.parse_account_reference("https://twitter.com/CentralBankRw")["username"] == "CentralBankRw"
    assert x_api.parse_account_reference(BNR_USER_ID)["kind"] == "user_id"

    for bad in (
        "",
        "http://x.com/CentralBankRw",
        "https://evil.example.com/CentralBankRw",
        "https://127.0.0.1/CentralBankRw",
        "https://x.com/explore",
        "bad handle!",
        "a_very_long_invalid_username_exceeding_15",
    ):
        with pytest.raises(x_api.XApiError):
            x_api.parse_account_reference(bad)

    # AI exclusion compliance invariant
    assert x_api.is_ai_eligible({"item_type": "x_post", "canonical_url": "https://x.com/CentralBankRw/status/1"}) is False
    assert x_api.is_ai_eligible({"item_type": "article", "canonical_url": "https://x.com/CentralBankRw/status/1"}) is False
    assert x_api.is_ai_eligible({"item_type": "article", "canonical_url": "https://twitter.com/u/status/2"}) is False
    assert x_api.is_ai_eligible({"item_type": "article", "canonical_url": "https://statistics.gov.rw/press"}) is True

    filtered = x_api.filter_ai_eligible_items([
        {"item_type": "x_post", "id": 1},
        {"item_type": "article", "id": 2, "canonical_url": "https://statistics.gov.rw/a"},
        {"item_type": "official_data", "id": 3, "canonical_url": "https://bnr.rw/b"},
    ])
    assert [it["id"] for it in filtered] == [2, 3]


def test_x_since_id_dedup_exact_credit_ledger_and_no_secret_leak(tmp_path):
    path, _settings, _app = _setup_app(tmp_path, budget_usd=10.0)
    con = db.connect(path)
    mem_cache = cache_mod.CacheClient()
    seen_calls: list[tuple[str, dict[str, str]]] = []

    post_1 = {
        "id": "1900000000000000101",
        "text": "MPC keeps Central Bank Rate unchanged at 6.5% for Q2 2026. Full statement on bnr.rw. " * 4,
        "created_at": "2026-04-01T09:00:00Z",
        "lang": "en",
    }
    post_2 = {
        "id": "1900000000000000202",
        "text": "USD/RWF official average exchange rate update published for today.",
        "created_at": "2026-04-04T10:30:00Z",
        "lang": "en",
    }
    post_3 = {
        "id": "1900000000000000303",
        "text": "BNR releases quarterly financial stability report covering banking sector liquidity.",
        "created_at": "2026-04-06T14:00:00Z",
        "lang": "en",
    }

    def fake_fetcher(url: str, *, headers=None, timeout=15.0):
        parsed = httpx.URL(url)
        assert parsed.host == "api.x.com"
        assert (headers or {}).get("Authorization") == f"Bearer {FAKE_BEARER}"
        params = dict(parsed.params)
        seen_calls.append((parsed.path, params))
        if parsed.path.startswith("/2/users/by/username/"):
            return httpx.Response(200, json=_bnr_user_payload())
        if parsed.path == f"/2/users/{BNR_USER_ID}/tweets":
            since = params.get("since_id")
            if since == "1900000000000000202":
                # Simulate X returning 1 brand-new post + even if caller re-sent an old one, dedup must avoid double-bill
                return httpx.Response(200, json=_bnr_tweets_payload([post_3, post_2]))
            return httpx.Response(200, json=_bnr_tweets_payload([post_1, post_2]))
        raise AssertionError(f"Unexpected X API endpoint: {parsed.path}")

    try:
        res1 = x_api.ingest_account(
            con,
            account_input="@CentralBankRw",
            default_category="Finance",
            default_language="en",
            bearer_token=FAKE_BEARER,
            budget_usd=10.0,
            cache=mem_cache,
            fetcher=fake_fetcher,
        )

        # 1 profile ($0.010) + 2 unique posts (2 * $0.005 = $0.010) = $0.020
        assert res1["items_created"] == 2
        assert res1["billed_unique_posts"] == 2
        assert res1["billed_usd"] == pytest.approx(0.020, abs=1e-6)
        assert res1["newest_since_id"] == "1900000000000000202"
        assert res1["ai_training_allowed"] is False

        rows = con.execute("SELECT * FROM content_items WHERE item_type='x_post' ORDER BY external_id ASC").fetchall()
        assert len(rows) == 2
        assert rows[0]["canonical_url"] == "https://x.com/CentralBankRw/status/1900000000000000101"
        assert rows[0]["author"] == "@CentralBankRw"
        assert rows[0]["publisher_name"] == "National Bank of Rwanda"
        assert len(rows[0]["excerpt"]) <= rss_atom.EXCERPT_MAX_CHARS
        assert "x.com" in (rows[0]["attribution_text"] or "")

        # Verify bearer token never appears in raw_payloads
        raw_row = con.execute("SELECT * FROM raw_payloads WHERE id=?", (rows[0]["raw_payload_id"],)).fetchone()
        assert FAKE_BEARER not in (raw_row["http_meta_json"] or "")
        body_text = raw_row["body"].decode("utf-8", errors="ignore") if isinstance(raw_row["body"], (bytes, bytearray)) else str(raw_row["body"] or "")
        assert FAKE_BEARER not in body_text

        # Second incremental poll: uses cached profile (0 profile bill) + since_id=202; only post_3 is newly billed ($0.005)
        res2 = x_api.ingest_account(
            con,
            account_input="@CentralBankRw",
            default_category="Finance",
            default_language="en",
            resolved_user_id=res1["account"]["user_id"],
            resolved_username=res1["account"]["username"],
            resolved_display_name=res1["account"]["name"],
            since_id=res1["newest_since_id"],
            bearer_token=FAKE_BEARER,
            budget_usd=10.0,
            cache=mem_cache,
            fetcher=fake_fetcher,
        )

        assert seen_calls[-1][0] == f"/2/users/{BNR_USER_ID}/tweets"
        assert seen_calls[-1][1].get("since_id") == "1900000000000000202"
        assert res2["items_created"] == 1
        assert res2["items_deduped"] == 1
        assert res2["billed_unique_posts"] == 1
        assert res2["billed_usd"] == pytest.approx(0.005, abs=1e-6)
        assert res2["newest_since_id"] == "1900000000000000303"

        usage = x_api.get_monthly_usage_summary(con, budget_usd=10.0)
        assert usage["posts_read_month"] == 3
        assert usage["profiles_read_month"] == 1
        assert usage["monthly_spend_usd"] == pytest.approx(0.025, abs=1e-6)
    finally:
        con.close()


def test_x_hard_monthly_budget_cap_and_auth_error_redaction(tmp_path):
    path, settings, _app = _setup_app(tmp_path, budget_usd=0.012)
    con = db.connect(path)
    mem_cache = cache_mod.CacheClient()
    try:
        # Missing token fails cleanly with 503
        with pytest.raises(x_api.XApiAuthError) as missing:
            x_api.resolve_user("@CentralBankRw", bearer_token="", cache=mem_cache)
        assert missing.value.status_code == 503

        # Auth error never leaks token
        def bad_auth(url: str, *, headers=None, timeout=15.0):
            return httpx.Response(401, json={"title": "Unauthorized", "detail": f"Invalid Bearer {FAKE_BEARER}"})

        with pytest.raises(x_api.XApiAuthError) as auth_err:
            x_api.resolve_user("@CentralBankRw", bearer_token=FAKE_BEARER, cache=mem_cache, fetcher=bad_auth)
        assert FAKE_BEARER not in str(auth_err.value)

        # Pre-seed spend at cap ($0.012 / $0.012)
        with db.tx(con):
            con.execute(
                "INSERT INTO ai_usage_ledger "
                "(service, model_or_endpoint, input_tokens_or_units, output_tokens, estimated_usd, job_id, created_at) "
                "VALUES ('x_api', 'users/tweets', 3, 0, 0.015, NULL, ?)",
                (time.time(),),
            )
            cfg = {
                "handle": "@CentralBankRw",
                "feed_url": "https://x.com/CentralBankRw",
                "feed_kind": "x_api",
                "publisher_name": "BNR",
                "default_category": "Finance",
                "language": "en",
                "poll_interval_seconds": 1800,
                "max_results": 10,
                "resolved_user_id": BNR_USER_ID,
                "resolved_username": "CentralBankRw",
                "resolved_display_name": "National Bank of Rwanda",
                "ai_training_allowed": False,
            }
            now = time.time()
            source_id = int(
                con.execute(
                    "INSERT INTO data_sources "
                    "(source_key, name, enabled, config_encrypted, health, requests_used_today, request_limit, created, updated) "
                    "VALUES ('x_api_bnr', 'BNR Official', 1, ?, 'unknown', 0, 500, ?, ?)",
                    (connectors.encrypt_config(cfg, settings.connector_secret_key), now, now),
                ).lastrowid
            )
            job_id = int(
                con.execute(
                    "INSERT INTO sync_jobs (source_id, job_type, schedule_seconds, next_run, lease_owner, lease_expiry) "
                    "VALUES (?, 'discovery_poll', 1800, ?, NULL, NULL)",
                    (source_id, now - 10),
                ).lastrowid
            )

        called = False

        def should_not_call(url: str, *, headers=None, timeout=15.0):
            nonlocal called
            called = True
            raise AssertionError("Must not call X API once monthly cap is exhausted")

        src_row = con.execute("SELECT * FROM data_sources WHERE id=?", (source_id,)).fetchone()
        job_row = con.execute("SELECT * FROM sync_jobs WHERE id=?", (job_id,)).fetchone()
        res = runner.run_source_job(
            con,
            src_row,
            job_row,
            handler=lambda c, sr, jr, cf: x_api.run_scheduled_poll(
                c,
                sr,
                jr,
                cf,
                secret_key=settings.connector_secret_key,
                bearer_token=FAKE_BEARER,
                budget_usd=0.012,
                cache=mem_cache,
                fetcher=should_not_call,
            ),
            secret_key=settings.connector_secret_key,
            now=now,
        )
        assert not called
        assert res["status"] == "budget_exhausted"
        updated_src = con.execute("SELECT health, last_error FROM data_sources WHERE id=?", (source_id,)).fetchone()
        assert updated_src["health"] == "paused"
        assert "budget" in (updated_src["last_error"] or "").lower()
    finally:
        con.close()


def test_end_to_end_x_control_to_discovery_and_deletion_compliance_sync(tmp_path, monkeypatch):
    path, _settings, app = _setup_app(tmp_path, budget_usd=12.0)
    monkeypatch.setenv("X_BEARER_TOKEN", FAKE_BEARER)
    cache_mod.get_cache()._memory._kv.clear()

    post_keep = {
        "id": "1900000000000001001",
        "text": "Rwanda Coffee Exports report posted by official channel for Q1 2026.",
        "created_at": "2026-04-05T11:00:00Z",
        "lang": "en",
    }
    post_delete = {
        "id": "1900000000000001002",
        "text": "Temporary scheduling advisory from Amahoro Stadium organizers for Friday match.",
        "created_at": "2026-04-01T08:00:00Z",
        "lang": "en",
    }
    deleted_mode = {"active": False}

    def mock_x_http(url: str, *, headers=None, timeout=15.0):
        parsed = httpx.URL(url)
        assert parsed.host == "api.x.com"
        assert (headers or {}).get("Authorization") == f"Bearer {FAKE_BEARER}"
        if parsed.path.startswith("/2/users/by/username/"):
            return httpx.Response(200, json=_bnr_user_payload())
        if parsed.path == f"/2/users/{BNR_USER_ID}/tweets":
            return httpx.Response(200, json=_bnr_tweets_payload([post_keep, post_delete]))
        if parsed.path == "/2/tweets":
            if deleted_mode["active"]:
                return httpx.Response(
                    200,
                    json={
                        "data": [{"id": post_keep["id"]}],
                        "errors": [
                            {
                                "value": post_delete["id"],
                                "resource_id": post_delete["id"],
                                "title": "Not Found Error",
                                "type": "https://api.x.com/2/problems/resource-not-found",
                                "detail": "Post has been deleted by author.",
                            }
                        ],
                    },
                )
            return httpx.Response(200, json={"data": [{"id": post_keep["id"]}, {"id": post_delete["id"]}]})
        raise AssertionError(f"Unexpected remote URL: {url}")

    monkeypatch.setattr(connectors, "fetch_safe", mock_x_http)

    admin = _make_admin(path, app, "0788200201", "system_operator", "Ops Admin")
    editor = _make_admin(path, app, "0788200202", "content_operator", "Editorial Desk")
    reader = _register_reader(app, "0788200203", "Public Reader")

    # Overview exposes live X posture without exposing bearer token
    ov = editor.get("/api/admin/v2/discovery/overview")
    assert ov.status_code == 200, ov.text
    ov_data = ov.json()
    assert ov_data["x_posture"]["x_enabled"] is True
    assert ov_data["x_posture"]["bearer_token_configured"] is True
    assert ov_data["x_posture"]["ai_training_policy"] == "strictly_excluded"
    assert FAKE_BEARER not in ov.text

    # Register official X account
    add_res = admin.post(
        "/api/admin/v2/discovery/sources",
        json={
            "name": "BNR Official X",
            "x_handle": "@CentralBankRw",
            "feed_kind": "x_api",
            "default_category": "Finance",
            "language": "en",
            "poll_interval_seconds": 1800,
            "max_results": 10,
            "enabled": True,
            "reason": "Enable official BNR X feed for Stage 4",
        },
    )
    assert add_res.status_code == 200, add_res.text
    source_id = add_res.json()["id"]
    assert add_res.json()["config"]["resolved_user_id"] == BNR_USER_ID
    assert add_res.json()["config"]["ai_training_allowed"] is False
    assert FAKE_BEARER not in add_res.text

    # /api/admin/data-sources handles x_api_* rows cleanly
    ds_res = admin.get("/api/admin/data-sources")
    assert ds_res.status_code == 200, ds_res.text
    assert any(inst["id"] == source_id for inst in ds_res.json()["instances"])

    # Test route resolves account cleanly
    test_res = admin.post(f"/api/admin/v2/discovery/sources/{source_id}/test")
    assert test_res.status_code == 200, test_res.text
    assert test_res.json()["ok"] is True
    assert test_res.json()["username"] == "CentralBankRw"

    # Ingest 2 posts
    ing_res = editor.post(f"/api/admin/v2/discovery/sources/{source_id}/ingest", json={})
    assert ing_res.status_code == 200, ing_res.text
    ing = ing_res.json()
    assert ing["items_created"] == 2
    assert ing["newest_since_id"] == post_delete["id"]
    assert len(ing["cluster_ids"]) == 2
    assert FAKE_BEARER not in ing_res.text

    # Publish both clusters
    q_res = editor.get("/api/admin/v2/discovery/queue?bucket=needs_review&item_type=x_post")
    assert q_res.status_code == 200, q_res.text
    clusters = q_res.json()["items"]
    assert len(clusters) == 2
    for cl in clusters:
        pub = editor.post(
            f"/api/admin/v2/discovery/clusters/{cl['id']}/decision",
            json={"action": "approve_publish", "reason": "Verified official X announcement"},
        )
        assert pub.status_code == 200, pub.text

    # Both appear in public Discovery feed before deletion
    feed_before = reader.get("/api/discovery/feed?tab=latest").json()
    assert len(feed_before["clusters"]) == 2

    # Trigger upstream deletion sync -> post_delete disappears immediately from API & empty cluster retracts
    deleted_mode["active"] = True
    sync_res = editor.post("/api/admin/v2/discovery/x/sync-deletes")
    assert sync_res.status_code == 200, sync_res.text
    sync_data = sync_res.json()
    assert sync_data["checked"] == 2
    assert sync_data["deleted_count"] == 1
    assert sync_data["deleted_external_ids"] == [post_delete["id"]]
    assert len(sync_data["retracted_cluster_ids"]) == 1

    feed_after = reader.get("/api/discovery/feed?tab=latest").json()
    assert len(feed_after["clusters"]) == 1
    remaining_ext = feed_after["clusters"][0]["items"][0]["external_id"]
    assert remaining_ext == post_keep["id"]

    search_deleted = reader.get("/api/discovery/search?q=Amahoro").json()
    assert search_deleted["stories"] == []

    # Verify /x/usage separates X spend from AI spend and exposes ledger + delete sync jobs
    usage_res = editor.get("/api/admin/v2/discovery/x/usage")
    assert usage_res.status_code == 200, usage_res.text
    u_data = usage_res.json()
    assert u_data["ai_training_policy"] == "strictly_excluded"
    assert u_data["summary"]["posts_read_month"] == 2
    assert u_data["summary"]["profiles_read_month"] == 1
    assert u_data["summary"]["monthly_spend_usd"] == pytest.approx(0.020, abs=1e-6)
    assert len(u_data["recent_delete_syncs"]) == 1

    ov_after = editor.get("/api/admin/v2/discovery/overview").json()
    assert ov_after["ai_posture"]["monthly_spend_usd"] == 0.0
    assert ov_after["x_posture"]["active_x_posts"] == 1
    assert ov_after["x_posture"]["deleted_x_posts"] == 1

    # Registry check: x_api has zero secret fields stored in DB config
    assert "x_api" in REGISTRY
    assert REGISTRY["x_api"]["secret_fields"] == []
