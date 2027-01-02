"""Trading, quoting, cashout, combo order, and dispute-filing routes."""
from __future__ import annotations

import time
from typing import Any

from fastapi import APIRouter, Depends, HTTPException

from .. import db_core as db, engine, lifecycle
from ..config import Settings
from ..container import get_current_user, get_db, get_settings
from ..market_views import (
    enforce_position_limit,
    evaluate_price_alerts,
    has_traded,
    market_scope,
    may_play,
)
from ..schemas import Cashout, ComboRequest, Dispute, Order, QuickBet, Quote

router = APIRouter()


def validate_supported_trade_features(body: Any, *, allow_gtc: bool = True) -> tuple[str, bool, str]:
    ctype = (getattr(body, "contract_type", None) or "moneyline").strip().lower()
    if ctype not in engine.SUPPORTED_CONTRACT_TYPES:
        raise HTTPException(400, f"Unsupported contract type '{ctype}'")
    post_only = bool(getattr(body, "post_only", False))
    raw_tif = (
        getattr(body, "time_in_force", None) or getattr(body, "tif", None) or "gtc"
    ).strip().lower()
    allowed_tifs = ("gtc", "ioc", "fok")
    if raw_tif not in allowed_tifs:
        raise HTTPException(400, "Time in force must be gtc, ioc, or fok")
    if post_only and raw_tif != "gtc":
        raise HTTPException(400, "Post-only orders must use good-til-cancelled (gtc)")
    return raw_tif, post_only, ctype


@router.get("/api/markets/{market_id}/constraints")
def market_order_constraints(
    market_id: int,
    side: str = "yes",
    price: int = 50,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    return engine.order_constraints(con, market_id, side, price, user_id=user["id"])


@router.post("/api/quote")
def quote(
    body: Quote,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    validate_supported_trade_features(body)
    may_play(user, con, body.market_id, settings=settings)
    result = engine.quote_buy(
        con,
        body.market_id,
        body.side,
        body.amount,
        body.max_price,
        settings.fee_per_contract,
        user["id"],
    )
    constraints = engine.order_constraints(
        con, body.market_id, body.side, body.max_price, user_id=user["id"]
    )
    enforce_position_limit(con, user["id"], body.market_id, result["contracts"], side=body.side)
    return {
        **result,
        "max_order_size": constraints["max_order_size"],
        "available_liquidity": constraints["available_liquidity"],
        "maker_quote_size": constraints["maker_quote_size"],
        "trader_liquidity": constraints["trader_liquidity"],
        "mm_configured_size": constraints["mm_configured_size"],
    }


@router.post("/api/quote/cashout")
def cashout_quote(
    body: Cashout,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    may_play(user, con, body.market_id, settings=settings)
    return engine.quote_cashout(
        con,
        user["id"],
        body.market_id,
        body.side,
        body.qty,
        settings.fee_per_contract,
    )


@router.post("/api/orders")
def order(
    body: Order,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    tif, post_only, _ = validate_supported_trade_features(body)
    fee = settings.fee_per_contract
    legs = getattr(body, "legs", None)
    if legs:
        with db.tx(con):
            lifecycle.process_due(con, settings.dispute_window_seconds)
            fresh = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
            for leg in legs:
                mid = int(leg["market_id"])
                may_play(fresh, con, mid, settings=settings)
                enforce_position_limit(con, user["id"], mid, int(leg["qty"]), side=str(leg["side"]))
            result = engine.place_combo(con, user["id"], legs, fee)
            for leg in legs:
                mid = int(leg["market_id"])
                engine.refresh_liquidity(con, mid, fee)
                evaluate_price_alerts(con, market_id=mid)
            return result
    with db.tx(con):
        lifecycle.process_due(con, settings.dispute_window_seconds)
        fresh = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
        may_play(fresh, con, body.market_id, settings=settings)
        enforce_position_limit(con, user["id"], body.market_id, body.qty, side=body.side)
        result = engine.place_order(
            con,
            user["id"],
            body.market_id,
            body.side,
            body.price,
            body.qty,
            fee,
            tif,
            post_only=post_only,
        )
        engine.refresh_liquidity(con, body.market_id, fee)
        if result.get("filled"):
            evaluate_price_alerts(con, market_id=body.market_id)
        return result


@router.post("/api/quick-bets")
def quick_bet(
    body: QuickBet,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    raw_tif, post_only, _ = validate_supported_trade_features(body, allow_gtc=False)
    exec_tif = "fok" if raw_tif == "fok" else "ioc"
    fee_per_contract = settings.fee_per_contract
    with db.tx(con):
        lifecycle.process_due(con, settings.dispute_window_seconds)
        fresh = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
        may_play(fresh, con, body.market_id, settings=settings)
        quote_res = engine.quote_buy(
            con,
            body.market_id,
            body.side,
            body.amount,
            body.max_price,
            fee_per_contract,
            user["id"],
        )
        constraints = engine.order_constraints(
            con, body.market_id, body.side, body.max_price, user_id=user["id"]
        )
        if not quote_res["contracts"]:
            raise engine.TradeError("No contracts are available at or below your maximum price")
        enforce_position_limit(
            con, user["id"], body.market_id, quote_res["contracts"], side=body.side
        )
        result = engine.place_order(
            con,
            user["id"],
            body.market_id,
            body.side,
            body.max_price,
            quote_res["contracts"],
            fee_per_contract,
            exec_tif,
            post_only=post_only,
        )
        engine.refresh_liquidity(con, body.market_id, fee_per_contract)
        if result.get("filled"):
            evaluate_price_alerts(con, market_id=body.market_id)
        filled = result["filled"]
        cost = sum(fill["qty"] * fill["price"] for fill in result["fills"])
        fee = filled * fee_per_contract
        payout = filled * engine.PAYOUT
        return {
            **result,
            "contracts": filled,
            "average_price": round(cost / filled, 2) if filled else None,
            "cost": cost + fee,
            "fee": fee,
            "payout": payout,
            "profit": payout - cost - fee,
            "max_order_size": constraints["max_order_size"],
            "available_liquidity": constraints["available_liquidity"],
            "maker_quote_size": constraints["maker_quote_size"],
        }


@router.post("/api/combos")
@router.post("/api/combo")
@router.post("/api/sports/nba/orders")
def create_combo_order(
    body: ComboRequest,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    raw_legs = [leg.model_dump() for leg in body.legs]
    fee = settings.fee_per_contract
    with db.tx(con):
        lifecycle.process_due(con, settings.dispute_window_seconds)
        fresh = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
        for leg in raw_legs:
            mid = int(leg["market_id"])
            may_play(fresh, con, mid, settings=settings)
            enforce_position_limit(con, user["id"], mid, int(leg["qty"]), side=leg["side"])
        result = engine.place_combo(con, user["id"], raw_legs, fee)
        for leg in raw_legs:
            mid = int(leg["market_id"])
            engine.refresh_liquidity(con, mid, fee)
            evaluate_price_alerts(con, market_id=mid)
        return result


@router.post("/api/sports/nba/combo/quote")
def quote_combo_order(
    body: ComboRequest,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    legs_out = []
    total_cost = 0
    total_fee = 0
    for leg in body.legs:
        may_play(user, con, leg.market_id, settings=settings)
        est_cost = leg.price * leg.qty
        est_fee = leg.qty * settings.fee_per_contract
        total_cost += est_cost
        total_fee += est_fee
        legs_out.append(
            {
                "market_id": leg.market_id,
                "side": leg.side,
                "price": leg.price,
                "qty": leg.qty,
                "contract_type": leg.contract_type,
                "estimated_cost": est_cost,
                "fee": est_fee,
            }
        )
    return {
        "leg_count": len(legs_out),
        "total_cost": total_cost,
        "total_fee": total_fee,
        "max_payout": sum(leg_item["qty"] * engine.PAYOUT for leg_item in legs_out),
        "legs": legs_out,
    }


@router.get("/api/combos")
def list_combos(
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    rows = con.execute(
        "SELECT * FROM combos WHERE user_id=? ORDER BY id DESC LIMIT 50",
        (user["id"],),
    ).fetchall()
    out = []
    for row in rows:
        legs = [
            dict(leg)
            for leg in con.execute(
                "SELECT * FROM combo_legs WHERE combo_id=? ORDER BY id",
                (row["id"],),
            ).fetchall()
        ]
        out.append({**dict(row), "legs": legs})
    return out


@router.post("/api/positions/cashout")
def cashout(
    body: Cashout,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    fee = settings.fee_per_contract
    with db.tx(con):
        lifecycle.process_due(con, settings.dispute_window_seconds)
        fresh = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
        may_play(fresh, con, body.market_id, settings=settings)
        engine.quote_cashout(con, user["id"], body.market_id, body.side, body.qty, fee)
        result = engine.place_order(
            con,
            user["id"],
            body.market_id,
            engine.other(body.side),
            99,
            body.qty,
            fee,
            "ioc",
        )
        filled = result["filled"]
        received = sum(
            fill["qty"] * (engine.PAYOUT - fill["price"] - fee) for fill in result["fills"]
        )
        engine.refresh_liquidity(con, body.market_id, fee)
        return {
            **result,
            "side": body.side,
            "contracts": filled,
            "receive": received,
            "unfilled": body.qty - filled,
        }


@router.delete("/api/orders/{order_id}")
def cancel(
    order_id: int,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
):
    with db.tx(con):
        engine.cancel_order(con, user["id"], order_id)
    return {"ok": True}


@router.post("/api/markets/{market_id}/disputes")
def file_dispute(
    market_id: int,
    body: Dispute,
    user: Any = Depends(get_current_user),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    with db.tx(con):
        lifecycle.process_due(con, settings.dispute_window_seconds)
        market, event, market_ids = market_scope(con, market_id)
        if market["status"] not in ("determined", "disputed"):
            raise HTTPException(409, "There is no determination open for dispute")
        determination = con.execute(
            "SELECT * FROM determinations WHERE market_id=? AND status IN ('approved','disputed') "
            "ORDER BY id DESC LIMIT 1",
            (market_id,),
        ).fetchone()
        if not determination or determination["dispute_until"] <= time.time():
            raise HTTPException(409, "The dispute window has closed")
        traded = has_traded(
            con,
            user["id"],
            market_ids if event and event["mutually_exclusive"] else [market_id],
        )
        if not traded:
            raise HTTPException(403, "Only users who traded this market/event can dispute")
        if con.execute(
            "SELECT 1 FROM disputes WHERE market_id=? AND user_id=? LIMIT 1",
            (market_id, user["id"]),
        ).fetchone():
            raise HTTPException(409, "You have already disputed this market")
        dispute_id = con.execute(
            "INSERT INTO disputes (market_id,determination_id,user_id,reason,created) "
            "VALUES (?,?,?,?,?)",
            (market_id, determination["id"], user["id"], body.reason.strip(), time.time()),
        ).lastrowid
        con.execute("UPDATE determinations SET status='disputed' WHERE id=?", (determination["id"],))
        if market["status"] == "determined":
            lifecycle.transition(
                con,
                market_id,
                "determined",
                "disputed",
                "determination-disputed",
                user["id"],
                {"dispute_id": dispute_id},
            )
        else:
            lifecycle.audit(
                con,
                market_id,
                "additional-dispute-filed",
                "disputed",
                "disputed",
                user["id"],
                {"dispute_id": dispute_id},
            )
    return {"id": dispute_id, "status": "disputed"}
