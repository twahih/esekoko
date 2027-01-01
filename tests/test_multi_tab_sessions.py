"""Multi-tab session isolation & CSRF parity tests for public market and Control Centre."""
from fastapi.testclient import TestClient

from app import db, main
from app.config import Settings


def _create_user_and_maybe_admin(path: str, phone: str, name: str, *, role: str | None = None):
    bootstrap_app = main.create_app(Settings(db_path=path, mode="play", csrf_required=0))
    client = TestClient(bootstrap_app)
    reg = client.post(
        "/api/register",
        json={"phone": phone, "name": name, "password": "password1", "adult": True},
    )
    assert reg.status_code == 200, reg.text
    secret = None
    if role:
        con = db.connect(path)
        secret = main.totp_secret()
        con.execute(
            "UPDATE users SET is_admin=1,admin_role=?,totp_secret=?,totp_enabled=1 WHERE phone=?",
            (role, secret, main.normalise_phone(phone)),
        )
        con.commit()
        con.close()
    return secret


def _login_bearer_tab(client: TestClient, path: str, payload: dict) -> tuple[str, str]:
    csrf_res = client.get("/api/csrf", headers={"X-Session-Transport": "bearer"})
    assert csrf_res.status_code == 200, csrf_res.text
    bootstrap_csrf = csrf_res.json()["token"]
    res = client.post(
        path,
        json=payload,
        headers={
            "X-Session-Transport": "bearer",
            "X-CSRF-Token": bootstrap_csrf,
        },
    )
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["session_token"]
    assert data["csrf_token"]
    return data["session_token"], data["csrf_token"]


def test_public_market_multi_tab_bearer_isolation_and_csrf(tmp_path):
    db_path = str(tmp_path / "tabs_public.db")
    _create_user_and_maybe_admin(db_path, "0788100001", "Alice Trader")
    _create_user_and_maybe_admin(db_path, "0788100002", "Bob Trader")

    app = main.create_app(Settings(db_path=db_path, mode="play", csrf_required=1))
    # Single TestClient shares one browser cookie jar across tabs
    browser = TestClient(app)

    # Create a baseline cookie session first (e.g. an older tab or direct API login)
    csrf0 = browser.get("/api/csrf").json()["token"]
    cookie_login = browser.post(
        "/api/login",
        json={"phone": "0788100001", "password": "password1"},
        headers={"X-CSRF-Token": csrf0},
    )
    assert cookie_login.status_code == 200
    assert browser.cookies.get("session")

    # Opening a new Bearer-mode tab without a tab token MUST NOT inherit the browser cookie
    new_tab_me = browser.get("/api/me", headers={"X-Session-Transport": "bearer"})
    assert new_tab_me.status_code == 401

    # Tab 1 logs in as Alice with per-tab Bearer transport
    alice_token, alice_csrf = _login_bearer_tab(
        browser, "/api/login", {"phone": "0788100001", "password": "password1"}
    )
    # Tab 2 logs in as Bob in the SAME browser cookie jar
    bob_token, bob_csrf = _login_bearer_tab(
        browser, "/api/login", {"phone": "0788100002", "password": "password1"}
    )
    assert alice_token != bob_token
    assert alice_csrf != bob_csrf

    # Both tabs act simultaneously as distinct users without clobbering each other
    me_alice = browser.get(
        "/api/me",
        headers={"X-Session-Transport": "bearer", "Authorization": f"Bearer {alice_token}"},
    )
    me_bob = browser.get(
        "/api/me",
        headers={"X-Session-Transport": "bearer", "Authorization": f"Bearer {bob_token}"},
    )
    assert me_alice.status_code == 200
    assert me_bob.status_code == 200
    assert me_alice.json()["name"] == "Alice Trader"
    assert me_bob.json()["name"] == "Bob Trader"

    # Mutating actions use each tab's derived CSRF token independently of shared cookie
    csrf_alice = browser.get(
        "/api/csrf",
        headers={"X-Session-Transport": "bearer", "Authorization": f"Bearer {alice_token}"},
    )
    assert csrf_alice.status_code == 200
    assert csrf_alice.json()["token"] == alice_csrf

    # Cross-tab CSRF token from Bob fails for Alice
    bad_mut = browser.post(
        "/api/limits/deposit",
        json={"amount": 80000},
        headers={
            "X-Session-Transport": "bearer",
            "Authorization": f"Bearer {alice_token}",
            "X-CSRF-Token": bob_csrf,
        },
    )
    assert bad_mut.status_code == 403

    ok_alice_mut = browser.post(
        "/api/limits/deposit",
        json={"amount": 80000},
        headers={
            "X-Session-Transport": "bearer",
            "Authorization": f"Bearer {alice_token}",
            "X-CSRF-Token": alice_csrf,
        },
    )
    assert ok_alice_mut.status_code == 200

    # Alice logging out in Tab 1 does not sign out Bob in Tab 2
    logout_alice = browser.post(
        "/api/logout",
        headers={
            "X-Session-Transport": "bearer",
            "Authorization": f"Bearer {alice_token}",
            "X-CSRF-Token": alice_csrf,
        },
    )
    assert logout_alice.status_code == 200
    assert (
        browser.get(
            "/api/me",
            headers={"X-Session-Transport": "bearer", "Authorization": f"Bearer {alice_token}"},
        ).status_code
        == 401
    )
    still_bob = browser.get(
        "/api/me",
        headers={"X-Session-Transport": "bearer", "Authorization": f"Bearer {bob_token}"},
    )
    assert still_bob.status_code == 200
    assert still_bob.json()["name"] == "Bob Trader"


def test_control_centre_multi_tab_admin_isolation(tmp_path):
    db_path = str(tmp_path / "tabs_admin.db")
    owner_secret = _create_user_and_maybe_admin(
        db_path, "0788200001", "Owner Admin", role="owner"
    )
    reviewer_secret = _create_user_and_maybe_admin(
        db_path, "0788200002", "Reviewer Admin", role="reviewer"
    )

    app = main.create_app(Settings(db_path=db_path, mode="play", csrf_required=1))
    browser = TestClient(app)

    owner_token, owner_csrf = _login_bearer_tab(
        browser,
        "/api/admin/login",
        {
            "phone": "0788200001",
            "password": "password1",
            "totp_code": main.totp_code(owner_secret),
        },
    )
    reviewer_token, reviewer_csrf = _login_bearer_tab(
        browser,
        "/api/admin/login",
        {
            "phone": "0788200002",
            "password": "password1",
            "totp_code": main.totp_code(reviewer_secret),
        },
    )

    owner_me = browser.get(
        "/api/admin/me",
        headers={"X-Session-Transport": "bearer", "Authorization": f"Bearer {owner_token}"},
    )
    reviewer_me = browser.get(
        "/api/admin/me",
        headers={"X-Session-Transport": "bearer", "Authorization": f"Bearer {reviewer_token}"},
    )
    assert owner_me.status_code == 200
    assert reviewer_me.status_code == 200
    assert owner_me.json()["name"] == "Owner Admin"
    assert owner_me.json()["role"] == "owner"
    assert reviewer_me.json()["name"] == "Reviewer Admin"
    assert reviewer_me.json()["role"] == "reviewer"

    # Step-up verification applies strictly to the Bearer tab token
    step_up = browser.post(
        "/api/admin/totp/step-up",
        json={"code": main.totp_code(owner_secret)},
        headers={
            "X-Session-Transport": "bearer",
            "Authorization": f"Bearer {owner_token}",
            "X-CSRF-Token": owner_csrf,
        },
    )
    assert step_up.status_code == 200

    # Admin logging out in Tab 1 leaves Reviewer Admin active in Tab 2
    logout_owner = browser.post(
        "/api/logout",
        headers={
            "X-Session-Transport": "bearer",
            "Authorization": f"Bearer {owner_token}",
            "X-CSRF-Token": owner_csrf,
        },
    )
    assert logout_owner.status_code == 200
    assert (
        browser.get(
            "/api/admin/me",
            headers={"X-Session-Transport": "bearer", "Authorization": f"Bearer {owner_token}"},
        ).status_code
        == 401
    )
    still_reviewer = browser.get(
        "/api/admin/me",
        headers={"X-Session-Transport": "bearer", "Authorization": f"Bearer {reviewer_token}"},
    )
    assert still_reviewer.status_code == 200
    assert still_reviewer.json()["name"] == "Reviewer Admin"
