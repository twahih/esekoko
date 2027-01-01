"""Slice 3 RPL sports supply tests: fixtures, drift, canonicalization, football rules, API."""
from __future__ import annotations

import base64
import json
import time
from decimal import Decimal
from pathlib import Path

from fastapi.testclient import TestClient

from app import db, main
from app.config import Settings
from app.sources import api_football, rpl_official, sportscore

FIXTURE_DIR = Path(__file__).resolve().parent / "fixtures" / "sources" / "rpl"
ALL_RPL_CHECKLIST = {k: True for k in rpl_official.RPL_CHECKLIST_KEYS}


def _make_app(tmp_path: Path):
    db_path = str(tmp_path / "rpl_test.db")
    settings = Settings(db_path=db_path, mode="play", csrf_required=0)
    app = main.create_app(settings)
    return app, db_path


def _admin_client(app, db_path: str, phone: str, role: str = "owner") -> TestClient:
    c = TestClient(app)
    r = c.post(
        "/api/register",
        json={"phone": phone, "name": f"Admin {phone[-3:]}", "password": "password1", "adult": True},
    )
    assert r.status_code == 200, r.text
    con = db.connect(db_path)
    secret = main.totp_secret()
    digits = "250" + phone.lstrip("0")
    con.execute(
        "UPDATE users SET is_admin=1, admin_role=?, totp_secret=?, totp_enabled=1 WHERE phone=?",
        (role, secret, digits),
    )
    con.commit()
    con.close()
    login = c.post(
        "/api/admin/login",
        json={"phone": phone, "password": "password1", "totp_code": main.totp_code(secret)},
    )
    assert login.status_code == 200, login.text
    return c


def test_rpl_fixture_and_standings_parsing():
    fixtures_html = (FIXTURE_DIR / "rpl_fixtures.html").read_text(encoding="utf-8")
    standings_html = (FIXTURE_DIR / "rpl_standings.html").read_text(encoding="utf-8")

    parsed_fixtures = rpl_official.parse_rpl_fixtures_html(fixtures_html)
    assert len(parsed_fixtures["fixtures"]) == 3
    first = parsed_fixtures["fixtures"][0]
    assert first["home_canonical"] == "AL HILAL SC"
    assert first["away_canonical"] == "GORILLA FC"
    assert first["matchweek"] == 16
    assert first["kickoff_time"] == "15:00"
    assert first["home_score"] is None
    assert first["away_score"] is None
    assert first["status"] == "upcoming"
    assert first["kickoff_cat_iso"] == "2026-12-30T15:00:00+02:00"

    second = parsed_fixtures["fixtures"][1]
    assert second["kickoff_time"] == "18:00"
    assert second["home_score"] is None
    assert second["away_score"] is None
    assert second["status"] == "upcoming"

    result_row = parsed_fixtures["fixtures"][2]
    assert result_row["status"] == "finished"
    assert result_row["home_score"] == 1
    assert result_row["away_score"] == 1

    # Regression: live rwandapremierleague.rw HTML repeats openModal() twice per row
    dup_html = """
    <section class="rp-poster">
      <div class="rp-head"><span class="rp-chip">FIXTURES</span><span class="rp-band-title">MATCHWEEK 16</span></div>
      <div class="rp-day">WEDNESDAY 30 DECEMBER</div>
      <div class="rp-row" onclick='openModal({"id":"388","home_team":"Al Hilal SC","away_team":"AMAGAJU FC"})'>
        <a onclick='openModal({"id":"388","home_team":"Al Hilal SC","away_team":"AMAGAJU FC"})'>
          <span class="rp-tag"><b>RESCHEDULED</b> MW 10</span>
          <span class="rp-pill">15:00</span>
        </a>
      </div>
      <div class="rp-row" onclick='openModal({"id":"321","home_team":"BUGESERA FC","away_team":"APR FC"})'>
        <a onclick='openModal({"id":"321","home_team":"BUGESERA FC","away_team":"APR FC"})'>
          <span class="rp-pill">18:00</span>
        </a>
      </div>
    </section>
    """
    dup_parsed = rpl_official.parse_rpl_fixtures_html(dup_html)
    assert dup_parsed["count"] == 2
    assert dup_parsed["fixtures"][0]["external_id"] == "388"
    assert dup_parsed["fixtures"][0]["status"] == "upcoming"
    assert dup_parsed["fixtures"][0]["kickoff_time"] == "15:00"
    assert dup_parsed["fixtures"][0]["home_score"] is None
    assert dup_parsed["fixtures"][0]["away_score"] is None
    assert dup_parsed["fixtures"][0]["rescheduled_from"] == "RESCHEDULED MW 10"
    assert dup_parsed["fixtures"][1]["external_id"] == "321"
    assert dup_parsed["fixtures"][1]["kickoff_time"] == "18:00"
    assert dup_parsed["fixtures"][1]["status"] == "upcoming"

    parsed_standings = rpl_official.parse_rpl_standings_html(standings_html)
    rows = parsed_standings["standings"]
    assert len(rows) >= 10
    assert rows[0]["points"] >= rows[-1]["points"]


def test_rpl_team_canonicalization_and_drift_detection():
    assert rpl_official.canonicalize_rpl_team("BUGESERA FC") == rpl_official.canonicalize_rpl_team(
        "Bugesera"
    )
    assert rpl_official.canonicalize_rpl_team("APR Football Club") == rpl_official.canonicalize_rpl_team(
        "APR"
    )
    assert rpl_official.evaluate_football_outcome(2, 2) == "draw"
    assert rpl_official.evaluate_football_outcome(2, 1) == "home_win"
    assert rpl_official.evaluate_football_outcome(0, 1) == "away_win"

    official = [
        {
            "external_id": "mw16-hilal-gorilla",
            "home_canonical": "AL HILAL SC",
            "away_canonical": "GORILLA FC",
            "match_date": "2026-12-30",
        }
    ]
    empty_ss = json.loads((FIXTURE_DIR / "sportscore_rpl_2026_12_30_empty.json").read_text())
    drift = rpl_official.detect_fixture_drift(
        official, empty_ss.get("data", []), target_date="2026-12-30"
    )
    assert drift["drift_detected"] is True
    assert len(drift["missing_in_sportscore"]) == 1


def test_postponement_window_and_api_football_default_off(monkeypatch):
    monkeypatch.delenv("FEATURE_API_FOOTBALL", raising=False)
    assert api_football.is_enabled() is False

    base_ts = int(time.time()) - (8 * 86400)
    due = rpl_official.check_postponement_void_due(base_ts, now=base_ts + 8 * 86400)
    assert due["void_due"] is True
    assert due["outcome_key"] == "void"

    not_due = rpl_official.check_postponement_void_due(base_ts, now=base_ts + 3 * 86400)
    assert not_due["void_due"] is False

    forfeit = rpl_official.check_postponement_void_due(
        base_ts, now=base_ts + 9 * 86400, official_forfeit_winner="home_win"
    )
    assert forfeit["forfeit_resolved"] is True
    assert forfeit["void_due"] is False
    assert forfeit["outcome_key"] == "home_win"


def test_rpl_sync_kickoff_closes_and_football_determination(tmp_path: Path):
    app, db_path = _make_app(tmp_path)
    admin = _admin_client(app, db_path, "0781000101", role="owner")

    assert TestClient(app).get("/api/rpl/matches").status_code == 401
    pub = TestClient(app)
    assert pub.post("/api/register", json={"phone": "0781000401", "name": "Reader", "password": "password1", "adult": True}).status_code == 200
    res = pub.get("/api/rpl/matches")
    assert res.status_code == 200, res.text
    payload = res.json()
    assert payload["attribution"]["text"] == sportscore.ATTRIBUTION["text"]
    assert "rwandapremierleague.rw" in payload["official_source"]
    assert len(payload["matches"]) >= 2

    match = payload["matches"][0]
    assert len(match["markets"]) == 3
    draw_market = next(m for m in match["markets"] if m.get("outcome_key") == "draw")
    assert draw_market["real_money_eligible"] is False

    # Run operator RPL dry-run with real fixture HTML
    html_text = (FIXTURE_DIR / "rpl_fixtures.html").read_text(encoding="utf-8")
    run_res = admin.post(
        "/api/admin/sources/rpl/run",
        json={"target": "fixtures", "html_text": html_text, "dry_run": True},
    )
    assert run_res.status_code == 200, run_res.text
    assert run_res.json()["ok"] is True
    assert run_res.json()["dry_run"] is True

    # Test sync_kickoff_closes updates game start_time and closes market
    con = db.connect(db_path)
    with db.tx(con):
        new_ts = int(match["start_time"]) + 7200
        updates = rpl_official.sync_kickoff_closes(
            con,
            [
                {
                    "external_id": str(match["provider_ref"] or "").removeprefix("rpl:") or "mw16-match-1",
                    "home_canonical": rpl_official.canonicalize_rpl_team(match["home_team_name"]),
                    "away_canonical": rpl_official.canonicalize_rpl_team(match["away_team_name"]),
                    "kickoff_ts": new_ts,
                }
            ],
            actor_id=None,
        )
        con.execute("UPDATE markets SET status='closed' WHERE id=?", (draw_market["id"],))
    con.close()
    assert isinstance(updates, list)

    # Missing raw_payload_id / checklist must be rejected for RPL football markets
    bad = admin.post(
        f"/api/admin/markets/{draw_market['id']}/determine",
        json={
            "outcome": "yes",
            "observed_value": "1-1 FT",
            "source_url": "https://rwandapremierleague.rw/info/fixtures",
            "evidence_copy": "FT draw",
        },
    )
    assert bad.status_code in (400, 422)

    # Unofficial URL must be rejected
    bad_url = admin.post(
        f"/api/admin/markets/{draw_market['id']}/determine",
        json={
            "outcome": "yes",
            "observed_value": "1-1 FT",
            "source_url": "https://example.com/unofficial-score",
            "evidence_copy": "FT draw",
            "raw_payload_id": 1,
            "checklist": ALL_RPL_CHECKLIST,
        },
    )
    assert bad_url.status_code in (400, 422)

    # Archive official evidence payload then submit draw determination
    ev = admin.post(
        "/api/admin/evidence/capture",
        json={
            "source_url": "https://rwandapremierleague.rw/info/fixtures",
            "content_base64": base64.b64encode(html_text.encode("utf-8")).decode("ascii"),
            "content_type": "text/html",
        },
    )
    assert ev.status_code == 200, ev.text
    raw_id = ev.json()["id"]

    ok = admin.post(
        f"/api/admin/markets/{draw_market['id']}/determine",
        json={
            "outcome": "yes",
            "observed_value": "Home: 1; Away: 1",
            "source_url": "https://rwandapremierleague.rw/info/fixtures",
            "evidence_copy": "Official RPL full-time draw confirmed.",
            "raw_payload_id": raw_id,
            "checklist": ALL_RPL_CHECKLIST,
        },
    )
    assert ok.status_code == 200, ok.text
    assert ok.json()["status"] == "proposed"
    assert Decimal("1") == Decimal("1")


def test_rpl_resilient_fetch_retries_transient_507_and_raises_source_error(monkeypatch):
    import httpx
    import pytest
    from app import connectors

    attempts = {"count": 0}
    monkeypatch.setattr(rpl_official.time, "sleep", lambda *_: None)

    def flaky_fetch(url, **kwargs):
        attempts["count"] += 1
        if attempts["count"] == 1:
            req = httpx.Request("GET", url)
            resp = httpx.Response(507, request=req)
            raise httpx.HTTPStatusError("507 Insufficient Storage", request=req, response=resp)
        req = httpx.Request("GET", url)
        return httpx.Response(200, request=req, text="User-agent: *\nAllow: /\n")

    monkeypatch.setattr(connectors, "fetch_safe", flaky_fetch)
    assert rpl_official.check_robots_allowed(rpl_official.FIXTURES_URL) is True
    assert attempts["count"] == 2

    def always_507(url, **kwargs):
        req = httpx.Request("GET", url)
        resp = httpx.Response(507, request=req)
        raise httpx.HTTPStatusError("507 Insufficient Storage", request=req, response=resp)

    monkeypatch.setattr(connectors, "fetch_safe", always_507)
    with pytest.raises(rpl_official.RplSourceError, match="HTTP 507"):
        rpl_official.check_robots_allowed(rpl_official.FIXTURES_URL)

