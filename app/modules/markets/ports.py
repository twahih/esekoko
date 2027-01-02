"""Ports for the markets lifecycle bounded context."""
from __future__ import annotations

from typing import Any, Protocol

from .domain import MarketEntity


class MarketRepositoryPort(Protocol):
    def get_market_entity(self, uow: Any, market_id: int) -> MarketEntity | None: ...

    def get_market_row(self, uow: Any, market_id: int) -> dict[str, Any] | None: ...

    def save_transition(
        self,
        uow: Any,
        *,
        market_id: int,
        from_status: str,
        to_status: str,
        action: str,
        actor_id: int | None,
        details: dict[str, Any] | None,
        now: float,
    ) -> None: ...

    def append_audit(
        self,
        uow: Any,
        *,
        market_id: int,
        action: str,
        from_status: str,
        to_status: str,
        actor_id: int | None,
        details: dict[str, Any] | None,
        now: float,
    ) -> None: ...

    def cancel_market_orders(self, uow: Any, market_id: int) -> None: ...

    def count_open_disputes(self, uow: Any, determination_id: int) -> int: ...

    def list_exclusive_siblings_for_settlement(
        self, uow: Any, *, market_id: int, event_id: int | None, outcome: str, void_scope: str
    ) -> list[dict[str, Any]]: ...

    def mark_determination_settled(self, uow: Any, determination_id: int) -> None: ...

    def list_scheduled_due(self, uow: Any, now: float) -> list[dict[str, Any]]: ...

    def list_closing_due(self, uow: Any, now: float) -> list[dict[str, Any]]: ...

    def is_market_game_halted(self, uow: Any, market_id: int) -> bool: ...

    def list_void_due(self, uow: Any, now: float) -> list[dict[str, Any]]: ...

    def mark_void_due(self, uow: Any, market_id: int) -> None: ...

    def list_due_determinations(self, uow: Any, now: float) -> list[dict[str, Any]]: ...

    def has_dispute_freeze_audit(self, uow: Any, market_id: int, determination_id: int) -> bool: ...
