"""Immutable Value Objects and errors for pure binary CLOB trading rules."""
from __future__ import annotations

from dataclasses import dataclass

from ....platform.errors import DomainError
from ....platform.money import Side

MAX_QTY: int = 10_000
MAX_OPEN_ORDERS: int = 100
MAX_BOT_OPEN_ORDERS: int = 2_000

SUPPORTED_CONTRACT_TYPES: tuple[str, ...] = (
    "moneyline",
    "binary",
    "spread",
    "total",
    "range",
    "team_total",
    "player_prop",
    "game_line",
    "game_prop",
)


class TradingDomainError(DomainError):
    """Domain rule violation inside the binary trading engine."""

    code = "trade_error"
    http_status = 400


@dataclass(frozen=True)
class OrderIntent:
    side: Side
    price: int
    qty: int
    time_in_force: str
    post_only: bool


@dataclass(frozen=True)
class RestingOrderSnapshot:
    market_id: int
    side: Side
    price: int
    remaining: int


@dataclass(frozen=True)
class PositionSnapshot:
    yes: int = 0
    no: int = 0
    yes_cost_total: int | None = 0
    no_cost_total: int | None = 0
    yes_fee_total: int | None = 0
    no_fee_total: int | None = 0


@dataclass(frozen=True)
class NettingResult:
    rem_yes: int
    rem_no: int
    yes_cost_total: int | None
    no_cost_total: int | None
    yes_fee_total: int | None
    no_fee_total: int | None
    netted_pairs: int
    netting_proceeds: int
    cost: int
    fee_charge: int
    net_balance_delta: int


@dataclass(frozen=True)
class FillAllocation:
    maker_order_id: int
    maker_user_id: int
    maker_side: Side
    maker_price: int
    taker_price: int
    qty: int

    @property
    def yes_price(self) -> int:
        return self.taker_price if self.maker_side == "no" else self.maker_price


@dataclass(frozen=True)
class BookLevel:
    price: int
    qty: int


@dataclass(frozen=True)
class OrderQuote:
    market_id: int
    side: Side
    amount: int
    max_price: int
    contracts: int
    average_price: float | None
    estimated_cost: int
    max_cost: int
    fee: int
    payout: int
    profit: int

    def to_dict(self) -> dict:
        return {
            "market_id": self.market_id,
            "side": self.side,
            "amount": self.amount,
            "max_price": self.max_price,
            "contracts": self.contracts,
            "average_price": self.average_price,
            "estimated_cost": self.estimated_cost,
            "max_cost": self.max_cost,
            "fee": self.fee,
            "payout": self.payout,
            "profit": self.profit,
        }


@dataclass(frozen=True)
class CashoutQuote:
    market_id: int
    side: Side
    requested: int
    contracts: int
    average_price: float | None
    fee: int
    receive: int
    unfilled: int

    def to_dict(self) -> dict:
        return {
            "market_id": self.market_id,
            "side": self.side,
            "requested": self.requested,
            "contracts": self.contracts,
            "average_price": self.average_price,
            "fee": self.fee,
            "receive": self.receive,
            "unfilled": self.unfilled,
        }


@dataclass(frozen=True)
class SiblingQuoteSummary:
    best_yes: int | None
    best_no: int | None


@dataclass(frozen=True)
class SiblingBounds:
    sibling_count: int
    sibling_yes_lower_sum: int
    sibling_yes_upper_sum: int
    max_yes_bid: int
    max_no_bid: int

    def to_dict(self) -> dict[str, int]:
        return {
            "sibling_count": self.sibling_count,
            "sibling_yes_lower_sum": self.sibling_yes_lower_sum,
            "sibling_yes_upper_sum": self.sibling_yes_upper_sum,
            "max_yes_bid": self.max_yes_bid,
            "max_no_bid": self.max_no_bid,
        }


@dataclass(frozen=True)
class LiquidityQuotePlan:
    fair_price: int
    spread: int
    requested_size: int
    effective_fair_price: int
    skew: int
    yes_bid: int
    no_bid: int
    ask_yes: int
    ask_no: int
    target_size: int
    yes_qty: int
    no_qty: int
    yes_cost: int
    no_cost: int
    projected_yes_loss: int
    projected_no_loss: int
    reserved_risk: int
    risk_left: int
    cash_left: int
    budget: int
    warning: str | None
    skip_reasons: tuple[str, ...]
    arb_adjustments: tuple[str, ...]

    def to_dict(self) -> dict:
        return {
            "fair_price": self.fair_price,
            "spread": self.spread,
            "requested_size": self.requested_size,
            "effective_fair_price": self.effective_fair_price,
            "skew": self.skew,
            "yes_bid": self.yes_bid,
            "no_bid": self.no_bid,
            "ask_yes": self.ask_yes,
            "ask_no": self.ask_no,
            "target_size": self.target_size,
            "yes_qty": self.yes_qty,
            "no_qty": self.no_qty,
            "yes_cost": self.yes_cost,
            "no_cost": self.no_cost,
            "projected_yes_loss": self.projected_yes_loss,
            "projected_no_loss": self.projected_no_loss,
            "reserved_risk": self.reserved_risk,
            "risk_left": self.risk_left,
            "remaining_headroom": self.risk_left,
            "cash_left": self.cash_left,
            "budget": self.budget,
            "effective_budget": self.budget,
            "warning": self.warning,
            "skip_reasons": list(self.skip_reasons),
            "arb_adjustments": list(self.arb_adjustments),
        }
