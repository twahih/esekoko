"""Zero-DB InMemory repository adapter for trading application tests."""
from __future__ import annotations

import copy
from typing import Any

from .domain.models import BookLevel, NettingResult, PositionSnapshot, RestingOrderSnapshot


class InMemoryTradingRepository:
    """Zero-DB in-memory trading + clearing adapter for deterministic unit tests."""

    def __init__(self) -> None:
        self.markets: dict[int, dict[str, Any]] = {}
        self.users: dict[int, dict[str, Any]] = {}
        self.orders: list[dict[str, Any]] = []
        self.positions: dict[tuple[int, int], PositionSnapshot] = {}
        self.trades: list[dict[str, Any]] = []
        self.combos: list[dict[str, Any]] = []
        self.combo_legs: list[dict[str, Any]] = []
        self.events: list[dict[str, Any]] = []
        self._next_order_id = 1
        self._next_trade_id = 1
        self._next_combo_id = 1
        self._savepoint: tuple[Any, ...] | None = None

    def get_market(self, uow: Any, market_id: int) -> dict[str, Any] | None:
        m = self.markets.get(market_id)
        return dict(m) if m else None

    def market_quote_allowed(self, uow: Any, market_id: int, now: float) -> bool:
        m = self.markets.get(market_id)
        return bool(m and not m.get("halted"))

    def is_bot_user(self, uow: Any, user_id: int) -> bool:
        return bool(self.users.get(user_id, {}).get("is_bot", False))

    def count_open_orders(self, uow: Any, user_id: int) -> int:
        return sum(1 for o in self.orders if o["user_id"] == user_id and o["status"] == "open")

    def count_crossing_orders(
        self, uow: Any, *, market_id: int, side: str, user_id: int, min_price: int
    ) -> int:
        return sum(
            o["remaining"]
            for o in self.orders
            if o["market_id"] == market_id
            and o["side"] == side
            and o["status"] == "open"
            and o["user_id"] != user_id
            and o["price"] >= min_price
        )

    def cancel_self_crossing(
        self, uow: Any, *, user_id: int, market_id: int, side: str, min_price: int
    ) -> None:
        for o in self.orders:
            if (
                o["user_id"] == user_id
                and o["market_id"] == market_id
                and o["side"] == side
                and o["status"] == "open"
                and o["price"] >= min_price
            ):
                o["status"] = "cancelled"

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
    ) -> int:
        oid = self._next_order_id
        self._next_order_id += 1
        self.orders.append(
            {
                "id": oid,
                "user_id": user_id,
                "market_id": market_id,
                "side": side,
                "price": price,
                "qty": qty,
                "remaining": qty,
                "status": "open",
                "time_in_force": tif,
                "post_only": post_only,
                "created": now,
            }
        )
        return oid

    def get_user_balance(self, uow: Any, user_id: int) -> int:
        return int(self.users.get(user_id, {}).get("balance", 0))

    def list_open_orders_for_reserve(self, uow: Any, user_id: int) -> list[RestingOrderSnapshot]:
        matching = [o for o in self.orders if o["user_id"] == user_id and o["status"] == "open"]
        matching.sort(key=lambda o: (o["market_id"], o["side"], -o["price"], o["id"]))
        return [
            RestingOrderSnapshot(
                market_id=o["market_id"],
                side=o["side"],
                price=o["price"],
                remaining=o["remaining"],
            )
            for o in matching
        ]

    def get_positions_map(self, uow: Any, user_id: int) -> dict[int, PositionSnapshot]:
        return {mid: pos for (uid, mid), pos in self.positions.items() if uid == user_id}

    def get_position(self, uow: Any, user_id: int, market_id: int) -> PositionSnapshot:
        return self.positions.get((user_id, market_id), PositionSnapshot())

    def list_matching_makers(
        self, uow: Any, *, market_id: int, side: str, min_price: int
    ) -> list[dict[str, Any]]:
        matches = [
            dict(o)
            for o in self.orders
            if o["market_id"] == market_id
            and o["side"] == side
            and o["status"] == "open"
            and o["price"] >= min_price
        ]
        matches.sort(key=lambda o: (-o["price"], o["id"]))
        return matches

    def update_order_fill(self, uow: Any, order_id: int, remaining: int, status: str) -> None:
        for o in self.orders:
            if o["id"] == order_id:
                o["remaining"] = remaining
                o["status"] = status
                return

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
    ) -> None:
        self.positions[(user_id, market_id)] = PositionSnapshot(
            yes=netting.rem_yes,
            no=netting.rem_no,
            yes_cost_total=netting.yes_cost_total,
            no_cost_total=netting.no_cost_total,
            yes_fee_total=netting.yes_fee_total,
            no_fee_total=netting.no_fee_total,
        )
        self.users[user_id]["balance"] += netting.net_balance_delta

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
    ) -> int:
        tid = self._next_trade_id
        self._next_trade_id += 1
        self.trades.append(
            {
                "id": tid,
                "market_id": market_id,
                "yes_price": yes_price,
                "qty": qty,
                "taker_order": taker_order_id,
                "maker_order": maker_order_id,
                "created": now,
            }
        )
        return tid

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
    ) -> None:
        payload = {
            "trade_id": trade_id,
            "market_id": market_id,
            "taker_user_id": taker_user_id,
            "maker_user_id": maker_user_id,
            "qty": qty,
            "price": price,
            "side": side,
        }
        self.events.append({"event_type": "OrderFilled", "aggregate_id": str(trade_id), "payload": payload})
        if hasattr(uow, "enqueue_outbox"):
            uow.enqueue_outbox("OrderFilled", "trade", str(trade_id), payload)

    def enforce_market_maker_risk(
        self, uow: Any, *, user_id: int, market_id: int, fee: int, include_resting: bool
    ) -> None:
        return None

    def cancel_order(self, uow: Any, *, user_id: int, order_id: int) -> bool:
        for o in self.orders:
            if o["id"] == order_id and o["user_id"] == user_id and o["status"] == "open":
                o["status"] = "cancelled"
                return True
        return False

    def _aggregate_levels(
        self, market_id: int, side: str, exclude_user_id: int | None
    ) -> list[BookLevel]:
        by_price: dict[int, int] = {}
        for o in self.orders:
            if o["market_id"] == market_id and o["side"] == side and o["status"] == "open":
                if exclude_user_id is not None and o["user_id"] == exclude_user_id:
                    continue
                by_price[o["price"]] = by_price.get(o["price"], 0) + o["remaining"]
        return [BookLevel(price=p, qty=q) for p, q in sorted(by_price.items(), reverse=True)]

    def list_contra_bids(
        self, uow: Any, *, market_id: int, contra_side: str, exclude_user_id: int | None
    ) -> list[BookLevel]:
        return self._aggregate_levels(market_id, contra_side, exclude_user_id)

    def list_same_side_bids(
        self, uow: Any, *, market_id: int, side: str, exclude_user_id: int
    ) -> list[BookLevel]:
        return self._aggregate_levels(market_id, side, exclude_user_id)

    def begin_combo_savepoint(self, uow: Any) -> None:
        self._savepoint = (
            copy.deepcopy(self.users),
            copy.deepcopy(self.orders),
            copy.deepcopy(self.positions),
            copy.deepcopy(self.trades),
            copy.deepcopy(self.combos),
            copy.deepcopy(self.combo_legs),
            copy.deepcopy(self.events),
            self._next_order_id,
            self._next_trade_id,
            self._next_combo_id,
        )

    def release_combo_savepoint(self, uow: Any) -> None:
        self._savepoint = None

    def rollback_combo_savepoint(self, uow: Any) -> None:
        if self._savepoint is None:
            return
        (
            self.users,
            self.orders,
            self.positions,
            self.trades,
            self.combos,
            self.combo_legs,
            self.events,
            self._next_order_id,
            self._next_trade_id,
            self._next_combo_id,
        ) = self._savepoint
        self._savepoint = None

    def insert_combo(
        self,
        uow: Any,
        *,
        user_id: int,
        leg_count: int,
        total_cost: int,
        total_fee: int,
        now: float,
    ) -> int:
        cid = self._next_combo_id
        self._next_combo_id += 1
        self.combos.append(
            {
                "id": cid,
                "user_id": user_id,
                "status": "placed",
                "leg_count": leg_count,
                "total_cost": total_cost,
                "total_fee": total_fee,
                "created": now,
            }
        )
        return cid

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
    ) -> None:
        self.combo_legs.append(
            {
                "combo_id": combo_id,
                "order_id": order_id,
                "market_id": market_id,
                "side": side,
                "price": price,
                "qty": qty,
                "filled": filled,
                "contract_type": contract_type,
            }
        )
