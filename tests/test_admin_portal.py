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


def make_admin(path, phone, role):
    con = db.connect(path)
    con.execute(
        "UPDATE users SET is_admin=1,admin_role=? WHERE phone=?",
        (role, phone))
    con.close()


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

    make_admin(path, "250781111001", "owner")
    make_admin(path, "250781111002", "market_creator")
    make_admin(path, "250781111003", "resolver")
    make_admin(path, "250781111004", "support")
    make_admin(path, "250781111005", "finance")
    make_admin(path, "250781111006", "read_only")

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

    setup = owner.post("/api/admin/totp/setup")
    assert setup.status_code == 200
    secret = setup.json()["secret"]
    assert owner.post("/api/admin/totp/enable", json={
        "code": main.totp_code(secret),
    }).status_code == 200

    assert owner.post("/api/logout").status_code == 200
    assert owner.post("/api/admin/login", json={
        "phone": "0781111001", "password": "password1",
    }).status_code == 401
    assert owner.post("/api/admin/login", json={
        "phone": "0781111001", "password": "password1", "totp_code": "000000",
    }).status_code == 401
    assert owner.post("/api/admin/login", json={
        "phone": "0781111001", "password": "password1",
        "totp_code": main.totp_code(secret),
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

    make_admin(path, "250781111001", "owner")
    make_admin(path, "250781111002", "support")
    make_admin(path, "250781111003", "read_only")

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
    assert support.post(f"/api/admin/users/{target_id}/suspend", json={
        "days": 0, "reason": "Support review completed",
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
    make_admin(path, "250781111001", "market_creator")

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
