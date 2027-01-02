"""Pure double-entry clearing, settlement payout, and limit calculations (zero DB/HTTP)."""
from __future__ import annotations

from dataclasses import dataclass

from ...platform.errors import InsufficientBalanceError, ValidationError
from ...platform.money import PAYOUT

VOID_PAYOUT_PER_CONTRACT: int = PAYOUT // 2  # 50 RWF


@dataclass(frozen=True)
class SettlementAllocation:
    user_id: int
    due_amount: int
    event_type: str


def validate_settlement_outcome(outcome: str, evidence: str) -> str:
    norm = str(outcome or "").strip().lower()
    if norm not in ("yes", "no", "void"):
        raise ValidationError("Outcome must be yes, no or void")
    if not str(evidence or "").strip():
        raise ValidationError("Record the source that settles this market")
    return norm


def calculate_settlement_payout(*, yes_qty: int, no_qty: int, outcome: str) -> int:
    """Calculate exact settlement payout in RWF ('void' refunds 50 RWF per YES/NO contract)."""
    norm = str(outcome or "").strip().lower()
    if norm == "void":
        return (int(yes_qty) + int(no_qty)) * VOID_PAYOUT_PER_CONTRACT
    if norm == "yes":
        return int(yes_qty) * PAYOUT
    if norm == "no":
        return int(no_qty) * PAYOUT
    raise ValidationError(f"Unsupported settlement outcome: {outcome!r}")


def build_settlement_allocation(*, user_id: int, yes_qty: int, no_qty: int, outcome: str) -> SettlementAllocation:
    due = calculate_settlement_payout(yes_qty=yes_qty, no_qty=no_qty, outcome=outcome)
    event_type = "market_voided" if outcome == "void" else "market_settled"
    return SettlementAllocation(user_id=user_id, due_amount=due, event_type=event_type)


def validate_adjustment_amount(amount: int) -> int:
    if int(amount) == 0:
        raise ValidationError("Adjustment amount cannot be zero")
    return int(amount)


def validate_deposit_limit(*, used_24h: int, amount: int, daily_limit: int) -> None:
    if int(amount) <= 0:
        raise ValidationError("Amount must be positive")
    if int(used_24h) + int(amount) > int(daily_limit):
        raise ValidationError(f"Over your 24-hour deposit limit of {int(daily_limit):,} RWF")


def validate_withdrawal_available(*, balance: int, reserved: int, amount: int) -> None:
    if int(amount) <= 0:
        raise ValidationError("Amount must be positive")
    if int(amount) > int(balance) - int(reserved):
        raise InsufficientBalanceError("Not enough available balance")
