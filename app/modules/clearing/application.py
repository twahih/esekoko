"""Application handlers for market settlement clearing and payment reconciliation."""
from __future__ import annotations

from typing import Any

from ...platform.clock import Clock, SystemClock
from .domain import build_settlement_allocation, validate_settlement_outcome
from .ports import ClearingRepositoryPort


class SettleMarketPositionsHandler:
    """Cancels open orders, pays winning/voided contracts, deletes positions, and emits outbox events."""

    def __init__(self, repo: ClearingRepositoryPort, clock: Clock | None = None) -> None:
        self.repo = repo
        self.clock = clock or SystemClock()

    def execute_in_uow(
        self, uow: Any, *, market_id: int, outcome: str, evidence: str
    ) -> dict[str, Any]:
        norm_outcome = validate_settlement_outcome(outcome, evidence)
        now = self.clock.now()
        self.repo.cancel_market_open_orders(uow, market_id)
        positions = self.repo.list_market_positions(uow, market_id)
        total_paid = 0
        for pos in positions:
            alloc = build_settlement_allocation(
                user_id=int(pos["user_id"]),
                yes_qty=int(pos["yes"]),
                no_qty=int(pos["no"]),
                outcome=norm_outcome,
            )
            self.repo.post_settlement(
                uow,
                market_id=market_id,
                user_id=alloc.user_id,
                due_amount=alloc.due_amount,
                outcome=norm_outcome,
                event_type=alloc.event_type,
                now=now,
            )
            total_paid += alloc.due_amount

        status = "voided" if norm_outcome == "void" else "settled"
        self.repo.finalize_market_settlement(
            uow,
            market_id=market_id,
            status=status,
            outcome=norm_outcome,
            evidence=evidence.strip(),
            now=now,
        )
        return {
            "market_id": market_id,
            "status": status,
            "outcome": norm_outcome,
            "positions_settled": len(positions),
            "total_paid": total_paid,
        }


class ReconcilePaymentHandler:
    """Idempotently applies final deposit/withdrawal provider status."""

    def __init__(self, repo: ClearingRepositoryPort) -> None:
        self.repo = repo

    def execute_in_uow(self, uow: Any, *, payment_id: int, status: str) -> bool:
        if status == "pending":
            return False
        payment = self.repo.get_pending_payment(uow, payment_id)
        if not payment:
            return False
        self.repo.mark_payment_status(uow, payment_id, status)
        deposit_ok = payment["direction"] == "deposit" and status == "success"
        refund = payment["direction"] == "withdrawal" and status == "failed"
        if deposit_ok or refund:
            kind = "deposit" if deposit_ok else "refund"
            self.repo.post_payment_settlement(
                uow,
                user_id=int(payment["user_id"]),
                amount=int(payment["amount"]),
                kind=kind,
                ref=str(payment["reference"]),
            )
        return True

    def execute(self, uow: Any, *, payment_id: int, status: str) -> bool:
        with uow:
            return self.execute_in_uow(uow, payment_id=payment_id, status=status)
