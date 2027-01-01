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
import threading
import time
import datetime as dt

from .db import post
from . import push

PAYOUT = 100
MAX_QTY = 10_000
MAX_OPEN_ORDERS = 100
MAX_BOT_OPEN_ORDERS = 2_000

_TABLE_COLS_LOCK = threading.Lock()
_TABLE_COLS_CACHE: dict[tuple[str, str], frozenset[str]] = {}


def clear_table_columns_cache(db_path: str | None = None) -> None:
    """Clear cached table column metadata (globally or for a single DB path)."""
    with _TABLE_COLS_LOCK:
        if db_path is None:
            _TABLE_COLS_CACHE.clear()
            return
        target = str(db_path)
        for key in [k for k in _TABLE_COLS_CACHE if k[0] == target]:
            _TABLE_COLS_CACHE.pop(key, None)


def _table_columns(con, table: str) -> frozenset[str]:
    """Return cached column names for `table` without repeating PRAGMA table_info on every order/fill."""
    per_con = getattr(con, "_table_cols_cache", None)
    if isinstance(per_con, dict) and table in per_con:
        return per_con[table]
    dialect = getattr(con, "dialect", "sqlite")
    db_path = getattr(con, "_db_path", None)
    cache_key: tuple[str, str] | None = None
    if dialect == "postgres":
        cache_key = ("postgres", table)
    elif db_path and str(db_path) != ":memory:":
        cache_key = (str(db_path), table)
    if cache_key is not None:
        with _TABLE_COLS_LOCK:
            cached = _TABLE_COLS_CACHE.get(cache_key)
        if cached is not None:
            if isinstance(per_con, dict):
                per_con[table] = cached
            return cached
    if dialect == "postgres":
        rows = con.execute(
            "SELECT column_name AS name FROM information_schema.columns "
            "WHERE table_schema = current_schema() AND table_name = ?",
            (table,),
        ).fetchall()
    else:
        rows = con.execute(f"PRAGMA table_info({table})").fetchall()
    cols = frozenset(r["name"] for r in rows)
    if cache_key is not None:
        with _TABLE_COLS_LOCK:
            _TABLE_COLS_CACHE[cache_key] = cols
    if isinstance(per_con, dict):
        per_con[table] = cols
    return cols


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
    row = con.execute(
        "SELECT * FROM positions WHERE user_id=? AND market_id=?",
        (user_id, market_id)).fetchone()
    if not row:
        return {
            "yes": 0, "no": 0,
            "yes_cost_total": 0, "no_cost_total": 0,
        }
    return {
        "yes": row["yes"],
        "no": row["no"],
        "yes_cost_total": row["yes_cost_total"],
        "no_cost_total": row["no_cost_total"],
    }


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
    existing_row = con.execute(
        "SELECT * FROM positions WHERE user_id=? AND market_id=?",
        (user_id, market_id)).fetchone()
    pos = {
        "yes": existing_row["yes"] if existing_row else 0,
        "no": existing_row["no"] if existing_row else 0,
        "yes_cost_total": existing_row["yes_cost_total"] if existing_row else 0,
        "no_cost_total": existing_row["no_cost_total"] if existing_row else 0,
    }
    ekeys = set(existing_row.keys()) if existing_row else set()
    cost, charge = price * qty, fee * qty
    new_yes = pos["yes"] + (qty if side == "yes" else 0)
    new_no = pos["no"] + (qty if side == "no" else 0)
    yes_cost = pos["yes_cost_total"]
    no_cost = pos["no_cost_total"]
    yes_fee = (existing_row["yes_fee_total"] if "yes_fee_total" in ekeys else None) if existing_row else 0
    no_fee = (existing_row["no_fee_total"] if "no_fee_total" in ekeys else None) if existing_row else 0
    if side == "yes":
        if pos["yes"] == 0:
            yes_cost = cost
            yes_fee = charge
        else:
            if yes_cost is not None:
                yes_cost += cost
            if yes_fee is not None:
                yes_fee += charge
    else:
        if pos["no"] == 0:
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
    pos_cols = _table_columns(con, "positions")
    if "yes_fee_total" in pos_cols and "no_fee_total" in pos_cols:
        con.execute(
            "INSERT INTO positions (user_id, market_id, yes, no, yes_cost_total, no_cost_total, yes_fee_total, no_fee_total) "
            "VALUES (?,?,?,?,?,?,?,?) "
            "ON CONFLICT(user_id, market_id) DO UPDATE SET "
            "yes=excluded.yes, no=excluded.no, "
            "yes_cost_total=excluded.yes_cost_total, no_cost_total=excluded.no_cost_total, "
            "yes_fee_total=excluded.yes_fee_total, no_fee_total=excluded.no_fee_total",
            (user_id, market_id, rem_yes, rem_no, yes_cost, no_cost, yes_fee, no_fee))
    else:
        con.execute(
            "INSERT INTO positions (user_id, market_id, yes, no, yes_cost_total, no_cost_total) "
            "VALUES (?,?,?,?,?,?) "
            "ON CONFLICT(user_id, market_id) DO UPDATE SET "
            "yes=excluded.yes, no=excluded.no, "
            "yes_cost_total=excluded.yes_cost_total, no_cost_total=excluded.no_cost_total",
            (user_id, market_id, rem_yes, rem_no, yes_cost, no_cost))
    back = pairs * PAYOUT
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


SUPPORTED_CONTRACT_TYPES = (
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


def place_order(con, user_id, market_id, side, price, qty, fee, time_in_force="gtc", post_only=False):
    if side not in ("yes", "no"):
        raise TradeError("Side must be yes or no")
    tif = (time_in_force or "gtc").strip().lower()
    if tif not in ("gtc", "ioc", "fok"):
        raise TradeError("Time in force must be gtc, ioc, or fok")
    if post_only and tif != "gtc":
        raise TradeError("Post-only orders must use good-til-cancelled (gtc)")
    if not (1 <= price <= 99):
        raise TradeError("Price must be between 1 and 99 RWF")
    if not (1 <= qty <= MAX_QTY):
        raise TradeError(f"Quantity must be between 1 and {MAX_QTY}")
    market = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
    if not market or market["status"] != "open" or market["closes_at"] <= time.time():
        raise TradeError("This market is closed to trading")
    if not market_quote_allowed(con, market_id):
        halt_note = market["halt_reason"] if "halt_reason" in market.keys() and market["halt_reason"] else ""
        raise TradeError(halt_note or "This market is paused for trading")
    if "max_order_size" in market.keys() and market["max_order_size"]:
        if qty > int(market["max_order_size"]):
            raise TradeError(
                f"Order quantity exceeds this market's maximum order size of {int(market['max_order_size'])}"
            )
    user_row = con.execute("SELECT is_bot FROM users WHERE id=?", (user_id,)).fetchone()
    open_limit = MAX_BOT_OPEN_ORDERS if (user_row and user_row["is_bot"]) else MAX_OPEN_ORDERS
    open_count = con.execute("SELECT COUNT(*) FROM orders WHERE user_id=? AND status='open'",
                             (user_id,)).fetchone()[0]
    if open_count >= open_limit:
        raise TradeError("Too many open orders; cancel some first")

    # Pre-check crossing resting orders from OTHER users for post-only and FOK.
    crossing = con.execute(
        "SELECT COALESCE(SUM(remaining), 0) FROM orders "
        "WHERE market_id=? AND side=? AND status='open' AND user_id<>? AND price >= ?",
        (market_id, other(side), user_id, PAYOUT - price)).fetchone()[0]
    if post_only and crossing > 0:
        raise TradeError("Post-only order would immediately match and was rejected")
    if tif == "fok" and crossing < qty:
        raise TradeError(f"Fill-or-kill order cannot fill all {qty} contracts (available: {crossing})")

    # No self-trading: cancel the user's own orders that this one would cross.
    con.execute("UPDATE orders SET status='cancelled' WHERE user_id=? AND market_id=? AND side=? "
                "AND status='open' AND price >= ?", (user_id, market_id, other(side), PAYOUT - price))

    order_cols = _table_columns(con, "orders")
    if "time_in_force" in order_cols and "post_only" in order_cols:
        order_id = con.execute(
            "INSERT INTO orders (user_id, market_id, side, price, qty, remaining, time_in_force, post_only, created) "
            "VALUES (?,?,?,?,?,?,?,?,?)",
            (user_id, market_id, side, price, qty, qty, tif, 1 if post_only else 0, time.time())).lastrowid
    else:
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
        trade_cursor = con.execute(
            "INSERT INTO trades (market_id, yes_price, qty, taker_order, maker_order, created) "
            "VALUES (?,?,?,?,?,?)",
            (market_id, my_price if side == "yes" else m["price"], n, order_id, m["id"], time.time()))
        trade_id = trade_cursor.lastrowid
        push.enqueue(con, m["user_id"], "order_filled", f"{trade_id}:maker")
        push.enqueue(con, user_id, "order_filled", f"{trade_id}:taker")
        fills.append({"qty": n, "price": my_price})
    cancelled = remaining if tif in ("ioc", "fok") else 0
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
    filled_qty = qty - remaining - cancelled
    if filled_qty == qty:
        exec_status = "filled"
    elif filled_qty > 0:
        exec_status = "partial_fill"
    elif remaining > 0:
        exec_status = "resting"
    else:
        exec_status = "unfilled"
    return {"order_id": order_id, "requested_qty": qty, "filled": filled_qty,
            "resting": remaining, "cancelled": cancelled, "fills": fills,
            "execution_status": exec_status,
            "time_in_force": tif, "post_only": bool(post_only)}


def place_combo(con, user_id, legs, fee):
    """Execute 2..8 order legs atomically inside a SAVEPOINT (all succeed or all roll back)."""
    if not isinstance(legs, list) or len(legs) < 2:
        raise TradeError("Combo orders require at least 2 legs")
    if len(legs) > 8:
        raise TradeError("Combo orders support at most 8 legs")
    seen_markets = set()
    for leg in legs:
        mid = int(leg["market_id"])
        if mid in seen_markets:
            raise TradeError("Each combo leg must target a distinct market")
        seen_markets.add(mid)
        ctype = str(leg.get("contract_type") or "moneyline").strip().lower()
        if ctype not in SUPPORTED_CONTRACT_TYPES:
            raise TradeError(f"Unsupported contract type '{ctype}'")

    con.execute("SAVEPOINT isoko_combo")
    try:
        leg_results = []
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
            res = place_order(con, user_id, mid, side, price, qty, fee,
                              time_in_force=tif, post_only=post_only)
            leg_cost = sum(f["qty"] * f["price"] for f in res["fills"]) + res["resting"] * price
            leg_fee = (res["filled"] + res["resting"]) * fee
            total_cost += leg_cost
            total_fee += leg_fee
            leg_results.append({
                **res,
                "market_id": mid,
                "side": side,
                "price": price,
                "qty": qty,
                "contract_type": ctype,
            })

        combo_id = con.execute(
            "INSERT INTO combos (user_id, status, leg_count, total_cost, total_fee, created) "
            "VALUES (?, 'placed', ?, ?, ?, ?)",
            (user_id, len(leg_results), total_cost, total_fee, time.time())).lastrowid
        for lr in leg_results:
            con.execute(
                "INSERT INTO combo_legs (combo_id, order_id, market_id, side, price, qty, filled, contract_type) "
                "VALUES (?,?,?,?,?,?,?,?)",
                (combo_id, lr["order_id"], lr["market_id"], lr["side"],
                 lr["price"], lr["qty"], lr["filled"], lr["contract_type"]))
        con.execute("RELEASE SAVEPOINT isoko_combo")
        return {
            "combo_id": combo_id,
            "leg_count": len(leg_results),
            "total_cost": total_cost,
            "total_fee": total_fee,
            "legs": leg_results,
        }
    except BaseException:
        con.execute("ROLLBACK TO SAVEPOINT isoko_combo")
        con.execute("RELEASE SAVEPOINT isoko_combo")
        raise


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
        event_type = "market_voided" if outcome == "void" else "market_settled"
        push.enqueue(con, p["user_id"], event_type, market_id)
        due = (p["yes"] + p["no"]) * 50 if outcome == "void" else p[outcome] * PAYOUT
        post(con, -due, "settlement", account="collateral", ref=f"market:{market_id}")
        post(con, due, "settlement", user_id=p["user_id"], ref=f"market:{market_id}")
    con.execute("DELETE FROM positions WHERE market_id=?", (market_id,))
    status = "voided" if outcome == "void" else "settled"
    con.execute("UPDATE markets SET status=?, outcome=?, evidence=? WHERE id=?",
                (status, outcome, evidence, market_id))


def book(con, market_id, limit=8):
    """Resting bids per side, best first: {'yes': [[price, qty]], 'no': [...]}"""
    cap = max(1, min(99, int(limit or 8)))
    return {side: [[r[0], r[1]] for r in con.execute(
        "SELECT price, SUM(remaining) FROM orders WHERE market_id=? AND side=? AND status='open' "
        "GROUP BY price ORDER BY price DESC LIMIT ?", (market_id, side, cap))]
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

    remaining_budget = amount
    contracts, cost, fee_total = 0, 0, 0
    for bid, depth in con.execute(sql, args):
        ask = PAYOUT - bid
        if ask > max_price:
            continue
        qty = min(depth, remaining_budget // (ask + fee))
        if not qty:
            continue
        contracts += qty
        cost += qty * ask
        fee_total += qty * fee
        remaining_budget -= qty * (ask + fee)
    gross = contracts * PAYOUT
    return {
        "market_id": market_id, "side": side, "amount": amount,
        "max_price": max_price, "contracts": contracts,
        "average_price": round(cost / contracts, 2) if contracts else None,
        "estimated_cost": cost + fee_total, "max_cost": contracts * (max_price + fee),
        "fee": fee_total, "payout": gross,
        "profit": gross - cost - fee_total,
    }


def order_constraints(con, market_id, side, price, user_id=None):
    """Inspect real order-size caps and opposite-side liquidity without modifying state."""
    if side not in ("yes", "no"):
        raise TradeError("Side must be yes or no")
    clamped_price = max(1, min(99, int(price)))
    market = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
    if not market:
        raise TradeError("Market not found")
    m_keys = set(market.keys())
    max_order_size = (
        int(market["max_order_size"])
        if "max_order_size" in m_keys and market["max_order_size"]
        else None
    )
    mm = con.execute(
        "SELECT * FROM market_makers WHERE market_id=?", (market_id,)
    ).fetchone()
    mm_configured_size = None
    mm_max_order_size = None
    if mm:
        mm_keys = set(mm.keys())
        enabled = int(mm["enabled"]) if "enabled" in mm_keys else 1
        paused = int(mm["paused"]) if "paused" in mm_keys else 0
        if enabled and not paused:
            mm_configured_size = int(mm["size"]) if mm["size"] else None
            mm_max_order_size = (
                int(mm["max_order_size"])
                if "max_order_size" in mm_keys and mm["max_order_size"]
                else None
            )

    contra = other(side)
    min_contra_bid = PAYOUT - clamped_price
    sql = (
        "SELECT o.remaining, o.price, u.is_bot FROM orders o "
        "JOIN users u ON u.id=o.user_id "
        "WHERE o.market_id=? AND o.side=? AND o.status='open'"
    )
    args = [market_id, contra]
    if user_id is not None:
        sql += " AND o.user_id<>?"
        args.append(user_id)
    rows = con.execute(sql, args).fetchall()

    available_liquidity = 0
    maker_quote_size = 0
    trader_liquidity = 0
    total_book_depth = 0
    best_contra_bid = None
    for row in rows:
        rem = int(row["remaining"])
        bid = int(row["price"])
        total_book_depth += rem
        if best_contra_bid is None or bid > best_contra_bid:
            best_contra_bid = bid
        if bid >= min_contra_bid:
            available_liquidity += rem
            if row["is_bot"]:
                maker_quote_size += rem
            else:
                trader_liquidity += rem

    return {
        "market_id": int(market_id),
        "side": side,
        "price": clamped_price,
        "max_order_size": max_order_size,
        "available_liquidity": available_liquidity,
        "maker_quote_size": maker_quote_size,
        "trader_liquidity": trader_liquidity,
        "mm_configured_size": mm_configured_size,
        "mm_max_order_size": mm_max_order_size,
        "total_book_depth": total_book_depth,
        "best_ask": (PAYOUT - best_contra_bid) if best_contra_bid is not None else None,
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


def market_quote_allowed(con, market_id):
    """Category-agnostic quote gate (checks linked game live/halt rules when applicable)."""
    return nba_game_quote_allowed(con, market_id)


def _record_mm_status(con, market_id, status, reason=""):
    cols = _table_columns(con, "market_makers")
    if "last_status" not in cols:
        return
    con.execute(
        "UPDATE market_makers SET last_refreshed_at=?, last_status=?, last_reason=? WHERE market_id=?",
        (time.time(), status, reason[:240], market_id),
    )


def mutually_exclusive_sibling_bounds(con, market_id: int, fee: int) -> dict | None:
    """Compute fee-adjusted best YES/NO bid bounds from non-voided siblings in a mutually exclusive event."""
    cols = _table_columns(con, "markets")
    if "event_id" not in cols:
        return None
    has_events = con.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='events'"
    ).fetchone()
    if not has_events:
        return None
    row = con.execute(
        "SELECT m.event_id, e.mutually_exclusive "
        "FROM markets m LEFT JOIN events e ON e.id = m.event_id "
        "WHERE m.id=?",
        (market_id,),
    ).fetchone()
    if not row or not row["event_id"] or not row["mutually_exclusive"]:
        return None
    siblings = con.execute(
        "SELECT id FROM markets WHERE event_id=? AND status<>'voided' AND id<>? ORDER BY id",
        (row["event_id"], market_id),
    ).fetchall()
    if not siblings:
        return None

    sibling_yes_lower_sum = 0
    sibling_yes_upper_sum = 0
    for sib in siblings:
        sid = sib["id"]
        best_yes = con.execute(
            "SELECT MAX(price) FROM orders WHERE market_id=? AND side='yes' AND status='open'",
            (sid,),
        ).fetchone()[0]
        best_no = con.execute(
            "SELECT MAX(price) FROM orders WHERE market_id=? AND side='no' AND status='open'",
            (sid,),
        ).fetchone()[0]
        if best_yes is not None:
            sibling_yes_lower_sum += max(0, int(best_yes) - fee)
        if best_no is not None:
            sibling_yes_upper_sum += min(PAYOUT, (PAYOUT - int(best_no)) + fee)
        else:
            sibling_yes_upper_sum += PAYOUT

    max_yes_bid = 0 if sibling_yes_lower_sum > PAYOUT else min(99, (PAYOUT - sibling_yes_lower_sum) + fee)
    max_no_bid = min(99, sibling_yes_upper_sum + fee)
    return {
        "sibling_count": len(siblings),
        "sibling_yes_lower_sum": sibling_yes_lower_sum,
        "sibling_yes_upper_sum": sibling_yes_upper_sum,
        "max_yes_bid": max_yes_bid,
        "max_no_bid": max_no_bid,
    }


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
) -> dict:
    """Compute balanced YES and NO quotes simultaneously within loss limit, cap, cash, and event no-arb bounds."""
    net_yes = pos_yes - pos_no
    skew = round(net_yes * spread / max(1, inventory_cap))
    lower_fair = 1 + spread // 2
    upper_fair = 99 - (spread - spread // 2)
    effective_fair = max(lower_fair, min(upper_fair, fair_price - skew))
    yes_bid = effective_fair - spread // 2
    no_bid = PAYOUT - effective_fair - (spread - spread // 2)
    if not 1 <= yes_bid <= 99 or not 1 <= no_bid <= 99 or yes_bid + no_bid >= PAYOUT:
        raise TradeError("Liquidity prices must leave a positive spread")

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

    skip_reasons = []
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

    return {
        "fair_price": fair_price,
        "spread": spread,
        "requested_size": size,
        "effective_fair_price": effective_fair,
        "skew": skew,
        "yes_bid": yes_bid,
        "no_bid": no_bid,
        "ask_yes": PAYOUT - no_bid,
        "ask_no": PAYOUT - yes_bid,
        "target_size": target_size,
        "yes_qty": yes_qty,
        "no_qty": no_qty,
        "yes_cost": yes_cost,
        "no_cost": no_cost,
        "projected_yes_loss": projected_yes_loss,
        "projected_no_loss": projected_no_loss,
        "reserved_risk": reserved_risk,
        "risk_left": risk_left,
        "remaining_headroom": risk_left,
        "cash_left": cash_left,
        "budget": budget,
        "effective_budget": budget,
        "warning": warning,
        "skip_reasons": skip_reasons,
        "arb_adjustments": arb_skip_notes,
    }


def preview_liquidity_quotes(
    con,
    *,
    market_id: int | None,
    fair_price: int,
    spread: int,
    size: int,
    inventory_cap: int,
    max_loss: int,
    fee: int,
    max_order_size: int | None = None,
) -> dict:
    """Preview balanced maker quotes for a market or profile without writing orders."""
    bot_row = con.execute("SELECT id, balance FROM users WHERE is_bot=1 LIMIT 1").fetchone()
    pos = {"yes": 0, "no": 0}
    loss_used = 0
    cash_left = int(bot_row["balance"]) if bot_row else 1_000_000_000
    bounds = mutually_exclusive_sibling_bounds(con, market_id, fee) if market_id is not None else None
    if bot_row and market_id is not None:
        bot_id = bot_row["id"]
        pos = position(con, bot_id, market_id)
        loss_used = worst_case_loss(con, bot_id, market_id)
        # Cash available excluding current market's own maker orders (since refresh replaces them)
        other_reserved = con.execute(
            "SELECT COALESCE(SUM(remaining * (price + ?)), 0) FROM orders "
            "WHERE user_id=? AND status='open' AND market_id<>?",
            (fee, bot_id, market_id),
        ).fetchone()[0]
        cash_left = max(0, int(bot_row["balance"]) - int(other_reserved))
    plan = compute_liquidity_quote_plan(
        fair_price=fair_price,
        spread=spread,
        size=size,
        inventory_cap=inventory_cap,
        max_loss=max_loss,
        loss_used=loss_used,
        cash_left=cash_left,
        pos_yes=pos["yes"],
        pos_no=pos["no"],
        fee=fee,
        max_order_size=max_order_size,
        max_yes_bid=bounds["max_yes_bid"] if bounds else None,
        max_no_bid=bounds["max_no_bid"] if bounds else None,
    )
    return {
        **plan,
        "market_id": market_id,
        "loss_used": loss_used,
        "inventory_yes": pos["yes"],
        "inventory_no": pos["no"],
    }


def refresh_liquidity(con, market_id, fee, force=False):
    """Maintain bounded, funded house bids using the ordinary matching engine."""
    meta_row = con.execute("SELECT value FROM meta WHERE key='liquidity_bot_enabled'").fetchone()
    global_enabled = meta_row[0] if meta_row else "0"
    config = con.execute("SELECT * FROM market_makers WHERE market_id=?", (market_id,)).fetchone()
    if not config:
        return
    cfg_keys = set(config.keys())
    bot_id = config["user_id"]
    cfg_enabled = int(config["enabled"]) if "enabled" in cfg_keys else 1
    cfg_paused = int(config["paused"]) if "paused" in cfg_keys else 0
    cfg_mode = (config["mode"] or "automated").strip().lower() if "mode" in cfg_keys else "automated"
    replenish = int(config["replenishment_enabled"]) if "replenishment_enabled" in cfg_keys else 1
    max_order_sz = int(config["max_order_size"]) if ("max_order_size" in cfg_keys and config["max_order_size"]) else None

    if global_enabled != "1":
        con.execute("UPDATE orders SET status='cancelled' WHERE user_id=? AND market_id=? AND status='open'",
                    (bot_id, market_id))
        _record_mm_status(con, market_id, "disabled", "Exchange liquidity desk is switched off")
        return
    if not cfg_enabled or cfg_mode == "disabled":
        con.execute("UPDATE orders SET status='cancelled' WHERE user_id=? AND market_id=? AND status='open'",
                    (bot_id, market_id))
        _record_mm_status(con, market_id, "disabled", "Market quoting is disabled")
        return
    if cfg_paused:
        con.execute("UPDATE orders SET status='cancelled' WHERE user_id=? AND market_id=? AND status='open'",
                    (bot_id, market_id))
        _record_mm_status(con, market_id, "paused", "Market quoting is paused by an operator")
        return
    if cfg_mode == "manual" and not force:
        _record_mm_status(con, market_id, "manual_only", "Manual quoting mode — automatic refresh skipped")
        return
    if not replenish and not force:
        _record_mm_status(con, market_id, "manual_only", "Auto-replenishment disabled for this market")
        return

    # Check linked profile status when assigned
    if "profile_id" in cfg_keys and config["profile_id"] is not None:
        has_profiles = con.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name='liquidity_profiles'"
        ).fetchone()
        if has_profiles:
            prof = con.execute(
                "SELECT status, name FROM liquidity_profiles WHERE id=?",
                (config["profile_id"],),
            ).fetchone()
            if prof and prof["status"] in ("paused", "disabled") and not (
                "override_profile" in cfg_keys and config["override_profile"]
            ):
                con.execute(
                    "UPDATE orders SET status='cancelled' WHERE user_id=? AND market_id=? AND status='open'",
                    (bot_id, market_id),
                )
                _record_mm_status(
                    con, market_id, prof["status"],
                    f"Assigned profile '{prof['name']}' is {prof['status']}"
                )
                return

    market = con.execute("SELECT status, closes_at FROM markets WHERE id=?", (market_id,)).fetchone()
    if not market or market["status"] != "open" or market["closes_at"] <= time.time():
        con.execute("UPDATE orders SET status='cancelled' WHERE user_id=? AND market_id=? AND status='open'",
                    (bot_id, market_id))
        _record_mm_status(con, market_id, "market_closed", "Market is not open for trading")
        return
    if not market_quote_allowed(con, market_id):
        con.execute("UPDATE orders SET status='cancelled' WHERE user_id=? AND market_id=? AND status='open'",
                    (bot_id, market_id))
        _record_mm_status(con, market_id, "blocked_live", "Game feed stale, halted, or in final live lock")
        return

    con.execute("UPDATE orders SET status='cancelled' WHERE user_id=? AND market_id=? AND status='open'",
                (bot_id, market_id))
    inventory = position(con, bot_id, market_id)
    loss_used = worst_case_loss(con, bot_id, market_id)
    cash_left = con.execute("SELECT balance FROM users WHERE id=?", (bot_id,)).fetchone()[0]
    cash_left -= reserved(con, bot_id, fee)
    bounds = mutually_exclusive_sibling_bounds(con, market_id, fee)
    try:
        plan = compute_liquidity_quote_plan(
            fair_price=config["fair_price"],
            spread=config["spread"],
            size=config["size"],
            inventory_cap=config["inventory_cap"],
            max_loss=config["max_loss"],
            loss_used=loss_used,
            cash_left=cash_left,
            pos_yes=inventory["yes"],
            pos_no=inventory["no"],
            fee=fee,
            max_order_size=max_order_sz,
            max_yes_bid=bounds["max_yes_bid"] if bounds else None,
            max_no_bid=bounds["max_no_bid"] if bounds else None,
        )
    except TradeError:
        _record_mm_status(con, market_id, "invalid_prices", "Configured prices do not leave a positive spread")
        raise

    quoted_sides = 0
    for side, price, planned_qty in (
        ("yes", plan["yes_bid"], plan["yes_qty"]),
        ("no", plan["no_bid"], plan["no_qty"]),
    ):
        if planned_qty <= 0:
            continue
        place_order(con, bot_id, market_id, side, price, planned_qty, fee)
        quoted_sides += 1

    if quoted_sides == 2:
        _record_mm_status(
            con,
            market_id,
            "active",
            f"Quoting both sides ({plan['yes_bid']}/{plan['no_bid']} RWF, {plan['yes_qty']}/{plan['no_qty']} contracts)",
        )
    elif quoted_sides == 1:
        _record_mm_status(con, market_id, "partial", plan["warning"] or "; ".join(plan["skip_reasons"]) or "One side quoted")
    else:
        reason = plan["warning"] or "; ".join(plan["skip_reasons"]) or "No quotes placed"
        status_key = (
            "loss_limit_exhausted" if "loss limit" in reason.lower()
            else "inventory_cap_reached" if "inventory cap" in reason.lower()
            else "insufficient_collateral" if "collateral" in reason.lower()
            else "idle"
        )
        _record_mm_status(con, market_id, status_key, reason)
