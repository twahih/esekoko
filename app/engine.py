"""Order book, collateral and settlement for binary contracts.

A contract pays 100 RWF if its side (YES or NO) wins. Every order is a BUY of
YES or of NO. Two orders match when their prices add up to at least 100: the
pair is fully funded, so the exchange never takes the other side. Selling YES
is buying NO; holding one of each is netted at once and pays back 100 RWF.

Guarantee: a user's balance always covers everything their open orders could
cost (`reserved`), so fills can never push a balance below zero.

Every function here must be called inside `db.tx`.
"""
import re
import time
import datetime as dt

from .db import post

PAYOUT = 100
MAX_QTY = 10_000
MAX_OPEN_ORDERS = 100


class TradeError(Exception):
    pass


def nba_game_quote_allowed(con, market_id, now=None):
    """Keep maker quotes inside the same source freshness and game-time window as users."""
    now = time.time() if now is None else now
    game = con.execute(
        "SELECT g.status,g.status_text,g.live_minute,g.last_updated,g.start_time "
        "FROM market_links ml JOIN games g ON g.id=ml.entity_id "
        "WHERE ml.market_id=? AND ml.entity_type='game' LIMIT 1",
        (market_id,)).fetchone()
    if not game:
        return True
    if nba_game_halted(game["status"], game["status_text"]):
        return False
    if game["status"] in ("upcoming", "scheduled"):
        raw_start = game["start_time"]
        if raw_start is None:
            return False
        try:
            start = float(raw_start)
        except (TypeError, ValueError):
            try:
                parsed = dt.datetime.fromisoformat(str(raw_start).replace("Z", "+00:00"))
            except ValueError:
                return False
            if parsed.tzinfo is None:
                parsed = parsed.replace(tzinfo=dt.timezone.utc)
            start = parsed.timestamp()
        return start > now
    if game["status"] != "live" or not game["last_updated"] \
            or now - game["last_updated"] > 45:
        return False

    text = " ".join((game["status_text"] or "", game["live_minute"] or "")).lower()
    if re.search(r"\b(?:overtime|ot)\b", text):
        return False
    fourth = bool(re.search(r"\b(?:4(?:th)?\s*(?:quarter|qtr|q)|q4)\b", text))
    if not fourth:
        return True
    clock = re.search(r"\b(\d{1,2}):([0-5]\d)\b", text)
    if not clock:
        return False
    return int(clock.group(1)) * 60 + int(clock.group(2)) > 120


def nba_game_halted(status, status_text=None):
    """A provider postponement or cancellation requires an explicit admin reopen."""
    state = " ".join((status or "", status_text or "")).lower()
    return bool(re.search(r"\b(?:postponed|cancelled|canceled|abandoned)\b", state))


def other(side):
    return "no" if side == "yes" else "yes"


def position(con, user_id, market_id):
    row = con.execute("SELECT yes, no FROM positions WHERE user_id=? AND market_id=?",
                      (user_id, market_id)).fetchone()
    return {"yes": row["yes"], "no": row["no"]} if row else {"yes": 0, "no": 0}


def reserved(con, user_id, fee):
    """Cash locked by open orders.

    Contracts that would close an opposite holding need no cash (netting returns
    100, more than they cost). The highest-priced orders fill first, so they use
    that cover first; every contract beyond it locks its limit price.
    """
    rows = con.execute(
        "SELECT market_id, side, price, remaining FROM orders WHERE user_id=? AND status='open' "
        "ORDER BY market_id, side, price DESC, id", (user_id,)).fetchall()
    total, cover = 0, {}
    for o in rows:
        key = (o["market_id"], o["side"])
        if key not in cover:
            cover[key] = position(con, user_id, o["market_id"])[other(o["side"])]
        closing = min(cover[key], o["remaining"])
        cover[key] -= closing
        total += (o["remaining"] - closing) * (o["price"] + fee)
    return total


def _take(con, user_id, market_id, side, price, qty, fee, ref):
    """Charge one side of a fill, update the position and net any YES/NO pairs."""
    pos = position(con, user_id, market_id)
    pos[side] += qty
    pairs = min(pos["yes"], pos["no"])
    pos = {s: n - pairs for s, n in pos.items()}
    con.execute("INSERT INTO positions (user_id, market_id, yes, no) VALUES (?,?,?,?) "
                "ON CONFLICT(user_id, market_id) DO UPDATE SET yes=excluded.yes, no=excluded.no",
                (user_id, market_id, pos["yes"], pos["no"]))
    cost, back, charge = price * qty, pairs * PAYOUT, fee * qty
    maker = con.execute(
        "SELECT max_loss FROM market_makers WHERE market_id=? AND user_id=?",
        (market_id, user_id)).fetchone()
    post(con, cost, "trade", account="collateral", ref=ref)
    post(con, -back, "netting", account="collateral", ref=ref)
    post(con, charge, "fee", account="fees", ref=ref)
    # One balance update, so netting proceeds can pay for the trade that creates them.
    con.execute("UPDATE users SET balance = balance + ? WHERE id=?", (back - cost - charge, user_id))
    for amount, kind in ((-cost, "trade"), (back, "netting"), (-charge, "fee")):
        if amount:
            con.execute("INSERT INTO ledger (user_id, account, amount, kind, ref, created) "
                        "VALUES (?,'user',?,?,?,?)", (user_id, amount, kind, ref, time.time()))
    if maker:
        risk = worst_case_loss(con, user_id, market_id)
        if risk > maker["max_loss"]:
            raise TradeError("Liquidity bot reached its market loss limit")
        con.execute("UPDATE market_makers SET loss_used=? WHERE market_id=?", (risk, market_id))


def place_order(con, user_id, market_id, side, price, qty, fee, time_in_force="gtc"):
    if side not in ("yes", "no"):
        raise TradeError("Side must be yes or no")
    if time_in_force not in ("gtc", "ioc"):
        raise TradeError("Time in force must be gtc or ioc")
    if not (1 <= price <= 99):
        raise TradeError("Price must be between 1 and 99 RWF")
    if not (1 <= qty <= MAX_QTY):
        raise TradeError(f"Quantity must be between 1 and {MAX_QTY}")
    market = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
    if not market or market["status"] != "open" or market["closes_at"] <= time.time():
        raise TradeError("This market is closed to trading")
    open_count = con.execute("SELECT COUNT(*) FROM orders WHERE user_id=? AND status='open'",
                             (user_id,)).fetchone()[0]
    if open_count >= MAX_OPEN_ORDERS:
        raise TradeError("Too many open orders; cancel some first")

    # No self-trading: cancel the user's own orders that this one would cross.
    con.execute("UPDATE orders SET status='cancelled' WHERE user_id=? AND market_id=? AND side=? "
                "AND status='open' AND price >= ?", (user_id, market_id, other(side), PAYOUT - price))

    order_id = con.execute(
        "INSERT INTO orders (user_id, market_id, side, price, qty, remaining, created) "
        "VALUES (?,?,?,?,?,?,?)", (user_id, market_id, side, price, qty, qty, time.time())).lastrowid
    balance = con.execute("SELECT balance FROM users WHERE id=?", (user_id,)).fetchone()[0]
    if reserved(con, user_id, fee) > balance:
        raise TradeError("Not enough available balance")  # rolls back the whole transaction

    remaining, fills = qty, []
    makers = con.execute(
        "SELECT * FROM orders WHERE market_id=? AND side=? AND status='open' AND price >= ? "
        "ORDER BY price DESC, id", (market_id, other(side), PAYOUT - price)).fetchall()
    for m in makers:
        if not remaining:
            break
        n = min(remaining, m["remaining"])
        remaining -= n
        my_price = PAYOUT - m["price"]  # the resting order sets the price
        for oid, left in ((m["id"], m["remaining"] - n), (order_id, remaining)):
            con.execute("UPDATE orders SET remaining=?, status=? WHERE id=?",
                        (left, "open" if left else "filled", oid))
        ref = f"order:{order_id}"
        _take(con, m["user_id"], market_id, m["side"], m["price"], n, fee, ref)
        _take(con, user_id, market_id, side, my_price, n, fee, ref)
        con.execute("INSERT INTO trades (market_id, yes_price, qty, taker_order, maker_order, created) "
                    "VALUES (?,?,?,?,?,?)",
                    (market_id, my_price if side == "yes" else m["price"], n, order_id, m["id"], time.time()))
        fills.append({"qty": n, "price": my_price})
    cancelled = remaining if time_in_force == "ioc" else 0
    if cancelled:
        con.execute("UPDATE orders SET remaining=0, status='cancelled' WHERE id=?", (order_id,))
        remaining = 0
    maker = con.execute(
        "SELECT max_loss FROM market_makers WHERE market_id=? AND user_id=?",
        (market_id, user_id)).fetchone()
    if maker:
        risk = worst_case_loss(con, user_id, market_id)
        reserved_risk = liquidity_risk_reserved(con, user_id, market_id, fee)
        if risk + reserved_risk > maker["max_loss"]:
            raise TradeError("Liquidity bot reached its market loss limit")
        con.execute("UPDATE market_makers SET loss_used=? WHERE market_id=?", (risk, market_id))
    return {"order_id": order_id, "filled": qty - remaining - cancelled,
            "resting": remaining, "cancelled": cancelled, "fills": fills}


def cancel_order(con, user_id, order_id):
    cur = con.execute("UPDATE orders SET status='cancelled' WHERE id=? AND user_id=? AND status='open'",
                      (order_id, user_id))
    if cur.rowcount != 1:
        raise TradeError("No open order to cancel")


def cancel_all(con, user_id):
    con.execute("UPDATE orders SET status='cancelled' WHERE user_id=? AND status='open'", (user_id,))


def resolve(con, market_id, outcome, evidence):
    """Settle once. 'void' pays 50 RWF to every contract on either side."""
    if outcome not in ("yes", "no", "void"):
        raise TradeError("Outcome must be yes, no or void")
    if not evidence.strip():
        raise TradeError("Record the source that settles this market")
    market = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
    if not market or market["status"] != "open":
        raise TradeError("Market is missing or already settled")
    event = con.execute(
        "SELECT mutually_exclusive FROM events WHERE id=?", (market["event_id"],)
    ).fetchone() if market["event_id"] is not None else None
    if outcome == "yes" and event and event["mutually_exclusive"]:
        settled = con.execute(
            "SELECT 1 FROM markets WHERE event_id=? AND id<>? AND status='settled' "
            "AND outcome='yes' LIMIT 1", (market["event_id"], market_id)).fetchone()
        if settled:
            raise TradeError("Another market in this event has already been settled")
        siblings = con.execute(
            "SELECT id FROM markets WHERE event_id=? AND id<>? AND status='open'",
            (market["event_id"], market_id)).fetchall()
    else:
        siblings = []

    _settle_market(con, market_id, outcome, evidence.strip())
    for sibling in siblings:
        _settle_market(con, sibling["id"], "no", evidence.strip())


def _settle_market(con, market_id, outcome, evidence):
    con.execute("UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'", (market_id,))
    for p in con.execute("SELECT * FROM positions WHERE market_id=?", (market_id,)).fetchall():
        due = (p["yes"] + p["no"]) * 50 if outcome == "void" else p[outcome] * PAYOUT
        post(con, -due, "settlement", account="collateral", ref=f"market:{market_id}")
        post(con, due, "settlement", user_id=p["user_id"], ref=f"market:{market_id}")
    con.execute("DELETE FROM positions WHERE market_id=?", (market_id,))
    status = "voided" if outcome == "void" else "settled"
    con.execute("UPDATE markets SET status=?, outcome=?, evidence=? WHERE id=?",
                (status, outcome, evidence, market_id))


def book(con, market_id):
    """Resting bids per side, best first: {'yes': [[price, qty]], 'no': [...]}"""
    return {side: [[r[0], r[1]] for r in con.execute(
        "SELECT price, SUM(remaining) FROM orders WHERE market_id=? AND side=? AND status='open' "
        "GROUP BY price ORDER BY price DESC LIMIT 8", (market_id, side))]
        for side in ("yes", "no")}


def quote_buy(con, market_id, side, amount, max_price, fee, user_id=None):
    """Walk contra-side bids without changing the order book."""
    if side not in ("yes", "no"):
        raise TradeError("Side must be yes or no")
    if amount < 100:
        raise TradeError("Amount must be at least 100 RWF")
    if not 1 <= max_price <= 99:
        raise TradeError("Maximum price must be between 1 and 99 RWF")
    market = con.execute("SELECT status, closes_at FROM markets WHERE id=?", (market_id,)).fetchone()
    if not market or market["status"] != "open" or market["closes_at"] <= time.time():
        raise TradeError("This market is closed to trading")
    sql = ("SELECT price, SUM(remaining) AS qty FROM orders "
           "WHERE market_id=? AND side=? AND status='open'")
    args = [market_id, other(side)]
    if user_id is not None:
        sql += " AND user_id<>?"
        args.append(user_id)
    sql += " GROUP BY price ORDER BY price DESC"

    budget_qty = amount // (max_price + fee)
    remaining = budget_qty
    contracts, cost, fee_total = 0, 0, 0
    for bid, depth in con.execute(sql, args):
        ask = PAYOUT - bid
        if ask > max_price:
            continue
        qty = min(remaining, depth)
        if not qty:
            break
        contracts += qty
        remaining -= qty
        cost += qty * ask
        fee_total += qty * fee
    gross = contracts * PAYOUT
    return {
        "market_id": market_id, "side": side, "amount": amount,
        "max_price": max_price, "contracts": contracts,
        "average_price": round(cost / contracts, 2) if contracts else None,
        "estimated_cost": cost + fee_total, "max_cost": contracts * (max_price + fee),
        "fee": fee_total, "payout": gross,
        "profit": gross - cost - fee_total,
    }


def quote_cashout(con, user_id, market_id, side, qty, fee):
    """Estimate sale proceeds from opposite-side bids, excluding the user's orders."""
    if side not in ("yes", "no"):
        raise TradeError("Side must be yes or no")
    if not 1 <= qty <= MAX_QTY:
        raise TradeError(f"Quantity must be between 1 and {MAX_QTY}")
    market = con.execute("SELECT status, closes_at FROM markets WHERE id=?", (market_id,)).fetchone()
    if not market or market["status"] != "open" or market["closes_at"] <= time.time():
        raise TradeError("This market is closed to trading")
    held = position(con, user_id, market_id)[side]
    if qty > held:
        raise TradeError("You cannot cash out more contracts than you hold")
    rows = con.execute(
        "SELECT price, SUM(remaining) AS qty FROM orders "
        "WHERE market_id=? AND side=? AND status='open' AND user_id<>? "
        "GROUP BY price ORDER BY price DESC", (market_id, side, user_id)).fetchall()
    remaining, contracts, proceeds, fee_total = qty, 0, 0, 0
    for bid, depth in rows:
        filled = min(remaining, depth)
        contracts += filled
        remaining -= filled
        proceeds += filled * max(0, bid - fee)
        fee_total += filled * fee
        if not remaining:
            break
    return {
        "market_id": market_id, "side": side, "requested": qty,
        "contracts": contracts, "average_price": round(proceeds / contracts, 2) if contracts else None,
        "fee": fee_total, "receive": proceeds, "unfilled": qty - contracts,
    }


def worst_case_loss(con, user_id, market_id):
    """Net market cash outflow less returns and any guaranteed contract value."""
    spent, returned = con.execute(
        "SELECT COALESCE(SUM(CASE WHEN l.kind IN ('trade','fee') AND l.amount<0 THEN -l.amount ELSE 0 END),0), "
        "COALESCE(SUM(CASE WHEN l.kind IN ('netting','settlement') AND l.amount>0 THEN l.amount ELSE 0 END),0) "
        "FROM ledger l WHERE l.user_id=? AND l.account='user' AND l.ref IN "
        "(SELECT 'order:' || id FROM orders WHERE market_id=? UNION "
        "SELECT 'market:' || ?)",
        (user_id, market_id, market_id)).fetchone()
    pos = position(con, user_id, market_id)
    guaranteed = min(pos["yes"], pos["no"]) * PAYOUT
    return max(0, spent - returned - guaranteed)


def liquidity_risk_reserved(con, user_id, market_id, fee):
    """Reserve only the part of maker orders that can add to worst-case loss."""
    rows = con.execute(
        "SELECT side, price, remaining FROM orders WHERE user_id=? AND market_id=? AND status='open' "
        "ORDER BY side, price DESC, id", (user_id, market_id)).fetchall()
    cover = {side: position(con, user_id, market_id)[other(side)] for side in ("yes", "no")}
    risk = 0
    for row in rows:
        closing = min(cover[row["side"]], row["remaining"])
        cover[row["side"]] -= closing
        risk += (row["remaining"] - closing) * (row["price"] + fee)
    return risk


def refresh_liquidity(con, market_id, fee):
    """Maintain bounded, funded house bids using the ordinary matching engine."""
    enabled = con.execute("SELECT value FROM meta WHERE key='liquidity_bot_enabled'").fetchone()[0]
    config = con.execute("SELECT * FROM market_makers WHERE market_id=?", (market_id,)).fetchone()
    if enabled != "1" or not config:
        return
    market = con.execute("SELECT status, closes_at FROM markets WHERE id=?", (market_id,)).fetchone()
    if not market or market["status"] != "open" or market["closes_at"] <= time.time() \
            or not nba_game_quote_allowed(con, market_id):
        con.execute("UPDATE orders SET status='cancelled' WHERE user_id=? AND market_id=? AND status='open'",
                    (config["user_id"], market_id))
        return

    bot_id = config["user_id"]
    con.execute("UPDATE orders SET status='cancelled' WHERE user_id=? AND market_id=? AND status='open'",
                (bot_id, market_id))
    inventory = position(con, bot_id, market_id)
    net_yes = inventory["yes"] - inventory["no"]
    skew = round(net_yes * config["spread"] / config["inventory_cap"])
    lower_fair = 1 + config["spread"] // 2
    upper_fair = 99 - (config["spread"] - config["spread"] // 2)
    fair_price = max(lower_fair, min(upper_fair, config["fair_price"] - skew))
    yes_bid = fair_price - config["spread"] // 2
    no_bid = PAYOUT - fair_price - (config["spread"] - config["spread"] // 2)
    # Do not quote through the configured fair value at the price boundaries.
    if not 1 <= yes_bid <= 99 or not 1 <= no_bid <= 99 or yes_bid + no_bid >= PAYOUT:
        raise TradeError("Liquidity prices must leave a positive spread")
    risk_left = config["max_loss"] - worst_case_loss(con, bot_id, market_id)
    cash_left = con.execute("SELECT balance FROM users WHERE id=?", (bot_id,)).fetchone()[0]
    cash_left -= reserved(con, bot_id, fee)

    for side, price in (("yes", yes_bid), ("no", no_bid)):
        pos = position(con, bot_id, market_id)
        exposure = pos[side]
        qty = min(config["size"], config["inventory_cap"] - exposure)
        closes = min(pos[other(side)], qty)
        addable = max(0, min(risk_left, cash_left) // (price + fee))
        affordable = closes + addable
        qty = min(qty, affordable)
        if qty <= 0:
            continue
        place_order(con, bot_id, market_id, side, price, qty, fee)
        # Crossed user orders can consume part of this quote immediately.
        risk_left = config["max_loss"] - worst_case_loss(con, bot_id, market_id)
        risk_left -= liquidity_risk_reserved(con, bot_id, market_id, fee)
        cash_left = con.execute("SELECT balance FROM users WHERE id=?", (bot_id,)).fetchone()[0]
        cash_left -= reserved(con, bot_id, fee)
