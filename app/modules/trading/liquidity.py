"""Liquidity quoting, market-maker risk refresh, and order-constraint helpers for the trading module."""
from __future__ import annotations

import time
from typing import Any, Callable

from ...db_core import _table_columns
from ...platform.db import dialect
from ...platform.money import PAYOUT, opposite_side
from .domain.matcher import (
    calculate_sibling_bounds,
    compute_liquidity_quote_plan as _compute_liquidity_quote_plan_domain,
)
from .domain.models import SiblingQuoteSummary, TradingDomainError


def order_constraints(
    con: Any,
    market_id: int,
    side: str,
    price: int,
    user_id: int | None = None,
    *,
    error_cls: type[Exception] = TradingDomainError,
) -> dict[str, Any]:
    if side not in ("yes", "no"):
        raise error_cls("Side must be yes or no")
    clamped_price = max(1, min(99, int(price)))
    market = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
    if not market:
        raise error_cls("Market not found")
    m_keys = set(market.keys())
    max_order_size = (
        int(market["max_order_size"])
        if "max_order_size" in m_keys and market["max_order_size"]
        else None
    )
    mm = con.execute("SELECT * FROM market_makers WHERE market_id=?", (market_id,)).fetchone()
    mm_configured_size = None
    mm_max_order_size = None
    if mm:
        mm_keys = set(mm.keys())
        enabled = int(mm["enabled"]) if "enabled" in mm_keys else 1
        paused = int(mm["paused"]) if "paused" in mm_keys else 0
        if enabled and not paused:
            mm_configured_size = int(mm["size"]) if mm["size"] else None
            mm_max_order_size = (
                int(mm["max_order_size"])
                if "max_order_size" in mm_keys and mm["max_order_size"]
                else None
            )

    contra = opposite_side(side)
    min_contra_bid = PAYOUT - clamped_price
    sql = (
        "SELECT o.remaining, o.price, u.is_bot FROM orders o "
        "JOIN users u ON u.id=o.user_id "
        "WHERE o.market_id=? AND o.side=? AND o.status='open'"
    )
    args: list[Any] = [market_id, contra]
    if user_id is not None:
        sql += " AND o.user_id<>?"
        args.append(user_id)
    rows = con.execute(sql, args).fetchall()

    available_liquidity = 0
    maker_quote_size = 0
    trader_liquidity = 0
    total_book_depth = 0
    best_contra_bid = None
    for row in rows:
        rem = int(row["remaining"])
        bid = int(row["price"])
        total_book_depth += rem
        if best_contra_bid is None or bid > best_contra_bid:
            best_contra_bid = bid
        if bid >= min_contra_bid:
            available_liquidity += rem
            if row["is_bot"]:
                maker_quote_size += rem
            else:
                trader_liquidity += rem

    return {
        "market_id": int(market_id),
        "side": side,
        "price": clamped_price,
        "max_order_size": max_order_size,
        "available_liquidity": available_liquidity,
        "maker_quote_size": maker_quote_size,
        "trader_liquidity": trader_liquidity,
        "mm_configured_size": mm_configured_size,
        "mm_max_order_size": mm_max_order_size,
        "total_book_depth": total_book_depth,
        "best_ask": (PAYOUT - best_contra_bid) if best_contra_bid is not None else None,
    }


def record_mm_status(con: Any, market_id: int, status: str, reason: str = "") -> None:
    cols = _table_columns(con, "market_makers")
    if "last_status" not in cols:
        return
    con.execute(
        "UPDATE market_makers SET last_refreshed_at=?, last_status=?, last_reason=? WHERE market_id=?",
        (time.time(), status, reason[:240], market_id),
    )


def mutually_exclusive_sibling_bounds(con: Any, market_id: int, fee: int) -> dict[str, int] | None:
    cols = _table_columns(con, "markets")
    if "event_id" not in cols:
        return None
    if not dialect.table_exists(con, "events"):
        return None
    row = con.execute(
        "SELECT m.event_id, e.mutually_exclusive "
        "FROM markets m LEFT JOIN events e ON e.id = m.event_id WHERE m.id=?",
        (market_id,),
    ).fetchone()
    if not row or not row["event_id"] or not row["mutually_exclusive"]:
        return None
    siblings = con.execute(
        "SELECT id FROM markets WHERE event_id=? AND status<>'voided' AND id<>? ORDER BY id",
        (row["event_id"], market_id),
    ).fetchall()
    if not siblings:
        return None
    summaries: list[SiblingQuoteSummary] = []
    for sib in siblings:
        sid = sib["id"]
        best_yes = con.execute(
            "SELECT MAX(price) FROM orders WHERE market_id=? AND side='yes' AND status='open'",
            (sid,),
        ).fetchone()[0]
        best_no = con.execute(
            "SELECT MAX(price) FROM orders WHERE market_id=? AND side='no' AND status='open'",
            (sid,),
        ).fetchone()[0]
        summaries.append(SiblingQuoteSummary(best_yes=best_yes, best_no=best_no))
    bounds = calculate_sibling_bounds(summaries, fee)
    return bounds.to_dict() if bounds else None


def preview_liquidity_quotes(
    con: Any,
    *,
    market_id: int | None,
    fair_price: int,
    spread: int,
    size: int,
    inventory_cap: int,
    max_loss: int,
    fee: int,
    max_order_size: int | None = None,
    position_fn: Callable[[Any, int, int], dict[str, Any]],
    worst_case_loss_fn: Callable[[Any, int, int], int],
    compute_plan_fn: Callable[..., dict[str, Any]] | None = None,
) -> dict[str, Any]:
    plan_fn = compute_plan_fn or (lambda **kw: _compute_liquidity_quote_plan_domain(**kw).to_dict())
    bot_row = con.execute("SELECT id, balance FROM users WHERE is_bot=1 LIMIT 1").fetchone()
    pos = {"yes": 0, "no": 0}
    loss_used = 0
    cash_left = int(bot_row["balance"]) if bot_row else 1_000_000_000
    bounds = mutually_exclusive_sibling_bounds(con, market_id, fee) if market_id is not None else None
    if bot_row and market_id is not None:
        bot_id = bot_row["id"]
        pos = position_fn(con, bot_id, market_id)
        loss_used = worst_case_loss_fn(con, bot_id, market_id)
        other_reserved = con.execute(
            "SELECT COALESCE(SUM(remaining * (price + ?)), 0) FROM orders "
            "WHERE user_id=? AND status='open' AND market_id<>?",
            (fee, bot_id, market_id),
        ).fetchone()[0]
        cash_left = max(0, int(bot_row["balance"]) - int(other_reserved))
    plan = plan_fn(
        fair_price=fair_price,
        spread=spread,
        size=size,
        inventory_cap=inventory_cap,
        max_loss=max_loss,
        loss_used=loss_used,
        cash_left=cash_left,
        pos_yes=pos["yes"],
        pos_no=pos["no"],
        fee=fee,
        max_order_size=max_order_size,
        max_yes_bid=bounds["max_yes_bid"] if bounds else None,
        max_no_bid=bounds["max_no_bid"] if bounds else None,
    )
    return {
        **plan,
        "market_id": market_id,
        "loss_used": loss_used,
        "inventory_yes": pos["yes"],
        "inventory_no": pos["no"],
    }


def refresh_liquidity(
    con: Any,
    market_id: int,
    fee: int,
    force: bool = False,
    *,
    position_fn: Callable[[Any, int, int], dict[str, Any]],
    worst_case_loss_fn: Callable[[Any, int, int], int],
    reserved_fn: Callable[[Any, int, int], int],
    place_order_fn: Callable[..., dict[str, Any]],
    market_quote_allowed_fn: Callable[[Any, int], bool],
    compute_plan_fn: Callable[..., dict[str, Any]],
    trade_error_cls: type[Exception] = TradingDomainError,
) -> None:
    meta_row = con.execute("SELECT value FROM meta WHERE key='liquidity_bot_enabled'").fetchone()
    global_enabled = meta_row[0] if meta_row else "0"
    config = con.execute("SELECT * FROM market_makers WHERE market_id=?", (market_id,)).fetchone()
    if not config:
        return
    cfg_keys = set(config.keys())
    bot_id = config["user_id"]
    cfg_enabled = int(config["enabled"]) if "enabled" in cfg_keys else 1
    cfg_paused = int(config["paused"]) if "paused" in cfg_keys else 0
    cfg_mode = (config["mode"] or "automated").strip().lower() if "mode" in cfg_keys else "automated"
    replenish = int(config["replenishment_enabled"]) if "replenishment_enabled" in cfg_keys else 1
    max_order_sz = int(config["max_order_size"]) if ("max_order_size" in cfg_keys and config["max_order_size"]) else None

    def _cancel_mm() -> None:
        con.execute(
            "UPDATE orders SET status='cancelled' WHERE user_id=? AND market_id=? AND status='open'",
            (bot_id, market_id),
        )

    if global_enabled != "1":
        _cancel_mm()
        record_mm_status(con, market_id, "disabled", "Exchange liquidity desk is switched off")
        return
    if not cfg_enabled or cfg_mode == "disabled":
        _cancel_mm()
        record_mm_status(con, market_id, "disabled", "Market quoting is disabled")
        return
    if cfg_paused:
        _cancel_mm()
        record_mm_status(con, market_id, "paused", "Market quoting is paused by an operator")
        return
    if cfg_mode == "manual" and not force:
        record_mm_status(con, market_id, "manual_only", "Manual quoting mode — automatic refresh skipped")
        return
    if not replenish and not force:
        record_mm_status(con, market_id, "manual_only", "Auto-replenishment disabled for this market")
        return

    if "profile_id" in cfg_keys and config["profile_id"] is not None:
        if dialect.table_exists(con, "liquidity_profiles"):
            prof = con.execute(
                "SELECT status, name FROM liquidity_profiles WHERE id=?",
                (config["profile_id"],),
            ).fetchone()
            if prof and prof["status"] in ("paused", "disabled") and not (
                "override_profile" in cfg_keys and config["override_profile"]
            ):
                _cancel_mm()
                record_mm_status(
                    con,
                    market_id,
                    prof["status"],
                    f"Assigned profile '{prof['name']}' is {prof['status']}",
                )
                return

    market = con.execute("SELECT status, closes_at FROM markets WHERE id=?", (market_id,)).fetchone()
    if not market or market["status"] != "open" or market["closes_at"] <= time.time():
        _cancel_mm()
        record_mm_status(con, market_id, "market_closed", "Market is not open for trading")
        return
    if not market_quote_allowed_fn(con, market_id):
        _cancel_mm()
        record_mm_status(con, market_id, "blocked_live", "Game feed stale, halted, or in final live lock")
        return

    _cancel_mm()
    inventory = position_fn(con, bot_id, market_id)
    loss_used = worst_case_loss_fn(con, bot_id, market_id)
    cash_left = con.execute("SELECT balance FROM users WHERE id=?", (bot_id,)).fetchone()[0] - reserved_fn(con, bot_id, fee)
    bounds = mutually_exclusive_sibling_bounds(con, market_id, fee)
    try:
        plan = compute_plan_fn(
            fair_price=config["fair_price"],
            spread=config["spread"],
            size=config["size"],
            inventory_cap=config["inventory_cap"],
            max_loss=config["max_loss"],
            loss_used=loss_used,
            cash_left=cash_left,
            pos_yes=inventory["yes"],
            pos_no=inventory["no"],
            fee=fee,
            max_order_size=max_order_sz,
            max_yes_bid=bounds["max_yes_bid"] if bounds else None,
            max_no_bid=bounds["max_no_bid"] if bounds else None,
        )
    except trade_error_cls:
        record_mm_status(con, market_id, "invalid_prices", "Configured prices do not leave a positive spread")
        raise

    quoted_sides = 0
    for side, price, planned_qty in (
        ("yes", plan["yes_bid"], plan["yes_qty"]),
        ("no", plan["no_bid"], plan["no_qty"]),
    ):
        if planned_qty <= 0:
            continue
        place_order_fn(con, bot_id, market_id, side, price, planned_qty, fee)
        quoted_sides += 1

    if quoted_sides == 2:
        record_mm_status(
            con,
            market_id,
            "active",
            f"Quoting both sides ({plan['yes_bid']}/{plan['no_bid']} RWF, {plan['yes_qty']}/{plan['no_qty']} contracts)",
        )
    elif quoted_sides == 1:
        record_mm_status(con, market_id, "partial", plan["warning"] or "; ".join(plan["skip_reasons"]) or "One side quoted")
    else:
        reason = plan["warning"] or "; ".join(plan["skip_reasons"]) or "No quotes placed"
        status_key = (
            "loss_limit_exhausted" if "loss limit" in reason.lower()
            else "inventory_cap_reached" if "inventory cap" in reason.lower()
            else "insufficient_collateral" if "collateral" in reason.lower()
            else "idle"
        )
        record_mm_status(con, market_id, status_key, reason)
