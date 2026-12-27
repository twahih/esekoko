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
        return {**{k: m[k] for k in ("id", "category", "title", "rules", "source", "closes_at",
                                     "outcome", "evidence")},
                "status": status, "volume": volume, "last": last[0] if last else None,
                # cheapest price available right now = 100 - best bid on the other side
                "ask_yes": 100 - b["no"][0][0] if b["no"] else None,
                "ask_no": 100 - b["yes"][0][0] if b["yes"] else None}

    @app.get("/api/markets")
    def list_markets(con=Depends(conn)):
        rows = con.execute("SELECT * FROM markets ORDER BY status, closes_at").fetchall()
        return [market_view(con, m) for m in rows]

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
    @app.post("/api/orders")
    def order(body: Order, user=Depends(current), con=Depends(conn)):
        with db.tx(con):
            fresh = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
            may_play(fresh)
            return engine.place_order(con, user["id"], body.market_id, body.side, body.price,
                                      body.qty, s.fee_per_contract)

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
            return {"id": seed.insert(con, body.category, body.title, body.rules, body.source, body.closes_at)}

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
            if sum(engine.position(con, user["id"], market_id).values()):
                raise HTTPException(403, "You hold a position here; another admin must settle it")
            engine.resolve(con, market_id, body.outcome, body.evidence)
        return {"ok": True}

    app.mount("/static", StaticFiles(directory=STATIC), name="static")

    @app.get("/")
    def index():
        return FileResponse(STATIC / "index.html")

    return app
