"""Trading Operations overview, order inspection/cancel, and trade inspection routes."""
from __future__ import annotations

import time

from fastapi import APIRouter, Depends, HTTPException, Request

from .... import db_core as db, lifecycle
from ....config import Settings
from ....container import audit_admin as write_audit, get_db, get_settings, require_admin_roles
from .schemas import AdminCancelOrderBody

router = APIRouter()


@router.get("/api/admin/v2/trading/overview")
def trading_overview(
    user=Depends(require_admin_roles("cap:trading_read")),
    con=Depends(get_db),
    settings: Settings = Depends(get_settings),
):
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


@router.get("/api/admin/v2/orders/{order_id}")
def admin_order_detail(
    order_id: int,
    user=Depends(require_admin_roles("cap:trading_read")),
    con=Depends(get_db),
    settings: Settings = Depends(get_settings),
):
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


@router.post("/api/admin/v2/orders/{order_id}/cancel")
def admin_cancel_order(
    order_id: int,
    body: AdminCancelOrderBody,
    request: Request,
    user=Depends(require_admin_roles("cap:risk_write")),
    con=Depends(get_db),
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


@router.get("/api/admin/v2/trades/{trade_id}")
def admin_trade_detail(
    trade_id: int,
    user=Depends(require_admin_roles("cap:trading_read")),
    con=Depends(get_db),
):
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
