import pytest
from fastapi.testclient import TestClient

from app import db, main
from app.config import Settings


@pytest.fixture
def app(tmp_path):
    return main.create_app(Settings(db_path=str(tmp_path / "api.db"), mode="play"))


def client(app, phone):
    c = TestClient(app)
    r = c.post("/api/register", json={"phone": phone, "name": "Test", "password": "password1", "adult": True})
    assert r.status_code == 200, r.text
    return c


def make_admin(app_client, tmp_path, phone):
    con = db.connect(str(tmp_path / "api.db"))
    con.execute("UPDATE users SET is_admin=1 WHERE phone=?", (phone,))
    con.close()


def test_full_journey(app, tmp_path):
    a, b, boss = client(app, "0781111111"), client(app, "0782222222"), client(app, "0783333333")
    make_admin(boss, tmp_path, "250783333333")
    m = a.get("/api/markets").json()[0]["id"]
    assert a.post("/api/orders", json={"market_id": m, "side": "yes", "price": 60, "qty": 10}).status_code == 200
    assert b.get(f"/api/markets/{m}").json()["ask_no"] == 40
    assert b.post("/api/orders", json={"market_id": m, "side": "no", "price": 40, "qty": 10}).json()["filled"] == 10
    assert boss.post("/api/orders", json={"market_id": m, "side": "no", "price": 40, "qty": 1}).status_code == 403
    assert a.post(f"/api/admin/markets/{m}/resolve", json={"outcome": "yes", "evidence": "x" * 20}).status_code == 403
    assert boss.post(f"/api/admin/markets/{m}/resolve",
                     json={"outcome": "yes", "evidence": "NISR release, test"}).status_code == 200
    assert a.get("/api/me").json()["balance"] == 50_390


def test_money_and_limits(app):
    a = client(app, "0781111111")
    assert a.post("/api/deposit", json={"amount": 60_000}).json()["status"] == "success"
    assert a.post("/api/deposit", json={"amount": 60_000}).status_code == 400   # daily limit
    assert a.post("/api/withdraw", json={"amount": 999_999}).status_code == 400
    assert a.post("/api/withdraw", json={"amount": 10_000}).json()["status"] == "success"
    assert a.get("/api/me").json()["balance"] == 100_000
    assert a.post("/api/limits/deposit", json={"amount": 500_000}).status_code == 400
    a.post("/api/limits/exclude", json={"days": 7})
    assert a.post("/api/deposit", json={"amount": 100}).status_code == 403
    assert a.post("/api/withdraw", json={"amount": 100}).status_code == 200      # can still take money out


def test_failed_withdrawal_is_refunded_once(tmp_path, monkeypatch):
    class Flaky:
        state = "pending"

        def start(self, *a):
            raise TimeoutError

        def status(self, *a):
            return self.state

    provider = Flaky()
    monkeypatch.setattr(main.payments, "provider", lambda s: provider)
    a = client(main.create_app(Settings(db_path=str(tmp_path / "p.db"), mode="play")), "0781111111")
    pid = a.post("/api/withdraw", json={"amount": 5_000}).json()["id"]
    assert a.get("/api/me").json()["balance"] == 45_000     # held while unknown
    provider.state = "failed"
    for _ in range(2):
        assert a.post(f"/api/payments/{pid}/refresh").json()["status"] == "failed"
    assert a.get("/api/me").json()["balance"] == 50_000


def test_identity(app):
    a, b = client(app, "0781111111"), client(app, "0782222222")
    good = {"national_id": "1199580012345678", "birth_date": "1995-04-02"}
    assert a.post("/api/kyc", json={**good, "birth_date": "1996-04-02"}).status_code == 400
    assert a.post("/api/kyc", json={"national_id": "1201580012345678", "birth_date": "2015-01-01"}).status_code == 400
    assert a.post("/api/kyc", json=good).json()["status"] == "verified"
    assert b.post("/api/kyc", json=good).status_code == 400                      # one account per ID


def test_auth(app):
    c = TestClient(app)
    assert c.get("/api/me").status_code == 401
    client(app, "0781111111")
    for _ in range(8):
        assert c.post("/api/login", json={"phone": "0781111111", "password": "wrong"}).status_code == 401
    assert c.post("/api/login", json={"phone": "0781111111", "password": "password1"}).status_code == 429


def test_real_mode_refuses_to_start_unconfigured(tmp_path):
    with pytest.raises(RuntimeError, match="Real-money mode refused"):
        main.create_app(Settings(db_path=str(tmp_path / "r.db"), mode="real"))


def test_play_database_cannot_become_real(tmp_path):
    db.init(str(tmp_path / "x.db"), "play")
    with pytest.raises(RuntimeError):
        db.init(str(tmp_path / "x.db"), "real")


def test_admin_cannot_settle_a_market_they_hold(app, tmp_path):
    a, b = client(app, "0781111111"), client(app, "0782222222")
    m = a.get("/api/markets").json()[0]["id"]
    a.post("/api/orders", json={"market_id": m, "side": "yes", "price": 50, "qty": 1})
    b.post("/api/orders", json={"market_id": m, "side": "no", "price": 50, "qty": 1})
    make_admin(a, tmp_path, "250781111111")
    r = a.post(f"/api/admin/markets/{m}/resolve", json={"outcome": "yes", "evidence": "official figure"})
    assert r.status_code == 403


def test_quote_quick_bet_and_cashout(app, tmp_path):
    a, b = client(app, "0781111111"), client(app, "0782222222")
    market = a.get("/api/markets").json()[0]["id"]
    assert b.post("/api/orders", json={
        "market_id": market, "side": "no", "price": 40, "qty": 10
    }).status_code == 200

    quote = a.post("/api/quote", json={
        "market_id": market, "side": "yes", "amount": 500, "max_price": 60
    }).json()
    assert (quote["contracts"], quote["average_price"], quote["fee"]) == (8, 60, 8)
    assert (quote["payout"], quote["profit"], quote["max_cost"]) == (800, 312, 488)

    result = a.post("/api/quick-bets", json={
        "market_id": market, "side": "yes", "amount": 500, "max_price": 60
    }).json()
    assert result["contracts"] == 8
    assert result["resting"] == 0
    assert result["cost"] == 488
    assert a.get("/api/me").json()["orders"] == []

    assert b.post("/api/orders", json={
        "market_id": market, "side": "yes", "price": 40, "qty": 8
    }).status_code == 200
    quote = a.post("/api/quote/cashout", json={
        "market_id": market, "side": "yes", "qty": 8
    }).json()
    assert (quote["contracts"], quote["receive"]) == (8, 312)
    result = a.post("/api/positions/cashout", json={
        "market_id": market, "side": "yes", "qty": 8
    }).json()
    assert (result["contracts"], result["receive"], result["unfilled"]) == (8, 312, 0)
    assert a.get("/api/me").json()["balance"] == 49_824

    con = db.connect(str(tmp_path / "api.db"))
    assert con.execute("SELECT SUM(amount) FROM ledger").fetchone()[0] == 0
    yes, no = con.execute("SELECT SUM(yes), SUM(no) FROM positions").fetchone()
    assert (yes, no) == (0, 0)
    con.close()


def test_grouped_events_and_play_only_liquidity_bot(app, tmp_path):
    user, boss = client(app, "0781111111"), client(app, "0783333333")
    make_admin(boss, tmp_path, "250783333333")
    events = user.get("/api/events").json()
    league = next(event for event in events if "Premier League" in event["title"])
    assert len(league["markets"]) == 3
    assert league["mutually_exclusive"] is True
    market = user.get("/api/markets").json()[0]["id"]

    configured = boss.post("/api/admin/liquidity/markets", json={
        "market_id": market, "fair_price": 50, "spread": 10,
        "size": 5, "inventory_cap": 20, "max_loss": 1_000,
    })
    assert configured.status_code == 200, configured.text
    assert boss.post("/api/admin/liquidity/kill", json={"enabled": True}).json()["enabled"]
    quote = user.post("/api/quote", json={
        "market_id": market, "side": "yes", "amount": 1_000, "max_price": 60
    }).json()
    assert quote["contracts"] == 5
    result = user.post("/api/quick-bets", json={
        "market_id": market, "side": "yes", "amount": 1_000, "max_price": 60
    }).json()
    assert result["contracts"] == 5
    status = boss.get("/api/admin/liquidity").json()
    assert status["enabled"] is True
    assert status["markets"][0]["loss_used"] > 0
    assert 0 < status["markets"][0]["remaining_headroom"] < 1_000
    assert boss.post("/api/admin/liquidity/kill", json={"enabled": False}).json()["enabled"] is False
    assert boss.get("/api/admin/liquidity").json()["markets"][0]["loss_used"] > 0


def test_settled_event_rejects_new_markets(app, tmp_path):
    user, boss = client(app, "0781111111"), client(app, "0783333333")
    make_admin(boss, tmp_path, "250783333333")
    event = next(e for e in user.get("/api/events").json() if "Premier League" in e["title"])
    market_id = event["markets"][0]["id"]
    settled = boss.post(f"/api/admin/markets/{market_id}/resolve", json={
        "outcome": "yes", "evidence": "Official final standings",
    })
    assert settled.status_code == 200
    created = boss.post("/api/admin/markets", json={
        "category": "Sports", "event_id": event["id"],
        "title": "A late-added outcome in the same event",
        "rules": "This should not be allowed after one outcome settles.",
        "source": "Official league", "closes_at": 9_999_999_999,
    })
    assert created.status_code == 400


@pytest.mark.parametrize("close_position", [False, True])
def test_admin_cannot_settle_exclusive_event_after_sibling_trade(app, tmp_path, close_position):
    trader, counterparty = client(app, "0781111111"), client(app, "0782222222")
    events = trader.get("/api/events").json()
    event = next(e for e in events if "Premier League" in e["title"])
    sibling, target = [m["id"] for m in event["markets"][:2]]

    assert counterparty.post("/api/orders", json={
        "market_id": sibling, "side": "yes", "price": 50, "qty": 2,
    }).status_code == 200
    assert trader.post("/api/orders", json={
        "market_id": sibling, "side": "no", "price": 50, "qty": 2,
    }).json()["filled"] == 2
    if close_position:
        assert counterparty.post("/api/orders", json={
            "market_id": sibling, "side": "no", "price": 50, "qty": 2,
        }).status_code == 200
        assert trader.post("/api/orders", json={
            "market_id": sibling, "side": "yes", "price": 50, "qty": 2,
        }).json()["filled"] == 2
        assert trader.get("/api/me").json()["positions"] == []

    make_admin(trader, tmp_path, "250781111111")
    response = trader.post(f"/api/admin/markets/{target}/resolve", json={
        "outcome": "no", "evidence": "Source verified by test",
    })
    assert response.status_code == 403


def test_event_exclusivity_is_explicit_and_independent_by_default(app, tmp_path):
    admin_client = client(app, "0783333333")
    make_admin(admin_client, tmp_path, "250783333333")
    for title, exclusive in (("Independent group", False), ("Winner-takes-all group", True)):
        created = admin_client.post("/api/admin/events", json={
            "category": "Sports", "title": title,
            "mutually_exclusive": exclusive,
        })
        assert created.status_code == 200
        event = next(e for e in admin_client.get("/api/events").json() if e["title"] == title)
        assert event["mutually_exclusive"] is exclusive
