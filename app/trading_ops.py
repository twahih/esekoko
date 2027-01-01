"""Control Centre Trading Operations & Exchange-Wide Liquidity Management routes."""
from __future__ import annotations

import json
import re
import time
from typing import Any

from fastapi import Depends, HTTPException, Request
from pydantic import BaseModel, Field

from . import db, engine, liquidity, lifecycle

VALID_MODES = ("disabled", "manual", "automated", "hybrid")
VALID_PROFILE_STATUSES = ("active", "paused", "disabled")


class AdminCancelOrderBody(BaseModel):
    reason: str = Field(min_length=5, max_length=400)


class LiquidityProfileCreate(BaseModel):
    profile_key: str = Field(default="", max_length=64)
    name: str = Field(min_length=2, max_length=120)
    description: str = Field(default="", max_length=400)
    category_scope: str = Field(default="all", max_length=64)
    mode: str = Field(default="automated")
    default_fair_price: int = Field(default=50, ge=2, le=98)
    spread: int = Field(default=6, ge=2, le=98)
    quote_size: int = Field(default=20, ge=1, le=10000)
    max_order_size: int | None = Field(default=20, ge=1, le=10000)
    inventory_cap: int = Field(default=200, ge=1, le=100000)
    max_loss: int = Field(default=10000, ge=1, le=100_000_000)
    replenishment_enabled: bool = True
    is_default: bool = False
    status: str = Field(default="active")
    reason: str = Field(default="Created liquidity profile", max_length=400)


class LiquidityProfileUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    description: str | None = Field(default=None, max_length=400)
    category_scope: str | None = Field(default=None, max_length=64)
    mode: str | None = None
    default_fair_price: int | None = Field(default=None, ge=2, le=98)
    spread: int | None = Field(default=None, ge=2, le=98)
    quote_size: int | None = Field(default=None, ge=1, le=10000)
    max_order_size: int | None = Field(default=None, ge=1, le=10000)
    inventory_cap: int | None = Field(default=None, ge=1, le=100000)
    max_loss: int | None = Field(default=None, ge=1, le=100_000_000)
    replenishment_enabled: bool | None = None
    is_default: bool | None = None
    status: str | None = None
    propagate: bool = False
    reason: str = Field(default="Updated liquidity profile", max_length=400)


class LiquidityProfileStatusBody(BaseModel):
    status: str
    reason: str = Field(min_length=5, max_length=400)


class LiquidityAssignBody(BaseModel):
    profile_id: int
    scope: str = Field(default="market_ids")  # market_ids | category | all_open
    category: str = Field(default="")
    market_ids: list[int] = Field(default_factory=list)
    override_existing: bool = False
    dry_run: bool = False
    reason: str = Field(default="Bulk liquidity profile assignment", max_length=400)


class MarketLiquidityConfigBody(BaseModel):
    profile_id: int | None = None
    mode: str = Field(default="hybrid")
    enabled: bool = True
    paused: bool = False
    override_profile: bool = True
    fair_price: int = Field(default=50, ge=2, le=98)
    spread: int = Field(default=6, ge=2, le=98)
    size: int = Field(default=20, ge=1, le=10000)
    max_order_size: int | None = Field(default=None, ge=1, le=10000)
    inventory_cap: int = Field(default=200, ge=1, le=100000)
    max_loss: int = Field(default=10000, ge=1, le=100_000_000)
    replenishment_enabled: bool = True
    reason: str = Field(default="Updated market liquidity configuration", max_length=400)


class MarketActionBody(BaseModel):
    reason: str = Field(default="Operator liquidity action", max_length=400)


class MarketTradingLimitsBody(BaseModel):
    max_order_size: int | None = Field(default=None, ge=1, le=10000)
    halt_reason: str = Field(default="", max_length=240)
    reason: str = Field(min_length=5, max_length=400)


class LiquidityPreviewBody(BaseModel):
    market_id: int | None = None
    fair_price: int = Field(default=50, ge=2, le=98)
    spread: int = Field(default=6, ge=2, le=98)
    size: int = Field(default=20, ge=1, le=10000)
    max_order_size: int | None = Field(default=None, ge=1, le=10000)
    inventory_cap: int = Field(default=200, ge=1, le=100000)
    max_loss: int = Field(default=10000, ge=1, le=100_000_000)


def _slug_key(value: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", value.strip().lower()).strip("_")
    return slug[:60] or f"profile_{int(time.time())}"


def _validate_prices(fair_price: int, spread: int) -> None:
    yes_bid = fair_price - spread // 2
    no_bid = 100 - fair_price - (spread - spread // 2)
    if not 1 <= yes_bid <= 99 or not 1 <= no_bid <= 99 or yes_bid + no_bid >= 100:
        raise HTTPException(400, "Fair price and spread must leave a positive spread inside 1..99 RWF")


def _safe_json_load(raw: str | None) -> Any:
    if not raw:
        return None
    try:
        return json.loads(raw)
    except Exception:
        return raw


def register_trading_ops_routes(
    app,
    *,
    conn,
    settings,
    admin_roles,
    write_audit,
    ensure_maker_user,
):
    # ------------------------------------------------------------------
    # 1. Trading Operations Overview
    # ------------------------------------------------------------------
    @app.get("/api/admin/v2/trading/overview")
    def trading_overview(user=Depends(admin_roles("cap:trading_read")), con=Depends(conn)):
        now = time.time()
        day_ago = now - 86400
        open_markets = con.execute(
            "SELECT COUNT(*) FROM markets WHERE status='open' AND closes_at>?", (now,)
        ).fetchone()[0]
        paused_markets = con.execute(
            "SELECT COUNT(*) FROM markets WHERE status='paused'"
        ).fetchone()[0]
        emergency = con.execute(
            "SELECT value FROM meta WHERE key='trading_emergency_stop'"
        ).fetchone()
        bot_enabled = con.execute(
            "SELECT value FROM meta WHERE key='liquidity_bot_enabled'"
        ).fetchone()
        open_orders = con.execute(
            "SELECT COUNT(*) FROM orders WHERE status='open'"
        ).fetchone()[0]
        open_trader_orders = con.execute(
            "SELECT COUNT(*) FROM orders o JOIN users u ON u.id=o.user_id "
            "WHERE o.status='open' AND u.is_bot=0"
        ).fetchone()[0]
        open_lp_orders = con.execute(
            "SELECT COUNT(*) FROM orders o JOIN users u ON u.id=o.user_id "
            "WHERE o.status='open' AND u.is_bot=1"
        ).fetchone()[0]
        partial_orders = con.execute(
            "SELECT COUNT(*) FROM orders WHERE status='open' AND remaining < qty"
        ).fetchone()[0]
        trades_24h, volume_24h = con.execute(
            "SELECT COUNT(*), COALESCE(SUM(qty),0) FROM trades WHERE created>=?",
            (day_ago,),
        ).fetchone()
        lp_configured = con.execute("SELECT COUNT(*) FROM market_makers").fetchone()[0]
        lp_active_quotes = con.execute(
            "SELECT COUNT(DISTINCT o.market_id) FROM orders o JOIN users u ON u.id=o.user_id "
            "WHERE o.status='open' AND u.is_bot=1"
        ).fetchone()[0]
        status_rows = con.execute(
            "SELECT last_status, COUNT(*) AS cnt FROM market_makers GROUP BY last_status"
        ).fetchall()
        mm_statuses = {r["last_status"] or "idle": int(r["cnt"]) for r in status_rows}
        categories_rows = con.execute(
            "SELECT m.category, "
            "COUNT(DISTINCT m.id) AS open_count, "
            "COUNT(DISTINCT mm.market_id) AS lp_configured_count, "
            "COUNT(DISTINCT CASE WHEN o.id IS NOT NULL AND u.is_bot=1 THEN m.id END) AS lp_quoting_count, "
            "COUNT(DISTINCT CASE WHEN o.id IS NOT NULL AND u.is_bot=0 THEN m.id END) AS trader_resting_count "
            "FROM markets m "
            "LEFT JOIN market_makers mm ON mm.market_id=m.id "
            "LEFT JOIN orders o ON o.market_id=m.id AND o.status='open' "
            "LEFT JOIN users u ON u.id=o.user_id "
            "WHERE m.status='open' AND m.closes_at>? "
            "GROUP BY m.category ORDER BY open_count DESC, m.category",
            (now,),
        ).fetchall()
        exceptions = (
            mm_statuses.get("loss_limit_exhausted", 0)
            + mm_statuses.get("insufficient_collateral", 0)
            + mm_statuses.get("inventory_cap_reached", 0)
            + mm_statuses.get("blocked_live", 0)
            + mm_statuses.get("invalid_prices", 0)
        )
        bot_row = con.execute("SELECT id, balance FROM users WHERE is_bot=1 LIMIT 1").fetchone()
        return {
            "mode": settings.mode,
            "emergency_stop": bool(emergency and emergency["value"] == "1"),
            "liquidity_desk_enabled": bool(bot_enabled and bot_enabled["value"] == "1"),
            "liquidity_desk_balance": int(bot_row["balance"]) if bot_row else 0,
            "open_markets": int(open_markets),
            "paused_markets": int(paused_markets),
            "open_orders": int(open_orders),
            "open_trader_orders": int(open_trader_orders),
            "open_lp_orders": int(open_lp_orders),
            "partial_fills": int(partial_orders),
            "trades_24h": int(trades_24h),
            "contracts_traded_24h": int(volume_24h),
            "lp_configured_markets": int(lp_configured),
            "lp_quoting_markets": int(lp_active_quotes),
            "mm_statuses": mm_statuses,
            "exceptions_count": int(exceptions),
            "categories": [dict(r) for r in categories_rows],
        }

    # ------------------------------------------------------------------
    # 2. Order Detail, Admin Cancel & Trade Detail
    # ------------------------------------------------------------------
    @app.get("/api/admin/v2/orders/{order_id}")
    def admin_order_detail(order_id: int, user=Depends(admin_roles("cap:trading_read")), con=Depends(conn)):
        row = con.execute(
            "SELECT o.*, u.name AS user_name, u.is_bot, m.title AS market_title, "
            "m.category AS market_category, m.status AS market_status, m.closes_at "
            "FROM orders o JOIN users u ON u.id=o.user_id "
            "JOIN markets m ON m.id=o.market_id WHERE o.id=?",
            (order_id,),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Order not found")
        order = dict(row)
        order["is_bot"] = bool(row["is_bot"])
        order["post_only"] = bool(row["post_only"])
        order["filled"] = int(row["qty"]) - int(row["remaining"])
        order["reserved_estimate"] = (
            int(row["remaining"]) * (int(row["price"]) + settings.fee_per_contract)
            if row["status"] == "open"
            else 0
        )
        fills = con.execute(
            "SELECT t.id, t.yes_price, t.qty, t.taker_order, t.maker_order, t.created, "
            "CASE WHEN t.taker_order=? THEN 'taker' ELSE 'maker' END AS role, "
            "u_cp.id AS counterparty_id, u_cp.name AS counterparty_name, u_cp.is_bot AS counterparty_is_bot "
            "FROM trades t "
            "JOIN orders o_cp ON o_cp.id = CASE WHEN t.taker_order=? THEN t.maker_order ELSE t.taker_order END "
            "JOIN users u_cp ON u_cp.id=o_cp.user_id "
            "WHERE t.taker_order=? OR t.maker_order=? ORDER BY t.id DESC",
            (order_id, order_id, order_id, order_id),
        ).fetchall()
        ledger_rows = con.execute(
            "SELECT id, user_id, account, amount, kind, ref, created "
            "FROM ledger WHERE ref=? OR ref IN ("
            "  SELECT 'order:' || taker_order FROM trades WHERE maker_order=?"
            ") ORDER BY id DESC LIMIT 50",
            (f"order:{order_id}", order_id),
        ).fetchall()
        return {
            "order": order,
            "fills": [
                {**dict(f), "counterparty_is_bot": bool(f["counterparty_is_bot"])}
                for f in fills
            ],
            "ledger": [dict(l) for l in ledger_rows],
        }

    @app.post("/api/admin/v2/orders/{order_id}/cancel")
    def admin_cancel_order(
        order_id: int,
        body: AdminCancelOrderBody,
        request: Request,
        user=Depends(admin_roles("cap:risk_write")),
        con=Depends(conn),
    ):
        req_id = getattr(request.state, "request_id", None)
        with db.tx(con):
            row = con.execute("SELECT * FROM orders WHERE id=?", (order_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Order not found")
            if row["status"] != "open":
                raise HTTPException(409, f"Order #{order_id} is already {row['status']}")
            before = dict(row)
            con.execute(
                "UPDATE orders SET status='cancelled' WHERE id=? AND status='open'",
                (order_id,),
            )
            after = dict(con.execute("SELECT * FROM orders WHERE id=?", (order_id,)).fetchone())
            write_audit(
                con,
                user["id"],
                "admin-order-cancelled",
                "order",
                order_id,
                {"market_id": row["market_id"], "user_id": row["user_id"], "remaining": row["remaining"]},
                reason=body.reason.strip(),
                before=before,
                after=after,
                request_id=req_id,
            )
            lifecycle.audit(
                con,
                row["market_id"],
                "admin-order-cancelled",
                "open",
                "cancelled",
                user["id"],
                {"order_id": order_id, "owner_id": row["user_id"], "reason": body.reason.strip()},
            )
        return {"ok": True, "order_id": order_id, "status": "cancelled"}

    @app.get("/api/admin/v2/trades/{trade_id}")
    def admin_trade_detail(trade_id: int, user=Depends(admin_roles("cap:trading_read")), con=Depends(conn)):
        row = con.execute(
            "SELECT t.*, m.title AS market_title, m.category AS market_category, m.status AS market_status, "
            "o1.user_id AS taker_user, o1.side AS taker_side, o1.price AS taker_limit_price, o1.qty AS taker_qty, "
            "o2.user_id AS maker_user, o2.side AS maker_side, o2.price AS maker_limit_price, o2.qty AS maker_qty, "
            "u1.name AS taker_name, u1.is_bot AS taker_is_bot, "
            "u2.name AS maker_name, u2.is_bot AS maker_is_bot "
            "FROM trades t "
            "JOIN markets m ON m.id=t.market_id "
            "JOIN orders o1 ON o1.id=t.taker_order "
            "JOIN orders o2 ON o2.id=t.maker_order "
            "JOIN users u1 ON u1.id=o1.user_id "
            "JOIN users u2 ON u2.id=o2.user_id "
            "WHERE t.id=?",
            (trade_id,),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Trade not found")
        trade = dict(row)
        trade["taker_is_bot"] = bool(row["taker_is_bot"])
        trade["maker_is_bot"] = bool(row["maker_is_bot"])
        trade["has_bot_participant"] = bool(row["taker_is_bot"] or row["maker_is_bot"])
        ledger_rows = con.execute(
            "SELECT id, user_id, account, amount, kind, ref, created FROM ledger "
            "WHERE ref=? OR ref=? ORDER BY id DESC LIMIT 100",
            (f"order:{row['taker_order']}", f"order:{row['maker_order']}"),
        ).fetchall()
        return {"trade": trade, "ledger": [dict(l) for l in ledger_rows]}

    # ------------------------------------------------------------------
    # 3. Reusable Liquidity Profiles CRUD & Bulk Assignment
    # ------------------------------------------------------------------
    @app.get("/api/admin/v2/liquidity/profiles")
    def list_liquidity_profiles(user=Depends(admin_roles("cap:trading_read")), con=Depends(conn)):
        liquidity.seed_default_profiles(con)
        rows = con.execute(
            "SELECT lp.*, "
            "(SELECT COUNT(*) FROM market_makers mm WHERE mm.profile_id=lp.id) AS assigned_markets, "
            "(SELECT COUNT(*) FROM market_makers mm WHERE mm.profile_id=lp.id AND mm.override_profile=1) AS overridden_markets "
            "FROM liquidity_profiles lp ORDER BY lp.is_default DESC, lp.category_scope, lp.name"
        ).fetchall()
        items = []
        for r in rows:
            item = dict(r)
            item["replenishment_enabled"] = bool(r["replenishment_enabled"])
            item["is_default"] = bool(r["is_default"])
            items.append(item)
        return {"profiles": items}

    @app.post("/api/admin/v2/liquidity/profiles")
    def create_liquidity_profile(
        body: LiquidityProfileCreate,
        request: Request,
        user=Depends(admin_roles("cap:liquidity_write")),
        con=Depends(conn),
    ):
        mode = body.mode.strip().lower()
        status = body.status.strip().lower()
        if mode not in VALID_MODES:
            raise HTTPException(400, f"Mode must be one of: {', '.join(VALID_MODES)}")
        if status not in VALID_PROFILE_STATUSES:
            raise HTTPException(400, f"Status must be one of: {', '.join(VALID_PROFILE_STATUSES)}")
        _validate_prices(body.default_fair_price, body.spread)
        key = _slug_key(body.profile_key or body.name)
        scope = (body.category_scope or "all").strip().lower()
        now = time.time()
        req_id = getattr(request.state, "request_id", None)
        with db.tx(con):
            existing = con.execute(
                "SELECT id FROM liquidity_profiles WHERE profile_key=?", (key,)
            ).fetchone()
            if existing:
                raise HTTPException(409, f"A liquidity profile with key '{key}' already exists")
            if body.is_default:
                con.execute(
                    "UPDATE liquidity_profiles SET is_default=0 WHERE lower(category_scope)=?",
                    (scope,),
                )
            pid = con.execute(
                "INSERT INTO liquidity_profiles "
                "(profile_key, name, description, category_scope, mode, default_fair_price, "
                "spread, quote_size, max_order_size, inventory_cap, max_loss, "
                "replenishment_enabled, is_default, status, created_by, updated_by, created_at, updated_at) "
                "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (
                    key, body.name.strip(), body.description.strip(), scope, mode,
                    body.default_fair_price, body.spread, body.quote_size, body.max_order_size,
                    body.inventory_cap, body.max_loss, int(body.replenishment_enabled),
                    int(body.is_default), status, user["id"], user["id"], now, now,
                ),
            ).lastrowid
            after = dict(con.execute("SELECT * FROM liquidity_profiles WHERE id=?", (pid,)).fetchone())
            write_audit(
                con, user["id"], "liquidity-profile-created", "liquidity_profile", pid,
                {"profile_key": key, "category_scope": scope},
                reason=body.reason.strip(), after=after, request_id=req_id,
            )
        return {"profile": {**after, "replenishment_enabled": bool(after["replenishment_enabled"]), "is_default": bool(after["is_default"])}}

    @app.put("/api/admin/v2/liquidity/profiles/{profile_id}")
    def update_liquidity_profile(
        profile_id: int,
        body: LiquidityProfileUpdate,
        request: Request,
        user=Depends(admin_roles("cap:liquidity_write")),
        con=Depends(conn),
    ):
        req_id = getattr(request.state, "request_id", None)
        with db.tx(con):
            row = con.execute("SELECT * FROM liquidity_profiles WHERE id=?", (profile_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Liquidity profile not found")
            before = dict(row)
            name = body.name.strip() if body.name is not None else row["name"]
            desc = body.description.strip() if body.description is not None else row["description"]
            scope = body.category_scope.strip().lower() if body.category_scope is not None else row["category_scope"]
            mode = body.mode.strip().lower() if body.mode is not None else row["mode"]
            status = body.status.strip().lower() if body.status is not None else row["status"]
            fair = body.default_fair_price if body.default_fair_price is not None else row["default_fair_price"]
            spread = body.spread if body.spread is not None else row["spread"]
            qsize = body.quote_size if body.quote_size is not None else row["quote_size"]
            max_os = body.max_order_size if body.max_order_size is not None else row["max_order_size"]
            inv_cap = body.inventory_cap if body.inventory_cap is not None else row["inventory_cap"]
            max_loss = body.max_loss if body.max_loss is not None else row["max_loss"]
            repl = int(body.replenishment_enabled) if body.replenishment_enabled is not None else row["replenishment_enabled"]
            is_def = int(body.is_default) if body.is_default is not None else row["is_default"]
            if mode not in VALID_MODES:
                raise HTTPException(400, f"Mode must be one of: {', '.join(VALID_MODES)}")
            if status not in VALID_PROFILE_STATUSES:
                raise HTTPException(400, f"Status must be one of: {', '.join(VALID_PROFILE_STATUSES)}")
            _validate_prices(fair, spread)
            if is_def:
                con.execute(
                    "UPDATE liquidity_profiles SET is_default=0 WHERE lower(category_scope)=? AND id<>?",
                    (scope, profile_id),
                )
            now = time.time()
            con.execute(
                "UPDATE liquidity_profiles SET name=?, description=?, category_scope=?, mode=?, "
                "default_fair_price=?, spread=?, quote_size=?, max_order_size=?, inventory_cap=?, "
                "max_loss=?, replenishment_enabled=?, is_default=?, status=?, updated_by=?, updated_at=? "
                "WHERE id=?",
                (name, desc, scope, mode, fair, spread, qsize, max_os, inv_cap, max_loss,
                 repl, is_def, status, user["id"], now, profile_id),
            )
            propagated = 0
            if body.propagate and settings.mode != "real":
                targets = con.execute(
                    "SELECT market_id FROM market_makers WHERE profile_id=? AND override_profile=0",
                    (profile_id,),
                ).fetchall()
                maker_id = ensure_maker_user(con)
                for t in targets:
                    con.execute(
                        "UPDATE market_makers SET spread=?, size=?, max_order_size=?, "
                        "inventory_cap=?, max_loss=?, mode=?, replenishment_enabled=?, "
                        "enabled=?, paused=?, updated_at=?, updated_by=? WHERE market_id=?",
                        (spread, qsize, max_os, inv_cap, max_loss, mode, repl,
                         0 if status == "disabled" else 1, 1 if status == "paused" else 0,
                         now, user["id"], t["market_id"]),
                    )
                    propagated += 1
                liquidity.ensure_maker_bankroll(con, maker_id, db.post)
                for t in targets:
                    engine.refresh_liquidity(con, t["market_id"], settings.fee_per_contract)
            after = dict(con.execute("SELECT * FROM liquidity_profiles WHERE id=?", (profile_id,)).fetchone())
            write_audit(
                con, user["id"], "liquidity-profile-updated", "liquidity_profile", profile_id,
                {"propagated_markets": propagated},
                reason=body.reason.strip(), before=before, after=after, request_id=req_id,
            )
        return {"profile": after, "propagated_markets": propagated}

    @app.post("/api/admin/v2/liquidity/profiles/{profile_id}/duplicate")
    def duplicate_liquidity_profile(
        profile_id: int,
        request: Request,
        user=Depends(admin_roles("cap:liquidity_write")),
        con=Depends(conn),
    ):
        req_id = getattr(request.state, "request_id", None)
        with db.tx(con):
            row = con.execute("SELECT * FROM liquidity_profiles WHERE id=?", (profile_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Liquidity profile not found")
            new_key = _slug_key(f"{row['profile_key']}_copy_{int(time.time()) % 10000}")
            now = time.time()
            new_id = con.execute(
                "INSERT INTO liquidity_profiles "
                "(profile_key, name, description, category_scope, mode, default_fair_price, "
                "spread, quote_size, max_order_size, inventory_cap, max_loss, "
                "replenishment_enabled, is_default, status, created_by, updated_by, created_at, updated_at) "
                "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,0,'active',?,?,?,?)",
                (
                    new_key, f"{row['name']} (Copy)", row["description"], row["category_scope"],
                    row["mode"], row["default_fair_price"], row["spread"], row["quote_size"],
                    row["max_order_size"], row["inventory_cap"], row["max_loss"],
                    row["replenishment_enabled"], user["id"], user["id"], now, now,
                ),
            ).lastrowid
            after = dict(con.execute("SELECT * FROM liquidity_profiles WHERE id=?", (new_id,)).fetchone())
            write_audit(
                con, user["id"], "liquidity-profile-duplicated", "liquidity_profile", new_id,
                {"source_profile_id": profile_id},
                reason=f"Duplicated profile #{profile_id}", after=after, request_id=req_id,
            )
        return {"profile": after}

    @app.post("/api/admin/v2/liquidity/profiles/{profile_id}/status")
    def set_liquidity_profile_status(
        profile_id: int,
        body: LiquidityProfileStatusBody,
        request: Request,
        user=Depends(admin_roles("cap:liquidity_write")),
        con=Depends(conn),
    ):
        status = body.status.strip().lower()
        if status not in VALID_PROFILE_STATUSES:
            raise HTTPException(400, f"Status must be one of: {', '.join(VALID_PROFILE_STATUSES)}")
        req_id = getattr(request.state, "request_id", None)
        with db.tx(con):
            row = con.execute("SELECT * FROM liquidity_profiles WHERE id=?", (profile_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Liquidity profile not found")
            before = dict(row)
            con.execute(
                "UPDATE liquidity_profiles SET status=?, updated_by=?, updated_at=? WHERE id=?",
                (status, user["id"], time.time(), profile_id),
            )
            affected = con.execute(
                "SELECT market_id FROM market_makers WHERE profile_id=? AND override_profile=0",
                (profile_id,),
            ).fetchall()
            for a in affected:
                engine.refresh_liquidity(con, a["market_id"], settings.fee_per_contract)
            after = dict(con.execute("SELECT * FROM liquidity_profiles WHERE id=?", (profile_id,)).fetchone())
            write_audit(
                con, user["id"], "liquidity-profile-status-changed", "liquidity_profile", profile_id,
                {"status": status, "affected_markets": len(affected)},
                reason=body.reason.strip(), before=before, after=after, request_id=req_id,
            )
        return {"profile": after, "affected_markets": len(affected)}

    @app.delete("/api/admin/v2/liquidity/profiles/{profile_id}")
    def delete_liquidity_profile(
        profile_id: int,
        request: Request,
        user=Depends(admin_roles("cap:liquidity_write")),
        con=Depends(conn),
    ):
        req_id = getattr(request.state, "request_id", None)
        with db.tx(con):
            row = con.execute("SELECT * FROM liquidity_profiles WHERE id=?", (profile_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Liquidity profile not found")
            used = con.execute(
                "SELECT COUNT(*) FROM market_makers WHERE profile_id=?", (profile_id,)
            ).fetchone()[0]
            if used > 0:
                raise HTTPException(409, f"Profile is still assigned to {used} market(s); reassign them first")
            con.execute("DELETE FROM liquidity_profiles WHERE id=?", (profile_id,))
            write_audit(
                con, user["id"], "liquidity-profile-deleted", "liquidity_profile", profile_id,
                {"profile_key": row["profile_key"]},
                reason=f"Deleted unused profile '{row['name']}'", before=dict(row), request_id=req_id,
            )
        return {"ok": True}

    @app.post("/api/admin/v2/liquidity/profiles/assign")
    def assign_liquidity_profile(
        body: LiquidityAssignBody,
        request: Request,
        user=Depends(admin_roles("cap:liquidity_write")),
        con=Depends(conn),
    ):
        if settings.mode == "real" and not body.dry_run:
            raise HTTPException(403, "Automated liquidity profiles are disabled in real-money mode")
        req_id = getattr(request.state, "request_id", None)
        with db.tx(con):
            prof = con.execute(
                "SELECT * FROM liquidity_profiles WHERE id=?", (body.profile_id,)
            ).fetchone()
            if not prof:
                raise HTTPException(404, "Liquidity profile not found")
            now = time.time()
            if body.scope == "market_ids":
                if not body.market_ids:
                    raise HTTPException(400, "Provide at least one market ID")
                placeholders = ",".join("?" for _ in body.market_ids)
                candidates = con.execute(
                    f"SELECT id, title, category, status FROM markets WHERE id IN ({placeholders}) ORDER BY id",
                    body.market_ids,
                ).fetchall()
            elif body.scope == "category":
                if not body.category.strip():
                    raise HTTPException(400, "Provide a category name")
                candidates = con.execute(
                    "SELECT id, title, category, status FROM markets "
                    "WHERE lower(category)=? AND status='open' AND closes_at>? ORDER BY id",
                    (body.category.strip().lower(), now),
                ).fetchall()
            elif body.scope == "all_open":
                candidates = con.execute(
                    "SELECT id, title, category, status FROM markets "
                    "WHERE status='open' AND closes_at>? ORDER BY id",
                    (now,),
                ).fetchall()
            else:
                raise HTTPException(400, "scope must be market_ids, category, or all_open")

            will_update = []
            skipped_override = []
            skipped_closed = []
            for m in candidates:
                if m["status"] != "open":
                    skipped_closed.append({"market_id": m["id"], "title": m["title"], "reason": f"status={m['status']}"})
                    continue
                mm = con.execute(
                    "SELECT override_profile, profile_id FROM market_makers WHERE market_id=?",
                    (m["id"],),
                ).fetchone()
                if mm and mm["override_profile"] and not body.override_existing:
                    skipped_override.append({"market_id": m["id"], "title": m["title"], "reason": "manual override preserved"})
                    continue
                will_update.append({"market_id": m["id"], "title": m["title"], "category": m["category"]})

            if body.dry_run:
                return {
                    "dry_run": True,
                    "profile": dict(prof),
                    "will_update": will_update,
                    "skipped_override": skipped_override,
                    "skipped_closed": skipped_closed,
                }

            maker_id = ensure_maker_user(con)
            for item in will_update:
                existing_mm = con.execute(
                    "SELECT fair_price FROM market_makers WHERE market_id=?",
                    (item["market_id"],),
                ).fetchone()
                fair = (
                    int(existing_mm["fair_price"])
                    if existing_mm
                    else liquidity.resolve_default_fair_price(
                        con, item["market_id"], fallback=int(prof["default_fair_price"])
                    )
                )
                liquidity.upsert_market_maker(
                    con,
                    item["market_id"],
                    maker_id,
                    fair_price=fair,
                    spread=int(prof["spread"]),
                    size=int(prof["quote_size"]),
                    inventory_cap=int(prof["inventory_cap"]),
                    max_loss=int(prof["max_loss"]),
                    profile_id=int(prof["id"]),
                    mode=str(prof["mode"]),
                    enabled=0 if prof["status"] == "disabled" else 1,
                    paused=1 if prof["status"] == "paused" else 0,
                    override_profile=0,
                    max_order_size=prof["max_order_size"],
                    replenishment_enabled=int(prof["replenishment_enabled"]),
                    updated_by=user["id"],
                )
            liquidity.ensure_maker_bankroll(con, maker_id, db.post)
            for item in will_update:
                engine.refresh_liquidity(con, item["market_id"], settings.fee_per_contract)
            write_audit(
                con, user["id"], "liquidity-profile-bulk-assigned", "liquidity_profile", prof["id"],
                {
                    "scope": body.scope,
                    "category": body.category,
                    "override_existing": body.override_existing,
                    "updated_count": len(will_update),
                    "skipped_override_count": len(skipped_override),
                },
                reason=body.reason.strip(),
                request_id=req_id,
            )
            return {
                "dry_run": False,
                "updated_count": len(will_update),
                "skipped_override": skipped_override,
                "skipped_closed": skipped_closed,
            }

    # ------------------------------------------------------------------
    # 4. Cross-Category Market Liquidity Matrix & Per-Market Actions
    # ------------------------------------------------------------------
    @app.get("/api/admin/v2/liquidity/markets")
    def list_liquidity_markets(
        category: str = "",
        status: str = "open",
        search: str = "",
        limit: int = 100,
        user=Depends(admin_roles("cap:trading_read")),
        con=Depends(conn),
    ):
        limit = max(1, min(250, limit))
        clauses = ["1=1"]
        args: list[Any] = []
        if category.strip():
            clauses.append("lower(m.category)=?")
            args.append(category.strip().lower())
        if status.strip() and status != "all":
            clauses.append("m.status=?")
            args.append(status.strip().lower())
        if search.strip():
            clauses.append("(lower(m.title) LIKE ? OR CAST(m.id AS TEXT)=?)")
            args.extend([f"%{search.strip().lower()}%", search.strip()])
        rows = con.execute(
            "SELECT m.id, m.title, m.category, m.status, m.closes_at, m.max_order_size, m.halt_reason, "
            "mm.user_id AS maker_user_id, mm.fair_price, mm.spread, mm.size, mm.inventory_cap, "
            "mm.max_loss, mm.loss_used, mm.profile_id, mm.mode, mm.enabled, mm.paused, "
            "mm.override_profile, mm.max_order_size AS mm_max_order_size, mm.replenishment_enabled, "
            "mm.last_refreshed_at, mm.last_status, mm.last_reason, "
            "lp.name AS profile_name, lp.profile_key "
            "FROM markets m "
            "LEFT JOIN market_makers mm ON mm.market_id=m.id "
            "LEFT JOIN liquidity_profiles lp ON lp.id=mm.profile_id "
            f"WHERE {' AND '.join(clauses)} "
            "ORDER BY CASE WHEN m.status='open' THEN 0 ELSE 1 END, m.id DESC LIMIT ?",
            [*args, limit],
        ).fetchall()

        bot_enabled_row = con.execute("SELECT value FROM meta WHERE key='liquidity_bot_enabled'").fetchone()
        bot_row = con.execute("SELECT id, balance FROM users WHERE is_bot=1 LIMIT 1").fetchone()
        items = []
        for r in rows:
            mid = r["id"]
            bk = engine.book(con, mid)
            yes_bid = bk["yes"][0][0] if bk["yes"] else None
            no_bid = bk["no"][0][0] if bk["no"] else None
            yes_ask = (100 - no_bid) if no_bid is not None else None
            spread_live = (yes_ask - yes_bid) if (yes_ask is not None and yes_bid is not None) else None
            depth_rows = con.execute(
                "SELECT u.is_bot, COUNT(*) AS orders_cnt, COALESCE(SUM(o.remaining),0) AS depth "
                "FROM orders o JOIN users u ON u.id=o.user_id "
                "WHERE o.market_id=? AND o.status='open' GROUP BY u.is_bot",
                (mid,),
            ).fetchall()
            trader_orders = 0
            trader_depth = 0
            lp_orders = 0
            lp_depth = 0
            for dr in depth_rows:
                if dr["is_bot"]:
                    lp_orders = int(dr["orders_cnt"])
                    lp_depth = int(dr["depth"])
                else:
                    trader_orders = int(dr["orders_cnt"])
                    trader_depth = int(dr["depth"])
            configured = r["maker_user_id"] is not None
            loss_used = 0
            headroom = 0
            inv_yes = 0
            inv_no = 0
            if configured:
                loss_used = engine.worst_case_loss(con, r["maker_user_id"], mid)
                reserved_risk = engine.liquidity_risk_reserved(
                    con, r["maker_user_id"], mid, settings.fee_per_contract
                )
                headroom = max(0, int(r["max_loss"]) - loss_used - reserved_risk)
                pos = engine.position(con, r["maker_user_id"], mid)
                inv_yes = pos["yes"]
                inv_no = pos["no"]
            items.append({
                "market_id": mid,
                "title": r["title"],
                "category": r["category"],
                "status": r["status"],
                "closes_at": r["closes_at"],
                "max_order_size": r["max_order_size"],
                "halt_reason": r["halt_reason"] or "",
                "best_yes_bid": yes_bid,
                "best_no_bid": no_bid,
                "best_yes_ask": yes_ask,
                "live_spread": spread_live,
                "trader_orders": trader_orders,
                "trader_depth": trader_depth,
                "lp_orders": lp_orders,
                "lp_depth": lp_depth,
                "configured": configured,
                "profile_id": r["profile_id"],
                "profile_name": r["profile_name"],
                "profile_key": r["profile_key"],
                "mode": r["mode"] or "disabled",
                "enabled": bool(r["enabled"]) if configured else False,
                "paused": bool(r["paused"]) if configured else False,
                "override_profile": bool(r["override_profile"]) if configured else False,
                "fair_price": r["fair_price"],
                "spread": r["spread"],
                "size": r["size"],
                "mm_max_order_size": r["mm_max_order_size"],
                "inventory_cap": r["inventory_cap"],
                "inventory_yes": inv_yes,
                "inventory_no": inv_no,
                "max_loss": r["max_loss"],
                "loss_used": loss_used,
                "remaining_headroom": headroom,
                "replenishment_enabled": bool(r["replenishment_enabled"]) if configured else False,
                "last_refreshed_at": r["last_refreshed_at"],
                "last_status": r["last_status"] or ("unconfigured" if not configured else "idle"),
                "last_reason": r["last_reason"] or "",
            })
        return {
            "enabled": bool(bot_enabled_row and bot_enabled_row["value"] == "1"),
            "balance": int(bot_row["balance"]) if bot_row else 0,
            "markets": items,
        }

    @app.post("/api/admin/v2/liquidity/preview")
    def preview_liquidity(
        body: LiquidityPreviewBody,
        user=Depends(admin_roles("cap:trading_read")),
        con=Depends(conn),
    ):
        _validate_prices(body.fair_price, body.spread)
        if body.market_id is not None:
            market = con.execute("SELECT id FROM markets WHERE id=?", (body.market_id,)).fetchone()
            if not market:
                raise HTTPException(404, "Market not found")
        return engine.preview_liquidity_quotes(
            con,
            market_id=body.market_id,
            fair_price=body.fair_price,
            spread=body.spread,
            size=body.size,
            inventory_cap=body.inventory_cap,
            max_loss=body.max_loss,
            fee=settings.fee_per_contract,
            max_order_size=body.max_order_size,
        )

    @app.post("/api/admin/v2/liquidity/markets/{market_id}")
    def configure_market_liquidity(
        market_id: int,
        body: MarketLiquidityConfigBody,
        request: Request,
        user=Depends(admin_roles("cap:liquidity_write")),
        con=Depends(conn),
    ):
        if settings.mode == "real":
            raise HTTPException(403, "Automated market making is disabled in real-money mode")
        mode = body.mode.strip().lower()
        if mode not in VALID_MODES:
            raise HTTPException(400, f"Mode must be one of: {', '.join(VALID_MODES)}")
        _validate_prices(body.fair_price, body.spread)
        req_id = getattr(request.state, "request_id", None)
        with db.tx(con):
            market = con.execute("SELECT id, status FROM markets WHERE id=?", (market_id,)).fetchone()
            if not market:
                raise HTTPException(404, "Market not found")
            prev = con.execute("SELECT * FROM market_makers WHERE market_id=?", (market_id,)).fetchone()
            maker_id = ensure_maker_user(con)
            liquidity.upsert_market_maker(
                con,
                market_id,
                maker_id,
                fair_price=body.fair_price,
                spread=body.spread,
                size=body.size,
                inventory_cap=body.inventory_cap,
                max_loss=body.max_loss,
                profile_id=body.profile_id,
                mode=mode,
                enabled=int(body.enabled),
                paused=int(body.paused),
                override_profile=int(body.override_profile),
                max_order_size=body.max_order_size,
                replenishment_enabled=int(body.replenishment_enabled),
                updated_by=user["id"],
            )
            liquidity.ensure_maker_bankroll(con, maker_id, db.post)
            engine.refresh_liquidity(con, market_id, settings.fee_per_contract, force=(mode == "manual" and body.enabled and not body.paused))
            after = dict(con.execute("SELECT * FROM market_makers WHERE market_id=?", (market_id,)).fetchone())
            write_audit(
                con, user["id"], "market-liquidity-configured", "market_maker", market_id,
                {"mode": mode, "enabled": body.enabled, "paused": body.paused, "override_profile": body.override_profile},
                reason=body.reason.strip(),
                before=dict(prev) if prev else None,
                after=after,
                request_id=req_id,
            )
        return {"ok": True, "config": after}

    @app.post("/api/admin/v2/liquidity/markets/{market_id}/{action}")
    def market_liquidity_action(
        market_id: int,
        action: str,
        body: MarketActionBody,
        request: Request,
        user=Depends(admin_roles("cap:liquidity_write")),
        con=Depends(conn),
    ):
        if action not in ("pause", "resume", "refresh"):
            raise HTTPException(400, "Action must be pause, resume, or refresh")
        if action in ("resume", "refresh") and settings.mode == "real":
            raise HTTPException(403, "Automated market making is disabled in real-money mode")
        req_id = getattr(request.state, "request_id", None)
        with db.tx(con):
            mm = con.execute("SELECT * FROM market_makers WHERE market_id=?", (market_id,)).fetchone()
            if not mm:
                raise HTTPException(404, "No liquidity config for this market")
            before = dict(mm)
            if action == "pause":
                con.execute(
                    "UPDATE market_makers SET paused=1, updated_at=?, updated_by=? WHERE market_id=?",
                    (time.time(), user["id"], market_id),
                )
                engine.refresh_liquidity(con, market_id, settings.fee_per_contract)
            elif action == "resume":
                con.execute(
                    "UPDATE market_makers SET paused=0, enabled=1, updated_at=?, updated_by=? WHERE market_id=?",
                    (time.time(), user["id"], market_id),
                )
                engine.refresh_liquidity(con, market_id, settings.fee_per_contract, force=True)
            else:
                engine.refresh_liquidity(con, market_id, settings.fee_per_contract, force=True)
            after = dict(con.execute("SELECT * FROM market_makers WHERE market_id=?", (market_id,)).fetchone())
            write_audit(
                con, user["id"], f"market-liquidity-{action}", "market_maker", market_id,
                {"action": action},
                reason=body.reason.strip(), before=before, after=after, request_id=req_id,
            )
        return {"ok": True, "config": after}

    # ------------------------------------------------------------------
    # 5. Risk & Capacity + Per-Market Order Limits
    # ------------------------------------------------------------------
    @app.get("/api/admin/v2/trading/risk")
    def trading_risk_capacity(user=Depends(admin_roles("cap:trading_read")), con=Depends(conn)):
        emergency = con.execute("SELECT value FROM meta WHERE key='trading_emergency_stop'").fetchone()
        bot_row = con.execute("SELECT id, balance FROM users WHERE is_bot=1 LIMIT 1").fetchone()
        lp_balance = int(bot_row["balance"]) if bot_row else 0
        lp_reserved = engine.reserved(con, bot_row["id"], settings.fee_per_contract) if bot_row else 0
        total_user_cash = con.execute(
            "SELECT COALESCE(SUM(balance),0) FROM users WHERE is_bot=0 AND is_admin=0"
        ).fetchone()[0]
        total_collateral = con.execute(
            "SELECT COALESCE(balance,0) FROM system_accounts WHERE name='collateral'"
        ).fetchone()
        lp_total_max_loss = con.execute(
            "SELECT COALESCE(SUM(max_loss),0) FROM market_makers"
        ).fetchone()[0]
        lp_total_loss_used = 0
        if bot_row:
            for r in con.execute("SELECT market_id FROM market_makers WHERE user_id=?", (bot_row["id"],)).fetchall():
                lp_total_loss_used += engine.worst_case_loss(con, bot_row["id"], r["market_id"])
        market_limits = con.execute(
            "SELECT id, title, category, status, max_order_size, halt_reason "
            "FROM markets WHERE max_order_size IS NOT NULL OR halt_reason!='' ORDER BY id DESC LIMIT 100"
        ).fetchall()
        participant_limits = con.execute(
            "SELECT r.*, u.name AS user_name, m.title AS market_title "
            "FROM risk_limits r JOIN users u ON u.id=r.user_id "
            "JOIN markets m ON m.id=r.market_id ORDER BY r.created DESC LIMIT 100"
        ).fetchall()
        return {
            "emergency_stop": bool(emergency and emergency["value"] == "1"),
            "lp_capital_balance": lp_balance,
            "lp_collateral_reserved": int(lp_reserved),
            "lp_total_max_loss": int(lp_total_max_loss),
            "lp_total_loss_used": int(lp_total_loss_used),
            "participant_cash_total": int(total_user_cash),
            "exchange_collateral_pool": int(total_collateral[0]) if total_collateral else 0,
            "market_limits": [dict(r) for r in market_limits],
            "participant_limits": [dict(r) for r in participant_limits],
        }

    @app.post("/api/admin/v2/trading/markets/{market_id}/limits")
    def set_market_trading_limits(
        market_id: int,
        body: MarketTradingLimitsBody,
        request: Request,
        user=Depends(admin_roles("cap:risk_write")),
        con=Depends(conn),
    ):
        req_id = getattr(request.state, "request_id", None)
        with db.tx(con):
            row = con.execute(
                "SELECT id, max_order_size, halt_reason FROM markets WHERE id=?", (market_id,)
            ).fetchone()
            if not row:
                raise HTTPException(404, "Market not found")
            before = dict(row)
            con.execute(
                "UPDATE markets SET max_order_size=?, halt_reason=? WHERE id=?",
                (body.max_order_size, body.halt_reason.strip(), market_id),
            )
            after = dict(con.execute(
                "SELECT id, max_order_size, halt_reason FROM markets WHERE id=?", (market_id,)
            ).fetchone())
            write_audit(
                con, user["id"], "market-trading-limits-updated", "market", market_id,
                {"max_order_size": body.max_order_size, "halt_reason": body.halt_reason.strip()},
                reason=body.reason.strip(), before=before, after=after, request_id=req_id,
            )
        return {"ok": True, "market": after}

    # ------------------------------------------------------------------
    # 6. Trading, Liquidity & Risk Audit History
    # ------------------------------------------------------------------
    @app.get("/api/admin/v2/trading/audit")
    def trading_audit_history(
        limit: int = 50,
        user=Depends(admin_roles("cap:audit_read")),
        con=Depends(conn),
    ):
        limit = max(1, min(200, limit))
        rows = con.execute(
            "SELECT a.id, a.actor_id, u.name AS actor_name, a.action, a.target_type, a.target_id, "
            "a.reason, a.outcome, a.details, a.before_json, a.after_json, a.created "
            "FROM admin_audit a LEFT JOIN users u ON u.id=a.actor_id "
            "WHERE a.action LIKE '%liquidity%' OR a.action LIKE '%order%' "
            "OR a.action LIKE '%risk%' OR a.action LIKE '%emergency%' "
            "OR a.action LIKE '%trading%' "
            "ORDER BY a.id DESC LIMIT ?",
            (limit,),
        ).fetchall()
        items = []
        for r in rows:
            item = dict(r)
            item["before"] = _safe_json_load(r["before_json"])
            item["after"] = _safe_json_load(r["after_json"])
            item["details_parsed"] = _safe_json_load(r["details"])
            items.append(item)
        return {"items": items}
