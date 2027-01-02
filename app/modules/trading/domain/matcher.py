"""Pure deterministic binary order-book math, netting, quotes, and risk bounds."""
from __future__ import annotations

import datetime as dt
import re
from typing import Iterable, Mapping

from ....platform.money import MAX_PRICE, MIN_PRICE, PAYOUT, opposite_side
from .models import (
    MAX_QTY,
    BookLevel,
    CashoutQuote,
    LiquidityQuotePlan,
    NettingResult,
    OrderIntent,
    OrderQuote,
    PositionSnapshot,
    RestingOrderSnapshot,
    SiblingBounds,
    SiblingQuoteSummary,
    TradingDomainError,
)


def nba_game_is_halted(status: str | None, status_text: str | None = None) -> bool:
    """A provider postponement or cancellation requires an explicit admin reopen."""
    state = " ".join((status or "", status_text or "")).lower()
    return bool(re.search(r"\b(?:postponed|cancelled|canceled|abandoned)\b", state))


def nba_game_window_allows_quote(
    *,
    status: str | None,
    status_text: str | None,
    live_minute: str | None,
    last_updated: float | None,
    start_time: float | str | None,
    now: float,
) -> bool:
    """Keep maker quotes inside the same source freshness and game-time window as users."""
    if nba_game_is_halted(status, status_text):
        return False
    if status in ("upcoming", "scheduled"):
        if start_time is None:
            return False
        try:
            start = float(start_time)
        except (TypeError, ValueError):
            try:
                parsed = dt.datetime.fromisoformat(str(start_time).replace("Z", "+00:00"))
            except ValueError:
                return False
            if parsed.tzinfo is None:
                parsed = parsed.replace(tzinfo=dt.timezone.utc)
            start = parsed.timestamp()
        return start > now
    if status != "live" or not last_updated or now - float(last_updated) > 45:
        return False
    text = " ".join((status_text or "", live_minute or "")).lower()
    if re.search(r"\b(?:overtime|ot)\b", text):
        return False
    fourth = bool(re.search(r"\b(?:4(?:th)?\s*(?:quarter|qtr|q)|q4)\b", text))
    if not fourth:
        return True
    clock = re.search(r"\b(\d{1,2}):([0-5]\d)\b", text)
    if not clock:
        return False
    return int(clock.group(1)) * 60 + int(clock.group(2)) > 120


def validate_order_intent(
    side: str,
    price: int,
    qty: int,
    time_in_force: str = "gtc",
    post_only: bool = False,
) -> OrderIntent:
    norm_side = str(side or "").strip().lower()
    if norm_side not in ("yes", "no"):
        raise TradingDomainError("Side must be yes or no")
    tif = (time_in_force or "gtc").strip().lower()
    if tif not in ("gtc", "ioc", "fok"):
        raise TradingDomainError("Time in force must be gtc, ioc, or fok")
    if post_only and tif != "gtc":
        raise TradingDomainError("Post-only orders must use good-til-cancelled (gtc)")
    if not (MIN_PRICE <= price <= MAX_PRICE):
        raise TradingDomainError("Price must be between 1 and 99 RWF")
    if not (1 <= qty <= MAX_QTY):
        raise TradingDomainError(f"Quantity must be between 1 and {MAX_QTY}")
    return OrderIntent(
        side=norm_side,  # type: ignore[arg-type]
        price=int(price),
        qty=int(qty),
        time_in_force=tif,
        post_only=bool(post_only),
    )


def calculate_reserved_cash(
    open_orders: Iterable[RestingOrderSnapshot],
    positions_by_market: Mapping[int, PositionSnapshot],
    fee: int,
) -> int:
    """Cash locked by open orders, netting cover from opposite-side positions highest-price first."""
    total = 0
    cover: dict[tuple[int, str], int] = {}
    for o in open_orders:
        key = (o.market_id, o.side)
        if key not in cover:
            pos = positions_by_market.get(o.market_id, PositionSnapshot())
            cover[key] = pos.no if o.side == "yes" else pos.yes
        closing = min(cover[key], o.remaining)
        cover[key] -= closing
        total += (o.remaining - closing) * (o.price + fee)
    return total


def calculate_netted_position(
    pos: PositionSnapshot,
    side: str,
    price: int,
    qty: int,
    fee: int,
) -> NettingResult:
    """Apply one side of a fill and net any YES/NO pairs at 100 RWF payout."""
    cost = price * qty
    charge = fee * qty
    new_yes = pos.yes + (qty if side == "yes" else 0)
    new_no = pos.no + (qty if side == "no" else 0)
    yes_cost = pos.yes_cost_total
    no_cost = pos.no_cost_total
    yes_fee = pos.yes_fee_total
    no_fee = pos.no_fee_total
    if side == "yes":
        if pos.yes == 0:
            yes_cost = cost
            yes_fee = charge
        else:
            if yes_cost is not None:
                yes_cost += cost
            if yes_fee is not None:
                yes_fee += charge
    else:
        if pos.no == 0:
            no_cost = cost
            no_fee = charge
        else:
            if no_cost is not None:
                no_cost += cost
            if no_fee is not None:
                no_fee += charge
    pairs = min(new_yes, new_no)
    rem_yes = new_yes - pairs
    rem_no = new_no - pairs
    if pairs > 0:
        if rem_yes == 0:
            yes_cost = 0
            yes_fee = 0
        else:
            if yes_cost is not None:
                yes_cost = max(0, yes_cost - round(yes_cost * pairs / new_yes))
            if yes_fee is not None:
                yes_fee = max(0, yes_fee - round(yes_fee * pairs / new_yes))
        if rem_no == 0:
            no_cost = 0
            no_fee = 0
        else:
            if no_cost is not None:
                no_cost = max(0, no_cost - round(no_cost * pairs / new_no))
            if no_fee is not None:
                no_fee = max(0, no_fee - round(no_fee * pairs / new_no))
    else:
        if rem_yes == 0:
            yes_cost = 0
            yes_fee = 0
        if rem_no == 0:
            no_cost = 0
            no_fee = 0
    back = pairs * PAYOUT
    return NettingResult(
        rem_yes=rem_yes,
        rem_no=rem_no,
        yes_cost_total=yes_cost,
        no_cost_total=no_cost,
        yes_fee_total=yes_fee,
        no_fee_total=no_fee,
        netted_pairs=pairs,
        netting_proceeds=back,
        cost=cost,
        fee_charge=charge,
        net_balance_delta=back - cost - charge,
    )


def calculate_quote_buy(
    bids: Iterable[BookLevel],
    *,
    market_id: int,
    side: str,
    amount: int,
    max_price: int,
    fee: int,
) -> OrderQuote:
    norm_side = side if side in ("yes", "no") else ""
    if not norm_side:
        raise TradingDomainError("Side must be yes or no")
    if amount < 100:
        raise TradingDomainError("Amount must be at least 100 RWF")
    if not MIN_PRICE <= max_price <= MAX_PRICE:
        raise TradingDomainError("Maximum price must be between 1 and 99 RWF")

    remaining_budget = amount
    contracts = 0
    cost = 0
    fee_total = 0
    for level in bids:
        ask = PAYOUT - level.price
        if ask > max_price:
            continue
        qty = min(level.qty, remaining_budget // (ask + fee))
        if not qty:
            continue
        contracts += qty
        cost += qty * ask
        fee_total += qty * fee
        remaining_budget -= qty * (ask + fee)
    gross = contracts * PAYOUT
    return OrderQuote(
        market_id=market_id,
        side=norm_side,  # type: ignore[arg-type]
        amount=amount,
        max_price=max_price,
        contracts=contracts,
        average_price=round(cost / contracts, 2) if contracts else None,
        estimated_cost=cost + fee_total,
        max_cost=contracts * (max_price + fee),
        fee=fee_total,
        payout=gross,
        profit=gross - cost - fee_total,
    )


def calculate_quote_cashout(
    bids: Iterable[BookLevel],
    *,
    market_id: int,
    side: str,
    held: int,
    qty: int,
    fee: int,
) -> CashoutQuote:
    norm_side = side if side in ("yes", "no") else ""
    if not norm_side:
        raise TradingDomainError("Side must be yes or no")
    if not 1 <= qty <= MAX_QTY:
        raise TradingDomainError(f"Quantity must be between 1 and {MAX_QTY}")
    if qty > held:
        raise TradingDomainError("You cannot cash out more contracts than you hold")

    remaining = qty
    contracts = 0
    proceeds = 0
    fee_total = 0
    for level in bids:
        filled = min(remaining, level.qty)
        contracts += filled
        remaining -= filled
        proceeds += filled * max(0, level.price - fee)
        fee_total += filled * fee
        if not remaining:
            break
    return CashoutQuote(
        market_id=market_id,
        side=norm_side,  # type: ignore[arg-type]
        requested=qty,
        contracts=contracts,
        average_price=round(proceeds / contracts, 2) if contracts else None,
        fee=fee_total,
        receive=proceeds,
        unfilled=qty - contracts,
    )


def calculate_sibling_bounds(
    siblings: Iterable[SiblingQuoteSummary],
    fee: int,
) -> SiblingBounds | None:
    sib_list = list(siblings)
    if not sib_list:
        return None
    sibling_yes_lower_sum = 0
    sibling_yes_upper_sum = 0
    for sib in sib_list:
        if sib.best_yes is not None:
            sibling_yes_lower_sum += max(0, int(sib.best_yes) - fee)
        if sib.best_no is not None:
            sibling_yes_upper_sum += min(PAYOUT, (PAYOUT - int(sib.best_no)) + fee)
        else:
            sibling_yes_upper_sum += PAYOUT

    max_yes_bid = 0 if sibling_yes_lower_sum > PAYOUT else min(99, (PAYOUT - sibling_yes_lower_sum) + fee)
    max_no_bid = min(99, sibling_yes_upper_sum + fee)
    return SiblingBounds(
        sibling_count=len(sib_list),
        sibling_yes_lower_sum=sibling_yes_lower_sum,
        sibling_yes_upper_sum=sibling_yes_upper_sum,
        max_yes_bid=max_yes_bid,
        max_no_bid=max_no_bid,
    )


def compute_liquidity_quote_plan(
    *,
    fair_price: int,
    spread: int,
    size: int,
    inventory_cap: int,
    max_loss: int,
    loss_used: int,
    cash_left: int,
    pos_yes: int,
    pos_no: int,
    fee: int,
    max_order_size: int | None = None,
    max_yes_bid: int | None = None,
    max_no_bid: int | None = None,
) -> LiquidityQuotePlan:
    """Compute balanced YES and NO quotes simultaneously within loss limit, cap, cash, and event no-arb bounds."""
    net_yes = pos_yes - pos_no
    skew = round(net_yes * spread / max(1, inventory_cap))
    lower_fair = 1 + spread // 2
    upper_fair = 99 - (spread - spread // 2)
    effective_fair = max(lower_fair, min(upper_fair, fair_price - skew))
    yes_bid = effective_fair - spread // 2
    no_bid = PAYOUT - effective_fair - (spread - spread // 2)
    if not 1 <= yes_bid <= 99 or not 1 <= no_bid <= 99 or yes_bid + no_bid >= PAYOUT:
        raise TradingDomainError("Liquidity prices must leave a positive spread")

    target_size = min(size, max_order_size) if max_order_size is not None else size
    want_y = min(target_size, max(0, inventory_cap - pos_yes))
    want_n = min(target_size, max(0, inventory_cap - pos_no))

    arb_skip_notes: list[str] = []
    if max_yes_bid is not None and yes_bid > max_yes_bid:
        if max_yes_bid < 1:
            want_y = 0
            arb_skip_notes.append("YES bid omitted to preserve event no-arbitrage bounds")
        else:
            yes_bid = int(max_yes_bid)
            arb_skip_notes.append(f"YES bid capped at {yes_bid} RWF for event no-arbitrage coherence")
    if max_no_bid is not None and no_bid > max_no_bid:
        if max_no_bid < 1:
            want_n = 0
            arb_skip_notes.append("NO bid omitted to preserve event no-arbitrage bounds")
        else:
            no_bid = int(max_no_bid)
            arb_skip_notes.append(f"NO bid capped at {no_bid} RWF for event no-arbitrage coherence")

    close_y = min(want_y, pos_no)
    close_n = min(want_n, pos_yes)
    need_add_y = max(0, want_y - close_y)
    need_add_n = max(0, want_n - close_n)

    risk_left = max(0, max_loss - loss_used)
    budget = max(0, min(risk_left, cash_left))
    unit_y = yes_bid + fee
    unit_n = no_bid + fee

    total_need = need_add_y * unit_y + need_add_n * unit_n
    if total_need <= budget:
        add_y = need_add_y
        add_n = need_add_n
    elif need_add_y > 0 and need_add_n > 0:
        ratio = budget / total_need if total_need > 0 else 0.0
        add_y = min(need_add_y, int(need_add_y * ratio))
        add_n = min(need_add_n, int(need_add_n * ratio))
        if budget >= unit_y + unit_n:
            if add_y == 0:
                add_y = 1
            if add_n == 0:
                add_n = 1
            while add_y * unit_y + add_n * unit_n > budget:
                if add_y >= add_n and add_y > 1:
                    add_y -= 1
                elif add_n > 1:
                    add_n -= 1
                else:
                    break
        rem = budget - (add_y * unit_y + add_n * unit_n)
        while True:
            placed = False
            sides = (("yes", unit_y), ("no", unit_n)) if add_y <= add_n else (("no", unit_n), ("yes", unit_y))
            for s_name, u_cost in sides:
                if s_name == "yes" and add_y < need_add_y and rem >= u_cost:
                    add_y += 1
                    rem -= u_cost
                    placed = True
                    break
                if s_name == "no" and add_n < need_add_n and rem >= u_cost:
                    add_n += 1
                    rem -= u_cost
                    placed = True
                    break
            if not placed:
                break
    elif need_add_y > 0:
        add_y = min(need_add_y, budget // unit_y)
        add_n = 0
    elif need_add_n > 0:
        add_y = 0
        add_n = min(need_add_n, budget // unit_n)
    else:
        add_y = 0
        add_n = 0

    yes_qty = close_y + add_y
    no_qty = close_n + add_n
    reserved_risk = add_y * unit_y + add_n * unit_n

    yes_cost = yes_qty * unit_y
    no_cost = no_qty * unit_n
    projected_yes_loss = loss_used + add_y * unit_y
    projected_no_loss = loss_used + add_n * unit_n

    skip_reasons: list[str] = []
    if want_y <= 0:
        if pos_yes >= inventory_cap:
            skip_reasons.append(f"YES inventory cap reached ({pos_yes}/{inventory_cap})")
        else:
            skip_reasons.extend(n for n in arb_skip_notes if "YES" in n)
    elif yes_qty == 0:
        if risk_left < unit_y:
            skip_reasons.append(f"YES skipped: loss limit headroom exhausted ({risk_left} RWF left)")
        elif cash_left < unit_y:
            skip_reasons.append(f"YES skipped: insufficient LP collateral ({cash_left} RWF left)")
    if want_n <= 0:
        if pos_no >= inventory_cap:
            skip_reasons.append(f"NO inventory cap reached ({pos_no}/{inventory_cap})")
        else:
            skip_reasons.extend(n for n in arb_skip_notes if "NO" in n)
    elif no_qty == 0:
        if risk_left < unit_n:
            skip_reasons.append(f"NO skipped: loss limit headroom exhausted ({risk_left} RWF left)")
        elif cash_left < unit_n:
            skip_reasons.append(f"NO skipped: insufficient LP collateral ({cash_left} RWF left)")

    warning = None
    if yes_qty < target_size or no_qty < target_size:
        if yes_qty == 0 and no_qty == 0:
            detail = "; ".join(skip_reasons) or "Zero affordable quote quantity under current limits"
            warning = f"Cannot quote both sides: {detail}"
        elif yes_qty == 0 or no_qty == 0:
            detail = "; ".join(skip_reasons) or f"Only one side affordable (YES {yes_qty}, NO {no_qty})"
            warning = f"Cannot quote both sides ({detail})"
        else:
            warning = (
                f"Quotes scaled from target {target_size} to YES {yes_qty} / NO {no_qty} "
                f"to stay within {budget:,} RWF headroom"
            )

    return LiquidityQuotePlan(
        fair_price=fair_price,
        spread=spread,
        requested_size=size,
        effective_fair_price=effective_fair,
        skew=skew,
        yes_bid=yes_bid,
        no_bid=no_bid,
        ask_yes=PAYOUT - no_bid,
        ask_no=PAYOUT - yes_bid,
        target_size=target_size,
        yes_qty=yes_qty,
        no_qty=no_qty,
        yes_cost=yes_cost,
        no_cost=no_cost,
        projected_yes_loss=projected_yes_loss,
        projected_no_loss=projected_no_loss,
        reserved_risk=reserved_risk,
        risk_left=risk_left,
        cash_left=cash_left,
        budget=budget,
        warning=warning,
        skip_reasons=tuple(skip_reasons),
        arb_adjustments=tuple(arb_skip_notes),
    )


__all__ = [
    "calculate_netted_position",
    "calculate_quote_buy",
    "calculate_quote_cashout",
    "calculate_reserved_cash",
    "calculate_sibling_bounds",
    "compute_liquidity_quote_plan",
    "nba_game_is_halted",
    "nba_game_window_allows_quote",
    "opposite_side",
    "validate_order_intent",
]
