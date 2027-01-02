"""Account authentication, admin TOTP/step-up, KYC, limits, and session routes."""
from __future__ import annotations

import datetime as dt
import hmac
import re
import secrets
import time
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from .. import db_core as db, engine, rbac, sms
from ..config import Settings
from ..platform.db import dialect
from ..container import (
    AppContainer,
    audit_admin,
    get_container,
    get_current_user,
    get_db,
    get_settings,
    require_admin_totp_bootstrap,
    require_admin_totp_enrolled,
)
from ..schemas import (
    AdminLogin,
    Amount,
    Exclude,
    Kyc,
    Login,
    PasswordResetConfirm,
    PasswordResetRequest,
    PhoneVerification,
    PushUnsubscribe,
    Register,
    TotpEnable,
    TotpStepUp,
)
from ..security import (
    check_password,
    hash_password,
    normalise_phone,
    sha,
    totp_secret,
    verify_totp,
)

router = APIRouter()


@router.post("/api/register")
def register(
    body: Register,
    request: Request,
    response: Response,
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
    container: AppContainer = Depends(get_container),
):
    container.throttle(("register", container.client_ip(request)), limit=10, window=3600)
    if not body.adult:
        raise HTTPException(400, "You must be 18 or older")
    phone = normalise_phone(body.phone)
    pw = hash_password(body.password)
    with db.tx(con):
        if con.execute("SELECT 1 FROM users WHERE phone=?", (phone,)).fetchone():
            raise HTTPException(400, "That number already has an account")
        uid = con.execute(
            "INSERT INTO users (phone, name, pw_hash, deposit_limit, created) VALUES (?,?,?,?,?)",
            (phone, body.name.strip(), pw, settings.daily_deposit_limit, time.time()),
        ).lastrowid
        if settings.signup_bonus:
            db.post(con, settings.signup_bonus, "signup", user_id=uid)
            db.post(con, -settings.signup_bonus, "signup", account="external")
        session_token = container.start_session(con, response, uid, request=request)
    return {
        "ok": True,
        "session_token": session_token,
        "csrf_token": container.bearer_csrf_token(session_token),
    }


@router.post("/api/login")
def login(
    body: Login,
    request: Request,
    response: Response,
    con: Any = Depends(get_db),
    container: AppContainer = Depends(get_container),
):
    phone = normalise_phone(body.phone)
    container.throttle(("login", phone))
    container.throttle(("login-ip", container.client_ip(request)), limit=30)
    user = con.execute("SELECT * FROM users WHERE phone=?", (phone,)).fetchone()
    if not user or not check_password(body.password, user["pw_hash"]):
        raise HTTPException(401, "Wrong number or password")
    if user["is_admin"]:
        raise HTTPException(403, "Admin accounts must use the admin login")
    session_token = container.start_session(con, response, user["id"], request=request)
    return {
        "ok": True,
        "session_token": session_token,
        "csrf_token": container.bearer_csrf_token(session_token),
    }


@router.post("/api/phone-verification/start")
def start_phone_verification(
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
    container: AppContainer = Depends(get_container),
):
    if user["is_admin"]:
        raise HTTPException(403, "Admin accounts cannot use phone verification")
    container.throttle(("phone-verify", user["phone"]), limit=5, window=3600)
    try:
        sms_adapter = sms.provider(settings.sms_provider)
    except sms.SmsNotConfiguredError as exc:
        raise HTTPException(503, f"SMS provider is not configured: {exc}")
    is_fake = isinstance(sms_adapter, sms.FakeSms)
    if is_fake and settings.mode != "play":
        raise HTTPException(503, "Real SMS provider is required outside play mode")
    if is_fake and not settings.expose_demo_codes:
        raise HTTPException(
            503,
            "Phone verification by SMS is not configured (set SMS_PROVIDER=pindo or africastalking, or EXPOSE_DEMO_CODES=1 in play mode)",
        )
    code = f"{secrets.randbelow(1_000_000):06d}"
    message = f"Your Esekoko verification code is {code}. It expires in 10 minutes."
    try:
        delivery = sms_adapter.send(user["phone"], message)
    except sms.SmsNotConfiguredError as exc:
        raise HTTPException(503, f"SMS provider is not configured: {exc}")
    except Exception as exc:
        raise HTTPException(502, f"Failed to send verification SMS: {exc}")
    with db.tx(con):
        con.execute(
            "UPDATE users SET verification_code_hash=?,verification_expires=? WHERE id=?",
            (sha(code), time.time() + 600, user["id"]),
        )
    result: dict[str, Any] = {
        "ok": True,
        "provider": delivery.get("provider", settings.sms_provider),
        "simulated": bool(delivery.get("simulated", is_fake)),
    }
    if is_fake and settings.mode == "play" and settings.expose_demo_codes:
        result["code"] = code
    return result


@router.post("/api/phone-verification/verify")
def verify_phone(
    body: PhoneVerification,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    if user["is_admin"]:
        raise HTTPException(403, "Admin accounts cannot use phone verification")
    fresh = con.execute(
        "SELECT verification_code_hash,verification_expires FROM users WHERE id=?",
        (user["id"],),
    ).fetchone()
    if (
        not fresh["verification_code_hash"]
        or fresh["verification_expires"] <= time.time()
        or not hmac.compare_digest(fresh["verification_code_hash"], sha(body.code))
    ):
        raise HTTPException(409, "Verification code is missing or expired")
    with db.tx(con):
        con.execute(
            "UPDATE users SET phone_verified=1,verification_code_hash=NULL,"
            "verification_expires=NULL WHERE id=?",
            (user["id"],),
        )
    return {"ok": True}


@router.post("/api/password-reset/request")
def password_reset_request(
    body: PasswordResetRequest,
    request: Request,
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
    container: AppContainer = Depends(get_container),
):
    phone = normalise_phone(body.phone)
    container.throttle(("password-reset", phone), limit=5, window=3600)
    try:
        sms_adapter = sms.provider(settings.sms_provider)
    except sms.SmsNotConfiguredError as exc:
        raise HTTPException(503, f"SMS provider is not configured: {exc}")
    is_fake = isinstance(sms_adapter, sms.FakeSms)
    if is_fake and settings.mode != "play":
        raise HTTPException(503, "Real SMS provider is required outside play mode")
    if is_fake and not settings.expose_demo_codes:
        raise HTTPException(
            503,
            "Password reset by SMS is not configured (set SMS_PROVIDER=pindo or africastalking, or EXPOSE_DEMO_CODES=1 in play mode)",
        )
    user = con.execute("SELECT id,is_admin FROM users WHERE phone=?", (phone,)).fetchone()
    if not user or user["is_admin"]:
        return {"ok": True, "provider": settings.sms_provider, "simulated": is_fake}
    token = secrets.token_urlsafe(24)
    message = f"Your Esekoko password reset code is {token}. It expires in 15 minutes."
    try:
        delivery = sms_adapter.send(phone, message)
    except sms.SmsNotConfiguredError as exc:
        raise HTTPException(503, f"SMS provider is not configured: {exc}")
    except Exception as exc:
        raise HTTPException(502, f"Failed to send password reset SMS: {exc}")
    with db.tx(con):
        con.execute(
            "UPDATE users SET password_reset_token_hash=?,password_reset_expires=? WHERE id=?",
            (sha(token), time.time() + 900, user["id"]),
        )
    result: dict[str, Any] = {
        "ok": True,
        "provider": delivery.get("provider", settings.sms_provider),
        "simulated": bool(delivery.get("simulated", is_fake)),
    }
    if is_fake and settings.mode == "play" and settings.expose_demo_codes:
        result["token"] = token
    return result


@router.post("/api/password-reset/confirm")
def password_reset_confirm(
    body: PasswordResetConfirm,
    con: Any = Depends(get_db),
):
    user = con.execute(
        "SELECT id,is_admin,password_reset_token_hash,password_reset_expires "
        "FROM users WHERE password_reset_token_hash=?",
        (sha(body.token.strip()),),
    ).fetchone()
    if user and user["is_admin"]:
        raise HTTPException(403, "Admin accounts cannot use password reset")
    if (
        not user
        or not user["password_reset_expires"]
        or user["password_reset_expires"] <= time.time()
    ):
        raise HTTPException(409, "Reset token is missing or expired")
    pw_hash = hash_password(body.password)
    with db.tx(con):
        con.execute(
            "UPDATE users SET pw_hash=?,password_reset_token_hash=NULL,"
            "password_reset_expires=NULL WHERE id=?",
            (pw_hash, user["id"]),
        )
        con.execute("DELETE FROM sessions WHERE user_id=?", (user["id"],))
    return {"ok": True}


@router.post("/api/admin/login")
def admin_login(
    body: AdminLogin,
    request: Request,
    response: Response,
    con: Any = Depends(get_db),
    container: AppContainer = Depends(get_container),
):
    phone = normalise_phone(body.phone)
    container.throttle(("admin-login", phone))
    container.throttle(("admin-login-ip", container.client_ip(request)), limit=20)
    user = con.execute("SELECT * FROM users WHERE phone=?", (phone,)).fetchone()
    if not user or not user["is_admin"] or not check_password(body.password, user["pw_hash"]):
        raise HTTPException(401, "Wrong number or password")
    if not user["totp_enabled"] or not user["totp_secret"]:
        session_token = container.start_session(
            con, response, user["id"], admin_2fa=False, request=request
        )
        return {
            "ok": True,
            "role": user["admin_role"],
            "totp_setup_required": True,
            "session_token": session_token,
            "csrf_token": container.bearer_csrf_token(session_token),
        }
    if not body.totp_code:
        raise HTTPException(401, "TOTP code required")
    if not verify_totp(user["totp_secret"], body.totp_code):
        raise HTTPException(401, "Wrong TOTP code")
    session_token = container.start_session(
        con, response, user["id"], admin_2fa=True, request=request
    )
    return {
        "ok": True,
        "role": user["admin_role"],
        "session_token": session_token,
        "csrf_token": container.bearer_csrf_token(session_token),
    }


@router.get("/api/admin/me")
def admin_me(
    user: Any = Depends(get_current_user),
    container: AppContainer = Depends(get_container),
):
    if not user["is_admin"]:
        raise HTTPException(403, "Admins only")
    if user["totp_enabled"] and not user["admin_2fa_verified"]:
        raise HTTPException(403, "TOTP verification is required for admin actions")
    return {
        "id": user["id"],
        "name": user["name"],
        "phone": user["phone"],
        "role": user["admin_role"],
        "totp_enabled": bool(user["totp_enabled"]),
        "permissions": rbac.role_capabilities(user["admin_role"]),
        **container.step_up_status(user),
    }


@router.post("/api/admin/totp/setup")
def totp_setup(
    user: Any = Depends(require_admin_totp_bootstrap()),
    con: Any = Depends(get_db),
):
    if user["totp_enabled"]:
        raise HTTPException(409, "TOTP is already enabled")
    secret = totp_secret()
    with db.tx(con):
        con.execute("UPDATE users SET totp_secret=? WHERE id=?", (secret, user["id"]))
    uri = f"otpauth://totp/Esekoko:{user['phone']}?secret={secret}&issuer=Esekoko"
    return {"secret": secret, "uri": uri}


@router.post("/api/admin/totp/enable")
def totp_enable(
    body: TotpEnable,
    user: Any = Depends(require_admin_totp_bootstrap()),
    con: Any = Depends(get_db),
):
    if user["totp_enabled"]:
        if not body.replace:
            return {"ok": True, "already_enabled": True}
        if not user["totp_secret"] or not verify_totp(user["totp_secret"], body.code):
            raise HTTPException(401, "Current TOTP code required to replace secret")
        secret = totp_secret()
        with db.tx(con):
            con.execute("UPDATE users SET totp_secret=? WHERE id=?", (secret, user["id"]))
        uri = f"otpauth://totp/Esekoko:{user['phone']}?secret={secret}&issuer=Esekoko"
        return {"ok": True, "replacement_required": True, "secret": secret, "uri": uri}
    if not user["totp_secret"] or not verify_totp(user["totp_secret"], body.code):
        raise HTTPException(401, "Wrong TOTP code")
    with db.tx(con):
        now = time.time()
        con.execute("UPDATE users SET totp_enabled=1 WHERE id=?", (user["id"],))
        con.execute(
            "UPDATE sessions SET admin_2fa_verified=1, admin_2fa_verified_at=? "
            "WHERE user_id=? AND expires>?",
            (now, user["id"], now),
        )
        audit_admin(con, user["id"], "totp-enabled", "admin", user["id"], {"role": user["admin_role"]})
    return {"ok": True}


@router.post("/api/admin/totp/step-up")
def totp_step_up(
    body: TotpStepUp,
    request: Request,
    user: Any = Depends(require_admin_totp_enrolled()),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
    container: AppContainer = Depends(get_container),
):
    container.throttle(("admin-step-up", user["id"]), limit=10)
    if not verify_totp(user["totp_secret"], body.code):
        raise HTTPException(401, "Wrong TOTP code")
    token_hash = sha(container.extract_session_token(request))
    now = time.time()
    with db.tx(con):
        con.execute(
            "UPDATE sessions SET admin_2fa_verified=1, admin_2fa_verified_at=? "
            "WHERE token_hash=? AND user_id=?",
            (now, token_hash, user["id"]),
        )
        audit_admin(
            con,
            user["id"],
            "totp-step-up-verified",
            "admin",
            user["id"],
            {"role": user["admin_role"]},
        )
    ttl = int(settings.admin_step_up_ttl_seconds)
    return {
        "ok": True,
        "admin_2fa_verified_at": now,
        "step_up_valid": True,
        "step_up_expires_at": now + ttl,
        "step_up_ttl_seconds": ttl,
    }


@router.post("/api/logout")
def logout(
    request: Request,
    response: Response,
    body: PushUnsubscribe | None = None,
    con: Any = Depends(get_db),
    container: AppContainer = Depends(get_container),
):
    raw_token = container.extract_session_token(request)
    token_hash = sha(raw_token)
    with db.tx(con):
        session = con.execute(
            "SELECT user_id FROM sessions WHERE token_hash=?",
            (token_hash,),
        ).fetchone()
        if body is not None and session:
            con.execute(
                "DELETE FROM push_subscriptions WHERE user_id=? AND endpoint=?",
                (session["user_id"], body.endpoint),
            )
        con.execute("DELETE FROM sessions WHERE token_hash=?", (token_hash,))
    if not raw_token or raw_token == request.cookies.get("session", ""):
        response.delete_cookie("session")
    return {"ok": True}


@router.get("/api/me")
def me(
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    uid = user["id"]
    if user["is_admin"]:
        return {
            "id": user["id"],
            "name": user["name"],
            "phone": user["phone"],
            "balance": 0,
            "available": 0,
            "kyc_status": "not_applicable",
            "deposit_limit": 0,
            "excluded_until": 0,
            "is_admin": 1,
            "admin_role": user["admin_role"],
            "phone_verified": 1,
            "positions": [],
            "orders": [],
            "history": [],
            "payments": [],
        }
    positions_raw = con.execute(
        "SELECT p.*, m.title,m.title_rw,m.title_en,m.title_fr,m.status,m.outcome,m.evidence,"
        "m.yes_label_en,m.yes_label_fr,m.yes_label_rw,m.no_label_en,m.no_label_fr,m.no_label_rw,"
        "m.yes_condition_en,m.yes_condition_fr,m.yes_condition_rw,"
        "m.no_condition_en,m.no_condition_fr,m.no_condition_rw,"
        "m.short_label_en,m.short_label_fr,m.short_label_rw "
        "FROM positions p JOIN markets m ON m.id=p.market_id "
        "WHERE p.user_id=? AND (p.yes>0 OR p.no>0)",
        (uid,),
    ).fetchall()
    positions = []
    for r in positions_raw:
        pd = dict(r)
        yf = pd.get("yes_fee_total")
        nf = pd.get("no_fee_total")
        yc = pd.get("yes_cost_total")
        nc = pd.get("no_cost_total")
        pd["yes_cost_incl_fee"] = (yc + yf) if (yc is not None and yf is not None) else yc
        pd["no_cost_incl_fee"] = (nc + nf) if (nc is not None and nf is not None) else nc
        positions.append(pd)
    orders = con.execute(
        "SELECT o.id,o.market_id,o.side,o.price,o.remaining,o.created,"
        "m.title,m.title_rw,m.title_en,m.title_fr,"
        "m.yes_label_en,m.yes_label_fr,m.yes_label_rw,m.no_label_en,m.no_label_fr,m.no_label_rw,"
        "m.short_label_en,m.short_label_fr,m.short_label_rw "
        "FROM orders o "
        "JOIN markets m ON m.id=o.market_id WHERE o.user_id=? AND o.status='open' ORDER BY o.id DESC",
        (uid,),
    ).fetchall()
    history = con.execute(
        "SELECT amount, kind, created FROM ledger WHERE user_id=? AND account='user' "
        "ORDER BY id DESC LIMIT 40",
        (uid,),
    ).fetchall()
    pay_cols = dialect.table_columns(con, "payments")
    pay_select = (
        "id, direction, amount, status, rail, account_hint, created"
        if "rail" in pay_cols and "account_hint" in pay_cols
        else "id, direction, amount, status, created"
    )
    pending = con.execute(
        f"SELECT {pay_select} FROM payments WHERE user_id=? ORDER BY id DESC LIMIT 20",
        (uid,),
    ).fetchall()
    deposited_today = con.execute(
        "SELECT COALESCE(SUM(amount),0) FROM payments "
        "WHERE user_id=? AND direction='deposit' AND status<>'failed' AND created>?",
        (uid, time.time() - 86400),
    ).fetchone()[0]
    return {
        **{
            k: user[k]
            for k in (
                "id",
                "name",
                "phone",
                "balance",
                "kyc_status",
                "deposit_limit",
                "excluded_until",
                "is_admin",
                "admin_role",
                "phone_verified",
            )
        },
        "available": user["balance"] - engine.reserved(con, uid, settings.fee_per_contract),
        "deposited_today": int(deposited_today or 0),
        "positions": positions,
        "orders": [dict(r) for r in orders],
        "history": [dict(r) for r in history],
        "payments": [dict(r) for r in pending],
    }


@router.post("/api/kyc")
def kyc(
    body: Kyc,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    nid = re.sub(r"\s", "", body.national_id)
    if not re.fullmatch(r"\d{16}", nid) or int(nid[1:5]) != body.birth_date.year:
        raise HTTPException(400, "ID number and birth date do not match")
    today, b = dt.date.today(), body.birth_date
    if today.year - b.year - ((today.month, today.day) < (b.month, b.day)) < 18:
        raise HTTPException(400, "You must be 18 or older")
    if user["kyc_status"] == "verified":
        raise HTTPException(400, "Already verified")
    digest = hmac.new(settings.id_pepper.encode(), nid.encode(), "sha256").hexdigest()
    status = "verified" if settings.kyc_auto_approve else "pending"
    with db.tx(con):
        if con.execute(
            "SELECT 1 FROM users WHERE nid_hash=? AND id<>?",
            (digest, user["id"]),
        ).fetchone():
            raise HTTPException(400, "That ID is already linked to an account")
        con.execute(
            "UPDATE users SET kyc_status=?, nid_hash=?, nid_last4=? WHERE id=?",
            (status, digest, nid[-4:], user["id"]),
        )
    return {"status": status}


@router.post("/api/limits/deposit")
def set_limit(
    body: Amount,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    with db.tx(con):
        now = con.execute("SELECT deposit_limit FROM users WHERE id=?", (user["id"],)).fetchone()[0]
        if body.amount > now:
            raise HTTPException(400, "You can lower your limit here. Ask support to raise it.")
        con.execute("UPDATE users SET deposit_limit=? WHERE id=?", (body.amount, user["id"]))
    return {"ok": True}


@router.post("/api/limits/exclude")
def exclude(
    body: Exclude,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    with db.tx(con):
        con.execute(
            "UPDATE users SET excluded_until=MAX(excluded_until, ?) WHERE id=?",
            (time.time() + body.days * 86400, user["id"]),
        )
        engine.cancel_all(con, user["id"])
    return {"ok": True}


@router.get("/api/sessions")
def list_sessions(
    request: Request,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
    container: AppContainer = Depends(get_container),
):
    current_hash = sha(container.extract_session_token(request))
    now = time.time()
    rows = con.execute(
        "SELECT rowid AS id, token_hash, created, expires, user_agent, ip, admin_2fa_verified "
        "FROM sessions WHERE user_id=? AND expires>? ORDER BY COALESCE(created, expires) DESC",
        (user["id"], now),
    ).fetchall()
    return [
        {
            "id": r["id"],
            "created": r["created"],
            "expires": r["expires"],
            "user_agent": r["user_agent"] or "",
            "ip": r["ip"] or "",
            "admin_2fa_verified": bool(r["admin_2fa_verified"]),
            "current": hmac.compare_digest(r["token_hash"], current_hash),
        }
        for r in rows
    ]


@router.delete("/api/sessions/{session_id}")
def revoke_session(
    session_id: int,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    with db.tx(con):
        cur = con.execute(
            "DELETE FROM sessions WHERE rowid=? AND user_id=?",
            (session_id, user["id"]),
        )
        if cur.rowcount != 1:
            raise HTTPException(404, "Session not found")
    return {"ok": True}


@router.delete("/api/sessions")
def revoke_all_sessions(
    request: Request,
    response: Response,
    keep_current: int = 0,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
    container: AppContainer = Depends(get_container),
):
    raw_token = container.extract_session_token(request)
    current_hash = sha(raw_token)
    with db.tx(con):
        if keep_current:
            cur = con.execute(
                "DELETE FROM sessions WHERE user_id=? AND token_hash<>?",
                (user["id"], current_hash),
            )
        else:
            cur = con.execute("DELETE FROM sessions WHERE user_id=?", (user["id"],))
            if not raw_token or raw_token == request.cookies.get("session", ""):
                response.delete_cookie("session")
    return {"ok": True, "revoked": cur.rowcount}
