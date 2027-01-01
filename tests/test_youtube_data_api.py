"""Tests for official YouTube Data API v3 integration in eSokoko Discovery."""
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
from app.sources import REGISTRY, rss_atom, runner, youtube_api

ISANGO_CHANNEL_ID = "UCt6xcbKhUohgLai1kTIfxyA"
ISANGO_UPLOADS_ID = "UUt6xcbKhUohgLai1kTIfxyA"
FAKE_API_KEY = "AIzaSyTestSecretKeyNeverExpose999"


def _setup_app(tmp_path: Path):
    path = str(tmp_path / "yt_discovery.db")
    bdir = str(tmp_path / "backups")
    settings = Settings(
        db_path=path,
        mode="play",
        csrf_required=0,
        backup_directory=bdir,
        admin_step_up_ttl_seconds=300,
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


def _isango_channel_payload() -> dict[str, Any]:
    return {
        "kind": "youtube#channelListResponse",
        "items": [
            {
                "id": ISANGO_CHANNEL_ID,
                "snippet": {
                    "title": "Isango Star TV",
                    "description": "Isango Star Rwanda news, culture & sports",
                    "customUrl": "@IsangoStar",
                    "defaultLanguage": "rw",
                    "thumbnails": {
                        "high": {"url": "https://yt3.ggpht.com/isango_high.jpg"},
                    },
                },
                "contentDetails": {
                    "relatedPlaylists": {
                        "uploads": ISANGO_UPLOADS_ID,
                    }
                },
            }
        ],
    }


def _isango_playlist_payload(video_ids: list[str] | None = None) -> dict[str, Any]:
    vids = video_ids or ["isangoVid001", "isangoVid002"]
    items = []
    for idx, vid in enumerate(vids):
        items.append(
            {
                "snippet": {
                    "title": f"Isango Star Bulletin #{idx + 1}",
                    "description": f"Bulletin {idx + 1} summary",
                    "publishedAt": f"2026-04-0{min(9, idx + 1)}T10:30:00Z",
                    "channelId": ISANGO_CHANNEL_ID,
                    "channelTitle": "Isango Star TV",
                    "resourceId": {"kind": "youtube#video", "videoId": vid},
                    "thumbnails": {"high": {"url": f"https://i.ytimg.com/vi/{vid}/hqdefault.jpg"}},
                },
                "contentDetails": {
                    "videoId": vid,
                    "videoPublishedAt": f"2026-04-0{min(9, idx + 1)}T10:30:00Z",
                },
            }
        )
    # Include a private video entry in the playlist to verify graceful skipping
    items.append(
        {
            "snippet": {
                "title": "Private video",
                "description": "This video is private.",
                "publishedAt": "2026-04-03T08:00:00Z",
                "channelId": ISANGO_CHANNEL_ID,
                "resourceId": {"kind": "youtube#video", "videoId": "privVid99999"},
            },
            "contentDetails": {"videoId": "privVid99999"},
        }
    )
    return {"kind": "youtube#playlistItemListResponse", "items": items}


def _isango_videos_payload(requested_ids: list[str]) -> dict[str, Any]:
    items = []
    for idx, vid in enumerate(requested_ids):
        if vid == "unavailVid88":
            items.append(
                {
                    "id": vid,
                    "snippet": {
                        "title": "Deleted video",
                        "description": "",
                        "publishedAt": "2026-04-02T09:00:00Z",
                        "channelId": ISANGO_CHANNEL_ID,
                        "channelTitle": "Isango Star TV",
                    },
                    "status": {"uploadStatus": "rejected", "privacyStatus": "private", "embeddable": False},
                }
            )
            continue
        long_desc = (
            "Amakuru agezweho y'ubukungu n'imikino i Kigali: Bank of Kigali (BK Group) "
            "and Rwanda Premier League highlights from Isango Star reporters. " * 4
        )
        items.append(
            {
                "id": vid,
                "snippet": {
                    "title": f"Isango Star Live Report ({vid})",
                    "description": long_desc,
                    "publishedAt": "2026-04-04T12:15:00Z",
                    "channelId": ISANGO_CHANNEL_ID,
                    "channelTitle": "Isango Star TV",
                    "defaultAudioLanguage": "rw",
                    "tags": ["Rwanda", "Kigali", "Isango Star"],
                    "thumbnails": {
                        "default": {"url": f"https://i.ytimg.com/vi/{vid}/default.jpg"},
                        "maxres": {"url": f"https://i.ytimg.com/vi/{vid}/maxresdefault.jpg"},
                    },
                },
                "contentDetails": {"duration": f"PT4M{15 + (idx % 40):02d}S"},
                "status": {"uploadStatus": "processed", "privacyStatus": "public", "embeddable": True},
                "statistics": {"viewCount": "1420", "likeCount": "85"},
            }
        )
    return {"kind": "youtube#videoListResponse", "items": items}


def test_parse_channel_references_and_ssrf_guards():
    by_id = youtube_api.parse_channel_reference(ISANGO_CHANNEL_ID)
    assert by_id["kind"] == "id"
    assert by_id["channel_id"] == ISANGO_CHANNEL_ID
    assert by_id["value"] == ISANGO_CHANNEL_ID

    by_handle = youtube_api.parse_channel_reference("@IsangoStar")
    assert by_handle["kind"] == "handle"
    assert by_handle["value"] == "@IsangoStar"

    by_handle_url = youtube_api.parse_channel_reference("https://www.youtube.com/@IsangoStar/videos")
    assert by_handle_url["kind"] == "handle"
    assert by_handle_url["value"] == "@IsangoStar"

    by_chan_url = youtube_api.parse_channel_reference(f"https://youtube.com/channel/{ISANGO_CHANNEL_ID}")
    assert by_chan_url["channel_id"] == ISANGO_CHANNEL_ID

    by_atom = youtube_api.parse_channel_reference(
        f"https://www.youtube.com/feeds/videos.xml?channel_id={ISANGO_CHANNEL_ID}"
    )
    assert by_atom["channel_id"] == ISANGO_CHANNEL_ID

    by_legacy = youtube_api.parse_channel_reference("https://www.youtube.com/user/IsangoStarRW")
    assert by_legacy["kind"] == "username"
    assert by_legacy["value"] == "IsangoStarRW"

    for bad in (
        "",
        "http://www.youtube.com/@IsangoStar",
        "https://evil.example.com/@IsangoStar",
        "https://127.0.0.1/channel/UCt6xcbKhUohgLai1kTIfxyA",
        "not a valid channel!",
    ):
        with pytest.raises(youtube_api.YouTubeApiError):
            youtube_api.parse_channel_reference(bad)


def test_youtube_api_resolution_playlist_enrichment_dedup_and_batching(tmp_path):
    path, _settings, _app = _setup_app(tmp_path)
    con = db.connect(path)
    mem_cache = cache_mod.CacheClient()
    seen_calls: list[tuple[str, dict[str, str], dict[str, str]]] = []

    def fake_fetcher(url: str, *, headers=None, timeout=15.0):
        parsed = httpx.URL(url)
        endpoint = parsed.path.rsplit("/", 1)[-1]
        params = dict(parsed.params)
        seen_calls.append((endpoint, params, dict(headers or {})))
        assert "key" not in params, "API key must travel in header, never query string"
        assert (headers or {}).get("X-goog-api-key") == FAKE_API_KEY
        assert endpoint != "search", "routine polling must never call search.list"

        if endpoint == "channels":
            return httpx.Response(200, json=_isango_channel_payload())
        if endpoint == "playlistItems":
            return httpx.Response(200, json=_isango_playlist_payload(["ytVidA111", "ytVidB222", "unavailVid88"]))
        if endpoint == "videos":
            req_ids = [v for v in params["id"].split(",") if v]
            return httpx.Response(200, json=_isango_videos_payload(req_ids))
        raise AssertionError(f"Unexpected endpoint: {endpoint}")

    try:
        res1 = youtube_api.ingest_channel(
            con,
            channel_input=ISANGO_CHANNEL_ID,
            publisher_name="Isango Star",
            default_category="Culture",
            default_language="rw",
            api_key=FAKE_API_KEY,
            cache=mem_cache,
            fetcher=fake_fetcher,
        )

        assert res1["items_seen"] == 3
        assert res1["items_created"] == 2
        assert res1["items_skipped_unavailable"] == 2  # Private video in playlist + deleted/rejected video in videos.list
        assert res1["requests_used"] == 3  # channels.list + playlistItems.list + videos.list
        assert res1["channel"]["channel_id"] == ISANGO_CHANNEL_ID
        assert res1["channel"]["uploads_playlist_id"] == ISANGO_UPLOADS_ID

        rows = con.execute("SELECT * FROM content_items WHERE item_type='youtube_video' ORDER BY id ASC").fetchall()
        assert len(rows) == 2
        first = rows[0]
        assert first["external_id"] == "ytVidA111"
        assert first["canonical_url"] == "https://www.youtube.com/watch?v=ytVidA111"
        assert first["channel_id"] == ISANGO_CHANNEL_ID
        assert first["publisher_name"] == "Isango Star"
        assert first["thumbnail_url"] == "https://i.ytimg.com/vi/ytVidA111/maxresdefault.jpg"
        assert int(first["duration_seconds"]) > 240
        assert len(first["excerpt"]) <= rss_atom.EXCERPT_MAX_CHARS
        assert first["language"] == "rw"

        raw_row = con.execute("SELECT * FROM raw_payloads WHERE id=?", (first["raw_payload_id"],)).fetchone()
        assert raw_row is not None
        assert FAKE_API_KEY not in (raw_row["http_meta_json"] or "")
        body_text = (
            raw_row["body"].decode("utf-8", errors="ignore")
            if isinstance(raw_row["body"], (bytes, bytearray))
            else str(raw_row["body"] or "")
        )
        assert FAKE_API_KEY not in body_text

        # Second ingest with known uploads playlist + cache: must NOT call videos.list again for seen IDs
        calls_before = len(seen_calls)
        res2 = youtube_api.ingest_channel(
            con,
            channel_input=ISANGO_CHANNEL_ID,
            resolved_channel_id=ISANGO_CHANNEL_ID,
            uploads_playlist_id=ISANGO_UPLOADS_ID,
            resolved_channel_title="Isango Star TV",
            publisher_name="Isango Star",
            default_category="Culture",
            default_language="rw",
            api_key=FAKE_API_KEY,
            cache=mem_cache,
            fetcher=fake_fetcher,
        )
        assert len(seen_calls) == calls_before  # 100% cache hit for unchanged playlist within TTL
        assert res2["items_created"] == 0
        assert res2["items_deduped"] >= 2

        # Force playlist refresh with an extra new video: only the 1 new ID hits videos.list
        calls_before_force = len(seen_calls)
        seen_ids_sent: list[list[str]] = []

        def fake_fetcher_with_new(url: str, *, headers=None, timeout=15.0):
            parsed = httpx.URL(url)
            endpoint = parsed.path.rsplit("/", 1)[-1]
            params = dict(parsed.params)
            if endpoint == "playlistItems":
                return httpx.Response(200, json=_isango_playlist_payload(["ytVidA111", "ytVidB222", "ytVidC333"]))
            if endpoint == "videos":
                req_ids = [v for v in params["id"].split(",") if v]
                seen_ids_sent.append(req_ids)
                return httpx.Response(200, json=_isango_videos_payload(req_ids))
            raise AssertionError(endpoint)

        res3 = youtube_api.ingest_channel(
            con,
            channel_input=ISANGO_CHANNEL_ID,
            resolved_channel_id=ISANGO_CHANNEL_ID,
            uploads_playlist_id=ISANGO_UPLOADS_ID,
            resolved_channel_title="Isango Star TV",
            api_key=FAKE_API_KEY,
            cache=mem_cache,
            fetcher=fake_fetcher_with_new,
            force_refresh=True,
        )
        assert res3["items_created"] == 1
        assert seen_ids_sent == [["ytVidC333"]]

        # Verify 50-video batching in fetch_video_details
        batch_sizes: list[int] = []

        def batch_fetcher(url: str, *, headers=None, timeout=15.0):
            req_ids = httpx.URL(url).params["id"].split(",")
            batch_sizes.append(len(req_ids))
            return httpx.Response(200, json=_isango_videos_payload(req_ids))

        many_ids = [f"vid{idx:05d}" for idx in range(75)]
        details = youtube_api.fetch_video_details(many_ids, api_key=FAKE_API_KEY, cache=mem_cache, fetcher=batch_fetcher)
        assert batch_sizes == [50, 25]
        assert len(details) == 75
    finally:
        con.close()


def test_youtube_api_error_and_quota_exhaustion_handling(tmp_path):
    path, settings, _app = _setup_app(tmp_path)
    con = db.connect(path)
    mem_cache = cache_mod.CacheClient()
    try:
        # Missing API key fails gracefully
        with pytest.raises(youtube_api.YouTubeApiAuthError) as missing_err:
            youtube_api.resolve_channel(ISANGO_CHANNEL_ID, api_key="", cache=mem_cache)
        assert missing_err.value.status_code == 503

        # Channel not found -> 404
        def not_found_fetcher(url: str, *, headers=None, timeout=15.0):
            return httpx.Response(200, json={"kind": "youtube#channelListResponse", "items": []})

        with pytest.raises(youtube_api.YouTubeChannelNotFoundError) as nf_err:
            youtube_api.resolve_channel("UCmissingChannel0000000001", api_key=FAKE_API_KEY, cache=mem_cache, fetcher=not_found_fetcher)
        assert nf_err.value.status_code == 404

        # API error must redact key if somehow present in message
        def leak_fetcher(url: str, *, headers=None, timeout=15.0):
            return httpx.Response(400, json={"error": {"message": f"Bad request for key {FAKE_API_KEY}", "errors": [{"reason": "keyInvalid"}]}})

        with pytest.raises(youtube_api.YouTubeApiAuthError) as auth_err:
            youtube_api.resolve_channel(ISANGO_CHANNEL_ID, api_key=FAKE_API_KEY, cache=mem_cache, fetcher=leak_fetcher)
        assert FAKE_API_KEY not in str(auth_err.value)

        # Quota exhaustion inside scheduled runner pauses source with cooldown >= 1h
        cfg = {
            "channel_input": ISANGO_CHANNEL_ID,
            "feed_url": f"https://www.youtube.com/channel/{ISANGO_CHANNEL_ID}",
            "feed_kind": "youtube_api",
            "publisher_name": "Isango Star",
            "default_category": "Culture",
            "language": "rw",
            "poll_interval_seconds": 1800,
            "max_results": 10,
        }
        now = time.time()
        with db.tx(con):
            source_id = int(
                con.execute(
                    "INSERT INTO data_sources "
                    "(source_key, name, enabled, config_encrypted, health, requests_used_today, request_limit, created, updated) "
                    "VALUES (?, ?, 1, ?, 'unknown', 0, 500, ?, ?)",
                    (
                        "youtube_data_api_isango",
                        "Isango Star",
                        connectors.encrypt_config(cfg, settings.connector_secret_key),
                        now,
                        now,
                    ),
                ).lastrowid
            )
            job_id = int(
                con.execute(
                    "INSERT INTO sync_jobs (source_id, job_type, schedule_seconds, next_run, lease_owner, lease_expiry) "
                    "VALUES (?, 'discovery_poll', 1800, ?, NULL, NULL)",
                    (source_id, now - 10),
                ).lastrowid
            )
        src_row = con.execute("SELECT * FROM data_sources WHERE id=?", (source_id,)).fetchone()
        job_row = con.execute("SELECT * FROM sync_jobs WHERE id=?", (job_id,)).fetchone()

        def quota_fetcher(url: str, *, headers=None, timeout=15.0):
            return httpx.Response(
                403,
                json={
                    "error": {
                        "code": 403,
                        "message": "The request cannot be completed because you have exceeded your quota.",
                        "errors": [{"reason": "quotaExceeded"}],
                    }
                },
            )

        run_res = runner.run_source_job(
            con,
            src_row,
            job_row,
            handler=lambda c, sr, jr, cf: youtube_api.run_scheduled_poll(
                c,
                sr,
                jr,
                cf,
                secret_key=settings.connector_secret_key,
                api_key=FAKE_API_KEY,
                fetcher=quota_fetcher,
            ),
            secret_key=settings.connector_secret_key,
            now=now,
        )
        assert run_res["status"] == "budget_exhausted"

        updated_src = con.execute("SELECT health, last_error FROM data_sources WHERE id=?", (source_id,)).fetchone()
        assert updated_src["health"] == "paused"
        assert "quota" in (updated_src["last_error"] or "").lower()

        updated_job = con.execute("SELECT next_run, backoff_until FROM sync_jobs WHERE id=?", (job_id,)).fetchone()
        assert updated_job["next_run"] >= now + 3590

        sync_run = con.execute("SELECT outcome, http_status FROM sync_runs WHERE source_id=? ORDER BY id DESC LIMIT 1", (source_id,)).fetchone()
        assert sync_run["outcome"] == "budget_exhausted"
        assert sync_run["http_status"] == 429
    finally:
        con.close()


def test_end_to_end_isango_star_control_to_public_discovery_and_rss_preserved(tmp_path, monkeypatch):
    path, _settings, app = _setup_app(tmp_path)
    monkeypatch.setenv("YOUTUBE_API_KEY", FAKE_API_KEY)

    def mock_youtube_get(url: str, *, headers=None, timeout=15.0):
        parsed = httpx.URL(url)
        endpoint = parsed.path.rsplit("/", 1)[-1]
        params = dict(parsed.params)
        if endpoint == "channels":
            return httpx.Response(200, json=_isango_channel_payload())
        if endpoint == "playlistItems":
            return httpx.Response(200, json=_isango_playlist_payload(["isangoLive01", "isangoLive02"]))
        if endpoint == "videos":
            payload = _isango_videos_payload(params["id"].split(","))
            distinct_meta = {
                "isangoLive01": (
                    "Isango Star: Kigali Coffee Exports Surge in Q1",
                    "Specialty coffee cooperatives report record shipments to European buyers this quarter.",
                    "2026-04-04T12:15:00Z",
                ),
                "isangoLive02": (
                    "Isango Star: APR FC Advances to Cup Semifinals",
                    "Evening sports roundup covering the dramatic penalty shootout at Amahoro Stadium.",
                    "2026-04-01T08:00:00Z",
                ),
            }
            for item in payload.get("items", []):
                if item.get("id") in distinct_meta:
                    title, desc, pub = distinct_meta[item["id"]]
                    item["snippet"]["title"] = title
                    item["snippet"]["description"] = desc
                    item["snippet"]["publishedAt"] = pub
            return httpx.Response(200, json=payload)
        raise AssertionError(f"Unexpected remote URL in mock test: {url}")

    monkeypatch.setattr(connectors, "fetch_safe", mock_youtube_get)
    cache_mod.get_cache()._memory._kv.clear()

    admin = _make_admin(path, app, "0788100201", "system_operator", "Ops Admin")
    editor = _make_admin(path, app, "0788100202", "content_operator", "Editorial Desk")
    reader = _register_reader(app, "0788100203", "Public Reader")

    # Overview exposes boolean posture only, never the key
    ov = editor.get("/api/admin/v2/discovery/overview")
    assert ov.status_code == 200, ov.text
    ov_data = ov.json()
    assert ov_data["youtube_posture"]["api_key_configured"] is True
    assert FAKE_API_KEY not in ov.text

    # Register Isango Star channel using UC... ID
    add_res = admin.post(
        "/api/admin/v2/discovery/sources",
        json={
            "name": "Isango Star",
            "channel_ref": ISANGO_CHANNEL_ID,
            "feed_kind": "youtube_api",
            "default_category": "Culture",
            "language": "rw",
            "poll_interval_seconds": 1800,
            "max_results": 10,
            "enabled": True,
            "reason": "Register official Isango Star YouTube channel via Data API v3",
        },
    )
    assert add_res.status_code == 200, add_res.text
    add_body = add_res.json()
    source_id = add_body["id"]
    assert add_body["config"]["resolved_channel_id"] == ISANGO_CHANNEL_ID
    assert add_body["config"]["uploads_playlist_id"] == ISANGO_UPLOADS_ID
    assert FAKE_API_KEY not in add_res.text

    # Verify /api/admin/data-sources does not KeyError on youtube_data_api_* rows
    ds_res = admin.get("/api/admin/data-sources")
    assert ds_res.status_code == 200, ds_res.text
    assert any(inst["id"] == source_id for inst in ds_res.json()["instances"])

    # Verify connection test route
    test_res = admin.post(f"/api/admin/v2/discovery/sources/{source_id}/test")
    assert test_res.status_code == 200, test_res.text
    test_data = test_res.json()
    assert test_data["ok"] is True
    assert test_data["channel_id"] == ISANGO_CHANNEL_ID
    assert test_data["uploads_playlist_id"] == ISANGO_UPLOADS_ID

    # Verify PATCH polling update works
    patch_res = admin.patch(
        f"/api/admin/v2/discovery/sources/{source_id}",
        json={"poll_interval_seconds": 900, "max_results": 5, "reason": "Tighten Isango Star polling interval"},
    )
    assert patch_res.status_code == 200, patch_res.text
    assert patch_res.json()["config"]["poll_interval_seconds"] == 900
    assert patch_res.json()["config"]["max_results"] == 5

    # Run ingestion via operator endpoint
    ingest_res = editor.post(f"/api/admin/v2/discovery/sources/{source_id}/ingest", json={})
    assert ingest_res.status_code == 200, ingest_res.text
    ing = ingest_res.json()
    assert ing["items_created"] == 2
    assert len(ing["cluster_ids"]) == 2
    assert FAKE_API_KEY not in ingest_res.text

    # Inspect queue -> publish cluster & queue one video to Watch
    q_res = editor.get("/api/admin/v2/discovery/queue?bucket=needs_review&item_type=youtube_video")
    assert q_res.status_code == 200, q_res.text
    clusters = q_res.json()["items"]
    assert len(clusters) >= 2
    first_cluster = clusters[0]
    cid = first_cluster["id"]
    content_item_id = first_cluster["lead_item"]["id"]

    pub_res = editor.post(
        f"/api/admin/v2/discovery/clusters/{cid}/decision",
        json={"action": "approve_publish", "reason": "Verified Isango Star official broadcast clip"},
    )
    assert pub_res.status_code == 200, pub_res.text

    watch_add = editor.post(
        "/api/admin/v2/discovery/watch-queue",
        json={"content_item_id": content_item_id, "status": "published", "reason": "Daily Rwanda news bulletin"},
    )
    assert watch_add.status_code == 200, watch_add.text

    # Public Discovery feed, watch & search return the published Isango Star clip
    feed_res = reader.get("/api/discovery/feed?tab=for_you")
    assert feed_res.status_code == 200, feed_res.text
    feed_items = feed_res.json()["clusters"]
    matched = [it for it in feed_items if it["id"] == cid]
    assert len(matched) == 1
    assert matched[0]["items"][0]["publisher_name"] == "Isango Star TV"
    assert matched[0]["items"][0]["youtube_video_id"] in {"isangoLive01", "isangoLive02"}

    watch_res = reader.get("/api/discovery/watch")
    assert watch_res.status_code == 200, watch_res.text
    watch_videos = watch_res.json()["items"]
    assert any(w["youtube_video_id"] in {"isangoLive01", "isangoLive02"} for w in watch_videos)

    search_res = reader.get("/api/discovery/search?q=Isango")
    assert search_res.status_code == 200, search_res.text
    assert any(s_it["id"] == cid for s_it in search_res.json()["stories"])

    # Standard news RSS source still enforces robots.txt restrictions
    rss_add = admin.post(
        "/api/admin/v2/discovery/sources",
        json={
            "name": "Example News RSS",
            "feed_url": "https://example.org/rss.xml",
            "feed_kind": "news_rss",
            "publisher_name": "Example News",
            "default_category": "Economy",
            "language": "en",
            "enabled": True,
            "reason": "Test RSS robots.txt compliance",
        },
    )
    assert rss_add.status_code == 200, rss_add.text
    rss_source_id = rss_add.json()["id"]
    disallowed = editor.post(
        f"/api/admin/v2/discovery/sources/{rss_source_id}/ingest",
        json={"robots_text": "User-agent: *\nDisallow: /rss.xml\n"},
    )
    assert disallowed.status_code == 400
    assert "robots.txt" in disallowed.json()["detail"].lower()

    # Check registry metadata exposes youtube_data_api without secret fields
    assert "youtube_data_api" in REGISTRY
    assert REGISTRY["youtube_data_api"]["secret_fields"] == []
