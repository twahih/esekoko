"""Cross-category liquidity matrix, per-market actions, risk capacity, and audit routes."""
from __future__ import annotations

import time
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request

from .... import db_core as db, engine, liquidity
from ....config import Settings
from ....container import audit_admin as write_audit, get_db, get_settings, require_admin_roles
from ....nba_makers import ensure_maker_user
from .schemas import (
    VALID_MODES,
    LiquidityPreviewBody,
    MarketActionBody,
    MarketLiquidityConfigBody,
    MarketTradingLimitsBody,
    safe_json_load,
    validate_prices,
)

router = APIRouter()


@router.get("/api/admin/v2/liquidity/markets")
def list_liquidity_markets(
    category: str = "",
    status: str = "open",
    search: str = "",
    limit: int = 100,
    user=Depends(require_admin_roles("cap:trading_read")),
    con=Depends(get_db),
    settings: Settings = Depends(get_settings),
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


@router.post("/api/admin/v2/liquidity/preview")
def preview_liquidity(
    body: LiquidityPreviewBody,
    user=Depends(require_admin_roles("cap:trading_read")),
    con=Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    validate_prices(body.fair_price, body.spread)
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


@router.post("/api/admin/v2/liquidity/markets/{market_id}")
def configure_market_liquidity(
    market_id: int,
    body: MarketLiquidityConfigBody,
    request: Request,
    user=Depends(require_admin_roles("cap:liquidity_write")),
    con=Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    if settings.mode == "real":
        raise HTTPException(403, "Automated market making is disabled in real-money mode")
    mode = body.mode.strip().lower()
    if mode not in VALID_MODES:
        raise HTTPException(400, f"Mode must be one of: {', '.join(VALID_MODES)}")
    validate_prices(body.fair_price, body.spread)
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
        engine.refresh_liquidity(
            con,
            market_id,
            settings.fee_per_contract,
            force=(mode == "manual" and body.enabled and not body.paused),
        )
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


@router.post("/api/admin/v2/liquidity/markets/{market_id}/{action}")
def market_liquidity_action(
    market_id: int,
    action: str,
    body: MarketActionBody,
    request: Request,
    user=Depends(require_admin_roles("cap:liquidity_write")),
    con=Depends(get_db),
    settings: Settings = Depends(get_settings),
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


@router.get("/api/admin/v2/trading/risk")
def trading_risk_capacity(
    user=Depends(require_admin_roles("cap:trading_read")),
    con=Depends(get_db),
    settings: Settings = Depends(get_settings),
):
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


@router.post("/api/admin/v2/trading/markets/{market_id}/limits")
def set_market_trading_limits(
    market_id: int,
    body: MarketTradingLimitsBody,
    request: Request,
    user=Depends(require_admin_roles("cap:risk_write")),
    con=Depends(get_db),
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


@router.get("/api/admin/v2/trading/audit")
def trading_audit_history(
    limit: int = 50,
    user=Depends(require_admin_roles("cap:audit_read")),
    con=Depends(get_db),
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
        item["before"] = safe_json_load(r["before_json"])
        item["after"] = safe_json_load(r["after_json"])
        item["details_parsed"] = safe_json_load(r["details"])
        items.append(item)
    return {"items": items}
