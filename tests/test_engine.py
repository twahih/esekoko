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
            "INSERT INTO events (category,title,created) VALUES ('Sports','League winner',?)",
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
        ("resolved", "yes"), ("resolved", "no")
    ]
    assert con.execute("SELECT COUNT(*) FROM positions WHERE market_id IN (?,?)",
                       (first, second)).fetchone()[0] == 0
    check(con, [a, b])
    with pytest.raises(engine.TradeError, match="already settled"):
        with db.tx(con):
            engine.resolve(con, second, "yes", "conflicting result")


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
