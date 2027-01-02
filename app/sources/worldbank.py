"""World Bank Open Data (macro cross-check) adapter for Rwanda.

Keyless JSON feed for annual inflation (`FP.CPI.TOTL.ZG` -> `RWA.WB.CPI.YOY`, CC BY 4.0).
Strictly read-only macro context: NEVER permitted to resolve or settle monthly NISR CPI markets.
"""

from __future__ import annotations

import json
from decimal import Decimal, ROUND_HALF_UP
from typing import Any
from urllib.parse import urlparse

from .. import connectors, db_core as db, evidence
from . import runner

SOURCE_KEY = "worldbank"
SERIES_WB_CPI_YOY = "RWA.WB.CPI.YOY"
DEFAULT_API_URL = "https://api.worldbank.org/v2/country/RWA/indicator/FP.CPI.TOTL.ZG?format=json&per_page=10"
USER_AGENT = "EsekokoMarkets/1.0 (+https://esekoko.rw)"
ATTRIBUTION = {
    "text": "World Bank Open Data (CC BY 4.0)",
    "link": "https://data.worldbank.org/country/rwanda",
    "required": True,
}


class WorldBankSourceError(ValueError):
    """Raised when World Bank validation, parsing, or market-isolation checks fail."""


def validate_worldbank_url(url: str) -> str:
    raw = str(url or "").strip()
    parsed = urlparse(raw)
    if parsed.scheme != "https" or (parsed.hostname or "").lower() != "api.worldbank.org":
        raise WorldBankSourceError("World Bank URL must use https://api.worldbank.org/")
    return raw


def assert_not_settling_monthly_cpi(market_source: str, market_title: str) -> None:
    """Block World Bank annual indicator from resolving monthly NISR CPI markets."""
    combined = f"{market_source} {market_title}".lower()
    if "nisr" in combined or ("cpi" in combined and ("urban" in combined or any(
        m in combined for m in (
            "january", "february", "march", "april", "may", "june",
            "july", "august", "september", "october", "november", "december",
            "dec 2026", "jan 2027",
        )
    ))):
        raise WorldBankSourceError(
            "World Bank annual inflation (FP.CPI.TOTL.ZG) is reference-only and cannot settle monthly NISR CPI markets"
        )


def parse_worldbank_cpi_json(raw_bytes: bytes) -> dict[str, Any]:
    if not raw_bytes:
        raise WorldBankSourceError("Empty World Bank payload")
    try:
        payload = json.loads(raw_bytes.decode("utf-8", errors="replace"))
    except json.JSONDecodeError as exc:
        raise WorldBankSourceError(f"Malformed World Bank JSON: {exc}") from exc
    if not isinstance(payload, list) or len(payload) < 2 or not isinstance(payload[1], list):
        raise WorldBankSourceError("Unexpected World Bank JSON envelope (expected [meta, rows])")

    observations = []
    for row in payload[1]:
        if not isinstance(row, dict) or row.get("value") is None:
            continue
        val = Decimal(str(row["value"])).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
        observations.append({
            "year": str(row.get("date") or "").strip(),
            "value_pct": str(val),
            "indicator": ((row.get("indicator") or {}).get("id") or "FP.CPI.TOTL.ZG"),
            "country": ((row.get("country") or {}).get("value") or "Rwanda"),
        })
    if not observations:
        raise WorldBankSourceError("No non-null annual CPI observations found in World Bank response")

    observations.sort(key=lambda r: r["year"], reverse=True)
    return {
        "source": SOURCE_KEY,
        "latest": observations[0],
        "series": observations,
    }


def run_worldbank(
    con,
    *,
    url: str | None = None,
    raw_bytes: bytes | None = None,
    fetch_remote: bool = False,
    fetcher=None,
    archive_dir: str | None = None,
    actor_id: int | None = None,
    dry_run: bool = False,
) -> dict[str, Any]:
    if not dry_run:
        db.assert_not_in_transaction(con, "worldbank.run_worldbank")
    target_url = validate_worldbank_url(url or DEFAULT_API_URL)
    if raw_bytes is None and not fetch_remote:
        raise WorldBankSourceError("Provide World Bank JSON bytes or set fetch_remote=True")

    http_status = 200
    http_meta: dict[str, Any] = {"upload": raw_bytes is not None}
    if raw_bytes is None and fetch_remote:
        call = fetcher or (lambda u: connectors.fetch_safe(u, headers={"User-Agent": USER_AGENT}, timeout=15.0))
        resp = call(target_url)
        http_status = int(getattr(resp, "status_code", 200) or 200)
        if http_status >= 400:
            raise WorldBankSourceError(f"World Bank API returned HTTP {http_status}")
        raw_bytes = getattr(resp, "content", None)
        if raw_bytes is None:
            raw_bytes = str(getattr(resp, "text", "")).encode("utf-8")
        http_meta = {"status_code": http_status, "content_type": "application/json"}

    parsed = parse_worldbank_cpi_json(raw_bytes or b"")
    latest = parsed["latest"]
    raw_payload = None
    obs = None
    if not dry_run:
        raw_payload = evidence.store_raw_payload(
            con,
            None,
            target_url,
            raw_bytes or b"",
            http_status=http_status,
            content_type="application/json",
            http_meta=http_meta,
            archive_dir=archive_dir,
            save_artifact=True,
        )
        obs = runner.record_observation(
            con,
            source=SOURCE_KEY,
            series_code=SERIES_WB_CPI_YOY,
            period=latest["year"],
            value=latest["value_pct"],
            unit="pct_yoy_annual",
            raw_payload_id=raw_payload["id"],
            source_url=target_url,
            actor_id=actor_id,
        )
    return {
        "ok": True,
        "dry_run": dry_run,
        "source": SOURCE_KEY,
        "period": latest["year"],
        "parsed": parsed,
        "raw_payload": raw_payload,
        "observation": obs,
    }


class WorldBankAdapter:
    key = SOURCE_KEY

    def test_connection(self, config: dict[str, Any]) -> dict[str, Any]:
        return {"ok": True, "url": DEFAULT_API_URL, "attribution": ATTRIBUTION}

    def sync(self, con, source_row, config: dict[str, Any]):
        return run_worldbank(con, fetch_remote=True)
