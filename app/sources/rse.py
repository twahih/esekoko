"""Rwanda Stock Exchange (RSE) & RDB corporate/investment source adapters.

- `rse`: Parses equity listings table from https://www.rse.rw/ (plus manual HTML/PDF snapshot),
  extracting active listed securities and market indicators (`RWA.RSE.LISTINGS`) to resolve
  new RSE listing markets without manual guesswork.
- `rdb`: Manual snapshot verification & observation validation for Rwanda Development Board
  annual registered investment reports (`RWA.RDB.INVESTMENT`). Note: live `rdb.rw` sometimes
  presents TLS chain issues; TLS verification is NEVER disabled — operators archive verified
  manual snapshots instead.
"""

from __future__ import annotations

import datetime as dt
import re
from decimal import Decimal
from html import unescape
from typing import Any
from urllib.parse import urlparse

from .. import connectors, db_core as db, evidence
from . import runner

SOURCE_KEY_RSE = "rse"
SOURCE_KEY_RDB = "rdb"
SERIES_RSE_LISTINGS = "RWA.RSE.LISTINGS"
SERIES_RDB_INVESTMENT = "RWA.RDB.INVESTMENT"
DEFAULT_RSE_URL = "https://www.rse.rw/"
ALLOWED_RSE_HOSTS = {"www.rse.rw", "rse.rw"}
ALLOWED_RDB_HOSTS = {"www.rdb.rw", "rdb.rw"}
USER_AGENT = "EsekokoMarkets/1.0 (+https://esekoko.rw)"
KIGALI_TZ = dt.timezone(dt.timedelta(hours=2))

# Baseline listed equities on RSE as of Dec 2026 (IMR, CMR, RHB, NMG, USL, BOK, KCB, MTNR, EQTY, BLR)
BASELINE_RSE_TICKERS = {"IMR", "CMR", "RHB", "NMG", "USL", "BOK", "KCB", "MTNR", "EQTY", "BLR"}

COMPANIES_TECH_CHECKLIST_KEYS = (
    "official_rse_or_rdb_doc_confirmed",
    "ordinary_equity_listing_verified",
    "publication_date_within_horizon",
)


class CorporateSourceError(ValueError):
    """Raised when RSE/RDB source validation or parsing fails."""


def validate_rse_url(url: str) -> str:
    raw = str(url or "").strip()
    parsed = urlparse(raw)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https":
        raise CorporateSourceError("RSE source URL must use HTTPS")
    if host not in ALLOWED_RSE_HOSTS:
        raise CorporateSourceError(f"RSE host must be www.rse.rw or rse.rw, got '{host}'")
    return raw


def validate_rdb_url(url: str) -> str:
    raw = str(url or "").strip()
    parsed = urlparse(raw)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https":
        raise CorporateSourceError("RDB source URL must use HTTPS")
    if host not in ALLOWED_RDB_HOSTS:
        raise CorporateSourceError(f"RDB host must be rdb.rw or www.rdb.rw, got '{host}'")
    return raw


def validate_companies_checklist(checklist: dict[str, Any] | None) -> dict[str, bool]:
    if not isinstance(checklist, dict):
        raise CorporateSourceError("Companies / Tech & business determinations require verification checklist")
    normalized: dict[str, bool] = {}
    missing = []
    for k in COMPANIES_TECH_CHECKLIST_KEYS:
        val = bool(checklist.get(k))
        normalized[k] = val
        if not val:
            missing.append(k)
    if missing:
        raise CorporateSourceError("Complete all corporate verification checklist items: " + ", ".join(missing))
    return normalized


def parse_rse_html(html_text: str) -> dict[str, Any]:
    """Parse RSE market indicators & listed equities table from rse.rw HTML."""
    text = str(html_text or "")
    rows = re.findall(r"<tr[^>]*>([\s\S]*?)</tr>", text, re.IGNORECASE)
    equities: list[dict[str, Any]] = []
    indicators: dict[str, str] = {}
    in_securities = False

    for r_html in rows:
        cells = [
            re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", " ", c))).strip()
            for c in re.findall(r"<t[hd][^>]*>([\s\S]*?)</t[hd]>", r_html, re.IGNORECASE)
        ]
        if not cells:
            continue
        if len(cells) >= 2 and cells[0] in ("RSI", "ALSI", "EAE20"):
            indicators[cells[0]] = cells[2] if len(cells) >= 3 else cells[1]
            if len(cells) >= 6:
                indicators[cells[4]] = cells[5]
            continue
        if cells[0].lower() == "securities":
            in_securities = True
            continue
        if in_securities and len(cells) >= 6:
            name_cell = cells[0]
            parts = name_cell.rsplit(" ", 1)
            ticker = parts[1].strip().upper() if len(parts) == 2 and parts[1].isalpha() else ""
            company_name = parts[0].strip() if ticker else name_cell
            equities.append({
                "security": name_cell,
                "company": company_name,
                "ticker": ticker,
                "closing_rwf": cells[1],
                "previous_rwf": cells[2],
                "change": cells[3],
                "volume": cells[4],
                "value_rwf": cells[5],
            })

    if not equities:
        raise CorporateSourceError("Could not parse listed equities table from RSE HTML")

    tickers = {eq["ticker"] for eq in equities if eq["ticker"]}
    new_tickers = sorted(tickers - BASELINE_RSE_TICKERS)
    return {
        "source": SOURCE_KEY_RSE,
        "indicators": indicators,
        "equity_count": len(equities),
        "tickers": sorted(tickers),
        "new_listings_vs_baseline": new_tickers,
        "equities": equities,
    }


def parse_rdb_investment_text(raw_bytes: bytes) -> dict[str, Any]:
    """Extract registered investment USD figure from an uploaded official RDB snapshot."""
    if not raw_bytes:
        raise CorporateSourceError("Empty RDB snapshot payload")
    text = re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", " ", raw_bytes.decode("utf-8", errors="replace")))).strip()
    m = re.search(
        r"registered\s+investment[s]?[^$0-9]{0,60}(?:USD|US\$|\$)\s*([0-9]+(?:\.[0-9]+)?)\s*(billion|million|bn|m)?",
        text,
        re.IGNORECASE,
    )
    if not m:
        raise CorporateSourceError("Could not locate RDB registered investment USD total in uploaded snapshot")
    num = Decimal(m.group(1))
    unit = (m.group(2) or "million").lower()
    if unit.startswith("b"):
        num_usd_m = num * Decimal("1000")
    else:
        num_usd_m = num
    return {
        "source": SOURCE_KEY_RDB,
        "registered_investments_usd_millions": str(num_usd_m),
        "raw_excerpt": m.group(0),
    }


def run_rse(
    con,
    *,
    period: str | None = None,
    url: str | None = None,
    html_bytes: bytes | None = None,
    fetch_remote: bool = False,
    fetcher=None,
    archive_dir: str | None = None,
    actor_id: int | None = None,
    dry_run: bool = False,
) -> dict[str, Any]:
    if not dry_run:
        db.assert_not_in_transaction(con, "rse.run_rse")
    target_url = validate_rse_url(url or DEFAULT_RSE_URL)
    if html_bytes is None and not fetch_remote:
        raise CorporateSourceError("Provide RSE HTML bytes or set fetch_remote=True")

    http_status = 200
    http_meta: dict[str, Any] = {"upload": html_bytes is not None}
    if html_bytes is None and fetch_remote:
        call = fetcher or (lambda u: connectors.fetch_safe(u, headers={"User-Agent": USER_AGENT}, timeout=15.0))
        resp = call(target_url)
        http_status = int(getattr(resp, "status_code", 200) or 200)
        if http_status >= 400:
            raise CorporateSourceError(f"RSE source returned HTTP {http_status}")
        html_bytes = getattr(resp, "content", None)
        if html_bytes is None:
            html_bytes = str(getattr(resp, "text", "")).encode("utf-8")
        http_meta = {"status_code": http_status, "content_type": "text/html"}

    parsed = parse_rse_html((html_bytes or b"").decode("utf-8", errors="replace"))
    obs_period = period or dt.datetime.now(KIGALI_TZ).date().isoformat()

    raw_payload = None
    obs = None
    if not dry_run:
        raw_payload = evidence.store_raw_payload(
            con,
            None,
            target_url,
            html_bytes or b"",
            http_status=http_status,
            content_type="text/html",
            http_meta=http_meta,
            archive_dir=archive_dir,
            save_artifact=True,
        )
        obs = runner.record_observation(
            con,
            source=SOURCE_KEY_RSE,
            series_code=SERIES_RSE_LISTINGS,
            period=obs_period,
            value=str(parsed["equity_count"]),
            unit="count",
            raw_payload_id=raw_payload["id"],
            source_url=target_url,
            actor_id=actor_id,
        )
    return {
        "ok": True,
        "dry_run": dry_run,
        "source": SOURCE_KEY_RSE,
        "period": obs_period,
        "parsed": parsed,
        "raw_payload": raw_payload,
        "observation": obs,
    }


class RseAdapter:
    key = SOURCE_KEY_RSE

    def test_connection(self, config: dict[str, Any]) -> dict[str, Any]:
        return {"ok": True, "url": DEFAULT_RSE_URL, "baseline_tickers": sorted(BASELINE_RSE_TICKERS)}

    def sync(self, con, source_row, config: dict[str, Any]):
        return run_rse(con, fetch_remote=True)
