"""HTTP API and React web app."""
import asyncio
import base64
import csv
import datetime as dt
import hashlib
import hmac
import json
import logging
import os
import re
import secrets
import time
import uuid
from io import StringIO
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlparse

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import backups, branding, connectors, db, engine, lifecycle, payments, seed, sources
from .sources import sportscore
from .config import Settings
from .logging import configure_logging

FRONTEND_DIST = Path(__file__).resolve().parent.parent / "frontend" / "dist"
log = logging.getLogger("isoko")


class Register(BaseModel):
    phone: str
    name: str = Field(min_length=2, max_length=60)
    password: str = Field(min_length=8, max_length=100)
    adult: bool


class Login(BaseModel):
    phone: str
    password: str = Field(max_length=100)


class PhoneVerification(BaseModel):
    code: str = Field(min_length=6, max_length=6)


class PasswordResetRequest(BaseModel):
    phone: str


class PasswordResetConfirm(BaseModel):
    token: str = Field(min_length=20, max_length=200)
    password: str = Field(min_length=8, max_length=100)


class AdminLogin(BaseModel):
    phone: str
    password: str = Field(max_length=100)
    totp_code: str | None = Field(default=None, max_length=6)


class TotpEnable(BaseModel):
    code: str = Field(min_length=6, max_length=6)
    replace: bool = False


class RoleAssignment(BaseModel):
    role: str
    reason: str = Field(min_length=5, max_length=1000)


class UserLimit(BaseModel):
    deposit_limit: int = Field(ge=100, le=100_000_000)
    reason: str = Field(min_length=5, max_length=1000)


class SuspendUser(BaseModel):
    days: int = Field(ge=0, le=3650)
    reason: str = Field(min_length=5, max_length=1000)


class RiskLimit(BaseModel):
    user_id: int
    market_id: int
    position_limit: int = Field(ge=1, le=100_000)
    reason: str = Field(min_length=5, max_length=1000)


class EmergencyStop(BaseModel):
    enabled: bool
    reason: str = Field(min_length=5, max_length=1000)


class LogoSetting(BaseModel):
    enabled: bool


class ConnectorSave(BaseModel):
    type: str
    name: str = Field(min_length=2, max_length=100)
    enabled: bool = False
    config: dict


class ConnectorUpdate(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    enabled: bool
    config: dict


class DataSourceSave(BaseModel):
    source_key: str
    name: str = Field(min_length=2, max_length=100)
    enabled: bool = False
    config: dict
    request_limit: int = Field(default=3000, ge=1)


class WebhookSave(BaseModel):
    url: str
    secret: str = Field(min_length=16, max_length=1000)
    event_types: list[str]


class ApiKeyCreate(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    scopes: list[str] = ["markets:read"]
    rate_limit: int = Field(default=60, ge=1, le=10_000)


class Kyc(BaseModel):
    national_id: str
    birth_date: dt.date


class Order(BaseModel):
    market_id: int
    side: str
    price: int
    qty: int


class Quote(BaseModel):
    market_id: int
    side: str
    amount: int = Field(ge=100, le=5_000_000)
    max_price: int = Field(ge=1, le=99)


class QuickBet(Quote):
    pass


class Cashout(BaseModel):
    market_id: int
    side: str
    qty: int = Field(ge=1, le=engine.MAX_QTY)


class Amount(BaseModel):
    amount: int = Field(ge=100, le=5_000_000)


class Exclude(BaseModel):
    days: int = Field(ge=1, le=3650)


class NewMarket(BaseModel):
    category: str
    title: str = Field(min_length=10, max_length=160)
    rules: str = Field(min_length=20, max_length=2000)
    title_rw: str = Field(default="", max_length=160)
    title_en: str = Field(default="", max_length=160)
    title_fr: str = Field(default="", max_length=160)
    rules_rw: str = Field(default="", max_length=2000)
    rules_en: str = Field(default="", max_length=2000)
    rules_fr: str = Field(default="", max_length=2000)
    source: str = Field(min_length=3, max_length=200)
    closes_at: float
    event_id: int | None = None
    opens_at: float = 0
    expected_publication_at: float | None = None
    latest_determination_at: float | None = None
    delay_policy: str = Field(default="Follow the published market rules.", max_length=1000)
    revision_policy: str = Field(
        default="Use the first official publication unless the rules say otherwise.", max_length=1000)
    cancellation_policy: str = Field(
        default="Void if cancelled unless the rules define another outcome.", max_length=1000)


class CloneMarket(BaseModel):
    opens_at: float
    closes_at: float


class MarketImport(BaseModel):
    csv_text: str = Field(min_length=20, max_length=1_000_000)


class ScheduleMarket(BaseModel):
    opens_at: float
    closes_at: float


class DeterminationProposal(BaseModel):
    outcome: str
    observed_value: str = Field(min_length=1, max_length=1000)
    source_url: str = Field(min_length=8, max_length=2000)
    evidence_copy: str = Field(min_length=10, max_length=20_000)


class Clarification(BaseModel):
    text: str = Field(min_length=5, max_length=2000)
    text_rw: str = Field(default="", max_length=2000)
    text_en: str = Field(default="", max_length=2000)
    text_fr: str = Field(default="", max_length=2000)


class Dispute(BaseModel):
    reason: str = Field(min_length=10, max_length=2000)


class DisputeDecision(BaseModel):
    action: str
    reason: str = Field(min_length=5, max_length=1000)


class ReviewReason(BaseModel):
    reason: str = Field(min_length=5, max_length=1000)


class Adjustment(BaseModel):
    user_id: int
    amount: int = Field(ge=-5_000_000, le=5_000_000)
    reason: str = Field(min_length=10, max_length=1000)


class NewEvent(BaseModel):
    category: str
    title: str = Field(min_length=5, max_length=160)
    title_rw: str = Field(default="", max_length=160)
    title_en: str = Field(default="", max_length=160)
    title_fr: str = Field(default="", max_length=160)
    description: str = Field(default="", max_length=1000)
    description_rw: str = Field(default="", max_length=1000)
    description_en: str = Field(default="", max_length=1000)
    description_fr: str = Field(default="", max_length=1000)
    mutually_exclusive: bool = False


class LiquidityMarket(BaseModel):
    market_id: int
    fair_price: int = Field(ge=2, le=98)
    spread: int = Field(ge=2, le=98)
    size: int = Field(ge=1, le=10_000)
    inventory_cap: int = Field(ge=1, le=100_000)
    max_loss: int = Field(ge=1, le=100_000_000)


class LiquiditySwitch(BaseModel):
    enabled: bool


class BulkGamePublish(BaseModel):
    game_ids: list[int] = Field(min_length=1, max_length=100)
    fair_price: int = Field(ge=2, le=98)
    spread: int = Field(ge=2, le=98)
    size: int = Field(ge=1, le=10_000)
    inventory_cap: int = Field(ge=1, le=100_000)
    max_loss: int = Field(ge=1, le=100_000_000)


class DeterminationApprovalItem(BaseModel):
    market_id: int
    determination_id: int


class BulkDeterminationApproval(BaseModel):
    items: list[DeterminationApprovalItem] = Field(min_length=1, max_length=100)


class LivePositionCap(BaseModel):
    position_limit: int = Field(ge=1, le=100_000)


def normalise_phone(raw):
    digits = re.sub(r"\D", "", raw)
    if digits.startswith("0"):
        digits = "25" + digits
    if not re.fullmatch(r"2507[2389]\d{7}", digits):
        raise HTTPException(400, "Enter a Rwandan mobile number, like 078 123 4567")
    return digits


def hash_password(password, salt=None):
    salt = salt or secrets.token_bytes(16)
    key = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return f"{salt.hex()}${key.hex()}"


def check_password(password, stored):
    salt = bytes.fromhex(stored.split("$")[0])
    return hmac.compare_digest(hash_password(password, salt), stored)


def sha(text):
    return hashlib.sha256(text.encode()).hexdigest()


def totp_secret():
    return base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")


def totp_code(secret, timestamp=None):
    padded = secret + "=" * (-len(secret) % 8)
    key = base64.b32decode(padded)
    counter = int((timestamp or time.time()) // 30)
    digest = hmac.new(key, counter.to_bytes(8, "big"), hashlib.sha1).digest()
    offset = digest[-1] & 15
    value = int.from_bytes(digest[offset:offset + 4], "big") & 0x7fffffff
    return f"{value % 1_000_000:06d}"


def verify_totp(secret, code, timestamp=None):
    now = timestamp or time.time()
    return any(
        hmac.compare_digest(totp_code(secret, now + step * 30), code)
        for step in (-1, 0, 1)
    )


def create_app(settings=None):
    s = settings or Settings()
    s.validate()
    configure_logging()
    db.init(s.db_path, s.mode)
    seed.markets(s.db_path)
    pay = payments.provider(s)
    next_backup = time.time() + s.backup_interval_seconds

    def reset_data_source_jobs_for_startup():
        con = db.connect(s.db_path)
        try:
            now = time.time()
            con.execute(
                "UPDATE sync_jobs SET next_run=?,lease_owner=NULL,lease_expiry=NULL "
                "WHERE job_type='live'",
                (now,))
            con.commit()
        finally:
            con.close()

    @asynccontextmanager
    async def lifespan(app):
        reset_data_source_jobs_for_startup()
        task = asyncio.create_task(lifecycle_worker())
        app.state.lifecycle_task = task
        try:
            yield
        finally:
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass

    app = FastAPI(title=branding.BRAND["name"], docs_url=None if s.mode == "real" else "/docs",
                  redoc_url=None, lifespan=lifespan)
    attempts = defaultdict(deque)

    def error_code(status_code):
        return {
            401: "auth_required",
            403: "permission_denied",
            404: "not_found",
            409: "conflict",
            422: "invalid_request",
            429: "rate_limited",
        }.get(status_code, "server_error" if status_code >= 500 else "request_failed")

    @app.exception_handler(HTTPException)
    def http_error(request, exc):
        return JSONResponse(
            {"detail": exc.detail, "code": error_code(exc.status_code)},
            status_code=exc.status_code,
            headers=exc.headers,
        )

    @app.exception_handler(RequestValidationError)
    def validation_error(request, exc):
        return JSONResponse(
            {"detail": jsonable_encoder(exc.errors()), "code": "invalid_request"},
            status_code=422,
        )

    @app.exception_handler(engine.TradeError)
    def trade_error(request, exc):
        return JSONResponse(
            {"detail": str(exc), "code": "trade_error"},
            status_code=400,
        )

    @app.exception_handler(Exception)
    def unexpected_error(request, exc):
        log.error(
            "Unhandled API error",
            exc_info=(type(exc), exc, exc.__traceback__),
        )
        return JSONResponse(
            {"detail": "Internal server error", "code": "server_error"},
            status_code=500,
        )

    @app.middleware("http")
    async def security_headers(request, call_next):
        request_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex
        started = time.perf_counter()
        status = 500
        if (s.csrf_required and request.method in ("POST", "PUT", "PATCH", "DELETE")
                and request.url.path.startswith("/api/")
                and request.url.path != "/api/csrf"):
            cookie = request.cookies.get("csrf", "")
            header = request.headers.get("X-CSRF-Token", "")
            if not cookie or not header or not hmac.compare_digest(cookie, header):
                response = JSONResponse(
                    {"detail": "CSRF token required", "code": "permission_denied"},
                    status_code=403,
                )
                response.headers["X-Request-ID"] = request_id
                response.headers["X-Content-Type-Options"] = "nosniff"
                response.headers["X-Frame-Options"] = "DENY"
                response.headers["Referrer-Policy"] = "same-origin"
                response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
                response.headers["Content-Security-Policy"] = (
                    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                    "img-src 'self' data:; connect-src 'self'; font-src 'self'; "
                    "frame-ancestors 'none'; base-uri 'self'; form-action 'self'")
                log.info(
                    "request_complete",
                    extra={"request_id": request_id, "method": request.method,
                           "path": request.url.path, "status": 403,
                           "duration_ms": round((time.perf_counter() - started) * 1000, 2)},
                )
                return response
        if (request.method in ("POST", "PUT", "PATCH", "DELETE")
                and request.url.path.startswith("/api/")
                and request.url.path != "/api/csrf"):
            throttle(("api-write-ip", request.client.host), limit=60, window=60)
        try:
            response = await call_next(request)
            status = response.status_code
        finally:
            duration_ms = round((time.perf_counter() - started) * 1000, 2)
            log.info(
                "request_complete",
                extra={"request_id": request_id, "method": request.method,
                       "path": request.url.path, "status": status,
                       "duration_ms": duration_ms},
            )
        response.headers["X-Request-ID"] = request_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "same-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
            "img-src 'self' data:; connect-src 'self'; font-src 'self'; "
            "frame-ancestors 'none'; base-uri 'self'; form-action 'self'")
        if s.cookie_secure:
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        return response

    def conn():
        con = db.connect(s.db_path)
        try:
            yield con
        finally:
            con.close()

    def current(request: Request, con=Depends(conn)):
        token = request.cookies.get("session", "")
        user = con.execute(
            "SELECT u.*,s.admin_2fa_verified FROM sessions s JOIN users u ON u.id=s.user_id "
            "WHERE s.token_hash=? AND s.expires>?",
            (sha(token), time.time())).fetchone()
        if not user:
            raise HTTPException(401, "Please sign in")
        return user

    def admin_roles(*roles):
        def dependency(user=Depends(current)):
            if not user["is_admin"]:
                raise HTTPException(403, "Admins only")
            if not user["totp_enabled"] or not user["totp_secret"]:
                raise HTTPException(403, "TOTP setup is required for every admin account")
            if not user["admin_2fa_verified"]:
                raise HTTPException(403, "TOTP verification is required for admin actions")
            role = user["admin_role"] or "owner"
            if role != "owner" and role not in roles:
                raise HTTPException(403, "Your admin role cannot perform this action")
            return user
        return dependency

    def admin_totp_bootstrap():
        def dependency(user=Depends(current)):
            if not user["is_admin"]:
                raise HTTPException(403, "Admins only")
            return user
        return dependency

    def api_key_auth(request: Request, con=Depends(conn)):
        token = request.headers.get("X-API-Key", "")
        if not token:
            raise HTTPException(401, "API key required")
        key = con.execute(
            "SELECT * FROM api_keys WHERE key_hash=? AND enabled=1",
            (sha(token),)).fetchone()
        if not key:
            raise HTTPException(401, "Invalid API key")
        scopes = json.loads(key["scopes"])
        if "markets:read" not in scopes:
            raise HTTPException(403, "API key cannot read markets")
        minute = int(time.time() // 60)
        con.execute(
            "INSERT INTO api_key_usage (key_id,minute,count) VALUES (?,?,1) "
            "ON CONFLICT(key_id,minute) DO UPDATE SET count=count+1",
            (key["id"], minute))
        count = con.execute(
            "SELECT count FROM api_key_usage WHERE key_id=? AND minute=?",
            (key["id"], minute)).fetchone()[0]
        if count > key["rate_limit"]:
            raise HTTPException(429, "API key rate limit exceeded")
        con.execute("UPDATE api_keys SET last_used_at=? WHERE id=?",
                    (time.time(), key["id"]))
        return key

    def connector_view(row):
        definition = connectors.REGISTRY[row["type"]]
        config = connectors.decrypt_config(row["config_encrypted"], s.connector_secret_key)
        return {
            "id": row["id"], "type": row["type"], "name": row["name"],
            "enabled": bool(row["enabled"]), "config": connectors.redact_config(
                config, definition["secret_fields"]),
            "last_run_at": row["last_run_at"], "last_error": row["last_error"],
            "next_run_at": row["next_run_at"], "created": row["created"],
            "updated": row["updated"],
        }

    def audit_admin(con, actor_id, action, target_type, target_id, details):
        con.execute(
            "INSERT INTO admin_audit (actor_id,action,target_type,target_id,details,created) "
            "VALUES (?,?,?,?,?,?)",
            (actor_id, action, target_type, target_id, json.dumps(details), time.time()))

    def game_timestamp(raw):
        if raw is None:
            return None
        try:
            return float(raw)
        except (TypeError, ValueError):
            try:
                parsed = dt.datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
            except ValueError:
                return None
            if parsed.tzinfo is None:
                parsed = parsed.replace(tzinfo=dt.timezone.utc)
            return parsed.timestamp()

    def game_team_names(game):
        home = (game["home_team_name"] or "").strip()
        away = (game["away_team_name"] or "").strip()
        return home or None, away or None

    def nba_market_copy(home, away):
        return {
            "title_en": f"Who will win the NBA game: {away} vs {home}?",
            "title_fr": f"Qui gagnera le match NBA entre {away} et {home} ?",
            "title_rw": f"Ni iyihe kipe izatsinda umukino wa NBA hagati ya {away} na {home}?",
            "rules_en": (
                f"YES if {home} wins this game, including overtime. NO if {away} wins. "
                "NBA.com is the official source for the final score. If the game is not "
                "played within 48 hours of its scheduled start, this market is void; "
                "each YES or NO contract pays RWF 50."
            ),
            "rules_fr": (
                f"OUI si {home} gagne ce match, prolongations comprises. NON si {away} "
                "gagne. NBA.com est la source officielle du score final. Si le match "
                "n'est pas joué dans les 48 heures suivant l'heure prévue, le marché "
                "est annulé (Void) et chaque contrat OUI ou NON paie 50 RWF."
            ),
            "rules_rw": (
                f"YEGO iyo {home} itsinze uyu mukino, harimo n'iminota y'inyongera. "
                f"OYA iyo {away} itsinze. NBA.com ni isoko ryemewe ry'amanota ya nyuma. "
                "Niba umukino udakinnwe mu masaha 48 uhereye ku gihe wari uteganyirijwe, "
                "isoko riba ubusa (Void); buri kontaro ya YEGO cyangwa OYA yishyura RWF 50."
            ),
        }

    def sync_game_market_copy(con, game, market_id, start):
        market = con.execute(
            "SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
        if not market or market["status"] in lifecycle.FINAL_STATES:
            return
        copy = nba_market_copy(*game_team_names(game))
        title = copy["title_en"]
        rules = copy["rules_en"]
        latest = start + 48 * 60 * 60
        closes = start + 5 * 60 * 60
        expected = start + 6 * 60 * 60
        has_activity = bool(
            con.execute("SELECT 1 FROM trades WHERE market_id=? LIMIT 1", (market_id,)).fetchone()
            or con.execute(
                "SELECT 1 FROM positions WHERE market_id=? AND (yes>0 OR no>0) LIMIT 1",
                (market_id,)).fetchone()
            or con.execute(
                "SELECT 1 FROM orders WHERE market_id=? AND status='open' AND remaining>0 LIMIT 1",
                (market_id,)).fetchone()
        )
        values = (
            title, copy["title_rw"], title, copy["title_fr"],
            rules, copy["rules_rw"], rules, copy["rules_fr"],
            "NBA.com official final score", closes, start, expected, latest,
            "Trading pauses for postponement; an admin must reopen after the provider confirms a new start. "
            "Void if the game is not played within 48 hours of its scheduled start.",
            "Use the final score shown by NBA.com; a later correction requires a new two-admin review.",
            "A cancelled game is halted and can only be reopened by an admin; otherwise void under the 48-hour rule.",
        )
        current = tuple(market[key] for key in (
            "title", "title_rw", "title_en", "title_fr", "rules", "rules_rw",
            "rules_en", "rules_fr", "source", "closes_at", "open_at",
            "expected_publication_at", "latest_determination_at", "delay_policy",
            "revision_policy", "cancellation_policy"))
        desired = (*values[:9], closes, start, expected, latest, *values[13:])
        if not has_activity and current != desired:
            con.execute(
                "UPDATE markets SET title=?,title_rw=?,title_en=?,title_fr=?,rules=?,rules_rw=?,"
                "rules_en=?,rules_fr=?,source=?,closes_at=?,open_at=?,expected_publication_at=?,"
                "latest_determination_at=?,delay_policy=?,revision_policy=?,cancellation_policy=? "
                "WHERE id=?", (*desired, market_id))
            now = time.time()
            for locale in db.LOCALES:
                reviewed = int(locale != "rw")
                for content in ("title", "rules"):
                    con.execute(
                        "INSERT INTO translation_reviews (locale,content_key,reviewed,updated) "
                        "VALUES (?,?,?,?) ON CONFLICT(locale,content_key) DO UPDATE SET "
                        "reviewed=excluded.reviewed,updated=excluded.updated",
                        (locale, f"market.{market_id}.{content}", reviewed, now))
            lifecycle.audit(con, market_id, "nba-game-market-rules-localized",
                            market["status"], market["status"],
                            details={"source": "NBA.com", "kinyarwanda_needs_review": True})
        elif has_activity and start + 5 * 60 * 60 > market["closes_at"]:
            con.execute("UPDATE markets SET closes_at=? WHERE id=?",
                        (closes, market_id))
            lifecycle.audit(con, market_id, "nba-game-rescheduled",
                            market["status"], market["status"],
                            details={"closes_at": closes})

    def ensure_game_market_draft(con, game_id):
        game = con.execute(
            "SELECT * FROM games WHERE id=? AND sport='basketball' "
            "AND league='national-basketball-association'", (game_id,)).fetchone()
        if not game or game["status"] not in (
                "upcoming", "scheduled", "live", "finished", "final"):
            return None
        home, away = game_team_names(game)
        if not home or not away:
            return None
        linked = con.execute(
            "SELECT market_id FROM market_links WHERE entity_type='game' AND entity_id=? "
            "ORDER BY id LIMIT 1", (game_id,)).fetchone()
        if linked:
            market_id = linked["market_id"]
            start = game_timestamp(game["start_time"])
            if start is not None:
                sync_game_market_copy(con, game, market_id, start)
            auto_publish_nba_market(con, game, market_id)
            return market_id
        start = game_timestamp(game["start_time"])
        if start is None:
            return None
        copy = nba_market_copy(home, away)
        title = copy["title_en"]
        rules = copy["rules_en"]
        closes_at = start + 5 * 60 * 60
        market_id = con.execute(
            "INSERT INTO markets (category,title,title_rw,title_en,title_fr,rules,rules_rw,"
            "rules_en,rules_fr,source,closes_at,"
            "status,created,open_at,expected_publication_at,latest_determination_at,"
            "delay_policy,revision_policy,cancellation_policy) "
            "VALUES ('Sports',?,?,?,?,?,?,?,?, 'NBA.com official final score',?,'draft',?,?,?,?,?,?,?)",
            (title, copy["title_rw"], title, copy["title_fr"], rules,
             copy["rules_rw"], rules, copy["rules_fr"], closes_at, time.time(), start,
             start + 6 * 60 * 60, start + 48 * 60 * 60,
             "Trading pauses for postponement; an admin must reopen after the provider confirms a new start. "
             "Void if the game is not played within 48 hours of its scheduled start.",
             "Use the final score shown by NBA.com; a later correction requires a new two-admin review.",
             "A cancelled game is halted and can only be reopened by an admin; otherwise void under the 48-hour rule.")
        ).lastrowid
        now = time.time()
        for locale in db.LOCALES:
            reviewed = int(locale != "rw")
            for content in ("title", "rules"):
                con.execute(
                    "INSERT INTO translation_reviews (locale,content_key,reviewed,updated) "
                    "VALUES (?,?,?,?)",
                    (locale, f"market.{market_id}.{content}", reviewed, now))
        con.execute(
            "INSERT INTO market_links (market_id,entity_type,entity_id,outcome) "
            "VALUES (?,'game',?,'home')", (market_id, game_id))
        lifecycle.audit(con, market_id, "nba-game-market-drafted", None, "draft",
                        details={"game_id": game_id, "provider_ref": game["provider_ref"]})
        auto_publish_nba_market(con, game, market_id)
        return market_id

    def auto_publish_nba_market(con, game, market_id, now=None):
        now = time.time() if now is None else now
        start = game_timestamp(game["start_time"])
        if s.mode != "play" or game["status"] not in ("upcoming", "scheduled") \
                or start is None or start <= now \
                or engine.nba_game_halted(game["status"], game["status_text"]):
            return False
        market = con.execute(
            "SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()
        if not market or market["status"] != "draft":
            return False
        configure_nba_market_maker(
            con, market_id, 50, spread=10, size=2, inventory_cap=2, max_loss=200)
        con.execute("UPDATE markets SET status='open' WHERE id=? AND status='draft'",
                    (market_id,))
        lifecycle.audit(
            con, market_id, "nba-game-market-auto-published", "draft", "open",
            details={"game_id": game["id"], "fair_price": 50,
                     "start_time": game["start_time"]})
        enabled = con.execute(
            "SELECT value FROM meta WHERE key='liquidity_bot_enabled'").fetchone()
        if enabled and enabled["value"] == "1":
            engine.refresh_liquidity(con, market_id, s.fee_per_contract)
        return True

    def close_or_pause_game_market(con, game_id, now=None):
        now = time.time() if now is None else now
        pair = con.execute(
            "SELECT m.*,g.status AS game_status,g.status_text,g.live_minute,g.last_updated "
            "FROM market_links ml JOIN markets m ON m.id=ml.market_id "
            "JOIN games g ON g.id=ml.entity_id "
            "WHERE ml.entity_type='game' AND ml.entity_id=? ORDER BY ml.id LIMIT 1",
            (game_id,)).fetchone()
        if not pair or pair["status"] not in ("open", "paused", "scheduled", "draft"):
            return
        if pair["game_status"] in ("finished", "final"):
            con.execute(
                "UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
                (pair["id"],))
            lifecycle.transition(
                con, pair["id"], pair["status"], "closed",
                "nba-game-final" if pair["game_status"] in ("finished", "final")
                else "nba-market-expired",
                details={"game_id": game_id, "closed_at": now})
            return
        if pair["void_due"]:
            con.execute(
                "UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
                (pair["id"],))
            lifecycle.transition(
                con, pair["id"], pair["status"], "closed",
                "nba-market-void-deadline-reached",
                details={"game_id": game_id, "closed_at": now})
            return
        if pair["status"] == "draft":
            return
        latest_halt = con.execute(
            "SELECT action FROM market_audit WHERE market_id=? "
            "AND action IN ('nba-game-halted','nba-game-reopened') "
            "ORDER BY id DESC LIMIT 1", (pair["id"],)).fetchone()
        provider_halted = engine.nba_game_halted(
            pair["game_status"], pair["status_text"])
        if provider_halted and (not latest_halt or latest_halt["action"] != "nba-game-halted"):
            lifecycle.audit(
                con, pair["id"], "nba-game-halted", pair["status"], pair["status"],
                details={"game_id": game_id, "status": pair["game_status"],
                         "status_text": pair["status_text"], "at": now})
            latest_halt = {"action": "nba-game-halted"}
        admin_reopen_required = bool(
            latest_halt and latest_halt["action"] == "nba-game-halted")
        if pair["closes_at"] <= now and not provider_halted and not admin_reopen_required:
            con.execute(
                "UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
                (pair["id"],))
            lifecycle.transition(
                con, pair["id"], pair["status"], "closed", "nba-market-expired",
                details={"game_id": game_id, "closed_at": now})
            return
        game_allowed = engine.nba_game_quote_allowed(con, pair["id"], now)
        desired = "open" if game_allowed and not admin_reopen_required else "paused"
        if pair["status"] != desired:
            if desired == "paused":
                con.execute(
                    "UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
                    (pair["id"],))
            lifecycle.transition(
                con, pair["id"], pair["status"], desired,
                "nba-live-trading-resumed" if desired == "open"
                else "nba-live-trading-paused",
                details={"game_id": game_id, "status_text": pair["status_text"],
                         "live_minute": pair["live_minute"], "at": now})
            if desired == "open":
                engine.refresh_liquidity(con, pair["id"], s.fee_per_contract)

    def lifecycle_tick(con):
        with db.tx(con):
            lifecycle.process_due(con, s.dispute_window_seconds)

    def market_scope(con, market_id):
        market = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
        if not market:
            raise HTTPException(404, "No such market")
        event = con.execute("SELECT * FROM events WHERE id=?", (market["event_id"],)).fetchone() \
            if market["event_id"] is not None else None
        if event and event["mutually_exclusive"]:
            ids = [row["id"] for row in con.execute(
                "SELECT id FROM markets WHERE event_id=?", (event["id"],)).fetchall()]
        else:
            ids = [market_id]
        return market, event, ids

    def has_traded(con, user_id, market_ids):
        placeholders = ",".join("?" for _ in market_ids)
        return bool(con.execute(
            f"SELECT 1 FROM trades t JOIN orders o ON o.id=t.taker_order OR o.id=t.maker_order "
            f"WHERE o.user_id=? AND o.market_id IN ({placeholders}) LIMIT 1",
            [user_id, *market_ids]).fetchone())

    def has_position(con, user_id, market_ids):
        placeholders = ",".join("?" for _ in market_ids)
        return bool(con.execute(
            f"SELECT 1 FROM positions WHERE user_id=? AND market_id IN ({placeholders}) "
            "AND (yes>0 OR no>0) LIMIT 1", [user_id, *market_ids]).fetchone())

    async def lifecycle_worker():
        nonlocal next_backup
        while True:
            con = db.connect(s.db_path)
            try:
                lifecycle_tick(con)
                with db.tx(con):
                    for game in con.execute(
                            "SELECT id FROM games WHERE sport='basketball' "
                            "AND league='national-basketball-association'").fetchall():
                        ensure_game_market_draft(con, game["id"])
                        close_or_pause_game_market(con, game["id"])
                with db.tx(con):
                    connectors.process_due(con, s.connector_secret_key)
                    connectors.process_webhook_deliveries(
                        con, s.connector_secret_key)
                await asyncio.to_thread(process_data_source_jobs, s.db_path)
                if time.time() >= next_backup:
                    backups.backup(s.db_path, s.backup_directory)
                    next_backup = time.time() + s.backup_interval_seconds
            except Exception:
                log.exception("market lifecycle worker failed")
            finally:
                con.close()
            await asyncio.sleep(1)

    def throttle(key, limit=8, window=300):
        q = attempts[key]
        while q and q[0] < time.time() - window:
            q.popleft()
        if len(q) >= limit:
            raise HTTPException(429, "Too many attempts. Try again in a few minutes.")
        q.append(time.time())

    def process_data_source_jobs(db_path):
        con = db.connect(db_path)
        try:
            process_data_source_jobs_with_connection(con)
        finally:
            con.close()

    def process_data_source_jobs_with_connection(con):
        now = time.time()
        for source in con.execute(
                "SELECT * FROM data_sources WHERE enabled=1").fetchall():
            if source["source_key"] != "sportscore":
                continue
            for job_type, schedule_seconds in (("live", 900), ("full", 21600)):
                exists = con.execute(
                    "SELECT 1 FROM sync_jobs WHERE source_id=? AND job_type=? LIMIT 1",
                    (source["id"], job_type)).fetchone()
                if not exists:
                    con.execute(
                        "INSERT INTO sync_jobs "
                        "(source_id,job_type,schedule_seconds,next_run,lease_owner,lease_expiry) "
                        "VALUES (?,?,?,?,NULL,NULL)",
                        (source["id"], job_type, schedule_seconds, now))
            job = con.execute(
                "SELECT * FROM sync_jobs WHERE source_id=? AND job_type='live' "
                "ORDER BY next_run LIMIT 1", (source["id"],)).fetchone()
            if job["next_run"] > now:
                continue
            if job["lease_owner"] and (job["lease_expiry"] or 0) > now:
                continue
            owner = f"lifespan-{os.getpid()}"
            with db.tx(con):
                con.execute(
                    "UPDATE sync_jobs SET lease_owner=?,lease_expiry=? "
                    "WHERE id=?", (owner, now + 120, job["id"]))
            started = time.time()
            actual_requests = 0
            try:
                today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
                used = source["requests_used_today"] if source["request_day"] == today else 0
                if used + 1 > source["request_limit"]:
                    with db.tx(con):
                        con.execute(
                            "UPDATE data_sources SET health='paused',last_error=?,updated=? WHERE id=?",
                            ("Request budget exhausted", time.time(), source["id"]))
                        con.execute(
                            "UPDATE sync_jobs SET schedule_seconds=?,next_run=?,"
                            "lease_owner=NULL,lease_expiry=NULL WHERE id=?",
                            (900, time.time() + 900, job["id"]))
                        con.execute(
                            "INSERT INTO sync_runs "
                            "(source_id,job_type,started,ended,outcome,http_status,"
                            "requests_used,error) "
                            "VALUES (?,?,?,?,?,?,?,?)",
                            (source["id"], "scheduled-live", started, time.time(),
                             "budget_exhausted", 429, 0, "Request budget exhausted"))
                    continue
                sportscore.LAST_REQUEST_ATTEMPTS = 0
                payload = sportscore.live()
                actual_requests = max(
                    1, int(getattr(sportscore, "LAST_REQUEST_ATTEMPTS", 1)))
                records = [
                    r for r in sportscore.normalize_matches(payload)
                    if r.get("competition_slug") == "national-basketball-association"
                ]
                interval = 20 if any(r["status"] == "live" for r in records) else 900
                with db.tx(con):
                    con.execute(
                        "UPDATE data_sources SET health='healthy',last_success=?,last_error=NULL,"
                        "requests_used_today=?,request_day=?,updated=? WHERE id=?",
                        (time.time(), used + actual_requests, today, time.time(), source["id"]))
                    records_changed = 0
                    for r in records:
                        provider_ref = str(r["provider_ref"])
                        existing = con.execute(
                            "SELECT * FROM games WHERE sport='basketball' "
                            "AND league='national-basketball-association' AND provider_ref=?",
                            (provider_ref,)).fetchone()
                        updated_at = time.time()
                        score_changed = False
                        periods_json = (json.dumps(r["periods"], separators=(",", ":"))
                                        if r.get("periods") is not None else None)
                        if existing:
                            score_changed = (
                                str(existing["home_score"]) != str(r["home_score"])
                                or str(existing["away_score"]) != str(r["away_score"])
                            )
                            if any((
                                score_changed,
                                existing["status"] != r["status"],
                                existing["status_text"] != r["status_text"],
                                existing["live_minute"] != (
                                    str(r["live_minute"]) if r.get("live_minute") is not None else None),
                            )):
                                records_changed += 1
                            con.execute(
                                "UPDATE games SET status=?,status_text=?,home_score=?,away_score=?,"
                                "start_time=?,home_team_name=?,away_team_name=?,live_minute=?,"
                                "periods_json=COALESCE(?,periods_json),"
                                "last_updated=?,freshness=?,updated=? WHERE id=?",
                                (r["status"], r["status_text"], r["home_score"], r["away_score"],
                                 r["start_time"], r["home"], r["away"],
                                 str(r["live_minute"]) if r.get("live_minute") is not None else None,
                                 periods_json, updated_at,
                                 "final" if r["status"] == "finished" else "fresh",
                                 updated_at, existing["id"]))
                            game_id = existing["id"]
                            if r["status"] == "finished":
                                con.execute(
                                    "UPDATE games SET freshness='final' WHERE id=?", (game_id,))
                        else:
                            con.execute(
                                "INSERT INTO games "
                                "(sport,league,provider_ref,status,status_text,home_score,away_score,"
                                "start_time,home_team_name,away_team_name,live_minute,periods_json,"
                                "last_updated,freshness,updated) "
                                "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                                ("basketball", "national-basketball-association", provider_ref,
                                 r["status"], r["status_text"], r["home_score"], r["away_score"],
                                 r["start_time"], r["home"], r["away"],
                                 str(r["live_minute"]) if r.get("live_minute") is not None else None,
                                 periods_json, updated_at,
                                 "final" if r["status"] == "finished" else "fresh",
                                 updated_at))
                            game_id = con.execute("SELECT last_insert_rowid()").fetchone()[0]
                            records_changed += 1
                        market_id = ensure_game_market_draft(con, game_id)
                        if r["status"] == "finished":
                            close_or_pause_game_market(con, game_id, updated_at)
                        elif market_id and score_changed:
                            engine.refresh_liquidity(con, market_id, s.fee_per_contract)
                    con.execute(
                        "UPDATE sync_jobs SET schedule_seconds=?,next_run=?,"
                        "lease_owner=NULL,lease_expiry=NULL WHERE id=?",
                        (interval, time.time() + interval, job["id"]))
                    con.execute(
                        "INSERT INTO sync_runs "
                        "(source_id,job_type,started,ended,outcome,http_status,"
                        "requests_used,records_changed) "
                        "VALUES (?,?,?,?,?,?,?,?)",
                        (source["id"], "scheduled-live", started, time.time(),
                         "success", 200, actual_requests, records_changed))
            except Exception as exc:
                actual_requests = max(
                    actual_requests,
                    int(getattr(sportscore, "LAST_REQUEST_ATTEMPTS", 0)))
                cached_live = con.execute(
                    "SELECT 1 FROM games WHERE sport='basketball' "
                    "AND league='national-basketball-association' AND status='live' LIMIT 1"
                ).fetchone()
                retry_interval = 20 if cached_live else 900
                with db.tx(con):
                    con.execute(
                        "UPDATE data_sources SET health='error',last_error=?,updated=? WHERE id=?",
                        (str(exc)[:500], time.time(), source["id"]))
                    con.execute(
                        "UPDATE sync_jobs SET next_run=?,lease_owner=NULL,"
                        "lease_expiry=NULL,schedule_seconds=? WHERE id=?",
                        (time.time() + retry_interval, retry_interval, job["id"]))
                    con.execute(
                        "INSERT INTO sync_runs "
                        "(source_id,job_type,started,ended,outcome,http_status,"
                        "requests_used,error) "
                        "VALUES (?,?,?,?,?,?,?,?)",
                        (source["id"], "scheduled-live", started, time.time(),
                         "error", None, actual_requests, str(exc)[:500]))

            full_job = con.execute(
                "SELECT * FROM sync_jobs WHERE source_id=? AND job_type='full' "
                "ORDER BY next_run LIMIT 1", (source["id"],)).fetchone()
            if full_job and full_job["next_run"] <= now:
                if not (full_job["lease_owner"] and (full_job["lease_expiry"] or 0) > now):
                    today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
                    source_budget = con.execute(
                        "SELECT requests_used_today,request_day,request_limit "
                        "FROM data_sources WHERE id=?", (source["id"],)).fetchone()
                    used = (source_budget["requests_used_today"]
                            if source_budget["request_day"] == today else 0)
                    if used + 10 > source_budget["request_limit"]:
                        with db.tx(con):
                            con.execute(
                                "UPDATE data_sources SET health='paused',last_error=?,updated=? "
                                "WHERE id=?",
                                ("Request budget cannot cover the full NBA sync",
                                 time.time(), source["id"]))
                            con.execute(
                                "UPDATE sync_jobs SET schedule_seconds=900,next_run=?,"
                                "lease_owner=NULL,lease_expiry=NULL WHERE id=?",
                                (time.time() + 900, full_job["id"]))
                            con.execute(
                                "INSERT INTO sync_runs "
                                "(source_id,job_type,started,ended,outcome,http_status,"
                                "requests_used,error) VALUES (?,?,?,?,?,?,?,?)",
                                (source["id"], "scheduled-full", now, time.time(),
                                 "budget_exhausted", 429, 0,
                                 "Request budget cannot cover the full NBA sync"))
                        continue
                    with db.tx(con):
                        con.execute(
                            "UPDATE sync_jobs SET lease_owner=?,lease_expiry=? WHERE id=?",
                            (f"lifespan-{os.getpid()}", now + 120, full_job["id"]))
                    started = time.time()
                    requests_used = 0
                    records_changed = 0
                    try:
                        fixture_records = []
                        for offset in range(-1, 8):
                            day = (dt.datetime.now(dt.timezone.utc) +
                                   dt.timedelta(days=offset)).strftime("%Y-%m-%d")
                            sportscore.LAST_REQUEST_ATTEMPTS = 0
                            try:
                                payload = sportscore.fixtures(
                                    day, "national-basketball-association", retries=1)
                            finally:
                                requests_used += max(
                                    1, sportscore.LAST_REQUEST_ATTEMPTS)
                            fixture_records.extend(sportscore.normalize_matches(payload))
                        sportscore.LAST_REQUEST_ATTEMPTS = 0
                        try:
                            standings_payload = sportscore.standings(
                                "national-basketball-association", retries=1)
                        finally:
                            requests_used += max(1, sportscore.LAST_REQUEST_ATTEMPTS)
                        with db.tx(con):
                            for record in fixture_records:
                                provider_ref = str(record["provider_ref"])
                                existing = con.execute(
                                    "SELECT * FROM games WHERE sport='basketball' "
                                    "AND league='national-basketball-association' "
                                    "AND provider_ref=?", (provider_ref,)).fetchone()
                                if existing and existing["status"] == "live":
                                    game_id = existing["id"]
                                elif existing:
                                    changed = any((
                                        existing["status"] != record["status"],
                                        existing["status_text"] != record["status_text"],
                                        str(existing["home_score"]) != str(record["home_score"]),
                                        str(existing["away_score"]) != str(record["away_score"]),
                                    ))
                                    records_changed += int(changed)
                                    con.execute(
                                        "UPDATE games SET status=?,status_text=?,home_score=?,"
                                        "away_score=?,start_time=?,home_team_name=?,away_team_name=?,"
                                        "last_updated=?,freshness=?,updated=? WHERE id=?",
                                        (record["status"], record["status_text"],
                                         record["home_score"], record["away_score"],
                                         record["start_time"], record["home"], record["away"],
                                         time.time(),
                                         "final" if record["status"] == "finished" else "fresh",
                                         time.time(), existing["id"]))
                                    game_id = existing["id"]
                                else:
                                    game_id = con.execute(
                                        "INSERT INTO games "
                                        "(sport,league,provider_ref,status,status_text,home_score,"
                                        "away_score,start_time,home_team_name,away_team_name,"
                                        "last_updated,freshness,updated) "
                                        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                                        ("basketball", "national-basketball-association",
                                         provider_ref, record["status"], record["status_text"],
                                         record["home_score"], record["away_score"],
                                         record["start_time"], record["home"], record["away"],
                                         time.time(),
                                         "final" if record["status"] == "finished" else "fresh",
                                         time.time())).lastrowid
                                    records_changed += 1
                                market_id = ensure_game_market_draft(con, game_id)
                                if record["status"] == "finished":
                                    close_or_pause_game_market(con, game_id)
                            con.execute(
                                "INSERT INTO standings (sport,league,payload,updated) "
                                "VALUES (?,?,?,?)",
                                ("basketball", "national-basketball-association",
                                 json.dumps(standings_payload, separators=(",", ":")),
                                 time.time()))
                            con.execute(
                                "UPDATE data_sources SET health='healthy',last_success=?,"
                                "last_error=NULL,requests_used_today=?,request_day=?,updated=? "
                                "WHERE id=?",
                                (time.time(), used + requests_used, today, time.time(),
                                 source["id"]))
                            con.execute(
                                "UPDATE sync_jobs SET next_run=?,schedule_seconds=21600,"
                                "lease_owner=NULL,lease_expiry=NULL WHERE id=?",
                                (time.time() + 21600, full_job["id"]))
                            con.execute(
                                "INSERT INTO sync_runs "
                                "(source_id,job_type,started,ended,outcome,http_status,"
                                "requests_used,records_changed) VALUES (?,?,?,?,?,?,?,?)",
                                (source["id"], "scheduled-full", started, time.time(),
                                 "success", 200, requests_used, records_changed))
                    except Exception as exc:
                        requests_used = max(
                            requests_used,
                            int(getattr(sportscore, "LAST_REQUEST_ATTEMPTS", 0)))
                        with db.tx(con):
                            con.execute(
                                "UPDATE data_sources SET health='error',last_error=?,"
                                "requests_used_today=?,request_day=?,updated=? WHERE id=?",
                                (str(exc)[:500], used + requests_used, today,
                                 time.time(), source["id"]))
                            con.execute(
                                "UPDATE sync_jobs SET next_run=?,lease_owner=NULL,"
                                "lease_expiry=NULL WHERE id=?",
                                (time.time() + 900, full_job["id"]))
                            con.execute(
                                "INSERT INTO sync_runs "
                                "(source_id,job_type,started,ended,outcome,http_status,"
                                "requests_used,error) "
                                "VALUES (?,?,?,?,?,?,?,?)",
                                (source["id"], "scheduled-full", started, time.time(),
                                 "error", None, requests_used, str(exc)[:500]))

    def may_play(user, con, market_id=None):
        """Gate for anything that puts more money at risk."""
        emergency = con.execute(
            "SELECT value FROM meta WHERE key='trading_emergency_stop'").fetchone()
        if emergency and emergency["value"] == "1":
            raise HTTPException(403, "Trading is stopped by the emergency switch")
        if user["excluded_until"] > time.time():
            raise HTTPException(403, "Your account is self-excluded")
        if user["is_admin"]:
            raise HTTPException(403, "Admin accounts settle markets, so they cannot trade")
        if market_id is not None:
            link = con.execute(
                "SELECT g.id,g.status,g.status_text,g.live_minute,g.last_updated,g.start_time,"
                "m.status AS market_status,m.void_due,m.latest_determination_at "
                "FROM market_links ml "
                "JOIN games g ON g.id=ml.entity_id "
                "JOIN markets m ON m.id=ml.market_id "
                "WHERE ml.market_id=? AND ml.entity_type='game'",
                (market_id,)).fetchone()
            if link:
                if link["void_due"] or (link["latest_determination_at"] is not None
                                        and link["latest_determination_at"] <= time.time()):
                    raise HTTPException(
                        403, "Trading is closed at the 48-hour game-result deadline")
                if link["market_status"] != "open":
                    raise HTTPException(403, "This game market is not open for trading")
                if engine.nba_game_halted(link["status"], link["status_text"]):
                    raise HTTPException(
                        403, "Trading is halted for a postponed or cancelled game; an admin must reopen it")
                if link["status"] == "live":
                    if not engine.nba_game_quote_allowed(con, market_id):
                        if not link["last_updated"] or time.time() - link["last_updated"] > 45:
                            raise HTTPException(403, "Live data is stale; trading is paused")
                        if re.search(r"\b(?:overtime|ot)\b",
                                     (link["status_text"] or "") + " " +
                                     (link["live_minute"] or ""), re.IGNORECASE):
                            raise HTTPException(403, "Trading is closed during overtime")
                        raise HTTPException(
                            403, "Trading is paused in the final two minutes or while the fourth-quarter clock is unavailable")
                elif link["status"] in ("upcoming", "scheduled"):
                    tipoff = game_timestamp(link["start_time"])
                    if tipoff is None or tipoff <= time.time():
                        raise HTTPException(
                            403, "Trading is paused until the source confirms the game is live")
                else:
                    raise HTTPException(403, "Trading is closed for this game")
        if s.mode == "real" and user["kyc_status"] != "verified":
            raise HTTPException(403, "Verify your national ID first")

    def enforce_position_limit(con, user_id, market_id, qty):
        limit = con.execute(
            "SELECT position_limit FROM risk_limits "
            "WHERE user_id=? AND market_id=?", (user_id, market_id)).fetchone()
        game = con.execute(
            "SELECT g.status FROM market_links ml JOIN games g ON g.id=ml.entity_id "
            "WHERE ml.market_id=? AND ml.entity_type='game'",
            (market_id,)).fetchone()
        max_position = limit["position_limit"] if limit else None
        live_game = bool(game and game["status"] == "live")
        if live_game:
            configured = con.execute(
                "SELECT value FROM meta WHERE key='nba_live_position_limit'").fetchone()
            live_limit = int(configured["value"]) if configured else 100
            max_position = min(max_position, live_limit) if max_position is not None else live_limit
        if max_position is None:
            return
        position = con.execute(
            "SELECT yes+no AS total FROM positions "
            "WHERE user_id=? AND market_id=?", (user_id, market_id)).fetchone()
        current = position["total"] if position else 0
        resting = 0
        if live_game:
            resting = con.execute(
                "SELECT COALESCE(SUM(remaining),0) FROM orders "
                "WHERE user_id=? AND market_id=? AND status='open'",
                (user_id, market_id)).fetchone()[0]
        if current + resting + qty > max_position:
            message = ("This trade exceeds the live-game position limit"
                       if live_game
                       else "This trade exceeds your per-market position limit")
            raise HTTPException(403, message)

    def start_session(con, response, user_id, admin_2fa=False):
        token = secrets.token_urlsafe(32)
        con.execute(
            "INSERT INTO sessions "
            "(token_hash,user_id,expires,admin_2fa_verified) VALUES (?,?,?,?)",
            (sha(token), user_id, time.time() + 7 * 86400, int(admin_2fa)))
        response.set_cookie("session", token, httponly=True, samesite="strict",
                            secure=bool(s.cookie_secure), max_age=7 * 86400)

    # ---------- public ----------
    @app.get("/api/csrf")
    def csrf(response: Response):
        token = secrets.token_urlsafe(32)
        response.set_cookie("csrf", token, httponly=False, samesite="strict",
                            secure=bool(s.cookie_secure), max_age=7 * 86400)
        return {"token": token}

    @app.get("/api/config")
    def config(con=Depends(conn)):
        logos = con.execute(
            "SELECT value FROM meta WHERE key='logos_enabled'").fetchone()
        return {
            "mode": s.mode,
            "fee": s.fee_per_contract,
            "licence": s.licence_reference,
            "brand": {
                "name": branding.BRAND["name"],
                "default_locale": branding.BRAND["defaultLocale"],
                "locales": branding.BRAND["locales"],
                "logo": {
                    "light": "/brand-logo/lockup-light.svg",
                    "dark": "/brand-logo/lockup-dark.svg",
                },
            },
            "logos_enabled": logos["value"] == "1" if logos else True,
        }

    @app.get("/api/nba/games")
    def nba_games(date: str = ""):
        con = db.connect(s.db_path)
        try:
            rows = con.execute(
                "SELECT * FROM games WHERE sport='basketball' "
                "AND league='national-basketball-association' ORDER BY start_time,id").fetchall()
            games = []
            now = time.time()
            for row in rows:
                start = row["start_time"]
                if date and (not start or str(start)[:10] != date):
                    continue
                age = now - (row["last_updated"] or 0)
                freshness = row["freshness"] if row["freshness"] == "final" else (
                    "unavailable" if not row["last_updated"] else (
                    "stale" if age > (45 if row["status"] == "live" else 900) else "fresh")
                )
                linked = con.execute(
                    "SELECT m.* FROM market_links ml JOIN markets m ON m.id=ml.market_id "
                    "WHERE ml.entity_type='game' AND ml.entity_id=? "
                    "ORDER BY ml.id LIMIT 1", (row["id"],)).fetchone()
                games.append({
                    "id": row["id"], "provider_id": row["provider_id"],
                    "provider_ref": row["provider_ref"], "status": row["status"],
                    "status_text": row["status_text"], "start_time": start,
                    "home_score": row["home_score"], "away_score": row["away_score"],
                    "live_minute": row["live_minute"],
                    "periods": json.loads(row["periods_json"]) if row["periods_json"] else None,
                    "home_team_name": row["home_team_name"], "away_team_name": row["away_team_name"],
                    "venue": row["venue"], "last_updated": row["last_updated"],
                    "freshness": freshness,
                    "market": market_view(con, linked) if linked and linked["status"] != "draft" else None,
                    "market_draft": bool(linked and linked["status"] == "draft"),
                })
            return {"games": games,
                    "last_updated": max([row["last_updated"] or 0 for row in rows] or [0]),
                    "attribution": sportscore.ATTRIBUTION}
        finally:
            con.close()

    @app.get("/api/nba/games/{game_id}")
    def nba_game(game_id: int):
        con = db.connect(s.db_path)
        try:
            row = con.execute(
                "SELECT * FROM games WHERE id=? AND sport='basketball' "
                "AND league='national-basketball-association'", (game_id,)).fetchone()
            if not row:
                raise HTTPException(404, "No such NBA game")
            age = time.time() - (row["last_updated"] or 0)
            freshness = row["freshness"] if row["freshness"] == "final" else (
                "unavailable" if not row["last_updated"] else (
                    "stale" if age > (45 if row["status"] == "live" else 900) else "fresh"))
            linked = con.execute(
                "SELECT m.* FROM market_links ml JOIN markets m ON m.id=ml.market_id "
                "WHERE ml.entity_type='game' AND ml.entity_id=? "
                "ORDER BY ml.id LIMIT 1", (row["id"],)).fetchone()
            return {
                "id": row["id"], "provider_id": row["provider_id"],
                "provider_ref": row["provider_ref"], "status": row["status"],
                "status_text": row["status_text"], "start_time": row["start_time"],
                "home_score": row["home_score"], "away_score": row["away_score"],
                "live_minute": row["live_minute"],
                "home_team_name": row["home_team_name"], "away_team_name": row["away_team_name"],
                "venue": row["venue"],
                "periods": json.loads(row["periods_json"]) if row["periods_json"] else None,
                "box_score": json.loads(row["box_score_json"]) if row["box_score_json"] else None,
                "last_updated": row["last_updated"], "freshness": freshness,
                "market": market_view(con, linked) if linked and linked["status"] != "draft" else None,
                "market_draft": bool(linked and linked["status"] == "draft"),
                "attribution": sportscore.ATTRIBUTION,
            }
        finally:
            con.close()

    @app.get("/api/nba/standings")
    def nba_standings():
        con = db.connect(s.db_path)
        try:
            row = con.execute(
                "SELECT * FROM standings WHERE sport='basketball' "
                "ORDER BY updated DESC LIMIT 1").fetchone()
            if not row:
                return {"tables": [], "last_updated": None, "freshness": "unavailable",
                        "attribution": sportscore.ATTRIBUTION}
            age = time.time() - row["updated"]
            return {"tables": json.loads(row["payload"]), "last_updated": row["updated"],
                    "freshness": "stale" if age > 86400 else "fresh",
                    "attribution": sportscore.ATTRIBUTION}
        finally:
            con.close()

    @app.get("/api/health")
    def health(con=Depends(conn)):
        result = db.health(con)
        return {"status": "healthy" if result["ok"] else "degraded",
                "database": result}

    def market_view(con, m):
        b = engine.book(con, m["id"])
        last = con.execute("SELECT yes_price FROM trades WHERE market_id=? ORDER BY id DESC LIMIT 1",
                           (m["id"],)).fetchone()
        volume = con.execute("SELECT COALESCE(SUM(qty),0) FROM trades WHERE market_id=?",
                             (m["id"],)).fetchone()[0]
        status = "closed" if m["status"] == "open" and m["closes_at"] <= time.time() else m["status"]
        event = con.execute("SELECT title,title_rw,title_en,title_fr,mutually_exclusive FROM events WHERE id=?",
                            (m["event_id"],)).fetchone() \
            if m["event_id"] is not None else None
        return {**{k: m[k] for k in (
                    "id", "event_id", "category", "title", "title_rw", "title_en", "title_fr",
                    "rules", "rules_rw", "rules_en", "rules_fr", "source", "closes_at",
                    "open_at", "expected_publication_at", "latest_determination_at",
                    "delay_policy", "revision_policy", "cancellation_policy", "void_due",
                    "outcome", "evidence")},
                "event_title": event["title"] if event else None,
                "event_title_rw": event["title_rw"] if event else None,
                "event_title_en": event["title_en"] if event else None,
                "event_title_fr": event["title_fr"] if event else None,
                "event_mutually_exclusive": bool(event["mutually_exclusive"]) if event else False,
                "status": status, "volume": volume, "last": last[0] if last else None,
                # cheapest price available right now = 100 - best bid on the other side
                "ask_yes": 100 - b["no"][0][0] if b["no"] else None,
                "ask_no": 100 - b["yes"][0][0] if b["yes"] else None}

    @app.get("/api/markets")
    def list_markets(con=Depends(conn)):
        lifecycle_tick(con)
        rows = con.execute("SELECT * FROM markets WHERE status<>'draft' ORDER BY status, closes_at").fetchall()
        return [market_view(con, m) for m in rows]

    @app.get("/api/v1/markets")
    def partner_markets(key=Depends(api_key_auth), con=Depends(conn)):
        lifecycle_tick(con)
        rows = con.execute(
            "SELECT * FROM markets WHERE status<>'draft' ORDER BY status, closes_at"
        ).fetchall()
        return [market_view(con, row) for row in rows]

    @app.get("/api/v1/markets/{market_id}")
    def partner_market(market_id: int, key=Depends(api_key_auth), con=Depends(conn)):
        lifecycle_tick(con)
        row = con.execute(
            "SELECT * FROM markets WHERE id=? AND status<>'draft'", (market_id,)
        ).fetchone()
        if not row:
            raise HTTPException(404, "No such market")
        return market_view(con, row)

    @app.get("/api/events")
    def list_events(con=Depends(conn)):
        lifecycle_tick(con)
        events = con.execute("SELECT * FROM events ORDER BY id DESC").fetchall()
        return [{**{k: event[k] for k in (
                    "id", "category", "title", "title_rw", "title_en", "title_fr",
                    "description", "description_rw", "description_en", "description_fr")},
                 "mutually_exclusive": bool(event["mutually_exclusive"]),
                 "markets": [market_view(con, market) for market in con.execute(
                     "SELECT * FROM markets WHERE event_id=? AND status<>'draft' ORDER BY id",
                     (event["id"],)).fetchall()]}
                for event in events]

    @app.get("/api/markets/stream")
    async def market_stream():
        async def snapshots():
            while True:
                connection = db.connect(s.db_path)
                try:
                    rows = connection.execute(
                        "SELECT * FROM markets WHERE status<>'draft' ORDER BY id").fetchall()
                    payload = json.dumps([market_view(connection, row) for row in rows])
                finally:
                    connection.close()
                yield f"event: markets\ndata: {payload}\n\n"
                await asyncio.sleep(5)

        return StreamingResponse(
            snapshots(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    @app.get("/api/markets/{market_id}")
    def get_market(market_id: int, request: Request, con=Depends(conn)):
        lifecycle_tick(con)
        m = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
        if not m:
            raise HTTPException(404, "No such market")
        viewer = con.execute(
            "SELECT u.id, u.is_admin FROM sessions s JOIN users u ON u.id=s.user_id "
            "WHERE s.token_hash=? AND s.expires>?",
            (sha(request.cookies.get("session", "")), time.time())).fetchone()
        is_admin = bool(viewer and viewer["is_admin"])
        history = con.execute("SELECT yes_price, created FROM trades WHERE market_id=? "
                              "ORDER BY id DESC LIMIT 200", (market_id,)).fetchall()
        determination = con.execute(
            "SELECT d.*, p.name AS proposer_name, a.name AS approver_name "
            "FROM determinations d JOIN users p ON p.id=d.proposer_id "
            "LEFT JOIN users a ON a.id=d.approver_id "
            "WHERE d.market_id=? ORDER BY d.id DESC LIMIT 1",
            (market_id,)).fetchone()
        _, _, market_ids = market_scope(con, market_id)
        viewer_has_traded = bool(
            viewer and not is_admin and has_traded(con, viewer["id"], market_ids)
        )
        viewer_disputed = bool(
            viewer and not is_admin and con.execute(
                "SELECT 1 FROM disputes WHERE market_id=? AND user_id=? LIMIT 1",
                (market_id, viewer["id"]),
            ).fetchone()
        )
        can_dispute = bool(
            viewer_has_traded
            and not viewer_disputed
            and determination
            and determination["status"] in ("approved", "disputed")
            and determination["dispute_until"] is not None
            and determination["dispute_until"] > time.time()
            and m["status"] in ("determined", "disputed")
        )
        disputes_sql = (
            "SELECT d.*, u.name AS user_name FROM disputes d JOIN users u ON u.id=d.user_id "
            "WHERE d.market_id=?"
        )
        disputes_args = [market_id]
        if viewer and not is_admin:
            disputes_sql += " AND d.user_id=?"
            disputes_args.append(viewer["id"])
        elif not viewer:
            disputes_sql += " AND 1=0"
        disputes_sql += " ORDER BY d.id DESC"
        adjustments_sql = "SELECT * FROM settlement_adjustments WHERE market_id=?"
        adjustments_args = [market_id]
        if viewer and not is_admin:
            adjustments_sql += " AND user_id=?"
            adjustments_args.append(viewer["id"])
        elif not viewer:
            adjustments_sql += " AND 1=0"
        adjustments_sql += " ORDER BY id DESC"
        audit = [dict(r) for r in con.execute(
            "SELECT a.*, u.name AS actor_name FROM market_audit a "
            "LEFT JOIN users u ON u.id=a.actor_id WHERE a.market_id=? "
            "ORDER BY a.id DESC LIMIT 50", (market_id,)).fetchall()]
        if not is_admin:
            audit = [{k: row[k] for k in ("id", "action", "from_status", "to_status", "created")}
                     for row in audit]
        return {**market_view(con, m), "book": engine.book(con, market_id),
                "history": [[r["created"], r["yes_price"]] for r in reversed(history)],
                "determination": dict(determination) if determination else None,
                "viewer_has_traded": viewer_has_traded,
                "viewer_disputed": viewer_disputed,
                "can_dispute": can_dispute,
                "disputes": [dict(r) for r in con.execute(disputes_sql, disputes_args).fetchall()],
                "adjustments": [dict(r) for r in con.execute(
                    adjustments_sql, adjustments_args).fetchall()],
                "clarifications": [dict(r) for r in con.execute(
                    "SELECT c.*, u.name AS author_name FROM market_clarifications c "
                    "JOIN users u ON u.id=c.author_id WHERE c.market_id=? ORDER BY c.id",
                    (market_id,)).fetchall()],
                "audit": audit}

    # ---------- account ----------
    @app.post("/api/register")
    def register(body: Register, request: Request, response: Response, con=Depends(conn)):
        throttle(("register", request.client.host), limit=10, window=3600)
        if not body.adult:
            raise HTTPException(400, "You must be 18 or older")
        phone = normalise_phone(body.phone)
        pw = hash_password(body.password)
        with db.tx(con):
            if con.execute("SELECT 1 FROM users WHERE phone=?", (phone,)).fetchone():
                raise HTTPException(400, "That number already has an account")
            uid = con.execute(
                "INSERT INTO users (phone, name, pw_hash, deposit_limit, created) VALUES (?,?,?,?,?)",
                (phone, body.name.strip(), pw, s.daily_deposit_limit, time.time())).lastrowid
            if s.signup_bonus:
                db.post(con, s.signup_bonus, "signup", user_id=uid)
                db.post(con, -s.signup_bonus, "signup", account="external")
            start_session(con, response, uid)
        return {"ok": True}

    @app.post("/api/login")
    def login(body: Login, request: Request, response: Response, con=Depends(conn)):
        phone = normalise_phone(body.phone)
        throttle(("login", phone))
        throttle(("login-ip", request.client.host), limit=30)
        user = con.execute("SELECT * FROM users WHERE phone=?", (phone,)).fetchone()
        if not user or not check_password(body.password, user["pw_hash"]):
            raise HTTPException(401, "Wrong number or password")
        if user["is_admin"]:
            raise HTTPException(403, "Admin accounts must use the admin login")
        start_session(con, response, user["id"])
        return {"ok": True}

    @app.post("/api/phone-verification/start")
    def start_phone_verification(user=Depends(current), con=Depends(conn)):
        if user["is_admin"]:
            raise HTTPException(403, "Admin accounts cannot use demo phone verification")
        if s.mode != "play":
            raise HTTPException(503, "Real SMS verification is not configured")
        if not s.expose_demo_codes:
            raise HTTPException(503, "Demo codes are disabled")
        code = "123456"
        with db.tx(con):
            con.execute(
                "UPDATE users SET verification_code_hash=?,verification_expires=? "
                "WHERE id=?",
                (sha(code), time.time() + 600, user["id"]))
        return {"ok": True, "code": code}

    @app.post("/api/phone-verification/verify")
    def verify_phone(body: PhoneVerification, user=Depends(current), con=Depends(conn)):
        if user["is_admin"]:
            raise HTTPException(403, "Admin accounts cannot use demo phone verification")
        fresh = con.execute(
            "SELECT verification_code_hash,verification_expires FROM users WHERE id=?",
            (user["id"],)).fetchone()
        if (not fresh["verification_code_hash"]
                or fresh["verification_expires"] <= time.time()
                or not hmac.compare_digest(fresh["verification_code_hash"], sha(body.code))):
            raise HTTPException(409, "Verification code is missing or expired")
        with db.tx(con):
            con.execute(
                "UPDATE users SET phone_verified=1,verification_code_hash=NULL,"
                "verification_expires=NULL WHERE id=?", (user["id"],))
        return {"ok": True}

    @app.post("/api/password-reset/request")
    def password_reset_request(body: PasswordResetRequest, request: Request,
                              con=Depends(conn)):
        phone = normalise_phone(body.phone)
        throttle(("password-reset", phone), limit=5, window=3600)
        user = con.execute("SELECT id,is_admin FROM users WHERE phone=?", (phone,)).fetchone()
        if not user:
            return {"ok": True}
        if user["is_admin"]:
            return {"ok": True}
        if s.mode != "play":
            raise HTTPException(503, "Real password-reset SMS is not configured")
        if not s.expose_demo_codes:
            raise HTTPException(503, "Demo codes are disabled")
        token = secrets.token_urlsafe(24)
        with db.tx(con):
            con.execute(
                "UPDATE users SET password_reset_token_hash=?,password_reset_expires=? "
                "WHERE id=?", (sha(token), time.time() + 900, user["id"]))
        return {"ok": True, "token": token}

    @app.post("/api/password-reset/confirm")
    def password_reset_confirm(body: PasswordResetConfirm, con=Depends(conn)):
        user = con.execute(
            "SELECT id,is_admin,password_reset_token_hash,password_reset_expires "
            "FROM users WHERE password_reset_token_hash=?",
            (sha(body.token),)).fetchone()
        if user and user["is_admin"]:
            raise HTTPException(403, "Admin accounts cannot use password reset")
        if (not user or not user["password_reset_expires"]
                or user["password_reset_expires"] <= time.time()):
            raise HTTPException(409, "Reset token is missing or expired")
        pw_hash = hash_password(body.password)
        with db.tx(con):
            con.execute(
                "UPDATE users SET pw_hash=?,password_reset_token_hash=NULL,"
                "password_reset_expires=NULL WHERE id=?", (pw_hash, user["id"]))
        return {"ok": True}

    @app.post("/api/admin/login")
    def admin_login(body: AdminLogin, request: Request, response: Response,
                    con=Depends(conn)):
        phone = normalise_phone(body.phone)
        throttle(("admin-login", phone))
        throttle(("admin-login-ip", request.client.host), limit=20)
        user = con.execute("SELECT * FROM users WHERE phone=?", (phone,)).fetchone()
        if (not user or not user["is_admin"]
                or not check_password(body.password, user["pw_hash"])):
            raise HTTPException(401, "Wrong number or password")
        if not user["totp_enabled"] or not user["totp_secret"]:
            start_session(con, response, user["id"], admin_2fa=False)
            return {"ok": True, "role": user["admin_role"],
                    "totp_setup_required": True}
        if not body.totp_code:
            raise HTTPException(401, "TOTP code required")
        if not verify_totp(user["totp_secret"], body.totp_code):
            raise HTTPException(401, "Wrong TOTP code")
        start_session(con, response, user["id"], admin_2fa=True)
        return {"ok": True, "role": user["admin_role"]}

    @app.get("/api/admin/me")
    def admin_me(user=Depends(current)):
        if not user["is_admin"]:
            raise HTTPException(403, "Admins only")
        if user["totp_enabled"] and not user["admin_2fa_verified"]:
            raise HTTPException(403, "TOTP verification is required for admin actions")
        return {
            "id": user["id"], "name": user["name"], "phone": user["phone"],
            "role": user["admin_role"], "totp_enabled": bool(user["totp_enabled"]),
        }

    @app.post("/api/admin/totp/setup")
    def totp_setup(user=Depends(admin_totp_bootstrap()), con=Depends(conn)):
        if user["totp_enabled"]:
            raise HTTPException(409, "TOTP is already enabled")
        secret = totp_secret()
        with db.tx(con):
            con.execute("UPDATE users SET totp_secret=? WHERE id=?", (secret, user["id"]))
        uri = ("otpauth://totp/Esekoko:"
               f"{user['phone']}?secret={secret}&issuer=Esekoko")
        return {"secret": secret, "uri": uri}

    @app.post("/api/admin/totp/enable")
    def totp_enable(body: TotpEnable, user=Depends(admin_totp_bootstrap()),
                    con=Depends(conn)):
        if user["totp_enabled"]:
            if not body.replace:
                return {"ok": True, "already_enabled": True}
            if not user["totp_secret"] or not verify_totp(user["totp_secret"], body.code):
                raise HTTPException(401, "Current TOTP code required to replace secret")
            secret = totp_secret()
            with db.tx(con):
                con.execute("UPDATE users SET totp_secret=? WHERE id=?", (secret, user["id"]))
            uri = ("otpauth://totp/Esekoko:"
                   f"{user['phone']}?secret={secret}&issuer=Esekoko")
            return {"ok": True, "replacement_required": True,
                    "secret": secret, "uri": uri}
        if not user["totp_secret"] or not verify_totp(user["totp_secret"], body.code):
            raise HTTPException(401, "Wrong TOTP code")
        with db.tx(con):
            con.execute("UPDATE users SET totp_enabled=1 WHERE id=?", (user["id"],))
            con.execute(
                "UPDATE sessions SET admin_2fa_verified=1 "
                "WHERE user_id=? AND expires>?",
                (user["id"], time.time()))
            audit_admin(con, user["id"], "totp-enabled", "admin", user["id"],
                        {"role": user["admin_role"]})
        return {"ok": True}

    @app.post("/api/logout")
    def logout(request: Request, response: Response, con=Depends(conn)):
        con.execute("DELETE FROM sessions WHERE token_hash=?", (sha(request.cookies.get("session", "")),))
        response.delete_cookie("session")
        return {"ok": True}

    @app.get("/api/me")
    def me(user=Depends(current), con=Depends(conn)):
        uid = user["id"]
        if user["is_admin"]:
            return {
                "id": user["id"], "name": user["name"], "phone": user["phone"],
                "balance": 0, "available": 0, "kyc_status": "not_applicable",
                "deposit_limit": 0, "excluded_until": 0, "is_admin": 1,
                "admin_role": user["admin_role"], "phone_verified": 1,
                "positions": [], "orders": [], "history": [], "payments": [],
            }
        positions = con.execute(
            "SELECT p.*, m.title,m.title_rw,m.title_en,m.title_fr,m.status,m.outcome,m.evidence "
            "FROM positions p JOIN markets m ON m.id=p.market_id "
            "WHERE p.user_id=? AND (p.yes>0 OR p.no>0)", (uid,)).fetchall()
        orders = con.execute(
            "SELECT o.id,o.market_id,o.side,o.price,o.remaining,m.title,m.title_rw,m.title_en,m.title_fr "
            "FROM orders o "
            "JOIN markets m ON m.id=o.market_id WHERE o.user_id=? AND o.status='open' ORDER BY o.id DESC",
            (uid,)).fetchall()
        history = con.execute("SELECT amount, kind, created FROM ledger WHERE user_id=? AND account='user' "
                              "ORDER BY id DESC LIMIT 40", (uid,)).fetchall()
        pending = con.execute("SELECT id, direction, amount, status FROM payments WHERE user_id=? "
                              "ORDER BY id DESC LIMIT 10", (uid,)).fetchall()
        return {**{k: user[k] for k in ("id", "name", "phone", "balance", "kyc_status", "deposit_limit",
                                        "excluded_until", "is_admin", "admin_role", "phone_verified")},
                "available": user["balance"] - engine.reserved(con, uid, s.fee_per_contract),
                "positions": [dict(r) for r in positions], "orders": [dict(r) for r in orders],
                "history": [dict(r) for r in history], "payments": [dict(r) for r in pending]}

    @app.get("/api/portfolio")
    def portfolio(user=Depends(current), con=Depends(conn)):
        lifecycle_tick(con)
        uid = user["id"]
        if user["is_admin"]:
            return {
                "balance": 0, "available": 0, "value": 0, "profit_loss": 0,
                "positions": [], "orders": [], "settled": [], "history": [],
            }
        position_rows = con.execute(
            "SELECT p.*,m.* FROM positions p JOIN markets m ON m.id=p.market_id "
            "WHERE p.user_id=? AND (p.yes>0 OR p.no>0) ORDER BY m.closes_at",
            (uid,),
        ).fetchall()
        positions = []
        marked_value = 0
        for row in position_rows:
            market = market_view(con, row)
            chance = market["last"]
            if chance is None:
                if market["ask_yes"] is not None and market["ask_no"] is not None:
                    chance = round((market["ask_yes"] + 100 - market["ask_no"]) / 2)
                else:
                    chance = market["ask_yes"] or (
                        100 - market["ask_no"] if market["ask_no"] is not None else 50
                    )
            mark_value = row["yes"] * chance + row["no"] * (100 - chance)
            marked_value += mark_value
            cashout = None
            if row["status"] == "open" and row["closes_at"] > time.time():
                side = "yes" if row["yes"] else "no"
                quantity = row[side]
                cashout = engine.quote_cashout(
                    con, uid, row["market_id"], side, quantity, s.fee_per_contract
                )
            positions.append({
                **market,
                "yes": row["yes"],
                "no": row["no"],
                "chance": chance,
                "mark_value": mark_value,
                "cashout": cashout,
            })

        flow_rows = con.execute(
            "SELECT o.market_id,SUM(l.amount) AS amount FROM ledger l "
            "JOIN orders o ON l.ref='order:' || o.id "
            "WHERE l.user_id=? AND l.account='user' AND l.kind IN ('trade','netting','fee') "
            "GROUP BY o.market_id "
            "UNION ALL "
            "SELECT CAST(substr(l.ref,8) AS INTEGER),SUM(l.amount) FROM ledger l "
            "WHERE l.user_id=? AND l.account='user' AND l.kind='settlement' "
            "AND l.ref LIKE 'market:%' GROUP BY l.ref",
            (uid, uid),
        ).fetchall()
        market_flows = {}
        for row in flow_rows:
            market_flows[row[0]] = market_flows.get(row[0], 0) + row[1]
        settled_rows = con.execute(
            "SELECT m.* FROM markets m WHERE m.status IN ('settled','voided') AND EXISTS ("
            "SELECT 1 FROM trades t JOIN orders o ON o.id=t.taker_order OR o.id=t.maker_order "
            "WHERE o.user_id=? AND o.market_id=m.id) ORDER BY m.id DESC",
            (uid,),
        ).fetchall()
        settled = []
        for row in settled_rows:
            determination = con.execute(
                "SELECT outcome,observed_value,source_url,evidence_copy,approved_at "
                "FROM determinations WHERE market_id=? AND status IN ('approved','disputed','settled') "
                "ORDER BY id DESC LIMIT 1",
                (row["id"],),
            ).fetchone()
            payout = con.execute(
                "SELECT COALESCE(SUM(amount),0) FROM ledger "
                "WHERE user_id=? AND account='user' AND kind='settlement' AND ref=?",
                (uid, f"market:{row['id']}"),
            ).fetchone()[0]
            settled.append({
                **market_view(con, row),
                "profit_loss": market_flows.get(row["id"], 0),
                "payout": payout,
                "determination": dict(determination) if determination else None,
            })
        orders = con.execute(
            "SELECT o.id,o.market_id,o.side,o.price,o.remaining,o.created,"
            "m.title,m.title_rw,m.title_en,m.title_fr,m.status AS market_status "
            "FROM orders o JOIN markets m ON m.id=o.market_id "
            "WHERE o.user_id=? AND o.status='open' ORDER BY o.id DESC",
            (uid,),
        ).fetchall()
        history = con.execute(
            "SELECT id,amount,kind,created FROM ledger "
            "WHERE user_id=? AND account='user' ORDER BY id DESC LIMIT 40",
            (uid,),
        ).fetchall()
        profit_loss = sum(market_flows.values()) + marked_value
        return {
            "balance": user["balance"],
            "available": user["balance"] - engine.reserved(con, uid, s.fee_per_contract),
            "value": user["balance"] + marked_value,
            "profit_loss": profit_loss,
            "positions": positions,
            "orders": [dict(row) for row in orders],
            "settled": settled,
            "history": [dict(row) for row in history],
        }

    @app.get("/api/notifications")
    def notifications(user=Depends(current), con=Depends(conn)):
        lifecycle_tick(con)
        uid = user["id"]
        fills = con.execute(
            "SELECT t.id,t.market_id,t.qty,t.yes_price,t.created,m.title,m.title_rw,m.title_en,m.title_fr "
            "FROM trades t JOIN orders o ON o.id=t.taker_order OR o.id=t.maker_order "
            "JOIN markets m ON m.id=t.market_id WHERE o.user_id=? "
            "GROUP BY t.id ORDER BY t.id DESC LIMIT 20",
            (uid,),
        ).fetchall()
        items = [{
            "id": f"fill:{row['id']}",
            "type": "filled",
            "market_id": row["market_id"],
            "title": row["title"],
            "title_rw": row["title_rw"],
            "title_en": row["title_en"],
            "title_fr": row["title_fr"],
            "quantity": row["qty"],
            "price": row["yes_price"],
            "created": row["created"],
        } for row in fills]
        now = time.time()
        closing = con.execute(
            "SELECT m.id,m.title,m.title_rw,m.title_en,m.title_fr,m.closes_at FROM markets m "
            "WHERE m.status='open' AND m.closes_at>? AND m.closes_at<=? AND EXISTS ("
            "SELECT 1 FROM trades t JOIN orders o ON o.id=t.taker_order OR o.id=t.maker_order "
            "WHERE o.user_id=? AND o.market_id=m.id) ORDER BY m.closes_at",
            (now, now + 86400, uid),
        ).fetchall()
        items.extend({
            "id": f"closing:{row['id']}",
            "type": "closing_soon",
            "market_id": row["id"],
            "title": row["title"],
            "title_rw": row["title_rw"],
            "title_en": row["title_en"],
            "title_fr": row["title_fr"],
            "created": row["closes_at"],
        } for row in closing)
        settled = con.execute(
            "SELECT m.id,m.title,m.title_rw,m.title_en,m.title_fr,m.outcome,m.evidence,m.status,m.closes_at "
            "FROM markets m WHERE m.status IN ('settled','voided') AND EXISTS ("
            "SELECT 1 FROM trades t JOIN orders o ON o.id=t.taker_order OR o.id=t.maker_order "
            "WHERE o.user_id=? AND o.market_id=m.id) ORDER BY m.id DESC LIMIT 20",
            (uid,),
        ).fetchall()
        items.extend({
            "id": f"settled:{row['id']}",
            "type": "settled",
            "market_id": row["id"],
            "title": row["title"],
            "title_rw": row["title_rw"],
            "title_en": row["title_en"],
            "title_fr": row["title_fr"],
            "outcome": row["outcome"],
            "evidence": row["evidence"],
            "status": row["status"],
            "created": row["closes_at"],
        } for row in settled)
        items.sort(key=lambda item: item["created"], reverse=True)
        return items

    @app.post("/api/kyc")
    def kyc(body: Kyc, user=Depends(current), con=Depends(conn)):
        nid = re.sub(r"\s", "", body.national_id)
        # A Rwandan ID is 16 digits; digits 2-5 are the birth year.
        if not re.fullmatch(r"\d{16}", nid) or int(nid[1:5]) != body.birth_date.year:
            raise HTTPException(400, "ID number and birth date do not match")
        today, b = dt.date.today(), body.birth_date
        if today.year - b.year - ((today.month, today.day) < (b.month, b.day)) < 18:
            raise HTTPException(400, "You must be 18 or older")
        if user["kyc_status"] == "verified":
            raise HTTPException(400, "Already verified")
        digest = hmac.new(s.id_pepper.encode(), nid.encode(), "sha256").hexdigest()
        status = "verified" if s.kyc_auto_approve else "pending"
        with db.tx(con):
            if con.execute("SELECT 1 FROM users WHERE nid_hash=? AND id<>?", (digest, user["id"])).fetchone():
                raise HTTPException(400, "That ID is already linked to an account")
            con.execute("UPDATE users SET kyc_status=?, nid_hash=?, nid_last4=? WHERE id=?",
                        (status, digest, nid[-4:], user["id"]))
        return {"status": status}

    @app.post("/api/limits/deposit")
    def set_limit(body: Amount, user=Depends(current), con=Depends(conn)):
        # Lowering is immediate; raising is not allowed past the current limit.
        with db.tx(con):
            now = con.execute("SELECT deposit_limit FROM users WHERE id=?", (user["id"],)).fetchone()[0]
            if body.amount > now:
                raise HTTPException(400, "You can lower your limit here. Ask support to raise it.")
            con.execute("UPDATE users SET deposit_limit=? WHERE id=?", (body.amount, user["id"]))
        return {"ok": True}

    @app.post("/api/limits/exclude")
    def exclude(body: Exclude, user=Depends(current), con=Depends(conn)):
        with db.tx(con):
            con.execute("UPDATE users SET excluded_until=MAX(excluded_until, ?) WHERE id=?",
                        (time.time() + body.days * 86400, user["id"]))
            engine.cancel_all(con, user["id"])
        return {"ok": True}

    # ---------- trading ----------
    @app.post("/api/quote")
    def quote(body: Quote, user=Depends(current), con=Depends(conn)):
        may_play(user, con, body.market_id)
        result = engine.quote_buy(con, body.market_id, body.side, body.amount,
                                  body.max_price, s.fee_per_contract, user["id"])
        enforce_position_limit(con, user["id"], body.market_id, result["contracts"])
        return result

    @app.post("/api/quote/cashout")
    def cashout_quote(body: Cashout, user=Depends(current), con=Depends(conn)):
        may_play(user, con, body.market_id)
        return engine.quote_cashout(con, user["id"], body.market_id, body.side,
                                    body.qty, s.fee_per_contract)

    @app.post("/api/orders")
    def order(body: Order, user=Depends(current), con=Depends(conn)):
        with db.tx(con):
            lifecycle.process_due(con, s.dispute_window_seconds)
            fresh = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
            may_play(fresh, con, body.market_id)
            enforce_position_limit(con, user["id"], body.market_id, body.qty)
            result = engine.place_order(con, user["id"], body.market_id, body.side, body.price,
                                        body.qty, s.fee_per_contract)
            engine.refresh_liquidity(con, body.market_id, s.fee_per_contract)
            return result

    @app.post("/api/quick-bets")
    def quick_bet(body: QuickBet, user=Depends(current), con=Depends(conn)):
        with db.tx(con):
            lifecycle.process_due(con, s.dispute_window_seconds)
            fresh = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
            may_play(fresh, con, body.market_id)
            quote = engine.quote_buy(con, body.market_id, body.side, body.amount,
                                     body.max_price, s.fee_per_contract, user["id"])
            if not quote["contracts"]:
                raise engine.TradeError("No contracts are available at or below your maximum price")
            enforce_position_limit(con, user["id"], body.market_id, quote["contracts"])
            result = engine.place_order(con, user["id"], body.market_id, body.side,
                                        body.max_price, quote["contracts"], s.fee_per_contract, "ioc")
            engine.refresh_liquidity(con, body.market_id, s.fee_per_contract)
            filled = result["filled"]
            cost = sum(fill["qty"] * fill["price"] for fill in result["fills"])
            fee = filled * s.fee_per_contract
            payout = filled * engine.PAYOUT
            return {**result, "contracts": filled,
                    "average_price": round(cost / filled, 2) if filled else None,
                    "cost": cost + fee, "fee": fee, "payout": payout,
                    "profit": payout - cost - fee}

    @app.post("/api/positions/cashout")
    def cashout(body: Cashout, user=Depends(current), con=Depends(conn)):
        with db.tx(con):
            lifecycle.process_due(con, s.dispute_window_seconds)
            fresh = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
            may_play(fresh, con, body.market_id)
            engine.quote_cashout(con, user["id"], body.market_id, body.side,
                                 body.qty, s.fee_per_contract)
            result = engine.place_order(con, user["id"], body.market_id, engine.other(body.side),
                                        99, body.qty, s.fee_per_contract, "ioc")
            filled = result["filled"]
            received = sum(fill["qty"] * (engine.PAYOUT - fill["price"] -
                                          s.fee_per_contract) for fill in result["fills"])
            engine.refresh_liquidity(con, body.market_id, s.fee_per_contract)
            return {**result, "side": body.side, "contracts": filled, "receive": received,
                    "unfilled": body.qty - filled}

    @app.delete("/api/orders/{order_id}")
    def cancel(order_id: int, user=Depends(current), con=Depends(conn)):
        with db.tx(con):
            engine.cancel_order(con, user["id"], order_id)
        return {"ok": True}

    # ---------- money ----------
    def settle_payment(con, payment_id, status):
        """Apply a final provider status exactly once."""
        if status == "pending":
            return
        with db.tx(con):
            p = con.execute("SELECT * FROM payments WHERE id=? AND status='pending'", (payment_id,)).fetchone()
            if not p:
                return
            con.execute("UPDATE payments SET status=? WHERE id=?", (status, payment_id))
            deposit_ok = p["direction"] == "deposit" and status == "success"
            refund = p["direction"] == "withdrawal" and status == "failed"
            if deposit_ok or refund:
                kind = "deposit" if deposit_ok else "refund"
                db.post(con, p["amount"], kind, user_id=p["user_id"], ref=p["reference"])
                db.post(con, -p["amount"], kind, account="external", ref=p["reference"])

    def check_payment(con, p):
        try:
            settle_payment(con, p["id"], pay.status(p["direction"], p["reference"]))
        except Exception:
            log.exception("status check failed for payment %s", p["id"])
        return con.execute("SELECT status FROM payments WHERE id=?", (p["id"],)).fetchone()[0]

    def begin_payment(con, user, direction, amount):
        reference = str(uuid.uuid4())
        with db.tx(con):
            fresh = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
            if direction == "deposit":
                may_play(fresh, con)
                used = con.execute(
                    "SELECT COALESCE(SUM(amount),0) FROM payments WHERE user_id=? AND direction='deposit' "
                    "AND status<>'failed' AND created>?", (user["id"], time.time() - 86400)).fetchone()[0]
                if used + amount > fresh["deposit_limit"]:
                    raise HTTPException(400, f"Over your 24-hour deposit limit of {fresh['deposit_limit']:,} RWF")
            else:
                if s.mode == "real" and fresh["kyc_status"] != "verified":
                    raise HTTPException(403, "Verify your national ID first")
                if amount > fresh["balance"] - engine.reserved(con, user["id"], s.fee_per_contract):
                    raise HTTPException(400, "Not enough available balance")
                # Hold the money before calling the provider.
                db.post(con, -amount, "withdrawal", user_id=user["id"], ref=reference)
                db.post(con, amount, "withdrawal", account="external", ref=reference)
            pid = con.execute(
                "INSERT INTO payments (user_id, direction, amount, reference, created) VALUES (?,?,?,?,?)",
                (user["id"], direction, amount, reference, time.time())).lastrowid
        try:
            pay.start(direction, reference, amount, user["phone"])
        except Exception:
            # The provider may still have received it, so stay pending; reconciliation decides.
            log.exception("could not confirm start of payment %s", pid)
            return {"id": pid, "status": "pending"}
        p = con.execute("SELECT * FROM payments WHERE id=?", (pid,)).fetchone()
        return {"id": pid, "status": check_payment(con, p)}

    @app.post("/api/deposit")
    def deposit(body: Amount, user=Depends(current), con=Depends(conn)):
        if user["is_admin"]:
            raise HTTPException(403, "Admin accounts cannot hold or deposit funds")
        return begin_payment(con, user, "deposit", body.amount)

    @app.post("/api/withdraw")
    def withdraw(body: Amount, user=Depends(current), con=Depends(conn)):
        if user["is_admin"]:
            raise HTTPException(403, "Admin accounts cannot hold or withdraw funds")
        return begin_payment(con, user, "withdrawal", body.amount)

    @app.post("/api/payments/{payment_id}/refresh")
    def refresh(payment_id: int, user=Depends(current), con=Depends(conn)):
        p = con.execute("SELECT * FROM payments WHERE id=? AND user_id=?",
                        (payment_id, user["id"])).fetchone()
        if not p:
            raise HTTPException(404, "No such payment")
        return {"status": check_payment(con, p) if p["status"] == "pending" else p["status"]}

    # ---------- admin ----------
    @app.get("/api/admin/overview")
    def overview(user=Depends(admin_roles("read_only")), con=Depends(conn)):
        return {"kyc": [dict(r) for r in con.execute(
                    "SELECT id, name, phone, nid_last4 FROM users WHERE kyc_status='pending'")],
                "accounts": dict(con.execute("SELECT name, balance FROM system_accounts").fetchall()),
                "pending_payments": con.execute(
                    "SELECT COUNT(*) FROM payments WHERE status='pending'").fetchone()[0]}

    @app.get("/api/admin/dashboard")
    def dashboard(user=Depends(admin_roles("read_only")), con=Depends(conn)):
        now = time.time()
        bot = con.execute(
            "SELECT id,balance FROM users WHERE is_bot=1 LIMIT 1").fetchone()
        funding = 0
        if bot:
            funding = con.execute(
                "SELECT COALESCE(SUM(amount),0) FROM ledger "
                "WHERE user_id=? AND kind='liquidity-funding'",
                (bot["id"],)).fetchone()[0]
        ledger_sum = con.execute("SELECT COALESCE(SUM(amount),0) FROM ledger").fetchone()[0]
        user_mismatch = con.execute(
            "SELECT COUNT(*) FROM users u WHERE u.is_bot=0 AND u.balance<>("
            "SELECT COALESCE(SUM(amount),0) FROM ledger l "
            "WHERE l.user_id=u.id AND l.account='user')").fetchone()[0]
        system_mismatch = con.execute(
            "SELECT COUNT(*) FROM system_accounts s WHERE s.balance<>("
            "SELECT COALESCE(SUM(amount),0) FROM ledger l "
            "WHERE l.account=s.name)").fetchone()[0]
        return {
            "active_users": con.execute(
                "SELECT COUNT(*) FROM sessions WHERE expires>?", (now,)).fetchone()[0],
            "volume": con.execute("SELECT COALESCE(SUM(qty),0) FROM trades").fetchone()[0],
            "open_interest": con.execute(
                "SELECT COALESCE(SUM(yes+no),0) FROM positions").fetchone()[0],
            "fees": con.execute(
                "SELECT balance FROM system_accounts WHERE name='fees'").fetchone()[0],
            "bot_profit_loss": (bot["balance"] - funding) if bot else 0,
            "pending_tasks": {
                "kyc": con.execute(
                    "SELECT COUNT(*) FROM users WHERE kyc_status='pending'").fetchone()[0],
                "closed_markets": con.execute(
                    "SELECT COUNT(*) FROM markets WHERE status='closed'").fetchone()[0],
                "open_disputes": con.execute(
                    "SELECT COUNT(*) FROM disputes WHERE status='open'").fetchone()[0],
                "adjustments": con.execute(
                    "SELECT COUNT(*) FROM settlement_adjustments WHERE status='proposed'"
                ).fetchone()[0],
            },
            "integrations": {
                "payments": {
                    "provider": s.payment_provider,
                    "status": "configured",
                },
            },
            "ledger": {
                "zero_sum": ledger_sum == 0,
                "balances_match": user_mismatch == 0 and system_mismatch == 0,
                "user_mismatches": user_mismatch,
                "system_mismatches": system_mismatch,
            },
        }

    @app.get("/api/admin/connectors")
    def admin_connectors(user=Depends(admin_roles("read_only")), con=Depends(conn)):
        rows = con.execute(
            "SELECT * FROM connectors ORDER BY type,name").fetchall()
        return {
            "registry": connectors.registry(),
            "instances": [connector_view(row) for row in rows],
        }

    @app.get("/api/admin/data-sources")
    def admin_data_sources(user=Depends(admin_roles("read_only")), con=Depends(conn)):
        rows = con.execute(
            "SELECT * FROM data_sources ORDER BY name").fetchall()
        instances = []
        for row in rows:
            definition = sources.REGISTRY[row["source_key"]]
            config = connectors.decrypt_config(
                row["config_encrypted"], s.connector_secret_key)
            for key in definition["secret_fields"]:
                if key in config:
                    config[key] = "********"
            instances.append({
                "id": row["id"], "source_key": row["source_key"], "name": row["name"],
                "enabled": bool(row["enabled"]), "config": config,
                "health": row["health"], "last_success": row["last_success"],
                "last_error": row["last_error"],
                "requests_used_today": row["requests_used_today"],
                "request_limit": row["request_limit"],
                "next_run": (lambda next_row: next_row["next_run"] if next_row else None)(
                    con.execute(
                        "SELECT next_run FROM sync_jobs WHERE source_id=? "
                        "ORDER BY next_run LIMIT 1", (row["id"],)).fetchone()),
            })
        return {"registry": sources.registry(), "instances": instances}

    @app.post("/api/admin/data-sources")
    def save_data_source(body: DataSourceSave,
                         user=Depends(admin_roles("owner")), con=Depends(conn)):
        try:
            config = sources.normalize_config(body.source_key, body.config)
        except ValueError as exc:
            raise HTTPException(400, str(exc))
        now = time.time()
        with db.tx(con):
            source_id = con.execute(
                "INSERT INTO data_sources "
                "(source_key,name,enabled,config_encrypted,health,request_limit,created,updated) "
                "VALUES (?,?,?,?,?,?,?,?)",
                (body.source_key, body.name.strip(), int(body.enabled),
                 connectors.encrypt_config(config, s.connector_secret_key),
                 "unknown", body.request_limit, now, now)).lastrowid
            audit_admin(con, user["id"], "data-source-created", "data_source",
                        source_id, {"source_key": body.source_key,
                                    "enabled": body.enabled})
            if body.enabled and body.source_key == "sportscore":
                con.execute(
                    "INSERT INTO sync_jobs "
                    "(source_id,job_type,schedule_seconds,next_run,lease_owner,lease_expiry) "
                    "VALUES (?,?,?,?,NULL,NULL)",
                    (source_id, "live", 900, now))
                con.execute(
                    "INSERT INTO sync_jobs "
                    "(source_id,job_type,schedule_seconds,next_run,lease_owner,lease_expiry) "
                    "VALUES (?,?,?,?,NULL,NULL)",
                    (source_id, "full", 21600, now))
        return {"id": source_id}

    @app.post("/api/admin/data-sources/{source_id}/test")
    def test_data_source(source_id: int,
                         user=Depends(admin_roles("owner")), con=Depends(conn)):
        row = con.execute("SELECT * FROM data_sources WHERE id=?", (source_id,)).fetchone()
        if not row:
            raise HTTPException(404, "No such data source")
        if row["source_key"] != "dummy":
            raise HTTPException(501, "Provider is not implemented")
        now = time.time()
        today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
        used = row["requests_used_today"] if row["request_day"] == today else 0
        if used >= row["request_limit"]:
            raise HTTPException(429, "Source request budget exhausted")
        with db.tx(con):
            con.execute(
                "UPDATE data_sources SET health='healthy',last_success=?,last_error=NULL,"
                "requests_used_today=?,request_day=?,updated=? WHERE id=?",
                (now, used + 1, today, now, source_id))
            con.execute(
                "INSERT INTO sync_runs "
                "(source_id,job_type,started,ended,outcome,http_status,requests_used,records_changed) "
                "VALUES (?,?,?,?,?,?,?,?)",
                (source_id, "test", now, time.time(), "success", 200, 1, 0))
        return {"ok": True, "status": "Dummy source is ready"}

    @app.put("/api/admin/data-sources/{source_id}")
    def update_data_source(source_id: int, body: DataSourceSave,
                           user=Depends(admin_roles("owner")), con=Depends(conn)):
        row = con.execute("SELECT * FROM data_sources WHERE id=?", (source_id,)).fetchone()
        if not row:
            raise HTTPException(404, "No such data source")
        config = sources.normalize_config(body.source_key, body.config)
        with db.tx(con):
            con.execute(
                "UPDATE data_sources SET name=?,enabled=?,config_encrypted=?,"
                "request_limit=?,updated=? WHERE id=?",
                (body.name.strip(), int(body.enabled),
                 connectors.encrypt_config(config, s.connector_secret_key),
                 body.request_limit, time.time(), source_id))
        return {"ok": True}

    @app.post("/api/admin/data-sources/{source_id}/sync")
    def sync_data_source(source_id: int,
                         user=Depends(admin_roles("owner")), con=Depends(conn)):
        row = con.execute("SELECT * FROM data_sources WHERE id=?", (source_id,)).fetchone()
        if not row:
            raise HTTPException(404, "No such data source")
        if row["source_key"] == "sportscore":
            config = connectors.decrypt_config(row["config_encrypted"], s.connector_secret_key)
            competition_slug = config.get("competition_slug") or "national-basketball-association"
            now = time.time()
            today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
            used = row["requests_used_today"] if row["request_day"] == today else 0
            if used + 11 > row["request_limit"]:
                raise HTTPException(429, "SportScore sync would exceed the daily request cap")
            records_changed = 0
            requests_used = 0
            try:
                for offset in range(-1, 8):
                    day = (dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=offset)).strftime("%Y-%m-%d")
                    payload = sportscore.fixtures(day, competition_slug)
                    requests_used += 1
                    records = sportscore.normalize_matches(payload)
                    for record in records:
                        provider_ref = str(record["provider_ref"])
                        existing = con.execute(
                            "SELECT id FROM games WHERE sport='basketball' AND league=? AND provider_ref=?",
                            (competition_slug, provider_ref)).fetchone()
                        if existing:
                            con.execute(
                                "UPDATE games SET status=?,status_text=?,home_score=?,away_score=?,"
                                "start_time=?,home_team_name=?,away_team_name=?,"
                                "last_updated=?,freshness=? ,updated=? WHERE id=?",
                                (record["status"], record["status_text"], record["home_score"],
                                 record["away_score"], record["start_time"], record["home"], record["away"],
                                 now, "final" if record["status"] == "finished" else "fresh",
                                 now, existing["id"]))
                        else:
                            con.execute(
                                "INSERT INTO games "
                                "(sport,league,provider_ref,status,status_text,home_score,away_score,"
                                "start_time,home_team_name,away_team_name,"
                                "last_updated,freshness,updated) "
                                "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                                ("basketball", competition_slug, provider_ref, record["status"],
                                 record["status_text"], record["home_score"], record["away_score"],
                                 record["start_time"], record["home"], record["away"], now,
                                 "final" if record["status"] == "finished" else "fresh", now))
                        records_changed += 1
                sportscore.live()
                requests_used += 1
                standings_payload = sportscore.standings(competition_slug)
                con.execute(
                    "INSERT INTO standings (sport,league,payload,updated) VALUES (?,?,?,?)",
                    ("basketball", competition_slug,
                     json.dumps(standings_payload, separators=(",", ":")), now))
                requests_used += 1
            except HTTPException:
                raise
            except Exception as exc:
                with db.tx(con):
                    con.execute(
                        "UPDATE data_sources SET health='error',last_error=?,updated=? WHERE id=?",
                        (str(exc)[:500], now, source_id))
                raise HTTPException(502, "SportScore synchronization failed")
            today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
            used = row["requests_used_today"] if row["request_day"] == today else 0
            with db.tx(con):
                con.execute(
                    "UPDATE data_sources SET health='healthy',last_success=?,last_error=NULL,"
                    "requests_used_today=?,request_day=?,updated=? WHERE id=?",
                    (now, used + requests_used, today, now, source_id))
                con.execute(
                    "INSERT INTO sync_runs "
                    "(source_id,job_type,started,ended,outcome,http_status,requests_used,records_changed) "
                    "VALUES (?,?,?,?,?,?,?,?)",
                    (source_id, "manual", now, time.time(), "success", 200,
                     requests_used, records_changed))
            return {"ok": True, "status": "SportScore sync completed",
                    "requests_used": requests_used, "records_changed": records_changed}
        if row["source_key"] != "dummy":
            raise HTTPException(501, "Provider is not implemented")
        now = time.time()
        today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
        used = row["requests_used_today"] if row["request_day"] == today else 0
        if used >= row["request_limit"]:
            raise HTTPException(429, "Source request budget exhausted")
        with db.tx(con):
            con.execute(
                "UPDATE data_sources SET health='healthy',last_success=?,last_error=NULL,"
                "requests_used_today=?,request_day=?,updated=? WHERE id=?",
                (now, used + 1, today, now, source_id))
            con.execute(
                "INSERT INTO sync_runs "
                "(source_id,job_type,started,ended,outcome,http_status,requests_used,records_changed) "
                "VALUES (?,?,?,?,?,?,?,?)",
                (source_id, "manual", now, time.time(), "success", 200, 1, 0))
        return {"ok": True, "status": "Dummy sync completed"}

    @app.post("/api/admin/data-sources/{source_id}/sync/live")
    def sync_sportscore_live(source_id: int,
                             user=Depends(admin_roles("owner")), con=Depends(conn)):
        row = con.execute("SELECT * FROM data_sources WHERE id=?", (source_id,)).fetchone()
        if not row:
            raise HTTPException(404, "No such data source")
        if row["source_key"] != "sportscore":
            raise HTTPException(400, "Live sync is only available for SportScore")
        today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
        used = row["requests_used_today"] if row["request_day"] == today else 0
        if used >= row["request_limit"]:
            now = time.time()
            with db.tx(con):
                con.execute(
                    "UPDATE data_sources SET health='paused',last_error=?,updated=? WHERE id=?",
                    ("Request budget exhausted; live sync stopped", now, source_id))
                con.execute(
                    "INSERT INTO sync_runs "
                    "(source_id,job_type,started,ended,outcome,http_status,requests_used,error) "
                    "VALUES (?,?,?,?,?,?,?,?)",
                    (source_id, "live", now, now, "budget_exhausted", 429, 0,
                     "Request budget exhausted"))
            raise HTTPException(429, "Source request budget exhausted; live sync stopped")
        now = time.time()
        started = now
        try:
            payload = sportscore.live()
            actual_requests = max(1, sportscore.LAST_REQUEST_ATTEMPTS)
            if used + actual_requests > row["request_limit"]:
                raise HTTPException(429, "SportScore live request would exceed the daily request cap")
            records = [
                record for record in sportscore.normalize_matches(payload)
                if payload.get("matches") and any(
                    match.get("url") == record["provider_ref"]
                    and match.get("competition_slug") == "national-basketball-association"
                    for match in payload["matches"]
                )
            ]
            for record in records:
                provider_ref = str(record["provider_ref"])
                existing = con.execute(
                    "SELECT id FROM games WHERE sport='basketball' "
                    "AND league='national-basketball-association' AND provider_ref=?",
                    (provider_ref,),).fetchone()
                if existing:
                    con.execute(
                        "UPDATE games SET status=?,status_text=?,home_score=?,away_score=?,"
                        "start_time=?,last_updated=?,freshness='fresh',updated=? WHERE id=?",
                        (record["status"], record["status_text"], record["home_score"],
                         record["away_score"], record["start_time"], now, now, existing["id"]))
                else:
                    con.execute(
                        "INSERT INTO games "
                        "(sport,league,provider_ref,status,status_text,home_score,away_score,"
                        "start_time,last_updated,freshness,updated) "
                        "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                        ("basketball", "national-basketball-association", provider_ref,
                         record["status"], record["status_text"], record["home_score"],
                         record["away_score"], record["start_time"], now, "fresh", now))
        except Exception as exc:
            with db.tx(con):
                con.execute(
                    "UPDATE data_sources SET health='error',last_error=?,updated=? WHERE id=?",
                    (str(exc)[:500], now, source_id))
                con.execute(
                    "INSERT INTO sync_runs "
                    "(source_id,job_type,started,ended,outcome,http_status,requests_used,error) "
                    "VALUES (?,?,?,?,?,?,?,?)",
                    (source_id, "live", started, time.time(), "error", None, 1, str(exc)[:500]))
            raise HTTPException(502, "SportScore live sync failed")
        with db.tx(con):
            con.execute(
                "UPDATE data_sources SET health='healthy',last_success=?,last_error=NULL,"
                "requests_used_today=?,request_day=?,updated=? WHERE id=?",
                (now, used + actual_requests, today, now, source_id))
            con.execute(
                "INSERT INTO sync_runs "
                "(source_id,job_type,started,ended,outcome,http_status,requests_used,records_changed) "
                "VALUES (?,?,?,?,?,?,?,?)",
                (source_id, "live", started, time.time(), "success", 200,
                 actual_requests, len(records)))
        return {"ok": True, "requests_used": actual_requests, "records_changed": len(records)}

    @app.get("/api/admin/data-sources/{source_id}/runs")
    def data_source_runs(source_id: int,
                         user=Depends(admin_roles("read_only")), con=Depends(conn)):
        rows = con.execute(
            "SELECT * FROM sync_runs WHERE source_id=? ORDER BY id DESC LIMIT 20",
            (source_id,)).fetchall()
        return [dict(row) for row in rows]

    @app.post("/api/admin/connectors")
    def save_connector(body: ConnectorSave,
                       user=Depends(admin_roles("owner")), con=Depends(conn)):
        try:
            connectors.validate_config(body.type, body.config)
        except ValueError as exc:
            raise HTTPException(400, str(exc))
        now = time.time()
        with db.tx(con):
            connector_id = con.execute(
                "INSERT INTO connectors "
                "(type,name,enabled,config_encrypted,next_run_at,created,updated) "
                "VALUES (?,?,?,?,?,?,?)",
                (body.type, body.name.strip(), int(body.enabled),
                 connectors.encrypt_config(body.config, s.connector_secret_key),
                 now, now, now)).lastrowid
            audit_admin(con, user["id"], "connector-created", "connector",
                        connector_id, {"type": body.type, "enabled": body.enabled})
        return {"id": connector_id}

    @app.put("/api/admin/connectors/{connector_id}")
    def update_connector(connector_id: int, body: ConnectorUpdate,
                         user=Depends(admin_roles("owner")), con=Depends(conn)):
        row = con.execute(
            "SELECT * FROM connectors WHERE id=?", (connector_id,)).fetchone()
        if not row:
            raise HTTPException(404, "No such connector")
        old_config = connectors.decrypt_config(
            row["config_encrypted"], s.connector_secret_key)
        secret_fields = connectors.REGISTRY[row["type"]]["secret_fields"]
        for key in secret_fields:
            if body.config.get(key) == "********":
                body.config[key] = old_config.get(key, "")
        try:
            connectors.validate_config(row["type"], body.config)
        except ValueError as exc:
            raise HTTPException(400, str(exc))
        with db.tx(con):
            con.execute(
                "UPDATE connectors SET name=?,enabled=?,config_encrypted=?,updated=? "
                "WHERE id=?",
                (body.name.strip(), int(body.enabled),
                 connectors.encrypt_config(body.config, s.connector_secret_key),
                 time.time(), connector_id))
            audit_admin(con, user["id"], "connector-updated", "connector",
                        connector_id, {"enabled": body.enabled})
        return {"ok": True}

    @app.post("/api/admin/connectors/{connector_id}/test")
    def test_connector(connector_id: int,
                       user=Depends(admin_roles("owner")), con=Depends(conn)):
        try:
            row, config = connectors.connector_config(
                con, connector_id, s.connector_secret_key)
            return connectors.test_connector(row["type"], config)
        except ValueError as exc:
            raise HTTPException(400, str(exc))

    @app.post("/api/admin/connectors/{connector_id}/run")
    def run_connector(connector_id: int,
                      user=Depends(admin_roles("owner")), con=Depends(conn)):
        try:
            with db.tx(con):
                result = connectors.run_connector(
                    con, connector_id, s.connector_secret_key)
        except ValueError as exc:
            raise HTTPException(400, str(exc))
        return result

    @app.get("/api/admin/connectors/{connector_id}/runs")
    def connector_runs(connector_id: int,
                       user=Depends(admin_roles("read_only")), con=Depends(conn)):
        rows = con.execute(
            "SELECT * FROM connector_runs WHERE connector_id=? ORDER BY id DESC LIMIT 100",
            (connector_id,)).fetchall()
        return [dict(row) for row in rows]

    @app.get("/api/admin/connectors/proposals")
    def connector_proposals(user=Depends(admin_roles("resolver", "read_only")),
                            con=Depends(conn)):
        rows = con.execute(
            "SELECT p.*,c.type,c.name FROM connector_proposals p "
            "JOIN connectors c ON c.id=p.connector_id ORDER BY p.id DESC LIMIT 200"
        ).fetchall()
        return [dict(row) for row in rows]

    @app.get("/api/admin/webhooks")
    def admin_webhooks(user=Depends(admin_roles("read_only")), con=Depends(conn)):
        rows = con.execute(
            "SELECT id,url,event_types,enabled,created FROM webhooks ORDER BY id DESC"
        ).fetchall()
        return [dict(row) for row in rows]

    @app.post("/api/admin/webhooks")
    def save_webhook(body: WebhookSave,
                     user=Depends(admin_roles("owner")), con=Depends(conn)):
        try:
            connectors.safe_url(body.url)
        except ValueError as exc:
            raise HTTPException(400, str(exc))
        if not body.event_types:
            raise HTTPException(400, "Choose at least one event")
        now = time.time()
        with db.tx(con):
            webhook_id = con.execute(
                "INSERT INTO webhooks (url,secret_encrypted,event_types,enabled,created)"
                " VALUES (?,?,?,?,?)",
                (body.url, connectors.encrypt_config(
                    {"secret": body.secret}, s.connector_secret_key),
                 json.dumps(body.event_types), 1, now)).lastrowid
            audit_admin(con, user["id"], "webhook-created", "webhook",
                        webhook_id, {"event_types": body.event_types})
        return {"id": webhook_id}

    @app.post("/api/admin/webhooks/{webhook_id}/test")
    def test_webhook(webhook_id: int,
                     user=Depends(admin_roles("owner")), con=Depends(conn)):
        row = con.execute(
            "SELECT id FROM webhooks WHERE id=?", (webhook_id,)).fetchone()
        if not row:
            raise HTTPException(404, "No such webhook")
        with db.tx(con):
            connectors.create_webhook_delivery(
                con, webhook_id, "test", {"ok": True, "brand": branding.BRAND["name"]})
            connectors.process_webhook_deliveries(con, s.connector_secret_key)
        delivery = con.execute(
            "SELECT * FROM webhook_deliveries WHERE webhook_id=? ORDER BY id DESC LIMIT 1",
            (webhook_id,)).fetchone()
        return dict(delivery)

    @app.get("/api/admin/api-keys")
    def admin_api_keys(user=Depends(admin_roles("owner")), con=Depends(conn)):
        rows = con.execute(
            "SELECT id,name,prefix,scopes,rate_limit,enabled,created,last_used_at "
            "FROM api_keys ORDER BY id DESC").fetchall()
        return [dict(row) for row in rows]

    @app.post("/api/admin/api-keys")
    def create_api_key(body: ApiKeyCreate,
                       user=Depends(admin_roles("owner")), con=Depends(conn)):
        if body.scopes != ["markets:read"]:
            raise HTTPException(400, "The demo API key only supports markets:read")
        token = "esekoko_" + secrets.token_urlsafe(32)
        now = time.time()
        with db.tx(con):
            key_id = con.execute(
                "INSERT INTO api_keys "
                "(name,key_hash,prefix,scopes,rate_limit,enabled,created)"
                " VALUES (?,?,?,?,?,?,?)",
                (body.name.strip(), sha(token), token[:12], json.dumps(body.scopes),
                 body.rate_limit, 1, now)).lastrowid
            audit_admin(con, user["id"], "api-key-created", "api_key",
                        key_id, {"scopes": body.scopes, "rate_limit": body.rate_limit})
        return {"id": key_id, "key": token}

    @app.delete("/api/admin/api-keys/{key_id}")
    def revoke_api_key(key_id: int,
                       user=Depends(admin_roles("owner")), con=Depends(conn)):
        with db.tx(con):
            result = con.execute(
                "UPDATE api_keys SET enabled=0 WHERE id=? AND enabled=1",
                (key_id,))
            if result.rowcount == 0:
                raise HTTPException(404, "No active API key")
            audit_admin(con, user["id"], "api-key-revoked", "api_key",
                        key_id, {})
        return {"ok": True}

    @app.get("/api/admin/roles")
    def admin_roles_list(user=Depends(admin_roles("read_only"))):
        return {"roles": ["owner", "market_creator", "resolver",
                          "support", "finance", "read_only"]}

    @app.post("/api/admin/users/{user_id}/role")
    def assign_admin_role(user_id: int, body: RoleAssignment,
                          user=Depends(admin_roles("owner")), con=Depends(conn)):
        allowed = {"owner", "market_creator", "resolver", "support", "finance", "read_only"}
        if body.role not in allowed:
            raise HTTPException(400, "Unknown admin role")
        with db.tx(con):
            target = con.execute(
                "SELECT id,is_admin,admin_role FROM users WHERE id=?", (user_id,)).fetchone()
            if not target or not target["is_admin"]:
                raise HTTPException(404, "No such admin account")
            if target["admin_role"] == "owner" and body.role != "owner":
                owners = con.execute(
                    "SELECT COUNT(*) FROM users WHERE is_admin=1 AND admin_role='owner'"
                ).fetchone()[0]
                if owners <= 1:
                    raise HTTPException(409, "At least one owner is required")
            con.execute("UPDATE users SET admin_role=? WHERE id=?", (body.role, user_id))
            audit_admin(con, user["id"], "role-assigned", "admin", user_id,
                        {"role": body.role, "reason": body.reason.strip()})
        return {"role": body.role}

    @app.get("/api/admin/users")
    def admin_users(q: str = "", user=Depends(admin_roles("support", "read_only")),
                    con=Depends(conn)):
        query = "%"+q.strip()+"%"
        rows = con.execute(
            "SELECT id,phone,name,is_admin,admin_role,kyc_status,balance,"
            "deposit_limit,excluded_until,created FROM users "
            "WHERE is_bot=0 AND (phone LIKE ? OR name LIKE ?) "
            "ORDER BY created DESC LIMIT 200", (query, query)).fetchall()
        return [dict(row) for row in rows]

    @app.get("/api/admin/users/{user_id}")
    def admin_user(user_id: int, user=Depends(admin_roles("support", "read_only")),
                   con=Depends(conn)):
        target = con.execute(
            "SELECT id,phone,name,is_admin,admin_role,kyc_status,balance,"
            "deposit_limit,excluded_until,created FROM users "
            "WHERE id=? AND is_bot=0", (user_id,)).fetchone()
        if not target:
            raise HTTPException(404, "No such user")
        positions = con.execute(
            "SELECT p.*,m.title,m.title_rw,m.title_en,m.title_fr,m.status "
            "FROM positions p JOIN markets m ON m.id=p.market_id "
            "WHERE p.user_id=? ORDER BY p.market_id", (user_id,)).fetchall()
        ledger = con.execute(
            "SELECT id,amount,kind,ref,created FROM ledger "
            "WHERE user_id=? AND account='user' ORDER BY id DESC LIMIT 200",
            (user_id,)).fetchall()
        orders = con.execute(
            "SELECT o.id,o.market_id,o.side,o.price,o.remaining,o.status,m.title "
            "FROM orders o JOIN markets m ON m.id=o.market_id "
            "WHERE o.user_id=? ORDER BY o.id DESC LIMIT 100", (user_id,)).fetchall()
        return {
            "user": dict(target),
            "positions": [dict(row) for row in positions],
            "ledger": [dict(row) for row in ledger],
            "orders": [dict(row) for row in orders],
        }

    @app.post("/api/admin/users/{user_id}/limits")
    def change_user_limit(user_id: int, body: UserLimit,
                          user=Depends(admin_roles("support")), con=Depends(conn)):
        with db.tx(con):
            target = con.execute(
                "SELECT id FROM users WHERE id=? AND is_bot=0", (user_id,)).fetchone()
            if not target:
                raise HTTPException(404, "No such user")
            con.execute("UPDATE users SET deposit_limit=? WHERE id=?",
                        (body.deposit_limit, user_id))
            audit_admin(con, user["id"], "deposit-limit-changed", "user", user_id,
                        {"deposit_limit": body.deposit_limit, "reason": body.reason.strip()})
        return {"deposit_limit": body.deposit_limit}

    @app.post("/api/admin/users/{user_id}/suspend")
    def suspend_user(user_id: int, body: SuspendUser,
                     user=Depends(admin_roles("support")), con=Depends(conn)):
        with db.tx(con):
            target = con.execute(
                "SELECT id FROM users WHERE id=? AND is_bot=0", (user_id,)).fetchone()
            if not target:
                raise HTTPException(404, "No such user")
            excluded_until = time.time() + body.days * 86400 if body.days else 0
            con.execute("UPDATE users SET excluded_until=? WHERE id=?",
                        (excluded_until, user_id))
            audit_admin(con, user["id"], "user-suspended" if body.days else "user-unsuspended",
                        "user", user_id,
                        {"days": body.days, "reason": body.reason.strip()})
        return {"excluded_until": excluded_until}

    @app.get("/api/admin/finance")
    def admin_finance(user=Depends(admin_roles("finance", "read_only")),
                      con=Depends(conn)):
        ledger = con.execute(
            "SELECT l.id,l.user_id,l.account,l.amount,l.kind,l.ref,l.created,"
            "u.name AS user_name FROM ledger l LEFT JOIN users u ON u.id=l.user_id "
            "ORDER BY l.id DESC LIMIT 500").fetchall()
        payments = con.execute(
            "SELECT p.*,u.name AS user_name FROM payments p "
            "JOIN users u ON u.id=p.user_id ORDER BY p.id DESC LIMIT 200").fetchall()
        accounts = con.execute(
            "SELECT name,balance FROM system_accounts ORDER BY name").fetchall()
        return {
            "accounts": [dict(row) for row in accounts],
            "ledger": [dict(row) for row in ledger],
            "payments": [dict(row) for row in payments],
        }

    @app.get("/api/admin/risk")
    def admin_risk(user=Depends(admin_roles("read_only")), con=Depends(conn)):
        trades = con.execute(
            "WITH ranked AS ("
            "SELECT t.*, LAG(t.yes_price) OVER "
            "(PARTITION BY t.market_id ORDER BY t.id) AS previous_price "
            "FROM trades t)"
            "SELECT r.*,m.title,m.closes_at,"
            "o1.user_id AS taker_user,o2.user_id AS maker_user,"
            "u1.name AS taker_name,u2.name AS maker_name "
            "FROM ranked r JOIN markets m ON m.id=r.market_id "
            "JOIN orders o1 ON o1.id=r.taker_order "
            "JOIN orders o2 ON o2.id=r.maker_order "
            "JOIN users u1 ON u1.id=o1.user_id JOIN users u2 ON u2.id=o2.user_id "
            "ORDER BY r.id DESC LIMIT 300").fetchall()
        limits = con.execute(
            "SELECT r.*,u.name AS user_name,m.title AS market_title "
            "FROM risk_limits r JOIN users u ON u.id=r.user_id "
            "JOIN markets m ON m.id=r.market_id ORDER BY r.created DESC").fetchall()
        positions = con.execute(
            "SELECT p.*,u.name AS user_name,m.title AS market_title "
            "FROM positions p JOIN users u ON u.id=p.user_id "
            "JOIN markets m ON m.id=p.market_id "
            "WHERE p.yes>0 OR p.no>0 ORDER BY (p.yes+p.no) DESC LIMIT 100").fetchall()
        emergency = con.execute(
            "SELECT value FROM meta WHERE key='trading_emergency_stop'").fetchone()
        return {
            "trades": [dict(row) for row in trades],
            "limits": [dict(row) for row in limits],
            "positions": [dict(row) for row in positions],
            "emergency_stop": emergency["value"] == "1" if emergency else False,
        }

    @app.post("/api/admin/risk/limits")
    def set_risk_limit(body: RiskLimit, user=Depends(admin_roles("owner")),
                       con=Depends(conn)):
        with db.tx(con):
            target = con.execute(
                "SELECT id FROM users WHERE id=? AND is_bot=0", (body.user_id,)).fetchone()
            market = con.execute(
                "SELECT id FROM markets WHERE id=?", (body.market_id,)).fetchone()
            if not target or not market:
                raise HTTPException(404, "No such user or market")
            con.execute(
                "INSERT INTO risk_limits (user_id,market_id,position_limit,reason,"
                "actor_id,created) VALUES (?,?,?,?,?,?) "
                "ON CONFLICT(user_id,market_id) DO UPDATE SET "
                "position_limit=excluded.position_limit,reason=excluded.reason,"
                "actor_id=excluded.actor_id,created=excluded.created",
                (body.user_id, body.market_id, body.position_limit,
                 body.reason.strip(), user["id"], time.time()))
            audit_admin(con, user["id"], "risk-limit-set", "risk_limit",
                        body.user_id, {"market_id": body.market_id,
                                       "position_limit": body.position_limit,
                                       "reason": body.reason.strip()})
        return {"ok": True}

    @app.post("/api/admin/risk/emergency-stop")
    def emergency_stop(body: EmergencyStop, user=Depends(admin_roles("owner")),
                       con=Depends(conn)):
        with db.tx(con):
            con.execute(
                "UPDATE meta SET value=? WHERE key='trading_emergency_stop'",
                ("1" if body.enabled else "0",))
            audit_admin(con, user["id"], "emergency-stop-changed", "settings", None,
                        {"enabled": body.enabled, "reason": body.reason.strip()})
        return {"enabled": body.enabled}

    @app.get("/api/admin/settings")
    def admin_settings(user=Depends(admin_roles("read_only")), con=Depends(conn)):
        emergency = con.execute(
            "SELECT value FROM meta WHERE key='trading_emergency_stop'").fetchone()
        liquidity = con.execute(
            "SELECT value FROM meta WHERE key='liquidity_bot_enabled'").fetchone()
        logos = con.execute(
            "SELECT value FROM meta WHERE key='logos_enabled'").fetchone()
        live_position_limit = con.execute(
            "SELECT value FROM meta WHERE key='nba_live_position_limit'").fetchone()
        return {
            "mode": s.mode,
            "fee": s.fee_per_contract,
            "dispute_window_seconds": s.dispute_window_seconds,
            "payment_provider": s.payment_provider,
            "emergency_stop": emergency["value"] == "1" if emergency else False,
            "liquidity_enabled": liquidity["value"] == "1" if liquidity else False,
            "logos_enabled": logos["value"] == "1" if logos else True,
            "nba_live_position_limit": int(live_position_limit["value"])
            if live_position_limit else 100,
        }

    @app.post("/api/admin/settings/logos")
    def admin_logos_setting(body: LogoSetting,
                            user=Depends(admin_roles("owner")), con=Depends(conn)):
        with db.tx(con):
            con.execute(
                "UPDATE meta SET value=? WHERE key='logos_enabled'",
                ("1" if body.enabled else "0",))
            audit_admin(con, user["id"], "logo-setting-changed", "settings", None,
                        {"enabled": body.enabled})
        return {"enabled": body.enabled}

    @app.get("/api/admin/audit")
    def admin_audit(user=Depends(admin_roles("read_only")), con=Depends(conn)):
        admin_rows = con.execute(
            "SELECT a.*,u.name AS actor_name FROM admin_audit a "
            "LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 300").fetchall()
        market_rows = con.execute(
            "SELECT a.*,u.name AS actor_name FROM market_audit a "
            "LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 300").fetchall()
        return {
            "admin": [dict(row) for row in admin_rows],
            "market": [dict(row) for row in market_rows],
        }

    @app.post("/api/admin/kyc/{user_id}/{decision}")
    def decide_kyc(user_id: int, decision: str,
                   user=Depends(admin_roles("support")), con=Depends(conn)):
        if decision not in ("approve", "reject"):
            raise HTTPException(400, "approve or reject")
        with db.tx(con):
            if decision == "approve":
                con.execute("UPDATE users SET kyc_status='verified' WHERE id=? AND kyc_status='pending'", (user_id,))
            else:
                con.execute("UPDATE users SET kyc_status='none', nid_hash=NULL, nid_last4=NULL "
                            "WHERE id=? AND kyc_status='pending'", (user_id,))
        return {"ok": True}

    @app.post("/api/admin/reconcile")
    def reconcile(user=Depends(admin_roles("finance")), con=Depends(conn)):
        rows = con.execute("SELECT * FROM payments WHERE status='pending'").fetchall()
        return {"results": [check_payment(con, p) for p in rows]}

    @app.post("/api/admin/markets")
    def new_market(body: NewMarket, user=Depends(admin_roles("market_creator")),
                   con=Depends(conn)):
        if (body.category not in seed.CATEGORIES or body.closes_at <= time.time()
                or body.closes_at <= body.opens_at
                or (body.expected_publication_at is not None
                    and body.expected_publication_at < body.closes_at)
                or (body.latest_determination_at is not None
                    and body.latest_determination_at < body.closes_at)):
            raise HTTPException(400, "Pick a valid category and ordered future market times")
        with db.tx(con):
            if body.event_id is not None:
                event = con.execute("SELECT category FROM events WHERE id=?", (body.event_id,)).fetchone()
                if not event:
                    raise HTTPException(400, "No such event")
                if event["category"] != body.category:
                    raise HTTPException(400, "Market and event categories must match")
                if con.execute(
                    "SELECT 1 FROM markets WHERE event_id=? AND status IN ('settled','voided') LIMIT 1",
                    (body.event_id,)).fetchone():
                    raise HTTPException(400, "Cannot add a market to a settled event")
            market_id = seed.insert(
                con, body.category, body.title_en.strip() or body.title.strip(),
                body.rules_en.strip() or body.rules.strip(), body.source.strip(),
                body.closes_at, body.event_id, status="draft", open_at=body.opens_at,
                expected_publication_at=body.expected_publication_at,
                latest_determination_at=body.latest_determination_at,
                delay_policy=body.delay_policy.strip(), revision_policy=body.revision_policy.strip(),
                cancellation_policy=body.cancellation_policy.strip(),
                title_translations={
                    "rw": body.title_rw.strip(),
                    "en": body.title_en.strip() or body.title.strip(),
                    "fr": body.title_fr.strip(),
                },
                rule_translations={
                    "rw": body.rules_rw.strip(),
                    "en": body.rules_en.strip() or body.rules.strip(),
                    "fr": body.rules_fr.strip(),
                })
            return {"id": market_id, "status": "draft"}

    @app.put("/api/admin/markets/{market_id}")
    def edit_market(market_id: int, body: NewMarket,
                    user=Depends(admin_roles("market_creator")), con=Depends(conn)):
        if (body.category not in seed.CATEGORIES or body.closes_at <= time.time()
                or body.closes_at <= body.opens_at):
            raise HTTPException(400, "Pick a valid category and ordered future market times")
        with db.tx(con):
            market = con.execute(
                "SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
            if not market:
                raise HTTPException(404, "No such market")
            if market["status"] not in ("draft", "scheduled"):
                raise HTTPException(409, "Only draft or scheduled markets can be edited")
            if con.execute(
                    "SELECT 1 FROM trades WHERE market_id=? LIMIT 1",
                    (market_id,)).fetchone():
                raise HTTPException(409, "Market rules are locked after trading starts")
            if body.event_id is not None:
                event = con.execute(
                    "SELECT category FROM events WHERE id=?", (body.event_id,)).fetchone()
                if not event or event["category"] != body.category:
                    raise HTTPException(400, "Market and event categories must match")
            con.execute(
                "UPDATE markets SET event_id=?,category=?,title=?,title_rw=?,title_en=?,"
                "title_fr=?,rules=?,rules_rw=?,rules_en=?,rules_fr=?,source=?,"
                "closes_at=?,open_at=?,expected_publication_at=?,"
                "latest_determination_at=?,delay_policy=?,revision_policy=?,"
                "cancellation_policy=? WHERE id=?",
                (body.event_id, body.category,
                 body.title_en.strip() or body.title.strip(),
                 body.title_rw.strip(), body.title_en.strip() or body.title.strip(),
                 body.title_fr.strip(), body.rules_en.strip() or body.rules.strip(),
                 body.rules_rw.strip(), body.rules_en.strip() or body.rules.strip(),
                 body.rules_fr.strip(), body.source.strip(), body.closes_at,
                 body.opens_at, body.expected_publication_at,
                 body.latest_determination_at, body.delay_policy.strip(),
                 body.revision_policy.strip(), body.cancellation_policy.strip(),
                 market_id))
            lifecycle.audit(con, market_id, "market-edited", market["status"],
                            market["status"], user["id"], {"edited": True})
            audit_admin(con, user["id"], "market-edited", "market", market_id,
                        {"status": market["status"]})
        return {"status": market["status"]}

    @app.post("/api/admin/markets/{market_id}/clone")
    def clone_market(market_id: int, body: CloneMarket,
                     user=Depends(admin_roles("market_creator")), con=Depends(conn)):
        if body.closes_at <= time.time() or body.closes_at <= body.opens_at:
            raise HTTPException(400, "Opening must precede closing")
        with db.tx(con):
            market = con.execute(
                "SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
            if not market:
                raise HTTPException(404, "No such market")
            clone_id = seed.insert(
                con, market["category"], market["title"], market["rules"],
                market["source"], body.closes_at, market["event_id"], status="draft",
                open_at=body.opens_at,
                expected_publication_at=market["expected_publication_at"],
                latest_determination_at=max(
                    market["latest_determination_at"] or body.closes_at, body.closes_at),
                delay_policy=market["delay_policy"],
                revision_policy=market["revision_policy"],
                cancellation_policy=market["cancellation_policy"],
                title_translations={
                    "rw": market["title_rw"], "en": market["title_en"],
                    "fr": market["title_fr"],
                },
                rule_translations={
                    "rw": market["rules_rw"], "en": market["rules_en"],
                    "fr": market["rules_fr"],
                })
            lifecycle.audit(con, clone_id, "market-cloned", None, "draft",
                            user["id"], {"source_market_id": market_id})
            audit_admin(con, user["id"], "market-cloned", "market", clone_id,
                        {"source_market_id": market_id})
        return {"id": clone_id, "status": "draft"}

    @app.post("/api/admin/markets/import")
    def import_markets(body: MarketImport,
                       user=Depends(admin_roles("market_creator")), con=Depends(conn)):
        reader = csv.DictReader(StringIO(body.csv_text))
        required = {"category", "title", "rules", "source", "closes_at"}
        if not reader.fieldnames or not required.issubset(set(reader.fieldnames)):
            raise HTTPException(400, "CSV must contain category,title,rules,source,closes_at")
        created = []
        with db.tx(con):
            for row in reader:
                category = row["category"].strip()
                if category not in seed.CATEGORIES:
                    raise HTTPException(400, f"Unknown category: {category}")
                try:
                    closes_at = float(row["closes_at"])
                except ValueError:
                    parsed = dt.datetime.fromisoformat(
                        row["closes_at"].strip().replace("Z", "+00:00"))
                    closes_at = parsed.timestamp()
                open_at = float(row.get("opens_at") or 0)
                if closes_at <= time.time() or closes_at <= open_at:
                    raise HTTPException(400, "CSV market times must be in the future and ordered")
                title = row["title"].strip()
                rules = row["rules"].strip()
                if len(title) < 10 or len(rules) < 20:
                    raise HTTPException(400, "CSV titles and rules are too short")
                market_id = seed.insert(
                    con, category, title, rules, row["source"].strip(), closes_at,
                    None, status="draft", open_at=open_at,
                    title_translations={
                        "rw": row.get("title_rw", "").strip(),
                        "en": row.get("title_en", "").strip() or title,
                        "fr": row.get("title_fr", "").strip(),
                    },
                    rule_translations={
                        "rw": row.get("rules_rw", "").strip(),
                        "en": row.get("rules_en", "").strip() or rules,
                        "fr": row.get("rules_fr", "").strip(),
                    })
                created.append(market_id)
                lifecycle.audit(con, market_id, "market-imported", None, "draft",
                                user["id"], {"source": "csv"})
            audit_admin(con, user["id"], "markets-imported", "market", None,
                        {"count": len(created)})
        return {"ids": created}

    @app.post("/api/admin/events")
    def new_event(body: NewEvent, user=Depends(admin_roles("market_creator")),
                  con=Depends(conn)):
        if body.category not in seed.CATEGORIES:
            raise HTTPException(400, "Pick a valid category")
        with db.tx(con):
            event_id = con.execute(
                "INSERT INTO events (category,title,title_rw,title_en,title_fr,description,"
                "description_rw,description_en,description_fr,mutually_exclusive,created) "
                "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                (body.category, body.title_en.strip() or body.title.strip(),
                 body.title_rw.strip(), body.title_en.strip() or body.title.strip(),
                 body.title_fr.strip(), body.description_en.strip() or body.description.strip(),
                 body.description_rw.strip(), body.description_en.strip() or body.description.strip(),
                 body.description_fr.strip(), int(body.mutually_exclusive), time.time())).lastrowid
            for content_type in ("title", "description"):
                for locale in db.LOCALES:
                    con.execute(
                        "INSERT INTO translation_reviews (locale,content_key,reviewed,updated) "
                        "VALUES (?,?,?,?)",
                        (locale, f"event.{event_id}.{content_type}", int(locale == "en"), time.time()),
                    )
        return {"id": event_id}

    @app.get("/api/admin/markets")
    def admin_markets(user=Depends(admin_roles("read_only")), con=Depends(conn)):
        lifecycle_tick(con)
        return [market_view(con, row) for row in con.execute(
            "SELECT * FROM markets ORDER BY status, closes_at").fetchall()]

    @app.get("/api/admin/determinations/pending")
    def admin_pending_determinations(user=Depends(admin_roles("resolver", "read_only")),
                                     con=Depends(conn)):
        rows = con.execute(
            "SELECT d.*,m.title AS market_title,m.status AS market_status,"
            "u.name AS proposer_name,g.provider_ref,g.home_team_name,g.away_team_name,"
            "g.home_score,g.away_score,g.status AS game_status "
            "FROM determinations d "
            "JOIN markets m ON m.id=d.market_id "
            "JOIN users u ON u.id=d.proposer_id "
            "LEFT JOIN market_links ml ON ml.market_id=m.id AND ml.entity_type='game' "
            "LEFT JOIN games g ON g.id=ml.entity_id "
            "WHERE d.status='proposed' ORDER BY d.proposed_at,d.id").fetchall()
        pending = []
        for row in rows:
            item = dict(row)
            if row["provider_ref"]:
                home, away = game_team_names(row)
                item.update({"home_team_name": home, "away_team_name": away})
            pending.append(item)
        return pending

    @app.post("/api/admin/markets/{market_id}/schedule")
    def schedule_market(market_id: int, body: ScheduleMarket,
                        user=Depends(admin_roles("market_creator")), con=Depends(conn)):
        now = time.time()
        if body.opens_at < now or body.closes_at <= body.opens_at:
            raise HTTPException(400, "Opening must be now or later, and before closing")
        with db.tx(con):
            lifecycle.process_due(con, s.dispute_window_seconds)
            market = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
            if not market:
                raise HTTPException(404, "No such market")
            if market["status"] != "draft":
                raise HTTPException(409, "Only a draft market can be scheduled")
            if not all(market[f"title_{locale}"].strip()
                       and market[f"rules_{locale}"].strip() for locale in db.LOCALES):
                raise HTTPException(400, "Complete the market title and rules in all three languages")
            if market["event_id"] is not None:
                event = con.execute("SELECT * FROM events WHERE id=?", (market["event_id"],)).fetchone()
                if not event or not all(event[f"title_{locale}"].strip() for locale in db.LOCALES):
                    raise HTTPException(400, "Complete the event title in all three languages")
                if event["description_en"].strip() and not all(
                    event[f"description_{locale}"].strip() for locale in db.LOCALES
                ):
                    raise HTTPException(400, "Complete the event description in all three languages")
            if (market["expected_publication_at"] is not None
                    and market["expected_publication_at"] < body.closes_at):
                raise HTTPException(400, "Market must close before the expected result publication")
            con.execute(
                "UPDATE markets SET open_at=?, closes_at=?, latest_determination_at=MAX("
                "COALESCE(latest_determination_at,0),?,COALESCE(expected_publication_at,0)) WHERE id=?",
                (body.opens_at, body.closes_at, body.closes_at, market_id))
            lifecycle.transition(con, market_id, "draft", "scheduled", "market-scheduled",
                                 user["id"], {"opens_at": body.opens_at, "closes_at": body.closes_at})
        return {"status": "scheduled"}

    @app.post("/api/admin/markets/{market_id}/open")
    def open_market(market_id: int, user=Depends(admin_roles("market_creator")),
                    con=Depends(conn)):
        with db.tx(con):
            lifecycle.process_due(con, s.dispute_window_seconds)
            market = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
            if not market:
                raise HTTPException(404, "No such market")
            if market["status"] != "scheduled" or market["closes_at"] <= time.time():
                raise HTTPException(409, "Market is not ready to open")
            game = con.execute(
                "SELECT ml.market_id,g.status,g.status_text FROM market_links ml "
                "JOIN games g ON g.id=ml.entity_id "
                "WHERE ml.market_id=? AND ml.entity_type='game' LIMIT 1",
                (market_id,)).fetchone()
            if game and (engine.nba_game_halted(game["status"], game["status_text"])
                         or not engine.nba_game_quote_allowed(con, market_id)):
                raise HTTPException(409, "This NBA game is not in a safe trading window")
            lifecycle.transition(con, market_id, "scheduled", "open", "market-opened",
                                 user["id"], {"opened_at": time.time()})
        return {"status": "open"}

    @app.post("/api/admin/markets/{market_id}/pause")
    def pause_market(market_id: int, user=Depends(admin_roles("market_creator")),
                     con=Depends(conn)):
        with db.tx(con):
            lifecycle.process_due(con, s.dispute_window_seconds)
            market = con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()
            if not market:
                raise HTTPException(404, "No such market")
            if market["status"] != "open":
                raise HTTPException(409, "Only an open market can be paused")
            lifecycle.transition(con, market_id, "open", "paused", "market-paused", user["id"])
        return {"status": "paused"}

    @app.post("/api/admin/markets/{market_id}/resume")
    def resume_market(market_id: int, user=Depends(admin_roles("market_creator")),
                      con=Depends(conn)):
        with db.tx(con):
            lifecycle.process_due(con, s.dispute_window_seconds)
            market = con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()
            if not market:
                raise HTTPException(404, "No such market")
            if market["status"] != "paused":
                raise HTTPException(409, "Only a paused market can resume")
            game = con.execute(
                "SELECT g.id,g.status,g.status_text FROM market_links ml "
                "JOIN games g ON g.id=ml.entity_id "
                "WHERE ml.market_id=? AND ml.entity_type='game' LIMIT 1",
                (market_id,)).fetchone()
            if game:
                if engine.nba_game_halted(game["status"], game["status_text"]):
                    raise HTTPException(
                        409, "The provider still marks this game postponed or cancelled")
                if not engine.nba_game_quote_allowed(con, market_id):
                    raise HTTPException(
                        409, "The game is not currently inside a safe, fresh trading window")
            lifecycle.transition(con, market_id, "paused", "open", "market-resumed", user["id"])
            if game:
                lifecycle.audit(
                    con, market_id, "nba-game-reopened", "paused", "open", user["id"],
                    {"game_id": game["id"]})
                engine.refresh_liquidity(con, market_id, s.fee_per_contract)
        return {"status": "open"}

    @app.post("/api/admin/markets/{market_id}/close")
    def close_market(market_id: int, user=Depends(admin_roles("market_creator")),
                     con=Depends(conn)):
        with db.tx(con):
            lifecycle.process_due(con, s.dispute_window_seconds)
            market = con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()
            if not market:
                raise HTTPException(404, "No such market")
            if market["status"] == "closed":
                return {"status": "closed"}
            if market["status"] not in ("draft", "scheduled", "open", "paused"):
                raise HTTPException(409, "Market cannot be closed from its current state")
            con.execute("UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
                        (market_id,))
            lifecycle.transition(con, market_id, market["status"], "closed", "market-closed",
                                 user["id"], {"closed_at": time.time()})
        return {"status": "closed"}

    @app.post("/api/admin/markets/{market_id}/clarifications")
    def add_clarification(market_id: int, body: Clarification,
                          user=Depends(admin_roles("market_creator")), con=Depends(conn)):
        with db.tx(con):
            market = con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()
            if not market:
                raise HTTPException(404, "No such market")
            if market["status"] in lifecycle.FINAL_STATES:
                raise HTTPException(409, "Settled market rules cannot be changed")
            if not all((body.text_rw.strip(), body.text_en.strip() or body.text.strip(),
                        body.text_fr.strip())):
                raise HTTPException(400, "Complete the clarification in all three languages")
            now = time.time()
            clarification_id = con.execute(
                "INSERT INTO market_clarifications (market_id,author_id,text,text_rw,text_en,text_fr,created) "
                "VALUES (?,?,?,?,?,?,?)",
                (market_id, user["id"], body.text_en.strip() or body.text.strip(),
                 body.text_rw.strip(), body.text_en.strip() or body.text.strip(),
                 body.text_fr.strip(), now)).lastrowid
            lifecycle.audit(con, market_id, "clarification-added", market["status"],
                            market["status"], user["id"], {"clarification_id": clarification_id})
        return {"id": clarification_id}

    @app.post("/api/admin/markets/{market_id}/determine")
    def propose_determination(market_id: int, body: DeterminationProposal,
                              user=Depends(admin_roles("resolver")), con=Depends(conn)):
        if body.outcome not in ("yes", "no", "void"):
            raise HTTPException(400, "Outcome must be yes, no or void")
        parsed_url = urlparse(body.source_url)
        if parsed_url.scheme not in ("http", "https") or not parsed_url.netloc:
            raise HTTPException(400, "Evidence source must be an HTTP(S) URL")
        lifecycle_tick(con)
        with db.tx(con):
            market, event, market_ids = market_scope(con, market_id)
            if market["status"] != "closed":
                raise HTTPException(409, "Only a closed market can be determined")
            if market["void_due"] and body.outcome != "void":
                raise HTTPException(409, "This market is past its latest determination date; propose Void")
            game = con.execute(
                "SELECT g.*,ml.outcome AS market_outcome FROM market_links ml "
                "JOIN games g ON g.id=ml.entity_id "
                "WHERE ml.market_id=? AND ml.entity_type='game' LIMIT 1",
                (market_id,)).fetchone()
            provider_mismatch = 0
            if game:
                hostname = (parsed_url.hostname or "").lower()
                if parsed_url.scheme != "https" or not (
                        hostname == "nba.com" or hostname.endswith(".nba.com")):
                    raise HTTPException(400, "NBA game results require an official HTTPS NBA.com source")
                if body.outcome in ("yes", "no"):
                    if game["status"] not in ("finished", "final") \
                            or game["home_score"] is None or game["away_score"] is None:
                        raise HTTPException(409, "Wait for a final provider score before proposing a winner")
                    score = re.fullmatch(
                        r"\s*Home:\s*(\d+)\s*[;,]\s*Away:\s*(\d+)\s*",
                        body.observed_value, re.IGNORECASE)
                    if not score:
                        raise HTTPException(
                            400, "Record the NBA.com score as 'Home: <score>; Away: <score>'")
                    observed_home, observed_away = map(int, score.groups())
                    if observed_home == observed_away:
                        raise HTTPException(400, "A final NBA score cannot be tied after overtime")
                    winner = "home" if observed_home > observed_away else "away"
                    expected_outcome = "yes" if winner == game["market_outcome"] else "no"
                    if body.outcome != expected_outcome:
                        raise HTTPException(400, "The proposed outcome does not match the observed NBA.com score")
                    try:
                        provider_mismatch = int(
                            observed_home != int(game["home_score"])
                            or observed_away != int(game["away_score"]))
                    except (TypeError, ValueError):
                        provider_mismatch = 1
                elif not (engine.nba_game_halted(game["status"], game["status_text"])
                          or market["void_due"]):
                    raise HTTPException(
                        409, "A game can be proposed as Void only after cancellation or the 48-hour deadline")
                if provider_mismatch:
                    lifecycle.audit(
                        con, market_id, "nba-result-mismatch", "closed", "closed", user["id"],
                        {"sportscore_home": game["home_score"],
                         "sportscore_away": game["away_score"],
                         "nba_com_observed": body.observed_value,
                         "source_url": body.source_url})
            if has_position(con, user["id"], market_ids) or has_traded(con, user["id"], market_ids):
                raise HTTPException(403, "Admins who hold or have traded this market/event cannot determine it")
            active_market = con.execute(
                "SELECT 1 FROM determinations WHERE market_id=? "
                "AND status IN ('proposed','approved','disputed') LIMIT 1", (market_id,)).fetchone()
            if active_market:
                raise HTTPException(409, "This market already has an active determination")
            if event and event["mutually_exclusive"]:
                active = con.execute(
                    "SELECT 1 FROM determinations d JOIN markets m ON m.id=d.market_id "
                    "WHERE m.event_id=? AND m.id<>? "
                    "AND d.status IN ('proposed','approved','disputed') LIMIT 1",
                    (event["id"], market_id)).fetchone()
                if active:
                    raise HTTPException(409, "Another determination is active for this event")
                siblings = con.execute(
                    "SELECT id, status FROM markets WHERE event_id=? AND id<>?",
                    (event["id"], market_id)).fetchall()
                for sibling in siblings:
                    if sibling["status"] in lifecycle.FINAL_STATES:
                        continue
                    if sibling["status"] in ("determined", "disputed"):
                        raise HTTPException(409, "A sibling market already has an active determination")
                    if sibling["status"] != "closed":
                        con.execute(
                            "UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
                            (sibling["id"],))
                        lifecycle.transition(con, sibling["id"], sibling["status"], "closed",
                                             "exclusive-event-market-closed", user["id"])
            now = time.time()
            determination_id = con.execute(
                "INSERT INTO determinations (market_id,outcome,observed_value,source_url,evidence_copy,"
                "proposer_id,provider_mismatch,status,proposed_at) "
                "VALUES (?,?,?,?,?,?,?,'proposed',?)",
                (market_id, body.outcome, body.observed_value.strip(), body.source_url,
                 body.evidence_copy.strip(), user["id"], provider_mismatch, now)).lastrowid
            lifecycle.audit(con, market_id, "determination-proposed", "closed", "closed",
                            user["id"], {"determination_id": determination_id,
                                         "outcome": body.outcome})
        return {"id": determination_id, "status": "proposed",
                "provider_mismatch": bool(provider_mismatch)}

    @app.post("/api/admin/markets/{market_id}/determinations/{determination_id}/reject")
    def reject_determination(market_id: int, determination_id: int, body: ReviewReason,
                             user=Depends(admin_roles("resolver")), con=Depends(conn)):
        with db.tx(con):
            market, event, market_ids = market_scope(con, market_id)
            determination = con.execute(
                "SELECT * FROM determinations WHERE id=? AND market_id=? AND status='proposed'",
                (determination_id, market_id)).fetchone()
            if not determination:
                raise HTTPException(409, "No proposed determination to reject")
            if determination["proposer_id"] == user["id"]:
                raise HTTPException(403, "A different admin must review this determination")
            if (has_position(con, user["id"], market_ids)
                    or has_traded(con, user["id"], market_ids)
                    or has_position(con, determination["proposer_id"], market_ids)
                    or has_traded(con, determination["proposer_id"], market_ids)):
                raise HTTPException(403, "Neither admin may hold or have traded this market/event")
            con.execute("UPDATE determinations SET status='rejected' WHERE id=?",
                        (determination_id,))
            lifecycle.audit(con, market_id, "determination-rejected", market["status"],
                            market["status"], user["id"],
                            {"determination_id": determination_id, "reason": body.reason.strip()})
        return {"status": "rejected"}

    @app.post("/api/admin/markets/{market_id}/determinations/{determination_id}/approve")
    def approve_determination(market_id: int, determination_id: int,
                              user=Depends(admin_roles("resolver")), con=Depends(conn)):
        lifecycle_tick(con)
        with db.tx(con):
            market, event, market_ids = market_scope(con, market_id)
            determination = con.execute(
                "SELECT * FROM determinations WHERE id=? AND market_id=?",
                (determination_id, market_id)).fetchone()
            if not determination or determination["status"] != "proposed":
                raise HTTPException(409, "No proposed determination to approve")
            if determination["proposer_id"] == user["id"]:
                raise HTTPException(403, "A different admin must approve this determination")
            if market["status"] != "closed":
                raise HTTPException(409, "Market must be closed before approval")
            if market["void_due"] and determination["outcome"] != "void":
                raise HTTPException(409, "This market is past its latest determination date; approve Void only")
            if (has_position(con, user["id"], market_ids) or has_traded(con, user["id"], market_ids)
                    or has_position(con, determination["proposer_id"], market_ids)
                    or has_traded(con, determination["proposer_id"], market_ids)):
                raise HTTPException(403, "Neither admin may hold or have traded this market/event")
            if event and event["mutually_exclusive"] and determination["outcome"] == "yes":
                winner = con.execute(
                    "SELECT 1 FROM markets WHERE event_id=? AND id<>? AND status IN ('settled','voided') "
                    "AND outcome='yes' LIMIT 1", (event["id"], market_id)).fetchone()
                if winner:
                    raise HTTPException(409, "A sibling event outcome is already Yes")
            now = time.time()
            dispute_until = now + s.dispute_window_seconds
            con.execute(
                "UPDATE determinations SET approver_id=?, approved_at=?, dispute_until=?, status='approved' "
                "WHERE id=?", (user["id"], now, dispute_until, determination_id))
            lifecycle.transition(con, market_id, "closed", "determined", "determination-approved",
                                 user["id"], {"determination_id": determination_id,
                                              "dispute_until": dispute_until})
        return {"status": "determined", "dispute_until": dispute_until}

    @app.post("/api/admin/determinations/approve-bulk")
    def approve_determinations_bulk(body: BulkDeterminationApproval,
                                    user=Depends(admin_roles("resolver")), con=Depends(conn)):
        lifecycle_tick(con)
        seen = set()
        approved = []
        with db.tx(con):
            for item in body.items:
                market_id = item.market_id
                determination_id = item.determination_id
                if market_id in seen:
                    raise HTTPException(422, "A market can appear only once in a bulk approval")
                seen.add(market_id)
                market, event, market_ids = market_scope(con, market_id)
                determination = con.execute(
                    "SELECT * FROM determinations WHERE id=? AND market_id=?",
                    (determination_id, market_id)).fetchone()
                if not determination or determination["status"] != "proposed":
                    raise HTTPException(409, "Every item must have a proposed determination")
                if determination["proposer_id"] == user["id"]:
                    raise HTTPException(403, "A different admin must approve each determination")
                if market["status"] != "closed":
                    raise HTTPException(409, "Every market must be closed before approval")
                if market["void_due"] and determination["outcome"] != "void":
                    raise HTTPException(409, "Past-deadline markets can only be approved as Void")
                if (has_position(con, user["id"], market_ids)
                        or has_traded(con, user["id"], market_ids)
                        or has_position(con, determination["proposer_id"], market_ids)
                        or has_traded(con, determination["proposer_id"], market_ids)):
                    raise HTTPException(
                        403, "Neither admin may hold or have traded any market in the batch")
                if event and event["mutually_exclusive"] and determination["outcome"] == "yes":
                    winner = con.execute(
                        "SELECT 1 FROM markets WHERE event_id=? AND id<>? "
                        "AND status IN ('settled','voided') AND outcome='yes' LIMIT 1",
                        (event["id"], market_id)).fetchone()
                    if winner:
                        raise HTTPException(409, "A sibling event outcome is already Yes")
                now = time.time()
                dispute_until = now + s.dispute_window_seconds
                con.execute(
                    "UPDATE determinations SET approver_id=?,approved_at=?,"
                    "dispute_until=?,status='approved' WHERE id=?",
                    (user["id"], now, dispute_until, determination_id))
                lifecycle.transition(
                    con, market_id, "closed", "determined", "determination-approved",
                    user["id"], {"determination_id": determination_id,
                                 "dispute_until": dispute_until, "bulk": True})
                approved.append({"market_id": market_id,
                                 "determination_id": determination_id,
                                 "dispute_until": dispute_until})
        return {"approved": approved}

    @app.post("/api/markets/{market_id}/disputes")
    def file_dispute(market_id: int, body: Dispute,
                     user=Depends(current), con=Depends(conn)):
        lifecycle_tick(con)
        with db.tx(con):
            market, event, market_ids = market_scope(con, market_id)
            if market["status"] not in ("determined", "disputed"):
                raise HTTPException(409, "There is no determination open for dispute")
            determination = con.execute(
                "SELECT * FROM determinations WHERE market_id=? AND status IN ('approved','disputed') "
                "ORDER BY id DESC LIMIT 1", (market_id,)).fetchone()
            if not determination or determination["dispute_until"] <= time.time():
                raise HTTPException(409, "The dispute window has closed")
            traded = has_traded(con, user["id"], market_ids if event and event["mutually_exclusive"]
                                else [market_id])
            if not traded:
                raise HTTPException(403, "Only users who traded this market/event can dispute")
            if con.execute(
                    "SELECT 1 FROM disputes WHERE market_id=? AND user_id=? LIMIT 1",
                    (market_id, user["id"])).fetchone():
                raise HTTPException(409, "You have already disputed this market")
            dispute_id = con.execute(
                "INSERT INTO disputes (market_id,determination_id,user_id,reason,created) "
                "VALUES (?,?,?,?,?)",
                (market_id, determination["id"], user["id"], body.reason.strip(), time.time())).lastrowid
            con.execute("UPDATE determinations SET status='disputed' WHERE id=?",
                        (determination["id"],))
            if market["status"] == "determined":
                lifecycle.transition(con, market_id, "determined", "disputed",
                                     "determination-disputed", user["id"],
                                     {"dispute_id": dispute_id})
            else:
                lifecycle.audit(con, market_id, "additional-dispute-filed",
                                "disputed", "disputed", user["id"],
                                {"dispute_id": dispute_id})
        return {"id": dispute_id, "status": "disputed"}

    @app.post("/api/admin/markets/{market_id}/disputes/{dispute_id}")
    def decide_dispute(market_id: int, dispute_id: int, body: DisputeDecision,
                       user=Depends(admin_roles("resolver")), con=Depends(conn)):
        if body.action not in ("dismiss", "uphold"):
            raise HTTPException(400, "Action must be dismiss or uphold")
        lifecycle_tick(con)
        with db.tx(con):
            dispute = con.execute(
                "SELECT * FROM disputes WHERE id=? AND market_id=? AND status='open'",
                (dispute_id, market_id)).fetchone()
            market = con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()
            if not dispute or not market or market["status"] != "disputed":
                raise HTTPException(409, "No open dispute for this market")
            determination = con.execute(
                "SELECT * FROM determinations WHERE id=?", (dispute["determination_id"],)).fetchone()
            now = time.time()
            if body.action == "uphold":
                con.execute(
                    "UPDATE disputes SET status='upheld', resolved_by=?, resolved_at=? "
                    "WHERE determination_id=? AND status='open'",
                    (user["id"], now, determination["id"]))
                con.execute("UPDATE determinations SET status='rejected' WHERE id=?",
                            (determination["id"],))
                lifecycle.transition(con, market_id, "disputed", "closed", "dispute-upheld",
                                     user["id"], {"reason": body.reason.strip(),
                                                  "determination_id": determination["id"]})
            else:
                con.execute(
                    "UPDATE disputes SET status='dismissed', resolved_by=?, resolved_at=? WHERE id=?",
                    (user["id"], now, dispute_id))
                remaining = con.execute(
                    "SELECT 1 FROM disputes WHERE determination_id=? AND status='open' LIMIT 1",
                    (determination["id"],)).fetchone()
                if not remaining:
                    con.execute(
                        "UPDATE determinations SET status='approved' WHERE id=?",
                        (determination["id"],))
                    lifecycle.transition(con, market_id, "disputed", "determined",
                                         "dispute-dismissed", user["id"],
                                         {"reason": body.reason.strip(),
                                          "dispute_until": determination["dispute_until"]})
                else:
                    lifecycle.audit(con, market_id, "dispute-dismissed", "disputed", "disputed",
                                    user["id"], {"reason": body.reason.strip(),
                                                 "dispute_id": dispute_id})
        return {"status": "resolved"}

    @app.post("/api/admin/markets/{market_id}/adjustments")
    def propose_adjustment(market_id: int, body: Adjustment,
                           user=Depends(admin_roles("resolver")), con=Depends(conn)):
        if body.amount == 0:
            raise HTTPException(400, "Adjustment amount cannot be zero")
        with db.tx(con):
            market = con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()
            if not market or market["status"] not in lifecycle.FINAL_STATES:
                raise HTTPException(409, "Adjustments are only available after settlement")
            if not con.execute("SELECT 1 FROM users WHERE id=?", (body.user_id,)).fetchone():
                raise HTTPException(404, "No such user")
            adjustment_id = con.execute(
                "INSERT INTO settlement_adjustments (market_id,user_id,amount,reason,proposer_id,created) "
                "VALUES (?,?,?,?,?,?)",
                (market_id, body.user_id, body.amount, body.reason.strip(), user["id"], time.time())
            ).lastrowid
            lifecycle.audit(con, market_id, "ledger-adjustment-proposed",
                            market["status"], market["status"], user["id"],
                            {"adjustment_id": adjustment_id, "user_id": body.user_id,
                             "amount": body.amount, "reason": body.reason.strip()})
        return {"id": adjustment_id, "status": "proposed"}

    @app.post("/api/admin/markets/{market_id}/adjustments/{adjustment_id}/approve")
    def approve_adjustment(market_id: int, adjustment_id: int,
                           user=Depends(admin_roles("resolver")), con=Depends(conn)):
        with db.tx(con):
            adjustment = con.execute(
                "SELECT * FROM settlement_adjustments WHERE id=? AND market_id=? AND status='proposed'",
                (adjustment_id, market_id)).fetchone()
            if not adjustment:
                raise HTTPException(409, "No proposed adjustment to approve")
            if adjustment["proposer_id"] == user["id"]:
                raise HTTPException(403, "A different admin must approve the adjustment")
            fresh = con.execute("SELECT balance FROM users WHERE id=?",
                                (adjustment["user_id"],)).fetchone()
            if adjustment["amount"] < 0 and (
                    fresh["balance"] + adjustment["amount"] <
                    engine.reserved(con, adjustment["user_id"], s.fee_per_contract)):
                raise HTTPException(400, "Adjustment would make funds backing open orders unavailable")
            ref = f"adjustment:{adjustment_id}"
            db.post(con, adjustment["amount"], "settlement-adjustment",
                    user_id=adjustment["user_id"], ref=ref)
            db.post(con, -adjustment["amount"], "settlement-adjustment",
                    account="external", ref=ref)
            now = time.time()
            con.execute(
                "UPDATE settlement_adjustments SET status='approved', approver_id=?, approved_at=? "
                "WHERE id=?", (user["id"], now, adjustment_id))
            market = con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()
            lifecycle.audit(con, market_id, "ledger-adjustment-approved",
                            market["status"], market["status"], user["id"],
                            {"adjustment_id": adjustment_id, "amount": adjustment["amount"]})
        return {"status": "approved"}

    def ensure_maker_user(con):
        row = con.execute("SELECT id FROM users WHERE is_bot=1 LIMIT 1").fetchone()
        if row:
            return row["id"]
        while True:
            phone = "bot-" + secrets.token_hex(12)
            if not con.execute("SELECT 1 FROM users WHERE phone=?", (phone,)).fetchone():
                break
        return con.execute(
            "INSERT INTO users (phone, name, pw_hash, deposit_limit, created, is_bot) "
            "VALUES (?,?,?,?,?,1)",
            (phone, f"{branding.BRAND['name']} Liquidity Bot",
             hash_password(secrets.token_urlsafe(32)), 0, time.time())
        ).lastrowid

    def configure_nba_market_maker(
            con, market_id, fair_price, spread=None, size=None,
            inventory_cap=None, max_loss=None):
        maker = con.execute(
            "SELECT * FROM market_makers WHERE market_id=?", (market_id,)).fetchone()
        if maker:
            spread = maker["spread"] if spread is None else spread
            size = maker["size"] if size is None else size
            inventory_cap = maker["inventory_cap"] if inventory_cap is None else inventory_cap
            max_loss = maker["max_loss"] if max_loss is None else max_loss
        else:
            spread = 10 if spread is None else spread
            size = 2 if size is None else size
            inventory_cap = 2 if inventory_cap is None else inventory_cap
            max_loss = 200 if max_loss is None else max_loss
        maker_id = ensure_maker_user(con)
        con.execute(
            "INSERT INTO market_makers "
            "(market_id,user_id,fair_price,spread,size,inventory_cap,max_loss) "
            "VALUES (?,?,?,?,?,?,?) ON CONFLICT(market_id) DO UPDATE SET "
            "user_id=excluded.user_id,fair_price=excluded.fair_price,"
            "spread=excluded.spread,size=excluded.size,"
            "inventory_cap=excluded.inventory_cap,max_loss=excluded.max_loss",
            (market_id, maker_id, fair_price, spread, size, inventory_cap, max_loss))
        required = con.execute(
            "SELECT COALESCE(SUM(max_loss + inventory_cap * 100),0) "
            "FROM market_makers").fetchone()[0]
        balance = con.execute(
            "SELECT balance FROM users WHERE id=?", (maker_id,)).fetchone()[0]
        if balance < required:
            db.post(con, required - balance, "liquidity-funding",
                    user_id=maker_id, ref="play-mode-maker-bankroll")
            db.post(con, -(required - balance), "liquidity-funding",
                    account="external", ref="play-mode-maker-bankroll")
        return maker_id

    @app.get("/api/admin/nba/markets")
    def admin_nba_markets(user=Depends(admin_roles(
            "owner", "market_creator", "resolver", "read_only")), con=Depends(conn)):
        with db.tx(con):
            games = con.execute(
                "SELECT id FROM games WHERE sport='basketball' "
                "AND league='national-basketball-association'").fetchall()
            for game in games:
                game_market_id = ensure_game_market_draft(con, game["id"])
                if game_market_id:
                    close_or_pause_game_market(con, game["id"])
        rows = con.execute(
            "SELECT g.*,m.id AS market_id,m.status AS market_status,m.title AS market_title,"
            "m.void_due,mm.fair_price "
            "FROM games g LEFT JOIN market_links ml ON ml.entity_type='game' "
            "AND ml.entity_id=g.id LEFT JOIN markets m ON m.id=ml.market_id "
            "LEFT JOIN market_makers mm ON mm.market_id=m.id "
            "WHERE g.sport='basketball' AND g.league='national-basketball-association' "
            "ORDER BY g.start_time,g.id").fetchall()
        games = []
        for row in rows:
            home, away = game_team_names(row)
            start = game_timestamp(row["start_time"])
            determination = con.execute(
                "SELECT id,outcome,status,provider_mismatch FROM determinations "
                "WHERE market_id=? ORDER BY id DESC LIMIT 1", (row["market_id"],)
            ).fetchone() if row["market_id"] else None
            if not home or not away:
                reason = "Team names are not available from SportScore."
            elif start is None:
                reason = "Scheduled date and time are not available."
            elif row["status"] in ("finished", "final"):
                reason = ("Result ready to check." if row["market_status"] == "closed"
                          else "The game has finished.")
            elif row["status"] == "live" and row["market_id"] \
                    and not engine.nba_game_quote_allowed(con, row["market_id"]):
                reason = "Live trading is blocked: the data is stale, overtime has started, or the Q4 clock is unavailable/under two minutes."
            elif row["market_status"] in ("open", "paused"):
                reason = "Published; the fair price can be changed."
            elif row["market_status"] == "draft":
                reason = "Draft is ready to publish."
            else:
                reason = "No market draft could be created."
            if engine.nba_game_halted(row["status"], row["status_text"]):
                reason = "Trading halted for a postponed or cancelled game; an admin must reopen it."
            rules_locked = False
            if row["market_id"]:
                has_activity = con.execute(
                    "SELECT 1 FROM trades WHERE market_id=? "
                    "UNION ALL SELECT 1 FROM positions WHERE market_id=? AND (yes>0 OR no>0) "
                    "UNION ALL SELECT 1 FROM orders WHERE market_id=? AND status='open' "
                    "AND remaining>0 LIMIT 1",
                    (row["market_id"], row["market_id"], row["market_id"]),
                ).fetchone()
                if has_activity:
                    expected_copy = nba_market_copy(home, away)
                    current_market = con.execute(
                        "SELECT title,rules FROM markets WHERE id=?", (row["market_id"],)
                    ).fetchone()
                    rules_locked = bool(
                        current_market and (current_market["title"] != expected_copy["title_en"]
                                            or current_market["rules"] != expected_copy["rules_en"]))
            if rules_locked:
                reason = "Rules are locked after trading; review the original terms before changing anything."
            if row["void_due"]:
                reason = "The 48-hour determination deadline passed; only a Void proposal is allowed."
            result_status = None
            if row["market_status"] in ("settled", "voided"):
                result_status = row["market_status"]
            elif row["market_status"] in ("determined", "disputed"):
                result_status = "awaiting-result"
            elif row["status"] in ("finished", "final") and row["market_status"] == "closed":
                result_status = "result-ready"
            games.append({
                "game_id": row["id"], "provider_ref": row["provider_ref"],
                "home_team_name": home, "away_team_name": away,
                "home_score": row["home_score"], "away_score": row["away_score"],
                "status": row["status"], "status_text": row["status_text"],
                "live_minute": row["live_minute"], "start_time": row["start_time"],
                "last_updated": row["last_updated"],
                "market_id": row["market_id"], "market_status": row["market_status"],
                "market_title": row["market_title"], "fair_price": row["fair_price"],
                "publish_reason": reason, "result_status": result_status,
                "result_mismatch": bool(
                    determination and determination["provider_mismatch"]),
                "rules_locked_for_review": rules_locked,
                "void_due": bool(row["void_due"]),
            })
        return games

    @app.post("/api/admin/nba/markets/publish")
    def publish_nba_markets(body: BulkGamePublish,
                            user=Depends(admin_roles("owner", "market_creator")),
                            con=Depends(conn)):
        if s.mode == "real":
            raise HTTPException(403, "The NBA liquidity maker is disabled in real-money mode")
        yes_bid = body.fair_price - body.spread // 2
        no_bid = 100 - body.fair_price - (body.spread - body.spread // 2)
        if yes_bid < 1 or no_bid < 1 or yes_bid + no_bid >= 100:
            raise HTTPException(400, "Prices must leave a positive spread")
        if len(set(body.game_ids)) != len(body.game_ids):
            raise HTTPException(422, "A game can appear only once in a publish batch")
        published = []
        updated = []
        with db.tx(con):
            for game_id in body.game_ids:
                game = con.execute(
                    "SELECT * FROM games WHERE id=? AND sport='basketball' "
                    "AND league='national-basketball-association'", (game_id,)).fetchone()
                if not game or game["status"] not in ("upcoming", "scheduled", "live"):
                    raise HTTPException(409, "Every selected game must be upcoming or live")
                if engine.nba_game_halted(game["status"], game["status_text"]):
                    raise HTTPException(409, "A postponed or cancelled game cannot be published")
                market_id = ensure_game_market_draft(con, game_id)
                market = con.execute(
                    "SELECT * FROM markets WHERE id=?", (market_id,)).fetchone() \
                    if market_id else None
                if not market or market["status"] not in ("draft", "open", "paused"):
                    raise HTTPException(
                        409, "Every selected game needs a draft or an editable published market")
                start = game_timestamp(game["start_time"])
                if market["status"] == "draft" and game["status"] != "live" \
                        and (start is None or start <= time.time()):
                    raise HTTPException(
                        409, "The game's scheduled start has passed; wait for live confirmation")
                if game["status"] == "live" and not engine.nba_game_quote_allowed(con, market_id):
                    raise HTTPException(
                        409, "Live data is stale, overtime has started, or the Q4 clock is unavailable/under two minutes")
                previous = con.execute(
                    "SELECT fair_price FROM market_makers WHERE market_id=?",
                    (market_id,)).fetchone()
                configure_nba_market_maker(
                    con, market_id, body.fair_price,
                    spread=body.spread if market["status"] == "draft" else None,
                    size=body.size if market["status"] == "draft" else None,
                    inventory_cap=(body.inventory_cap if market["status"] == "draft" else None),
                    max_loss=body.max_loss if market["status"] == "draft" else None)
                if market["status"] == "draft":
                    con.execute(
                        "UPDATE markets SET status='open' WHERE id=? AND status='draft'",
                        (market_id,))
                    lifecycle.audit(con, market_id, "nba-game-market-published",
                                    "draft", "open", user["id"],
                                    {"game_id": game_id, "fair_price": body.fair_price})
                    published.append({"game_id": game_id, "market_id": market_id})
                else:
                    lifecycle.audit(con, market_id, "nba-game-market-price-updated",
                                    market["status"], market["status"], user["id"],
                                    {"game_id": game_id,
                                     "previous_fair_price": previous["fair_price"]
                                     if previous else None,
                                     "fair_price": body.fair_price})
                    updated.append({"game_id": game_id, "market_id": market_id})
            enabled = con.execute(
                "SELECT value FROM meta WHERE key='liquidity_bot_enabled'").fetchone()
            if enabled and enabled["value"] == "1":
                for item in published + updated:
                    engine.refresh_liquidity(con, item["market_id"], s.fee_per_contract)
        return {"published": published, "updated": updated}

    @app.post("/api/admin/nba/live-risk")
    def set_nba_live_position_limit(body: LivePositionCap,
                                    user=Depends(admin_roles("owner")), con=Depends(conn)):
        with db.tx(con):
            con.execute(
                "INSERT INTO meta (key,value) VALUES ('nba_live_position_limit',?) "
                "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (str(body.position_limit),))
            audit_admin(con, user["id"], "nba-live-position-limit-set", "settings", None,
                        {"position_limit": body.position_limit})
        return {"position_limit": body.position_limit}

    @app.get("/api/admin/liquidity")
    def liquidity_status(user=Depends(admin_roles("owner")), con=Depends(conn)):
        bot = con.execute("SELECT id, balance FROM users WHERE is_bot=1 LIMIT 1").fetchone()
        enabled = con.execute("SELECT value FROM meta WHERE key='liquidity_bot_enabled'").fetchone()[0]
        configs = con.execute(
            "SELECT mm.*, m.title FROM market_makers mm JOIN markets m ON m.id=mm.market_id "
            "ORDER BY mm.market_id").fetchall()
        markets = []
        for row in configs:
            item = dict(row)
            item["loss_used"] = engine.worst_case_loss(con, row["user_id"], row["market_id"])
            reserved_risk = engine.liquidity_risk_reserved(
                con, row["user_id"], row["market_id"], s.fee_per_contract)
            item["remaining_headroom"] = max(
                0, row["max_loss"] - item["loss_used"] - reserved_risk)
            markets.append(item)
        return {"enabled": enabled == "1", "balance": bot["balance"] if bot else 0,
                "markets": markets}

    @app.post("/api/admin/liquidity/markets")
    def configure_liquidity(body: LiquidityMarket,
                            user=Depends(admin_roles("owner")), con=Depends(conn)):
        if s.mode == "real":
            raise HTTPException(403, "The liquidity bot is disabled in real-money mode")
        yes_bid = body.fair_price - body.spread // 2
        no_bid = 100 - body.fair_price - (body.spread - body.spread // 2)
        if not 1 <= yes_bid <= 99 or not 1 <= no_bid <= 99 or yes_bid + no_bid >= 100:
            raise HTTPException(400, "Prices must leave a positive spread")
        with db.tx(con):
            market = con.execute("SELECT status FROM markets WHERE id=?", (body.market_id,)).fetchone()
            if not market or market["status"] != "open":
                raise HTTPException(400, "Choose an open market")
            maker_id = ensure_maker_user(con)
            con.execute(
                "INSERT INTO market_makers (market_id, user_id, fair_price, spread, size, inventory_cap, max_loss) "
                "VALUES (?,?,?,?,?,?,?) ON CONFLICT(market_id) DO UPDATE SET "
                "user_id=excluded.user_id, fair_price=excluded.fair_price, spread=excluded.spread, "
                "size=excluded.size, inventory_cap=excluded.inventory_cap, max_loss=excluded.max_loss",
                (body.market_id, maker_id, body.fair_price, body.spread, body.size,
                 body.inventory_cap, body.max_loss))
            required = con.execute(
                "SELECT COALESCE(SUM(max_loss + inventory_cap * 100),0) FROM market_makers"
            ).fetchone()[0]
            balance = con.execute("SELECT balance FROM users WHERE id=?", (maker_id,)).fetchone()[0]
            if balance < required:
                db.post(con, required - balance, "liquidity-funding", user_id=maker_id,
                        ref="play-mode-maker-bankroll")
                db.post(con, -(required - balance), "liquidity-funding", account="external",
                        ref="play-mode-maker-bankroll")
            if con.execute("SELECT value FROM meta WHERE key='liquidity_bot_enabled'").fetchone()[0] == "1":
                engine.refresh_liquidity(con, body.market_id, s.fee_per_contract)
        return {"ok": True}

    @app.post("/api/admin/liquidity/kill")
    def liquidity_kill(body: LiquiditySwitch,
                       user=Depends(admin_roles("owner")), con=Depends(conn)):
        if body.enabled and s.mode == "real":
            raise HTTPException(403, "The liquidity bot is disabled in real-money mode")
        with db.tx(con):
            con.execute("UPDATE meta SET value=? WHERE key='liquidity_bot_enabled'",
                        ("1" if body.enabled else "0",))
            bot = con.execute("SELECT id FROM users WHERE is_bot=1 LIMIT 1").fetchone()
            if not body.enabled and bot:
                con.execute("UPDATE orders SET status='cancelled' WHERE user_id=? AND status='open'",
                            (bot["id"],))
            if body.enabled:
                for row in con.execute("SELECT market_id FROM market_makers").fetchall():
                    engine.refresh_liquidity(con, row["market_id"], s.fee_per_contract)
        return {"enabled": body.enabled}

    app.mount("/brand-logo", StaticFiles(directory=branding.BRAND_LOGO_DIRECTORY),
              name="brand-logo")
    @app.get("/brand-assets/tokens.css")
    def brand_tokens():
        return FileResponse(branding.BRAND_DIRECTORY / "tokens.css", media_type="text/css")

    @app.get("/")
    def index():
        index_file = FRONTEND_DIST / "index.html"
        if not index_file.is_file():
            raise HTTPException(503, "The Esekoko web client has not been built")
        return FileResponse(index_file)

    @app.get("/{path:path}", include_in_schema=False)
    def frontend_client(path: str):
        if (path == "api" or path.startswith("api/")
                or path == "legacy" or path.startswith("legacy/")
                or path == "static" or path.startswith("static/")):
            raise HTTPException(404, "Not found")
        dist_root = FRONTEND_DIST.resolve()
        candidate = (dist_root / path).resolve()
        if dist_root not in candidate.parents and candidate != dist_root:
            raise HTTPException(404, "Not found")
        if candidate.is_file():
            return FileResponse(candidate)
        index_file = dist_root / "index.html"
        if not index_file.is_file():
            raise HTTPException(503, "The Esekoko web client has not been built")
        return FileResponse(index_file)

    return app
