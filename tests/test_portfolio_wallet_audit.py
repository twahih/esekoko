"""Regression tests for Portfolio valuation separation and Wallet /api/me snapshots."""
import time

import pytest
from fastapi.testclient import TestClient

from app import db, main
from app.config import Settings


@pytest.fixture
def env(tmp_path):
    db_path = str(tmp_path / "portfolio_wallet_audit.db")
    app = main.create_app(Settings(db_path=db_path, mode="play", csrf_required=0))
    return app, db_path


def _register(app, phone, name):
    client = TestClient(app)
    res = client.post(
        "/api/register",
        json={"phone": phone, "name": name, "password": "password1", "adult": True},
    )
    assert res.status_code == 200, res.text
    return client


def _insert_open_market(db_path):
    con = db.connect(db_path)
    now = time.time()
    con.execute(
        "INSERT INTO markets (category, title, title_en, title_rw, title_fr, "
        "rules, rules_en, rules_rw, rules_fr, source, closes_at, status, created, "
        "open_at, expected_publication_at, latest_determination_at) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (
            "Economy",
            "Will BNR hold rates steady?",
            "Will BNR hold rates steady?",
            "BNR izagumana inyungu?",
            "La BNR maintiendra-t-elle le taux?",
            "YES if held steady.",
            "YES if held steady.",
            "YEGO niba bidahindutse.",
            "OUI si maintenu.",
            "BNR",
            now + 7200,
            "open",
            now - 600,
            now - 600,
            now + 10800,
            now + 86400,
        ),
    )
    mid = con.execute("SELECT last_insert_rowid()").fetchone()[0]
    con.commit()
    con.close()
    return mid


def test_api_me_reports_deposited_today_excluding_failed_and_preserves_rails(env):
    app, db_path = env
    client = _register(app, "250780111222", "Wallet User")
    now = time.time()

    con = db.connect(db_path)
    uid = con.execute("SELECT id FROM users WHERE phone = ?", ("250780111222",)).fetchone()[0]
    # Insert 3 deposits: 10000 success (today), 5000 pending (today), 40000 failed (today),
    # 25000 success (2 days ago), and 1 Airtel withdrawal today.
    con.execute(
        "INSERT INTO payments (user_id, direction, amount, reference, rail, account_hint, status, created) "
        "VALUES (?,?,?,?,?,?,?,?)",
        (uid, "deposit", 10_000, "ref-1", "momo", "250780111222", "success", now - 1800),
    )
    con.execute(
        "INSERT INTO payments (user_id, direction, amount, reference, rail, account_hint, status, created) "
        "VALUES (?,?,?,?,?,?,?,?)",
        (uid, "deposit", 5_000, "ref-2", "bank", "BK · ••1234", "pending", now - 900),
    )
    con.execute(
        "INSERT INTO payments (user_id, direction, amount, reference, rail, account_hint, status, created) "
        "VALUES (?,?,?,?,?,?,?,?)",
        (uid, "deposit", 40_000, "ref-3", "card", "•••• 4242", "failed", now - 600),
    )
    con.execute(
        "INSERT INTO payments (user_id, direction, amount, reference, rail, account_hint, status, created) "
        "VALUES (?,?,?,?,?,?,?,?)",
        (uid, "deposit", 25_000, "ref-old", "momo", "250780111222", "success", now - 172_800),
    )
    con.execute(
        "INSERT INTO payments (user_id, direction, amount, reference, rail, account_hint, status, created) "
        "VALUES (?,?,?,?,?,?,?,?)",
        (uid, "withdrawal", 3_000, "ref-w1", "airtel", "250730111222", "success", now - 300),
    )
    con.commit()
    con.close()

    res = client.get("/api/me")
    assert res.status_code == 200
    data = res.json()
    assert data["deposited_today"] == 15_000
    assert len(data["payments"]) >= 4
    rails = {p["rail"] for p in data["payments"]}
    assert {"momo", "bank", "card", "airtel"}.issubset(rails)
    for p in data["payments"]:
        assert "account_hint" in p
        assert "created" in p


def test_api_portfolio_exposes_marked_value_distinct_from_equity(env):
    app, db_path = env
    mid = _insert_open_market(db_path)

    seller = _register(app, "250780222333", "Seller")
    buyer = _register(app, "250780222444", "Buyer")

    # Seller posts NO @ 40 (matches YES @ 60), Buyer fills 5 YES @ 60 and leaves resting YES @ 35
    r1 = seller.post(
        "/api/orders",
        json={"market_id": mid, "side": "no", "price": 40, "qty": 5},
    )
    assert r1.status_code == 200, r1.text
    r2 = buyer.post(
        "/api/orders",
        json={"market_id": mid, "side": "yes", "price": 60, "qty": 5},
    )
    assert r2.status_code == 200, r2.text
    r3 = buyer.post(
        "/api/orders",
        json={"market_id": mid, "side": "yes", "price": 35, "qty": 4},
    )
    assert r3.status_code == 200, r3.text

    port_res = buyer.get("/api/portfolio")
    assert port_res.status_code == 200
    p = port_res.json()

    assert "marked_value" in p
    assert p["marked_value"] == 5 * 60
    assert p["equity"] == p["available"] + p["reserved"] + p["marked_value"]
    assert p["marked_value"] != p["equity"]
