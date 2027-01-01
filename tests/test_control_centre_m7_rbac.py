"""M7 Institutional RBAC expansion (10+1 roles), maker/checker separation, and TOTP step-up tests."""
from __future__ import annotations

import time

from fastapi.testclient import TestClient

from app import db, main, rbac
from app.config import Settings


def _setup_app(tmp_path):
    path = str(tmp_path / "m7.db")
    bdir = str(tmp_path / "backups")
    settings = Settings(
        db_path=path,
        mode="play",
        csrf_required=0,
        backup_directory=bdir,
        admin_step_up_ttl_seconds=300,
    )
    app = main.create_app(settings)
    return path, app


def _make_admin(path, app, phone, role, name="Admin"):
    client = TestClient(app)
    res = client.post("/api/register", json={
        "phone": phone, "name": name, "password": "password1", "adult": True,
    })
    assert res.status_code == 200, res.text
    norm_phone = res.json()["phone"] if "phone" in res.json() else f"250{phone.lstrip('0')}"
    con = db.connect(path)
    secret = main.totp_secret()
    con.execute(
        "UPDATE users SET is_admin=1,admin_role=?,totp_secret=?,totp_enabled=1 WHERE phone=?",
        (role, secret, norm_phone),
    )
    con.commit()
    con.close()
    login = client.post("/api/admin/login", json={
        "phone": norm_phone, "password": "password1", "totp_code": main.totp_code(secret),
    })
    assert login.status_code == 200, login.text
    return client, secret, norm_phone


def test_rbac_matrix_invariants_and_maker_checker_split():
    assert len(rbac.TARGET_ROLES) == 11
    assert rbac.LEGACY_ROLES == ("resolver",)
    assert len(rbac.ALL_ADMIN_ROLES) == 12

    # Maker/checker split between resolution_operator and resolution_approver.
    assert rbac.role_allows("resolution_operator", "cap:determination_propose") is True
    assert rbac.role_allows("resolution_operator", "cap:determination_approve") is False
    assert rbac.role_allows("resolution_operator", "cap:dispute_resolve") is False

    assert rbac.role_allows("resolution_approver", "cap:determination_propose") is False
    assert rbac.role_allows("resolution_approver", "cap:determination_approve") is True
    assert rbac.role_allows("resolution_approver", "cap:dispute_resolve") is True

    # Legacy resolver remains dual-capable during transition.
    assert rbac.role_allows("resolver", "cap:determination_propose") is True
    assert rbac.role_allows("resolver", "cap:determination_approve") is True
    assert rbac.role_allows("resolver", "cap:dispute_resolve") is True

    # PII restricted strictly to owner, platform_admin, and support.
    for role in rbac.ALL_ADMIN_ROLES:
        assert rbac.can_view_pii(role) is (role in ("owner", "platform_admin", "support"))

    # Search type scoping.
    assert "ledger" in rbac.allowed_search_types("finance")
    assert "users" not in rbac.allowed_search_types("finance")
    assert "determinations" in rbac.allowed_search_types("resolution_operator")
    assert "audit" in rbac.allowed_search_types("moderator")
    assert "ledger" not in rbac.allowed_search_types("moderator")
    assert set(rbac.ALL_SEARCH_TYPES) == rbac.allowed_search_types("owner")
    assert set(rbac.ALL_SEARCH_TYPES) == rbac.allowed_search_types("read_only")

    payload = rbac.role_definitions_payload()
    assert len(payload["role_definitions"]) == 12
    assert set(payload["step_up_actions"]) == {
        "emergency_stop",
        "role_assignment",
        "api_key_create",
        "automation_gate_enable",
        "adjustment_approve",
        "discovery_source_allowlist",
    }


def test_migration_25_admin_me_and_roles_endpoint(tmp_path):
    path, app = _setup_app(tmp_path)
    owner, _, _ = _make_admin(path, app, "0783000001", "owner", "Owner")

    con = db.connect(path)
    version = con.execute("SELECT MAX(version) FROM schema_migrations").fetchone()[0]
    cols = {r["name"] for r in con.execute("PRAGMA table_info(sessions)").fetchall()}
    con.close()
    assert version >= 25
    assert "admin_2fa_verified_at" in cols

    me = owner.get("/api/admin/me").json()
    assert "permissions" in me and "roles_assign" in me["permissions"]
    assert me["step_up_valid"] is True
    assert me["step_up_expires_at"] > time.time()
    assert me["step_up_ttl_seconds"] == 300

    roles_resp = owner.get("/api/admin/roles").json()
    assert len(roles_resp["roles"]) == 12
    assert len(roles_resp["target_roles"]) == 11
    assert roles_resp["legacy_roles"] == ["resolver"]
    assert len(roles_resp["role_definitions"]) == 12


def test_maker_checker_resolution_roles_enforced_server_side(tmp_path):
    path, app = _setup_app(tmp_path)
    owner, _, _ = _make_admin(path, app, "0783001001", "owner", "Owner")
    maker, _, _ = _make_admin(path, app, "0783001002", "resolution_operator", "Maker")
    checker, _, _ = _make_admin(path, app, "0783001003", "resolution_approver", "Checker")

    market_id = owner.get("/api/markets").json()[0]["id"]
    assert owner.post(f"/api/admin/markets/{market_id}/close").status_code == 200

    import base64
    from app.sources import rpl_official
    rpl_checklist = {k: True for k in rpl_official.RPL_CHECKLIST_KEYS}
    ev = maker.post(
        "/api/admin/evidence/capture",
        json={
            "source_url": "https://rwandapremierleague.rw/info/fixtures",
            "content_base64": base64.b64encode(b"<html><body>Official FT result</body></html>").decode("ascii"),
            "content_type": "text/html",
        },
    )
    assert ev.status_code == 200, ev.text
    raw_id = ev.json()["id"]

    # Checker cannot propose a determination.
    denied_propose = checker.post(
        f"/api/admin/markets/{market_id}/determine",
        json={
            "outcome": "yes",
            "observed_value": "Home: 2; Away: 1",
            "source_url": "https://rwandapremierleague.rw/info/fixtures",
            "evidence_copy": "Official published value",
            "raw_payload_id": raw_id,
            "checklist": rpl_checklist,
        },
    )
    assert denied_propose.status_code == 403

    # Maker proposes determination.
    proposed = maker.post(
        f"/api/admin/markets/{market_id}/determine",
        json={
            "outcome": "yes",
            "observed_value": "Home: 2; Away: 1",
            "source_url": "https://rwandapremierleague.rw/info/fixtures",
            "evidence_copy": "Official published value",
            "raw_payload_id": raw_id,
            "checklist": rpl_checklist,
        },
    )
    assert proposed.status_code == 200, proposed.text
    det_id = proposed.json()["id"]

    # Maker cannot approve or reject.
    assert maker.post(f"/api/admin/markets/{market_id}/determinations/{det_id}/approve").status_code == 403
    assert maker.post(
        f"/api/admin/markets/{market_id}/determinations/{det_id}/reject",
        json={"reason": "Nope"},
    ).status_code == 403

    # Checker approves maker's proposal cleanly.
    approved = checker.post(f"/api/admin/markets/{market_id}/determinations/{det_id}/approve")
    assert approved.status_code == 200, approved.text


def test_moderator_platform_admin_and_system_operator_boundaries(tmp_path):
    path, app = _setup_app(tmp_path)
    moderator, _, _ = _make_admin(path, app, "0783002001", "moderator", "Mod")
    sysop, _, _ = _make_admin(path, app, "0783002002", "system_operator", "SysOp")
    padmin, _, _ = _make_admin(path, app, "0783002003", "platform_admin", "PlatformAdmin")

    # Moderator: moderation queue + audit allowed; finance/roles/support inbox denied.
    assert moderator.get("/api/admin/moderation/queue").status_code == 200
    assert moderator.get("/api/admin/moderation/audit").status_code == 200
    assert moderator.get("/api/admin/ledger").status_code == 403
    assert moderator.get("/api/admin/support/messages").status_code == 403

    # System operator: health, API keys, webhooks allowed; role assignment & reconcile denied.
    assert sysop.get("/api/admin/health/postgres").status_code == 200
    assert sysop.get("/api/admin/api-keys").status_code == 200
    assert sysop.get("/api/admin/webhooks").status_code == 200
    assert sysop.post("/api/admin/reconcile").status_code == 403
    assert sysop.post("/api/admin/users/1/role", json={"role": "read_only"}).status_code == 403

    # Platform admin: users/markets/kyc/moderation/support allowed; reconcile & role assignment denied.
    assert padmin.get("/api/admin/v2/users").status_code == 200
    assert padmin.get("/api/admin/moderation/queue").status_code == 200
    assert padmin.get("/api/admin/support/messages").status_code == 200
    assert padmin.post("/api/admin/reconcile").status_code == 403
    assert padmin.post("/api/admin/users/1/role", json={"role": "read_only"}).status_code == 403


def test_step_up_totp_required_for_high_risk_actions(tmp_path):
    path, app = _setup_app(tmp_path)
    owner, owner_secret, _ = _make_admin(path, app, "0783003001", "owner", "Owner")
    target, _, _ = _make_admin(path, app, "0783003002", "read_only", "Target")
    target_id = target.get("/api/admin/me").json()["id"]

    # Expire step-up verification timestamp on all sessions for owner.
    con = db.connect(path)
    con.execute("UPDATE sessions SET admin_2fa_verified_at = ?", (time.time() - 600,))
    con.commit()
    con.close()

    me_expired = owner.get("/api/admin/me").json()
    assert me_expired["step_up_valid"] is False

    # High-risk actions fail with 403 step_up_required.
    for resp in (
        owner.post("/api/admin/risk/emergency-stop", json={"enabled": True, "reason": "Test emergency stop"}),
        owner.post(f"/api/admin/users/{target_id}/role", json={"role": "moderator", "reason": "Promote"}),
        owner.post("/api/admin/api-keys", json={"name": "CI", "scopes": ["markets:read"], "rate_limit": 60}),
    ):
        assert resp.status_code == 403, resp.text
        detail = resp.json().get("detail")
        assert isinstance(detail, dict) and detail.get("code") == "step_up_required"

    # Bad TOTP code fails step-up.
    assert owner.post("/api/admin/totp/step-up", json={"code": "000000"}).status_code in (400, 401, 403)

    # Valid TOTP code refreshes step-up window and allows high-risk actions.
    step_up = owner.post("/api/admin/totp/step-up", json={"code": main.totp_code(owner_secret)})
    assert step_up.status_code == 200, step_up.text
    assert step_up.json()["step_up_valid"] is True

    role_res = owner.post(
        f"/api/admin/users/{target_id}/role",
        json={"role": "moderator", "reason": "Assign community mod"},
    )
    assert role_res.status_code == 200, role_res.text

    audit = owner.get("/api/admin/v2/audit", params={"source": "admin", "action": "totp-step-up-verified"}).json()
    assert audit["page"]["total"] >= 1
