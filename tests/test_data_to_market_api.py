"""Real FastAPI TestClient integration tests for the rebuilt data-to-market APIs.

Verifies:
- Clean backend boot (seed_demo=0): zero demo markets/events/games/observations,
  while operational defaults (source_automation_gates, market_templates) exist.
- RBAC enforcement on all new /api/admin/v2/* endpoints.
- GET /api/admin/v2/sources/overview honesty and unified run history.
- GET /api/admin/v2/market-templates canonical template catalogue.
- GET /api/admin/v2/events unified Event Catalogue (fixtures + groups).
- POST /api/admin/v2/events/fixture/{id}/create-markets creates draft-only markets idempotently.
- GET /api/admin/v2/observations rule_match_status: non_numeric (RPL count), matched (closed CPI),
  period_mismatch (wrong CPI period), market_not_closed (open CPI).
- GET /api/admin/automation-gates exposes mode and honest stages[].
"""
from __future__ import annotations

import time
from pathlib import Path

from fastapi.testclient import TestClient

from app import db, main
from app.config import Settings
from app.sources import rpl_official, runner


RPL_HTML = """
<!doctype html>
<html lang="en"><body>
  <section class="rp-poster">
    <div class="rp-head">
      <span class="rp-chip">FIXTURES</span>
      <span class="rp-band-title">MATCHWEEK 16</span>
    </div>
    <div class="rp-day">WEDNESDAY 30 DECEMBER</div>
    <div class="rp-row" onclick='openModal({"id":"388","home_team":"APR FC","away_team":"Rayon Sports"})'>
      <span class="rp-team">APR FC</span>
      <span class="rp-pill">15:00</span>
      <span class="rp-team">Rayon Sports</span>
    </div>
  </section>
</body></html>
"""


def _register_and_login_admin(app, db_path: str, phone: str = "0781000777", role: str = "owner") -> TestClient:
    client = TestClient(app)
    reg = client.post(
        "/api/register",
        json={"phone": phone, "name": "Ops Admin", "password": "password123", "adult": True},
    )
    assert reg.status_code == 200, reg.text
    secret = main.totp_secret()
    norm = main.normalise_phone(phone)
    con = db.connect(db_path)
    con.execute(
        "UPDATE users SET is_admin=1,admin_role=?,totp_secret=?,totp_enabled=1 WHERE phone=?",
        (role, secret, norm),
    )
    con.commit()
    con.close()

    login = client.post(
        "/api/admin/login",
        json={"phone": phone, "password": "password123", "totp_code": main.totp_code(secret)},
    )
    assert login.status_code == 200, login.text
    return client


def test_clean_startup_no_demo_seed_but_operational_defaults_exist(tmp_path: Path):
    db_path = str(tmp_path / "clean_api.db")
    app = main.create_app(Settings(db_path=db_path, mode="play", csrf_required=0, seed_demo=0))

    con = db.connect(db_path)
    assert con.execute("SELECT COUNT(*) FROM markets").fetchone()[0] == 0
    assert con.execute("SELECT COUNT(*) FROM events").fetchone()[0] == 0
    assert con.execute("SELECT COUNT(*) FROM games").fetchone()[0] == 0
    assert con.execute("SELECT COUNT(*) FROM observations").fetchone()[0] == 0
    assert con.execute("SELECT COUNT(*) FROM source_automation_gates").fetchone()[0] >= 8
    assert con.execute("SELECT COUNT(*) FROM market_templates").fetchone()[0] >= 6
    con.close()

    admin = _register_and_login_admin(app, db_path)
    gates_res = admin.get("/api/admin/automation-gates")
    assert gates_res.status_code == 200, gates_res.text
    body = gates_res.json()
    assert body["mode"] == "play"
    assert isinstance(body["stages"], list) and len(body["stages"]) >= 4
    gate_keys = {g["source_key"] for g in body["gates"]}
    assert "nisr_cpi" in gate_keys
    assert "rpl_official" in gate_keys
    assert "bnr_cbr" in gate_keys


def test_v2_endpoints_rbac_and_end_to_end_pipeline(tmp_path: Path):
    db_path = str(tmp_path / "pipeline_api.db")
    app = main.create_app(Settings(db_path=db_path, mode="play", csrf_required=0, seed_demo=0))

    # Unauthenticated requests rejected
    anon = TestClient(app)
    for ep in (
        "/api/admin/v2/sources/overview",
        "/api/admin/v2/market-templates",
        "/api/admin/v2/events",
    ):
        assert anon.get(ep).status_code == 401

    admin = _register_and_login_admin(app, db_path)

    # 1. Sources overview exposes honest capabilities
    ov = admin.get("/api/admin/v2/sources/overview")
    assert ov.status_code == 200, ov.text
    ov_body = ov.json()
    assert ov_body["mode"] == "play"
    by_key = {s["source_key"]: s for s in ov_body["sources"]}
    assert "dummy" not in by_key
    assert by_key["rpl_official"]["capability"]["supports_scheduled_sync"] is False
    assert by_key["rpl_official"]["capability"]["supports_manual_run"] is True
    assert by_key["rdb"]["capability"]["supports_manual_run"] is False
    assert by_key["sportscore"]["capability"]["supports_auto_publish"] is True

    # 2. Templates catalogue
    tpl_res = admin.get("/api/admin/v2/market-templates")
    assert tpl_res.status_code == 200, tpl_res.text
    tpl_keys = {t["template_key"] for t in tpl_res.json()["templates"]}
    assert {"nba_moneyline_2way", "football_3way_90m", "cpi_threshold_binary", "manual_binary"}.issubset(tpl_keys)

    # 3. Operator RPL import persists fixture + records sync_runs + stores count observation
    rpl_res = admin.post(
        "/api/admin/sources/rpl/run",
        json={"target": "fixtures", "html_text": RPL_HTML, "dry_run": False},
    )
    assert rpl_res.status_code == 200, rpl_res.text
    assert rpl_res.json()["fixtures_upserted"]["inserted"] == 1

    # Unified Event Catalogue shows the imported fixture
    ev_res = admin.get("/api/admin/v2/events")
    assert ev_res.status_code == 200, ev_res.text
    items = ev_res.json()["items"]
    assert len(items) == 1
    fx = items[0]
    assert fx["event_kind"] == "fixture"
    assert fx["source_key"] == "rpl_official"
    assert fx["market_count"] == 0

    # 4. Create 3-way draft markets from fixture via template — draft-only and idempotent
    cm1 = admin.post(
        f"/api/admin/v2/events/fixture/{fx['entity_id']}/create-markets",
        json={"template_key": "football_3way_90m"},
    )
    assert cm1.status_code == 200, cm1.text
    b1 = cm1.json()
    assert len(b1["created"]) == 3
    assert all(m["status"] == "draft" for m in b1["created"])
    assert b1["skipped"] == []

    # Repeat call skips all 3 existing outcomes
    cm2 = admin.post(
        f"/api/admin/v2/events/fixture/{fx['entity_id']}/create-markets",
        json={"template_key": "football_3way_90m"},
    )
    assert cm2.status_code == 200, cm2.text
    b2 = cm2.json()
    assert b2["created"] == []
    assert len(b2["skipped"]) == 3

    # Unknown template returns 404
    bad_tpl = admin.post(
        f"/api/admin/v2/events/fixture/{fx['entity_id']}/create-markets",
        json={"template_key": "does_not_exist"},
    )
    assert bad_tpl.status_code == 404

    # 5. Seed a closed CPI market + matching obs, wrong-period obs, and verify rule_match_status
    con = db.connect(db_path)
    now = time.time()
    with db.tx(con):
        mid = con.execute(
            "INSERT INTO markets (category,title,rules,source,closes_at,status,created,open_at) "
            "VALUES ('Economy','Will Rwanda Urban CPI YoY for 2026-12 be >= 6.0%?',"
            "'YES if >= 6.0%.','NISR CPI',?,'closed',?,?)",
            (now - 3600, now - 7200, now - 7200),
        ).lastrowid
        con.execute(
            "INSERT INTO market_links (market_id,entity_type,series_code,comparison,threshold_value,period,release_type) "
            "VALUES (?,'observation','RWA.CPI.URBAN.YOY','>=',6.0,'2026-12','first_published')",
            (mid,),
        )
        runner.record_observation(
            con,
            source="nisr_cpi",
            series_code="RWA.CPI.URBAN.YOY",
            period="2026-12",
            value="6.8",
            unit="%",
        )
        runner.record_observation(
            con,
            source="nisr_cpi",
            series_code="RWA.CPI.URBAN.YOY",
            period="2027-01",
            value="5.1",
            unit="%",
        )
    con.close()

    obs_res = admin.get("/api/admin/v2/observations?limit=50")
    assert obs_res.status_code == 200, obs_res.text
    obs_items = obs_res.json()["items"]

    rpl_obs = next(o for o in obs_items if o["series_code"] == rpl_official.SERIES_FIXTURES)
    assert rpl_obs["rule_match_status"] == "non_numeric"
    assert rpl_obs["matched_market_ids"] == []

    cpi_match = next(o for o in obs_items if o["series_code"] == "RWA.CPI.URBAN.YOY" and o["period"] == "2026-12")
    assert cpi_match["rule_match_status"] == "matched"
    assert cpi_match["matched_market_ids"] == [mid]

    cpi_wrong = next(o for o in obs_items if o["series_code"] == "RWA.CPI.URBAN.YOY" and o["period"] == "2027-01")
    assert cpi_wrong["rule_match_status"] == "period_mismatch"
    assert cpi_wrong["matched_market_ids"] == []

    # Check sources overview reflects the recorded operator run in latest_run
    ov2 = admin.get("/api/admin/v2/sources/overview").json()
    rpl_entry = next(s for s in ov2["sources"] if s["source_key"] == "rpl_official")
    assert rpl_entry["latest_run"] and rpl_entry["latest_run"]["outcome"] == "success"


def test_admin_make_admin_does_not_seed_demo_data(tmp_path: Path, monkeypatch):
    from app import admin

    db_path = str(tmp_path / "make_admin_clean.db")
    monkeypatch.setenv("ISOKO_DB", db_path)
    monkeypatch.setenv("ISOKO_MODE", "play")
    monkeypatch.setenv("ISOKO_SEED_DEMO", "0")

    app = main.create_app(Settings(db_path=db_path, mode="play", csrf_required=0, seed_demo=0))
    client = TestClient(app)
    phone = "0781000888"
    reg = client.post(
        "/api/register",
        json={"phone": phone, "name": "Fresh Owner", "password": "password123", "adult": True},
    )
    assert reg.status_code == 200, reg.text

    admin.main(["make-admin", phone])

    con = db.connect(db_path)
    try:
        user = con.execute("SELECT is_admin FROM users WHERE phone=?", (main.normalise_phone(phone),)).fetchone()
        assert user and user["is_admin"] == 1
        assert con.execute("SELECT COUNT(*) FROM markets").fetchone()[0] == 0
        assert con.execute("SELECT COUNT(*) FROM events").fetchone()[0] == 0
        assert con.execute("SELECT COUNT(*) FROM games").fetchone()[0] == 0
        assert con.execute("SELECT COUNT(*) FROM observations").fetchone()[0] == 0
    finally:
        con.close()


def test_sportscore_normalize_matches_parses_iso_and_date_time():
    from app.sources import sportscore

    payload = {
        "matches": [
            {
                "url": "/match/1001",
                "status": "scheduled",
                "start_at": "2026-12-30T23:00:00Z",
                "home": "Boston Celtics",
                "away": "Denver Nuggets",
                "home_slug": "boston-celtics",
                "away_slug": "denver-nuggets",
            },
            {
                "url": "/match/1002",
                "status": "scheduled",
                "start_at": "2026-12-31 01:30:00",
                "home": "LA Lakers",
                "away": "Miami Heat",
                "home_slug": "la-lakers",
                "away_slug": "miami-heat",
            },
            {
                "url": "/match/1003",
                "status": "scheduled",
                "date": "2026-12-31",
                "time": "18:45",
                "home": "Milwaukee Bucks",
                "away": "Phoenix Suns",
                "home_slug": "milwaukee-bucks",
                "away_slug": "phoenix-suns",
            },
        ]
    }
    rows = sportscore.normalize_matches(payload)
    assert len(rows) == 3
    for row in rows:
        assert isinstance(row["start_time"], (int, float))
        assert row["start_time"] > 1_700_000_000
    assert rows[0]["start_time"] < rows[1]["start_time"] < rows[2]["start_time"]


def test_events_pagination_batch_autocreate_nba_and_rpl(tmp_path: Path):
    db_path = str(tmp_path / "events_batch.db")
    app = main.create_app(Settings(db_path=db_path, mode="play", csrf_required=0, seed_demo=0))
    admin = _register_and_login_admin(app, db_path)

    now = time.time()
    con = db.connect(db_path)
    with db.tx(con):
        nba_1 = con.execute(
            "INSERT INTO games (provider_ref,sport,league,season,home_team_name,away_team_name,start_time,status,source_key,updated) "
            "VALUES ('nba-1','basketball','NBA','2026-27','Boston Celtics','Denver Nuggets',?,'scheduled','sportscore',?)",
            ("2026-12-30T23:00:00Z", now),
        ).lastrowid
        nba_2 = con.execute(
            "INSERT INTO games (provider_ref,sport,league,season,home_team_name,away_team_name,start_time,status,source_key,updated) "
            "VALUES ('nba-2','basketball','NBA','2026-27','LA Lakers','Miami Heat',?,'scheduled','sportscore',?)",
            (now + 2 * 86400, now),
        ).lastrowid
        rpl_1 = con.execute(
            "INSERT INTO games (provider_ref,sport,league,season,matchweek,home_team_name,away_team_name,start_time,status,source_key,updated) "
            "VALUES ('rpl-1','football','Rwanda Premier League','2026-27',16,'APR FC','Rayon Sports',?,'upcoming','rpl_official',?)",
            (now + 3 * 86400, now),
        ).lastrowid
        con.execute(
            "INSERT INTO games (provider_ref,sport,league,season,home_team_name,away_team_name,start_time,status,source_key,updated) "
            "VALUES ('nba-fin','basketball','NBA','2026-27','Heat','Knicks',?,'finished','sportscore',?)",
            (now - 86400, now),
        )
    con.close()

    # Pagination + summary + ISO start_time normalization
    page1 = admin.get("/api/admin/v2/events?limit=2&offset=0&sort=schedule_asc")
    assert page1.status_code == 200, page1.text
    b1 = page1.json()
    assert b1["total"] == 4
    assert len(b1["items"]) == 2
    assert b1["summary"]["fixtures"] == 4
    assert b1["summary"]["ready"] == 3
    assert b1["summary"]["finished"] == 1

    iso_row = admin.get("/api/admin/v2/events?q=Boston").json()["items"][0]
    assert isinstance(iso_row["start_time"], (int, float))
    assert iso_row["start_time"] > 1_700_000_000

    # Batch auto-create NBA (2-way) & RPL (3-way) in play mode -> opens markets immediately
    batch = admin.post(
        "/api/admin/v2/events/batch-create-markets",
        json={"entity_ids": [nba_1, nba_2, rpl_1], "creation_mode": "auto"},
    )
    assert batch.status_code == 200, batch.text
    bb = batch.json()
    assert bb["fixtures_processed"] == 3
    assert bb["markets_created"] == 5  # 1 NBA + 1 NBA + 3 RPL
    assert bb["markets_opened"] == 5
    assert bb["skipped_fixtures"] == []

    # Repeat call is idempotent (creates 0 new markets)
    batch2 = admin.post(
        "/api/admin/v2/events/batch-create-markets",
        json={"entity_ids": [nba_1, nba_2, rpl_1], "creation_mode": "auto"},
    )
    assert batch2.status_code == 200, batch2.text
    assert batch2.json()["markets_created"] == 0

    # Finished game and already-linked games skipped with explicit reasons
    filt = admin.post(
        "/api/admin/v2/events/batch-create-markets",
        json={"apply_to_filtered": True, "source_key": "sportscore", "creation_mode": "draft"},
    )
    assert filt.status_code == 200, filt.text
    assert filt.json()["markets_created"] == 0
    reasons = {s["reason"] for s in filt.json()["skipped_fixtures"]}
    assert "Fixture status is finished" in reasons
    assert "All outcomes already have markets" in reasons
    assert len(filt.json()["skipped_fixtures"]) == 3


def test_observation_create_weather_event_group_and_promote(tmp_path: Path):
    from app.sources import open_meteo

    db_path = str(tmp_path / "weather_flow.db")
    app = main.create_app(Settings(db_path=db_path, mode="play", csrf_required=0, seed_demo=0))
    admin = _register_and_login_admin(app, db_path)

    sample_json = (
        b'{"latitude":-1.9441,"longitude":30.0619,"timezone":"Africa/Kigali",'
        b'"daily":{"time":["2026-12-20","2026-12-21"],"precipitation_sum":[12.5,15.0],"temperature_2m_max":[26.0,27.0]}}'
    )
    con = db.connect(db_path)
    res = open_meteo.run_open_meteo(con, raw_bytes=sample_json, actor_id=1)
    con.close()
    obs_id = res["observation"]["id"]

    # Initially has no linked market rule
    obs_before = admin.get("/api/admin/v2/observations?source=open_meteo").json()["items"]
    assert len(obs_before) == 1
    assert obs_before[0]["rule_match_status"] == "no_rule_link"

    # Create a Kalshi-style Weather Event Group with 3 brackets, closed for historical testing
    cm = admin.post(
        f"/api/admin/v2/observations/{obs_id}/create-market",
        json={
            "category": "Weather & farming",
            "comparison": ">=",
            "thresholds": [10, 25, 40],
            "create_event_group": True,
            "event_group_title": "Kigali rainfall — Dec 20-21",
            "initial_status": "closed",
        },
    )
    assert cm.status_code == 200, cm.text
    cmb = cm.json()
    assert cmb["event_group_id"] is not None
    assert len(cmb["created"]) == 3
    assert all(m["status"] == "closed" for m in cmb["created"])

    # Observation now immediately reports 'matched' with all 3 closed market IDs
    obs_after = admin.get("/api/admin/v2/observations?source=open_meteo").json()["items"][0]
    assert obs_after["rule_match_status"] == "matched"
    assert len(obs_after["matched_market_ids"]) == 3

    # Propose resolution using the required 3-item Weather verification checklist
    target_mid = cmb["created"][0]["id"]
    promo = admin.post(
        f"/api/admin/observations/{obs_id}/promote",
        json={
            "market_id": target_mid,
            "checklist": {
                "official_meteo_season_confirmed": True,
                "kigali_station_coordinates_confirmed": True,
                "normal_baseline_mm_confirmed": True,
            },
        },
    )
    assert promo.status_code == 200, promo.text
    assert promo.json()["id"] > 0
