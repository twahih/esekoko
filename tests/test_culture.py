"""End-to-end backend tests for Culture market category, culture_feed adapter, trading, and resolution."""
from __future__ import annotations

import json
from pathlib import Path
import time

from fastapi.testclient import TestClient
import pytest

from app import db, main
from app.config import Settings
from app.sources import culture


def _make_app(tmp_path: Path):
    db_path = str(tmp_path / "culture_test.db")
    settings = Settings(db_path=db_path, mode="play", csrf_required=0, seed_demo=1)
    return main.create_app(settings), db_path


def _register_user(app, phone: str, name: str = "Trader", password: str = "password1") -> TestClient:
    c = TestClient(app)
    r = c.post(
        "/api/register",
        json={"phone": phone, "name": name, "password": password, "adult": True},
    )
    assert r.status_code == 200, r.text
    return c


def _admin_client(app, db_path: str, phone: str, role: str = "owner") -> TestClient:
    c = _register_user(app, phone, name=f"Admin {phone[-3:]}")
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


def test_culture_adapter_ssrf_and_payload_validation():
    # Reject non-HTTPS and non-allowlisted hosts
    with pytest.raises(culture.CultureSourceError):
        culture.validate_culture_url("http://data.esekoko.rw/feed.json")
    with pytest.raises(culture.CultureSourceError):
        culture.validate_culture_url("https://evil.example.com/feed.json")
    assert (
        culture.validate_culture_url("https://data.esekoko.rw/culture/music.json")
        == "https://data.esekoko.rw/culture/music.json"
    )

    # Reject invalid JSON and unsupported series
    with pytest.raises(culture.CultureSourceError):
        culture.parse_culture_json(b"not-json")
    with pytest.raises(culture.CultureSourceError):
        culture.normalize_series_code("GLOBAL.UNKNOWN.SERIES")

    # Parse valid manual JSON snapshot
    parsed = culture.parse_culture_json(
        json.dumps({"value": 15.2, "title": "Artist daily views", "source_url": "https://charts.youtube.com/"}).encode("utf-8")
    )
    assert parsed["value"] == "15.2"
    assert parsed["is_test_data"] is False

    # Checklist enforcement
    with pytest.raises(culture.CultureSourceError):
        culture.validate_culture_checklist({"official_source_confirmed": True})
    checked = culture.validate_culture_checklist(
        {
            "official_source_confirmed": True,
            "measurement_window_verified": True,
            "methodology_and_region_confirmed": True,
        }
    )
    assert all(checked.values())


def test_culture_seed_markets_and_full_lifecycle(tmp_path: Path):
    app, db_path = _make_app(tmp_path)
    admin1 = _admin_client(app, db_path, "0781000401", role="owner")
    admin2 = _admin_client(app, db_path, "0781000402", role="owner")
    trader_yes = _register_user(app, "0781000403", name="Culture Yes")
    trader_no = _register_user(app, "0781000404", name="Culture No")

    # 1. Seeded Culture markets appear on public /api/markets with metadata
    pub = trader_yes.get("/api/markets")
    assert pub.status_code == 200, pub.text
    body = pub.json()
    markets = body if isinstance(body, list) else body.get("markets", [])
    culture_markets = [m for m in markets if m.get("category") == "Culture"]
    assert len(culture_markets) >= 10
    assert any(m.get("metadata", {}).get("subtopic") == "rotten-tomatoes" for m in culture_markets)
    assert any(m.get("metadata", {}).get("subtopic") == "movie-charts" for m in culture_markets)
    assert any(m.get("series_code") == "GLOBAL.CULTURE.AWARDS" for m in culture_markets)

    # 2. Dry-run and live test snapshot ingestion via /api/admin/sources/culture/run
    dry = admin1.post(
        "/api/admin/sources/culture/run",
        json={
            "series_code": "GLOBAL.CULTURE.MUSIC_VIEWS",
            "period": "2026-12",
            "use_test_snapshot": True,
            "test_value": 15.8,
            "dry_run": True,
        },
    )
    assert dry.status_code == 200, dry.text
    assert dry.json()["dry_run"] is True
    assert dry.json()["is_test_data"] is True

    live = admin1.post(
        "/api/admin/sources/culture/run",
        json={
            "series_code": "GLOBAL.CULTURE.MUSIC_VIEWS",
            "period": "2026-12",
            "use_test_snapshot": True,
            "test_value": 15.8,
            "subject": "Kigali Test Artist",
            "dry_run": False,
        },
    )
    assert live.status_code == 200, live.text
    obs_payload = live.json()
    obs_id = obs_payload["observation"]["id"] if "observation" in obs_payload else obs_payload["observation_id"]
    assert obs_id > 0

    # 3. Create linked Culture market from observation
    closes_at = int(time.time()) + 86400 * 30
    create_res = admin1.post(
        f"/api/admin/v2/observations/{obs_id}/create-market",
        json={
            "category": "Culture",
            "thresholds": [14.0],
            "comparison": ">=",
            "closes_at": closes_at,
            "title_override": "Will Kigali Test Artist exceed 14M daily YouTube views?",
            "publish": True,
        },
    )
    assert create_res.status_code == 200, create_res.text
    created = create_res.json()
    market_list = created.get("created") or created.get("markets") or []
    market_id = int(market_list[0]["id"] if market_list else created["market_id"])
    # Open the newly drafted market for trading via admin lifecycle
    con = db.connect(db_path)
    con.execute("UPDATE markets SET status='open' WHERE id=?", (market_id,))
    con.commit()
    con.close()

    # 4. Fund traders & trade YES/NO contracts on the new Culture market
    assert trader_yes.post("/api/deposit", json={"amount": 5000, "method": "momo"}).status_code == 200
    assert trader_no.post("/api/deposit", json={"amount": 5000, "method": "momo"}).status_code == 200

    yes_order = trader_yes.post(
        "/api/orders",
        json={"market_id": market_id, "side": "yes", "price": 60, "qty": 10},
    )
    assert yes_order.status_code == 200, yes_order.text
    no_order = trader_no.post(
        "/api/orders",
        json={"market_id": market_id, "side": "no", "price": 40, "qty": 10},
    )
    assert no_order.status_code == 200, no_order.text
    assert no_order.json()["filled"] == 10

    me_yes = trader_yes.get("/api/me").json()
    pos_list = me_yes.get("positions", [])
    if isinstance(pos_list, dict):
        pos_yes = pos_list.get(str(market_id), {}).get("yes", 0)
    else:
        pos_yes = next((p.get("yes", 0) for p in pos_list if int(p.get("market_id", 0)) == market_id), 0)
    assert pos_yes == 10

    # 5. Close market, reject promotion without Culture checklist, then promote + 2-admin approve & settle
    con = db.connect(db_path)
    con.execute("UPDATE markets SET status='closed' WHERE id=?", (market_id,))
    con.commit()
    con.close()

    bad_prop = admin1.post(
        f"/api/admin/observations/{obs_id}/promote",
        json={
            "market_id": market_id,
            "evidence_copy": "Incomplete checklist test",
            "checklist": {"official_source_confirmed": True},
        },
    )
    assert bad_prop.status_code in (400, 422), bad_prop.text

    good_prop = admin1.post(
        f"/api/admin/observations/{obs_id}/promote",
        json={
            "market_id": market_id,
            "evidence_copy": "Test snapshot confirmed value 15.8 >= 14.0",
            "checklist": {
                "official_source_confirmed": True,
                "measurement_window_verified": True,
                "methodology_and_region_confirmed": True,
            },
        },
    )
    assert good_prop.status_code == 200, good_prop.text
    det_id = good_prop.json()["id"]

    # Second admin approves (auto-settles when approved in play mode)
    approve = admin2.post(f"/api/admin/markets/{market_id}/determinations/{det_id}/approve", json={})
    assert approve.status_code == 200, approve.text

    con = db.connect(db_path)
    status = con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()["status"]
    con.close()
    assert status in ("determined", "settled")
