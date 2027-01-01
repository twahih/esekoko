import random
import time

import pytest

from app import db, engine, seed

FEE = 1


def setup(tmp_path, n=2, cash=10_000):
    path = str(tmp_path / "t.db")
    db.init(path, "play")
    con = db.connect(path)
    with db.tx(con):
        ids = []
        for i in range(n):
            uid = con.execute("INSERT INTO users (phone,name,pw_hash,deposit_limit,created) VALUES (?,?,?,?,?)",
                              (str(i), "u", "x", 0, 0)).lastrowid
            db.post(con, cash, "signup", user_id=uid)
            db.post(con, -cash, "signup", account="external")
            ids.append(uid)
        market = seed.insert(con, "Economy", "title", "rules", "src", time.time() + 3600)
    return con, ids, market


def order(con, uid, market, side, price, qty):
    with db.tx(con):
        return engine.place_order(con, uid, market, side, price, qty, FEE)


def balance(con, uid):
    return con.execute("SELECT balance FROM users WHERE id=?", (uid,)).fetchone()[0]


def check(con, users):
    assert con.execute("SELECT SUM(amount) FROM ledger").fetchone()[0] == 0
    for u in users:
        own = con.execute("SELECT COALESCE(SUM(amount),0) FROM ledger WHERE user_id=? AND account='user'",
                          (u,)).fetchone()[0]
        assert own == balance(con, u)
        assert 0 <= engine.reserved(con, u, FEE) <= balance(con, u)
    yes, no = con.execute("SELECT COALESCE(SUM(yes),0), COALESCE(SUM(no),0) FROM positions").fetchone()
    held = con.execute("SELECT balance FROM system_accounts WHERE name='collateral'").fetchone()[0]
    assert held == yes * 100 == no * 100


def test_match_uses_resting_price_and_settles(tmp_path):
    con, (a, b), m = setup(tmp_path)
    order(con, a, m, "yes", 60, 10)
    result = order(con, b, m, "no", 45, 10)          # offers 45, pays only 40
    assert result["fills"] == [{"qty": 10, "price": 40}]
    assert balance(con, a) == 10_000 - 610 and balance(con, b) == 10_000 - 410
    check(con, [a, b])
    with db.tx(con):
        engine.resolve(con, m, "yes", "published figure")
    assert balance(con, a) == 10_390 and balance(con, b) == 9_590
    check(con, [a, b])


def test_selling_works_with_no_free_cash(tmp_path):
    con, (a, b), m = setup(tmp_path, cash=610)
    order(con, a, m, "yes", 60, 10)
    order(con, b, m, "no", 40, 10)
    assert balance(con, a) == 0
    order(con, b, m, "yes", 70, 10)                  # b offers to close at 70
    order(con, a, m, "no", 30, 10)                   # a "sells" yes at 70
    assert balance(con, a) == 690
    check(con, [a, b])


def test_rejections_change_nothing(tmp_path):
    con, (a, b), m = setup(tmp_path, cash=100)
    for args in [("yes", 0, 1), ("yes", 100, 1), ("maybe", 50, 1), ("yes", 50, 0), ("yes", 50, 3)]:
        with pytest.raises(engine.TradeError):
            order(con, a, m, *args)
    assert con.execute("SELECT COUNT(*) FROM orders").fetchone()[0] == 0
    check(con, [a, b])


def test_no_self_trade_and_void(tmp_path):
    con, (a, b), m = setup(tmp_path)
    order(con, a, m, "yes", 60, 5)
    assert order(con, a, m, "no", 50, 5)["filled"] == 0
    order(con, b, m, "yes", 55, 5)
    with db.tx(con):
        engine.resolve(con, m, "void", "source never published")
    assert balance(con, a) == 9_995
    assert balance(con, b) == 9_995
    assert con.execute("SELECT status FROM markets WHERE id=?", (m,)).fetchone()[0] == "voided"
    with pytest.raises(engine.TradeError):
        with db.tx(con):
            engine.resolve(con, m, "yes", "second attempt")
    check(con, [a, b])


def test_quote_ioc_and_cashout_paths_preserve_invariants(tmp_path):
    con, (a, b), m = setup(tmp_path)
    order(con, b, m, "no", 45, 3)
    quote = engine.quote_buy(con, m, "yes", 1_000, 60, FEE, a)
    assert quote == {
        "market_id": m, "side": "yes", "amount": 1_000, "max_price": 60,
        "contracts": 3, "average_price": 55, "estimated_cost": 168,
        "max_cost": 183, "fee": 3, "payout": 300, "profit": 132,
    }
    with db.tx(con):
        result = engine.place_order(con, a, m, "yes", 60, 5, FEE, "ioc")
    assert result["filled"] == 3
    assert result["cancelled"] == 2
    assert result["resting"] == 0
    assert con.execute("SELECT COUNT(*) FROM orders WHERE user_id=? AND status='open'", (a,)).fetchone()[0] == 0

    order(con, b, m, "yes", 40, 3)
    quote = engine.quote_cashout(con, a, m, "yes", 3, FEE)
    assert quote["contracts"] == 3
    assert quote["receive"] == 117
    with db.tx(con):
        sale = engine.place_order(con, a, m, "no", 99, 3, FEE, "ioc")
    received = sum(fill["qty"] * (100 - fill["price"] - FEE) for fill in sale["fills"])
    assert received == 117
    check(con, [a, b])


def test_event_yes_settles_all_sibling_markets_atomically(tmp_path):
    con, (a, b), first = setup(tmp_path)
    with db.tx(con):
        event_id = con.execute(
            "INSERT INTO events (category,title,mutually_exclusive,created) "
            "VALUES ('Sports','League winner',1,?)",
            (time.time(),)).lastrowid
        con.execute("UPDATE markets SET event_id=? WHERE id=?", (event_id, first))
        second = seed.insert(con, "Sports", "Another club", "rules", "source",
                             time.time() + 3600, event_id)
    order(con, a, first, "yes", 60, 2)
    order(con, b, first, "no", 40, 2)
    order(con, b, second, "yes", 55, 2)
    order(con, a, second, "no", 45, 2)

    with db.tx(con):
        engine.resolve(con, first, "yes", "official result")
    states = con.execute(
        "SELECT id, status, outcome FROM markets WHERE event_id=? ORDER BY id", (event_id,)
    ).fetchall()
    assert [(row["status"], row["outcome"]) for row in states] == [
        ("settled", "yes"), ("settled", "no")
    ]
    assert con.execute("SELECT COUNT(*) FROM positions WHERE market_id IN (?,?)",
                       (first, second)).fetchone()[0] == 0
    check(con, [a, b])
    with pytest.raises(engine.TradeError, match="already settled"):
        with db.tx(con):
            engine.resolve(con, second, "yes", "conflicting result")


def test_grouped_nonexclusive_markets_settle_independently(tmp_path):
    con, (a, b), first = setup(tmp_path)
    with db.tx(con):
        event_id = con.execute(
            "INSERT INTO events (category,title,created) VALUES ('Sports','Independent',?)",
            (time.time(),)).lastrowid
        con.execute("UPDATE markets SET event_id=? WHERE id=?", (event_id, first))
        second = seed.insert(con, "Sports", "Separate proposition", "rules", "source",
                             time.time() + 3600, event_id)
    order(con, a, first, "yes", 60, 2)
    order(con, b, first, "no", 40, 2)
    order(con, a, second, "yes", 55, 2)
    order(con, b, second, "no", 45, 2)
    with db.tx(con):
        engine.resolve(con, first, "yes", "source evidence")
    sibling = con.execute("SELECT status, outcome FROM markets WHERE id=?", (second,)).fetchone()
    assert (sibling["status"], sibling["outcome"]) == ("open", None)
    assert engine.position(con, a, second) == {
        "yes": 2, "no": 0, "yes_cost_total": 110, "no_cost_total": 0,
    }
    check(con, [a, b])


def test_bot_loss_cap_tracks_net_worst_case_loss(tmp_path):
    con, (trader,), market = setup(tmp_path, n=1)
    with db.tx(con):
        bot = con.execute(
            "INSERT INTO users (phone,name,pw_hash,deposit_limit,created,is_bot) "
            "VALUES ('bot-risk','Liquidity bot','x',0,?,1)", (time.time(),)).lastrowid
        db.post(con, 1_000, "liquidity-funding", user_id=bot)
        db.post(con, -1_000, "liquidity-funding", account="external")
        con.execute(
            "INSERT INTO market_makers (market_id,user_id,fair_price,spread,size,inventory_cap,max_loss) "
            "VALUES (?,?,50,10,2,10,100)", (market, bot))

    order(con, bot, market, "no", 45, 2)
    order(con, trader, market, "yes", 55, 2)
    assert engine.worst_case_loss(con, bot, market) == 92
    assert con.execute("SELECT loss_used FROM market_makers WHERE market_id=?",
                       (market,)).fetchone()[0] == 92

    order(con, bot, market, "yes", 45, 2)
    order(con, trader, market, "no", 55, 2)
    assert engine.position(con, bot, market) == {
        "yes": 0, "no": 0, "yes_cost_total": 0, "no_cost_total": 0,
    }
    assert engine.worst_case_loss(con, bot, market) == 0
    assert con.execute("SELECT loss_used FROM market_makers WHERE market_id=?",
                       (market,)).fetchone()[0] == 0
    check(con, [trader, bot])


@pytest.mark.parametrize("seed_value", range(25))
def test_random_trading_never_breaks_the_books(tmp_path, seed_value):
    rng = random.Random(seed_value)
    con, users, m = setup(tmp_path, n=4, cash=rng.choice([200, 2_000, 20_000]))
    with db.tx(con):
        bot = con.execute(
            "INSERT INTO users (phone,name,pw_hash,deposit_limit,created,is_bot) "
            "VALUES ('bot-test','Liquidity bot','x',0,?,1)", (time.time(),)).lastrowid
        db.post(con, 8_000, "liquidity-funding", user_id=bot)
        db.post(con, -8_000, "liquidity-funding", account="external")
        con.execute(
            "INSERT INTO market_makers (market_id,user_id,fair_price,spread,size,inventory_cap,max_loss) "
            "VALUES (?,?,50,10,5,30,5000)", (m, bot))
        con.execute("UPDATE meta SET value='1' WHERE key='liquidity_bot_enabled'")
        engine.refresh_liquidity(con, m, FEE)
    checked_users = [*users, bot]
    for step in range(250):
        u = rng.choice(users)
        try:
            action = rng.random()
            if action < 0.1:
                row = con.execute("SELECT id FROM orders WHERE user_id=? AND status='open'", (u,)).fetchone()
                if row:
                    with db.tx(con):
                        engine.cancel_order(con, u, row[0])
            elif action < 0.25:
                with db.tx(con):
                    engine.place_order(con, u, m, rng.choice(["yes", "no"]),
                                       rng.randint(1, 99), rng.randint(1, 30), FEE, "ioc")
                    engine.refresh_liquidity(con, m, FEE)
            elif action < 0.35:
                pos = engine.position(con, u, m)
                sides = [side for side in ("yes", "no") if pos[side]]
                if sides:
                    side = rng.choice(sides)
                    quote = engine.quote_cashout(con, u, m, side, rng.randint(1, pos[side]), FEE)
                    if quote["contracts"]:
                        with db.tx(con):
                            engine.place_order(con, u, m, engine.other(side), 99,
                                               quote["contracts"], FEE, "ioc")
                            engine.refresh_liquidity(con, m, FEE)
            else:
                order(con, u, m, rng.choice(["yes", "no"]), rng.randint(1, 99), rng.randint(1, 30))
                with db.tx(con):
                    engine.refresh_liquidity(con, m, FEE)
        except engine.TradeError:
            pass
        check(con, checked_users)
    with db.tx(con):
        engine.resolve(con, m, rng.choice(["yes", "no", "void"]), "random outcome")
    check(con, checked_users)


@pytest.mark.parametrize("seed_value", range(8))
def test_random_quick_cashout_bot_and_event_settlement_invariants(tmp_path, seed_value):
    rng = random.Random(seed_value + 100)
    con, users, first = setup(tmp_path, n=4, cash=5_000)
    with db.tx(con):
        event_id = con.execute(
            "INSERT INTO events (category,title,mutually_exclusive,created) "
            "VALUES ('Sports','Random event',1,?)", (time.time(),)).lastrowid
        con.execute("UPDATE markets SET event_id=? WHERE id=?", (event_id, first))
        second = seed.insert(con, "Sports", "Second outcome", "rules", "source",
                             time.time() + 3600, event_id)
        bot = con.execute(
            "INSERT INTO users (phone,name,pw_hash,deposit_limit,created,is_bot) "
            "VALUES ('bot-random','Liquidity bot','x',0,?,1)", (time.time(),)).lastrowid
        for market in (first, second):
            db.post(con, 7_000, "liquidity-funding", user_id=bot)
            db.post(con, -7_000, "liquidity-funding", account="external")
            con.execute(
                "INSERT INTO market_makers (market_id,user_id,fair_price,spread,size,inventory_cap,max_loss) "
                "VALUES (?,?,50,10,5,20,5000)", (market, bot))
            engine.refresh_liquidity(con, market, FEE)
        con.execute("UPDATE meta SET value='1' WHERE key='liquidity_bot_enabled'")
        engine.refresh_liquidity(con, first, FEE)
        engine.refresh_liquidity(con, second, FEE)
    all_users = [*users, bot]
    settled_once = False
    settled_twice = False

    for step in range(145):
        active = [m for m in (first, second) if con.execute(
            "SELECT status FROM markets WHERE id=?", (m,)).fetchone()[0] == "open"]
        if step == 120 and not settled_once:
            with db.tx(con):
                engine.resolve(con, first, rng.choice(["yes", "no", "void"]), "random evidence")
            settled_once = True
        elif step == 132 and not settled_twice and len(active) == 1:
            with db.tx(con):
                engine.resolve(con, active[0], "yes", "second random determination")
            settled_twice = True
        elif active:
            market = rng.choice(active)
            user = rng.choice(users)
            action = rng.random()
            try:
                if action < 0.42:
                    with db.tx(con):
                        side = rng.choice(["yes", "no"])
                        quote = engine.quote_buy(
                            con, market, side, rng.choice([500, 1_000, 5_000]),
                            rng.randint(45, 70), FEE, user)
                        if quote["contracts"]:
                            engine.place_order(con, user, market, side, quote["max_price"],
                                               quote["contracts"], FEE, "ioc")
                        engine.refresh_liquidity(con, market, FEE)
                elif action < 0.65:
                    pos = engine.position(con, user, market)
                    sides = [side for side in ("yes", "no") if pos[side]]
                    if sides:
                        side = rng.choice(sides)
                        with db.tx(con):
                            quote = engine.quote_cashout(
                                con, user, market, side, rng.randint(1, pos[side]), FEE)
                            if quote["contracts"]:
                                engine.place_order(con, user, market, engine.other(side), 99,
                                                   quote["contracts"], FEE, "ioc")
                            engine.refresh_liquidity(con, market, FEE)
                elif action < 0.85:
                    with db.tx(con):
                        engine.refresh_liquidity(con, market, FEE)
                else:
                    with db.tx(con):
                        engine.place_order(con, user, market, rng.choice(["yes", "no"]),
                                           rng.randint(1, 99), rng.randint(1, 15), FEE)
                        engine.refresh_liquidity(con, market, FEE)
            except engine.TradeError:
                pass
        check(con, all_users)

    if not settled_once:
        with db.tx(con):
            engine.resolve(con, first, "yes", "fallback determination")
    check(con, all_users)


def test_liquidity_bot_can_quote_more_than_fifty_markets(tmp_path):
    con, (trader,), first_market = setup(tmp_path, n=1, cash=10_000)
    with db.tx(con):
        bot = con.execute(
            "INSERT INTO users (phone,name,pw_hash,deposit_limit,created,is_bot) "
            "VALUES ('bot-many','Liquidity bot','x',0,?,1)", (time.time(),)).lastrowid
        market_ids = [first_market]
        for idx in range(55):
            market_ids.append(seed.insert(
                con, "Sports", f"NBA Market {idx}", "Official NBA score",
                "SportScore", time.time() + 7200))
        required = len(market_ids) * 400
        db.post(con, required, "liquidity-funding", user_id=bot)
        db.post(con, -required, "liquidity-funding", account="external")
        for mid in market_ids:
            con.execute(
                "INSERT INTO market_makers (market_id,user_id,fair_price,spread,size,inventory_cap,max_loss) "
                "VALUES (?,?,50,10,2,2,200)", (mid, bot))
        con.execute("UPDATE meta SET value='1' WHERE key='liquidity_bot_enabled'")
        for mid in market_ids:
            engine.refresh_liquidity(con, mid, FEE)

    bot_orders = con.execute(
        "SELECT COUNT(*) FROM orders WHERE user_id=? AND status='open'", (bot,)).fetchone()[0]
    assert bot_orders == len(market_ids) * 2
    assert bot_orders > engine.MAX_OPEN_ORDERS

    # Regular human users remain capped at MAX_OPEN_ORDERS (100)
    for _ in range(engine.MAX_OPEN_ORDERS):
        order(con, trader, first_market, "yes", 10, 1)
    with pytest.raises(engine.TradeError, match="Too many open orders"):
        order(con, trader, first_market, "yes", 10, 1)
    check(con, [trader, bot])


def test_health_check_includes_bot_accounts(tmp_path):
    con, _, _ = setup(tmp_path, n=1, cash=1_000)
    with db.tx(con):
        bot = con.execute(
            "INSERT INTO users (phone,name,pw_hash,deposit_limit,created,is_bot) "
            "VALUES ('bot-health','Liquidity bot','x',0,?,1)", (time.time(),)).lastrowid
        db.post(con, 2_000, "liquidity-funding", user_id=bot)
        db.post(con, -2_000, "liquidity-funding", account="external")
    assert db.health(con)["ok"] is True

    # Corrupt bot balance relative to ledger; health() must detect it
    with db.tx(con):
        con.execute("UPDATE users SET balance = balance + 500 WHERE id=?", (bot,))
    report = db.health(con)
    assert report["ok"] is False
    assert report["user_mismatches"] == 1


def test_position_cost_basis_and_legacy_null(tmp_path):
    con, (alice, bob), m = setup(tmp_path, n=2, cash=10_000)
    order(con, alice, m, "yes", 60, 10)
    order(con, bob, m, "no", 40, 10)
    pos_a = engine.position(con, alice, m)
    assert pos_a["yes"] == 10
    assert pos_a["yes_cost_total"] == 600
    assert pos_a["no_cost_total"] == 0

    order(con, bob, m, "yes", 60, 4)
    order(con, alice, m, "no", 40, 4)
    pos_a_after = engine.position(con, alice, m)
    assert pos_a_after["yes"] == 6
    assert pos_a_after["yes_cost_total"] == 360

    with db.tx(con):
        legacy_m = con.execute(
            "INSERT INTO markets (category,title,rules,source,closes_at,status,created) "
            "VALUES ('Economy','Legacy','Rules','BNR',?,'open',?)",
            (time.time() + 3600, time.time()),
        ).lastrowid
        con.execute(
            "INSERT INTO positions (user_id,market_id,yes,no,yes_cost_total,no_cost_total) "
            "VALUES (?,?,5,0,NULL,0)", (alice, legacy_m))
    order(con, alice, legacy_m, "yes", 70, 2)
    order(con, bob, legacy_m, "no", 30, 2)
    assert engine.position(con, alice, legacy_m)["yes_cost_total"] is None


def test_ledger_append_only_triggers(tmp_path):
    import sqlite3
    con, _, _ = setup(tmp_path, n=1, cash=1_000)
    row_id = con.execute("SELECT id FROM ledger LIMIT 1").fetchone()[0]
    with pytest.raises(sqlite3.IntegrityError, match="append-only"):
        with db.tx(con):
            con.execute("UPDATE ledger SET amount = amount + 1 WHERE id=?", (row_id,))
    with pytest.raises(sqlite3.IntegrityError, match="append-only"):
        with db.tx(con):
            con.execute("DELETE FROM ledger WHERE id=?", (row_id,))
