"""Failing regression tests for Esekoko ticket, activity, rules, and market maker clarity."""
import time
import pytest
from fastapi.testclient import TestClient

from app import db, engine, main as m, market_copy
from app.config import Settings


def _make_app(tmp_path):
    db_path = str(tmp_path / "clarity_reg.db")
    s = Settings(mode="play", db_path=db_path, csrf_required=0, dispute_window_seconds=60)
    return m.create_app(s), db_path, s


def _register(client, name, phone, password="Password123!"):
    r = client.post("/api/register", json={
        "name": name, "phone": phone, "password": password, "adult": True,
    })
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['session_token']}"}


def _enable_admin(client, con, phone="0789000011"):
    _register(client, "Admin Reg", phone)
    norm = "250" + phone[1:] if phone.startswith("0") else phone
    sec = m.totp_secret()
    con.execute(
        "UPDATE users SET is_admin=1, admin_role='super_admin', totp_secret=?, totp_enabled=1 WHERE phone=?",
        (sec, norm),
    )
    con.commit()
    r = client.post("/api/admin/login", json={
        "phone": norm, "password": "Password123!", "totp_code": m.totp_code(sec),
    })
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['session_token']}"}


def test_rpl_rules_include_postponement_void_template_in_all_three_languages():
    for outcome_key in ("home", "draw", "away"):
        copy = market_copy.rpl_market_copy(outcome_key, "APR FC", "Rayon Sports", "FERWAFA Official")
        assert "48 hours" in copy["rules_en"].lower() and "void" in copy["rules_en"].lower()
        assert "48 heures" in copy["rules_fr"].lower() and "void" in copy["rules_fr"].lower()
        assert "48" in copy["rules_rw"] and "void" in copy["rules_rw"].lower()


def test_activity_entries_name_market_outcome_and_cashout_pnl_in_all_languages(tmp_path):
    app, db_path, _ = _make_app(tmp_path)
    with TestClient(app) as client:
        con = db.connect(db_path)
        hdr_a = _register(client, "Alice", "0789000001")
        hdr_b = _register(client, "Bob", "0789000002")
        hdr_c = _register(client, "Charlie", "0789000003")

        future = time.time() + 7200
        mid = con.execute(
            "INSERT INTO markets (category,title,title_en,title_fr,title_rw,"
            "yes_label_en,yes_label_fr,yes_label_rw,no_label_en,no_label_fr,no_label_rw,"
            "rules,source,open_at,closes_at,status,created) "
            "VALUES ('Sports','Celtics vs Heat','Celtics vs Heat','Celtics contre Heat','Celtics na Heat',"
            "'Boston Celtics','Boston Celtics','Boston Celtics','Miami Heat','Miami Heat','Miami Heat',"
            "'Rules','NBA',?,?, 'open',?)",
            (time.time() - 60, future, time.time() - 120),
        ).lastrowid
        con.commit()

        assert client.post("/api/orders", json={"market_id": mid, "side": "no", "price": 40, "qty": 10}, headers=hdr_a).status_code == 200
        assert client.post("/api/orders", json={"market_id": mid, "side": "yes", "price": 60, "qty": 10}, headers=hdr_b).status_code == 200
        assert client.post("/api/orders", json={"market_id": mid, "side": "yes", "price": 58, "qty": 5}, headers=hdr_c).status_code == 200
        assert client.post("/api/positions/cashout", json={"market_id": mid, "side": "yes", "qty": 5}, headers=hdr_b).status_code == 200

        pf = client.get("/api/portfolio", headers=hdr_b).json()
        assert pf["counts"]["activity_total"] == len(pf["activity"])

        buy_item = next(a for a in pf["activity"] if a["kind"] == "buy")
        assert "Celtics vs Heat" in buy_item["text_en"]
        assert "Boston Celtics" in buy_item["text_en"]
        assert "Celtics contre Heat" in buy_item["text_fr"]
        assert "Celtics na Heat" in buy_item["text_rw"]

        co_item = next(a for a in pf["activity"] if a["kind"] == "cashout")
        assert "Celtics vs Heat" in co_item["text_en"]
        assert "Boston Celtics" in co_item["text_en"]
        assert "-20" in co_item["text_en"]
        assert "Celtics contre Heat" in co_item["text_fr"]
        assert "-20" in co_item["text_fr"]
        assert "Celtics na Heat" in co_item["text_rw"]
        assert "-20" in co_item["text_rw"]
        assert "matching opposite" not in co_item["text_en"].lower()
        con.close()


def test_liquidity_preview_returns_full_ui_contract_and_warns_when_cannot_quote_both_sides(tmp_path):
    app, db_path, _ = _make_app(tmp_path)
    with TestClient(app) as client:
        con = db.connect(db_path)
        hdr = _enable_admin(client, con)

        future = time.time() + 7200
        mid = con.execute(
            "INSERT INTO markets (category,title,title_en,title_fr,title_rw,rules,source,open_at,closes_at,status,created) "
            "VALUES ('Sports','Preview Contract Game','Preview Contract Game','Preview Contract Game','Preview Contract Game','Rules','NBA',?,?, 'open',?)",
            (time.time() - 60, future, time.time() - 120),
        ).lastrowid
        con.commit()

        # Normal preview: MUST include every field expected by Control Centre modals
        r = client.post(
            "/api/admin/v2/liquidity/preview",
            json={
                "market_id": mid,
                "fair_price": 50,
                "spread": 6,
                "size": 20,
                "inventory_cap": 200,
                "max_loss": 10000,
            },
            headers=hdr,
        )
        assert r.status_code == 200, r.text
        pv = r.json()
        for key in (
            "fair_price",
            "spread",
            "requested_size",
            "yes_bid",
            "no_bid",
            "ask_yes",
            "ask_no",
            "yes_qty",
            "no_qty",
            "yes_cost",
            "no_cost",
            "projected_yes_loss",
            "projected_no_loss",
            "remaining_headroom",
            "effective_budget",
            "warning",
        ):
            assert key in pv, f"Missing preview field: {key}"
        assert pv["yes_cost"] == pv["yes_qty"] * (pv["yes_bid"] + 1)
        assert pv["no_cost"] == pv["no_qty"] * (pv["no_bid"] + 1)
        assert pv["projected_yes_loss"] <= pv["remaining_headroom"]
        assert pv["projected_no_loss"] <= pv["remaining_headroom"]

        # Tiny budget that can only afford 1 side (48 RWF for 1 YES @ 47+1, < 96 RWF for both sides)
        r_tight = client.post(
            "/api/admin/v2/liquidity/preview",
            json={
                "market_id": mid,
                "fair_price": 50,
                "spread": 6,
                "size": 10,
                "inventory_cap": 200,
                "max_loss": 60,
            },
            headers=hdr,
        )
        assert r_tight.status_code == 200, r_tight.text
        pvt = r_tight.json()
        assert pvt["warning"] is not None
        assert "both sides" in pvt["warning"].lower()
        con.close()


def test_social_leaderboard_returns_200_and_computes_real_volume_rwf(tmp_path):
    app, db_path, _ = _make_app(tmp_path)
    with TestClient(app) as client:
        con = db.connect(db_path)
        hdr_a = _register(client, "Leader Alice", "0789000021")
        hdr_b = _register(client, "Leader Bob", "0789000022")

        future = time.time() + 7200
        mid = con.execute(
            "INSERT INTO markets (category,title,title_en,title_fr,title_rw,rules,source,open_at,closes_at,status,created) "
            "VALUES ('Sports','Leaderboard Game','Leaderboard Game','Leaderboard Game','Leaderboard Game','Rules','NBA',?,?, 'open',?)",
            (time.time() - 60, future, time.time() - 120),
        ).lastrowid
        con.commit()

        assert client.post("/api/orders", json={"market_id": mid, "side": "no", "price": 40, "qty": 10}, headers=hdr_a).status_code == 200
        assert client.post("/api/orders", json={"market_id": mid, "side": "yes", "price": 60, "qty": 10}, headers=hdr_b).status_code == 200
        assert client.post("/api/social/leaderboard/opt-in", json={"opt_in": True}, headers=hdr_a).status_code == 200
        assert client.post("/api/social/leaderboard/opt-in", json={"opt_in": True}, headers=hdr_b).status_code == 200

        lb = client.get("/api/social/leaderboard?sort=volume")
        assert lb.status_code == 200, lb.text
        items = {item["handle"]: item for item in lb.json()["items"]}
        assert items["Leader Bob"]["volume_rwf"] == 600
        assert items["Leader Alice"]["volume_rwf"] == 400
        con.close()


def test_markets_include_real_ordered_trade_history(tmp_path):
    app, db_path, _ = _make_app(tmp_path)
    with TestClient(app) as client:
        con = db.connect(db_path)
        hdr_a = _register(client, "Hist Alice", "0789000031")
        hdr_b = _register(client, "Hist Bob", "0789000032")

        future = time.time() + 7200
        mid = con.execute(
            "INSERT INTO markets (category,title,title_en,title_fr,title_rw,rules,source,open_at,closes_at,status,created) "
            "VALUES ('Economy','History Test Market','History Test Market','History Test Market','History Test Market','Rules','BNR',?,?, 'open',?)",
            (time.time() - 60, future, time.time() - 120),
        ).lastrowid
        con.commit()

        # Before trades: history is empty, last is None
        before = next(row for row in client.get("/api/markets").json() if row["id"] == mid)
        assert before["history"] == []
        assert before["last"] is None

        # Execute two trades at 45 and 62 YES
        assert client.post("/api/orders", json={"market_id": mid, "side": "no", "price": 55, "qty": 5}, headers=hdr_a).status_code == 200
        assert client.post("/api/orders", json={"market_id": mid, "side": "yes", "price": 45, "qty": 5}, headers=hdr_b).status_code == 200
        assert client.post("/api/orders", json={"market_id": mid, "side": "no", "price": 38, "qty": 5}, headers=hdr_a).status_code == 200
        assert client.post("/api/orders", json={"market_id": mid, "side": "yes", "price": 62, "qty": 5}, headers=hdr_b).status_code == 200

        after = next(row for row in client.get("/api/markets").json() if row["id"] == mid)
        assert [pt[1] for pt in after["history"]] == [45, 62]
        assert after["history"][0][0] <= after["history"][1][0]
        assert after["last"] == 62
        con.close()


