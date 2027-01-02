"""National Bank of Rwanda (BNR) Official FX & MPC Central Bank Rate (CBR) adapters.

Slice 4 (BNR Official FX):
- Gated behind `FEATURE_BNR_FX=0` (`app/config.py`) for remote `fxrates.bnr.rw` API polling.
- Extracts ONLY the official `Average` USD/RWF rate (ignores Buying and Selling).
- Kigali weekend / public-holiday carry-forward rule uses `prior_business_day`.
- Rejects third-party mirror URLs such as `AllRatesToday` (`allratestoday.com`).
- Immediate HTTP 403 / Cloudflare block error handling with zero blind retries.
- Day-over-day `>10%` outlier circuit breaker prevents corrupt observation promotion.
- Supports manual `bnr.rw` browser-exported CSV/HTML/JSON snapshot upload fallback.

Slice 5 (BNR MPC CBR):
- Standardized CBR (`>9.50% / =9.50% / <9.50%`, `% p.a.` to 2 decimal places).
- Manual MPC communiqué upload + explicit rejection of inflation (`19.5%`) & reserve ratio (`7.0%`) figures.
"""

from __future__ import annotations

import csv
import datetime as dt
import io
import json
import os
import re
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from html import unescape
from typing import Any
from urllib.parse import urlparse

from .. import connectors, db_core as db, evidence
from . import runner

SOURCE_KEY_FX = "bnr_fx"
SOURCE_KEY_CBR = "bnr_cbr"
SERIES_USD_RWF = "RWA.FX.USD.RWF.AVG"
SERIES_BNR_CBR = "RWA.MACRO.BNR.CBR"
DEFAULT_FX_API_URL = "https://fxrates.bnr.rw/api/v1/rates/daily"
DEFAULT_MPC_URL = "https://www.bnr.rw/monetary-policy/mpc-decisions"
USER_AGENT = "EsekokoMarkets/1.0 (+https://esekoko.rw)"
OUTLIER_MAX_PCT_MOVE = Decimal("0.10")
KIGALI_TZ = dt.timezone(dt.timedelta(hours=2))

ALLOWED_BNR_HOSTS = {"fxrates.bnr.rw", "www.bnr.rw", "bnr.rw"}
BLOCKED_MIRROR_DOMAINS = ("allratestoday", "xe.com", "exchangerates", "x-rates", "wise.com")

BNR_FX_CHECKLIST_KEYS = (
    "official_average_rate_confirmed",
    "not_buying_or_selling_confirmed",
    "business_day_rule_confirmed",
    "not_mirror_site_confirmed",
)

BNR_CBR_CHECKLIST_KEYS = (
    "official_mpc_communique_confirmed",
    "cbr_not_inflation_or_reserve_confirmed",
    "pct_pa_two_decimals_confirmed",
    "mpc_halt_timestamp_verified",
)


class BnrSourceError(ValueError):
    """Base error for BNR source validation and parsing."""


class BnrBlockedError(BnrSourceError):
    """Raised on HTTP 403 / Cloudflare challenge without blind retries."""

    def __init__(self, message: str, http_status: int = 403) -> None:
        super().__init__(message)
        self.http_status = http_status


class BnrOutlierError(BnrSourceError):
    """Raised when an FX move exceeds the 10% circuit-breaker threshold."""


def is_bnr_fx_feature_enabled() -> bool:
    return os.getenv("FEATURE_BNR_FX", "0").strip().lower() in ("1", "true", "yes", "on")


def validate_bnr_url(url: str) -> str:
    raw = str(url or "").strip()
    parsed = urlparse(raw)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https":
        raise BnrSourceError("BNR source URL must use HTTPS")
    if any(mir in host or mir in raw.lower() for mir in BLOCKED_MIRROR_DOMAINS):
        raise BnrSourceError(f"Rejected unofficial FX mirror URL ({host}); only official bnr.rw hosts are allowed")
    if host not in ALLOWED_BNR_HOSTS:
        raise BnrSourceError(f"BNR source host must be on bnr.rw / fxrates.bnr.rw, got '{host}'")
    return raw


def validate_bnr_fx_checklist(checklist: dict[str, Any] | None) -> dict[str, bool]:
    if not isinstance(checklist, dict):
        raise BnrSourceError("BNR FX determinations require the BNR FX verification checklist")
    normalized: dict[str, bool] = {}
    missing = []
    for k in BNR_FX_CHECKLIST_KEYS:
        val = bool(checklist.get(k))
        normalized[k] = val
        if not val:
            missing.append(k)
    if missing:
        raise BnrSourceError("Complete all BNR FX verification checklist items: " + ", ".join(missing))
    return normalized


def validate_bnr_cbr_checklist(checklist: dict[str, Any] | None) -> dict[str, bool]:
    if not isinstance(checklist, dict):
        raise BnrSourceError("BNR CBR determinations require the MPC/CBR verification checklist")
    normalized: dict[str, bool] = {}
    missing = []
    for k in BNR_CBR_CHECKLIST_KEYS:
        val = bool(checklist.get(k))
        normalized[k] = val
        if not val:
            missing.append(k)
    if missing:
        raise BnrSourceError("Complete all BNR CBR verification checklist items: " + ", ".join(missing))
    return normalized


def _parse_decimal(raw: Any, label: str) -> Decimal:
    cleaned = re.sub(r"[,\s%]", "", str(raw or "")).strip()
    try:
        return Decimal(cleaned)
    except InvalidOperation as exc:
        raise BnrSourceError(f"Invalid numeric {label}: '{raw}'") from exc


def parse_bnr_fx_payload(
    raw_bytes: bytes,
    *,
    currency: str = "USD",
    target_date: str | None = None,
) -> dict[str, Any]:
    """Parse JSON, CSV, or HTML snapshot from BNR and extract official Average USD/RWF rate."""
    if not raw_bytes:
        raise BnrSourceError("Empty BNR FX payload")
    text = raw_bytes.decode("utf-8", errors="replace").strip()
    target_ccy = currency.strip().upper()
    if "allratestoday" in text.lower():
        raise BnrSourceError("Rejected AllRatesToday mirror content; provide official BNR FX data")

    avg_rate: Decimal | None = None
    buying_ignored: Decimal | None = None
    selling_ignored: Decimal | None = None
    obs_date = target_date
    holiday_carried_forward = False
    holiday_note = None

    if text.startswith("{") or text.startswith("["):
        try:
            data = json.loads(text)
        except json.JSONDecodeError as exc:
            raise BnrSourceError(f"Malformed BNR FX JSON: {exc}") from exc
        if isinstance(data, dict):
            obs_date = str(data.get("prior_business_day") or data.get("date") or obs_date or "").strip() or None
            if data.get("holiday") or data.get("prior_business_day"):
                holiday_carried_forward = True
                holiday_note = str(data.get("holiday") or "Non-business day carry-forward")
            rows = data.get("rates") if isinstance(data.get("rates"), list) else []
        else:
            rows = data
        for item in rows:
            if not isinstance(item, dict):
                continue
            ccy = str(item.get("currency") or item.get("code") or "").strip().upper()
            if ccy != target_ccy:
                continue
            if item.get("average") is None and item.get("avg") is None and item.get("mid") is None:
                raise BnrSourceError(f"BNR FX row for {target_ccy} missing required 'Average' rate field")
            avg_val = item.get("average") if item.get("average") is not None else (item.get("avg") if item.get("avg") is not None else item.get("mid"))
            avg_rate = _parse_decimal(avg_val, "average rate")
            if item.get("buying") is not None:
                buying_ignored = _parse_decimal(item["buying"], "buying")
            if item.get("selling") is not None:
                selling_ignored = _parse_decimal(item["selling"], "selling")
            if item.get("date") and not holiday_carried_forward:
                obs_date = str(item["date"]).strip()
            break
    elif "<html" in text.lower() or "<table" in text.lower():
        # HTML table parser from bnr.rw browser snapshot
        rows_html = re.findall(r"<tr[^>]*>([\s\S]*?)</tr>", text, re.IGNORECASE)
        headers: list[str] = []
        for r_html in rows_html:
            cells = [
                re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", " ", c))).strip()
                for c in re.findall(r"<t[hd][^>]*>([\s\S]*?)</t[hd]>", r_html, re.IGNORECASE)
            ]
            if not cells:
                continue
            lower_cells = [c.lower() for c in cells]
            if not headers and any("avg" in c or "average" in c for c in lower_cells):
                headers = lower_cells
                continue
            if any(c.upper() == target_ccy or target_ccy in c.upper().split() for c in cells):
                avg_idx = next((i for i, h in enumerate(headers) if "average" in h or h == "avg"), None)
                if avg_idx is None:
                    # Standard BNR table column order: Currency, Buying, Average, Selling
                    avg_idx = 2 if len(cells) >= 4 else None
                if avg_idx is None or avg_idx >= len(cells):
                    raise BnrSourceError("HTML table row lacks identifiable 'Average' column")
                avg_rate = _parse_decimal(cells[avg_idx], "average rate")
                if len(cells) >= 4 and headers:
                    buy_idx = next((i for i, h in enumerate(headers) if "buy" in h), None)
                    sell_idx = next((i for i, h in enumerate(headers) if "sell" in h), None)
                    if buy_idx is not None and buy_idx < len(cells):
                        buying_ignored = _parse_decimal(cells[buy_idx], "buying")
                    if sell_idx is not None and sell_idx < len(cells):
                        selling_ignored = _parse_decimal(cells[sell_idx], "selling")
                break
    else:
        # CSV manual export from bnr.rw
        reader = csv.DictReader(io.StringIO(text))
        if not reader.fieldnames:
            raise BnrSourceError("Unrecognized BNR FX CSV format")
        norm_fields = {f.strip().lower(): f for f in reader.fieldnames}
        ccy_col = norm_fields.get("currency") or norm_fields.get("ccy") or norm_fields.get("code")
        avg_col = norm_fields.get("average") or norm_fields.get("avg") or norm_fields.get("mid")
        if not ccy_col or not avg_col:
            raise BnrSourceError("BNR FX CSV must contain Currency and Average columns")
        buy_col = norm_fields.get("buying") or norm_fields.get("buy")
        sell_col = norm_fields.get("selling") or norm_fields.get("sell")
        date_col = norm_fields.get("date")
        for row in reader:
            if (row.get(ccy_col) or "").strip().upper() == target_ccy:
                avg_rate = _parse_decimal(row.get(avg_col), "average rate")
                if buy_col and row.get(buy_col):
                    buying_ignored = _parse_decimal(row[buy_col], "buying")
                if sell_col and row.get(sell_col):
                    selling_ignored = _parse_decimal(row[sell_col], "selling")
                if date_col and row.get(date_col):
                    obs_date = row[date_col].strip()
                break

    if avg_rate is None and holiday_carried_forward and obs_date:
        return {
            "currency": target_ccy,
            "holiday_carried_forward": True,
            "holiday_note": holiday_note,
            "effective_business_day": obs_date,
            "average_rate": None,
            "buying_ignored": None,
            "selling_ignored": None,
        }

    if avg_rate is None:
        raise BnrSourceError(f"Official Average rate for {target_ccy} not found in BNR payload")

    if target_ccy == "USD" and (avg_rate < Decimal("500") or avg_rate > Decimal("5000")):
        raise BnrSourceError(f"BNR USD/RWF Average rate {avg_rate} outside sanity bounds [500, 5000]")

    avg_q = avg_rate.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return {
        "currency": target_ccy,
        "holiday_carried_forward": holiday_carried_forward,
        "holiday_note": holiday_note,
        "effective_business_day": obs_date or dt.datetime.now(KIGALI_TZ).date().isoformat(),
        "average_rate": str(avg_q),
        "buying_ignored": str(buying_ignored) if buying_ignored is not None else None,
        "selling_ignored": str(selling_ignored) if selling_ignored is not None else None,
    }


def check_fx_outlier(con, current_rate: Decimal, *, series_code: str = SERIES_USD_RWF) -> None:
    """Circuit breaker rejecting >10% day-over-day FX moves vs latest stored observation."""
    prev = con.execute(
        "SELECT value, period FROM observations WHERE series_code=? ORDER BY id DESC LIMIT 1",
        (series_code,),
    ).fetchone()
    if not prev:
        return
    try:
        prev_val = Decimal(str(prev["value"]))
    except InvalidOperation:
        return
    if prev_val <= 0:
        return
    pct_diff = abs(current_rate - prev_val) / prev_val
    if pct_diff > OUTLIER_MAX_PCT_MOVE:
        raise BnrOutlierError(
            f"BNR FX outlier circuit breaker triggered: {current_rate} differs by "
            f"{(pct_diff * 100):.2f}% (>10%) from previous {series_code} observation ({prev_val} on {prev['period']})"
        )


def parse_bnr_cbr_html(raw_bytes: bytes) -> dict[str, Any]:
    """Parse official BNR MPC Central Bank Rate (% p.a., 2 decimals), ignoring CPI & reserve ratios."""
    if not raw_bytes:
        raise BnrSourceError("Empty BNR MPC communique payload")
    text_raw = raw_bytes.decode("utf-8", errors="replace")
    plain = re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", " ", text_raw))).strip()
    if not plain:
        raise BnrSourceError("BNR MPC communique has no readable text")

    cbr_patterns = (
        r"(?:Central\s+Bank\s+Rate|policy\s+rate|\bCBR\b)[^.%]{0,80}?(?:at|to|is|of|held\s+at|maintained\s+at|raised\s+to|cut\s+to|set\s+at)?\s*([0-9]+(?:\.[0-9]+)?)\s*(?:percent|%)",
        r"([0-9]+(?:\.[0-9]+)?)\s*(?:percent|%)\s*(?:per\s+annum|p\.a\.)[^.]{0,60}?(?:Central\s+Bank\s+Rate|\bCBR\b)",
    )
    found: Decimal | None = None
    for pat in cbr_patterns:
        m = re.search(pat, plain, re.IGNORECASE)
        if m:
            found = Decimal(m.group(1)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            break

    if found is None:
        raise BnrSourceError(
            "Could not find an explicit Central Bank Rate (CBR) percentage in the BNR communique "
            "(refusing inflation or reserve requirement fallback)"
        )

    if found < Decimal("0") or found > Decimal("40"):
        raise BnrSourceError(f"Parsed BNR CBR {found}% outside sanity bounds [0%, 40%]")

    return {
        "cbr_rate_pct": str(found),
        "unit": "pct_pa",
        "text_excerpt": plain[:240],
    }


def evaluate_cbr_three_way(cbr_pct: Decimal, anchor_pct: Decimal = Decimal("9.50")) -> str:
    """Return >anchor / =anchor / <anchor key for standardized BNR CBR 3-way markets."""
    if cbr_pct > anchor_pct:
        return "hike"
    if cbr_pct < anchor_pct:
        return "cut"
    return "hold"


def run_bnr_fx(
    con,
    *,
    period: str | None = None,
    url: str | None = None,
    raw_bytes: bytes | None = None,
    currency: str = "USD",
    fetch_remote: bool = False,
    fetcher=None,
    bypass_feature_flag: bool = False,
    archive_dir: str | None = None,
    actor_id: int | None = None,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Operator-triggered BNR FX ingest (supports manual CSV/HTML upload or flagged API fetch)."""
    if not dry_run:
        db.assert_not_in_transaction(con, "bnr_fx.run_bnr_fx")
    target_url = validate_bnr_url(url or DEFAULT_FX_API_URL)
    if raw_bytes is None and not fetch_remote:
        raise BnrSourceError("Provide uploaded BNR FX CSV/HTML/JSON snapshot or set fetch_remote=True")

    if fetch_remote and not bypass_feature_flag and not is_bnr_fx_feature_enabled():
        raise BnrSourceError(
            "Remote BNR FX polling is disabled behind FEATURE_BNR_FX=0; enable flag or upload manual snapshot"
        )

    http_status = 200
    http_meta: dict[str, Any] = {"upload": raw_bytes is not None}
    content_type = "application/json"

    if raw_bytes is None and fetch_remote:
        api_key = os.getenv("BNR_FX_API_KEY", "").strip()
        hdrs = {"User-Agent": USER_AGENT}
        if api_key:
            hdrs["Authorization"] = f"Bearer {api_key}"
        call = fetcher or (lambda u: connectors.fetch_safe(u, headers=hdrs, timeout=15.0))
        resp = call(target_url)
        http_status = int(getattr(resp, "status_code", 200) or 200)
        if http_status == 403:
            raise BnrBlockedError(
                "BNR FX endpoint returned HTTP 403 (Cloudflare protection); stopped immediately without retry. "
                "Use manual bnr.rw CSV/HTML upload fallback.",
                http_status=403,
            )
        if http_status >= 400:
            raise BnrSourceError(f"BNR FX source returned HTTP {http_status} for {target_url}")
        raw_bytes = getattr(resp, "content", None)
        if raw_bytes is None:
            raw_bytes = str(getattr(resp, "text", "")).encode("utf-8")
        headers = getattr(resp, "headers", {}) or {}
        content_type = (headers.get("Content-Type") or "application/json").split(";")[0].strip()
        http_meta = {"status_code": http_status, "content_type": content_type}
    else:
        snippet = (raw_bytes or b"")[:200].decode("utf-8", errors="replace").lstrip()
        if snippet.startswith("<"):
            content_type = "text/html"
        elif not (snippet.startswith("{") or snippet.startswith("[")):
            content_type = "text/csv"

    parsed = parse_bnr_fx_payload(raw_bytes or b"", currency=currency, target_date=period)
    obs_period = period or parsed["effective_business_day"]

    if con is not None and parsed.get("average_rate") is not None:
        check_fx_outlier(con, Decimal(parsed["average_rate"]))

    raw_payload = None
    obs = None
    if not dry_run:
        raw_payload = evidence.store_raw_payload(
            con,
            None,
            target_url,
            raw_bytes or b"",
            http_status=http_status,
            content_type=content_type,
            http_meta=http_meta,
            archive_dir=archive_dir,
            save_artifact=True,
        )
        if parsed.get("average_rate") is not None:
            obs = runner.record_observation(
                con,
                source=SOURCE_KEY_FX,
                series_code=SERIES_USD_RWF,
                period=obs_period,
                value=parsed["average_rate"],
                unit="rwf_per_usd",
                raw_payload_id=raw_payload["id"],
                source_url=target_url,
                actor_id=actor_id,
            )

    return {
        "ok": True,
        "dry_run": dry_run,
        "source": SOURCE_KEY_FX,
        "period": obs_period,
        "parsed": parsed,
        "raw_payload": raw_payload,
        "observation": obs,
    }


def run_bnr_cbr(
    con,
    *,
    period: str,
    url: str | None = None,
    raw_bytes: bytes,
    anchor_pct: str = "9.50",
    archive_dir: str | None = None,
    actor_id: int | None = None,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Operator-triggered manual MPC communiqué archival & CBR extraction."""
    if not dry_run:
        db.assert_not_in_transaction(con, "bnr_fx.run_bnr_cbr")
    target_url = validate_bnr_url(url or DEFAULT_MPC_URL)
    parsed = parse_bnr_cbr_html(raw_bytes)
    outcome_key = evaluate_cbr_three_way(Decimal(parsed["cbr_rate_pct"]), Decimal(anchor_pct))
    raw_payload = None
    obs = None
    if not dry_run:
        raw_payload = evidence.store_raw_payload(
            con,
            None,
            target_url,
            raw_bytes,
            http_status=200,
            content_type="text/html",
            http_meta={"upload": True},
            archive_dir=archive_dir,
            save_artifact=True,
        )
        obs = runner.record_observation(
            con,
            source=SOURCE_KEY_CBR,
            series_code=SERIES_BNR_CBR,
            period=period,
            value=parsed["cbr_rate_pct"],
            unit="pct_pa",
            raw_payload_id=raw_payload["id"],
            source_url=target_url,
            actor_id=actor_id,
        )
    return {
        "ok": True,
        "dry_run": dry_run,
        "source": SOURCE_KEY_CBR,
        "period": period,
        "parsed": parsed,
        "three_way_outcome": outcome_key,
        "anchor_pct": anchor_pct,
        "raw_payload": raw_payload,
        "observation": obs,
    }
