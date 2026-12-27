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


@pytest.mark.parametrize("seed_value", range(25))
def test_random_trading_never_breaks_the_books(tmp_path, seed_value):
    rng = random.Random(seed_value)
    con, users, m = setup(tmp_path, n=4, cash=rng.choice([200, 2_000, 20_000]))
    for step in range(250):
        u = rng.choice(users)
        try:
            if rng.random() < 0.1:
                row = con.execute("SELECT id FROM orders WHERE user_id=? AND status='open'", (u,)).fetchone()
                if row:
                    with db.tx(con):
                        engine.cancel_order(con, u, row[0])
            else:
                order(con, u, m, rng.choice(["yes", "no"]), rng.randint(1, 99), rng.randint(1, 30))
        except engine.TradeError:
            pass
        check(con, users)
    with db.tx(con):
        engine.resolve(con, m, rng.choice(["yes", "no", "void"]), "random outcome")
    check(con, users)
