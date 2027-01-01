"""Slice 5 & 6 tests: Weather, RSE/RDB, World Bank isolation, PG schema parity, and automation gates."""
from __future__ import annotations

from decimal import Decimal
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app import db, main, migrate_to_pg, pg
from app.config import Settings
from app.sources import open_meteo, rse, worldbank

FIXTURES = Path(__file__).resolve().parent / "fixtures" / "sources"


def _make_app(tmp_path: Path):
    db_path = str(tmp_path / "supply_test.db")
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


def test_open_meteo_rse_rdb_and_worldbank_parsers():
    weather_bytes = (FIXTURES / "weather" / "open_meteo_kigali.json").read_bytes()
    weather = open_meteo.parse_open_meteo_json(weather_bytes)
    assert weather["timezone"] == "Africa/Kigali"
    assert Decimal(str(weather["total_precipitation_mm"])) > Decimal("0")

    rse_html = (FIXTURES / "rse" / "rse_home.html").read_text(encoding="utf-8")
    rse_data = rse.parse_rse_html(rse_html)
    assert len(rse.BASELINE_RSE_TICKERS) == 10
    assert rse_data["tickers"]

    rdb_sample = b"Rwanda Development Board announced registered investments of USD 1.24 billion in 2026."
    rdb_data = rse.parse_rdb_investment_text(rdb_sample)
    assert Decimal(str(rdb_data["registered_investments_usd_millions"])) == Decimal("1240.00")

    wb_bytes = (FIXTURES / "macro" / "worldbank_rwa_cpi.json").read_bytes()
    wb = worldbank.parse_worldbank_cpi_json(wb_bytes)
    assert wb["latest"]["year"] == "2025"
    assert worldbank.ATTRIBUTION["required"] is True

    # World Bank cannot settle monthly NISR CPI markets
    with pytest.raises(worldbank.WorldBankSourceError):
        worldbank.assert_not_settling_monthly_cpi(
            "https://api.worldbank.org/v2/country/RWA/indicator/FP.CPI.TOTL.ZG",
            "Will Rwanda urban CPI exceed 21.5% in December 2026?",
        )


def test_migration_23_and_postgres_schema_parity(tmp_path: Path):
    db_path = str(tmp_path / "parity.db")
    db.init(db_path, "play")
    con = db.connect(db_path)
    sqlite_cols = {
        row["name"]
        for row in con.execute("PRAGMA table_info(source_automation_gates)").fetchall()
    }
    con.close()

    assert "source_automation_gates" in migrate_to_pg.TABLES_IN_ORDER
    assert "source_automation_gates" in pg.POSTGRES_SCHEMA
    for col in (
        "source_key",
        "auto_propose_enabled",
        "manual_confirmations_count",
        "required_confirmations",
        "shadow_parity_days",
        "always_manual",
        "consecutive_errors",
        "last_error",
        "updated",
    ):
        assert col in sqlite_cols
        assert col in pg.POSTGRES_SCHEMA


def test_slice6_automation_gates_policy_and_circuit_breaker(tmp_path: Path):
    app, db_path = _make_app(tmp_path)
    admin = _admin_client(app, db_path, "0781000303", role="owner")

    gates_res = admin.get("/api/admin/automation-gates")
    assert gates_res.status_code == 200, gates_res.text
    gates = {g["source_key"]: g for g in gates_res.json()["gates"]}
    assert "nisr_cpi" in gates
    assert gates["bnr_cbr"]["always_manual"] is True
    assert gates["nisr_cpi"]["auto_propose_enabled"] is False

    # Cannot enable before required manual confirmations
    too_early = admin.post("/api/admin/automation-gates/nisr_cpi", json={"enabled": True})
    assert too_early.status_code == 409

    # Cannot enable always_manual source even with confirmations
    con = db.connect(db_path)
    with db.tx(con):
        con.execute(
            "UPDATE source_automation_gates SET manual_confirmations_count=99 WHERE source_key='bnr_cbr'"
        )
    con.close()
    always_man = admin.post("/api/admin/automation-gates/bnr_cbr", json={"enabled": True})
    assert always_man.status_code == 403

    # Meet confirmation threshold for rpl_official -> can enable -> 3 consecutive errors trips circuit breaker
    con = db.connect(db_path)
    with db.tx(con):
        con.execute(
            """UPDATE source_automation_gates
               SET manual_confirmations_count=required_confirmations, consecutive_errors=0
               WHERE source_key='rpl_official'"""
        )
    con.close()
    enabled_res = admin.post("/api/admin/automation-gates/rpl_official", json={"enabled": True})
    assert enabled_res.status_code == 200, enabled_res.text
    assert enabled_res.json()["auto_propose_enabled"] is True

    for _ in range(3):
        bad_run = admin.post(
            "/api/admin/sources/rpl/run",
            json={"target": "fixtures", "html_text": "<html>broken layout</html>", "dry_run": False},
        )
        assert bad_run.status_code in (400, 422, 502)

    con = db.connect(db_path)
    row = con.execute(
        "SELECT auto_propose_enabled, consecutive_errors FROM source_automation_gates WHERE source_key='rpl_official'"
    ).fetchone()
    con.close()
    assert row["consecutive_errors"] >= 3
    assert row["auto_propose_enabled"] == 0
