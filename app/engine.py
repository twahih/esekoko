"""Backwards-compatible trading facade delegating to `app.modules.trading` & `app.modules.clearing`.

A contract pays 100 RWF if its side (YES or NO) wins. Every order is a BUY of
YES or of NO. Two orders match when their prices add up to at least 100: the
pair is fully funded, so the exchange never takes the other side. Selling YES
is buying NO; holding one of each is netted at once and pays back 100 RWF.

Every function here must be called inside `db.tx`.
"""
from __future__ import annotations

import time
from typing import Any

from .db_core import (  # noqa: F401 - compatibility re-exports
    _TABLE_COLS_CACHE,
    _TABLE_COLS_LOCK,
    _table_columns,
    clear_table_columns_cache,
    post,
)
from .modules.clearing.application import SettleMarketPositionsHandler
from .modules.clearing.infrastructure import SqlClearingRepository
from .modules.trading.application import (
    CancelOrderCommand,
    PlaceComboCommand,
    PlaceOrderCommand,
    QuoteCashoutQuery,
    QuoteOrderQuery,
)
from .modules.trading.domain.matcher import (
    calculate_netted_position,
    calculate_reserved_cash,
    calculate_sibling_bounds,
    compute_liquidity_quote_plan as _compute_liquidity_quote_plan_domain,
    nba_game_is_halted as _nba_game_is_halted_domain,
    nba_game_window_allows_quote as _nba_game_window_allows_quote_domain,
)
from .modules.trading.domain.models import (
    MAX_BOT_OPEN_ORDERS,
    MAX_OPEN_ORDERS,
    MAX_QTY,
    SUPPORTED_CONTRACT_TYPES,
    PositionSnapshot,
    SiblingQuoteSummary,
    TradingDomainError,
)
from .modules.trading import liquidity as _liquidity
from .modules.trading.infrastructure import SqlClearingTxAdapter, SqlTradingRepository
from .platform.money import PAYOUT, opposite_side

__all__ = [
    "MAX_BOT_OPEN_ORDERS",
    "MAX_OPEN_ORDERS",
    "MAX_QTY",
    "PAYOUT",
    "SUPPORTED_CONTRACT_TYPES",
    "TradeError",
    "_TABLE_COLS_CACHE",
    "_TABLE_COLS_LOCK",
    "_record_mm_status",
    "_settle_market",
    "_table_columns",
    "_take",
    "book",
    "cancel_all",
    "cancel_order",
    "clear_table_columns_cache",
    "compute_liquidity_quote_plan",
    "liquidity_risk_reserved",
    "market_quote_allowed",
    "mutually_exclusive_sibling_bounds",
    "nba_game_halted",
    "nba_game_quote_allowed",
    "order_constraints",
    "other",
    "place_combo",
    "place_order",
    "position",
    "post",
    "preview_liquidity_quotes",
    "quote_buy",
    "quote_cashout",
    "refresh_liquidity",
    "reserved",
    "resolve",
    "worst_case_loss",
]

_TRADING_REPO = SqlTradingRepository()
_CLEARING_TX = SqlClearingTxAdapter()
_CLEARING_REPO = SqlClearingRepository()
_SETTLEMENT_HANDLER = SettleMarketPositionsHandler(_CLEARING_REPO)
_PLACE_ORDER_CMD = PlaceOrderCommand(_TRADING_REPO, _CLEARING_TX)
_PLACE_COMBO_CMD = PlaceComboCommand(_TRADING_REPO, _CLEARING_TX)
_CANCEL_ORDER_CMD = CancelOrderCommand(_TRADING_REPO)
_QUOTE_BUY_QUERY = QuoteOrderQuery(_TRADING_REPO)
_QUOTE_CASHOUT_QUERY = QuoteCashoutQuery(_TRADING_REPO)


class TradeError(TradingDomainError):
    """Backwards-compatible trading error inheriting from DomainError."""


class _BorrowedTxUoW:
    """Thin UnitOfWork wrapper when the caller already opened `db.tx(con)`."""

    def __init__(self, con: Any) -> None:
        self.con = con
        self.committed = False

    def __enter__(self) -> "_BorrowedTxUoW":
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        return None

    def commit(self) -> None:
        return None

    def rollback(self) -> None:
        return None


def _translate_trade_error(fn: Any, *args: Any, **kwargs: Any) -> Any:
    try:
        return fn(*args, **kwargs)
    except TradingDomainError as exc:
        if isinstance(exc, TradeError):
            raise
        raise TradeError(str(exc)) from exc


def nba_game_halted(status: str | None, status_text: str | None = None) -> bool:
    return _nba_game_is_halted_domain(status, status_text)


def nba_game_quote_allowed(con: Any, market_id: int, now: float | None = None) -> bool:
    ts = time.time() if now is None else float(now)
    game = con.execute(
        "SELECT g.status,g.status_text,g.live_minute,g.last_updated,g.start_time "
        "FROM market_links ml JOIN games g ON g.id=ml.entity_id "
        "WHERE ml.market_id=? AND ml.entity_type='game' LIMIT 1",
        (market_id,),
    ).fetchone()
    if not game:
        return True
    return _nba_game_window_allows_quote_domain(
        status=game["status"],
        status_text=game["status_text"],
        live_minute=game["live_minute"],
        last_updated=game["last_updated"],
        start_time=game["start_time"],
        now=ts,
    )


def other(side: str) -> str:
    return opposite_side(side)


def position(con: Any, user_id: int, market_id: int) -> dict[str, Any]:
    snap = _TRADING_REPO.get_position(_BorrowedTxUoW(con), user_id, market_id)
    return {
        "yes": snap.yes,
        "no": snap.no,
        "yes_cost_total": snap.yes_cost_total,
        "no_cost_total": snap.no_cost_total,
    }


def reserved(con: Any, user_id: int, fee: int) -> int:
    uow = _BorrowedTxUoW(con)
    return calculate_reserved_cash(
        _TRADING_REPO.list_open_orders_for_reserve(uow, user_id),
        _TRADING_REPO.get_positions_map(uow, user_id),
        fee,
    )


def _take(con: Any, user_id: int, market_id: int, side: str, price: int, qty: int, fee: int, ref: str) -> None:
    uow = _BorrowedTxUoW(con)
    pos: PositionSnapshot = _TRADING_REPO.get_position(uow, user_id, market_id)
    netting = calculate_netted_position(pos, side, price, qty, fee)
    _CLEARING_TX.apply_fill(
        uow,
        user_id=user_id,
        market_id=market_id,
        side=side,
        price=price,
        qty=qty,
        fee=fee,
        ref=ref,
        netting=netting,
        now=time.time(),
    )
    _translate_trade_error(
        _TRADING_REPO.enforce_market_maker_risk,
        uow,
        user_id=user_id,
        market_id=market_id,
        fee=fee,
        include_resting=False,
    )


def place_order(
    con: Any,
    user_id: int,
    market_id: int,
    side: str,
    price: int,
    qty: int,
    fee: int,
    time_in_force: str = "gtc",
    post_only: bool = False,
) -> dict[str, Any]:
    return _translate_trade_error(
        _PLACE_ORDER_CMD.execute_in_uow,
        _BorrowedTxUoW(con),
        user_id=user_id,
        market_id=market_id,
        side=side,
        price=price,
        qty=qty,
        fee=fee,
        time_in_force=time_in_force,
        post_only=post_only,
    )


def place_combo(con: Any, user_id: int, legs: list[dict[str, Any]], fee: int) -> dict[str, Any]:
    return _translate_trade_error(
        _PLACE_COMBO_CMD.execute_in_uow,
        _BorrowedTxUoW(con),
        user_id=user_id,
        legs=legs,
        fee=fee,
    )


def cancel_order(con: Any, user_id: int, order_id: int) -> None:
    _translate_trade_error(
        _CANCEL_ORDER_CMD.execute_in_uow,
        _BorrowedTxUoW(con),
        user_id=user_id,
        order_id=order_id,
    )


def cancel_all(con: Any, user_id: int) -> None:
    con.execute("UPDATE orders SET status='cancelled' WHERE user_id=? AND status='open'", (user_id,))


def _settle_market(con: Any, market_id: int, outcome: str, evidence: str) -> None:
    _SETTLEMENT_HANDLER.execute_in_uow(
        _BorrowedTxUoW(con),
        market_id=market_id,
        outcome=outcome,
        evidence=evidence,
    )


def resolve(con: Any, market_id: int, outcome: str, evidence: str) -> None:
    """Settle once. 'void' pays 50 RWF to every contract on either side."""
    if outcome not in ("yes", "no", "void"):
        raise TradeError("Outcome must be yes, no or void")
    if not evidence.strip():
        raise TradeError("Record the source that settles this market")
    market = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
    if not market or market["status"] != "open":
        raise TradeError("Market is missing or already settled")
    event = (
        con.execute("SELECT mutually_exclusive FROM events WHERE id=?", (market["event_id"],)).fetchone()
        if market["event_id"] is not None
        else None
    )
    if outcome == "yes" and event and event["mutually_exclusive"]:
        settled = con.execute(
            "SELECT 1 FROM markets WHERE event_id=? AND id<>? AND status='settled' "
            "AND outcome='yes' LIMIT 1",
            (market["event_id"], market_id),
        ).fetchone()
        if settled:
            raise TradeError("Another market in this event has already been settled")
        siblings = con.execute(
            "SELECT id FROM markets WHERE event_id=? AND id<>? AND status='open'",
            (market["event_id"], market_id),
        ).fetchall()
    else:
        siblings = []

    _settle_market(con, market_id, outcome, evidence.strip())
    for sibling in siblings:
        _settle_market(con, sibling["id"], "no", evidence.strip())


def book(con: Any, market_id: int, limit: int = 8) -> dict[str, list[list[int]]]:
    cap = max(1, min(99, int(limit or 8)))
    return {
        side: [
            [r[0], r[1]]
            for r in con.execute(
                "SELECT price, SUM(remaining) FROM orders WHERE market_id=? AND side=? AND status='open' "
                "GROUP BY price ORDER BY price DESC LIMIT ?",
                (market_id, side, cap),
            )
        ]
        for side in ("yes", "no")
    }


def quote_buy(
    con: Any,
    market_id: int,
    side: str,
    amount: int,
    max_price: int,
    fee: int,
    user_id: int | None = None,
) -> dict[str, Any]:
    return _translate_trade_error(
        _QUOTE_BUY_QUERY.execute,
        _BorrowedTxUoW(con),
        market_id=market_id,
        side=side,
        amount=amount,
        max_price=max_price,
        fee=fee,
        user_id=user_id,
    )


def order_constraints(con: Any, market_id: int, side: str, price: int, user_id: int | None = None) -> dict[str, Any]:
    return _liquidity.order_constraints(
        con, market_id, side, price, user_id=user_id, error_cls=TradeError
    )


def quote_cashout(con: Any, user_id: int, market_id: int, side: str, qty: int, fee: int) -> dict[str, Any]:
    return _translate_trade_error(
        _QUOTE_CASHOUT_QUERY.execute,
        _BorrowedTxUoW(con),
        user_id=user_id,
        market_id=market_id,
        side=side,
        qty=qty,
        fee=fee,
    )


def worst_case_loss(con: Any, user_id: int, market_id: int) -> int:
    return _TRADING_REPO.worst_case_loss(_BorrowedTxUoW(con), user_id, market_id)


def liquidity_risk_reserved(con: Any, user_id: int, market_id: int, fee: int) -> int:
    return _TRADING_REPO.liquidity_risk_reserved(_BorrowedTxUoW(con), user_id, market_id, fee)


def market_quote_allowed(con: Any, market_id: int) -> bool:
    return nba_game_quote_allowed(con, market_id)


def _record_mm_status(con: Any, market_id: int, status: str, reason: str = "") -> None:
    _liquidity.record_mm_status(con, market_id, status, reason)


def mutually_exclusive_sibling_bounds(con: Any, market_id: int, fee: int) -> dict[str, int] | None:
    return _liquidity.mutually_exclusive_sibling_bounds(con, market_id, fee)


def compute_liquidity_quote_plan(**kwargs: Any) -> dict[str, Any]:
    return _translate_trade_error(_compute_liquidity_quote_plan_domain, **kwargs).to_dict()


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
) -> dict[str, Any]:
    return _liquidity.preview_liquidity_quotes(
        con,
        market_id=market_id,
        fair_price=fair_price,
        spread=spread,
        size=size,
        inventory_cap=inventory_cap,
        max_loss=max_loss,
        fee=fee,
        max_order_size=max_order_size,
        position_fn=position,
        worst_case_loss_fn=worst_case_loss,
        compute_plan_fn=compute_liquidity_quote_plan,
    )


def refresh_liquidity(con: Any, market_id: int, fee: int, force: bool = False) -> None:
    _liquidity.refresh_liquidity(
        con,
        market_id,
        fee,
        force=force,
        position_fn=position,
        worst_case_loss_fn=worst_case_loss,
        reserved_fn=reserved,
        place_order_fn=place_order,
        market_quote_allowed_fn=market_quote_allowed,
        compute_plan_fn=compute_liquidity_quote_plan,
        trade_error_cls=TradeError,
    )
