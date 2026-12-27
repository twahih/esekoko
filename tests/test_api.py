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
