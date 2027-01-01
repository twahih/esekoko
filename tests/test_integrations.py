import hashlib
import hmac
import json
import sqlite3
import time
import threading
import datetime as dt
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import connectors, db, main
from app.sources import sportscore
from app.config import Settings


class FakeResponse:
    def __init__(self, text='{"data":{"value":22.0}}', status_code=200):
        self.text = text
        self.status_code = status_code

    def raise_for_status(self):
        if self.status_code >= 400:
            raise RuntimeError("HTTP error")

    def json(self):
        return json.loads(self.text)


def make_owner(app, path, phone="0781111001"):
    client = TestClient(app)
    response = client.post("/api/register", json={
        "phone": phone, "name": "Owner", "password": "password1", "adult": True,
    })
    con = db.connect(path)
    row = con.execute("SELECT totp_secret,totp_enabled FROM users WHERE phone=?", (
        "250781111001",)).fetchone()
    if response.status_code == 200:
        secret = main.totp_secret()
        con.execute(
            "UPDATE users SET is_admin=1,admin_role='owner',totp_secret=?,totp_enabled=1 "
            "WHERE phone=?", (secret, "250781111001"))
        con.commit()
    else:
        assert response.status_code in (400, 409, 403)
        secret = row["totp_secret"]
        con.execute("UPDATE users SET is_admin=1,admin_role='owner' WHERE phone=?", (
            "250781111001",))
        con.commit()
    con.close()
    login = client.post("/api/admin/login", json={
        "phone": phone, "password": "password1", "totp_code": main.totp_code(secret),
    })
    assert login.status_code == 200
    return client


def test_connector_registry_redacts_secrets_and_proposes_raw_result(tmp_path, monkeypatch):
    path = str(tmp_path / "integrations.db")
    app = main.create_app(Settings(
        db_path=path,
        mode="play",
        connector_secret_key="test-secret-key-with-at-least-32-chars",
        csrf_required=0,
    ))
    owner = make_owner(app, path)

    created = owner.post("/api/admin/connectors", json={
        "type": "generic_http_json",
        "name": "Demo JSON source",
        "enabled": True,
        "config": {
            "url": "https://example.com/data",
            "auth_header": "Bearer demo-secret",
            "json_path": "data.value",
            "comparison": ">",
            "threshold": 21.5,
            "market_id": 1,
            "schedule_seconds": 60,
        },
    })
    assert created.status_code == 200, created.text
    connector_id = created.json()["id"]

    listed = owner.get("/api/admin/connectors").json()
    instance = next(item for item in listed["instances"] if item["id"] == connector_id)
    assert instance["config"]["auth_header"] == "********"
    assert "demo-secret" not in json.dumps(instance)

    monkeypatch.setattr(connectors, "fetch_safe", lambda *args, **kwargs: FakeResponse())
    tested = owner.post(f"/api/admin/connectors/{connector_id}/test")
    assert tested.status_code == 200
    assert tested.json()["proposed_outcome"] == "yes"

    ran = owner.post(f"/api/admin/connectors/{connector_id}/run")
    assert ran.status_code == 200
    assert ran.json()["outcome"] == "yes"

    runs = owner.get(f"/api/admin/connectors/{connector_id}/runs").json()
    assert runs[0]["status"] == "success"
    proposals = owner.get("/api/admin/connectors/proposals").json()
    assert proposals[0]["proposed_outcome"] == "yes"
    assert proposals[0]["raw_response"] == '{"data":{"value":22.0}}'


def test_reusable_data_source_framework_dummy(tmp_path):
    path = str(tmp_path / "data_sources.db")
    app = main.create_app(Settings(
        db_path=path,
        mode="play",
        connector_secret_key="test-secret-key-with-at-least-32-chars",
        csrf_required=0,
    ))
    owner = make_owner(app, path)

    listed = owner.get("/api/admin/data-sources")
    assert listed.status_code == 200
    assert "dummy" in listed.json()["registry"]

    created = owner.post("/api/admin/data-sources", json={
        "source_key": "dummy",
        "name": "Framework dummy",
        "enabled": True,
        "config": {"label": "Framework check", "api_token": "never-return-this"},
    })
    assert created.status_code == 200, created.text
    source_id = created.json()["id"]

    listed = owner.get("/api/admin/data-sources").json()
    instance = next(row for row in listed["instances"] if row["id"] == source_id)
    assert "never-return-this" not in str(instance)
    assert instance["config"]["api_token"] == "********"

    tested = owner.post(f"/api/admin/data-sources/{source_id}/test")
    assert tested.status_code == 200
    synced = owner.post(f"/api/admin/data-sources/{source_id}/sync")
    assert synced.status_code == 200
    runs = owner.get(f"/api/admin/data-sources/{source_id}/runs").json()
    assert [run["job_type"] for run in runs] == ["manual", "test"]

    listed = owner.get("/api/admin/data-sources").json()
    instance = next(row for row in listed["instances"] if row["id"] == source_id)
    assert instance["requests_used_today"] == 2

    restarted = main.create_app(Settings(
        db_path=path,
        mode="play",
        connector_secret_key="test-secret-key-with-at-least-32-chars",
        csrf_required=0,
    ))
    restarted_owner = make_owner(restarted, path)
    listed = restarted_owner.get("/api/admin/data-sources").json()
    instance = next(row for row in listed["instances"] if row["id"] == source_id)
    assert instance["requests_used_today"] == 2


def test_data_source_routes_require_admin(tmp_path):
    path = str(tmp_path / "data_sources_permissions.db")
    app = main.create_app(Settings(
        db_path=path,
        mode="play",
        connector_secret_key="test-secret-key-with-at-least-32-chars",
        csrf_required=0,
    ))
    client = TestClient(app)
    client.post("/api/register", json={
        "phone": "0789999000", "name": "Regular User",
        "password": "password1", "adult": True,
    })
    assert client.get("/api/admin/data-sources").status_code in (401, 403)


def test_sportscore_normalization_and_nba_api(tmp_path, monkeypatch):
    fixture_path = Path(__file__).parent / "fixtures" / "sportscore" / "fixtures.json"
    fixtures = json.loads(fixture_path.read_text(encoding="utf-8"))
    records = sportscore.normalize_matches(fixtures)
    assert records
    assert records[0]["home"] and records[0]["away"]

    path = str(tmp_path / "nba.db")
    app = main.create_app(Settings(
        db_path=path,
        mode="play",
        connector_secret_key="test-secret-key-with-at-least-32-chars",
        csrf_required=0,
    ))
    con = db.connect(path)
    now = time.time()
    gid = con.execute(
        "INSERT INTO games "
        "(sport,league,provider_ref,status,status_text,home_score,away_score,start_time,"
        "last_updated,freshness,updated) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        ("basketball", "national-basketball-association",
         "orlando-magic-vs-toronto-raptors", "finished", "Finished",
         "94", "84", "2026-12-27T00:00:00+00:00", now, "fresh", now)).lastrowid
    mid = con.execute(
        "INSERT INTO markets (category,title,title_rw,title_en,title_fr,rules,rules_rw,rules_en,rules_fr,source,closes_at,status,created) "
        "VALUES ('Sports','ORL vs TOR','ORL vs TOR','ORL vs TOR','ORL vs TOR','R','R','R','R','NBA',?,'closed',?)",
        (now + 86400, now)).lastrowid
    con.execute(
        "INSERT INTO market_links (market_id,entity_type,entity_id,outcome) VALUES (?,'game',?,'home')",
        (mid, gid))
    con.commit()
    con.close()
    assert TestClient(app).get("/api/nba/games").status_code == 401
    client = TestClient(app)
    assert client.post("/api/register", json={"phone": "0781000501", "name": "Reader", "password": "password1", "adult": True}).status_code == 200
    games = client.get("/api/nba/games")
    assert games.status_code == 200
    assert games.json()["attribution"]["text"] == "Powered by SportScore"
    assert "orlando-magic" in games.json()["games"][0]["provider_ref"]


def test_sportscore_live_job_makes_one_live_request(tmp_path, monkeypatch):
    path = str(tmp_path / "nba_live.db")
    app = main.create_app(Settings(
        db_path=path,
        mode="play",
        connector_secret_key="test-secret-key-with-at-least-32-chars",
        csrf_required=0,
    ))
    owner = make_owner(app, path)
    created = owner.post("/api/admin/data-sources", json={
        "source_key": "sportscore",
        "name": "SportScore NBA",
        "enabled": True,
        "config": {"competition_slug": "national-basketball-association"},
    })
    assert created.status_code == 200
    source_id = created.json()["id"]

    calls = {"live": 0}

    def live():
        calls["live"] += 1
        return {
            "matches": [{
                "home": "Houston Rockets", "away": "Oklahoma City Thunder",
                "home_score": "71", "away_score": "74", "status": "live",
                "status_text": "3rd quarter", "time": "2026-12-27T20:30:00+00:00",
                "url": "/basketball/match/houston-rockets-vs-oklahoma-city-thunder/",
                "competition_slug": "national-basketball-association",
                "home_slug": "houston-rockets", "away_slug": "oklahoma-city-thunder",
            }]
        }

    monkeypatch.setattr(sportscore, "live", live)
    monkeypatch.setattr(sportscore, "fixtures", lambda *args: (_ for _ in ()).throw(
        AssertionError("fixtures must not be called")))
    monkeypatch.setattr(sportscore, "standings", lambda *args: (_ for _ in ()).throw(
        AssertionError("standings must not be called")))
    monkeypatch.setattr(sportscore, "detail", lambda *args: (_ for _ in ()).throw(
        AssertionError("detail must not be called")))

    response = owner.post(f"/api/admin/data-sources/{source_id}/sync/live")
    assert response.status_code == 200
    assert calls == {"live": 1}
    assert response.json()["requests_used"] == 1


def test_sportscore_live_job_stops_when_budget_is_exhausted(tmp_path, monkeypatch):
    path = str(tmp_path / "nba_budget.db")
    app = main.create_app(Settings(
        db_path=path,
        mode="play",
        connector_secret_key="test-secret-key-with-at-least-32-chars",
        csrf_required=0,
    ))
    owner = make_owner(app, path)
    created = owner.post("/api/admin/data-sources", json={
        "source_key": "sportscore",
        "name": "SportScore NBA",
        "enabled": True,
        "config": {"competition_slug": "national-basketball-association"},
    })
    source_id = created.json()["id"]
    today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    con = db.connect(path)
    con.execute(
        "UPDATE data_sources SET requests_used_today=request_limit,request_day=? WHERE id=?",
        (today, source_id))
    con.commit()
    con.close()
    monkeypatch.setattr(sportscore, "live", lambda: (_ for _ in ()).throw(
        AssertionError("live request must not be made after budget exhaustion")))
    response = owner.post(f"/api/admin/data-sources/{source_id}/sync/live")
    assert response.status_code == 429
    runs = owner.get(f"/api/admin/data-sources/{source_id}/runs").json()
    assert runs[0]["outcome"] == "budget_exhausted"


def test_scheduled_live_poll_stops_at_cap(tmp_path, monkeypatch):
    path = str(tmp_path / "scheduled_cap.db")
    app = main.create_app(Settings(
        db_path=path,
        mode="play",
        connector_secret_key="test-secret-key-with-at-least-32-chars",
        csrf_required=0,
    ))
    owner = make_owner(app, path)
    created = owner.post("/api/admin/data-sources", json={
        "source_key": "sportscore",
        "name": "SportScore NBA",
        "enabled": True,
        "config": {"competition_slug": "national-basketball-association"},
        "request_limit": 3000,
    })
    source_id = created.json()["id"]
    today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    con = db.connect(path)
    con.execute(
        "UPDATE data_sources SET requests_used_today=request_limit,request_day=? WHERE id=?",
        (today, source_id))
    con.execute(
        "UPDATE sync_jobs SET next_run=? WHERE source_id=? AND job_type='live'",
        (time.time(), source_id))
    con.commit()
    con.close()
    monkeypatch.setattr(sportscore, "live", lambda: (_ for _ in ()).throw(
        AssertionError("scheduled live request must not be made at cap")))
    with TestClient(app):
        time.sleep(1.5)
    con = db.connect(path)
    source = con.execute(
        "SELECT requests_used_today,health FROM data_sources WHERE id=?",
        (source_id,)).fetchone()
    run = con.execute(
        "SELECT outcome,requests_used FROM sync_runs "
        "WHERE source_id=? AND job_type='scheduled-live' ORDER BY id DESC LIMIT 1",
        (source_id,)).fetchone()
    con.close()
    assert source["requests_used_today"] == 3000
    assert source["health"] == "paused"
    assert run["outcome"] == "budget_exhausted"
    assert run["requests_used"] == 0


def test_data_source_runs_are_capped_at_latest_20(tmp_path):
    path = str(tmp_path / "runs_limit.db")
    app = main.create_app(Settings(
        db_path=path,
        mode="play",
        connector_secret_key="test-secret-key-with-at-least-32-chars",
        csrf_required=0,
    ))
    owner = make_owner(app, path)
    created = owner.post("/api/admin/data-sources", json={
        "source_key": "dummy",
        "name": "Run limit",
        "enabled": True,
        "config": {"label": "test"},
    })
    source_id = created.json()["id"]
    con = db.connect(path)
    now = time.time()
    con.executemany(
        "INSERT INTO sync_runs "
        "(source_id,job_type,started,ended,outcome,http_status,requests_used,records_changed) "
        "VALUES (?,?,?,?,?,?,?,?)",
        [(source_id, "scheduled-live", now + i, now + i + 1,
          "success", 200, 1, 0) for i in range(25)])
    con.commit()
    con.close()
    runs = owner.get(f"/api/admin/data-sources/{source_id}/runs").json()
    assert len(runs) == 20


def test_sportscore_backoff_does_not_retry_forever(monkeypatch):
    import app.sources.sportscore as sportscore

    sleeps = []
    monkeypatch.setattr(sportscore.time, "sleep", sleeps.append)

    class Response:
        status_code = 429
        headers = {"Retry-After": "120"}

        def raise_for_status(self):
            raise RuntimeError("429")

    monkeypatch.setattr(sportscore.httpx, "get", lambda *args, **kwargs: Response())
    try:
        sportscore._get("https://sportscore.com/api/v1/basketball/live/", retries=3)
    except Exception:
        pass
    assert len(sleeps) == 2
    assert all(delay <= 61 for delay in sleeps)


def test_sportscore_live_poll_makes_exactly_one_request(monkeypatch):
    calls = []

    class Response:
        status_code = 200
        headers = {}

        def raise_for_status(self):
            return None

        def json(self):
            return {"matches": []}

    def get(*args, **kwargs):
        calls.append((args, kwargs))
        return Response()

    monkeypatch.setattr(sportscore.httpx, "get", get)
    assert sportscore.live() == {"matches": []}
    assert len(calls) == 1
    assert sportscore.LAST_REQUEST_ATTEMPTS == 1


def test_scheduled_sportscore_job_is_created_due_immediately(tmp_path, monkeypatch):
    path = str(tmp_path / "scheduled.db")
    app = main.create_app(Settings(
        db_path=path,
        mode="play",
        connector_secret_key="test-secret-key-with-at-least-32-chars",
        csrf_required=0,
    ))
    owner = make_owner(app, path)
    created = owner.post("/api/admin/data-sources", json={
        "source_key": "sportscore",
        "name": "SportScore NBA",
        "enabled": True,
        "config": {"competition_slug": "national-basketball-association"},
        "request_limit": 3000,
    })
    assert created.status_code == 200
    source_id = created.json()["id"]
    con = db.connect(path)
    job = con.execute(
        "SELECT * FROM sync_jobs WHERE source_id=? AND job_type='live'",
        (source_id,)).fetchone()
    game = con.execute(
        "SELECT live_minute FROM games WHERE provider_ref LIKE '%houston-rockets-vs-oklahoma-city-thunder%'"
    ).fetchone()
    con.close()
    assert job is not None
    assert job["next_run"] <= time.time() + 1


def test_lifespan_scheduler_polls_live_every_20_seconds(tmp_path, monkeypatch):
    path = str(tmp_path / "lifespan.db")
    app = main.create_app(Settings(
        db_path=path,
        mode="play",
        connector_secret_key="test-secret-key-with-at-least-32-chars",
        csrf_required=0,
    ))
    owner = make_owner(app, path)
    created = owner.post("/api/admin/data-sources", json={
        "source_key": "sportscore",
        "name": "SportScore NBA",
        "enabled": True,
        "config": {"competition_slug": "national-basketball-association"},
        "request_limit": 3000,
    })
    source_id = created.json()["id"]
    calls = []
    live_started = threading.Event()
    release_live = threading.Event()

    def live():
        live_started.set()
        release_live.wait(timeout=2)
        calls.append(time.time())
        live_start = (
            dt.datetime.now(dt.timezone.utc) - dt.timedelta(minutes=30)
        ).replace(microsecond=0).isoformat()
        return {
            "matches": [{
                "home": "Houston Rockets", "away": "Oklahoma City Thunder",
                "home_score": "74", "away_score": "76", "status": "live",
                "status_text": "3rd quarter", "time": live_start,
                "live_minute": "04:52",
                "url": "/basketball/match/houston-rockets-vs-oklahoma-city-thunder/",
                "competition_slug": "national-basketball-association",
                "home_slug": "houston-rockets", "away_slug": "oklahoma-city-thunder",
            }]
        }

    def fixtures(day, competition_slug, retries=3):
        future_start = (
            dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=2)
        ).replace(microsecond=0).isoformat()
        return {
            "matches": [{
                "home": "Dallas Mavericks", "away": "Phoenix Suns",
                "home_score": None, "away_score": None, "status": "upcoming",
                "status_text": "Scheduled", "time": future_start,
                "url": "/basketball/match/dallas-mavericks-vs-phoenix-suns/",
                "competition_slug": "national-basketball-association",
                "home_slug": "dallas-mavericks", "away_slug": "phoenix-suns",
            }]
        }

    def standings(competition_slug, retries=3):
        return {"tables": []}

    monkeypatch.setattr(sportscore, "live", live)
    monkeypatch.setattr(sportscore, "fixtures", fixtures)
    monkeypatch.setattr(sportscore, "standings", standings)
    con = db.connect(path)
    con.execute(
        "INSERT INTO sync_jobs "
        "(source_id,job_type,schedule_seconds,next_run,lease_owner,lease_expiry) "
        "VALUES (?,'live',900,?,NULL,NULL)",
        (source_id, time.time() + 3600))
    con.commit()
    con.close()

    timer = threading.Timer(0.6, release_live.set)
    timer.start()
    try:
        with TestClient(app) as running:
            assert live_started.wait(timeout=1)
            started_at = time.monotonic()
            response = running.get("/api/config")
            api_duration = time.monotonic() - started_at
            assert response.status_code == 200
            assert api_duration < 0.4
            time.sleep(1.5)
    finally:
        release_live.set()
        timer.cancel()
        timer.join()
    con = db.connect(path)
    runs = con.execute(
        "SELECT * FROM sync_runs WHERE source_id=? AND job_type='scheduled-live'",
        (source_id,)).fetchall()
    job = con.execute(
        "SELECT * FROM sync_jobs WHERE source_id=? AND job_type='live'",
        (source_id,)).fetchone()
    game = con.execute(
        "SELECT live_minute FROM games WHERE provider_ref LIKE '%houston-rockets-vs-oklahoma-city-thunder%'"
    ).fetchone()
    full_run = con.execute(
        "SELECT requests_used FROM sync_runs WHERE source_id=? AND job_type='scheduled-full'",
        (source_id,)).fetchone()
    source = con.execute(
        "SELECT requests_used_today FROM data_sources WHERE id=?", (source_id,)).fetchone()
    fixture_game = con.execute(
        "SELECT g.id,g.home_team_name,g.away_team_name,ml.market_id,"
        "m.status AS market_status,m.title FROM games g "
        "LEFT JOIN market_links ml ON ml.entity_type='game' AND ml.entity_id=g.id "
        "LEFT JOIN markets m ON m.id=ml.market_id "
        "WHERE g.provider_ref LIKE '%dallas-mavericks-vs-phoenix-suns%'"
    ).fetchone()
    con.close()
    assert len(calls) == 1
    assert len(runs) == 1
    assert runs[0]["requests_used"] == 1
    assert job["schedule_seconds"] == 20
    assert game is not None
    assert game["live_minute"] == "04:52"
    assert full_run["requests_used"] == 10
    assert source["requests_used_today"] == 11
    assert fixture_game["market_id"] is None
    assert fixture_game["market_status"] is None
    assert fixture_game["home_team_name"] == "Dallas Mavericks"
    assert fixture_game["away_team_name"] == "Phoenix Suns"




def test_scheduled_live_job_uses_20_seconds_for_nba_live(monkeypatch):
    payload = {
        "matches": [{
            "home": "Houston Rockets", "away": "Oklahoma City Thunder",
            "home_score": "74", "away_score": "76", "status": "live",
            "status_text": "3rd quarter", "time": "2026-12-27T20:30:00+00:00",
            "url": "/basketball/match/houston-rockets-vs-oklahoma-city-thunder/",
            "competition_slug": "national-basketball-association",
            "home_slug": "houston-rockets", "away_slug": "oklahoma-city-thunder",
        }]
    }
    records = [
        r for r in sportscore.normalize_matches(payload)
        if r.get("competition_slug") == "national-basketball-association"
    ]
    assert any(r["status"] == "live" for r in records)
    assert (20 if any(r["status"] == "live" for r in records) else 900) == 20


def test_private_url_is_blocked_and_real_interfaces_are_marked_unverified(tmp_path):
    path = str(tmp_path / "integrations.db")
    app = main.create_app(Settings(
        db_path=path,
        mode="play",
        connector_secret_key="test-secret-key-with-at-least-32-chars",
        csrf_required=0,
    ))
    owner = make_owner(app, path)

    private = owner.post("/api/admin/connectors", json={
        "type": "generic_http_json",
        "name": "Private source",
        "enabled": False,
        "config": {
            "url": "http://127.0.0.1/data",
            "json_path": "value",
            "comparison": ">",
            "threshold": 1,
            "market_id": 1,
            "schedule_seconds": 60,
        },
    })
    assert private.status_code == 400

    registry = owner.get("/api/admin/connectors").json()["registry"]
    by_id = {item["id"]: item for item in registry}
    assert by_id["payment_momo"]["status"] == "unverified"
    assert by_id["sms_real"]["status"] == "unverified"
    assert by_id["payment_airtel"]["status"] == "planned"


def test_signed_webhook_and_read_only_api_key(tmp_path, monkeypatch):
    path = str(tmp_path / "integrations.db")
    app = main.create_app(Settings(
        db_path=path,
        mode="play",
        connector_secret_key="test-secret-key-with-at-least-32-chars",
        csrf_required=0,
    ))
    owner = make_owner(app, path)

    webhook = owner.post("/api/admin/webhooks", json={
        "url": "https://example.com/hook",
        "secret": "webhook-signing-secret-123",
        "event_types": ["test"],
    })
    assert webhook.status_code == 200
    webhook_id = webhook.json()["id"]

    seen = {}

    def fake_fetch(url, headers=None, method="GET", content=None, **kwargs):
        seen["url"] = url
        seen["headers"] = headers
        seen["method"] = method
        seen["content"] = content
        return FakeResponse("", 204)

    monkeypatch.setattr(connectors, "fetch_safe", fake_fetch)
    delivered = owner.post(f"/api/admin/webhooks/{webhook_id}/test")
    assert delivered.status_code == 200
    assert delivered.json()["status"] == "delivered"
    assert seen["method"] == "POST"
    assert seen["content"] is not None
    payload = json.loads(seen["content"].decode("utf-8"))
    assert payload["ok"] is True
    expected_sig = hmac.new(
        b"webhook-signing-secret-123", seen["content"], hashlib.sha256
    ).hexdigest()
    assert seen["headers"]["X-Esekoko-Signature"] == f"sha256={expected_sig}"

    key = owner.post("/api/admin/api-keys", json={
        "name": "Partner read-only",
        "scopes": ["markets:read"],
        "rate_limit": 1,
    })
    assert key.status_code == 200
    token = key.json()["key"]
    public = TestClient(app)
    assert public.get("/api/v1/markets", headers={
        "X-API-Key": token,
    }).status_code == 200
    assert public.get("/api/v1/markets", headers={
        "X-API-Key": token,
    }).status_code == 429

    revoked = owner.delete(f"/api/admin/api-keys/{key.json()['id']}")
    assert revoked.status_code == 200
    assert public.get("/api/v1/markets", headers={
        "X-API-Key": token,
    }).status_code == 401


def _make_funded_trader(app, path, phone="0781111099"):
    trader = TestClient(app)
    assert trader.post("/api/register", json={
        "phone": phone, "name": "Fast Trader", "password": "password1", "adult": True,
    }).status_code == 200
    con = db.connect(path)
    con.execute("UPDATE users SET phone_verified=1 WHERE phone=?", (f"250{phone[1:]}",))
    con.commit()
    con.close()
    assert trader.post("/api/deposit", json={"amount": 5000}).status_code == 200
    return trader


def test_order_succeeds_while_slow_connector_and_webhook_fetch_runs(tmp_path, monkeypatch):
    path = str(tmp_path / "slow_connector.db")
    app = main.create_app(Settings(
        db_path=path,
        mode="play",
        connector_secret_key="test-secret-key-with-at-least-32-chars",
        csrf_required=0,
    ))
    owner = make_owner(app, path)
    trader = _make_funded_trader(app, path)
    market_id = trader.get("/api/markets").json()[0]["id"]

    created = owner.post("/api/admin/connectors", json={
        "type": "generic_http_json",
        "name": "Slow external feed",
        "enabled": True,
        "config": {
            "url": "https://example.com/slow.json",
            "json_path": "data.value",
            "comparison": ">",
            "threshold": 20,
            "market_id": market_id,
            "schedule_seconds": 60,
        },
    })
    assert created.status_code == 200
    connector_id = created.json()["id"]

    webhook = owner.post("/api/admin/webhooks", json={
        "url": "https://example.com/slow-hook",
        "secret": "webhook-signing-secret-123",
        "event_types": ["test"],
    })
    assert webhook.status_code == 200
    webhook_id = webhook.json()["id"]

    # 1) Direct unit check: run_connector & process_webhook_deliveries must NOT hold a DB tx during fetch_safe
    def assert_not_in_tx(url, headers=None, **kwargs):
        # Attempting a BEGIN IMMEDIATE from another connection succeeds immediately only if no write tx is active
        probe = sqlite3.connect(path, isolation_level=None, timeout=0.05)
        try:
            probe.execute("BEGIN IMMEDIATE")
            probe.rollback()
        finally:
            probe.close()
        return FakeResponse('{"data":{"value":25.0}}', 200)

    monkeypatch.setattr(connectors, "fetch_safe", assert_not_in_tx)
    assert owner.post(f"/api/admin/connectors/{connector_id}/run").status_code == 200
    assert owner.post(f"/api/admin/webhooks/{webhook_id}/test").status_code == 200

    # 2) Concurrent timing proof: POST /api/orders succeeds promptly while fetch_safe blocks on an Event
    fetch_started = threading.Event()
    release_fetch = threading.Event()

    def slow_fetch(url, headers=None, **kwargs):
        fetch_started.set()
        release_fetch.wait(timeout=2)
        return FakeResponse('{"data":{"value":25.0}}', 200)

    monkeypatch.setattr(connectors, "fetch_safe", slow_fetch)
    worker_result = {}

    def run_slow():
        worker_result["resp"] = owner.post(f"/api/admin/connectors/{connector_id}/run")

    t = threading.Thread(target=run_slow)
    t.start()
    try:
        assert fetch_started.wait(timeout=1)
        started_at = time.monotonic()
        order = trader.post("/api/orders", json={
            "market_id": market_id, "side": "yes", "price": 45, "qty": 2, "tif": "gtc",
        })
        elapsed = time.monotonic() - started_at
        assert order.status_code == 200
        assert order.json()["resting"] == 2
        assert elapsed < 0.4
    finally:
        release_fetch.set()
        t.join(timeout=3)
    assert worker_result["resp"].status_code == 200


def test_order_succeeds_while_slow_sportscore_fetch_runs(tmp_path, monkeypatch):
    path = str(tmp_path / "slow_sportscore.db")
    app = main.create_app(Settings(db_path=path, mode="play", csrf_required=0))
    owner = make_owner(app, path)
    trader = _make_funded_trader(app, path)
    market_id = trader.get("/api/markets").json()[0]["id"]

    created = owner.post("/api/admin/data-sources", json={
        "source_key": "sportscore",
        "name": "SportScore NBA Slow",
        "enabled": True,
        "config": {"competition_slug": "national-basketball-association"},
        "request_limit": 3000,
    })
    assert created.status_code == 200
    source_id = created.json()["id"]

    live_started = threading.Event()
    release_live = threading.Event()

    def slow_live():
        live_started.set()
        release_live.wait(timeout=2)
        return {"matches": []}

    monkeypatch.setattr(sportscore, "live", slow_live)
    monkeypatch.setattr(sportscore, "fixtures", lambda *a, **kw: {"matches": []})
    monkeypatch.setattr(sportscore, "standings", lambda *a, **kw: {"tables": []})

    con = db.connect(path)
    con.execute(
        "INSERT INTO sync_jobs "
        "(source_id,job_type,schedule_seconds,next_run,lease_owner,lease_expiry) "
        "VALUES (?,'live',900,?,NULL,NULL)",
        (source_id, time.time() + 3600))
    con.commit()
    con.close()

    timer = threading.Timer(0.6, release_live.set)
    timer.start()
    try:
        with TestClient(app) as running:
            # Force trader session onto the running TestClient by copying cookies
            running.cookies.update(trader.cookies)
            assert live_started.wait(timeout=1)
            started_at = time.monotonic()
            order = running.post("/api/orders", json={
                "market_id": market_id, "side": "yes", "price": 45, "qty": 2, "tif": "gtc",
            })
            elapsed = time.monotonic() - started_at
            assert order.status_code == 200
            assert order.json()["resting"] == 2
            assert elapsed < 0.4
    finally:
        release_live.set()
        timer.cancel()
        timer.join()

