"""HTTP API composition root and React web app entrypoint."""
from __future__ import annotations

import asyncio
import hmac
import logging
import time
import uuid
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import (
    branding,
    control_centre,
    db,
    discovery_public,
    engine,
    nba_sync,
    payments,
    seed,
    social,
    worker,
)
from .config import Settings
from .container import AppContainer
from .logging import configure_logging
from .platform.errors import DomainError
from .routers import (
    admin_legacy,
    auth,
    community,
    portfolio,
    public_markets,
    trading,
    wallet,
)
from .schemas import (  # noqa: F401 - compatibility re-exports for tests & scripts
    WORDING_FIELDS, Adjustment, AdminLogin, Amount, ApiKeyCreate, AutomationGateToggle,
    BnrCbrRunRequest, BnrFxRunRequest, BulkDeterminationApproval, BulkGamePublish,
    Cashout, Clarification, CloneMarket, ComboLeg, ComboRequest,
    ConnectorProposalPromoteRequest, ConnectorSave, ConnectorUpdate, CultureRunRequest,
    DataSourceSave, DeterminationApprovalItem, DeterminationProposal, Dispute,
    DisputeDecision, EmergencyStop, EvidenceCaptureRequest, Exclude, Kyc, KycDecision,
    LiquidityMarket, LiquiditySwitch, LivePositionCap, Login, LogoSetting,
    ManualObservationCreate, MarketImport, MarketWording, MarkNotificationsRead,
    MpcHaltRequest, NewEvent, NewMarket, NisrCpiRunRequest, ObservationPromoteRequest,
    OpenMeteoRunRequest, Order, PasswordResetConfirm, PasswordResetRequest,
    PhoneVerification, PriceAlertCreate, PriceAlertUpdate, PublishMarketRequest,
    PushSubscriptionInput, PushSubscriptionKeys, PushUnsubscribe, QuickBet, Quote,
    Register, ReviewReason, RiskLimit, RoleAssignment, RplRunRequest, RseRunRequest,
    ScheduleMarket, SuggestionCreate, SuggestionUpdate, SuspendUser, TotpEnable,
    TotpStepUp, UserLimit, WebhookSave, WorldBankRunRequest, _market_wording_meta,
)
from .security import (  # noqa: F401 - compatibility re-exports for tests
    check_password, hash_password, normalise_phone, sha, totp_code, totp_secret, verify_totp,
)
from .sources import sportscore, templates  # noqa: F401 - sportscore kept for monkeypatch compatibility
from .worker_callbacks import (  # noqa: F401 - compatibility re-exports for worker CLI & tests
    _build_worker_helpers, _game_timestamp, _upsert_sportscore_game, build_worker_callbacks,
)

_ROOT_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIST = (
    _ROOT_DIR / "frontend" / "dist"
    if (_ROOT_DIR / "frontend" / "dist" / "index.html").is_file()
    or not (_ROOT_DIR / "dist").exists()
    else _ROOT_DIR / "dist"
)
log = logging.getLogger("isoko")


def _error_code(status_code: int) -> str:
    return {
        401: "auth_required",
        403: "permission_denied",
        404: "not_found",
        409: "conflict",
        422: "invalid_request",
        429: "rate_limited",
    }.get(status_code, "server_error" if status_code >= 500 else "request_failed")


def _apply_security_headers(response, request_id: str, cookie_secure: bool) -> None:
    response.headers["X-Request-ID"] = request_id
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "same-origin"
    response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data:; connect-src 'self'; font-src 'self'; "
        "frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
    )
    if cookie_secure:
        response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"


def create_app(settings: Settings | None = None) -> FastAPI:
    s = settings or Settings()
    s.validate()
    configure_logging()
    db.init_for_settings(s)
    if s.db_backend == "sqlite":
        con_boot = db.open_connection(s)
        try:
            with db.tx(con_boot):
                seed._ensure_automation_gates(con_boot)
                templates.ensure_default_templates(con_boot)
        finally:
            con_boot.close()
        if s.seed_demo:
            seed.markets(s.db_path)

    container = AppContainer(s)

    def reset_data_source_jobs_for_startup() -> None:
        if not worker.embedded_enabled():
            return
        con = db.open_connection(s)
        try:
            now = time.time()

            def _reset_expired(c):
                c.execute(
                    "UPDATE sync_jobs SET lease_owner=NULL,lease_expiry=NULL "
                    "WHERE job_type='live' AND (lease_expiry IS NULL OR lease_expiry<=?)",
                    (now,),
                )

            db.tx_retry(con, _reset_expired)
        finally:
            con.close()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        reset_data_source_jobs_for_startup()
        if worker.embedded_enabled():
            runtime = worker.WorkerRuntime(
                s,
                mode="embedded",
                sync_nba_games_fn=container.worker_helpers["sync_nba_games"],
                process_data_sources_fn=container.worker_helpers["process_data_source_jobs"],
                outbox_relay=container.outbox_relay,
            )
            task = asyncio.create_task(runtime.run_forever(poll_seconds=1.0))
        else:
            task = None
        app.state.lifecycle_task = task
        try:
            yield
        finally:
            if task is not None:
                task.cancel()
                try:
                    await task
                except asyncio.CancelledError:
                    pass

    app = FastAPI(
        title=branding.BRAND["name"],
        docs_url=None if s.mode == "real" else "/docs",
        redoc_url=None,
        lifespan=lifespan,
    )
    app.state.container = container
    app.state.settings = s
    app.state.db_path = s.db_path
    app.state.ensure_game_market_draft = (
        lambda con, game_id: nba_sync.ensure_game_market_draft(con, game_id, s)
    )
    app.state.close_or_pause_game_market = container.worker_helpers["close_or_pause_game_market"]

    @app.exception_handler(HTTPException)
    def http_error(request, exc):
        return JSONResponse(
            {"detail": exc.detail, "code": _error_code(exc.status_code)},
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

    @app.exception_handler(DomainError)
    def domain_error(request, exc):
        return JSONResponse(
            {"detail": str(exc), "code": getattr(exc, "code", "domain_error")},
            status_code=int(getattr(exc, "http_status", 400)),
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
        if (
            s.csrf_required
            and request.method in ("POST", "PUT", "PATCH", "DELETE")
            and request.url.path.startswith("/api/")
            and request.url.path != "/api/csrf"
        ):
            cookie = request.cookies.get("csrf", "")
            header = request.headers.get("X-CSRF-Token", "")
            bearer = container.extract_bearer_token(request)
            bearer_csrf = container.bearer_csrf_token(bearer)
            cookie_ok = bool(cookie and header and hmac.compare_digest(cookie, header))
            bearer_ok = bool(bearer_csrf and header and hmac.compare_digest(bearer_csrf, header))
            if not (bearer_ok or cookie_ok):
                response = JSONResponse(
                    {"detail": "CSRF token required", "code": "permission_denied"},
                    status_code=403,
                )
                _apply_security_headers(response, request_id, bool(s.cookie_secure))
                log.info(
                    "request_complete",
                    extra={
                        "request_id": request_id,
                        "method": request.method,
                        "path": request.url.path,
                        "status": 403,
                        "duration_ms": round((time.perf_counter() - started) * 1000, 2),
                    },
                )
                return response
        if (
            request.method in ("POST", "PUT", "PATCH", "DELETE")
            and request.url.path.startswith("/api/")
            and request.url.path != "/api/csrf"
        ):
            try:
                container.throttle(("api-write-ip", container.client_ip(request)), limit=120, window=60)
            except HTTPException as exc:
                return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})
        try:
            response = await call_next(request)
            status = response.status_code
        finally:
            duration_ms = round((time.perf_counter() - started) * 1000, 2)
            log.info(
                "request_complete",
                extra={
                    "request_id": request_id,
                    "method": request.method,
                    "path": request.url.path,
                    "status": status,
                    "duration_ms": duration_ms,
                },
            )
        _apply_security_headers(response, request_id, bool(s.cookie_secure))
        return response

    app.include_router(public_markets.router)
    app.include_router(auth.router)
    app.include_router(portfolio.router)
    app.include_router(trading.router)
    app.include_router(wallet.router)
    app.include_router(community.router)
    app.include_router(admin_legacy.router)
    app.include_router(social.router)
    app.include_router(discovery_public.router)
    app.include_router(control_centre.router)

    app.mount(
        "/brand-logo",
        StaticFiles(directory=branding.BRAND_LOGO_DIRECTORY),
        name="brand-logo",
    )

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
        if (
            path == "api"
            or path.startswith("api/")
            or path == "legacy"
            or path.startswith("legacy/")
            or path == "static"
            or path.startswith("static/")
        ):
            raise HTTPException(404, "Not found")
        dist_root = FRONTEND_DIST.resolve()
        candidate = (dist_root / path).resolve()
        if dist_root not in candidate.parents and candidate != dist_root:
            raise HTTPException(404, "Not found")
        if candidate.is_file():
            return FileResponse(candidate)
        if path == "control" or path.startswith("control/"):
            control_file = dist_root / "control.html"
            if not control_file.is_file():
                raise HTTPException(503, "The Esekoko Control Centre client has not been built")
            return FileResponse(control_file)
        index_file = dist_root / "index.html"
        if not index_file.is_file():
            raise HTTPException(503, "The Esekoko web client has not been built")
        return FileResponse(index_file)

    return app
