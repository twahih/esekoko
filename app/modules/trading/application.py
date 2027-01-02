"""Application handlers (use-cases) for binary CLOB order placement, combos, cancellation, and quotes."""
from __future__ import annotations

from typing import Any

from ...platform.clock import Clock, SystemClock
from ...platform.money import PAYOUT, opposite_side
from .domain.matcher import (
    calculate_netted_position,
    calculate_quote_buy,
    calculate_quote_cashout,
    calculate_reserved_cash,
    validate_order_intent,
)
from .domain.models import (
    MAX_BOT_OPEN_ORDERS,
    MAX_OPEN_ORDERS,
    SUPPORTED_CONTRACT_TYPES,
    TradingDomainError,
)
from .ports import ClearingTxPort, TradingRepositoryPort


class PlaceOrderCommand:
    """Places a limit/IOC/FOK order, matches crossing bids, updates clearing & emits OrderFilled outbox events."""

    def __init__(
        self,
        repo: TradingRepositoryPort,
        clearing: ClearingTxPort,
        clock: Clock | None = None,
    ) -> None:
        self.repo = repo
        self.clearing = clearing
        self.clock = clock or SystemClock()

    def execute_in_uow(
        self,
        uow: Any,
        *,
        user_id: int,
        market_id: int,
        side: str,
        price: int,
        qty: int,
        fee: int,
        time_in_force: str = "gtc",
        post_only: bool = False,
    ) -> dict[str, Any]:
        intent = validate_order_intent(
            side=side,
            price=price,
            qty=qty,
            time_in_force=time_in_force,
            post_only=post_only,
        )
        now = self.clock.now()
        market = self.repo.get_market(uow, market_id)
        if not market or market["status"] != "open" or market["closes_at"] <= now:
            raise TradingDomainError("This market is closed to trading")
        if not self.repo.market_quote_allowed(uow, market_id, now):
            halt_note = market.get("halt_reason") or ""
            raise TradingDomainError(halt_note or "This market is paused for trading")
        max_order_size = market.get("max_order_size")
        if max_order_size and intent.qty > int(max_order_size):
            raise TradingDomainError(
                f"Order quantity exceeds this market's maximum order size of {int(max_order_size)}"
            )

        open_limit = MAX_BOT_OPEN_ORDERS if self.repo.is_bot_user(uow, user_id) else MAX_OPEN_ORDERS
        if self.repo.count_open_orders(uow, user_id) >= open_limit:
            raise TradingDomainError("Too many open orders; cancel some first")

        contra = opposite_side(intent.side)
        min_contra_price = PAYOUT - intent.price
        crossing = self.repo.count_crossing_orders(
            uow,
            market_id=market_id,
            side=contra,
            user_id=user_id,
            min_price=min_contra_price,
        )
        if intent.post_only and crossing > 0:
            raise TradingDomainError("Post-only order would immediately match and was rejected")
        if intent.time_in_force == "fok" and crossing < intent.qty:
            raise TradingDomainError(
                f"Fill-or-kill order cannot fill all {intent.qty} contracts (available: {crossing})"
            )

        self.repo.cancel_self_crossing(
            uow,
            user_id=user_id,
            market_id=market_id,
            side=contra,
            min_price=min_contra_price,
        )
        order_id = self.repo.create_order(
            uow,
            user_id=user_id,
            market_id=market_id,
            side=intent.side,
            price=intent.price,
            qty=intent.qty,
            tif=intent.time_in_force,
            post_only=intent.post_only,
            now=now,
        )

        balance = self.repo.get_user_balance(uow, user_id)
        reserved_cash = calculate_reserved_cash(
            self.repo.list_open_orders_for_reserve(uow, user_id),
            self.repo.get_positions_map(uow, user_id),
            fee,
        )
        if reserved_cash > balance:
            raise TradingDomainError("Not enough available balance")

        remaining = intent.qty
        fills: list[dict[str, int]] = []
        makers = self.repo.list_matching_makers(
            uow,
            market_id=market_id,
            side=contra,
            min_price=min_contra_price,
        )
        for maker in makers:
            if not remaining:
                break
            fill_qty = min(remaining, int(maker["remaining"]))
            remaining -= fill_qty
            taker_price = PAYOUT - int(maker["price"])
            self.repo.update_order_fill(
                uow,
                int(maker["id"]),
                int(maker["remaining"]) - fill_qty,
                "open" if int(maker["remaining"]) - fill_qty else "filled",
            )
            self.repo.update_order_fill(
                uow,
                order_id,
                remaining,
                "open" if remaining else "filled",
            )

            ref = f"order:{order_id}"
            maker_pos = self.repo.get_position(uow, int(maker["user_id"]), market_id)
            maker_net = calculate_netted_position(
                maker_pos,
                maker["side"],
                int(maker["price"]),
                fill_qty,
                fee,
            )
            self.clearing.apply_fill(
                uow,
                user_id=int(maker["user_id"]),
                market_id=market_id,
                side=maker["side"],
                price=int(maker["price"]),
                qty=fill_qty,
                fee=fee,
                ref=ref,
                netting=maker_net,
                now=now,
            )
            self.repo.enforce_market_maker_risk(
                uow,
                user_id=int(maker["user_id"]),
                market_id=market_id,
                fee=fee,
                include_resting=False,
            )

            taker_pos = self.repo.get_position(uow, user_id, market_id)
            taker_net = calculate_netted_position(
                taker_pos,
                intent.side,
                taker_price,
                fill_qty,
                fee,
            )
            self.clearing.apply_fill(
                uow,
                user_id=user_id,
                market_id=market_id,
                side=intent.side,
                price=taker_price,
                qty=fill_qty,
                fee=fee,
                ref=ref,
                netting=taker_net,
                now=now,
            )
            self.repo.enforce_market_maker_risk(
                uow,
                user_id=user_id,
                market_id=market_id,
                fee=fee,
                include_resting=False,
            )

            yes_price = taker_price if intent.side == "yes" else int(maker["price"])
            trade_id = self.repo.insert_trade(
                uow,
                market_id=market_id,
                yes_price=yes_price,
                qty=fill_qty,
                taker_order_id=order_id,
                maker_order_id=int(maker["id"]),
                now=now,
            )
            self.repo.emit_fill_events(
                uow,
                trade_id=trade_id,
                market_id=market_id,
                taker_user_id=user_id,
                maker_user_id=int(maker["user_id"]),
                qty=fill_qty,
                price=taker_price,
                side=intent.side,
                now=now,
            )
            fills.append({"qty": fill_qty, "price": taker_price})

        cancelled = remaining if intent.time_in_force in ("ioc", "fok") else 0
        if cancelled:
            self.repo.update_order_fill(uow, order_id, 0, "cancelled")
            remaining = 0

        self.repo.enforce_market_maker_risk(
            uow,
            user_id=user_id,
            market_id=market_id,
            fee=fee,
            include_resting=True,
        )

        filled_qty = intent.qty - remaining - cancelled
        if filled_qty == intent.qty:
            exec_status = "filled"
        elif filled_qty > 0:
            exec_status = "partial_fill"
        elif remaining > 0:
            exec_status = "resting"
        else:
            exec_status = "unfilled"
        return {
            "order_id": order_id,
            "requested_qty": intent.qty,
            "filled": filled_qty,
            "resting": remaining,
            "cancelled": cancelled,
            "fills": fills,
            "execution_status": exec_status,
            "time_in_force": intent.time_in_force,
            "post_only": intent.post_only,
        }

    def execute(self, uow: Any, **kwargs: Any) -> dict[str, Any]:
        with uow:
            return self.execute_in_uow(uow, **kwargs)


class PlaceComboCommand:
    """Executes 2..8 distinct market order legs atomically inside a savepoint."""

    def __init__(
        self,
        repo: TradingRepositoryPort,
        clearing: ClearingTxPort,
        clock: Clock | None = None,
    ) -> None:
        self.repo = repo
        self.order_cmd = PlaceOrderCommand(repo, clearing, clock=clock)
        self.clock = clock or SystemClock()

    def execute_in_uow(
        self, uow: Any, *, user_id: int, legs: list[dict[str, Any]], fee: int
    ) -> dict[str, Any]:
        if not isinstance(legs, list) or len(legs) < 2:
            raise TradingDomainError("Combo orders require at least 2 legs")
        if len(legs) > 8:
            raise TradingDomainError("Combo orders support at most 8 legs")
        seen_markets: set[int] = set()
        for leg in legs:
            mid = int(leg["market_id"])
            if mid in seen_markets:
                raise TradingDomainError("Each combo leg must target a distinct market")
            seen_markets.add(mid)
            ctype = str(leg.get("contract_type") or "moneyline").strip().lower()
            if ctype not in SUPPORTED_CONTRACT_TYPES:
                raise TradingDomainError(f"Unsupported contract type '{ctype}'")

        self.repo.begin_combo_savepoint(uow)
        try:
            leg_results: list[dict[str, Any]] = []
            total_cost = 0
            total_fee = 0
            for leg in legs:
                mid = int(leg["market_id"])
                side = str(leg["side"]).strip().lower()
                price = int(leg["price"])
                qty = int(leg["qty"])
                tif = str(leg.get("tif") or leg.get("time_in_force") or "ioc").strip().lower()
                post_only = bool(leg.get("post_only", False))
                ctype = str(leg.get("contract_type") or "moneyline").strip().lower()
                res = self.order_cmd.execute_in_uow(
                    uow,
                    user_id=user_id,
                    market_id=mid,
                    side=side,
                    price=price,
                    qty=qty,
                    fee=fee,
                    time_in_force=tif,
                    post_only=post_only,
                )
                leg_cost = sum(f["qty"] * f["price"] for f in res["fills"]) + res["resting"] * price
                leg_fee = (res["filled"] + res["resting"]) * fee
                total_cost += leg_cost
                total_fee += leg_fee
                leg_results.append(
                    {
                        **res,
                        "market_id": mid,
                        "side": side,
                        "price": price,
                        "qty": qty,
                        "contract_type": ctype,
                    }
                )

            combo_id = self.repo.insert_combo(
                uow,
                user_id=user_id,
                leg_count=len(leg_results),
                total_cost=total_cost,
                total_fee=total_fee,
                now=self.clock.now(),
            )
            for lr in leg_results:
                self.repo.insert_combo_leg(
                    uow,
                    combo_id=combo_id,
                    order_id=lr["order_id"],
                    market_id=lr["market_id"],
                    side=lr["side"],
                    price=lr["price"],
                    qty=lr["qty"],
                    filled=lr["filled"],
                    contract_type=lr["contract_type"],
                )
            self.repo.release_combo_savepoint(uow)
            return {
                "combo_id": combo_id,
                "leg_count": len(leg_results),
                "total_cost": total_cost,
                "total_fee": total_fee,
                "legs": leg_results,
            }
        except BaseException:
            self.repo.rollback_combo_savepoint(uow)
            raise


class CancelOrderCommand:
    def __init__(self, repo: TradingRepositoryPort) -> None:
        self.repo = repo

    def execute_in_uow(self, uow: Any, *, user_id: int, order_id: int) -> None:
        if not self.repo.cancel_order(uow, user_id=user_id, order_id=order_id):
            raise TradingDomainError("No open order to cancel")

    def execute(self, uow: Any, *, user_id: int, order_id: int) -> None:
        with uow:
            self.execute_in_uow(uow, user_id=user_id, order_id=order_id)


class QuoteOrderQuery:
    def __init__(self, repo: TradingRepositoryPort, clock: Clock | None = None) -> None:
        self.repo = repo
        self.clock = clock or SystemClock()

    def execute(
        self,
        uow: Any,
        *,
        market_id: int,
        side: str,
        amount: int,
        max_price: int,
        fee: int,
        user_id: int | None = None,
    ) -> dict[str, Any]:
        if side not in ("yes", "no"):
            raise TradingDomainError("Side must be yes or no")
        market = self.repo.get_market(uow, market_id)
        if not market or market["status"] != "open" or market["closes_at"] <= self.clock.now():
            raise TradingDomainError("This market is closed to trading")
        bids = self.repo.list_contra_bids(
            uow,
            market_id=market_id,
            contra_side=opposite_side(side),
            exclude_user_id=user_id,
        )
        return calculate_quote_buy(
            bids,
            market_id=market_id,
            side=side,
            amount=amount,
            max_price=max_price,
            fee=fee,
        ).to_dict()


class QuoteCashoutQuery:
    def __init__(self, repo: TradingRepositoryPort, clock: Clock | None = None) -> None:
        self.repo = repo
        self.clock = clock or SystemClock()

    def execute(
        self,
        uow: Any,
        *,
        user_id: int,
        market_id: int,
        side: str,
        qty: int,
        fee: int,
    ) -> dict[str, Any]:
        if side not in ("yes", "no"):
            raise TradingDomainError("Side must be yes or no")
        market = self.repo.get_market(uow, market_id)
        if not market or market["status"] != "open" or market["closes_at"] <= self.clock.now():
            raise TradingDomainError("This market is closed to trading")
        pos = self.repo.get_position(uow, user_id, market_id)
        held = pos.yes if side == "yes" else pos.no
        bids = self.repo.list_same_side_bids(
            uow,
            market_id=market_id,
            side=side,
            exclude_user_id=user_id,
        )
        return calculate_quote_cashout(
            bids,
            market_id=market_id,
            side=side,
            held=held,
            qty=qty,
            fee=fee,
        ).to_dict()
