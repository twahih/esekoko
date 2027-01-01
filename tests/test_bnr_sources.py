"""Slice 4 BNR FX & CBR supply tests: Average extraction, mirror blocking, 403/outlier breakers, MPC halt."""
from __future__ import annotations

from decimal import Decimal
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import db, main
from app.config import Settings
from app.sources import bnr_fx

FIXTURE_DIR = Path(__file__).resolve().parent / "fixtures" / "sources" / "bnr"


class _Resp:
    def __init__(self, status_code: int, content: bytes = b"", headers=None):
        self.status_code = status_code
        self.content = content
        self.text = content.decode("utf-8", errors="replace")
        self.headers = headers or {"Content-Type": "application/json"}


def _make_app(tmp_path: Path):
    db_path = str(tmp_path / "bnr_test.db")
    settings = Settings(db_path=db_path, mode="play", csrf_required=0)
    return main.create_app(settings), db_path


def _admin_client(app, db_path: str, phone: str, role: str = "owner") -> TestClient:
    c = TestClient(app)
    r = c.post(
        "/api/register",
        json={"phone": phone, "name": f"Admin {phone[-3:]}", "password": "password1", "adult": True},
    )
    assert r.status_code == 200, r.text
    con = db.connect(db_path)
    secret = main.totp_secret()
    digits = "250" + phone.lstrip("0")
    con.execute(
        "UPDATE users SET is_admin=1, admin_role=?, totp_secret=?, totp_enabled=1 WHERE phone=?",
        (role, secret, digits),
    )
    con.commit()
    con.close()
    login = c.post(
        "/api/admin/login",
        json={"phone": phone, "password": "password1", "totp_code": main.totp_code(secret)},
    )
    assert login.status_code == 200, login.text
    return c


def test_bnr_fx_extracts_average_rate_and_handles_holiday():
    sample_json = (FIXTURE_DIR / "bnr_fx_sample.json").read_bytes()
    parsed = bnr_fx.parse_bnr_fx_payload(sample_json, currency="USD")
    assert Decimal(str(parsed["average_rate"])) == Decimal("1455.62")
    assert parsed["buying_ignored"] != parsed["average_rate"]
    assert parsed["selling_ignored"] != parsed["average_rate"]

    sample_csv = (FIXTURE_DIR / "bnr_fx_manual.csv").read_bytes()
    parsed_csv = bnr_fx.parse_bnr_fx_payload(sample_csv, currency="USD")
    assert Decimal(str(parsed_csv["average_rate"])) == Decimal("1459.80")

    holiday_json = (FIXTURE_DIR / "bnr_fx_holiday.json").read_bytes()
    parsed_hol = bnr_fx.parse_bnr_fx_payload(holiday_json, currency="USD")
    assert parsed_hol["holiday_carried_forward"] is True
    assert parsed_hol["effective_business_day"] == "2026-12-31"


def test_bnr_mirror_blocked_and_http_403_no_retry():
    with pytest.raises(bnr_fx.BnrSourceError):
        bnr_fx.validate_bnr_url("https://allratestoday.com/rwf-usd")

    calls = {"count": 0}

    def _fetcher(url, headers=None, timeout=10):
        calls["count"] += 1
        return _Resp(403, b"Forbidden")

    with pytest.raises(bnr_fx.BnrBlockedError):
        bnr_fx.run_bnr_fx(
            con=None,
            period="2026-12-28",
            fetch_remote=True,
            dry_run=True,
            fetcher=_fetcher,
            bypass_feature_flag=True,
        )
    assert calls["count"] == 1


def test_bnr_outlier_circuit_breaker_and_cbr_parsing(tmp_path: Path):
    db_path = str(tmp_path / "outlier.db")
    db.init(db_path, "play")
    con = db.connect(db_path)
    with db.tx(con):
        con.execute(
            """INSERT INTO observations (source, series_code, period, release_type, value, unit, retrieved_at, updated)
               VALUES (?, ?, ?, 'first_published', ?, 'RWF', 1700000000, 1700000000)""",
            (bnr_fx.SOURCE_KEY_FX, bnr_fx.SERIES_USD_RWF, "2026-12-27", "1450.00"),
        )
    with pytest.raises(bnr_fx.BnrOutlierError):
        bnr_fx.check_fx_outlier(con, Decimal("1650.00"))
    bnr_fx.check_fx_outlier(con, Decimal("1470.00"))
    con.close()

    # CBR HTML rejects inflation (19.5%) and reserve ratio (7.0%), extracts 9.50%
    cbr_html = (FIXTURE_DIR / "bnr_mpc_cbr_sample.html").read_bytes()
    parsed = bnr_fx.parse_bnr_cbr_html(cbr_html)
    assert Decimal(str(parsed["cbr_rate_pct"])) == Decimal("9.50")
    assert bnr_fx.evaluate_cbr_three_way(Decimal("9.50"), Decimal("9.50")) == "hold"
    assert bnr_fx.evaluate_cbr_three_way(Decimal("10.00"), Decimal("9.50")) == "hike"
    assert bnr_fx.evaluate_cbr_three_way(Decimal("9.00"), Decimal("9.50")) == "cut"


def test_bnr_feature_flag_default_off_mirror_block_and_mpc_halt(tmp_path: Path, monkeypatch):
    monkeypatch.delenv("FEATURE_BNR_FX", raising=False)
    monkeypatch.delenv("FEATURE_BNR_CBR", raising=False)
    app, db_path = _make_app(tmp_path)
    admin = _admin_client(app, db_path, "0781000202", role="owner")

    # Remote fetch blocked when FEATURE_BNR_FX=0
    blocked = admin.post(
        "/api/admin/sources/bnr_fx/run",
        json={"period": "2026-12-28", "fetch_remote": True, "dry_run": True},
    )
    assert blocked.status_code == 403

    # Mirror URL rejected unconditionally on determination proposals
    con = db.connect(db_path)
    any_market = con.execute("SELECT id FROM markets WHERE status='open' ORDER BY id LIMIT 1").fetchone()
    with db.tx(con):
        con.execute("UPDATE markets SET status='closed' WHERE id=?", (any_market["id"],))
    con.close()

    mirror_det = admin.post(
        f"/api/admin/markets/{any_market['id']}/determine",
        json={
            "outcome": "yes",
            "observed_value": "1455.62",
            "source_url": "https://www.allratestoday.com/usd-rwf",
            "evidence_copy": "Mirror FX site",
        },
    )
    assert mirror_det.status_code == 400

    # Open a CBR market with a resting order, then trigger Pre-MPC trading halt
    con = db.connect(db_path)
    cbr = con.execute("SELECT id FROM markets WHERE title LIKE '%BNR%' AND title LIKE '%rate%' LIMIT 1").fetchone()
    if cbr is None:
        cbr = con.execute("SELECT id FROM markets WHERE source LIKE '%BNR%' LIMIT 1").fetchone()
    with db.tx(con):
        con.execute("UPDATE markets SET status='open' WHERE id=?", (cbr["id"],))
    con.close()

    trader = TestClient(app)
    assert trader.post(
        "/api/register",
        json={"phone": "0782999888", "name": "MPC Trader", "password": "password1", "adult": True},
    ).status_code == 200
    ord_res = trader.post("/api/orders", json={"market_id": cbr["id"], "side": "yes", "price": 50, "qty": 2})
    assert ord_res.status_code == 200, ord_res.text

    halt_res = admin.post(
        "/api/admin/bnr/mpc-halt",
        json={"market_id": cbr["id"], "reason": "Pre-MPC decision blackout"},
    )
    assert halt_res.status_code == 200, halt_res.text
    halted = halt_res.json()["halted"]
    assert halted and halted[0]["status"] == "paused"
    assert halted[0]["orders_cancelled"] >= 1
