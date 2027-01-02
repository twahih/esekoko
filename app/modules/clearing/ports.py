"""Ports for clearing, settlement postings, and payment reconciliation."""
from __future__ import annotations

from typing import Any, Protocol


class ClearingRepositoryPort(Protocol):
    def cancel_market_open_orders(self, uow: Any, market_id: int) -> None: ...

    def list_market_positions(self, uow: Any, market_id: int) -> list[dict[str, Any]]: ...

    def post_settlement(
        self,
        uow: Any,
        *,
        market_id: int,
        user_id: int,
        due_amount: int,
        outcome: str,
        event_type: str,
        now: float,
    ) -> None: ...

    def finalize_market_settlement(
        self,
        uow: Any,
        *,
        market_id: int,
        status: str,
        outcome: str,
        evidence: str,
        now: float,
    ) -> None: ...

    def get_pending_payment(self, uow: Any, payment_id: int) -> dict[str, Any] | None: ...

    def mark_payment_status(self, uow: Any, payment_id: int, status: str) -> None: ...

    def post_payment_settlement(
        self, uow: Any, *, user_id: int, amount: int, kind: str, ref: str
    ) -> None: ...
