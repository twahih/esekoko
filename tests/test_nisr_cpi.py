"""Slice 2 NISR CPI pilot tests: real NISR fixtures, failure cases, bucket math, and API workflows."""

import base64
import datetime as dt
import io
import json
import subprocess
import sys
from decimal import Decimal
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from app import db, engine, evidence, lifecycle, main, seed
from app.config import Settings
from app.sources import crosscheck, nisr_cpi, runner
from app.sources.registry import REGISTRY

FIXTURE_DIR = Path(__file__).resolve().parent / "fixtures" / "sources" / "nisr_cpi"
KIGALI = dt.timezone(dt.timedelta(hours=2))

ALL_CPI_CHECKLIST = {
    "urban_index_confirmed": True,
    "base_year_confirmed": True,
    "html_pdf_parity_confirmed": True,
    "threshold_inequality_confirmed": True,
    "first_release_confirmed": True,
}


class _Resp:
    def __init__(self, status_code=200, content=b"", headers=None):
        self.status_code = status_code
        self.content = content if isinstance(content, (bytes, bytearray)) else str(content).encode("utf-8")
        self.text = self.content.decode("utf-8", errors="replace")
        self.headers = headers or {"Content-Type": "text/html"}


def _build_minimal_pdf(text: str) -> bytes:
    """Create a valid minimal single-page uncompressed PDF readable by pypdf."""
    escaped = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    lines = escaped.split("\n")
    stream_cmds = ["BT", "/F1 10 Tf", "50 750 Td"]
    for idx, line in enumerate(lines):
        if idx > 0:
            stream_cmds.append("0 -14 Td")
        stream_cmds.append(f"({line}) Tj")
    stream_cmds.append("ET")
    stream_data = "\n".join(stream_cmds).encode("latin-1", errors="replace")

    objs = [
        b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
        b"2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
        b"3 0 obj\n<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /MediaBox [0 0 612 792] /Contents 5 0 R >>\nendobj\n",
        b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
        (
            f"5 0 obj\n<< /Length {len(stream_data)} >>\nstream\n".encode("ascii")
            + stream_data
            + b"\nendstream\nendobj\n"
        ),
    ]
    out = io.BytesIO()
    out.write(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objs:
        offsets.append(out.tell())
        out.write(obj)
    xref_pos = out.tell()
    out.write(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode("ascii"))
    for off in offsets[1:]:
        out.write(f"{off:010d} 00000 n \n".encode("ascii"))
    out.write(
        f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii")
    )
    return out.getvalue()


def _make_admin(app, path, phone="0789100001", role="owner"):
    c = TestClient(app)
    r = c.post("/api/register", json={"phone": phone, "name": "Admin", "password": "password1", "adult": True})
    assert r.status_code == 200, r.text
    con = db.connect(path)
    secret = main.totp_secret()
    digits = "250" + phone.lstrip("0")
    con.execute(
        "UPDATE users SET is_admin=1, admin_role=?, totp_secret=?, totp_enabled=1 WHERE phone=?",
        (role, secret, digits),
    )
    con.commit()
    con.close()
    login = c.post("/api/admin/login", json={
        "phone": phone, "password": "password1", "totp_code": main.totp_code(secret),
    })
    assert login.status_code == 200, login.text
    return c


@pytest.mark.parametrize(
    "period,slug,expected_yoy,expected_mom,expect_table",
    [
        ("2026-10", "2026_10", "19.5", "3.3", True),
        ("2026-11", "2026_11", "21.5", "1.9", True),
        ("2025-12", "2025_12", "8", "0.0", False),
    ],
)
def test_real_nisr_fixtures_parse_and_crosscheck(tmp_path, period, slug, expected_yoy, expected_mom, expect_table):
    db_path = str(tmp_path / "cpi.db")
    main.create_app(Settings(db_path=db_path, mode="play", csrf_required=0))
    con = db.connect(db_path)

    html_bytes = (FIXTURE_DIR / f"nisr_cpi_{slug}.html").read_bytes()
    pdf_bytes = (FIXTURE_DIR / f"nisr_cpi_{slug}.pdf").read_bytes()

    res = nisr_cpi.run_nisr_cpi(
        con,
        period=period,
        html_bytes=html_bytes,
        pdf_bytes=pdf_bytes,
        archive_dir=str(tmp_path / "evidence"),
        dry_run=False,
    )

    assert res["ok"] is True
    assert Decimal(res["urban_yoy"]) == Decimal(expected_yoy)
    assert Decimal(res["urban_mom"]) == Decimal(expected_mom)
    assert res["cross_check"]["cross_check_status"] == "matched"
    assert res["proposal_blocked"] is False
    assert res["html_parsed"]["table_present"] is expect_table
    assert res["pdf_parsed"]["base_year_verified"] is True
    assert res["raw_payload"]["id"] > 0
    assert len(res["raw_payload"]["sha256"]) == 64

    obs = con.execute("SELECT * FROM observations WHERE series_code=? AND period=?", (
        nisr_cpi.SERIES_URBAN_YOY, period
    )).fetchone()
    assert obs is not None
    assert obs["release_type"] == "first_published"
    assert Decimal(obs["value"]) == Decimal(expected_yoy)
    con.close()


def test_nisr_cpi_failure_cases_and_safety_guards(tmp_path):
    # 1. Host & robots guards
    with pytest.raises(nisr_cpi.NisrCpiError, match="www.statistics.gov.rw"):
        nisr_cpi.validate_nisr_url("https://www.statistics.gov.rw/statistical-publications")

    robots_block = "User-agent: *\nDisallow: /statistical-publications/\n"
    with pytest.raises(nisr_cpi.NisrCpiError, match="robots.txt disallows"):
        nisr_cpi.check_robots_allowed(nisr_cpi.canonical_cpi_url("2026-12"), robots_text=robots_block)

    # 2. Rural / Overall-only HTML table & PDF must be refused
    rural_only_html = """
    <html><title>Consumer Price Index (CPI) - December 2026</title><body>
    <table><tr><th>Month</th><th>Rural CPI</th><th>Rwanda CPI</th></tr>
    <tr><td>Dec-25</td><td>100</td><td>100</td></tr>
    <tr><td>Dec-26</td><td>130</td><td>125</td></tr></table>
    </body></html>"""
    with pytest.raises(nisr_cpi.NisrCpiError, match="Rural/Overall"):
        nisr_cpi.parse_nisr_html(rural_only_html, "2026-12")

    # 3. Layout change (wrong period or missing Urban CPI section)
    with pytest.raises(nisr_cpi.NisrCpiError, match="target period"):
        nisr_cpi.parse_nisr_html("<html><body>CPI November 2026</body></html>", "2026-12")

    rural_pdf = _build_minimal_pdf(
        "Consumer Price Index December 2026\n1.2. Rural Index\nRural CPI increased by 31.0 percent.\nFebruary 2014=100"
    )
    with pytest.raises(nisr_cpi.NisrCpiError, match="missing required 'Urban' CPI"):
        nisr_cpi.parse_nisr_pdf(rural_pdf, "2026-12")

    urban_without_sec11_pdf = _build_minimal_pdf(
        "Consumer Price Index December 2026\nUrban households survey note.\n1.2. Rural Index\nRural CPI increased by 31.0 percent."
    )
    with pytest.raises(nisr_cpi.NisrCpiError, match="1.1. Urban Index"):
        nisr_cpi.parse_nisr_pdf(urban_without_sec11_pdf, "2026-12")

    # 4. HTML vs PDF mismatch blocks proposal
    db_path = str(tmp_path / "mismatch.db")
    main.create_app(Settings(db_path=db_path, mode="play", csrf_required=0))
    con = db.connect(db_path)
    html_228 = (
        "<html><title>CPI December 2026</title><main>"
        "Consumer Price Index (CPI), main gauge of inflation increased by 22.8 percent year on year in December 2026."
        "</main></html>"
    ).encode("utf-8")
    pdf_225 = _build_minimal_pdf(
        "CONSUMER PRICE INDEX DECEMBER 2026\n"
        "1.1. Urban Index\n"
        "Urban CPI increased by 22.5 percent on annual basis and increased by 1.4 percent on monthly basis.\n"
        "1.2. Rural Index\nRural CPI increased by 35.0 percent.\n"
        "Base February 2014=100"
    )
    res = nisr_cpi.run_nisr_cpi(
        con,
        period="2026-12",
        html_bytes=html_228,
        pdf_bytes=pdf_225,
        archive_dir=str(tmp_path / "evidence"),
    )
    assert res["proposal_blocked"] is True
    assert res["cross_check"]["mismatch"] is True
    con.close()

    # 5. Remote 404 late publication + fetch-at-most-once guard
    calls = []
    robots_allow = "User-agent: *\nDisallow: /admin/\n"

    def fake_fetcher_404(u: str):
        calls.append(u)
        if u.endswith("/robots.txt"):
            return _Resp(200, robots_allow, {"Content-Type": "text/plain"})
        return _Resp(404, b"Not found", {"Content-Type": "text/html"})

    with pytest.raises(nisr_cpi.NisrCpiError, match="HTTP 404"):
        nisr_cpi.run_nisr_cpi(
            None,
            period="2026-12",
            fetch_remote=True,
            fetcher=fake_fetcher_404,
            dry_run=True,
        )
    assert len(calls) == 2  # 1 robots + 1 HTML only (never retries)

    # Single-fetch happy remote run checks exact fetch counts
    calls_ok = []
    pdf_url = nisr_cpi.canonical_cpi_url("2026-12") + "/english.pdf"
    html_ok = (
        f"<html><title>CPI December 2026</title><main>"
        f"Consumer Price Index (CPI), main gauge of inflation increased by 22.5 percent year on year in December 2026."
        f"<a href='{pdf_url}'>CPI English PDF</a></main></html>"
    ).encode("utf-8")

    def fake_fetcher_ok(u: str):
        calls_ok.append(u)
        if u.endswith("/robots.txt"):
            return _Resp(200, robots_allow, {"Content-Type": "text/plain"})
        if u.endswith(".pdf"):
            return _Resp(200, pdf_225, {"Content-Type": "application/pdf"})
        return _Resp(200, html_ok, {"Content-Type": "text/html"})

    res_ok = nisr_cpi.run_nisr_cpi(
        None, period="2026-12", fetch_remote=True, fetcher=fake_fetcher_ok, dry_run=True
    )
    assert res_ok["fetches_used"] == {"robots": 1, "html": 1, "pdf": 1}
    assert len(calls_ok) == 3


def test_real_http_status_error_converts_to_nisr_error(monkeypatch):
    robots_allow = "User-agent: *\nDisallow: /admin/\n"

    def fake_fetch_safe(url: str, **_kwargs):
        if url.endswith("/robots.txt"):
            return _Resp(200, robots_allow, {"Content-Type": "text/plain"})
        request = httpx.Request("GET", url)
        response = httpx.Response(404, request=request)
        raise httpx.HTTPStatusError(
            "404 Not Found", request=request, response=response
        )

    monkeypatch.setattr(nisr_cpi.connectors, "fetch_safe", fake_fetch_safe)

    with pytest.raises(nisr_cpi.NisrCpiError, match="HTTP 404"):
        nisr_cpi.run_nisr_cpi(
            None,
            period="2026-12",
            fetch_remote=True,
            dry_run=True,
        )


def test_bucket_boundaries_and_first_published_revision_immutability(tmp_path):
    db_path = str(tmp_path / "buckets.db")
    main.create_app(Settings(db_path=db_path, mode="play", csrf_required=0))
    con = db.connect(db_path)

    buckets = con.execute(
        "SELECT ml.market_id, ml.comparison, ml.threshold_value, ml.upper_threshold_value, m.title "
        "FROM market_links ml JOIN markets m ON m.id=ml.market_id "
        "WHERE ml.series_code='RWA.CPI.URBAN.YOY' ORDER BY ml.id"
    ).fetchall()
    # Anchor (>21.5) + 3 mutually exclusive buckets (<=22.0, (22.0, 23.5], >23.5)
    assert len(buckets) == 4

    def eval_all(val: str):
        obs = {
            "series_code": "RWA.CPI.URBAN.YOY",
            "period": "2026-12",
            "value": val,
            "release_type": "first_published",
        }
        return {
            row["comparison"]: crosscheck.evaluate_observation_market(con, row["market_id"], obs)["proposed_outcome"]
            for row in buckets
        }

    # Exact boundary matrix across bucket set (22.0, 22.01, 23.5, 23.6, 21.5, 21.6)
    assert eval_all("21.5") == {"gt": "no", "lte": "yes", "between_oc": "no"}
    res_by_id = {
        (row["comparison"], row["threshold_value"]): crosscheck.evaluate_observation_market(
            con, row["market_id"], {
                "series_code": "RWA.CPI.URBAN.YOY", "period": "2026-12",
                "value": "22.0", "release_type": "first_published",
            }
        )["proposed_outcome"]
        for row in buckets
    }
    assert res_by_id == {
        ("gt", 21.5): "yes",
        ("lte", 22.0): "yes",
        ("between_oc", 22.0): "no",
        ("gt", 23.5): "no",
    }

    res_2201 = {
        (row["comparison"], row["threshold_value"]): crosscheck.evaluate_observation_market(
            con, row["market_id"], {
                "series_code": "RWA.CPI.URBAN.YOY", "period": "2026-12",
                "value": "22.01", "release_type": "first_published",
            }
        )["proposed_outcome"]
        for row in buckets
    }
    assert res_2201[("lte", 22.0)] == "no"
    assert res_2201[("between_oc", 22.0)] == "yes"
    assert res_2201[("gt", 23.5)] == "no"

    res_235 = {
        (row["comparison"], row["threshold_value"]): crosscheck.evaluate_observation_market(
            con, row["market_id"], {
                "series_code": "RWA.CPI.URBAN.YOY", "period": "2026-12",
                "value": "23.5", "release_type": "first_published",
            }
        )["proposed_outcome"]
        for row in buckets
    }
    assert res_235[("lte", 22.0)] == "no"
    assert res_235[("between_oc", 22.0)] == "yes"
    assert res_235[("gt", 23.5)] == "no"

    res_236 = {
        (row["comparison"], row["threshold_value"]): crosscheck.evaluate_observation_market(
            con, row["market_id"], {
                "series_code": "RWA.CPI.URBAN.YOY", "period": "2026-12",
                "value": "23.6", "release_type": "first_published",
            }
        )["proposed_outcome"]
        for row in buckets
    }
    assert res_236[("lte", 22.0)] == "no"
    assert res_236[("between_oc", 22.0)] == "no"
    assert res_236[("gt", 23.5)] == "yes"

    # First-published revision immutability: second different value logs 'revised' & preserves first
    with db.tx(con):
        obs1 = runner.record_observation(
            con, source="nisr_cpi", series_code="RWA.CPI.URBAN.YOY",
            period="2026-12", value="22.4", unit="pct_yoy",
        )
        obs2 = runner.record_observation(
            con, source="nisr_cpi", series_code="RWA.CPI.URBAN.YOY",
            period="2026-12", value="22.6", unit="pct_yoy",
        )
    assert obs1["release_type"] == "first_published"
    assert obs2["release_type"] == "revised"
    assert obs2["revision_detected"] is True
    first_row = con.execute(
        "SELECT value FROM observations WHERE series_code='RWA.CPI.URBAN.YOY' AND period='2026-12' AND release_type='first_published'"
    ).fetchone()
    assert first_row["value"] == "22.4"
    con.close()


def test_seed_schedule_drafts_registry_no_attribution_and_reconcile(tmp_path):
    assert REGISTRY["nisr_cpi"]["default_refresh_seconds"] == 0
    assert REGISTRY["nisr_cpi"]["attribution"]["required"] is False

    db_path = str(tmp_path / "seed_check.db")
    app = main.create_app(Settings(db_path=db_path, mode="play", csrf_required=0))
    con = db.connect(db_path)

    expected_close = dt.datetime(2027, 1, 8, 23, 59, 0, tzinfo=KIGALI).timestamp()
    expected_pub = dt.datetime(2027, 1, 10, 10, 0, 0, tzinfo=KIGALI).timestamp()
    expected_latest = expected_pub + 15 * 86400

    cpi_rows = con.execute(
        "SELECT * FROM markets WHERE source='NISR Consumer Price Index' AND status='open'"
    ).fetchall()
    assert len(cpi_rows) == 4  # 1 anchor + 3 Dec 2026 bucket markets
    for row in cpi_rows:
        assert abs(row["closes_at"] - expected_close) < 1.0
        assert abs(row["expected_publication_at"] - expected_pub) < 1.0
        assert abs(row["latest_determination_at"] - expected_latest) < 1.0
        assert row["real_money_eligible"] == 0
        assert "15 days" in row["rules"]

    for draft_title in seed.DRAFT_LAUNCH_TITLES:
        drow = con.execute("SELECT status, real_money_eligible FROM markets WHERE title=?", (draft_title,)).fetchone()
        assert drow["status"] == "draft"
        if "BNR" in draft_title or "CPI" in draft_title or "inflation" in draft_title:
            assert drow["real_money_eligible"] == 0

    # Verify _reconcile_existing_markets safely uses lifecycle void/cancel when live orders exist
    rpl_title = "Will APR FC win the 2026-27 Rwanda Premier League?"
    rpl = con.execute("SELECT * FROM markets WHERE title=?", (rpl_title,)).fetchone()
    u_client = TestClient(app)
    assert u_client.post("/api/register", json={
        "phone": "0780111222", "name": "Reconcile User", "password": "password1", "adult": True,
    }).status_code == 200
    uid = con.execute("SELECT id FROM users WHERE phone='250780111222'").fetchone()["id"]
    with db.tx(con):
        con.execute("UPDATE markets SET status='open' WHERE id=?", (rpl["id"],))
    ord_res = u_client.post("/api/orders", json={
        "market_id": rpl["id"], "side": "yes", "price": 60, "qty": 5,
    })
    assert ord_res.status_code == 200, ord_res.text
    order_id = ord_res.json()["order_id"]
    with db.tx(con):
        seed._reconcile_existing_markets(con, expected_close, expected_pub, expected_latest)

    reconciled = con.execute("SELECT status, outcome FROM markets WHERE id=?", (rpl["id"],)).fetchone()
    order = con.execute("SELECT status FROM orders WHERE id=?", (order_id,)).fetchone()
    bal = con.execute("SELECT balance FROM users WHERE id=?", (uid,)).fetchone()["balance"]
    assert reconciled["status"] == "voided"
    assert reconciled["outcome"] == "void"
    assert order["status"] == "cancelled"
    assert bal == 50_000
    con.close()

    # Check API exposure doesn't require attribution on nisr_cpi
    admin = _make_admin(app, db_path, phone="0789100099")
    ds_reg = admin.get("/api/admin/data-sources").json()["registry"]
    assert ds_reg["nisr_cpi"]["attribution"]["required"] is False
    assert ds_reg["nisr_cpi"]["default_refresh_seconds"] == 0


def test_admin_cpi_endpoints_guards_checklist_and_cli(tmp_path):
    db_path = str(tmp_path / "admin_cpi.db")
    app = main.create_app(Settings(db_path=db_path, mode="play", csrf_required=0))
    owner = _make_admin(app, db_path, phone="0789200001", role="owner")
    resolver2 = _make_admin(app, db_path, phone="0789200002", role="resolver")

    # 1. Generic sync blocked with 409 (no scheduled polling)
    ds_save = owner.post("/api/admin/data-sources", json={
        "source_key": "nisr_cpi", "name": "NISR Pilot", "enabled": True, "config": {},
    })
    assert ds_save.status_code == 200, ds_save.text
    ds_id = ds_save.json()["id"]
    sync_res = owner.post(f"/api/admin/data-sources/{ds_id}/sync")
    assert sync_res.status_code == 409

    # 2. Manual observation fallback + evidence validation
    html_b64 = base64.b64encode((FIXTURE_DIR / "nisr_cpi_2026_11.html").read_bytes()).decode("ascii")
    pdf_b64 = base64.b64encode((FIXTURE_DIR / "nisr_cpi_2026_11.pdf").read_bytes()).decode("ascii")

    # Upload via run_nisr_cpi endpoint (dry_run=True then real)
    dry = owner.post("/api/admin/sources/nisr_cpi/run", json={
        "period": "2026-11",
        "html_base64": html_b64,
        "pdf_base64": pdf_b64,
        "dry_run": True,
    })
    assert dry.status_code == 200, dry.text
    assert dry.json()["urban_yoy"] == "21.5"
    assert dry.json()["raw_payload"] is None

    # Mismatch auto_propose=True returns 409 AFTER archiving observation
    bad_html = base64.b64encode(
        b"<html><title>CPI December 2026</title><main>"
        b"Consumer Price Index (CPI), main gauge of inflation increased by 24.0 percent year on year in December 2026."
        b"</main></html>"
    ).decode("ascii")
    good_pdf = base64.b64encode(_build_minimal_pdf(
        "CONSUMER PRICE INDEX DECEMBER 2026\n1.1. Urban Index\n"
        "Urban CPI increased by 22.8 percent on annual basis and increased by 1.3 percent on monthly basis.\n"
        "Base February 2014=100"
    )).decode("ascii")
    mismatch_res = owner.post("/api/admin/sources/nisr_cpi/run", json={
        "period": "2026-12",
        "html_base64": bad_html,
        "pdf_base64": good_pdf,
        "auto_propose": True,
        "market_id": 1,
        "checklist": ALL_CPI_CHECKLIST,
    })
    assert mismatch_res.status_code == 409

    # Manual observation creation requires valid raw_payload_id and canonical URL
    snap = owner.post("/api/admin/evidence/capture", json={
        "source_url": "https://statistics.gov.rw/statistical-publications/price-indices-cpi-ppi/consumer-price-index-cpi-december-2026",
        "content_base64": base64.b64encode(b"Manual NISR December 2026 CPI snapshot: Urban YoY 22.8%").decode("ascii"),
        "content_type": "text/plain",
    })
    assert snap.status_code == 200, snap.text
    payload_id = snap.json()["id"]

    bad_man = owner.post("/api/admin/observations", json={
        "source": "nisr_cpi",
        "series_code": "RWA.CPI.URBAN.YOY",
        "period": "2026-12",
        "value": 22.8,
        "raw_payload_id": 99999,
        "source_url": "https://statistics.gov.rw/cpi",
    })
    assert bad_man.status_code == 404

    # Record clean observation on another period or fresh DB
    man = owner.post("/api/admin/observations", json={
        "source": "nisr_cpi",
        "series_code": "RWA.CPI.URBAN.YOY",
        "period": "2026-09",
        "value": 17.2,
        "mom_value": 2.7,
        "unit": "pct_yoy",
        "raw_payload_id": payload_id,
        "source_url": "https://statistics.gov.rw/statistical-publications/price-indices-cpi-ppi/consumer-price-index-cpi-september-2026",
    })
    assert man.status_code == 200, man.text

    # 3. CPI determination requires raw_payload_id + full 5-item checklist & preserves two-admin rule
    cpi_market = next(
        m for m in owner.get("/api/markets").json()
        if "NISR" in m["source"] and "22.1%" in m["title"]
    )
    mid = cpi_market["id"]
    assert owner.post(f"/api/admin/markets/{mid}/close").status_code == 200

    no_payload = owner.post(f"/api/admin/markets/{mid}/determine", json={
        "outcome": "yes",
        "observed_value": "22.8",
        "source_url": "https://statistics.gov.rw/cpi-dec-2026",
        "evidence_copy": "Urban CPI annual 22.8%",
        "checklist": ALL_CPI_CHECKLIST,
    })
    assert no_payload.status_code == 400

    partial_checklist = dict(ALL_CPI_CHECKLIST, html_pdf_parity_confirmed=False)
    bad_chk = owner.post(f"/api/admin/markets/{mid}/determine", json={
        "outcome": "yes",
        "observed_value": "22.8",
        "source_url": "https://statistics.gov.rw/cpi-dec-2026",
        "evidence_copy": "Urban CPI annual 22.8%",
        "raw_payload_id": payload_id,
        "checklist": partial_checklist,
    })
    assert bad_chk.status_code == 400

    ok_det = owner.post(f"/api/admin/markets/{mid}/determine", json={
        "outcome": "yes",
        "observed_value": "22.8",
        "source_url": "https://statistics.gov.rw/cpi-dec-2026",
        "evidence_copy": "Urban CPI annual 22.8% matched HTML & PDF",
        "raw_payload_id": payload_id,
        "checklist": ALL_CPI_CHECKLIST,
    })
    assert ok_det.status_code == 200, ok_det.text
    det_id = ok_det.json()["id"]

    # Two-admin rule still applies: same admin cannot approve; 2nd admin enters dispute window (not auto-settled)
    assert owner.post(f"/api/admin/markets/{mid}/determinations/{det_id}/approve").status_code == 403
    approved = resolver2.post(f"/api/admin/markets/{mid}/determinations/{det_id}/approve")
    assert approved.status_code == 200, approved.text
    assert approved.json()["status"] == "determined"

    # 4. Overdue flag in publication calendar when expected_publication_at is in the past
    con = db.connect(db_path)
    with db.tx(con):
        con.execute("UPDATE markets SET expected_publication_at=1 WHERE source='NISR Consumer Price Index'")
    con.close()
    cal = owner.get("/api/admin/publication-calendar").json()
    assert any(m["overdue_publication"] for m in cal["calendar"] if "NISR" in m["source"])

    # 5. CLI operator run (--dry-run)
    cli = subprocess.run(
        [
            sys.executable, "-m", "app.sources.cli",
            "--db", db_path,
            "--source", "nisr_cpi",
            "--period", "2026-10",
            "--html-file", str(FIXTURE_DIR / "nisr_cpi_2026_10.html"),
            "--pdf-file", str(FIXTURE_DIR / "nisr_cpi_2026_10.pdf"),
            "--dry-run",
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    cli_out = json.loads(cli.stdout)
    assert cli_out["urban_yoy"] == "19.5"
    assert cli_out["cross_check"]["mismatch"] is False
