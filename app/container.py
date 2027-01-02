"""Shared application container and stateless FastAPI dependency providers (Stage 1)."""
from __future__ import annotations

import hashlib
import hmac
import ipaddress
import json
import secrets
import time
from typing import Any, Iterator

from fastapi import Depends, HTTPException, Request, Response

from . import (
    cache as cache_mod,
    db_core as db,
    payments,
    rbac,
    security,
    worker_callbacks,
)
from .config import Settings
from .platform.outbox import OutboxRelay
from .rate_limit import CacheRateLimiter, RateLimiter


def audit_admin(
    con: Any,
    actor_id: int | None,
    action: str,
    target_type: str,
    target_id: Any,
    details: Any,
    *,
    reason: str | None = None,
    outcome: str = "success",
    before: Any = None,
    after: Any = None,
    request_id: str | None = None,
) -> None:
    derived_reason = (
        reason
        if reason is not None
        else (details.get("reason") if isinstance(details, dict) else None)
    )
    con.execute(
        "INSERT INTO admin_audit "
        "(actor_id,action,target_type,target_id,details,created,"
        "reason,outcome,before_json,after_json,request_id) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        (
            actor_id,
            action,
            target_type,
            target_id,
            json.dumps(details),
            time.time(),
            derived_reason,
            outcome,
            json.dumps(before) if before is not None else None,
            json.dumps(after) if after is not None else None,
            request_id,
        ),
    )


class AppContainer:
    """Explicit composition container holding initialized runtime services."""

    def __init__(self, settings: Settings | None = None) -> None:
        self.settings: Settings = settings or Settings()
        self.cache: cache_mod.CacheClient = cache_mod.get_cache(self.settings.redis_url)
        self.rate_limiter: RateLimiter = CacheRateLimiter(self.cache)
        self.pay: Any = payments.provider(self.settings)
        self.outbox_relay: OutboxRelay = OutboxRelay(self.settings)
        self.worker_helpers: dict[str, Any] = worker_callbacks._build_worker_helpers(self.settings)

        self.trusted_proxy_hosts: set[str] = set()
        self.trusted_proxy_nets: list[Any] = []
        for raw_entry in (self.settings.trusted_proxies or "").split(","):
            entry = raw_entry.strip()
            if not entry:
                continue
            try:
                self.trusted_proxy_nets.append(ipaddress.ip_network(entry, strict=False))
            except ValueError:
                self.trusted_proxy_hosts.add(entry)

    def open_connection(self) -> Any:
        return db.open_connection(self.settings)

    def is_trusted_proxy(self, host: str) -> bool:
        if not host:
            return False
        if host in self.trusted_proxy_hosts:
            return True
        try:
            addr = ipaddress.ip_address(host)
        except ValueError:
            return False
        return any(addr in net for net in self.trusted_proxy_nets)

    def client_ip(self, request: Request) -> str:
        peer = request.client.host if request.client and request.client.host else ""
        if not self.is_trusted_proxy(peer):
            return peer
        forwarded = request.headers.get("x-forwarded-for", "")
        if forwarded:
            hops = [part.strip() for part in forwarded.split(",") if part.strip()]
            for hop in reversed(hops):
                if not self.is_trusted_proxy(hop):
                    return hop
            if hops:
                return hops[0]
        real_ip = request.headers.get("x-real-ip", "").strip()
        return real_ip or peer

    def extract_bearer_token(self, request: Request) -> str:
        auth = request.headers.get("Authorization", "").strip()
        if len(auth) > 7 and auth[:7].lower() == "bearer ":
            return auth[7:].strip()
        return ""

    def extract_session_token(self, request: Request) -> str:
        bearer = self.extract_bearer_token(request)
        if bearer:
            return bearer
        if request.headers.get("X-Session-Transport", "").strip().lower() == "bearer":
            return ""
        return request.cookies.get("session", "")

    def bearer_csrf_token(self, session_token: str) -> str:
        if not session_token:
            return ""
        key = f"{self.settings.id_pepper}:{self.settings.connector_secret_key}".encode("utf-8")
        return hmac.new(key, f"csrf:{session_token}".encode("utf-8"), hashlib.sha256).hexdigest()

    def request_is_https(self, request: Request | None) -> bool:
        if self.settings.cookie_secure:
            return True
        if request is None:
            return False
        if request.url.scheme == "https":
            return True
        proto = request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower()
        if proto == "https":
            return True
        origin = request.headers.get("origin", "").strip().lower()
        if origin.startswith("https://"):
            return True
        referer = request.headers.get("referer", "").strip().lower()
        return referer.startswith("https://")

    def set_app_cookie(
        self,
        response: Response,
        request: Request | None,
        name: str,
        value: str,
        *,
        httponly: bool,
        max_age: int,
    ) -> None:
        is_https = self.request_is_https(request)
        response.set_cookie(
            name,
            value,
            httponly=httponly,
            samesite="none" if is_https else "lax",
            secure=is_https,
            max_age=max_age,
        )
        if is_https:
            prefix = f"{name}=".encode("latin-1")
            updated = []
            for k, v in response.raw_headers:
                if (
                    k.lower() == b"set-cookie"
                    and v.startswith(prefix)
                    and b"partitioned" not in v.lower()
                ):
                    v = v + b"; Partitioned"
                updated.append((k, v))
            response.raw_headers[:] = updated

    def throttle(self, key: Any, limit: int = 8, window: int = 300) -> None:
        self.rate_limiter.enforce(key, limit=limit, window_seconds=window)

    def step_up_status(self, user: Any) -> dict[str, Any]:
        raw_ts = None
        try:
            raw_ts = user["admin_2fa_verified_at"]
        except (KeyError, IndexError):
            raw_ts = None
        verified_at = float(raw_ts) if raw_ts is not None else None
        ttl = int(self.settings.admin_step_up_ttl_seconds)
        expires_at = (verified_at + ttl) if verified_at is not None else None
        valid = bool(verified_at is not None and expires_at is not None and expires_at > time.time())
        return {
            "admin_2fa_verified_at": verified_at,
            "step_up_valid": valid,
            "step_up_expires_at": expires_at,
            "step_up_ttl_seconds": ttl,
        }

    def require_step_up(self, user: Any) -> None:
        status = self.step_up_status(user)
        if not status["step_up_valid"]:
            raise HTTPException(
                403,
                {
                    "detail": "Fresh TOTP step-up verification required for this action",
                    "code": "step_up_required",
                    "step_up_ttl_seconds": status["step_up_ttl_seconds"],
                },
            )

    def start_session(
        self,
        con: Any,
        response: Response,
        user_id: int,
        admin_2fa: bool = False,
        request: Request | None = None,
    ) -> str:
        token = secrets.token_urlsafe(32)
        now = time.time()
        ua = ""
        ip = ""
        if request is not None:
            ua = (request.headers.get("user-agent") or "")[:256]
            ip = self.client_ip(request)[:64]
        con.execute(
            "INSERT INTO sessions "
            "(token_hash,user_id,expires,admin_2fa_verified,admin_2fa_verified_at,created,user_agent,ip) "
            "VALUES (?,?,?,?,?,?,?,?)",
            (
                security.sha(token),
                user_id,
                now + 7 * 86400,
                int(admin_2fa),
                now if admin_2fa else None,
                now,
                ua,
                ip,
            ),
        )
        self.set_app_cookie(response, request, "session", token, httponly=True, max_age=7 * 86400)
        return token

    def optional_user(self, request: Request, con: Any) -> Any | None:
        token = self.extract_session_token(request)
        if not token:
            return None
        return con.execute(
            "SELECT u.*,s.admin_2fa_verified,s.admin_2fa_verified_at "
            "FROM sessions s JOIN users u ON u.id=s.user_id "
            "WHERE s.token_hash=? AND s.expires>?",
            (security.sha(token), time.time()),
        ).fetchone()

    def current_user(self, request: Request, con: Any) -> Any:
        user = self.optional_user(request, con)
        if not user:
            raise HTTPException(401, "Please sign in")
        return user

    def require_api_key(self, request: Request, con: Any) -> Any:
        token = request.headers.get("X-API-Key", "")
        if not token:
            raise HTTPException(401, "API key required")
        key = con.execute(
            "SELECT * FROM api_keys WHERE key_hash=? AND enabled=1",
            (security.sha(token),),
        ).fetchone()
        if not key:
            raise HTTPException(401, "Invalid API key")
        scopes = json.loads(key["scopes"])
        if "markets:read" not in scopes:
            raise HTTPException(403, "API key cannot read markets")
        minute = int(time.time() // 60)
        con.execute(
            "INSERT INTO api_key_usage (key_id,minute,count) VALUES (?,?,1) "
            "ON CONFLICT(key_id,minute) DO UPDATE SET count=count+1",
            (key["id"], minute),
        )
        count = con.execute(
            "SELECT count FROM api_key_usage WHERE key_id=? AND minute=?",
            (key["id"], minute),
        ).fetchone()[0]
        if count > key["rate_limit"]:
            raise HTTPException(429, "API key rate limit exceeded")
        con.execute("UPDATE api_keys SET last_used_at=? WHERE id=?", (time.time(), key["id"]))
        return key

    def audit(
        self,
        con: Any,
        actor_id: int | None,
        action: str,
        target_type: str,
        target_id: Any,
        details: Any,
        *,
        reason: str | None = None,
        outcome: str = "success",
        before: Any = None,
        after: Any = None,
        request_id: str | None = None,
    ) -> None:
        audit_admin(
            con,
            actor_id,
            action,
            target_type,
            target_id,
            details,
            reason=reason,
            outcome=outcome,
            before=before,
            after=after,
            request_id=request_id,
        )


def get_container(request: Request) -> AppContainer:
    container = getattr(request.app.state, "container", None)
    if container is not None:
        return container
    settings = getattr(request.app.state, "settings", None)
    if settings is None and hasattr(request.app.state, "db_path"):
        settings = Settings(db_path=str(request.app.state.db_path))
    if settings is None:
        raise RuntimeError("AppContainer has not been initialized on app.state")
    container = AppContainer(settings)
    request.app.state.container = container
    return container


def get_settings(container: AppContainer = Depends(get_container)) -> Settings:
    return container.settings


def get_rate_limiter(container: AppContainer = Depends(get_container)) -> RateLimiter:
    return container.rate_limiter


def get_db(container: AppContainer = Depends(get_container)) -> Iterator[Any]:
    con = container.open_connection()
    try:
        yield con
    finally:
        con.close()


def get_current_user(
    request: Request,
    con: Any = Depends(get_db),
    container: AppContainer = Depends(get_container),
) -> Any:
    return container.current_user(request, con)


def require_admin_roles(*roles: str):
    def dependency(user: Any = Depends(get_current_user)) -> Any:
        if not user["is_admin"]:
            raise HTTPException(403, "Admins only")
        if not user["totp_enabled"] or not user["totp_secret"]:
            raise HTTPException(403, "TOTP setup is required for every admin account")
        if not user["admin_2fa_verified"]:
            raise HTTPException(403, "TOTP verification is required for admin actions")
        if not rbac.role_allows(user["admin_role"], *roles):
            raise HTTPException(403, "Your admin role cannot perform this action")
        return user

    return dependency


def require_admin_totp_bootstrap():
    def dependency(user: Any = Depends(get_current_user)) -> Any:
        if not user["is_admin"]:
            raise HTTPException(403, "Admins only")
        return user

    return dependency


def require_admin_totp_enrolled():
    def dependency(user: Any = Depends(get_current_user)) -> Any:
        if not user["is_admin"]:
            raise HTTPException(403, "Admins only")
        if not user["totp_enabled"] or not user["totp_secret"]:
            raise HTTPException(403, "TOTP setup is required for step-up verification")
        return user

    return dependency


def get_api_key_auth(
    request: Request,
    con: Any = Depends(get_db),
    container: AppContainer = Depends(get_container),
) -> Any:
    return container.require_api_key(request, con)
