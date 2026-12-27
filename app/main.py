"""HTTP API and static web app."""
import asyncio
import datetime as dt
import hashlib
import hmac
import json
import logging
import re
import secrets
import time
import uuid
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

from . import branding, db, engine, lifecycle, payments, seed
from .config import Settings

STATIC = Path(__file__).resolve().parent.parent / "static"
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


def create_app(settings=None):
    s = settings or Settings()
    s.validate()
    db.init(s.db_path, s.mode)
    seed.markets(s.db_path)
    pay = payments.provider(s)

    @asynccontextmanager
    async def lifespan(app):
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
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "same-origin"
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
            "SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires>?",
            (sha(token), time.time())).fetchone()
        if not user:
            raise HTTPException(401, "Please sign in")
        return user

    def admin(user=Depends(current)):
        if not user["is_admin"]:
            raise HTTPException(403, "Admins only")
        return user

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
        while True:
            con = db.connect(s.db_path)
            try:
                lifecycle_tick(con)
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

    def may_play(user):
        """Gate for anything that puts more money at risk."""
        if user["excluded_until"] > time.time():
            raise HTTPException(403, "Your account is self-excluded")
        if user["is_admin"]:
            raise HTTPException(403, "Admin accounts settle markets, so they cannot trade")
        if s.mode == "real" and user["kyc_status"] != "verified":
            raise HTTPException(403, "Verify your national ID first")

    def start_session(con, response, user_id):
        token = secrets.token_urlsafe(32)
        con.execute("INSERT INTO sessions VALUES (?,?,?)", (sha(token), user_id, time.time() + 7 * 86400))
        response.set_cookie("session", token, httponly=True, samesite="strict",
                            secure=bool(s.cookie_secure), max_age=7 * 86400)

    # ---------- public ----------
    @app.get("/api/config")
    def config():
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
        }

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
        start_session(con, response, user["id"])
        return {"ok": True}

    @app.post("/api/logout")
    def logout(request: Request, response: Response, con=Depends(conn)):
        con.execute("DELETE FROM sessions WHERE token_hash=?", (sha(request.cookies.get("session", "")),))
        response.delete_cookie("session")
        return {"ok": True}

    @app.get("/api/me")
    def me(user=Depends(current), con=Depends(conn)):
        uid = user["id"]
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
                                        "excluded_until", "is_admin")},
                "available": user["balance"] - engine.reserved(con, uid, s.fee_per_contract),
                "positions": [dict(r) for r in positions], "orders": [dict(r) for r in orders],
                "history": [dict(r) for r in history], "payments": [dict(r) for r in pending]}

    @app.get("/api/portfolio")
    def portfolio(user=Depends(current), con=Depends(conn)):
        lifecycle_tick(con)
        uid = user["id"]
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
            settled.append({
                **market_view(con, row),
                "profit_loss": market_flows.get(row["id"], 0),
                "determination": dict(determination) if determination else None,
            })
        orders = con.execute(
            "SELECT o.id,o.market_id,o.side,o.price,o.remaining,o.created,"
            "m.title,m.title_rw,m.title_en,m.title_fr,m.status AS market_status "
            "FROM orders o JOIN markets m ON m.id=o.market_id "
            "WHERE o.user_id=? AND o.status='open' ORDER BY o.id DESC",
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
        return engine.quote_buy(con, body.market_id, body.side, body.amount,
                                body.max_price, s.fee_per_contract, user["id"])

    @app.post("/api/quote/cashout")
    def cashout_quote(body: Cashout, user=Depends(current), con=Depends(conn)):
        return engine.quote_cashout(con, user["id"], body.market_id, body.side,
                                    body.qty, s.fee_per_contract)

    @app.post("/api/orders")
    def order(body: Order, user=Depends(current), con=Depends(conn)):
        with db.tx(con):
            lifecycle.process_due(con, s.dispute_window_seconds)
            fresh = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
            may_play(fresh)
            result = engine.place_order(con, user["id"], body.market_id, body.side, body.price,
                                        body.qty, s.fee_per_contract)
            engine.refresh_liquidity(con, body.market_id, s.fee_per_contract)
            return result

    @app.post("/api/quick-bets")
    def quick_bet(body: QuickBet, user=Depends(current), con=Depends(conn)):
        with db.tx(con):
            lifecycle.process_due(con, s.dispute_window_seconds)
            fresh = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
            may_play(fresh)
            quote = engine.quote_buy(con, body.market_id, body.side, body.amount,
                                     body.max_price, s.fee_per_contract, user["id"])
            if not quote["contracts"]:
                raise engine.TradeError("No contracts are available at or below your maximum price")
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
            may_play(fresh)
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
                may_play(fresh)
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
        return begin_payment(con, user, "deposit", body.amount)

    @app.post("/api/withdraw")
    def withdraw(body: Amount, user=Depends(current), con=Depends(conn)):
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
    def overview(user=Depends(admin), con=Depends(conn)):
        return {"kyc": [dict(r) for r in con.execute(
                    "SELECT id, name, phone, nid_last4 FROM users WHERE kyc_status='pending'")],
                "accounts": dict(con.execute("SELECT name, balance FROM system_accounts").fetchall()),
                "pending_payments": con.execute(
                    "SELECT COUNT(*) FROM payments WHERE status='pending'").fetchone()[0]}

    @app.post("/api/admin/kyc/{user_id}/{decision}")
    def decide_kyc(user_id: int, decision: str, user=Depends(admin), con=Depends(conn)):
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
    def reconcile(user=Depends(admin), con=Depends(conn)):
        rows = con.execute("SELECT * FROM payments WHERE status='pending'").fetchall()
        return {"results": [check_payment(con, p) for p in rows]}

    @app.post("/api/admin/markets")
    def new_market(body: NewMarket, user=Depends(admin), con=Depends(conn)):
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

    @app.post("/api/admin/events")
    def new_event(body: NewEvent, user=Depends(admin), con=Depends(conn)):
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
    def admin_markets(user=Depends(admin), con=Depends(conn)):
        lifecycle_tick(con)
        return [market_view(con, row) for row in con.execute(
            "SELECT * FROM markets ORDER BY status, closes_at").fetchall()]

    @app.post("/api/admin/markets/{market_id}/schedule")
    def schedule_market(market_id: int, body: ScheduleMarket, user=Depends(admin), con=Depends(conn)):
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
    def open_market(market_id: int, user=Depends(admin), con=Depends(conn)):
        with db.tx(con):
            lifecycle.process_due(con, s.dispute_window_seconds)
            market = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
            if not market:
                raise HTTPException(404, "No such market")
            if market["status"] != "scheduled" or market["closes_at"] <= time.time():
                raise HTTPException(409, "Market is not ready to open")
            lifecycle.transition(con, market_id, "scheduled", "open", "market-opened",
                                 user["id"], {"opened_at": time.time()})
        return {"status": "open"}

    @app.post("/api/admin/markets/{market_id}/pause")
    def pause_market(market_id: int, user=Depends(admin), con=Depends(conn)):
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
    def resume_market(market_id: int, user=Depends(admin), con=Depends(conn)):
        with db.tx(con):
            lifecycle.process_due(con, s.dispute_window_seconds)
            market = con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()
            if not market:
                raise HTTPException(404, "No such market")
            if market["status"] != "paused":
                raise HTTPException(409, "Only a paused market can resume")
            lifecycle.transition(con, market_id, "paused", "open", "market-resumed", user["id"])
        return {"status": "open"}

    @app.post("/api/admin/markets/{market_id}/close")
    def close_market(market_id: int, user=Depends(admin), con=Depends(conn)):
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
                          user=Depends(admin), con=Depends(conn)):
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
                              user=Depends(admin), con=Depends(conn)):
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
                "proposer_id,status,proposed_at) VALUES (?,?,?,?,?,?,'proposed',?)",
                (market_id, body.outcome, body.observed_value.strip(), body.source_url,
                 body.evidence_copy.strip(), user["id"], now)).lastrowid
            lifecycle.audit(con, market_id, "determination-proposed", "closed", "closed",
                            user["id"], {"determination_id": determination_id,
                                         "outcome": body.outcome})
        return {"id": determination_id, "status": "proposed"}

    @app.post("/api/admin/markets/{market_id}/determinations/{determination_id}/reject")
    def reject_determination(market_id: int, determination_id: int, body: ReviewReason,
                             user=Depends(admin), con=Depends(conn)):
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
                              user=Depends(admin), con=Depends(conn)):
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
                       user=Depends(admin), con=Depends(conn)):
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
                           user=Depends(admin), con=Depends(conn)):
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
                           user=Depends(admin), con=Depends(conn)):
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

    @app.get("/api/admin/liquidity")
    def liquidity_status(user=Depends(admin), con=Depends(conn)):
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
    def configure_liquidity(body: LiquidityMarket, user=Depends(admin), con=Depends(conn)):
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
    def liquidity_kill(body: LiquiditySwitch, user=Depends(admin), con=Depends(conn)):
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
    app.mount("/static", StaticFiles(directory=STATIC), name="static")

    @app.get("/brand-assets/tokens.css")
    def brand_tokens():
        return FileResponse(branding.BRAND_DIRECTORY / "tokens.css", media_type="text/css")

    @app.get("/legacy", include_in_schema=False)
    @app.get("/legacy/{legacy_path:path}", include_in_schema=False)
    def legacy_client(legacy_path=""):
        return FileResponse(STATIC / "index.html")

    @app.get("/")
    def index():
        index_file = FRONTEND_DIST / "index.html"
        if not index_file.is_file():
            raise HTTPException(503, "The Esekoko web client has not been built")
        return FileResponse(index_file)

    @app.get("/{path:path}", include_in_schema=False)
    def frontend_client(path: str):
        if path == "api" or path.startswith("api/"):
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
