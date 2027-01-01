import sqlite3
import time

from fastapi.testclient import TestClient

from app import db, main
from app.config import Settings


def make_client(app, phone, name="Test"):
    client = TestClient(app)
    response = client.post("/api/register", json={
        "phone": phone, "name": name, "password": "password1", "adult": True,
    })
    assert response.status_code == 200, response.text
    return client


def make_admin(path, phone, role, client=None):
    con = db.connect(path)
    secret = main.totp_secret()
    con.execute(
        "UPDATE users SET is_admin=1,admin_role=?,totp_secret=?,totp_enabled=1 "
        "WHERE phone=?",
        (role, secret, phone))
    con.commit()
    con.close()
    if client is not None:
        login = client.post("/api/admin/login", json={
            "phone": phone, "password": "password1",
            "totp_code": main.totp_code(secret),
        })
        assert login.status_code == 200
    return secret


def market_body():
    return {
        "category": "Economy",
        "title": "Will a test market resolve to Yes?",
        "rules": "Yes when the test source publishes a value above its threshold.",
        "title_rw": "Ese isoko ry'igerageza rizaba Yego?",
        "title_en": "Will a test market resolve to Yes?",
        "title_fr": "Le marche test sera-t-il Oui?",
        "rules_rw": "Yego niba isoko ry'igerageza ritangaje agaciro kirengeje.",
        "rules_en": "Yes when the test source publishes a value above its threshold.",
        "rules_fr": "Oui lorsque la source publie une valeur superieure au seuil.",
        "source": "Test source",
        "closes_at": time.time() + 86400,
        "opens_at": 0,
        "expected_publication_at": None,
        "latest_determination_at": None,
        "delay_policy": "Delay policy",
        "revision_policy": "Revision policy",
        "cancellation_policy": "Cancellation policy",
    }


def test_admin_totp_login_and_role_permissions(tmp_path):
    path = str(tmp_path / "admin.db")
    app = main.create_app(Settings(db_path=path, mode="play", csrf_required=0))

    owner = make_client(app, "0781111001", "Owner")
    creator = make_client(app, "0781111002", "Creator")
    resolver = make_client(app, "0781111003", "Resolver")
    support = make_client(app, "0781111004", "Support")
    finance = make_client(app, "0781111005", "Finance")
    read_only = make_client(app, "0781111006", "Read only")

    owner_secret = make_admin(path, "250781111001", "owner")
    creator_secret = make_admin(path, "250781111002", "market_creator")
    resolver_secret = make_admin(path, "250781111003", "resolver")
    support_secret = make_admin(path, "250781111004", "support")
    finance_secret = make_admin(path, "250781111005", "finance")
    read_only_secret = make_admin(path, "250781111006", "read_only")
    for client, phone, password, secret in (
        (owner, "0781111001", "password1", owner_secret),
        (creator, "0781111002", "password1", creator_secret),
        (resolver, "0781111003", "password1", resolver_secret),
        (support, "0781111004", "password1", support_secret),
        (finance, "0781111005", "password1", finance_secret),
        (read_only, "0781111006", "password1", read_only_secret),
    ):
        assert client.post("/api/admin/login", json={
            "phone": phone, "password": password,
            "totp_code": main.totp_code(secret),
        }).status_code == 200

    assert creator.post("/api/admin/markets", json=market_body()).status_code == 200
    assert resolver.post("/api/admin/markets", json=market_body()).status_code == 403
    assert read_only.get("/api/admin/dashboard").status_code == 200
    assert read_only.post("/api/admin/markets", json=market_body()).status_code == 403
    assert finance.get("/api/admin/finance").status_code == 200
    assert support.get("/api/admin/users").status_code == 200

    creator_id = creator.get("/api/me").json()["id"]
    assert read_only.post(f"/api/admin/users/{creator_id}/role", json={
        "role": "resolver", "reason": "Not permitted",
    }).status_code == 403
    assert owner.post(f"/api/admin/users/{creator_id}/role", json={
        "role": "resolver", "reason": "Role assignment demo",
    }).status_code == 200
    assert creator.post("/api/admin/markets", json=market_body()).status_code == 403

    assert owner.get("/api/admin/me").status_code == 200
    assert owner.post("/api/logout").status_code == 200
    assert owner.post("/api/admin/login", json={
        "phone": "0781111001", "password": "password1",
    }).status_code == 401
    assert owner.post("/api/admin/login", json={
        "phone": "0781111001", "password": "password1", "totp_code": "000000",
    }).status_code == 401
    assert owner.post("/api/admin/login", json={
        "phone": "0781111001", "password": "password1",
        "totp_code": main.totp_code(owner_secret),
    }).status_code == 200
    assert owner.post("/api/login", json={
        "phone": "0781111001", "password": "password1",
    }).status_code == 403


def test_admin_dashboard_user_controls_risk_and_emergency_stop(tmp_path):
    path = str(tmp_path / "portal.db")
    app = main.create_app(Settings(db_path=path, mode="play", csrf_required=0))
    owner = make_client(app, "0781111001", "Owner")
    support = make_client(app, "0781111002", "Support")
    read_only = make_client(app, "0781111003", "Read only")
    trader = make_client(app, "0781111004", "Trader")

    make_admin(path, "250781111001", "owner", owner)
    make_admin(path, "250781111002", "support", support)
    make_admin(path, "250781111003", "read_only", read_only)

    dashboard = read_only.get("/api/admin/dashboard")
    assert dashboard.status_code == 200
    assert dashboard.json()["ledger"]["zero_sum"] is True
    assert dashboard.json()["ledger"]["balances_match"] is True

    target_id = trader.get("/api/me").json()["id"]
    assert support.post(f"/api/admin/users/{target_id}/limits", json={
        "deposit_limit": 1000, "reason": "Lowered for a responsible-play check",
    }).status_code == 200
    assert support.post(f"/api/admin/users/{target_id}/suspend", json={
        "days": 1, "reason": "Suspended for a support review",
    }).status_code == 200
    assert trader.get("/api/me").status_code == 401
    assert support.post(f"/api/admin/users/{target_id}/suspend", json={
        "days": 0, "reason": "Support review completed",
    }).status_code == 200
    assert trader.post("/api/login", json={
        "phone": "0781111004", "password": "password1",
    }).status_code == 200

    assert owner.post("/api/admin/risk/limits", json={
        "user_id": target_id, "market_id": 1, "position_limit": 1,
        "reason": "Demo per-market position limit",
    }).status_code == 200
    assert read_only.get("/api/admin/risk").json()["limits"][0]["position_limit"] == 1
    assert trader.post("/api/orders", json={
        "market_id": 1, "side": "yes", "price": 50, "qty": 2,
    }).status_code == 403

    assert owner.post("/api/admin/risk/emergency-stop", json={
        "enabled": True, "reason": "Demo emergency stop",
    }).status_code == 200
    assert read_only.get("/api/admin/settings").json()["emergency_stop"] is True
    assert read_only.get("/api/admin/audit").json()["admin"]


def test_market_creator_can_edit_clone_and_import(tmp_path):
    path = str(tmp_path / "markets.db")
    app = main.create_app(Settings(db_path=path, mode="play", csrf_required=0))
    creator = make_client(app, "0781111001", "Creator")
    make_admin(path, "250781111001", "market_creator", creator)

    body = market_body()
    created = creator.post("/api/admin/markets", json=body)
    assert created.status_code == 200
    market_id = created.json()["id"]

    edited = dict(body)
    edited["title"] = "Will the edited test market resolve to Yes?"
    edited["title_en"] = edited["title"]
    edited["rules"] = "Yes when the edited test source publishes above the threshold."
    edited["rules_en"] = edited["rules"]
    assert creator.put(f"/api/admin/markets/{market_id}", json=edited).status_code == 200

    cloned = creator.post(f"/api/admin/markets/{market_id}/clone", json={
        "opens_at": 0,
        "closes_at": time.time() + 172800,
    })
    assert cloned.status_code == 200

    csv_text = (
        "category,title,rules,source,closes_at,title_en,rules_en\n"
        f"Economy,Will CSV test market resolve to Yes?,"
        "Yes when the CSV source publishes above the threshold.,"
        f"CSV source,{time.time() + 259200},"
        "Will CSV test market resolve to Yes?,"
        "Yes when the CSV source publishes above the threshold.\n"
    )
    imported = creator.post("/api/admin/markets/import", json={"csv_text": csv_text})
    assert imported.status_code == 200
    assert len(imported.json()["ids"]) == 1


def test_suspension_revokes_sessions_and_cancels_open_orders(tmp_path):
    path = str(tmp_path / "suspend.db")
    app = main.create_app(Settings(db_path=path, mode="play", csrf_required=0))
    support = make_client(app, "0781111002", "Support")
    trader = make_client(app, "0781111004", "Trader")
    make_admin(path, "250781111002", "support", support)

    con = db.connect(path)
    con.execute("UPDATE users SET phone_verified=1 WHERE phone='250781111004'")
    con.commit()
    con.close()
    assert trader.post("/api/deposit", json={"amount": 5000}).status_code == 200

    market_id = trader.get("/api/markets").json()[0]["id"]
    order = trader.post("/api/orders", json={
        "market_id": market_id, "side": "yes", "price": 40, "qty": 5, "tif": "gtc",
    })
    assert order.status_code == 200
    assert order.json()["resting"] == 5

    target_id = trader.get("/api/me").json()["id"]
    res = support.post(f"/api/admin/users/{target_id}/suspend", json={
        "days": 3, "reason": "Account suspension test",
    })
    assert res.status_code == 200

    # Active session is immediately revoked
    assert trader.get("/api/me").status_code == 401
    # All open orders cancelled and sessions purged
    con = db.connect(path)
    open_orders = con.execute(
        "SELECT COUNT(*) FROM orders WHERE user_id=? AND status='open'",
        (target_id,)).fetchone()[0]
    active_sessions = con.execute(
        "SELECT COUNT(*) FROM sessions WHERE user_id=?", (target_id,)).fetchone()[0]
    con.close()
    assert open_orders == 0
    assert active_sessions == 0


def test_admin_dashboard_health_includes_bot_drift(tmp_path):
    path = str(tmp_path / "bot_drift.db")
    app = main.create_app(Settings(db_path=path, mode="play", csrf_required=0))
    read_only = make_client(app, "0781111003", "Read only")
    make_admin(path, "250781111003", "read_only", read_only)

    con = db.connect(path)
    with db.tx(con):
        bot = con.execute(
            "INSERT INTO users (phone,name,pw_hash,deposit_limit,is_bot,created) "
            "VALUES ('250780000003','Liquidity Bot','x',0,1,?)",
            (time.time(),),
        ).lastrowid
        db.post(con, 50_000, "bot-seed", user_id=bot, ref="seed:dashboard-bot")
        db.post(con, -50_000, "bot-seed", account="external", ref="seed:dashboard-bot")
        con.execute("UPDATE users SET balance = balance + 250 WHERE id=?", (bot,))
    con.close()

    dash = read_only.get("/api/admin/dashboard")
    assert dash.status_code == 200
    assert dash.json()["ledger"]["balances_match"] is False
    assert dash.json()["ledger"]["user_mismatches"] >= 1
    health_resp = TestClient(app).get("/api/health")
    assert health_resp.status_code == 503
    assert health_resp.json()["status"] == "degraded"
    assert health_resp.json()["database"]["ok"] is False
    assert health_resp.json()["database"]["user_mismatches"] >= 1

