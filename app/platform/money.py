"""Immutable domain Value Objects for RWF currency, binary contract prices, and sides."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Literal

from .errors import ValidationError

PAYOUT: int = 100
MIN_PRICE: int = 1
MAX_PRICE: int = 99
Side = Literal["yes", "no"]


@dataclass(frozen=True)
class Money:
    """Whole-RWF integer monetary amount (signed or non-negative)."""

    amount: int

    def __post_init__(self) -> None:
        if isinstance(self.amount, bool) or not isinstance(self.amount, int):
            raise ValidationError("Money amount must be an integer in RWF")

    @classmethod
    def non_negative(cls, amount: int, label: str = "Amount") -> "Money":
        if isinstance(amount, bool) or not isinstance(amount, int) or amount < 0:
            raise ValidationError(f"{label} must be a non-negative integer")
        return cls(amount)

    def __add__(self, other: "Money") -> "Money":
        return Money(self.amount + other.amount)

    def __sub__(self, other: "Money") -> "Money":
        return Money(self.amount - other.amount)

    def __mul__(self, factor: int) -> "Money":
        return Money(self.amount * int(factor))


@dataclass(frozen=True)
class LimitPrice:
    """Validated binary contract limit price in [1..99] RWF."""

    value: int

    def __post_init__(self) -> None:
        if isinstance(self.value, bool) or not isinstance(self.value, int) or not (MIN_PRICE <= self.value <= MAX_PRICE):
            raise ValidationError(f"Price must be between {MIN_PRICE} and {MAX_PRICE} RWF")

    @property
    def complement(self) -> "LimitPrice":
        return LimitPrice(PAYOUT - self.value)


def normalize_side(side: str) -> Side:
    cleaned = str(side or "").strip().lower()
    if cleaned not in ("yes", "no"):
        raise ValidationError("Side must be yes or no")
    return cleaned  # type: ignore[return-value]


def opposite_side(side: Side | str) -> Side:
    s = normalize_side(side)
    return "no" if s == "yes" else "yes"
