"""Comprehensive tests for eSokoko Exchange Trading Operations & Liquidity Overhaul."""
from __future__ import annotations

import time
from pathlib import Path

from fastapi.testclient import TestClient

from app import db, engine, liquidity, main
from app.config import Settings


def _setup_app(tmp_path: Path, name: str = "trading.db"):
    db_path = str(tmp_path / name)
    app = main.create_app(Settings(db_path=db_path, mode="play", csrf_required=0, seed_demo=0))
    return app, db_path


def _register_and_login_admin(
    app, db_path: str, phone: str = "0781000999", role: str = "owner"
) -> TestClient:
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


def _register_trader(app, db_path: str, phone: str, name: str, balance: int = 50_000) -> tuple[TestClient, int]:
    client = TestClient(app)
    reg = client.post(
        "/api/register",
        json={"phone": phone, "name": name, "password": "password123", "adult": True},
    )
    assert reg.status_code == 200, reg.text
    norm = main.normalise_phone(phone)
    con = db.connect(db_path)
    uid = int(con.execute("SELECT id FROM users WHERE phone=?", (norm,)).fetchone()[0])
    with db.tx(con):
        cur = int(con.execute("SELECT balance FROM users WHERE id=?", (uid,)).fetchone()[0])
        if balance > cur:
            diff = balance - cur
            db.post(con, diff, "deposit", user_id=uid, ref="test-fund")
            db.post(con, -diff, "deposit", account="external", ref="test-fund")
    con.close()
    return client, uid


def _insert_market(con, title: str, category: str = "Weather", status: str = "open") -> int:
    now = time.time()
    return int(
        con.execute(
            "INSERT INTO markets (category,title,title_rw,title_en,title_fr,rules,rules_rw,rules_en,rules_fr,"
            "source,closes_at,status,created,latest_determination_at,delay_policy,revision_policy,cancellation_policy) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                category, title, title, title, title,
                "Test rules", "Amategeko", "Test rules", "Règles",
                "TestSource", now + 86400, status, now, now + 172800,
                "Wait", "Official", "Void",
            ),
        ).lastrowid
    )


def test_migration_28_seeds_default_profiles_and_resolves_nba_defaults(tmp_path: Path):
    app, db_path = _setup_app(tmp_path, "profiles.db")
    assert app is not None

    con = db.connect(db_path)
    keys = {r["profile_key"] for r in con.execute("SELECT profile_key FROM liquidity_profiles").fetchall()}
    assert {
        "standard_sports",
        "major_sports",
        "weather_markets",
        "economic_markets",
        "general_binary",
    }.issubset(keys)

    sports = liquidity.resolve_default_profile(con, "sports")
    assert sports["profile_key"] == "standard_sports"
    assert sports["spread"] == 6
    assert sports["quote_size"] == 20
    assert sports["inventory_cap"] == 200
    assert sports["max_loss"] == 10_000

    weather = liquidity.resolve_default_profile(con, "weather")
    assert weather["profile_key"] == "weather_markets"

    economy = liquidity.resolve_default_profile(con, "economy")
    assert economy["profile_key"] == "economic_markets"

    culture = liquidity.resolve_default_profile(con, "culture")
    assert culture["profile_key"] == "culture_markets"

    fallback = liquidity.resolve_default_profile(con, "other")
    assert fallback["profile_key"] == "general_binary"
    con.close()


def test_peer_to_peer_matching_works_without_market_making_and_same_side_rests(tmp_path: Path):
    app, db_path = _setup_app(tmp_path, "p2p.db")
    con = db.connect(db_path)
    mid = _insert_market(con, "Will Kigali rain tomorrow?", category="Weather")
    con.commit()
    con.close()

    alice, alice_id = _register_trader(app, db_path, "0782000101", "Alice")
    bob, bob_id = _register_trader(app, db_path, "0782000102", "Bob")

    # Two resting YES orders cannot cross each other even at 99 and 52
    r1 = alice.post("/api/orders", json={"market_id": mid, "side": "yes", "price": 52, "qty": 10, "tif": "gtc"})
    assert r1.status_code == 200, r1.text
    assert r1.json()["filled"] == 0
    assert r1.json()["resting"] == 10

    r2 = bob.post("/api/orders", json={"market_id": mid, "side": "yes", "price": 99, "qty": 5, "tif": "gtc"})
    assert r2.status_code == 200, r2.text
    assert r2.json()["filled"] == 0
    assert r2.json()["resting"] == 5

    # Opposite NO order at 50 crosses YES 52 (50 + 52 = 102 >= 100) without any market maker!
    r3 = bob.post("/api/orders", json={"market_id": mid, "side": "no", "price": 50, "qty": 6, "tif": "gtc"})
    assert r3.status_code == 200, r3.text
    # Bob's NO@50 crosses Bob's own? No, STP cancels/skips self-trade, so it crosses Alice's YES@52 or resting!
    # In this engine Alice has YES@52 (qty 10) and Bob has YES@99 (qty 5); Bob's NO@50 skips self YES@99 and crosses Alice's YES@52.
    assert r3.json()["filled"] == 6

    con = db.connect(db_path)
    mm_count = con.execute("SELECT COUNT(*) FROM market_makers WHERE market_id=?", (mid,)).fetchone()[0]
    assert mm_count == 0
    trades = con.execute("SELECT * FROM trades WHERE market_id=?", (mid,)).fetchall()
    assert len(trades) == 1
    assert trades[0]["qty"] == 6
    con.close()


def test_per_market_max_order_size_enforced_and_audited(tmp_path: Path):
    app, db_path = _setup_app(tmp_path, "limits.db")
    con = db.connect(db_path)
    mid = _insert_market(con, "Will CPI stay below 5%?", category="Economy")
    con.commit()
    con.close()

    admin = _register_and_login_admin(app, db_path)
    trader, _ = _register_trader(app, db_path, "0782000201", "Caritas")

    res = admin.post(
        f"/api/admin/v2/trading/markets/{mid}/limits",
        json={"max_order_size": 5, "halt_reason": "", "reason": "Pilot cap on CPI contract"},
    )
    assert res.status_code == 200, res.text

    oversized = trader.post("/api/orders", json={"market_id": mid, "side": "yes", "price": 50, "qty": 6, "tif": "gtc"})
    assert oversized.status_code == 400
    assert "5" in oversized.json()["detail"]

    valid = trader.post("/api/orders", json={"market_id": mid, "side": "yes", "price": 50, "qty": 5, "tif": "gtc"})
    assert valid.status_code == 200, valid.text

    audit = admin.get("/api/admin/v2/trading/audit?limit=20")
    assert audit.status_code == 200
    actions = [e["action"] for e in audit.json()["items"]]
    assert "market-trading-limits-updated" in actions


def test_liquidity_profiles_crud_bulk_assign_modes_and_override_protection(tmp_path: Path):
    app, db_path = _setup_app(tmp_path, "liq_ops.db")
    con = db.connect(db_path)
    m_weather = _insert_market(con, "Kigali rainfall < 10mm", category="Weather")
    m_econ = _insert_market(con, "BNR rate unchanged", category="Economy")
    m_closed = _insert_market(con, "Closed test market", category="Weather", status="closed")
    con.commit()
    con.close()

    admin = _register_and_login_admin(app, db_path)
    # Turn on the global exchange liquidity desk switch so active quoting can proceed
    con = db.connect(db_path)
    with db.tx(con):
        con.execute(
            "INSERT INTO meta (key, value) VALUES ('liquidity_bot_enabled', '1') "
            "ON CONFLICT(key) DO UPDATE SET value='1'"
        )
    con.close()

    # Create a custom profile
    create = admin.post(
        "/api/admin/v2/liquidity/profiles",
        json={
            "name": "Tight Weather Pilot",
            "category_scope": "weather",
            "mode": "automated",
            "default_fair_price": 50,
            "spread": 6,
            "quote_size": 12,
            "max_order_size": 25,
            "inventory_cap": 120,
            "max_loss": 6000,
            "replenishment_enabled": True,
            "is_default": False,
            "status": "active",
            "reason": "Create tighter pilot weather profile",
        },
    )
    assert create.status_code == 200, create.text
    pid = int(create.json()["profile"]["id"])

    # Duplicate profile
    dup = admin.post(f"/api/admin/v2/liquidity/profiles/{pid}/duplicate")
    assert dup.status_code == 200, dup.text
    dup_id = int(dup.json()["profile"]["id"])

    # Delete unused duplicated profile succeeds
    del_dup = admin.delete(f"/api/admin/v2/liquidity/profiles/{dup_id}")
    assert del_dup.status_code == 200, del_dup.text

    # Dry-run bulk assign preview across Weather category
    preview = admin.post(
        "/api/admin/v2/liquidity/profiles/assign",
        json={
            "profile_id": pid,
            "scope": "category",
            "category": "Weather",
            "override_existing": False,
            "dry_run": True,
            "reason": "Preview weather assignment",
        },
    )
    assert preview.status_code == 200, preview.text
    assert [m["market_id"] for m in preview.json()["will_update"]] == [m_weather]

    # Actual assign populates live two-sided quotes on Weather market
    assign = admin.post(
        "/api/admin/v2/liquidity/profiles/assign",
        json={
            "profile_id": pid,
            "scope": "market_ids",
            "market_ids": [m_weather, m_closed],
            "override_existing": False,
            "dry_run": False,
            "reason": "Apply weather liquidity pilot",
        },
    )
    assert assign.status_code == 200, assign.text
    assert assign.json()["updated_count"] == 1
    assert len(assign.json()["skipped_closed"]) == 1

    # Deleting an in-use profile returns 409
    del_used = admin.delete(f"/api/admin/v2/liquidity/profiles/{pid}")
    assert del_used.status_code == 409

    # Verify liquidity matrix exposes cross-category book and active status
    matrix = admin.get("/api/admin/v2/liquidity/markets")
    assert matrix.status_code == 200, matrix.text
    by_id = {m["market_id"]: m for m in matrix.json()["markets"]}
    assert by_id[m_weather]["last_status"] == "active"
    assert by_id[m_weather]["lp_depth"] == 24
    assert by_id[m_weather]["lp_orders"] == 2
    assert by_id[m_econ]["mode"] == "disabled"

    # Set manual override on Weather market, then verify bulk assign preserves it
    override_res = admin.post(
        f"/api/admin/v2/liquidity/markets/{m_weather}",
        json={
            "fair_price": 55,
            "spread": 10,
            "size": 30,
            "inventory_cap": 300,
            "max_loss": 15000,
            "profile_id": pid,
            "mode": "automated",
            "enabled": True,
            "paused": False,
            "override_profile": True,
            "replenishment_enabled": True,
            "reason": "Desk manual override",
        },
    )
    assert override_res.status_code == 200, override_res.text

    skip_assign = admin.post(
        "/api/admin/v2/liquidity/profiles/assign",
        json={
            "profile_id": pid,
            "scope": "category",
            "category": "Weather",
            "override_existing": False,
            "dry_run": False,
            "reason": "Bulk re-apply preserving overrides",
        },
    )
    assert skip_assign.status_code == 200
    assert skip_assign.json()["updated_count"] == 0
    assert len(skip_assign.json()["skipped_override"]) == 1

    # Pause cancels maker quotes immediately and records honest status
    pause = admin.post(
        f"/api/admin/v2/liquidity/markets/{m_weather}/pause",
        json={"reason": "High weather volatility pause"},
    )
    assert pause.status_code == 200, pause.text
    con = db.connect(db_path)
    mm_row = con.execute("SELECT paused, last_status FROM market_makers WHERE market_id=?", (m_weather,)).fetchone()
    assert mm_row["paused"] == 1
    assert mm_row["last_status"] == "paused"
    open_bot = con.execute(
        "SELECT COUNT(*) FROM orders o JOIN users u ON u.id=o.user_id "
        "WHERE o.market_id=? AND o.status='open' AND u.is_bot=1",
        (m_weather,),
    ).fetchone()[0]
    assert open_bot == 0
    con.close()

    # Resume restores quotes
    resume = admin.post(
        f"/api/admin/v2/liquidity/markets/{m_weather}/resume",
        json={"reason": "Volatility subsided"},
    )
    assert resume.status_code == 200, resume.text
    con = db.connect(db_path)
    open_bot_after = con.execute(
        "SELECT COUNT(*) FROM orders o JOIN users u ON u.id=o.user_id "
        "WHERE o.market_id=? AND o.status='open' AND u.is_bot=1",
        (m_weather,),
    ).fetchone()[0]
    assert open_bot_after == 2
    con.close()

    # Manual mode skips auto-refresh when force=False, quotes when force=True
    manual_res = admin.post(
        f"/api/admin/v2/liquidity/markets/{m_econ}",
        json={
            "fair_price": 50,
            "spread": 8,
            "size": 10,
            "inventory_cap": 100,
            "max_loss": 5000,
            "mode": "manual",
            "enabled": True,
            "paused": False,
            "override_profile": True,
            "replenishment_enabled": False,
            "reason": "Manual desk quoting for BNR decision",
        },
    )
    assert manual_res.status_code == 200, manual_res.text
    con = db.connect(db_path)
    engine.refresh_liquidity(con, m_econ, 1, force=False)
    status_auto = con.execute("SELECT last_status FROM market_makers WHERE market_id=?", (m_econ,)).fetchone()[0]
    assert status_auto == "manual_only"
    engine.refresh_liquidity(con, m_econ, 1, force=True)
    status_force = con.execute("SELECT last_status FROM market_makers WHERE market_id=?", (m_econ,)).fetchone()[0]
    assert status_force == "active"
    con.close()

    # Profile update with propagate=True skips overridden market
    upd = admin.put(
        f"/api/admin/v2/liquidity/profiles/{pid}",
        json={"spread": 4, "propagate": True, "reason": "Tighten default weather spread"},
    )
    assert upd.status_code == 200, upd.text
    assert upd.json()["propagated_markets"] == 0
    con = db.connect(db_path)
    assert con.execute("SELECT spread FROM market_makers WHERE market_id=?", (m_weather,)).fetchone()[0] == 10
    con.close()


def test_trading_overview_order_cancel_trade_ledger_and_portfolio_enrichment(tmp_path: Path):
    app, db_path = _setup_app(tmp_path, "portfolio.db")
    con = db.connect(db_path)
    mid = _insert_market(con, "Will APR win Sunday?", category="Sports")
    con.commit()
    con.close()

    admin = _register_and_login_admin(app, db_path)
    alice, _ = _register_trader(app, db_path, "0782000301", "Alice", balance=20_000)
    bob, _ = _register_trader(app, db_path, "0782000302", "Bob", balance=20_000)

    # Alice places resting YES@60 qty 10
    o1 = alice.post("/api/orders", json={"market_id": mid, "side": "yes", "price": 60, "qty": 10, "tif": "gtc"})
    assert o1.status_code == 200, o1.text
    o1_id = int(o1.json()["order_id"])

    # Bob crosses 4 contracts with NO@40
    o2 = bob.post("/api/orders", json={"market_id": mid, "side": "no", "price": 40, "qty": 4, "tif": "gtc"})
    assert o2.status_code == 200, o2.text
    assert o2.json()["filled"] == 4

    # Overview endpoint returns live stats
    ov = admin.get("/api/admin/v2/trading/overview")
    assert ov.status_code == 200, ov.text
    assert ov.json()["open_orders"] >= 1
    assert ov.json()["open_markets"] == 1

    # Risk endpoint returns exchange-wide capacity & limits
    risk = admin.get("/api/admin/v2/trading/risk")
    assert risk.status_code == 200, risk.text
    for key in ("emergency_stop", "lp_capital_balance", "participant_cash_total", "market_limits", "participant_limits"):
        assert key in risk.json()

    # Order detail exposes fills & ledger
    od = admin.get(f"/api/admin/v2/orders/{o1_id}")
    assert od.status_code == 200, od.text
    assert len(od.json()["fills"]) == 1
    assert len(od.json()["ledger"]) >= 1

    # Trade detail exposes ledger trace
    tid = int(od.json()["fills"][0]["id"])
    td = admin.get(f"/api/admin/v2/trades/{tid}")
    assert td.status_code == 200, td.text
    assert td.json()["trade"]["id"] == tid
    assert len(td.json()["ledger"]) >= 1

    # Admin cancel rejects short reason, accepts valid reason & writes audit snapshot
    bad_cancel = admin.post(f"/api/admin/v2/orders/{o1_id}/cancel", json={"reason": "no"})
    assert bad_cancel.status_code == 422
    ok_cancel = admin.post(f"/api/admin/v2/orders/{o1_id}/cancel", json={"reason": "Suspicious spoofing review"})
    assert ok_cancel.status_code == 200, ok_cancel.text
    assert ok_cancel.json()["status"] == "cancelled"

    # Alice portfolio includes enriched fields
    pf = alice.get("/api/portfolio")
    assert pf.status_code == 200, pf.text
    data = pf.json()
    for key in ("balance", "reserved", "realized_pnl", "unrealized_pnl", "orders", "order_history", "trade_history", "positions"):
        assert key in data
    pos = [p for p in data["positions"] if p["id"] == mid][0]
    assert pos["yes"] == 4
    assert pos["available_yes_to_sell"] == 4

    # Position detail endpoint returns market, orders, trades, ledger
    pd = alice.get(f"/api/positions/{mid}")
    assert pd.status_code == 200, pd.text
    assert pd.json()["yes"] == 4
    assert len(pd.json()["orders"]) >= 1
    assert len(pd.json()["trades"]) == 1


def test_notification_read_state_persists_and_is_user_scoped(tmp_path: Path):
    app, db_path = _setup_app(tmp_path, "notif_reads.db")
    con = db.connect(db_path)
    mid = _insert_market(con, "Will Kigali stay dry tomorrow?", category="Weather")
    con.commit()
    con.close()

    alice, _ = _register_trader(app, db_path, "0782000401", "Alice", balance=20_000)
    bob, _ = _register_trader(app, db_path, "0782000402", "Bob", balance=20_000)

    # Create a fill notification for both Alice and Bob
    assert alice.post("/api/orders", json={"market_id": mid, "side": "yes", "price": 55, "qty": 3, "tif": "gtc"}).status_code == 200
    assert bob.post("/api/orders", json={"market_id": mid, "side": "no", "price": 45, "qty": 3, "tif": "gtc"}).status_code == 200

    alice_notifs = alice.get("/api/notifications")
    assert alice_notifs.status_code == 200, alice_notifs.text
    items_a = alice_notifs.json()
    assert len(items_a) >= 1
    assert items_a[0]["read"] is False
    nid = items_a[0]["id"]

    # Bob's notification starts unread
    items_b_before = bob.get("/api/notifications").json()
    assert len(items_b_before) >= 1
    assert items_b_before[0]["read"] is False

    # Alice marks her notification read -> persists across subsequent GET
    mark = alice.post("/api/notifications/read", json={"notification_ids": [nid]})
    assert mark.status_code == 200, mark.text
    assert mark.json()["ok"] is True

    items_a_after = alice.get("/api/notifications").json()
    assert next(i for i in items_a_after if i["id"] == nid)["read"] is True

    # Marking again is idempotent (marked=0)
    mark_again = alice.post("/api/notifications/read", json={"notification_ids": [nid]})
    assert mark_again.status_code == 200
    assert mark_again.json()["marked"] == 0

    # Bob's notification MUST still be unread (strict per-user isolation)
    items_b_after = bob.get("/api/notifications").json()
    assert next(i for i in items_b_after if i["id"] == nid)["read"] is False

    # Bob marks all read -> persists across subsequent GET
    mark_all_b = bob.post("/api/notifications/read", json={"all": True})
    assert mark_all_b.status_code == 200, mark_all_b.text
    assert all(i["read"] is True for i in bob.get("/api/notifications").json())

