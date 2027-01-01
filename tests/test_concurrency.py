"""Concurrency and isolation regression tests (requires pytest, fastapi, httpx).

Run locally or in CI with:
    python3 -m pytest -v tests/test_concurrency.py
"""
import concurrent.futures
import threading
import time

import pytest
from fastapi.testclient import TestClient

from app import db, engine
from app.config import Settings
from app.main import create_app


@pytest.fixture()
def app_and_db(tmp_path):
    db_path = tmp_path / "concurrency.db"
    app = create_app(Settings(db_path=str(db_path), mode="play"))
    return app, str(db_path)


def _register_and_login(client, phone, name, password="Password123!"):
    csrf = client.get("/api/csrf").json()["token"]
    res = client.post(
        "/api/register",
        json={"name": name, "phone": phone, "password": password, "adult": True},
        headers={"X-CSRF-Token": csrf},
    )
    assert res.status_code == 200, res.text
    return {"X-CSRF-Token": csrf}


def test_parallel_orders_prevent_double_spend(app_and_db):
    app, db_path = app_and_db
    with TestClient(app) as setup_client:
        headers = _register_and_login(setup_client, "250780100001", "Alice")
        con = db.connect(db_path)
        try:
            with db.tx(con):
                uid = con.execute(
                    "SELECT id FROM users WHERE phone='250780100001'"
                ).fetchone()["id"]
                current = con.execute(
                    "SELECT balance FROM users WHERE id=?", (uid,)
                ).fetchone()["balance"]
                delta = 1000 - current
                if delta:
                    db.post(con, delta, "deposit", user_id=uid, ref="concurrency-reset")
                    db.post(con, -delta, "deposit", account="external", ref="concurrency-reset")
                market_id = con.execute(
                    "INSERT INTO markets (category,title,rules,source,closes_at,status,created) "
                    "VALUES ('Economy','Parallel HTTP','Rules','BNR',?,'open',?)",
                    (time.time() + 3600, time.time()),
                ).lastrowid
        finally:
            con.close()

        cookies = dict(setup_client.cookies)

    def send_order():
        with TestClient(app, cookies=cookies) as c:
            return c.post(
                "/api/orders",
                headers=headers,
                json={"market_id": market_id, "side": "yes", "price": 60, "qty": 10},
            ).status_code

    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        statuses = list(pool.map(lambda _: send_order(), range(8)))

    assert statuses.count(200) == 1, statuses
    con = db.connect(db_path)
    try:
        assert db.health(con)["ok"] is True
    finally:
        con.close()


def test_cashout_vs_settlement_race_keeps_ledger_balanced(app_and_db):
    _, db_path = app_and_db
    con = db.connect(db_path)
    try:
        now = time.time()
        with db.tx(con):
            a = con.execute(
                "INSERT INTO users (phone,name,pw_hash,deposit_limit,created) "
                "VALUES ('250780100010','Alice','x',100000,?)",
                (now,),
            ).lastrowid
            b = con.execute(
                "INSERT INTO users (phone,name,pw_hash,deposit_limit,created) "
                "VALUES ('250780100011','Bob','x',100000,?)",
                (now,),
            ).lastrowid
            for uid in (a, b):
                db.post(con, 5000, "deposit", user_id=uid, ref=f"race:{uid}")
                db.post(con, -5000, "deposit", account="external", ref=f"race:{uid}")
            market_id = con.execute(
                "INSERT INTO markets (category,title,rules,source,closes_at,status,created) "
                "VALUES ('Economy','Race Market','Rules','BNR',?,'open',?)",
                (now + 3600, now),
            ).lastrowid
            engine.place_order(con, a, market_id, "yes", 60, 10, fee=1)
            engine.place_order(con, b, market_id, "no", 40, 10, fee=1)
    finally:
        con.close()

    barrier = threading.Barrier(2)

    def cashout_worker():
        c = db.connect(db_path)
        try:
            barrier.wait()
            try:
                with db.tx(c):
                    engine.place_order(c, a, market_id, "no", 40, 10, fee=1)
                return "cashout"
            except engine.TradeError:
                return "cashout-rejected"
        finally:
            c.close()

    def settle_worker():
        c = db.connect(db_path)
        try:
            barrier.wait()
            with db.tx(c):
                engine.resolve(c, market_id, "yes", "concurrent settlement test")
            return "settled"
        finally:
            c.close()

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        cashout = pool.submit(cashout_worker)
        settlement = pool.submit(settle_worker)
        outcomes = (cashout.result(timeout=10), settlement.result(timeout=10))
    assert outcomes[1] == "settled"
    assert outcomes[0] in ("cashout", "cashout-rejected")

    check = db.connect(db_path)
    try:
        assert db.health(check)["ok"] is True
    finally:
        check.close()
