import sqlite3

from fastapi.testclient import TestClient

from app import backups, db, demo, main, migrations
from app.config import Settings


def make_app(tmp_path, csrf_required=0):
    path = str(tmp_path / "phase6.db")
    app = main.create_app(Settings(
        db_path=path, mode="play", csrf_required=csrf_required,
        expose_demo_codes=1,
        connector_secret_key="test-secret-key-with-at-least-32-chars",
    ))
    return app, path


def test_csrf_headers_health_and_request_id(tmp_path):
    app, _ = make_app(tmp_path, csrf_required=1)
    client = TestClient(app)

    csrf = client.get("/api/csrf")
    assert csrf.status_code == 200
    token = csrf.json()["token"]
    assert csrf.cookies.get("csrf") == token

    missing = client.post("/api/register", json={
        "phone": "0781111001", "name": "Test", "password": "password1", "adult": True,
    })
    assert missing.status_code == 403

    registered = client.post("/api/register", json={
        "phone": "0781111001", "name": "Test", "password": "password1", "adult": True,
    }, headers={"X-CSRF-Token": token})
    assert registered.status_code == 200
    assert "Content-Security-Policy" in registered.headers
    assert "X-Request-ID" in registered.headers

    health = client.get("/api/health")
    assert health.status_code == 200
    assert health.json()["status"] == "healthy"
    assert health.json()["database"]["schema_version"] == max(
        version for version, _, _ in migrations.MIGRATIONS
    )


def test_phone_verification_and_password_reset(tmp_path):
    app, _ = make_app(tmp_path)
    client = TestClient(app)
    assert client.post("/api/register", json={
        "phone": "0781111001", "name": "Test", "password": "password1", "adult": True,
    }).status_code == 200

    start = client.post("/api/phone-verification/start")
    assert start.status_code == 200
    code = start.json()["code"]
    assert client.post("/api/phone-verification/verify", json={
        "code": code,
    }).status_code == 200
    assert client.get("/api/me").json()["phone_verified"] == 1

    second_session = TestClient(app)
    assert second_session.post("/api/login", json={
        "phone": "0781111001", "password": "password1",
    }).status_code == 200
    assert second_session.get("/api/me").status_code == 200

    reset = client.post("/api/password-reset/request", json={
        "phone": "0781111001",
    })
    assert reset.status_code == 200
    token = reset.json()["token"]
    assert client.post("/api/password-reset/confirm", json={
        "token": token, "password": "new-password",
    }).status_code == 200

    assert client.get("/api/me").status_code == 401
    assert second_session.get("/api/me").status_code == 401

    assert client.post("/api/login", json={
        "phone": "0781111001", "password": "password1",
    }).status_code == 401
    assert client.post("/api/login", json={
        "phone": "0781111001", "password": "new-password",
    }).status_code == 200


def test_versioned_migration_preserves_existing_user(tmp_path):
    path = str(tmp_path / "migration.db")
    con = sqlite3.connect(path)
    con.executescript(
        "CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);"
        "INSERT INTO meta VALUES ('mode','play');"
        "CREATE TABLE users ("
        "id INTEGER PRIMARY KEY, phone TEXT UNIQUE NOT NULL, name TEXT NOT NULL,"
        "pw_hash TEXT NOT NULL, is_admin INTEGER NOT NULL DEFAULT 0,"
        "kyc_status TEXT NOT NULL DEFAULT 'none', nid_hash TEXT UNIQUE, nid_last4 TEXT,"
        "balance INTEGER NOT NULL DEFAULT 0, deposit_limit INTEGER NOT NULL,"
        "excluded_until REAL NOT NULL DEFAULT 0, created REAL NOT NULL);"
        "INSERT INTO users "
        "(phone,name,pw_hash,is_admin,balance,deposit_limit,created)"
        " VALUES ('250781111001','Existing','hash',0,50000,100000,1);"
    )
    con.close()

    db.init(path, "play")
    con = db.connect(path)
    user = con.execute(
        "SELECT balance,phone_verified FROM users WHERE phone='250781111001'"
    ).fetchone()
    versions = [
        row[0] for row in con.execute(
            "SELECT version FROM schema_migrations ORDER BY version").fetchall()
    ]
    push_tables = {
        row[0] for row in con.execute(
            "SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    }
    alert_columns = {
        row["name"]: row for row in con.execute("PRAGMA table_info(price_alerts)").fetchall()
    }
    con.close()
    assert user["balance"] == 50000
    assert user["phone_verified"] == 0
    assert versions == [version for version, _, _ in sorted(migrations.MIGRATIONS)]
    assert {"push_subscriptions", "push_outbox", "push_deliveries"} <= push_tables
    assert alert_columns["push_enabled"]["dflt_value"] == "0"


def test_demo_codes_are_disabled_by_default_and_admins_cannot_reset(tmp_path):
    path = str(tmp_path / "security.db")
    app = main.create_app(Settings(
        db_path=path, mode="play", expose_demo_codes=0,
        csrf_required=0,
        connector_secret_key="test-secret-key-with-at-least-32-chars",
    ))
    client = TestClient(app)
    client.post("/api/register", json={
        "phone": "0781111001", "name": "Demo User",
        "password": "password1", "adult": True,
    })
    start = client.post("/api/phone-verification/start")
    assert start.status_code == 503
    reset = client.post("/api/password-reset/request", json={"phone": "0781111001"})
    assert reset.status_code == 503

    health = client.get("/api/health").json()
    assert health["capabilities"]["sms_mode"] == "unconfigured"
    assert health["capabilities"]["password_reset_enabled"] is False

    # Even with demo codes exposed in play mode, admin accounts cannot obtain reset tokens
    admin_path = str(tmp_path / "admin-reset.db")
    admin_app = main.create_app(Settings(
        db_path=admin_path, mode="play", expose_demo_codes=1,
        csrf_required=0,
        connector_secret_key="test-secret-key-with-at-least-32-chars",
    ))
    admin_client = TestClient(admin_app)
    admin_client.post("/api/register", json={
        "phone": "0781111001", "name": "Admin User",
        "password": "password1", "adult": True,
    })
    con = db.connect(admin_path)
    con.execute("UPDATE users SET is_admin=1,totp_secret=?,totp_enabled=1 WHERE phone=?",
                (main.totp_secret(), "250781111001"))
    con.commit()
    con.close()
    reset = admin_client.post("/api/password-reset/request", json={"phone": "0781111001"})
    assert reset.status_code == 200
    assert "token" not in reset.json()


def test_admin_actions_require_totp_session(tmp_path):
    path = str(tmp_path / "totp.db")
    app = main.create_app(Settings(
        db_path=path, mode="play", expose_demo_codes=1,
        csrf_required=0,
        connector_secret_key="test-secret-key-with-at-least-32-chars",
    ))
    client = TestClient(app)
    client.post("/api/register", json={
        "phone": "0781111001", "name": "Admin",
        "password": "password1", "adult": True,
    })
    con = db.connect(path)
    secret = main.totp_secret()
    con.execute(
        "UPDATE users SET is_admin=1,admin_role='owner',totp_secret=?,totp_enabled=1 WHERE phone=?",
        (secret, "250781111001"))
    con.commit()
    con.close()

    assert client.get("/api/admin/me").status_code == 403
    login = client.post("/api/admin/login", json={
        "phone": "0781111001", "password": "password1",
        "totp_code": main.totp_code(secret),
    })
    assert login.status_code == 200
    assert client.get("/api/admin/me").status_code == 200


def test_admin_can_bootstrap_totp_from_disabled_account(tmp_path):
    path = str(tmp_path / "totp-bootstrap.db")
    app = main.create_app(Settings(
        db_path=path, mode="play", csrf_required=0,
        connector_secret_key="test-secret-key-with-at-least-32-chars",
    ))
    client = TestClient(app)
    assert client.post("/api/register", json={
        "phone": "0781111001", "name": "Admin",
        "password": "password1", "adult": True,
    }).status_code == 200
    con = db.connect(path)
    con.execute(
        "UPDATE users SET is_admin=1,admin_role='owner',totp_secret=NULL,"
        "totp_enabled=0 WHERE phone='250781111001'")
    con.commit()
    con.close()

    login = client.post("/api/admin/login", json={
        "phone": "0781111001", "password": "password1",
    })
    assert login.status_code == 200
    assert login.json()["totp_setup_required"] is True

    setup = client.post("/api/admin/totp/setup")
    assert setup.status_code == 200
    secret = setup.json()["secret"]
    enable = client.post("/api/admin/totp/enable", json={
        "code": main.totp_code(secret),
    })
    assert enable.status_code == 200

    client.post("/api/logout")
    login = client.post("/api/admin/login", json={
        "phone": "0781111001", "password": "password1",
        "totp_code": main.totp_code(secret),
    })
    assert login.status_code == 200
    assert client.get("/api/admin/me").status_code == 200


def test_every_admin_api_route_is_blocked_before_totp(tmp_path):
    path = str(tmp_path / "totp-routes.db")
    app = main.create_app(Settings(
        db_path=path, mode="play", csrf_required=0,
        connector_secret_key="test-secret-key-with-at-least-32-chars",
    ))
    client = TestClient(app)
    client.post("/api/register", json={
        "phone": "0781111001", "name": "Admin",
        "password": "password1", "adult": True,
    })
    con = db.connect(path)
    con.execute(
        "UPDATE users SET is_admin=1,admin_role='owner',totp_secret=NULL,"
        "totp_enabled=0 WHERE phone='250781111001'")
    con.commit()
    con.close()
    login = client.post("/api/admin/login", json={
        "phone": "0781111001", "password": "password1",
    })
    assert login.status_code == 200

    allowed = {
        "/api/admin/me", "/api/admin/totp/setup", "/api/admin/totp/enable",
    }
    def _iter_routes(routes):
        for r in routes:
            orig = getattr(r, "original_router", None)
            if orig is not None:
                yield from _iter_routes(orig.routes)
            else:
                yield r

    checked = 0
    for route in _iter_routes(app.routes):
        path_template = getattr(route, "path", "")
        if not path_template.startswith("/api/admin/"):
            continue
        if path_template in allowed or path_template in (
                "/api/admin/login", "/api/admin/totp/setup",
                "/api/admin/totp/enable"):
            continue
        methods = getattr(route, "methods", set()) or set()
        for method in methods:
            if method in ("HEAD", "OPTIONS"):
                continue
            concrete = path_template
            import re
            concrete = re.sub(r"\{[^}]+\}", "1", concrete)
            request = getattr(client, method.lower())
            if method in ("POST", "PUT", "PATCH"):
                response = request(concrete, json={})
            else:
                response = request(concrete)
            assert response.status_code in (403, 401), (
                method, concrete, response.status_code, response.text)
            checked += 1
    assert checked > 0


def test_admin_account_has_no_wallet_positions_or_trading(tmp_path):
    path = str(tmp_path / "admin-wallet.db")
    app = main.create_app(Settings(
        db_path=path, mode="play", csrf_required=0,
        connector_secret_key="test-secret-key-with-at-least-32-chars",
    ))
    client = TestClient(app)
    client.post("/api/register", json={
        "phone": "0781111001", "name": "Admin",
        "password": "password1", "adult": True,
    })
    con = db.connect(path)
    secret = main.totp_secret()
    con.execute(
        "UPDATE users SET is_admin=1,admin_role='owner',balance=50000,"
        "totp_secret=?,totp_enabled=1 WHERE phone='250781111001'",
        (secret,))
    con.commit()
    con.close()
    login = client.post("/api/admin/login", json={
        "phone": "0781111001", "password": "password1",
        "totp_code": main.totp_code(secret),
    })
    assert login.status_code == 200
    me = client.get("/api/me")
    assert me.status_code == 200
    assert me.json()["balance"] == 0
    assert me.json()["available"] == 0
    assert me.json()["positions"] == []
    assert me.json()["orders"] == []
    portfolio = client.get("/api/portfolio")
    assert portfolio.status_code == 200
    assert portfolio.json()["balance"] == 0
    assert portfolio.json()["positions"] == []
    assert client.post("/api/deposit", json={"amount": 100}).status_code == 403


def test_replacing_enabled_totp_requires_current_code(tmp_path):
    path = str(tmp_path / "totp-replace.db")
    app = main.create_app(Settings(
        db_path=path, mode="play", csrf_required=0,
        connector_secret_key="test-secret-key-with-at-least-32-chars",
    ))
    client = TestClient(app)
    client.post("/api/register", json={
        "phone": "0781111001", "name": "Admin",
        "password": "password1", "adult": True,
    })
    con = db.connect(path)
    secret = main.totp_secret()
    con.execute(
        "UPDATE users SET is_admin=1,admin_role='owner',totp_secret=?,totp_enabled=1 "
        "WHERE phone='250781111001'", (secret,))
    con.commit()
    con.close()
    login = client.post("/api/admin/login", json={
        "phone": "0781111001", "password": "password1",
        "totp_code": main.totp_code(secret),
    })
    assert login.status_code == 200
    assert client.post("/api/admin/totp/enable", json={
        "code": "000000", "replace": True,
    }).status_code in (401, 409)
    assert client.post("/api/admin/totp/enable", json={
        "code": main.totp_code(secret), "replace": True,
    }).status_code == 200


def test_password_reset_token_cannot_take_over_another_account(tmp_path):
    path = str(tmp_path / "reset-isolation.db")
    app = main.create_app(Settings(
        db_path=path, mode="play", expose_demo_codes=1, csrf_required=0,
        connector_secret_key="test-secret-key-with-at-least-32-chars",
    ))
    client = TestClient(app)
    for phone, name in (("0781111001", "Account A"), ("0781111002", "Account B")):
        assert client.post("/api/register", json={
            "phone": phone, "name": name, "password": "password1", "adult": True,
        }).status_code == 200
    con = db.connect(path)
    before_b = con.execute(
        "SELECT pw_hash FROM users WHERE phone='250781111002'").fetchone()["pw_hash"]
    con.close()

    requested = client.post("/api/password-reset/request", json={"phone": "0781111001"})
    assert requested.status_code == 200
    token = requested.json()["token"]
    confirmed = client.post("/api/password-reset/confirm", json={
        "token": token, "password": "replacement-password",
    })
    assert confirmed.status_code == 200

    con = db.connect(path)
    after_b = con.execute(
        "SELECT pw_hash FROM users WHERE phone='250781111002'").fetchone()["pw_hash"]
    con.close()
    assert after_b == before_b


def test_backup_and_restore_round_trip(tmp_path):
    source = tmp_path / "source.db"
    backup_dir = tmp_path / "backups"
    con = sqlite3.connect(source)
    con.execute("CREATE TABLE example (value TEXT)")
    con.execute("INSERT INTO example VALUES ('before')")
    con.commit()
    con.close()

    backup_path = backups.backup(str(source), str(backup_dir))
    con = sqlite3.connect(source)
    con.execute("UPDATE example SET value='after'")
    con.commit()
    con.close()

    target = tmp_path / "restored.db"
    backups.restore(str(backup_path), str(target))
    con = sqlite3.connect(target)
    value = con.execute("SELECT value FROM example").fetchone()[0]
    con.close()
    assert value == "before"


def test_demo_seed_and_reset_are_play_only(tmp_path, monkeypatch):
    monkeypatch.setenv("ISOKO_MODE", "play")
    path = str(tmp_path / "demo.db")
    demo.seed_demo(path)
    con = db.connect(path)
    users = con.execute(
        "SELECT phone,name,is_admin,phone_verified FROM users "
        "WHERE phone LIKE '25078111100%' ORDER BY phone").fetchall()
    ready = con.execute(
        "SELECT m.status,d.status,d.outcome FROM markets m "
        "JOIN determinations d ON d.market_id=m.id "
        "WHERE m.title LIKE 'Demo:%'").fetchone()
    con.close()
    assert len(users) == 3
    assert users[0]["is_admin"] == 1
    assert users[2]["phone_verified"] == 1
    assert ready["status"] == "closed"
    assert ready["outcome"] == "yes"

    demo.reset_demo(path)
    con = db.connect(path)
    assert con.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 3
    con.close()

    monkeypatch.setenv("ISOKO_MODE", "real")
    try:
        demo.seed_demo(path)
    except RuntimeError:
        pass
    else:
        raise AssertionError("Demo command allowed real mode")
