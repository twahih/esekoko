"""Ports (Protocol contracts) for the trading bounded context."""
from __future__ import annotations

from typing import Any, Protocol

from .domain.models import BookLevel, NettingResult, PositionSnapshot, RestingOrderSnapshot


class ClearingTxPort(Protocol):
    """Contract crossing from trading into clearing inside the same UnitOfWork transaction."""

    def apply_fill(
        self,
        uow: Any,
        *,
        user_id: int,
        market_id: int,
        side: str,
        price: int,
        qty: int,
        fee: int,
        ref: str,
        netting: NettingResult,
        now: float,
    ) -> None: ...


class TradingRepositoryPort(Protocol):
    """Persistence contract required by trading application handlers."""

    def get_market(self, uow: Any, market_id: int) -> dict[str, Any] | None: ...

    def market_quote_allowed(self, uow: Any, market_id: int, now: float) -> bool: ...

    def is_bot_user(self, uow: Any, user_id: int) -> bool: ...

    def count_open_orders(self, uow: Any, user_id: int) -> int: ...

    def count_crossing_orders(
        self, uow: Any, *, market_id: int, side: str, user_id: int, min_price: int
    ) -> int: ...

    def cancel_self_crossing(
        self, uow: Any, *, user_id: int, market_id: int, side: str, min_price: int
    ) -> None: ...

    def create_order(
        self,
        uow: Any,
        *,
        user_id: int,
        market_id: int,
        side: str,
        price: int,
        qty: int,
        tif: str,
        post_only: bool,
        now: float,
    ) -> int: ...

    def get_user_balance(self, uow: Any, user_id: int) -> int: ...

    def list_open_orders_for_reserve(self, uow: Any, user_id: int) -> list[RestingOrderSnapshot]: ...

    def get_positions_map(self, uow: Any, user_id: int) -> dict[int, PositionSnapshot]: ...

    def get_position(self, uow: Any, user_id: int, market_id: int) -> PositionSnapshot: ...

    def list_matching_makers(
        self, uow: Any, *, market_id: int, side: str, min_price: int
    ) -> list[dict[str, Any]]: ...

    def update_order_fill(self, uow: Any, order_id: int, remaining: int, status: str) -> None: ...

    def insert_trade(
        self,
        uow: Any,
        *,
        market_id: int,
        yes_price: int,
        qty: int,
        taker_order_id: int,
        maker_order_id: int,
        now: float,
    ) -> int: ...

    def emit_fill_events(
        self,
        uow: Any,
        *,
        trade_id: int,
        market_id: int,
        taker_user_id: int,
        maker_user_id: int,
        qty: int,
        price: int,
        side: str,
        now: float,
    ) -> None: ...

    def enforce_market_maker_risk(
        self, uow: Any, *, user_id: int, market_id: int, fee: int, include_resting: bool
    ) -> None: ...

    def cancel_order(self, uow: Any, *, user_id: int, order_id: int) -> bool: ...

    def list_contra_bids(
        self, uow: Any, *, market_id: int, contra_side: str, exclude_user_id: int | None
    ) -> list[BookLevel]: ...

    def list_same_side_bids(
        self, uow: Any, *, market_id: int, side: str, exclude_user_id: int
    ) -> list[BookLevel]: ...

    def begin_combo_savepoint(self, uow: Any) -> None: ...

    def release_combo_savepoint(self, uow: Any) -> None: ...

    def rollback_combo_savepoint(self, uow: Any) -> None: ...

    def insert_combo(
        self,
        uow: Any,
        *,
        user_id: int,
        leg_count: int,
        total_cost: int,
        total_fee: int,
        now: float,
    ) -> int: ...

    def insert_combo_leg(
        self,
        uow: Any,
        *,
        combo_id: int,
        order_id: int,
        market_id: int,
        side: str,
        price: int,
        qty: int,
        filled: int,
        contract_type: str,
    ) -> None: ...
