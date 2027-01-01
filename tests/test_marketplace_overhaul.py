"""Comprehensive tests for eSokoko Public Marketplace & Market Builder Overhaul."""
from __future__ import annotations

import datetime as dt
import time
from decimal import Decimal
from pathlib import Path

from fastapi.testclient import TestClient

from app import db, main, market_events, migrations
from app.config import Settings
from app.sources import crosscheck, open_meteo, rpl_official


def _register_and_login_admin(
    app, db_path: str, phone: str = "0781000888", role: str = "owner"
) -> TestClient:
    client = TestClient(app)
    reg = client.post(
        "/api/register",
        json={"phone": phone, "name": "Overhaul Admin", "password": "password123", "adult": True},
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


def test_migration_27_backfills_orphaned_game_markets_and_short_labels(tmp_path: Path):
    db_path = str(tmp_path / "backfill.db")
    app = main.create_app(Settings(db_path=db_path, mode="play", csrf_required=0, seed_demo=0))
    assert app is not None

    con = db.connect(db_path)
    now = time.time()
    gid = int(
        con.execute(
            "INSERT INTO games (sport,league,status,status_text,start_time,"
            "home_team_name,away_team_name,provider_ref,source_key,updated) "
            "VALUES ('football','rwanda-premier-league','upcoming','Scheduled',?,'APR FC','Rayon Sports','rpl:901','rpl_official',?)",
            (now + 7200, now),
        ).lastrowid
    )
    mid_home = int(
        con.execute(
            "INSERT INTO markets (category,title,title_rw,title_en,title_fr,rules,rules_rw,rules_en,rules_fr,"
            "source,closes_at,status,created,latest_determination_at,delay_policy,revision_policy,cancellation_policy,contract_type,game_id) "
            "VALUES ('Sports','APR FC wins','APR FC','APR FC wins','APR FC',"
            "'Resolves YES if APR wins','Amategeko','Resolves YES if APR wins','Règles',"
            "'RPL',?,'open',?,?,'Wait','Official','Void','home',?)",
            (now + 7200, now, now + 86400, gid),
        ).lastrowid
    )
    mid_draw = int(
        con.execute(
            "INSERT INTO markets (category,title,title_rw,title_en,title_fr,rules,rules_rw,rules_en,rules_fr,"
            "source,closes_at,status,created,latest_determination_at,delay_policy,revision_policy,cancellation_policy,contract_type,game_id) "
            "VALUES ('Sports','Draw','Kunganya','Draw','Match nul',"
            "'Resolves YES if Draw','Amategeko','Resolves YES if Draw','Règles',"
            "'RPL',?,'open',?,?,'Wait','Official','Void','draw',?)",
            (now + 7200, now, now + 86400, gid),
        ).lastrowid
    )
    con.execute(
        "INSERT INTO market_links (market_id,entity_type,entity_id,outcome) VALUES (?,'game',?,'home')",
        (mid_home, gid),
    )
    con.execute(
        "INSERT INTO market_links (market_id,entity_type,entity_id,outcome) VALUES (?,'game',?,'draw')",
        (mid_draw, gid),
    )
    con.commit()

    # Run canonical backfill idempotently (as migration 27 does)
    with db.tx(con):
        market_events.backfill_canonical_events_and_labels(con)

    m_home = con.execute("SELECT event_id, outcome_key, short_label_en, short_label_rw FROM markets WHERE id=?", (mid_home,)).fetchone()
    m_draw = con.execute("SELECT event_id, outcome_key, short_label_en, short_label_rw FROM markets WHERE id=?", (mid_draw,)).fetchone()
    assert m_home["event_id"] is not None
    assert m_home["event_id"] == m_draw["event_id"]
    assert m_home["outcome_key"] == "home"
    assert m_home["short_label_en"] == "APR FC"
    assert m_draw["outcome_key"] == "draw"
    assert m_draw["short_label_en"] == "Draw"
    assert m_draw["short_label_rw"] == "Kunganya"

    ev = con.execute("SELECT event_kind, mutually_exclusive, starts_at FROM events WHERE id=?", (m_home["event_id"],)).fetchone()
    assert ev["event_kind"] == "fixture"
    assert ev["mutually_exclusive"] == 1
    assert abs(float(ev["starts_at"]) - (now + 7200)) < 1.0
    con.close()


def test_rpl_reschedule_and_nba_canonical_event_api(tmp_path: Path):
    db_path = str(tmp_path / "rpl_nba_events.db")
    app = main.create_app(Settings(db_path=db_path, mode="play", csrf_required=0, seed_demo=0))
    admin = _register_and_login_admin(app, db_path)

    # 1. Import RPL fixture and create 3-way markets
    rpl_html = """
    <section class="rp-poster">
      <div class="rp-head"><span class="rp-chip">FIXTURES</span><span class="rp-band-title">MATCHWEEK 17</span></div>
      <div class="rp-day">WEDNESDAY 30 DECEMBER</div>
      <div class="rp-row" onclick='openModal({"id":"501","home_team":"Police FC","away_team":"Mukura VS"})'>
        <span class="rp-team">Police FC</span><span class="rp-pill">15:00</span><span class="rp-team">Mukura VS</span>
      </div>
    </section>
    """
    res = admin.post("/api/admin/sources/rpl/run", json={"target": "fixtures", "html_text": rpl_html, "dry_run": False})
    assert res.status_code == 200, res.text

    ev_list = admin.get("/api/admin/v2/events").json()["items"]
    rpl_fx = next(i for i in ev_list if i["source_key"] == "rpl_official")
    gid = int(rpl_fx["entity_id"])

    create_res = admin.post(
        f"/api/admin/v2/events/fixture/{gid}/create-markets",
        json={"template_key": "football_3way_90m"},
    )
    assert create_res.status_code == 200, create_res.text
    assert len(create_res.json()["created"]) == 3

    # Open all 3 RPL markets so public /api/events/{id} includes them
    con = db.connect(db_path)
    con.execute("UPDATE markets SET status='open' WHERE game_id=?", (gid,))
    # Reschedule kickoff in games table and run ensure_fixture_event (as rpl_official does)
    new_kickoff = time.time() + 14 * 86400
    con.execute("UPDATE games SET start_time=? WHERE id=?", (new_kickoff, gid))
    ev_id = market_events.ensure_fixture_event(con, gid)
    # Also ensure an NBA game and its market get canonical parent event
    nba_gid = int(
        con.execute(
            "INSERT INTO games (sport,league,status,status_text,start_time,"
            "home_team_name,away_team_name,provider_ref,source_key,updated) "
            "VALUES ('basketball','national-basketball-association','upcoming','Scheduled',?,'Boston Celtics','Miami Heat','nba:777','sportscore',?)",
            (time.time() + 86400, time.time()),
        ).lastrowid
    )
    nba_ev_id = market_events.ensure_fixture_event(con, nba_gid)
    now = time.time()
    con.execute(
        "INSERT INTO markets (event_id,category,title,title_rw,title_en,title_fr,rules,rules_rw,rules_en,rules_fr,"
        "source,closes_at,status,created,latest_determination_at,delay_policy,revision_policy,cancellation_policy,"
        "contract_type,game_id,outcome_key,short_label_en,short_label_rw,short_label_fr) "
        "VALUES (?,'Sports','Boston Celtics vs Miami Heat','Boston vs Miami','Boston Celtics vs Miami Heat','Boston vs Miami',"
        "'Resolves YES if Boston Celtics win including overtime.','Amategeko','Resolves YES if Boston Celtics win including overtime.','Règles',"
        "'NBA.com official final score',?,'open',?,?,'Wait','Official','Void','moneyline',?,'moneyline','Boston Celtics','Boston Celtics','Boston Celtics')",
        (nba_ev_id, now + 86400, now, now + 172800, nba_gid),
    )
    con.commit()
    con.close()

    # Check /api/events and /api/events/{id} require sign-in and expose full structure when authenticated
    anon = TestClient(app)
    assert anon.get("/api/events").status_code == 401
    assert anon.get(f"/api/events/{ev_id}").status_code == 401
    viewer = TestClient(app)
    assert viewer.post("/api/register", json={"phone": "0781000201", "name": "Viewer", "password": "password1", "adult": True}).status_code == 200
    pub_events = viewer.get("/api/events")
    assert pub_events.status_code == 200
    rpl_ev = viewer.get(f"/api/events/{ev_id}")
    assert rpl_ev.status_code == 200
    rpl_body = rpl_ev.json()
    assert abs(float(rpl_body["starts_at"]) - new_kickoff) < 1.0
    assert [m["outcome_key"] for m in rpl_body["markets"]] == ["home", "draw", "away"]

    nba_ev = viewer.get(f"/api/events/{nba_ev_id}")
    assert nba_ev.status_code == 200
    nba_body = nba_ev.json()
    assert nba_body["event_kind"] == "fixture"
    assert len(nba_body["markets"]) == 1
    assert nba_body["markets"][0]["short_label_en"] == "Boston Celtics"


def test_weather_scheduler_horizons_validation_and_bucket_settlement(tmp_path: Path):
    db_path = str(tmp_path / "weather_sched.db")
    app = main.create_app(Settings(db_path=db_path, mode="play", csrf_required=0, seed_demo=0))
    admin = _register_and_login_admin(app, db_path)

    # 1. Capabilities endpoint for multi-station / multi-variable
    cap = admin.get(
        "/api/admin/v2/weather/capabilities",
        params={"station_key": "musanze", "variable_key": "tmax", "preset": "next_7_days"},
    )
    assert cap.status_code == 200, cap.text
    cap_body = cap.json()
    assert cap_body["series_code"] == "RWA.WEATHER.MUSANZE.TMAX.C"
    assert cap_body["resolved_window"]["forecast_available"] is True
    assert len(cap_body["stations"]) >= 5
    assert len(cap_body["variables"]) >= 4

    # 2. >16 day month/range resolves as scheduled_outlook (forecast_available=False)
    today = open_meteo.today_kigali()
    future_date = today + dt.timedelta(days=25)
    cap_far = admin.get(
        "/api/admin/v2/weather/capabilities",
        params={"station_key": "kigali", "variable_key": "rain", "preset": "date", "date": future_date.isoformat()},
    )
    assert cap_far.status_code == 200, cap_far.text
    assert cap_far.json()["resolved_window"]["forecast_available"] is False
    assert cap_far.json()["resolved_window"]["window_kind"] == "scheduled_outlook"

    # 3. Historical window cannot be opened live
    past_date = today - dt.timedelta(days=10)
    bad_hist = admin.post(
        "/api/admin/v2/weather/schedule",
        json={
            "station_key": "kigali",
            "variable_key": "rain",
            "preset": "date",
            "date": past_date.isoformat(),
            "structure": "thresholds",
            "thresholds": [5.0],
            "initial_status": "open",
        },
    )
    assert bad_hist.status_code == 400
    assert "Historical" in bad_hist.text

    # 4. Schedule mutually-exclusive rainfall buckets (tomorrow)
    sched = admin.post(
        "/api/admin/v2/weather/schedule",
        json={
            "station_key": "kigali",
            "variable_key": "rain",
            "preset": "tomorrow",
            "structure": "buckets",
            "bucket_edges": [5.0, 20.0],
            "initial_status": "open",
        },
    )
    assert sched.status_code == 200, sched.text
    s_body = sched.json()
    assert len(s_body["created"]) == 3
    assert s_body["skipped"] == []

    # 5. Duplicate prevention on identical schedule call
    sched_dup = admin.post(
        "/api/admin/v2/weather/schedule",
        json={
            "station_key": "kigali",
            "variable_key": "rain",
            "preset": "tomorrow",
            "structure": "buckets",
            "bucket_edges": [5.0, 20.0],
            "initial_status": "draft",
        },
    )
    assert sched_dup.status_code == 200, sched_dup.text
    assert len(sched_dup.json()["created"]) == 0
    assert len(sched_dup.json()["skipped"]) == 3

    # 6. Verify bucket settlement matches exactly ONE bucket across all boundaries
    con = db.connect(db_path)
    market_ids = [int(m["id"]) for m in s_body["created"]]
    for observed_val, expected_outcomes in [
        ("4.9", ["NO", "YES", "NO"]),  #Wait: sorted order may be <5, 5-20, >=20; check by comparison
    ]:
        pass
    links = [
        con.execute(
            "SELECT market_id, comparison, threshold_value, upper_threshold_value FROM market_links WHERE market_id=?",
            (mid,),
        ).fetchone()
        for mid in market_ids
    ]
    for sample_val in (0.0, 5.0, 12.4, 20.0, 35.0):
        wins = [
            str(
                crosscheck.evaluate_numeric_rule(
                    Decimal(str(sample_val)),
                    lk["comparison"],
                    lk["threshold_value"],
                    lk["upper_threshold_value"],
                )
            ).lower()
            for lk in links
        ]
        assert wins.count("yes") == 1, f"Expected exactly 1 winning bucket for {sample_val}, got {wins}"
    con.close()


def test_economics_scheduler_mpc_buckets_and_timestamp_guardrails(tmp_path: Path):
    db_path = str(tmp_path / "econ_sched.db")
    app = main.create_app(Settings(db_path=db_path, mode="play", csrf_required=0, seed_demo=0))
    admin = _register_and_login_admin(app, db_path)

    # 1. Capabilities endpoint returns indicators + separated schedule
    cap = admin.get(
        "/api/admin/v2/economics/capabilities",
        params={"indicator_key": "nisr_cpi_yoy", "period": "2027-02"},
    )
    assert cap.status_code == 200, cap.text
    c_body = cap.json()
    sched = c_body["resolved_schedule"]
    assert sched["closes_at"] < sched["expected_publication_at"] < sched["latest_determination_at"]

    # 2. Reject closes_at >= expected_publication_at
    bad_ts = admin.post(
        "/api/admin/v2/economics/schedule",
        json={
            "indicator_key": "nisr_cpi_yoy",
            "period": "2027-03",
            "structure": "buckets",
            "bucket_edges": [5.0, 6.5],
            "closes_at": time.time() + 86400 * 60,
            "expected_publication_at": time.time() + 86400 * 30,
        },
    )
    assert bad_ts.status_code == 400

    # 3. Schedule CPI buckets (<5%, 5% - 6.5%, >=6.5%)
    cpi = admin.post(
        "/api/admin/v2/economics/schedule",
        json={
            "indicator_key": "nisr_cpi_yoy",
            "period": "2027-02",
            "structure": "buckets",
            "bucket_edges": [5.0, 6.5],
            "initial_status": "open",
        },
    )
    assert cpi.status_code == 200, cpi.text
    assert len(cpi.json()["created"]) == 3

    # Duplicate CPI prevention
    cpi_dup = admin.post(
        "/api/admin/v2/economics/schedule",
        json={
            "indicator_key": "nisr_cpi_yoy",
            "period": "2027-02",
            "structure": "buckets",
            "bucket_edges": [5.0, 6.5],
        },
    )
    assert cpi_dup.status_code == 200
    assert len(cpi_dup.json()["created"]) == 0
    assert len(cpi_dup.json()["skipped"]) == 3

    # 4. BNR MPC 3-way decision (Cut / Hold / Hike)
    mpc = admin.post(
        "/api/admin/v2/economics/schedule",
        json={
            "indicator_key": "bnr_cbr",
            "period": "2027-05-15",
            "structure": "mpc_decision",
            "baseline_rate": 6.5,
            "initial_status": "open",
        },
    )
    assert mpc.status_code == 200, mpc.text
    mpc_created = mpc.json()["created"]
    assert len(mpc_created) == 3
    keys = {m["outcome_key"] for m in mpc_created}
    assert keys == {"cut", "hold", "hike"}


def test_atomic_multi_outcome_event_creation_endpoint(tmp_path: Path):
    db_path = str(tmp_path / "multi_builder.db")
    app = main.create_app(Settings(db_path=db_path, mode="play", csrf_required=0, seed_demo=0))
    admin = _register_and_login_admin(app, db_path)

    now = time.time()
    payload = {
        "category": "Tech & business",
        "event_title_en": "Rwanda AI Strategy Milestone 2027",
        "event_title_rw": "Icyerekezo cya AI mu Rwanda 2027",
        "event_title_fr": "Stratégie IA du Rwanda 2027",
        "event_description_en": "Which official milestone happens first in Kigali?",
        "mutually_exclusive": True,
        "source": "MINICT Official Gazette",
        "open_at": now - 60,
        "closes_at": now + 30 * 86400,
        "expected_publication_at": now + 31 * 86400,
        "latest_determination_at": now + 35 * 86400,
        "initial_status": "open",
        "outcomes": [
            {
                "short_label_en": "National Cloud Live",
                "short_label_rw": "National Cloud yatangiye",
                "short_label_fr": "Cloud national actif",
                "title_en": "National Cloud Live before July 2027",
                "rules_en": "Resolves YES if MINICT announces National Cloud production launch before July 1, 2027.",
                "outcome_key": "cloud_live",
            },
            {
                "short_label_en": "AI Sandbox Bill Signed",
                "short_label_rw": "Itegeko ryatowe",
                "short_label_fr": "Loi Sandbox signée",
                "title_en": "AI Sandbox Bill Signed into Law before July 2027",
                "rules_en": "Resolves YES if the AI Sandbox Act is published in the Official Gazette before July 1, 2027.",
                "outcome_key": "sandbox_bill",
            },
        ],
    }
    res = admin.post("/api/admin/v2/events/create-with-markets", json=payload)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["event_id"] > 0
    assert len(body["created"]) == 2
    assert all(m["status"] == "open" for m in body["created"])
    assert [m["short_label"] for m in body["created"]] == [
        "National Cloud Live",
        "AI Sandbox Bill Signed",
    ]

    # /api/events/{event_id} requires sign-in and exposes both localized outcomes under one event
    anon = TestClient(app)
    assert anon.get(f"/api/events/{body['event_id']}").status_code == 401
    viewer = TestClient(app)
    assert viewer.post("/api/register", json={"phone": "0781000202", "name": "Viewer", "password": "password1", "adult": True}).status_code == 200
    pub = viewer.get(f"/api/events/{body['event_id']}")
    assert pub.status_code == 200
    p_body = pub.json()
    assert p_body["title_en"] == "Rwanda AI Strategy Milestone 2027"
    assert len(p_body["markets"]) == 2
    assert p_body["markets"][0]["short_label_rw"] == "National Cloud yatangiye"


def test_multi_outcome_event_duplicate_and_idempotency_guards(tmp_path: Path):
    db_path = str(tmp_path / "multi_dup.db")
    app = main.create_app(Settings(db_path=db_path, mode="play", csrf_required=0, seed_demo=0))
    admin = _register_and_login_admin(app, db_path)

    now = time.time()
    payload = {
        "category": "Economy",
        "event_title_en": "Kigali Transport Reform 2027",
        "mutually_exclusive": True,
        "source": "MININFRA Official Notice",
        "open_at": now - 60,
        "closes_at": now + 20 * 86400,
        "initial_status": "draft",
        "idempotency_key": "idem-kigali-transport-001",
        "outcomes": [
            {
                "short_label_en": "Phase 1 Complete",
                "title_en": "Phase 1 Bus Lanes Complete in 2027",
                "rules_en": "Resolves YES if MININFRA announces Phase 1 completion in 2027.",
            },
            {
                "short_label_en": "Delayed to 2028",
                "title_en": "Phase 1 Bus Lanes Delayed to 2028",
                "rules_en": "Resolves YES if MININFRA announces delay past Dec 31, 2027.",
            },
        ],
    }

    first = admin.post("/api/admin/v2/events/create-with-markets", json=payload)
    assert first.status_code == 200, first.text
    event_id = int(first.json()["event_id"])

    # 1. Exact idempotency_key replay -> 409
    replay = admin.post("/api/admin/v2/events/create-with-markets", json=payload)
    assert replay.status_code == 409, replay.text

    # 2. Different idempotency_key but duplicate active event title/category/close window -> 409
    natural_dup = dict(payload, idempotency_key="idem-kigali-transport-002")
    dup_resp = admin.post("/api/admin/v2/events/create-with-markets", json=natural_dup)
    assert dup_resp.status_code == 409, dup_resp.text

    # 3. Attaching duplicate outcome label/title inside same event -> 409
    attach_dup = {
        "event_id": event_id,
        "category": "Economy",
        "source": "MININFRA Official Notice",
        "open_at": now - 60,
        "closes_at": now + 20 * 86400,
        "initial_status": "draft",
        "outcomes": [
            {
                "short_label_en": "phase 1 complete",
                "title_en": "Different phrasing for Phase 1 lane launch",
                "rules_en": "Resolves YES if MININFRA confirms Phase 1 completion in 2027.",
            },
        ],
    }
    attach_resp = admin.post("/api/admin/v2/events/create-with-markets", json=attach_dup)
    assert attach_resp.status_code == 409, attach_resp.text


def test_binary_market_duplicate_guard(tmp_path: Path):
    db_path = str(tmp_path / "binary_dup.db")
    app = main.create_app(Settings(db_path=db_path, mode="play", csrf_required=0, seed_demo=0))
    admin = _register_and_login_admin(app, db_path)

    now = time.time()
    body = {
        "category": "Economy",
        "title": "Will Rwanda GDP growth exceed 7% in Q4 2026?",
        "title_en": "Will Rwanda GDP growth exceed 7% in Q4 2026?",
        "rules": "Resolves YES if NISR reports Q4 2026 real GDP YoY growth strictly above 7.0%.",
        "rules_en": "Resolves YES if NISR reports Q4 2026 real GDP YoY growth strictly above 7.0%.",
        "source": "NISR National Accounts",
        "opens_at": now - 60,
        "closes_at": now + 30 * 86400,
        "latest_determination_at": now + 60 * 86400,
        "delay_policy": "Follow published market rules.",
        "revision_policy": "Use first official publication.",
        "cancellation_policy": "Void if cancelled.",
    }
    first = admin.post("/api/admin/markets", json=body)
    assert first.status_code == 200, first.text

    # Same category, title, source, and close window -> 409
    dup = admin.post("/api/admin/markets", json=body)
    assert dup.status_code == 409, dup.text

    # Duplicate title inside an explicit event_id -> 409
    ev = admin.post(
        "/api/admin/v2/events/create-with-markets",
        json={
            "category": "Economy",
            "event_title_en": "NISR Q4 2026 GDP Release",
            "source": "NISR National Accounts",
            "open_at": now - 60,
            "closes_at": now + 30 * 86400,
            "initial_status": "draft",
            "outcomes": [
                {
                    "short_label_en": "Above 7%",
                    "title_en": "GDP above 7.0% YoY",
                    "rules_en": "Resolves YES if NISR reports Q4 2026 real GDP growth above 7.0%.",
                },
                {
                    "short_label_en": "Below 7%",
                    "title_en": "GDP at or below 7.0% YoY",
                    "rules_en": "Resolves YES if NISR reports Q4 2026 real GDP growth at or below 7.0%.",
                },
            ],
        },
    )
    assert ev.status_code == 200, ev.text
    ev_id = int(ev.json()["event_id"])

    dup_in_event = dict(body, event_id=ev_id, title="GDP above 7.0% YoY", title_en="GDP above 7.0% YoY")
    dup_ev_resp = admin.post("/api/admin/markets", json=dup_in_event)
    assert dup_ev_resp.status_code == 409, dup_ev_resp.text

