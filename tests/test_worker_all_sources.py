"""Tests for real WorkerRuntime with all scheduled source types, step health reporting,
and duplicate source edit rules.
"""
from __future__ import annotations

import json
import time

import pytest
from fastapi.testclient import TestClient

from app import connectors, db, worker
from app.config import Settings
from app.main import build_worker_callbacks, create_app
from app.sources import sportscore


class _FakeResp:
    def __init__(self, *, status_code: int = 200, text: str = "", json_data=None, content: bytes | None = None):
        self.status_code = status_code
        self._json = json_data
        if content is not None:
            self.content = content
            self.text = content.decode("utf-8", errors="replace")
        elif json_data is not None:
            self.text = json.dumps(json_data)
            self.content = self.text.encode("utf-8")
        else:
            self.text = text
            self.content = text.encode("utf-8")

    def json(self):
        if self._json is not None:
            return self._json
        return json.loads(self.text)

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError(f"HTTP {self.status_code}")


RSS_SAMPLE_XML = """<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>Fake Local News</title>
    <link>https://rss.fake.example/</link>
    <item>
      <guid>rss-item-1</guid>
      <title>Kigali inflation steady in Q4</title>
      <link>https://rss.fake.example/article-1</link>
      <description>Short excerpt from fake local RSS feed.</description>
      <pubDate>Wed, 30 Dec 2026 09:00:00 GMT</pubDate>
    </item>
  </channel>
</rss>
"""


def _make_settings(tmp_path) -> Settings:
    db_file = tmp_path / "worker_all.db"
    backup_dir = tmp_path / "backups"
    backup_dir.mkdir(exist_ok=True)
    return Settings(
        db_path=str(db_file),
        backup_directory=str(backup_dir),
        mode="play",
        connector_secret_key="test-worker-secret-key",
    )


def _fake_fetch_safe(url: str, *args, **kwargs):
    if "robots.txt" in url:
        return _FakeResp(status_code=200, text="User-agent: *\nAllow: /\n")
    if "rss.fake.example" in url:
        return _FakeResp(status_code=200, text=RSS_SAMPLE_XML)
    if "youtube/v3/channels" in url:
        return _FakeResp(
            status_code=200,
            json_data={
                "items": [
                    {
                        "id": "UC1234567890123456789012",
                        "snippet": {"title": "Fake YT Channel"},
                        "contentDetails": {"relatedPlaylists": {"uploads": "UU1234567890123456789012"}},
                    }
                ]
            },
        )
    if "youtube/v3/playlistItems" in url:
        return _FakeResp(
            status_code=200,
            json_data={
                "items": [
                    {
                        "snippet": {
                            "title": "Fake YT Upload 1",
                            "description": "Local fake video upload.",
                            "publishedAt": "2026-12-30T10:00:00Z",
                            "channelTitle": "Fake YT Channel",
                            "resourceId": {"videoId": "vidFake0001"},
                        }
                    }
                ]
            },
        )
    if "youtube/v3/videos" in url:
        return _FakeResp(
            status_code=200,
            json_data={
                "items": [
                    {
                        "id": "vidFake0001",
                        "snippet": {
                            "title": "Fake YT Upload 1",
                            "description": "Local fake video upload.",
                            "publishedAt": "2026-12-30T10:00:00Z",
                            "channelTitle": "Fake YT Channel",
                        },
                        "contentDetails": {"duration": "PT3M12S"},
                        "statistics": {"viewCount": "123"},
                    }
                ]
            },
        )
    if "api.x.com/2/users/by/username/" in url:
        return _FakeResp(
            status_code=200,
            json_data={"data": {"id": "99887766", "username": "fakeacct", "name": "Fake X Account"}},
        )
    if "api.x.com/2/users/99887766/tweets" in url:
        return _FakeResp(
            status_code=200,
            json_data={
                "data": [
                    {
                        "id": "1900000000000000101",
                        "text": "Fake local X post for worker test.",
                        "created_at": "2026-12-30T11:00:00.000Z",
                    }
                ],
                "meta": {"newest_id": "1900000000000000101", "result_count": 1},
            },
        )
    raise AssertionError(f"Unexpected external URL fetched in offline test: {url}")


def test_real_worker_runs_all_source_types_without_errors(tmp_path, monkeypatch):
    s = _make_settings(tmp_path)
    db.init(s.db_path, s.mode)
    con = db.connect(s.db_path)
    now = time.time()

    with db.tx(con):
        # 1. RSS / Atom source
        rss_id = int(
            con.execute(
                "INSERT INTO data_sources (source_key, name, enabled, config_encrypted, request_limit, health, created, updated) "
                "VALUES ('rss_atom_test', 'Local Fake RSS', 1, ?, 120, 'unknown', ?, ?)",
                (
                    connectors.encrypt_config(
                        {
                            "feed_url": "https://rss.fake.example/feed.xml",
                            "feed_kind": "news_rss",
                            "publisher_name": "Fake Local News",
                            "default_category": "Economy",
                            "language": "en",
                            "poll_interval_seconds": 1800,
                            "max_results": 5,
                        },
                        s.connector_secret_key,
                    ),
                    now,
                    now,
                ),
            ).lastrowid
        )
        # 2. YouTube Data API source
        yt_id = int(
            con.execute(
                "INSERT INTO data_sources (source_key, name, enabled, config_encrypted, request_limit, health, created, updated) "
                "VALUES ('youtube_data_api_test', 'Local Fake YouTube', 1, ?, 120, 'unknown', ?, ?)",
                (
                    connectors.encrypt_config(
                        {
                            "channel_input": "UC1234567890123456789012",
                            "resolved_channel_id": "UC1234567890123456789012",
                            "uploads_playlist_id": "UU1234567890123456789012",
                            "feed_kind": "youtube_api",
                            "publisher_name": "Fake YT Channel",
                            "default_category": "Culture",
                            "language": "en",
                            "poll_interval_seconds": 3600,
                            "max_results": 5,
                            "api_key": "fake-yt-key",
                        },
                        s.connector_secret_key,
                    ),
                    now,
                    now,
                ),
            ).lastrowid
        )
        # 3. X API v2 source
        x_id = int(
            con.execute(
                "INSERT INTO data_sources (source_key, name, enabled, config_encrypted, request_limit, health, created, updated) "
                "VALUES ('x_api_test', 'Local Fake X', 1, ?, 120, 'unknown', ?, ?)",
                (
                    connectors.encrypt_config(
                        {
                            "handle": "@fakeacct",
                            "feed_url": "https://x.com/fakeacct",
                            "resolved_user_id": "99887766",
                            "resolved_username": "fakeacct",
                            "feed_kind": "x_api",
                            "publisher_name": "Fake X Account",
                            "default_category": "Economy",
                            "language": "en",
                            "poll_interval_seconds": 3600,
                            "max_results": 5,
                            "bearer_token": "fake-x-bearer",
                        },
                        s.connector_secret_key,
                    ),
                    now,
                    now,
                ),
            ).lastrowid
        )
        # 4. SportScore source
        ss_id = int(
            con.execute(
                "INSERT INTO data_sources (source_key, name, enabled, config_encrypted, request_limit, health, created, updated) "
                "VALUES ('sportscore', 'Local Fake SportScore', 1, ?, 200, 'unknown', ?, ?)",
                (connectors.encrypt_config({}, s.connector_secret_key), now, now),
            ).lastrowid
        )

    # Monkeypatch ONLY the external network boundary
    monkeypatch.setattr(connectors, "safe_url", lambda url, *args, **kwargs: url)
    monkeypatch.setattr(connectors, "fetch_safe", _fake_fetch_safe)
    monkeypatch.setattr(sportscore, "live", lambda *args, **kwargs: {"data": []})
    monkeypatch.setattr(sportscore, "fixtures", lambda *args, **kwargs: {"data": []})
    monkeypatch.setattr(sportscore, "standings", lambda *args, **kwargs: {"data": []})
    monkeypatch.setattr(sportscore, "normalize_matches", lambda payload: [])

    sync_nba_games_fn, process_data_sources_fn = build_worker_callbacks(s)
    runtime = worker.WorkerRuntime(
        s,
        mode="embedded",
        sync_nba_games_fn=sync_nba_games_fn,
        process_data_sources_fn=process_data_sources_fn,
    )
    # Fail loudly if ANY step raises an exception
    runtime.run_once_sync()

    health = worker.get_worker_health(con)
    assert health["worker_status"] == "healthy", health
    assert health["degraded_steps"] == []
    assert health["worker_errors"] == {}

    rows = {
        int(r["id"]): dict(r)
        for r in con.execute(
            "SELECT id, source_key, health, last_error, last_success FROM data_sources WHERE id IN (?,?,?,?)",
            (rss_id, yt_id, x_id, ss_id),
        ).fetchall()
    }
    for sid in (rss_id, yt_id, x_id, ss_id):
        assert rows[sid]["health"] == "healthy", f"Source {sid} ({rows[sid]['source_key']}) failed: {rows[sid]}"
        assert not rows[sid]["last_error"], rows[sid]
        assert rows[sid]["last_success"] is not None, rows[sid]

    # Verify every source produced a successful sync_runs record
    for sid in (rss_id, yt_id, x_id, ss_id):
        ok_runs = int(
            con.execute(
                "SELECT COUNT(*) FROM sync_runs WHERE source_id=? AND outcome='success'",
                (sid,),
            ).fetchone()[0]
        )
        assert ok_runs >= 1, f"Expected successful sync_runs for source {sid} ({rows[sid]['source_key']})"

    # Verify discovery items ingested for RSS, YouTube, and X
    for sid in (rss_id, yt_id, x_id):
        item_cnt = int(
            con.execute("SELECT COUNT(*) FROM content_items WHERE data_source_id=?", (sid,)).fetchone()[0]
        )
        assert item_cnt >= 1, f"Expected ingested item for source {sid} ({rows[sid]['source_key']})"

    con.close()


def test_failing_worker_step_surfaces_in_worker_health_and_recovers(tmp_path):
    s = _make_settings(tmp_path)
    app = create_app(s)
    client = TestClient(app)

    should_fail = {"flag": True}

    def _flaky_sources(_db_path):
        if should_fail["flag"]:
            raise NameError("simulated missing import in sources step")

    runtime = worker.WorkerRuntime(
        s,
        mode="embedded",
        process_data_sources_fn=_flaky_sources,
    )
    runtime.record_heartbeat()

    with pytest.raises(NameError, match="simulated missing import"):
        runtime.run_sources_step()
    with pytest.raises(NameError, match="simulated missing import"):
        runtime.run_sources_step()

    con = db.connect(s.db_path)
    h = worker.get_worker_health(con)
    assert h["worker_status"] == "degraded"
    assert h["degraded_steps"] == ["sources"]
    assert h["worker_errors"]["sources"]["consecutive_failures"] == 2
    assert "simulated missing import" in h["worker_errors"]["sources"]["last_error"]
    con.close()

    # /api/health must reflect degraded worker step too
    api_h = client.get("/api/health").json()
    assert api_h["status"] == "degraded"
    assert api_h["worker"]["worker_status"] == "degraded"
    assert "sources" in api_h["worker"]["degraded_steps"]

    # Once the step succeeds, degraded state clears cleanly back to healthy
    should_fail["flag"] = False
    runtime.run_sources_step()
    runtime.record_heartbeat()

    con = db.connect(s.db_path)
    h_ok = worker.get_worker_health(con)
    assert h_ok["worker_status"] == "healthy"
    assert h_ok["degraded_steps"] == []
    assert h_ok["worker_errors"] == {}
    con.close()

    api_h_ok = client.get("/api/health").json()
    assert api_h_ok["status"] == "healthy"
    assert api_h_ok["worker"]["worker_status"] == "healthy"


def test_duplicate_source_allows_pause_unrelated_edits_archive_delete_but_rejects_address_change(
    tmp_path, monkeypatch
):
    s = _make_settings(tmp_path)
    app = create_app(s)
    client = TestClient(app)

    monkeypatch.setattr(connectors, "safe_url", lambda url, *args, **kwargs: url)

    # Register & promote super_admin with TOTP step-up
    from app import main as app_main
    csrf = client.get("/api/csrf").json()["token"]
    reg = client.post(
        "/api/register",
        json={"phone": "0788111222", "name": "Dup Rule Admin", "password": "safe-test-password", "adult": True},
        headers={"X-CSRF-Token": csrf},
    )
    assert reg.status_code == 200
    secret = app_main.totp_secret()

    con = db.connect(s.db_path)
    now = time.time()
    with db.tx(con):
        uid = int(con.execute("SELECT id FROM users WHERE name='Dup Rule Admin'").fetchone()[0])
        con.execute(
            "UPDATE users SET is_admin=1, admin_role='super_admin', totp_secret=?, totp_enabled=1 WHERE id=?",
            (secret, uid),
        )
        # Seed two pre-existing duplicate active RSS sources AND a third distinct source
        src1 = int(
            con.execute(
                "INSERT INTO data_sources (source_key, name, enabled, config_encrypted, request_limit, health, created, updated) "
                "VALUES ('rss_atom_d1', 'Dup One', 1, ?, 120, 'healthy', ?, ?)",
                (
                    connectors.encrypt_config(
                        {"feed_url": "https://dup.example.org/feed.xml", "feed_kind": "news_rss", "poll_interval_seconds": 1800},
                        s.connector_secret_key,
                    ),
                    now,
                    now,
                ),
            ).lastrowid
        )
        src2 = int(
            con.execute(
                "INSERT INTO data_sources (source_key, name, enabled, config_encrypted, request_limit, health, created, updated) "
                "VALUES ('rss_atom_d2', 'Dup Two', 1, ?, 120, 'healthy', ?, ?)",
                (
                    connectors.encrypt_config(
                        {"feed_url": "https://dup.example.org/feed.xml", "feed_kind": "news_rss", "poll_interval_seconds": 1800},
                        s.connector_secret_key,
                    ),
                    now,
                    now,
                ),
            ).lastrowid
        )
        src3 = int(
            con.execute(
                "INSERT INTO data_sources (source_key, name, enabled, config_encrypted, request_limit, health, created, updated) "
                "VALUES ('rss_atom_d3', 'Other Feed', 1, ?, 120, 'healthy', ?, ?)",
                (
                    connectors.encrypt_config(
                        {"feed_url": "https://other.example.org/rss.xml", "feed_kind": "news_rss", "poll_interval_seconds": 1800},
                        s.connector_secret_key,
                    ),
                    now,
                    now,
                ),
            ).lastrowid
        )
    con.close()

    headers = {"X-CSRF-Token": csrf}
    su = client.post("/api/admin/totp/step-up", json={"code": app_main.totp_code(secret)}, headers=headers)
    assert su.status_code == 200, su.text

    # 1. Pause existing duplicate must succeed
    r_pause = client.patch(
        f"/api/admin/v2/discovery/sources/{src1}",
        json={"enabled": False},
        headers=headers,
    )
    assert r_pause.status_code == 200, r_pause.text
    assert r_pause.json()["enabled"] is False

    # 2. Unrelated edit (even sending unchanged feed_url) must succeed on existing duplicate
    r_edit = client.patch(
        f"/api/admin/v2/discovery/sources/{src1}",
        json={
            "name": "Dup One Renamed",
            "feed_url": "https://dup.example.org/feed.xml",
            "default_category": "Finance",
            "poll_interval_seconds": 3600,
        },
        headers=headers,
    )
    assert r_edit.status_code == 200, r_edit.text

    # 3. Changing src3's address to collide with src2 must STILL return 409
    r_collide = client.patch(
        f"/api/admin/v2/discovery/sources/{src3}",
        json={"feed_url": "https://dup.example.org/feed.xml"},
        headers=headers,
    )
    assert r_collide.status_code == 409, r_collide.text

    # 4. Adding a brand-new source with a duplicate address must STILL return 409
    r_add_dup = client.post(
        "/api/admin/v2/discovery/sources",
        json={
            "name": "Brand New Dup",
            "feed_url": "https://dup.example.org/feed.xml",
            "feed_kind": "news_rss",
            "publisher_name": "Dup Pub",
            "default_category": "Economy",
            "language": "en",
        },
        headers=headers,
    )
    assert r_add_dup.status_code == 409, r_add_dup.text

    # 5. Archive and Delete must ALWAYS work on existing duplicates
    r_arch = client.post(
        f"/api/admin/v2/discovery/sources/{src2}/archive",
        headers=headers,
    )
    assert r_arch.status_code == 200, r_arch.text

    r_del = client.delete(
        f"/api/admin/v2/discovery/sources/{src2}",
        headers=headers,
    )
    assert r_del.status_code == 200, r_del.text
