"""HTTP API and static web app."""
import datetime as dt
import hashlib
import hmac
import logging
import re
import secrets
import time
import uuid
from collections import defaultdict, deque
from pathlib import Path

from fastapi import Depends, FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import db, engine, payments, seed
from .config import Settings

STATIC = Path(__file__).resolve().parent.parent / "static"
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
    source: str = Field(min_length=3, max_length=200)
    closes_at: float
    event_id: int | None = None


class NewEvent(BaseModel):
    category: str
    title: str = Field(min_length=5, max_length=160)
    description: str = Field(default="", max_length=1000)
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


class Resolution(BaseModel):
    outcome: str
    evidence: str = Field(min_length=10, max_length=1000)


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
    app = FastAPI(title="Isoko", docs_url=None if s.mode == "real" else "/docs", redoc_url=None)
    attempts = defaultdict(deque)

    @app.exception_handler(engine.TradeError)
    def trade_error(request, exc):
        return JSONResponse({"detail": str(exc)}, status_code=400)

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
        return {"mode": s.mode, "fee": s.fee_per_contract, "licence": s.licence_reference}

    def market_view(con, m):
        b = engine.book(con, m["id"])
        last = con.execute("SELECT yes_price FROM trades WHERE market_id=? ORDER BY id DESC LIMIT 1",
                           (m["id"],)).fetchone()
        volume = con.execute("SELECT COALESCE(SUM(qty),0) FROM trades WHERE market_id=?",
                             (m["id"],)).fetchone()[0]
        status = "closed" if m["status"] == "open" and m["closes_at"] <= time.time() else m["status"]
        event = con.execute("SELECT title FROM events WHERE id=?", (m["event_id"],)).fetchone() \
            if m["event_id"] is not None else None
        return {**{k: m[k] for k in ("id", "event_id", "category", "title", "rules", "source", "closes_at",
                                     "outcome", "evidence")},
                "event_title": event["title"] if event else None,
                "status": status, "volume": volume, "last": last[0] if last else None,
                # cheapest price available right now = 100 - best bid on the other side
                "ask_yes": 100 - b["no"][0][0] if b["no"] else None,
                "ask_no": 100 - b["yes"][0][0] if b["yes"] else None}

    @app.get("/api/markets")
    def list_markets(con=Depends(conn)):
        rows = con.execute("SELECT * FROM markets ORDER BY status, closes_at").fetchall()
        return [market_view(con, m) for m in rows]

    @app.get("/api/events")
    def list_events(con=Depends(conn)):
        events = con.execute("SELECT * FROM events ORDER BY id DESC").fetchall()
        return [{**{k: event[k] for k in ("id", "category", "title", "description")},
                 "mutually_exclusive": bool(event["mutually_exclusive"]),
                 "markets": [market_view(con, market) for market in con.execute(
                     "SELECT * FROM markets WHERE event_id=? ORDER BY id", (event["id"],)).fetchall()]}
                for event in events]

    @app.get("/api/markets/{market_id}")
    def get_market(market_id: int, con=Depends(conn)):
        m = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
        if not m:
            raise HTTPException(404, "No such market")
        history = con.execute("SELECT yes_price, created FROM trades WHERE market_id=? "
                              "ORDER BY id DESC LIMIT 200", (market_id,)).fetchall()
        return {**market_view(con, m), "book": engine.book(con, market_id),
                "history": [[r["created"], r["yes_price"]] for r in reversed(history)]}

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
            "SELECT p.*, m.title FROM positions p JOIN markets m ON m.id=p.market_id "
            "WHERE p.user_id=? AND (p.yes>0 OR p.no>0)", (uid,)).fetchall()
        orders = con.execute(
            "SELECT o.id, o.market_id, o.side, o.price, o.remaining, m.title FROM orders o "
            "JOIN markets m ON m.id=o.market_id WHERE o.user_id=? AND o.status='open' ORDER BY o.id DESC",
            (uid,)).fetchall()
        history = con.execute("SELECT amount, kind, created FROM ledger WHERE user_id=? AND account='user' "
                              "ORDER BY id DESC LIMIT 40", (uid,)).fetchall()
        pending = con.execute("SELECT id, direction, amount, status FROM payments WHERE user_id=? "
                              "ORDER BY id DESC LIMIT 10", (uid,)).fetchall()
        return {**{k: user[k] for k in ("name", "phone", "balance", "kyc_status", "deposit_limit",
                                        "excluded_until", "is_admin")},
                "available": user["balance"] - engine.reserved(con, uid, s.fee_per_contract),
                "positions": [dict(r) for r in positions], "orders": [dict(r) for r in orders],
                "history": [dict(r) for r in history], "payments": [dict(r) for r in pending]}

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
            fresh = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
            may_play(fresh)
            result = engine.place_order(con, user["id"], body.market_id, body.side, body.price,
                                        body.qty, s.fee_per_contract)
            engine.refresh_liquidity(con, body.market_id, s.fee_per_contract)
            return result

    @app.post("/api/quick-bets")
    def quick_bet(body: QuickBet, user=Depends(current), con=Depends(conn)):
        with db.tx(con):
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
        if body.category not in seed.CATEGORIES or body.closes_at <= time.time():
            raise HTTPException(400, "Pick a valid category and a future closing time")
        with db.tx(con):
            if body.event_id is not None:
                event = con.execute("SELECT category FROM events WHERE id=?", (body.event_id,)).fetchone()
                if not event:
                    raise HTTPException(400, "No such event")
                if event["category"] != body.category:
                    raise HTTPException(400, "Market and event categories must match")
                if con.execute(
                    "SELECT 1 FROM markets WHERE event_id=? AND status='resolved' LIMIT 1",
                    (body.event_id,)).fetchone():
                    raise HTTPException(400, "Cannot add a market to a settled event")
            return {"id": seed.insert(con, body.category, body.title, body.rules, body.source,
                                      body.closes_at, body.event_id)}

    @app.post("/api/admin/events")
    def new_event(body: NewEvent, user=Depends(admin), con=Depends(conn)):
        if body.category not in seed.CATEGORIES:
            raise HTTPException(400, "Pick a valid category")
        with db.tx(con):
            event_id = con.execute(
                "INSERT INTO events (category, title, description, mutually_exclusive, created) "
                "VALUES (?,?,?,?,?)",
                (body.category, body.title, body.description.strip(),
                 int(body.mutually_exclusive), time.time())).lastrowid
        return {"id": event_id}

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
            (phone, "Isoko Liquidity Bot", hash_password(secrets.token_urlsafe(32)), 0, time.time())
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
            reserved_risk = con.execute(
                "SELECT COALESCE(SUM(remaining*(price+?)),0) FROM orders "
                "WHERE user_id=? AND market_id=? AND status='open'",
                (s.fee_per_contract, row["user_id"], row["market_id"])).fetchone()[0]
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

    @app.post("/api/admin/markets/{market_id}/close")
    def close_market(market_id: int, user=Depends(admin), con=Depends(conn)):
        with db.tx(con):
            con.execute("UPDATE markets SET closes_at=MIN(closes_at, ?) WHERE id=? AND status='open'",
                        (time.time(), market_id))
            con.execute("UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'", (market_id,))
        return {"ok": True}

    @app.post("/api/admin/markets/{market_id}/resolve")
    def resolve(market_id: int, body: Resolution, user=Depends(admin), con=Depends(conn)):
        with db.tx(con):
            market = con.execute("SELECT event_id FROM markets WHERE id=?", (market_id,)).fetchone()
            if not market:
                raise HTTPException(404, "No such market")
            scope = [market_id]
            if market["event_id"] is not None:
                event = con.execute(
                    "SELECT mutually_exclusive FROM events WHERE id=?", (market["event_id"],)
                ).fetchone()
                if event and event["mutually_exclusive"]:
                    scope = [r["id"] for r in con.execute(
                        "SELECT id FROM markets WHERE event_id=?", (market["event_id"],)).fetchall()]
            placeholders = ",".join("?" for _ in scope)
            params = [user["id"], *scope]
            position_conflict = con.execute(
                f"SELECT 1 FROM positions WHERE user_id=? AND market_id IN ({placeholders}) "
                "AND (yes>0 OR no>0) LIMIT 1", params).fetchone()
            trade_conflict = con.execute(
                f"SELECT 1 FROM trades t JOIN orders o ON o.id=t.taker_order OR o.id=t.maker_order "
                f"WHERE o.user_id=? AND o.market_id IN ({placeholders}) LIMIT 1", params).fetchone()
            if position_conflict or trade_conflict:
                raise HTTPException(
                    403, "Admins who hold or have traded this market/event cannot settle it")
            engine.resolve(con, market_id, body.outcome, body.evidence)
        return {"ok": True}

    app.mount("/static", StaticFiles(directory=STATIC), name="static")

    @app.get("/")
    def index():
        return FileResponse(STATIC / "index.html")

    return app
