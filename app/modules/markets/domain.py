"""Pure MarketEntity and DeterminationEntity state machines & 2A invariants (zero DB/HTTP)."""
from __future__ import annotations

from dataclasses import dataclass, replace

from ...platform.errors import StateTransitionError

FINAL_STATES: tuple[str, ...] = ("settled", "voided")

ALLOWED_MARKET_TRANSITIONS: dict[str, frozenset[str]] = {
    "draft": frozenset({"scheduled", "open", "closed", "voided"}),
    "scheduled": frozenset({"open", "paused", "closed", "voided"}),
    "open": frozenset({"paused", "closed", "settled", "voided"}),
    "paused": frozenset({"open", "closed", "voided"}),
    "closed": frozenset({"open", "determined", "voided"}),
    "determined": frozenset({"disputed", "settled", "voided"}),
    "disputed": frozenset({"determined", "closed", "settled", "voided"}),
    "settled": frozenset(),
    "voided": frozenset(),
}


@dataclass(frozen=True)
class MarketEntity:
    id: int
    status: str
    closes_at: float
    open_at: float | None = None
    event_id: int | None = None
    outcome: str | None = None
    void_due: bool = False
    latest_determination_at: float | None = None

    def transition_to(
        self,
        new_status: str,
        *,
        expected: str | None = None,
        now: float | None = None,
        outcome: str | None = None,
    ) -> "MarketEntity":
        if expected is not None and self.status != expected:
            raise StateTransitionError(f"Cannot transition market from {self.status} to {new_status}")
        allowed = ALLOWED_MARKET_TRANSITIONS.get(self.status, frozenset())
        if new_status not in allowed:
            raise StateTransitionError(f"Cannot transition market from {self.status} to {new_status}")
        next_open_at = self.open_at
        if new_status == "open" and (next_open_at is None or next_open_at <= 0) and now is not None:
            next_open_at = float(now)
        return replace(
            self,
            status=new_status,
            open_at=next_open_at,
            outcome=outcome if outcome is not None else self.outcome,
        )

    def can_close_at(self, now: float, *, game_halted: bool = False) -> bool:
        if game_halted:
            return False
        return self.status in ("open", "paused", "scheduled") and self.closes_at <= now

    def is_void_deadline_missed(self, now: float) -> bool:
        return (
            not self.void_due
            and self.latest_determination_at is not None
            and self.latest_determination_at <= now
            and self.status not in FINAL_STATES
        )

    def open(self, *, now: float | None = None) -> "MarketEntity":
        return self.transition_to("open", now=now)

    def pause(self) -> "MarketEntity":
        return self.transition_to("paused", expected="open")

    def resume(self, *, now: float | None = None) -> "MarketEntity":
        return self.transition_to("open", expected="paused", now=now)

    def close(self) -> "MarketEntity":
        return self.transition_to("closed")

    def void(self) -> "MarketEntity":
        return self.transition_to("voided")

    def settle(self, outcome: str) -> "MarketEntity":
        if self.status == "disputed":
            raise StateTransitionError("Cannot settle market while in disputed status")
        if self.status != "determined":
            raise StateTransitionError(f"Cannot settle market in {self.status} status")
        target = "voided" if outcome == "void" else "settled"
        return self.transition_to(target, expected="determined", outcome=outcome)


@dataclass(frozen=True)
class DeterminationEntity:
    """Two-actor (2A) determination entity enforcing maker != checker approval."""

    id: int
    market_id: int
    outcome: str
    status: str
    proposer_id: int
    approver_id: int | None = None

    def approve(self, checker_id: int) -> "DeterminationEntity":
        if self.status != "proposed":
            raise StateTransitionError(f"Cannot approve determination in {self.status} status")
        if int(checker_id) == int(self.proposer_id):
            raise StateTransitionError("Maker cannot approve their own determination (2A required)")
        return replace(self, status="approved", approver_id=int(checker_id))

    def reject(self, checker_id: int) -> "DeterminationEntity":
        if self.status != "proposed":
            raise StateTransitionError(f"Cannot reject determination in {self.status} status")
        if int(checker_id) == int(self.proposer_id):
            raise StateTransitionError("Maker cannot reject their own determination (2A required)")
        return replace(self, status="rejected", approver_id=int(checker_id))

    def dispute(self) -> "DeterminationEntity":
        if self.status not in ("approved", "disputed"):
            raise StateTransitionError(f"Cannot dispute determination in {self.status} status")
        return replace(self, status="disputed")

    def mark_settled(self) -> "DeterminationEntity":
        if self.status != "approved":
            raise StateTransitionError(f"Cannot settle determination in {self.status} status")
        return replace(self, status="settled")
