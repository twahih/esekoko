"""M0 Control Centre backend foundations: pagination, global search, financial
investigations, audit explorer, evidence archive, and operational visibility.

All endpoints reuse the existing SQLite/double-entry ledger, authentication,
TOTP session checks, and role dependencies without altering exchange semantics.
"""
from __future__ import annotations

import asyncio
import base64
import binascii
import calendar
import datetime as dt
import json
import os
import time
from pathlib import Path
from typing import Any, Literal

from fastapi import Depends, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from . import backups, connectors, db, db_adapter, engine, evidence, lifecycle, market_copy, market_events, pg, rbac, secrets_tool, seed, sources, worker
from .sources import open_meteo
from .sources import templates as market_templates


DEFAULT_LIMIT = 50
MAX_LIMIT = 100
DEFAULT_SEARCH_LIMIT = 20
MAX_SEARCH_LIMIT = 50


class EvidenceVerifyRequest(BaseModel):
    reason: str = Field(default="Operator integrity check", min_length=1, max_length=400)


class BulkMarketLifecycleRequest(BaseModel):
    market_ids: list[int] = Field(min_length=1, max_length=50)
    action: Literal["publish", "pause", "resume", "close"]
    reason: str = Field(default="Batch market lifecycle action", min_length=3, max_length=400)


class CreateMarketsFromEventRequest(BaseModel):
    template_key: str = Field(min_length=1, max_length=80)
    open_at: float | None = None
    closes_at: float | None = None
    real_money_eligible: bool = False
    creation_mode: Literal["draft", "auto"] = "draft"


class BatchCreateMarketsRequest(BaseModel):
    entity_ids: list[int] | None = None
    apply_to_filtered: bool = False
    q: str = ""
    category: str = ""
    competition: str = ""
    source_key: str = ""
    status: str = ""
    eligibility: str = ""
    matchweek: int | None = None
    template_key: str | None = None
    creation_mode: Literal["draft", "auto"] = "auto"
    real_money_eligible: bool = False
    include_finished: bool = False


class CreateMarketFromObservationRequest(BaseModel):
    category: str = Field(default="Economy", min_length=2, max_length=60)
    comparison: Literal[">=", ">", "<=", "<", "=="] = ">="
    thresholds: list[float] = Field(min_length=1, max_length=10)
    title_override: str | None = Field(default=None, max_length=240)
    event_group_id: int | None = None
    create_event_group: bool = False
    event_group_title: str | None = Field(default=None, max_length=200)
    mutually_exclusive: bool = False
    initial_status: Literal["draft", "open", "closed"] = "draft"
    closes_at: float | None = None
    real_money_eligible: bool = False
    period_override: str | None = Field(default=None, max_length=64)


class ScheduleWeatherMarketsRequest(BaseModel):
    station_key: str = Field(default="kigali", min_length=2, max_length=32)
    variable_key: str = Field(default="rain", min_length=2, max_length=32)
    preset: Literal["today", "tomorrow", "date", "next_7_days", "month", "range"] = "next_7_days"
    date: str | None = Field(default=None, max_length=32)
    month: str | None = Field(default=None, max_length=16)
    start_date: str | None = Field(default=None, max_length=32)
    end_date: str | None = Field(default=None, max_length=32)
    structure: Literal["thresholds", "buckets"] = "thresholds"
    comparison: Literal[">=", ">", "<=", "<", "=="] = ">="
    thresholds: list[float] | None = Field(default=None, max_length=12)
    bucket_edges: list[float] | None = Field(default=None, max_length=8)
    title_override: str | None = Field(default=None, max_length=240)
    event_group_id: int | None = None
    event_group_title: str | None = Field(default=None, max_length=200)
    mutually_exclusive: bool | None = None
    open_at: float | None = None
    closes_at: float | None = None
    expected_publication_at: float | None = None
    initial_status: Literal["draft", "open", "closed"] = "draft"
    real_money_eligible: bool = False
    category: str = Field(default="Weather & farming", min_length=2, max_length=60)


class ScheduleEconomicMarketsRequest(BaseModel):
    indicator_key: Literal["nisr_cpi_yoy", "nisr_cpi_mom", "bnr_cbr", "bnr_fx", "wb_cpi_yoy"] = "nisr_cpi_yoy"
    period: str | None = Field(default=None, max_length=64)
    structure: Literal["thresholds", "buckets", "mpc_decision"] = "buckets"
    comparison: Literal[">=", ">", "<=", "<", "=="] = ">="
    thresholds: list[float] | None = Field(default=None, max_length=12)
    bucket_edges: list[float] | None = Field(default=None, max_length=8)
    baseline_rate: float | None = None
    title_override: str | None = None
    event_group_id: int | None = None
    event_group_title: str | None = None
    mutually_exclusive: bool | None = None
    open_at: float | None = None
    closes_at: float | None = None
    expected_publication_at: float | None = None
    initial_status: Literal["draft", "open", "closed"] = "draft"
    real_money_eligible: bool = False
    category: str | None = Field(default=None, max_length=60)


class CustomOutcomeInput(BaseModel):
    short_label_en: str = Field(min_length=1, max_length=64)
    short_label_rw: str = Field(default="", max_length=64)
    short_label_fr: str = Field(default="", max_length=64)
    title_en: str = Field(min_length=10, max_length=200)
    title_rw: str = Field(default="", max_length=200)
    title_fr: str = Field(default="", max_length=200)
    rules_en: str = Field(min_length=20, max_length=2000)
    rules_rw: str = Field(default="", max_length=2000)
    rules_fr: str = Field(default="", max_length=2000)
    outcome_key: str = Field(default="", max_length=64)


class CreateMultiOutcomeEventRequest(BaseModel):
    event_id: int | None = None
    category: str = Field(default="Economy", min_length=2, max_length=60)
    event_title_en: str = Field(default="", max_length=200)
    event_title_rw: str = Field(default="", max_length=200)
    event_title_fr: str = Field(default="", max_length=200)
    event_description_en: str = Field(default="", max_length=1000)
    event_description_rw: str = Field(default="", max_length=1000)
    event_description_fr: str = Field(default="", max_length=1000)
    mutually_exclusive: bool = True
    source: str = Field(min_length=3, max_length=160)
    open_at: float = 0.0
    closes_at: float
    expected_publication_at: float | None = None
    latest_determination_at: float | None = None
    delay_policy: str = Field(default="Follow the published market rules.", max_length=400)
    revision_policy: str = Field(default="Use the first official publication unless the rules say otherwise.", max_length=400)
    cancellation_policy: str = Field(default="Void if cancelled unless the rules define another outcome.", max_length=400)
    initial_status: Literal["draft", "open"] = "draft"
    real_money_eligible: bool = False
    idempotency_key: str | None = Field(default=None, max_length=120)
    outcomes: list[CustomOutcomeInput] = Field(min_length=1, max_length=16)


KIGALI_TZ = dt.timezone(dt.timedelta(hours=2))

ECONOMIC_INDICATORS: dict[str, dict[str, Any]] = {
    "nisr_cpi_yoy": {
        "key": "nisr_cpi_yoy",
        "series_code": "RWA.CPI.URBAN.YOY",
        "source_key": "nisr_cpi",
        "source_label": "NISR Consumer Price Index (Urban YoY)",
        "category": "Economy",
        "label_en": "Rwanda Urban CPI YoY inflation",
        "label_rw": "Izamuka ry'ibiciro mu mijyi (CPI YoY)",
        "label_fr": "Inflation urbaine CPI en glissement annuel",
        "unit": "%",
        "cadence": "monthly",
        "release_type": "first_published",
        "attribution": "NISR official monthly release (statistics.gov.rw)",
        "default_thresholds": [5.0, 6.0, 7.0],
        "default_bucket_edges": [5.0, 6.5],
        "supports_mpc": False,
        "note": "Monthly Urban CPI released around the 10th of the following month.",
    },
    "nisr_cpi_mom": {
        "key": "nisr_cpi_mom",
        "series_code": "RWA.CPI.URBAN.MOM",
        "source_key": "nisr_cpi",
        "source_label": "NISR Consumer Price Index (Urban MoM)",
        "category": "Economy",
        "label_en": "Rwanda Urban CPI MoM inflation",
        "label_rw": "Izamuka ry'ibiciro ku kwezi (CPI MoM)",
        "label_fr": "Inflation urbaine CPI mensuelle",
        "unit": "%",
        "cadence": "monthly",
        "release_type": "first_published",
        "attribution": "NISR official monthly release (statistics.gov.rw)",
        "default_thresholds": [0.0, 0.5, 1.0],
        "default_bucket_edges": [0.0, 0.8],
        "supports_mpc": False,
        "note": "Monthly Urban CPI month-on-month change.",
    },
    "bnr_cbr": {
        "key": "bnr_cbr",
        "series_code": "RWA.MACRO.BNR.CBR",
        "source_key": "bnr_cbr",
        "source_label": "National Bank of Rwanda (MPC Policy Rate)",
        "category": "Economy",
        "label_en": "BNR Central Bank Rate (CBR)",
        "label_rw": "Igipimo cy'inyungu ya BNR (CBR)",
        "label_fr": "Taux directeur de la BNR (CBR)",
        "unit": "%",
        "cadence": "mpc",
        "release_type": "mpc_decision",
        "attribution": "National Bank of Rwanda MPC communiqué (bnr.rw)",
        "default_thresholds": [6.25, 6.5, 6.75],
        "default_bucket_edges": [6.25, 6.75],
        "supports_mpc": True,
        "note": "Quarterly Monetary Policy Committee decision; trading halts prior to the communiqué release.",
    },
    "bnr_fx": {
        "key": "bnr_fx",
        "series_code": "RWA.FX.USD.RWF.AVG",
        "source_key": "bnr_fx",
        "source_label": "BNR Official Exchange Rate (Average USD/RWF)",
        "category": "Finance",
        "label_en": "BNR official average USD/RWF",
        "label_rw": "Igiciro cy'idolari cya BNR (USD/RWF)",
        "label_fr": "Taux officiel moyen USD/RWF (BNR)",
        "unit": "RWF",
        "cadence": "daily_or_monthly",
        "release_type": "official_daily_avg",
        "attribution": "BNR Official Average USD/RWF (excludes buying/selling spreads)",
        "default_thresholds": [1400.0, 1450.0, 1500.0],
        "default_bucket_edges": [1400.0, 1460.0],
        "supports_mpc": False,
        "note": "Weekends and public holidays carry forward the prior BNR business day.",
    },
    "wb_cpi_yoy": {
        "key": "wb_cpi_yoy",
        "series_code": "RWA.WB.CPI.YOY",
        "source_key": "worldbank",
        "source_label": "World Bank Open Data (Rwanda)",
        "category": "Economy",
        "label_en": "World Bank Rwanda annual CPI",
        "label_rw": "Ibiciro ku mwaka (World Bank)",
        "label_fr": "Inflation annuelle Rwanda (Banque mondiale)",
        "unit": "%",
        "cadence": "annual",
        "release_type": "annual_wdi",
        "attribution": "World Bank Open Data WDI FP.CPI.TOTL.ZG (CC BY 4.0)",
        "default_thresholds": [5.0, 6.5, 8.0],
        "default_bucket_edges": [5.0, 7.5],
        "supports_mpc": False,
        "note": "Slow annual WDI series suitable for full-year reference or long-horizon contracts.",
    },
}


def _resolve_economic_schedule(
    indicator_key: str,
    *,
    period: str | None = None,
    closes_at: float | None = None,
    expected_publication_at: float | None = None,
    open_at: float | None = None,
) -> dict[str, Any]:
    if indicator_key not in ECONOMIC_INDICATORS:
        raise HTTPException(400, f"Unknown economic indicator '{indicator_key}'")
    spec = ECONOMIC_INDICATORS[indicator_key]
    now_dt = dt.datetime.now(KIGALI_TZ)
    today = now_dt.date()

    raw_period = (period or "").strip()
    if not raw_period:
        if spec["cadence"] == "monthly":
            yr = today.year + (1 if today.month == 12 else 0)
            mo = 1 if today.month == 12 else today.month + 1
            raw_period = f"{yr:04d}-{mo:02d}"
        elif spec["cadence"] == "mpc":
            pub_d = today + dt.timedelta(days=30)
            raw_period = pub_d.isoformat()
        elif spec["cadence"] == "daily_or_monthly":
            yr = today.year + (1 if today.month == 12 else 0)
            mo = 1 if today.month == 12 else today.month + 1
            raw_period = f"{yr:04d}-{mo:02d}"
        else:
            raw_period = f"{today.year}"

    # Derive expected publication date from period unless explicitly supplied
    derived_pub_dt: dt.datetime | None = None
    if len(raw_period) == 7 and raw_period[4] == "-":
        try:
            yr, mo = int(raw_period[:4]), int(raw_period[5:7])
            if indicator_key in ("nisr_cpi_yoy", "nisr_cpi_mom"):
                pub_yr = yr + (1 if mo == 12 else 0)
                pub_mo = 1 if mo == 12 else mo + 1
                derived_pub_dt = dt.datetime(pub_yr, pub_mo, 10, 8, 0, tzinfo=KIGALI_TZ)
            else:
                last_day = calendar.monthrange(yr, mo)[1]
                derived_pub_dt = dt.datetime(yr, mo, last_day, 18, 0, tzinfo=KIGALI_TZ)
        except ValueError:
            derived_pub_dt = None
    elif len(raw_period) == 10 and raw_period[4] == "-" and raw_period[7] == "-":
        try:
            d = dt.date.fromisoformat(raw_period)
            pub_hour = 14 if indicator_key == "bnr_cbr" else 18
            derived_pub_dt = dt.datetime.combine(d, dt.time(pub_hour, 0), tzinfo=KIGALI_TZ)
        except ValueError:
            derived_pub_dt = None
    elif len(raw_period) == 4 and raw_period.isdigit():
        yr = int(raw_period)
        derived_pub_dt = dt.datetime(yr + 1, 5, 15, 12, 0, tzinfo=KIGALI_TZ)

    if derived_pub_dt is None:
        derived_pub_dt = dt.datetime.combine(today + dt.timedelta(days=21), dt.time(12, 0), tzinfo=KIGALI_TZ)

    exp_pub_ts = float(expected_publication_at) if expected_publication_at is not None else derived_pub_dt.timestamp()
    close_ts = float(closes_at) if closes_at is not None else (exp_pub_ts - 3600.0)
    if close_ts >= exp_pub_ts:
        raise HTTPException(400, "Market closes_at must be strictly earlier than expected_publication_at")

    latest_det_ts = exp_pub_ts + 48 * 3600.0
    now_ts = time.time()
    open_ts = float(open_at) if open_at is not None else min(now_ts, close_ts - 60.0)
    if open_ts >= close_ts:
        raise HTTPException(400, "Market open_at must be strictly earlier than closes_at")

    return {
        "indicator": spec,
        "period": raw_period,
        "open_at": open_ts,
        "closes_at": close_ts,
        "expected_publication_at": exp_pub_ts,
        "latest_determination_at": latest_det_ts,
    }


def _normalize_epoch(raw: Any) -> float | None:
    """Convert stored numeric or ISO-8601 timestamps into UTC epoch seconds."""
    if raw is None or isinstance(raw, bool):
        return None
    if isinstance(raw, (int, float)):
        val = float(raw)
        if val <= 0:
            return None
        return val / 1000.0 if val > 1e12 else val
    text = str(raw).strip()
    if not text:
        return None
    try:
        num = float(text)
        if num <= 0:
            return None
        return num / 1000.0 if num > 1e12 else num
    except ValueError:
        pass
    import datetime as dt
    try:
        parsed = dt.datetime.fromisoformat(text.replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=dt.timezone.utc)
        return parsed.timestamp()
    except ValueError:
        pass
    for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%Y-%m-%d"):
        try:
            parsed = dt.datetime.strptime(text[:19] if len(text) >= 19 else text, fmt).replace(tzinfo=dt.timezone.utc)
            return parsed.timestamp()
        except ValueError:
            continue
    return None


def _encode_cursor(payload: dict[str, Any]) -> str:
    raw = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    return base64.urlsafe_b64encode(raw).decode("ascii").rstrip("=")


def _decode_cursor(cursor: str | None) -> dict[str, Any] | None:
    if not cursor:
        return None
    text = cursor.strip()
    if not text:
        return None
    if len(text) > 512:
        raise HTTPException(400, "Invalid pagination cursor")
    padded = text + "=" * (-len(text) % 4)
    try:
        data = json.loads(base64.urlsafe_b64decode(padded.encode("ascii")).decode("utf-8"))
    except (binascii.Error, UnicodeDecodeError, json.JSONDecodeError, ValueError):
        raise HTTPException(400, "Invalid pagination cursor")
    if not isinstance(data, dict):
        raise HTTPException(400, "Invalid pagination cursor")
    return data


def _validate_limit(limit: int, *, maximum: int = MAX_LIMIT) -> int:
    if limit < 1 or limit > maximum:
        raise HTTPException(400, f"limit must be between 1 and {maximum}")
    return int(limit)


def _validate_range(created_from: float | None, created_to: float | None, label: str = "time") -> None:
    if created_from is not None and created_to is not None and created_from > created_to:
        raise HTTPException(400, f"Invalid {label} range: start must be <= end")


def _cursor_id(cursor_data: dict[str, Any] | None) -> int | None:
    if cursor_data is None:
        return None
    raw_id = cursor_data.get("id")
    if not isinstance(raw_id, int) or isinstance(raw_id, bool) or raw_id < 0:
        raise HTTPException(400, "Invalid pagination cursor")
    return raw_id


def _cursor_ts_id(cursor_data: dict[str, Any] | None) -> tuple[float, int] | None:
    if cursor_data is None:
        return None
    raw_ts = cursor_data.get("ts")
    raw_id = cursor_data.get("id")
    if (
        not isinstance(raw_ts, (int, float))
        or isinstance(raw_ts, bool)
        or not isinstance(raw_id, int)
        or isinstance(raw_id, bool)
        or raw_id < 0
    ):
        raise HTTPException(400, "Invalid pagination cursor")
    return float(raw_ts), raw_id


def _page_envelope(
    items: list[dict[str, Any]],
    *,
    limit: int,
    has_more: bool,
    next_cursor: str | None,
    mode: str = "cursor",
    sort: str = "id_desc",
    filters: dict[str, Any] | None = None,
    total: int | None = None,
    offset: int | None = None,
) -> dict[str, Any]:
    page: dict[str, Any] = {
        "mode": mode,
        "limit": limit,
        "returned": len(items),
        "has_more": has_more,
        "next_cursor": next_cursor,
    }
    if total is not None:
        page["total"] = int(total)
    if offset is not None:
        page["offset"] = int(offset)
    return {
        "items": items,
        "page": page,
        "sort": sort,
        "filters": {k: v for k, v in (filters or {}).items() if v is not None and v != ""},
    }


def _mask_phone(phone: str | None) -> str:
    if not phone:
        return ""
    s = str(phone)
    if len(s) <= 4:
        return "•" * len(s)
    return f"{s[:4]}••••{s[-2:]}"


def _parse_json_safe(raw: str | None) -> Any:
    if not raw:
        return None
    try:
        return json.loads(raw)
    except (TypeError, json.JSONDecodeError):
        return raw


def _write_audit(
    con,
    actor_id: int | None,
    action: str,
    target_type: str,
    target_id: int | None,
    details: dict[str, Any],
    *,
    reason: str | None = None,
    outcome: str = "success",
    before: dict[str, Any] | None = None,
    after: dict[str, Any] | None = None,
    request_id: str | None = None,
) -> None:
    con.execute(
        "INSERT INTO admin_audit "
        "(actor_id, action, target_type, target_id, details, created, "
        "reason, outcome, before_json, after_json, request_id) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        (
            actor_id,
            action,
            target_type,
            target_id,
            json.dumps(details, separators=(",", ":")),
            time.time(),
            reason,
            outcome,
            json.dumps(before, separators=(",", ":")) if before is not None else None,
            json.dumps(after, separators=(",", ":")) if after is not None else None,
            request_id,
        ),
    )


def _req_id(request: Request | None) -> str | None:
    if request is None:
        return None
    for header in ("x-request-id", "x-correlation-id"):
        val = (request.headers.get(header) or "").strip()
        if val:
            return val[:128]
    return None


def _role_allowed(user_row, *allowed_roles: str) -> bool:
    return rbac.role_allows(user_row["admin_role"], *allowed_roles)


def register_control_routes(app, conn, admin_roles, settings) -> None:
    """Register M0 Control Centre operational backend endpoints on `app`."""

    # ------------------------------------------------------------------
    # 1. Paginated Users Directory (v2; legacy GET /api/admin/users kept)
    # ------------------------------------------------------------------
    @app.get("/api/admin/v2/users")
    def control_users(
        q: str = "",
        kyc_status: str = "",
        role: str = "",
        is_admin: int | None = None,
        suspended: bool | None = None,
        created_from: float | None = None,
        created_to: float | None = None,
        sort: str = "created_desc",
        limit: int = DEFAULT_LIMIT,
        cursor: str | None = None,
        include_total: bool = True,
        user=Depends(admin_roles("cap:users_read")),
        con=Depends(conn),
    ):
        limit = _validate_limit(limit)
        _validate_range(created_from, created_to)
        if sort not in ("created_desc", "id_desc"):
            raise HTTPException(400, "sort must be created_desc or id_desc")
        if kyc_status and kyc_status not in ("none", "pending", "verified"):
            raise HTTPException(400, "Invalid kyc_status filter")
        if role and role not in rbac.ALL_ADMIN_ROLES_SET:
            raise HTTPException(400, "Invalid role filter")
        if is_admin is not None and is_admin not in (0, 1):
            raise HTTPException(400, "is_admin must be 0 or 1")

        now = time.time()
        clauses = ["is_bot=0"]
        args: list[Any] = []
        if q.strip():
            needle = q.strip()
            if needle.isdigit():
                clauses.append("(id=? OR phone LIKE ? OR name LIKE ?)")
                args.extend([int(needle), f"%{needle}%", f"%{needle}%"])
            else:
                clauses.append("(phone LIKE ? OR name LIKE ?)")
                args.extend([f"%{needle}%", f"%{needle}%"])
        if kyc_status:
            clauses.append("kyc_status=?")
            args.append(kyc_status)
        if role:
            clauses.append("admin_role=?")
            args.append(role)
        if is_admin is not None:
            clauses.append("is_admin=?")
            args.append(is_admin)
        if suspended is True:
            clauses.append("excluded_until>?")
            args.append(now)
        elif suspended is False:
            clauses.append("excluded_until<=?")
            args.append(now)
        if created_from is not None:
            clauses.append("created>=?")
            args.append(created_from)
        if created_to is not None:
            clauses.append("created<=?")
            args.append(created_to)

        where_base = " AND ".join(clauses)
        total = None
        if include_total:
            total = con.execute(f"SELECT COUNT(*) FROM users WHERE {where_base}", args).fetchone()[0]

        cur_data = _decode_cursor(cursor)
        page_clauses = list(clauses)
        page_args = list(args)
        if sort == "created_desc":
            key = _cursor_ts_id(cur_data)
            if key is not None:
                page_clauses.append("(created < ? OR (created = ? AND id < ?))")
                page_args.extend([key[0], key[0], key[1]])
            order_sql = "created DESC, id DESC"
        else:
            last_id = _cursor_id(cur_data)
            if last_id is not None:
                page_clauses.append("id < ?")
                page_args.append(last_id)
            order_sql = "id DESC"

        can_view_pii = rbac.can_view_pii(user["admin_role"])
        rows = con.execute(
            "SELECT id,phone,name,is_admin,admin_role,kyc_status,nid_last4,balance,"
            "deposit_limit,excluded_until,phone_verified,totp_enabled,created "
            f"FROM users WHERE {' AND '.join(page_clauses)} "
            f"ORDER BY {order_sql} LIMIT ?",
            [*page_args, limit + 1],
        ).fetchall()
        has_more = len(rows) > limit
        rows = rows[:limit]
        items = []
        for r in rows:
            item = dict(r)
            item["is_admin"] = bool(r["is_admin"])
            item["phone_verified"] = bool(r["phone_verified"])
            item["totp_enabled"] = bool(r["totp_enabled"])
            item["suspended"] = float(r["excluded_until"] or 0) > now
            if not can_view_pii:
                item["phone"] = _mask_phone(r["phone"])
                item["nid_last4"] = None
            items.append(item)
        next_cursor = None
        if has_more and rows:
            tail = rows[-1]
            next_cursor = _encode_cursor(
                {"ts": float(tail["created"]), "id": int(tail["id"])}
                if sort == "created_desc"
                else {"id": int(tail["id"])}
            )
        return _page_envelope(
            items,
            limit=limit,
            has_more=has_more,
            next_cursor=next_cursor,
            sort=sort,
            total=total,
            filters={
                "q": q.strip(),
                "kyc_status": kyc_status,
                "role": role,
                "is_admin": is_admin,
                "suspended": suspended,
                "created_from": created_from,
                "created_to": created_to,
            },
        )

    # ------------------------------------------------------------------
    # 2. Paginated Markets Catalog (v2; legacy GET /api/admin/markets kept)
    # ------------------------------------------------------------------
    @app.get("/api/admin/v2/markets")
    def control_markets(
        q: str = "",
        status: str = "",
        category: str = "",
        source: str = "",
        event_id: int | None = None,
        real_money_eligible: int | None = None,
        closes_from: float | None = None,
        closes_to: float | None = None,
        sort: str = "id_desc",
        limit: int = DEFAULT_LIMIT,
        cursor: str | None = None,
        include_total: bool = True,
        user=Depends(admin_roles("read_only")),
        con=Depends(conn),
    ):
        limit = _validate_limit(limit)
        _validate_range(closes_from, closes_to, label="closes_at")
        valid_statuses = {
            "draft", "scheduled", "open", "paused", "closed",
            "determined", "disputed", "settled", "voided",
        }
        if status and status not in valid_statuses:
            raise HTTPException(400, "Invalid market status filter")
        if sort not in ("id_desc", "closes_asc", "closes_desc"):
            raise HTTPException(400, "sort must be id_desc, closes_asc, or closes_desc")
        if real_money_eligible is not None and real_money_eligible not in (0, 1):
            raise HTTPException(400, "real_money_eligible must be 0 or 1")

        clauses = ["1=1"]
        args: list[Any] = []
        if q.strip():
            needle = q.strip()
            if needle.isdigit():
                clauses.append("(m.id=? OR m.title LIKE ? OR m.source LIKE ?)")
                args.extend([int(needle), f"%{needle}%", f"%{needle}%"])
            else:
                clauses.append("(m.title LIKE ? OR m.source LIKE ?)")
                args.extend([f"%{needle}%", f"%{needle}%"])
        if status:
            clauses.append("m.status=?")
            args.append(status)
        if category.strip():
            clauses.append("m.category=?")
            args.append(category.strip())
        if source.strip():
            clauses.append("m.source LIKE ?")
            args.append(f"%{source.strip()}%")
        if event_id is not None:
            clauses.append("m.event_id=?")
            args.append(event_id)
        if real_money_eligible is not None:
            clauses.append("m.real_money_eligible=?")
            args.append(real_money_eligible)
        if closes_from is not None:
            clauses.append("m.closes_at>=?")
            args.append(closes_from)
        if closes_to is not None:
            clauses.append("m.closes_at<=?")
            args.append(closes_to)

        where_base = " AND ".join(clauses)
        total = None
        if include_total:
            total = con.execute(f"SELECT COUNT(*) FROM markets m WHERE {where_base}", args).fetchone()[0]

        cur_data = _decode_cursor(cursor)
        page_clauses = list(clauses)
        page_args = list(args)
        if sort == "closes_asc":
            key = _cursor_ts_id(cur_data)
            if key is not None:
                page_clauses.append("(m.closes_at > ? OR (m.closes_at = ? AND m.id > ?))")
                page_args.extend([key[0], key[0], key[1]])
            order_sql = "m.closes_at ASC, m.id ASC"
        elif sort == "closes_desc":
            key = _cursor_ts_id(cur_data)
            if key is not None:
                page_clauses.append("(m.closes_at < ? OR (m.closes_at = ? AND m.id < ?))")
                page_args.extend([key[0], key[0], key[1]])
            order_sql = "m.closes_at DESC, m.id DESC"
        else:
            last_id = _cursor_id(cur_data)
            if last_id is not None:
                page_clauses.append("m.id < ?")
                page_args.append(last_id)
            order_sql = "m.id DESC"

        rows = con.execute(
            "SELECT m.id,m.event_id,m.category,m.title,m.title_rw,m.title_en,m.title_fr,"
            "m.rules_rw,m.rules_en,m.rules_fr,m.source,m.status,m.outcome,"
            "m.open_at,m.closes_at,m.expected_publication_at,m.latest_determination_at,"
            "m.contract_type,m.line,m.game_id,m.real_money_eligible,m.created,"
            "m.yes_label_en,m.yes_label_fr,m.yes_label_rw,"
            "m.no_label_en,m.no_label_fr,m.no_label_rw,"
            "m.yes_condition_en,m.yes_condition_fr,m.yes_condition_rw,"
            "m.no_condition_en,m.no_condition_fr,m.no_condition_rw,m.wording_reviewed "
            f"FROM markets m WHERE {' AND '.join(page_clauses)} "
            f"ORDER BY {order_sql} LIMIT ?",
            [*page_args, limit + 1],
        ).fetchall()
        has_more = len(rows) > limit
        rows = rows[:limit]

        open_order_counts: dict[int, int] = {}
        trade_counts: dict[int, int] = {}
        if rows:
            mids = [int(r["id"]) for r in rows]
            ph = ",".join("?" for _ in mids)
            for c_row in con.execute(
                f"SELECT market_id, COUNT(*) AS cnt FROM orders "
                f"WHERE status='open' AND market_id IN ({ph}) GROUP BY market_id",
                mids,
            ).fetchall():
                open_order_counts[int(c_row["market_id"])] = int(c_row["cnt"])
            for t_row in con.execute(
                f"SELECT market_id, COALESCE(SUM(qty),0) AS vol FROM trades "
                f"WHERE market_id IN ({ph}) GROUP BY market_id",
                mids,
            ).fetchall():
                trade_counts[int(t_row["market_id"])] = int(t_row["vol"])

        wording_cols = (
            "yes_label_en", "yes_label_fr", "yes_label_rw",
            "no_label_en", "no_label_fr", "no_label_rw",
            "yes_condition_en", "yes_condition_fr", "yes_condition_rw",
            "no_condition_en", "no_condition_fr", "no_condition_rw",
        )
        translation_cols = ("title_en", "title_fr", "title_rw", "rules_en", "rules_fr", "rules_rw")
        now_ts = time.time()
        items = []
        for r in rows:
            item = dict(r)
            item["real_money_eligible"] = bool(r["real_money_eligible"])
            item["open_order_count"] = open_order_counts.get(int(r["id"]), 0)
            item["trade_volume_contracts"] = trade_counts.get(int(r["id"]), 0)
            wording_ok = all(
                isinstance(r[c], str) and r[c].strip() for c in wording_cols
            )
            translations_ok = all(
                isinstance(r[c], str) and r[c].strip() for c in translation_cols
            )
            close_valid = float(r["closes_at"] or 0) > now_ts
            reviewed = bool(r["wording_reviewed"]) if r["wording_reviewed"] else False
            blockers: list[str] = []
            if not close_valid:
                blockers.append("closes_in_past")
            if not translations_ok:
                blockers.append("translations_missing")
            if not wording_ok:
                blockers.append("wording_missing")
            elif not reviewed:
                blockers.append("wording_unreviewed")
            item["wording_complete"] = wording_ok
            item["wording_reviewed"] = reviewed
            item["translations_complete"] = translations_ok
            item["close_time_valid"] = close_valid
            item["publish_blockers"] = blockers
            item["publish_ready"] = (
                str(r["status"]) in ("draft", "scheduled")
                and close_valid
                and translations_ok
                and wording_ok
            )
            # Strip raw translation blobs to keep catalog payload compact
            for c in translation_cols:
                item.pop(c, None)
            items.append(item)

        status_counts: dict[str, int] = {st: 0 for st in valid_statuses}
        total_all = 0
        for sc_row in con.execute("SELECT status, COUNT(*) AS cnt FROM markets GROUP BY status").fetchall():
            st_key = str(sc_row["status"])
            cnt = int(sc_row["cnt"])
            status_counts[st_key] = cnt
            total_all += cnt
        status_counts["all"] = total_all

        next_cursor = None
        if has_more and rows:
            tail = rows[-1]
            next_cursor = _encode_cursor(
                {"ts": float(tail["closes_at"]), "id": int(tail["id"])}
                if sort in ("closes_asc", "closes_desc")
                else {"id": int(tail["id"])}
            )
        envelope = _page_envelope(
            items,
            limit=limit,
            has_more=has_more,
            next_cursor=next_cursor,
            sort=sort,
            total=total,
            filters={
                "q": q.strip(),
                "status": status,
                "category": category.strip(),
                "source": source.strip(),
                "event_id": event_id,
                "real_money_eligible": real_money_eligible,
                "closes_from": closes_from,
                "closes_to": closes_to,
            },
        )
        envelope["status_counts"] = status_counts
        return envelope

    # ------------------------------------------------------------------
    # 3. Global Orders & Trades Supervision
    # ------------------------------------------------------------------
    @app.get("/api/admin/orders")
    def control_orders(
        market_id: int | None = None,
        user_id: int | None = None,
        status: str = "",
        side: str = "",
        is_bot: int | None = None,
        created_from: float | None = None,
        created_to: float | None = None,
        limit: int = DEFAULT_LIMIT,
        cursor: str | None = None,
        include_total: bool = True,
        user=Depends(admin_roles("read_only")),
        con=Depends(conn),
    ):
        limit = _validate_limit(limit)
        _validate_range(created_from, created_to)
        if status and status not in ("open", "filled", "cancelled"):
            raise HTTPException(400, "Invalid order status filter")
        if side and side not in ("yes", "no"):
            raise HTTPException(400, "Invalid side filter")
        if is_bot is not None and is_bot not in (0, 1):
            raise HTTPException(400, "is_bot must be 0 or 1")

        clauses = ["1=1"]
        args: list[Any] = []
        if market_id is not None:
            clauses.append("o.market_id=?")
            args.append(market_id)
        if user_id is not None:
            clauses.append("o.user_id=?")
            args.append(user_id)
        if status:
            clauses.append("o.status=?")
            args.append(status)
        if side:
            clauses.append("o.side=?")
            args.append(side)
        if is_bot is not None:
            clauses.append("u.is_bot=?")
            args.append(is_bot)
        if created_from is not None:
            clauses.append("o.created>=?")
            args.append(created_from)
        if created_to is not None:
            clauses.append("o.created<=?")
            args.append(created_to)

        where_base = " AND ".join(clauses)
        total = None
        if include_total:
            total = con.execute(
                f"SELECT COUNT(*) FROM orders o JOIN users u ON u.id=o.user_id WHERE {where_base}",
                args,
            ).fetchone()[0]

        last_id = _cursor_id(_decode_cursor(cursor))
        page_clauses = list(clauses)
        page_args = list(args)
        if last_id is not None:
            page_clauses.append("o.id < ?")
            page_args.append(last_id)

        rows = con.execute(
            "SELECT o.id,o.user_id,o.market_id,o.side,o.price,o.qty,o.remaining,"
            "o.status,o.time_in_force,o.post_only,o.created,"
            "u.name AS user_name,u.is_bot,m.title AS market_title,m.status AS market_status "
            "FROM orders o JOIN users u ON u.id=o.user_id "
            "JOIN markets m ON m.id=o.market_id "
            f"WHERE {' AND '.join(page_clauses)} ORDER BY o.id DESC LIMIT ?",
            [*page_args, limit + 1],
        ).fetchall()
        has_more = len(rows) > limit
        rows = rows[:limit]
        items = []
        for r in rows:
            item = dict(r)
            item["is_bot"] = bool(r["is_bot"])
            item["post_only"] = bool(r["post_only"])
            item["filled"] = int(r["qty"]) - int(r["remaining"])
            items.append(item)
        next_cursor = _encode_cursor({"id": int(rows[-1]["id"])}) if has_more and rows else None
        return _page_envelope(
            items,
            limit=limit,
            has_more=has_more,
            next_cursor=next_cursor,
            total=total,
            filters={
                "market_id": market_id,
                "user_id": user_id,
                "status": status,
                "side": side,
                "is_bot": is_bot,
                "created_from": created_from,
                "created_to": created_to,
            },
        )

    @app.get("/api/admin/trades")
    def control_trades(
        market_id: int | None = None,
        user_id: int | None = None,
        bot_only: bool | None = None,
        created_from: float | None = None,
        created_to: float | None = None,
        limit: int = DEFAULT_LIMIT,
        cursor: str | None = None,
        include_total: bool = True,
        user=Depends(admin_roles("read_only")),
        con=Depends(conn),
    ):
        limit = _validate_limit(limit)
        _validate_range(created_from, created_to)

        clauses = ["1=1"]
        args: list[Any] = []
        if market_id is not None:
            clauses.append("t.market_id=?")
            args.append(market_id)
        if user_id is not None:
            clauses.append("(o1.user_id=? OR o2.user_id=?)")
            args.extend([user_id, user_id])
        if bot_only is True:
            clauses.append("(u1.is_bot=1 OR u2.is_bot=1)")
        elif bot_only is False:
            clauses.append("(u1.is_bot=0 AND u2.is_bot=0)")
        if created_from is not None:
            clauses.append("t.created>=?")
            args.append(created_from)
        if created_to is not None:
            clauses.append("t.created<=?")
            args.append(created_to)

        join_sql = (
            "FROM trades t JOIN markets m ON m.id=t.market_id "
            "JOIN orders o1 ON o1.id=t.taker_order "
            "JOIN orders o2 ON o2.id=t.maker_order "
            "JOIN users u1 ON u1.id=o1.user_id "
            "JOIN users u2 ON u2.id=o2.user_id"
        )
        where_base = " AND ".join(clauses)
        total = None
        if include_total:
            total = con.execute(f"SELECT COUNT(*) {join_sql} WHERE {where_base}", args).fetchone()[0]

        last_id = _cursor_id(_decode_cursor(cursor))
        page_clauses = list(clauses)
        page_args = list(args)
        if last_id is not None:
            page_clauses.append("t.id < ?")
            page_args.append(last_id)

        rows = con.execute(
            "SELECT t.id,t.market_id,t.yes_price,t.qty,t.taker_order,t.maker_order,t.created,"
            "m.title AS market_title,o1.user_id AS taker_user,o2.user_id AS maker_user,"
            "u1.name AS taker_name,u2.name AS maker_name,"
            "u1.is_bot AS taker_is_bot,u2.is_bot AS maker_is_bot "
            f"{join_sql} WHERE {' AND '.join(page_clauses)} ORDER BY t.id DESC LIMIT ?",
            [*page_args, limit + 1],
        ).fetchall()
        has_more = len(rows) > limit
        rows = rows[:limit]
        items = []
        for r in rows:
            item = dict(r)
            item["taker_is_bot"] = bool(r["taker_is_bot"])
            item["maker_is_bot"] = bool(r["maker_is_bot"])
            item["has_bot_participant"] = bool(r["taker_is_bot"] or r["maker_is_bot"])
            items.append(item)
        next_cursor = _encode_cursor({"id": int(rows[-1]["id"])}) if has_more and rows else None
        return _page_envelope(
            items,
            limit=limit,
            has_more=has_more,
            next_cursor=next_cursor,
            total=total,
            filters={
                "market_id": market_id,
                "user_id": user_id,
                "bot_only": bot_only,
                "created_from": created_from,
                "created_to": created_to,
            },
        )

    # ------------------------------------------------------------------
    # 4. Ledger Explorer, Payments, Adjustments & Financial Investigations
    # ------------------------------------------------------------------
    @app.get("/api/admin/ledger")
    def control_ledger(
        user_id: int | None = None,
        account: str = "",
        kind: str = "",
        ref: str = "",
        created_from: float | None = None,
        created_to: float | None = None,
        limit: int = DEFAULT_LIMIT,
        cursor: str | None = None,
        include_total: bool = True,
        user=Depends(admin_roles("cap:finance_read")),
        con=Depends(conn),
    ):
        limit = _validate_limit(limit)
        _validate_range(created_from, created_to)
        clauses = ["1=1"]
        args: list[Any] = []
        if user_id is not None:
            clauses.append("l.user_id=?")
            args.append(user_id)
        if account.strip():
            clauses.append("l.account=?")
            args.append(account.strip())
        if kind.strip():
            clauses.append("l.kind=?")
            args.append(kind.strip())
        if ref.strip():
            clauses.append("l.ref=?")
            args.append(ref.strip())
        if created_from is not None:
            clauses.append("l.created>=?")
            args.append(created_from)
        if created_to is not None:
            clauses.append("l.created<=?")
            args.append(created_to)

        where_base = " AND ".join(clauses)
        total = None
        if include_total:
            total = con.execute(f"SELECT COUNT(*) FROM ledger l WHERE {where_base}", args).fetchone()[0]

        last_id = _cursor_id(_decode_cursor(cursor))
        page_clauses = list(clauses)
        page_args = list(args)
        if last_id is not None:
            page_clauses.append("l.id < ?")
            page_args.append(last_id)

        rows = con.execute(
            "SELECT l.id,l.user_id,l.account,l.amount,l.kind,l.ref,l.created,"
            "u.name AS user_name,u.is_bot AS user_is_bot "
            "FROM ledger l LEFT JOIN users u ON u.id=l.user_id "
            f"WHERE {' AND '.join(page_clauses)} ORDER BY l.id DESC LIMIT ?",
            [*page_args, limit + 1],
        ).fetchall()
        has_more = len(rows) > limit
        rows = rows[:limit]
        items = []
        for r in rows:
            item = dict(r)
            item["user_is_bot"] = bool(r["user_is_bot"]) if r["user_is_bot"] is not None else False
            items.append(item)
        next_cursor = _encode_cursor({"id": int(rows[-1]["id"])}) if has_more and rows else None
        return _page_envelope(
            items,
            limit=limit,
            has_more=has_more,
            next_cursor=next_cursor,
            total=total,
            filters={
                "user_id": user_id,
                "account": account.strip(),
                "kind": kind.strip(),
                "ref": ref.strip(),
                "created_from": created_from,
                "created_to": created_to,
            },
        )

    @app.get("/api/admin/ledger/{entry_id}")
    def control_ledger_detail(
        entry_id: int,
        user=Depends(admin_roles("cap:finance_read")),
        con=Depends(conn),
    ):
        row = con.execute(
            "SELECT l.id,l.user_id,l.account,l.amount,l.kind,l.ref,l.created,"
            "u.name AS user_name,u.is_bot AS user_is_bot "
            "FROM ledger l LEFT JOIN users u ON u.id=l.user_id WHERE l.id=?",
            (entry_id,),
        ).fetchone()
        if not row:
            raise HTTPException(404, "Ledger entry not found")
        siblings: list[dict[str, Any]] = []
        ref_sum: int | None = None
        linked_payment = None
        linked_adjustment = None
        ref = row["ref"]
        if ref:
            sib_rows = con.execute(
                "SELECT l.id,l.user_id,l.account,l.amount,l.kind,l.ref,l.created,"
                "u.name AS user_name FROM ledger l LEFT JOIN users u ON u.id=l.user_id "
                "WHERE l.ref=? ORDER BY l.id ASC LIMIT 100",
                (ref,),
            ).fetchall()
            siblings = [dict(s) for s in sib_rows]
            ref_sum = int(
                con.execute("SELECT COALESCE(SUM(amount),0) FROM ledger WHERE ref=?", (ref,)).fetchone()[0]
            )
            if ref.startswith("adjustment:") and ref.split(":", 1)[1].isdigit():
                adj = con.execute(
                    "SELECT * FROM settlement_adjustments WHERE id=?",
                    (int(ref.split(":", 1)[1]),),
                ).fetchone()
                linked_adjustment = dict(adj) if adj else None
            pay = con.execute(
                "SELECT id,user_id,direction,amount,reference,rail,account_hint,status,created "
                "FROM payments WHERE reference=?",
                (ref.removeprefix("payment:"),),
            ).fetchone()
            linked_payment = dict(pay) if pay else None
        return {
            "entry": dict(row),
            "siblings": siblings,
            "ref_net_amount": ref_sum,
            "ref_balanced": (ref_sum == 0) if ref_sum is not None else None,
            "linked_payment": linked_payment,
            "linked_adjustment": linked_adjustment,
        }

    @app.get("/api/admin/payments")
    def control_payments(
        status: str = "",
        direction: str = "",
        rail: str = "",
        user_id: int | None = None,
        reference: str = "",
        created_from: float | None = None,
        created_to: float | None = None,
        limit: int = DEFAULT_LIMIT,
        cursor: str | None = None,
        include_total: bool = True,
        user=Depends(admin_roles("cap:finance_read")),
        con=Depends(conn),
    ):
        limit = _validate_limit(limit)
        _validate_range(created_from, created_to)
        if direction and direction not in ("deposit", "withdrawal"):
            raise HTTPException(400, "direction must be deposit or withdrawal")
        clauses = ["1=1"]
        args: list[Any] = []
        if status.strip():
            clauses.append("p.status=?")
            args.append(status.strip())
        if direction:
            clauses.append("p.direction=?")
            args.append(direction)
        if rail.strip():
            clauses.append("p.rail=?")
            args.append(rail.strip())
        if user_id is not None:
            clauses.append("p.user_id=?")
            args.append(user_id)
        if reference.strip():
            clauses.append("p.reference=?")
            args.append(reference.strip())
        if created_from is not None:
            clauses.append("p.created>=?")
            args.append(created_from)
        if created_to is not None:
            clauses.append("p.created<=?")
            args.append(created_to)

        where_base = " AND ".join(clauses)
        total = None
        if include_total:
            total = con.execute(f"SELECT COUNT(*) FROM payments p WHERE {where_base}", args).fetchone()[0]

        last_id = _cursor_id(_decode_cursor(cursor))
        page_clauses = list(clauses)
        page_args = list(args)
        if last_id is not None:
            page_clauses.append("p.id < ?")
            page_args.append(last_id)

        rows = con.execute(
            "SELECT p.id,p.user_id,p.direction,p.amount,p.reference,p.rail,"
            "p.account_hint,p.status,p.created,u.name AS user_name "
            "FROM payments p JOIN users u ON u.id=p.user_id "
            f"WHERE {' AND '.join(page_clauses)} ORDER BY p.id DESC LIMIT ?",
            [*page_args, limit + 1],
        ).fetchall()
        has_more = len(rows) > limit
        rows = rows[:limit]
        items = [dict(r) for r in rows]
        next_cursor = _encode_cursor({"id": int(rows[-1]["id"])}) if has_more and rows else None
        return _page_envelope(
            items,
            limit=limit,
            has_more=has_more,
            next_cursor=next_cursor,
            total=total,
            filters={
                "status": status.strip(),
                "direction": direction,
                "rail": rail.strip(),
                "user_id": user_id,
                "reference": reference.strip(),
                "created_from": created_from,
                "created_to": created_to,
            },
        )

    @app.get("/api/admin/adjustments")
    def control_adjustments(
        status: str = "",
        market_id: int | None = None,
        user_id: int | None = None,
        limit: int = DEFAULT_LIMIT,
        cursor: str | None = None,
        include_total: bool = True,
        user=Depends(admin_roles("cap:finance_read", "cap:adjustment_propose")),
        con=Depends(conn),
    ):
        limit = _validate_limit(limit)
        if status and status not in ("proposed", "approved", "rejected"):
            raise HTTPException(400, "Invalid adjustment status filter")
        clauses = ["1=1"]
        args: list[Any] = []
        if status:
            clauses.append("a.status=?")
            args.append(status)
        if market_id is not None:
            clauses.append("a.market_id=?")
            args.append(market_id)
        if user_id is not None:
            clauses.append("a.user_id=?")
            args.append(user_id)
        where_base = " AND ".join(clauses)
        total = None
        if include_total:
            total = con.execute(
                f"SELECT COUNT(*) FROM settlement_adjustments a WHERE {where_base}", args
            ).fetchone()[0]
        last_id = _cursor_id(_decode_cursor(cursor))
        page_clauses = list(clauses)
        page_args = list(args)
        if last_id is not None:
            page_clauses.append("a.id < ?")
            page_args.append(last_id)
        rows = con.execute(
            "SELECT a.*,m.title AS market_title,u.name AS user_name,"
            "p.name AS proposer_name,ap.name AS approver_name "
            "FROM settlement_adjustments a "
            "LEFT JOIN markets m ON m.id=a.market_id "
            "LEFT JOIN users u ON u.id=a.user_id "
            "LEFT JOIN users p ON p.id=a.proposer_id "
            "LEFT JOIN users ap ON ap.id=a.approver_id "
            f"WHERE {' AND '.join(page_clauses)} ORDER BY a.id DESC LIMIT ?",
            [*page_args, limit + 1],
        ).fetchall()
        has_more = len(rows) > limit
        rows = rows[:limit]
        next_cursor = _encode_cursor({"id": int(rows[-1]["id"])}) if has_more and rows else None
        return _page_envelope(
            [dict(r) for r in rows],
            limit=limit,
            has_more=has_more,
            next_cursor=next_cursor,
            total=total,
            filters={"status": status, "market_id": market_id, "user_id": user_id},
        )

    @app.get("/api/admin/finance/investigations")
    def control_finance_investigations(
        large_threshold: int = Query(default=100_000, ge=1, le=1_000_000_000),
        max_items: int = Query(default=50, ge=1, le=100),
        user=Depends(admin_roles("cap:finance_read")),
        con=Depends(conn),
    ):
        health_info = db.health(con)
        user_mismatch_rows = con.execute(
            "SELECT u.id,u.name,u.is_bot,u.balance,"
            "COALESCE((SELECT SUM(l.amount) FROM ledger l WHERE l.user_id=u.id AND l.account='user'),0) AS ledger_sum "
            "FROM users u "
            "WHERE u.balance <> COALESCE((SELECT SUM(l.amount) FROM ledger l WHERE l.user_id=u.id AND l.account='user'),0) "
            "ORDER BY u.id ASC LIMIT ?",
            (max_items + 1,),
        ).fetchall()
        user_mismatches = []
        for r in user_mismatch_rows[:max_items]:
            user_mismatches.append({
                "user_id": int(r["id"]),
                "name": r["name"],
                "is_bot": bool(r["is_bot"]),
                "balance": int(r["balance"]),
                "ledger_sum": int(r["ledger_sum"]),
                "delta": int(r["balance"]) - int(r["ledger_sum"]),
            })

        sys_mismatch_rows = con.execute(
            "SELECT s.name,s.balance,"
            "COALESCE((SELECT SUM(l.amount) FROM ledger l WHERE l.account=s.name),0) AS ledger_sum "
            "FROM system_accounts s "
            "WHERE s.balance <> COALESCE((SELECT SUM(l.amount) FROM ledger l WHERE l.account=s.name),0) "
            "ORDER BY s.name ASC LIMIT ?",
            (max_items + 1,),
        ).fetchall()
        system_mismatches = [
            {
                "account": r["name"],
                "balance": int(r["balance"]),
                "ledger_sum": int(r["ledger_sum"]),
                "delta": int(r["balance"]) - int(r["ledger_sum"]),
            }
            for r in sys_mismatch_rows[:max_items]
        ]

        unbalanced_ref_rows = con.execute(
            "SELECT ref, COUNT(*) AS entry_count, SUM(amount) AS net_amount "
            "FROM ledger WHERE ref IS NOT NULL AND ref <> '' "
            "GROUP BY ref HAVING SUM(amount) <> 0 "
            "ORDER BY ABS(SUM(amount)) DESC, ref ASC LIMIT ?",
            (max_items + 1,),
        ).fetchall()
        unbalanced_refs = [dict(r) for r in unbalanced_ref_rows[:max_items]]

        missing_ref_count = con.execute(
            "SELECT COUNT(*) FROM ledger WHERE ref IS NULL OR ref=''"
        ).fetchone()[0]
        missing_ref_samples = [
            dict(r)
            for r in con.execute(
                "SELECT id,user_id,account,amount,kind,created FROM ledger "
                "WHERE ref IS NULL OR ref='' ORDER BY id DESC LIMIT ?",
                (min(max_items, 20),),
            ).fetchall()
        ]

        dup_payment_rows = con.execute(
            "SELECT reference, COUNT(*) AS cnt FROM payments "
            "GROUP BY reference HAVING COUNT(*) > 1 LIMIT ?",
            (max_items,),
        ).fetchall()
        payments_missing_ledger = [
            dict(r)
            for r in con.execute(
                "SELECT p.id,p.user_id,p.direction,p.amount,p.reference,p.status,p.created "
                "FROM payments p "
                "WHERE p.status IN ('paid','succeeded','completed') "
                "AND NOT EXISTS ("
                "  SELECT 1 FROM ledger l WHERE l.ref=p.reference OR l.ref='payment:' || p.reference"
                ") ORDER BY p.id DESC LIMIT ?",
                (max_items + 1,),
            ).fetchall()
        ]

        adj_missing_ledger = [
            dict(r)
            for r in con.execute(
                "SELECT a.id,a.market_id,a.user_id,a.amount,a.status,a.approved_at "
                "FROM settlement_adjustments a "
                "WHERE a.status='approved' AND NOT EXISTS ("
                "  SELECT 1 FROM ledger l WHERE l.ref='adjustment:' || a.id"
                ") ORDER BY a.id DESC LIMIT ?",
                (max_items + 1,),
            ).fetchall()
        ]

        large_adj_rows = [
            dict(r)
            for r in con.execute(
                "SELECT a.id,a.market_id,a.user_id,a.amount,a.reason,a.status,"
                "a.proposer_id,a.approver_id,a.created,a.approved_at "
                "FROM settlement_adjustments a "
                "WHERE ABS(a.amount) >= ? ORDER BY ABS(a.amount) DESC, a.id DESC LIMIT ?",
                (large_threshold, max_items + 1),
            ).fetchall()
        ]

        adj_counts = {
            r["status"]: int(r["cnt"])
            for r in con.execute(
                "SELECT status, COUNT(*) AS cnt FROM settlement_adjustments GROUP BY status"
            ).fetchall()
        }
        overall_ok = (
            health_info["ok"]
            and len(unbalanced_refs) == 0
            and len(dup_payment_rows) == 0
            and len(payments_missing_ledger) == 0
            and len(adj_missing_ledger) == 0
        )
        return {
            "checked_at": time.time(),
            "overall_ok": overall_ok,
            "zero_sum": {
                "ok": health_info["ledger_sum"] == 0,
                "delta": int(health_info["ledger_sum"]),
            },
            "user_balance_mismatches": {
                "count": int(health_info["user_mismatches"]),
                "truncated": len(user_mismatch_rows) > max_items,
                "items": user_mismatches,
            },
            "system_account_mismatches": {
                "count": int(health_info["system_mismatches"]),
                "truncated": len(sys_mismatch_rows) > max_items,
                "items": system_mismatches,
            },
            "unbalanced_refs": {
                "truncated": len(unbalanced_ref_rows) > max_items,
                "items": unbalanced_refs,
            },
            "missing_refs": {
                "count": int(missing_ref_count),
                "sample": missing_ref_samples,
            },
            "payment_inconsistencies": {
                "duplicate_references": [dict(r) for r in dup_payment_rows],
                "completed_missing_ledger": {
                    "truncated": len(payments_missing_ledger) > max_items,
                    "items": payments_missing_ledger[:max_items],
                },
            },
            "settlement_adjustments": {
                "counts_by_status": adj_counts,
                "approved_missing_ledger": {
                    "truncated": len(adj_missing_ledger) > max_items,
                    "items": adj_missing_ledger[:max_items],
                },
                "large_threshold_rwf": large_threshold,
                "large_adjustments": {
                    "truncated": len(large_adj_rows) > max_items,
                    "items": large_adj_rows[:max_items],
                },
            },
        }

    # ------------------------------------------------------------------
    # 5. Global Determinations & Disputes Queues
    # ------------------------------------------------------------------
    @app.get("/api/admin/determinations")
    def control_determinations(
        status: str = "",
        market_id: int | None = None,
        proposer_id: int | None = None,
        cross_check_status: str = "",
        limit: int = DEFAULT_LIMIT,
        cursor: str | None = None,
        include_total: bool = True,
        user=Depends(admin_roles("resolver", "read_only")),
        con=Depends(conn),
    ):
        limit = _validate_limit(limit)
        if status and status not in ("proposed", "approved", "rejected", "disputed", "settled", "voided"):
            raise HTTPException(400, "Invalid determination status filter")
        clauses = ["1=1"]
        args: list[Any] = []
        if status:
            clauses.append("d.status=?")
            args.append(status)
        if market_id is not None:
            clauses.append("d.market_id=?")
            args.append(market_id)
        if proposer_id is not None:
            clauses.append("d.proposer_id=?")
            args.append(proposer_id)
        if cross_check_status.strip():
            clauses.append("d.cross_check_status=?")
            args.append(cross_check_status.strip())
        where_base = " AND ".join(clauses)
        total = None
        if include_total:
            total = con.execute(
                f"SELECT COUNT(*) FROM determinations d WHERE {where_base}", args
            ).fetchone()[0]
        last_id = _cursor_id(_decode_cursor(cursor))
        page_clauses = list(clauses)
        page_args = list(args)
        if last_id is not None:
            page_clauses.append("d.id < ?")
            page_args.append(last_id)
        rows = con.execute(
            "SELECT d.*,m.title AS market_title,m.status AS market_status,"
            "p.name AS proposer_name,ap.name AS approver_name "
            "FROM determinations d "
            "JOIN markets m ON m.id=d.market_id "
            "LEFT JOIN users p ON p.id=d.proposer_id "
            "LEFT JOIN users ap ON ap.id=d.approver_id "
            f"WHERE {' AND '.join(page_clauses)} ORDER BY d.id DESC LIMIT ?",
            [*page_args, limit + 1],
        ).fetchall()
        has_more = len(rows) > limit
        rows = rows[:limit]
        next_cursor = _encode_cursor({"id": int(rows[-1]["id"])}) if has_more and rows else None
        return _page_envelope(
            [dict(r) for r in rows],
            limit=limit,
            has_more=has_more,
            next_cursor=next_cursor,
            total=total,
            filters={
                "status": status,
                "market_id": market_id,
                "proposer_id": proposer_id,
                "cross_check_status": cross_check_status.strip(),
            },
        )

    @app.get("/api/admin/determinations/awaiting")
    def control_determinations_awaiting(
        limit: int = DEFAULT_LIMIT,
        cursor: str | None = None,
        include_total: bool = True,
        user=Depends(admin_roles("resolver", "read_only")),
        con=Depends(conn),
    ):
        """Return closed markets awaiting an active/proposed determination, oldest closed first."""
        limit = _validate_limit(limit)
        now = time.time()
        base_where = (
            "m.status='closed' AND NOT EXISTS ("
            "SELECT 1 FROM determinations d WHERE d.market_id=m.id "
            "AND d.status IN ('proposed','approved','disputed','settled')"
            ")"
        )
        total = None
        if include_total:
            total = con.execute(
                f"SELECT COUNT(*) FROM markets m WHERE {base_where}"
            ).fetchone()[0]
        last_id = _cursor_id(_decode_cursor(cursor))
        page_where = base_where + (" AND m.id > ?" if last_id is not None else "")
        args: list[Any] = [last_id] if last_id is not None else []
        rows = con.execute(
            "SELECT m.id, m.title, m.category, m.status, m.closes_at, m.latest_determination_at, "
            "m.event_id, COALESCE(NULLIF(m.yes_label_en,''),'Yes') AS outcome_a_label, "
            "COALESCE(NULLIF(m.no_label_en,''),'No') AS outcome_b_label, "
            "e.title AS event_title, "
            "(SELECT COUNT(*) FROM positions p WHERE p.market_id=m.id AND p.yes+p.no>0) AS active_positions "
            "FROM markets m "
            "LEFT JOIN events e ON e.id=m.event_id "
            f"WHERE {page_where} "
            "ORDER BY COALESCE(m.closes_at, m.created) ASC, m.id ASC LIMIT ?",
            [*args, limit + 1],
        ).fetchall()
        has_more = len(rows) > limit
        rows = rows[:limit]
        next_cursor = _encode_cursor({"id": int(rows[-1]["id"])}) if has_more and rows else None
        items = []
        for r in rows:
            d = dict(r)
            latest_due = float(d["latest_determination_at"]) if d.get("latest_determination_at") is not None else None
            d["overdue"] = bool(latest_due is not None and latest_due < now)
            d["two_admin_approval_required"] = True
            items.append(d)
        return _page_envelope(
            items,
            limit=limit,
            has_more=has_more,
            next_cursor=next_cursor,
            total=total,
            filters={"status": "awaiting_result"},
        )

    @app.get("/api/admin/disputes")
    def control_disputes(
        status: str = "",
        market_id: int | None = None,
        user_id: int | None = None,
        determination_id: int | None = None,
        limit: int = DEFAULT_LIMIT,
        cursor: str | None = None,
        include_total: bool = True,
        user=Depends(admin_roles("resolver", "read_only")),
        con=Depends(conn),
    ):
        limit = _validate_limit(limit)
        if status and status not in ("open", "upheld", "dismissed"):
            raise HTTPException(400, "Invalid dispute status filter")
        clauses = ["1=1"]
        args: list[Any] = []
        if status:
            clauses.append("ds.status=?")
            args.append(status)
        if market_id is not None:
            clauses.append("ds.market_id=?")
            args.append(market_id)
        if user_id is not None:
            clauses.append("ds.user_id=?")
            args.append(user_id)
        if determination_id is not None:
            clauses.append("ds.determination_id=?")
            args.append(determination_id)
        where_base = " AND ".join(clauses)
        total = None
        if include_total:
            total = con.execute(
                f"SELECT COUNT(*) FROM disputes ds WHERE {where_base}", args
            ).fetchone()[0]
        last_id = _cursor_id(_decode_cursor(cursor))
        page_clauses = list(clauses)
        page_args = list(args)
        if last_id is not None:
            page_clauses.append("ds.id < ?")
            page_args.append(last_id)
        rows = con.execute(
            "SELECT ds.*,m.title AS market_title,m.status AS market_status,"
            "u.name AS user_name,rb.name AS resolved_by_name,"
            "d.outcome AS determination_outcome,d.dispute_until,d.status AS determination_status "
            "FROM disputes ds "
            "JOIN markets m ON m.id=ds.market_id "
            "LEFT JOIN users u ON u.id=ds.user_id "
            "LEFT JOIN users rb ON rb.id=ds.resolved_by "
            "LEFT JOIN determinations d ON d.id=ds.determination_id "
            f"WHERE {' AND '.join(page_clauses)} ORDER BY ds.id DESC LIMIT ?",
            [*page_args, limit + 1],
        ).fetchall()
        has_more = len(rows) > limit
        rows = rows[:limit]
        next_cursor = _encode_cursor({"id": int(rows[-1]["id"])}) if has_more and rows else None
        return _page_envelope(
            [dict(r) for r in rows],
            limit=limit,
            has_more=has_more,
            next_cursor=next_cursor,
            total=total,
            filters={
                "status": status,
                "market_id": market_id,
                "user_id": user_id,
                "determination_id": determination_id,
            },
        )

    # ------------------------------------------------------------------
    # 6. Audit Explorer (v2) & Moderation Audit Read-Back
    # ------------------------------------------------------------------
    @app.get("/api/admin/v2/audit")
    def control_audit(
        source: str = "admin",
        actor_id: int | None = None,
        action: str = "",
        target_type: str = "",
        target_id: int | None = None,
        market_id: int | None = None,
        outcome: str = "",
        created_from: float | None = None,
        created_to: float | None = None,
        limit: int = DEFAULT_LIMIT,
        cursor: str | None = None,
        include_total: bool = True,
        user=Depends(admin_roles("read_only")),
        con=Depends(conn),
    ):
        limit = _validate_limit(limit)
        _validate_range(created_from, created_to)
        if source not in ("admin", "market", "all"):
            raise HTTPException(400, "source must be admin, market, or all")

        if source == "admin":
            clauses = ["1=1"]
            args: list[Any] = []
            if actor_id is not None:
                clauses.append("a.actor_id=?")
                args.append(actor_id)
            if action.strip():
                clauses.append("a.action=?")
                args.append(action.strip())
            if target_type.strip():
                clauses.append("a.target_type=?")
                args.append(target_type.strip())
            if target_id is not None:
                clauses.append("a.target_id=?")
                args.append(target_id)
            if outcome.strip():
                clauses.append("a.outcome=?")
                args.append(outcome.strip())
            if created_from is not None:
                clauses.append("a.created>=?")
                args.append(created_from)
            if created_to is not None:
                clauses.append("a.created<=?")
                args.append(created_to)
            where_base = " AND ".join(clauses)
            total = (
                con.execute(f"SELECT COUNT(*) FROM admin_audit a WHERE {where_base}", args).fetchone()[0]
                if include_total
                else None
            )
            last_id = _cursor_id(_decode_cursor(cursor))
            page_clauses = list(clauses)
            page_args = list(args)
            if last_id is not None:
                page_clauses.append("a.id < ?")
                page_args.append(last_id)
            rows = con.execute(
                "SELECT a.*,u.name AS actor_name FROM admin_audit a "
                "LEFT JOIN users u ON u.id=a.actor_id "
                f"WHERE {' AND '.join(page_clauses)} ORDER BY a.id DESC LIMIT ?",
                [*page_args, limit + 1],
            ).fetchall()
            has_more = len(rows) > limit
            rows = rows[:limit]
            items = []
            for r in rows:
                item = dict(r)
                item["stream"] = "admin"
                item["details_parsed"] = _parse_json_safe(r["details"])
                item["before_parsed"] = _parse_json_safe(r["before_json"])
                item["after_parsed"] = _parse_json_safe(r["after_json"])
                items.append(item)
            next_cursor = _encode_cursor({"id": int(rows[-1]["id"])}) if has_more and rows else None
            return _page_envelope(
                items,
                limit=limit,
                has_more=has_more,
                next_cursor=next_cursor,
                total=total,
                filters={
                    "source": source,
                    "actor_id": actor_id,
                    "action": action.strip(),
                    "target_type": target_type.strip(),
                    "target_id": target_id,
                    "outcome": outcome.strip(),
                    "created_from": created_from,
                    "created_to": created_to,
                },
            )

        if source == "market":
            clauses = ["1=1"]
            args = []
            if actor_id is not None:
                clauses.append("m.actor_id=?")
                args.append(actor_id)
            if action.strip():
                clauses.append("m.action=?")
                args.append(action.strip())
            if market_id is not None:
                clauses.append("m.market_id=?")
                args.append(market_id)
            if target_id is not None and market_id is None:
                clauses.append("m.market_id=?")
                args.append(target_id)
            if created_from is not None:
                clauses.append("m.created>=?")
                args.append(created_from)
            if created_to is not None:
                clauses.append("m.created<=?")
                args.append(created_to)
            where_base = " AND ".join(clauses)
            total = (
                con.execute(f"SELECT COUNT(*) FROM market_audit m WHERE {where_base}", args).fetchone()[0]
                if include_total
                else None
            )
            last_id = _cursor_id(_decode_cursor(cursor))
            page_clauses = list(clauses)
            page_args = list(args)
            if last_id is not None:
                page_clauses.append("m.id < ?")
                page_args.append(last_id)
            rows = con.execute(
                "SELECT m.*,u.name AS actor_name FROM market_audit m "
                "LEFT JOIN users u ON u.id=m.actor_id "
                f"WHERE {' AND '.join(page_clauses)} ORDER BY m.id DESC LIMIT ?",
                [*page_args, limit + 1],
            ).fetchall()
            has_more = len(rows) > limit
            rows = rows[:limit]
            items = []
            for r in rows:
                item = dict(r)
                item["stream"] = "market"
                item["details_parsed"] = _parse_json_safe(r["details"])
                items.append(item)
            next_cursor = _encode_cursor({"id": int(rows[-1]["id"])}) if has_more and rows else None
            return _page_envelope(
                items,
                limit=limit,
                has_more=has_more,
                next_cursor=next_cursor,
                total=total,
                filters={
                    "source": source,
                    "actor_id": actor_id,
                    "action": action.strip(),
                    "market_id": market_id,
                    "created_from": created_from,
                    "created_to": created_to,
                },
            )

        # Unified `all` stream ordered deterministically by (created DESC, id DESC)
        a_clauses = ["1=1"]
        a_args: list[Any] = []
        m_clauses = ["1=1"]
        m_args: list[Any] = []
        if actor_id is not None:
            a_clauses.append("actor_id=?")
            a_args.append(actor_id)
            m_clauses.append("actor_id=?")
            m_args.append(actor_id)
        if action.strip():
            a_clauses.append("action=?")
            a_args.append(action.strip())
            m_clauses.append("action=?")
            m_args.append(action.strip())
        if target_type.strip():
            a_clauses.append("target_type=?")
            a_args.append(target_type.strip())
            if target_type.strip() != "market":
                m_clauses.append("1=0")
        if target_id is not None:
            a_clauses.append("target_id=?")
            a_args.append(target_id)
            m_clauses.append("market_id=?")
            m_args.append(target_id)
        if market_id is not None:
            a_clauses.append("(target_type='market' AND target_id=?)")
            a_args.append(market_id)
            m_clauses.append("market_id=?")
            m_args.append(market_id)
        if outcome.strip():
            a_clauses.append("outcome=?")
            a_args.append(outcome.strip())
            if outcome.strip() != "success":
                m_clauses.append("1=0")
        if created_from is not None:
            a_clauses.append("created>=?")
            a_args.append(created_from)
            m_clauses.append("created>=?")
            m_args.append(created_from)
        if created_to is not None:
            a_clauses.append("created<=?")
            a_args.append(created_to)
            m_clauses.append("created<=?")
            m_args.append(created_to)

        cur = _cursor_ts_id(_decode_cursor(cursor))
        if cur is not None:
            a_clauses.append("(created < ? OR (created = ? AND id < ?))")
            a_args.extend([cur[0], cur[0], cur[1]])
            m_clauses.append("(created < ? OR (created = ? AND id < ?))")
            m_args.extend([cur[0], cur[0], cur[1]])

        a_rows = con.execute(
            "SELECT 'admin' AS stream, a.id, a.actor_id, u.name AS actor_name, a.action, "
            "a.target_type, a.target_id, a.details, a.created, a.reason, a.outcome, "
            "a.before_json, a.after_json, a.request_id, NULL AS from_status, NULL AS to_status "
            f"FROM admin_audit a LEFT JOIN users u ON u.id=a.actor_id "
            f"WHERE {' AND '.join(a_clauses)} ORDER BY a.created DESC, a.id DESC LIMIT ?",
            [*a_args, limit + 1],
        ).fetchall()
        m_rows = con.execute(
            "SELECT 'market' AS stream, m.id, m.actor_id, u.name AS actor_name, m.action, "
            "'market' AS target_type, m.market_id AS target_id, m.details, m.created, "
            "NULL AS reason, 'success' AS outcome, NULL AS before_json, NULL AS after_json, "
            "NULL AS request_id, m.from_status, m.to_status "
            f"FROM market_audit m LEFT JOIN users u ON u.id=m.actor_id "
            f"WHERE {' AND '.join(m_clauses)} ORDER BY m.created DESC, m.id DESC LIMIT ?",
            [*m_args, limit + 1],
        ).fetchall()
        merged = sorted(
            [dict(r) for r in a_rows] + [dict(r) for r in m_rows],
            key=lambda x: (float(x["created"]), int(x["id"]), 1 if x["stream"] == "admin" else 0),
            reverse=True,
        )
        has_more = len(merged) > limit
        items = merged[:limit]
        for item in items:
            item["details_parsed"] = _parse_json_safe(item["details"])
        next_cursor = None
        if has_more and items:
            tail = items[-1]
            next_cursor = _encode_cursor({"ts": float(tail["created"]), "id": int(tail["id"])})
        return _page_envelope(
            items,
            limit=limit,
            has_more=has_more,
            next_cursor=next_cursor,
            sort="created_desc",
            total=None,
            filters={
                "source": source,
                "actor_id": actor_id,
                "action": action.strip(),
                "target_type": target_type.strip(),
                "target_id": target_id,
                "market_id": market_id,
                "outcome": outcome.strip(),
                "created_from": created_from,
                "created_to": created_to,
            },
        )

    @app.get("/api/admin/moderation/audit")
    def control_moderation_audit(
        limit: int = DEFAULT_LIMIT,
        cursor: str | None = None,
        user=Depends(admin_roles("cap:moderation_read")),
        con=Depends(conn),
    ):
        limit = _validate_limit(limit)
        last_id = _cursor_id(_decode_cursor(cursor))
        clauses = ["(a.action LIKE 'moderation.%' OR a.action LIKE 'support.%')"]
        args: list[Any] = []
        if last_id is not None:
            clauses.append("a.id < ?")
            args.append(last_id)
        rows = con.execute(
            "SELECT a.*,u.name AS actor_name FROM admin_audit a "
            "LEFT JOIN users u ON u.id=a.actor_id "
            f"WHERE {' AND '.join(clauses)} ORDER BY a.id DESC LIMIT ?",
            [*args, limit + 1],
        ).fetchall()
        has_more = len(rows) > limit
        rows = rows[:limit]
        items = []
        for r in rows:
            item = dict(r)
            item["details_parsed"] = _parse_json_safe(r["details"])
            items.append(item)
        next_cursor = _encode_cursor({"id": int(rows[-1]["id"])}) if has_more and rows else None
        return _page_envelope(items, limit=limit, has_more=has_more, next_cursor=next_cursor)

    # ------------------------------------------------------------------
    # 7. Observations, Sync Runs, Webhook Deliveries, Evidence Archive
    # ------------------------------------------------------------------
    @app.get("/api/admin/v2/observations")
    def control_observations(
        source: str = "",
        series_code: str = "",
        period: str = "",
        release_type: str = "",
        limit: int = DEFAULT_LIMIT,
        cursor: str | None = None,
        include_total: bool = True,
        user=Depends(admin_roles("resolver", "read_only")),
        con=Depends(conn),
    ):
        limit = _validate_limit(limit)
        clauses = ["1=1"]
        args: list[Any] = []
        if source.strip():
            clauses.append("source=?")
            args.append(source.strip())
        if series_code.strip():
            clauses.append("series_code=?")
            args.append(series_code.strip())
        if period.strip():
            clauses.append("period=?")
            args.append(period.strip())
        if release_type.strip():
            clauses.append("release_type=?")
            args.append(release_type.strip())
        where_base = " AND ".join(clauses)
        total = (
            con.execute(f"SELECT COUNT(*) FROM observations WHERE {where_base}", args).fetchone()[0]
            if include_total
            else None
        )
        last_id = _cursor_id(_decode_cursor(cursor))
        page_clauses = list(clauses)
        page_args = list(args)
        if last_id is not None:
            page_clauses.append("id < ?")
            page_args.append(last_id)
        rows = con.execute(
            f"SELECT * FROM observations WHERE {' AND '.join(page_clauses)} ORDER BY id DESC LIMIT ?",
            [*page_args, limit + 1],
        ).fetchall()
        has_more = len(rows) > limit
        rows = rows[:limit]
        links_by_series: dict[str, list[dict[str, Any]]] = {}
        if rows:
            codes = sorted({r["series_code"] for r in rows if r["series_code"]})
            if codes:
                ph = ",".join("?" for _ in codes)
                for link in con.execute(
                    "SELECT ml.series_code,ml.market_id,ml.comparison,ml.threshold_value,"
                    "ml.upper_threshold_value,ml.period,ml.release_type,m.title,m.status "
                    f"FROM market_links ml JOIN markets m ON m.id=ml.market_id "
                    f"WHERE ml.series_code IN ({ph})",
                    codes,
                ).fetchall():
                    links_by_series.setdefault(link["series_code"], []).append(dict(link))
        items = []
        for r in rows:
            item = dict(r)
            links = links_by_series.get(r["series_code"], [])
            item["linked_markets"] = links
            # Compute honest rule-match eligibility so UI never invites invalid "Promote" actions.
            unit_lower = str(r["unit"] or "").strip().lower()
            series_code_val = str(r["series_code"] or "")
            is_fixture_count = (
                unit_lower == "count"
                or series_code_val.startswith("RWA.SPORTS.RPL.FIXTURES")
                or series_code_val.startswith("RWA.SPORTS.RPL.STANDINGS")
            )
            numeric_ok = False
            if not is_fixture_count:
                try:
                    float(str(r["value"]).strip())
                    numeric_ok = True
                except (TypeError, ValueError):
                    numeric_ok = False

            matched_ids: list[int] = []
            period_mismatches: list[str] = []
            open_or_active_matches = 0
            if is_fixture_count:
                rule_status = "non_numeric"
                rule_reason = (
                    "Summary import count — open Markets → Events to view fixtures and create draft markets."
                )
            elif not links:
                rule_status = "no_rule_link"
                rule_reason = "No market resolution rule is linked to this data series."
            elif not numeric_ok:
                rule_status = "non_numeric"
                rule_reason = "Reading value is not numeric and cannot be checked against a numeric market rule."
            else:
                for link in links:
                    expected_period = link.get("period")
                    expected_rel = link.get("release_type") or "first_published"
                    if expected_period and str(r["period"] or "") != str(expected_period):
                        period_mismatches.append(str(expected_period))
                        continue
                    if str(r["release_type"] or "first_published") != str(expected_rel):
                        continue
                    if link.get("comparison") and link.get("threshold_value") is not None:
                        if link.get("status") == "closed":
                            matched_ids.append(int(link["market_id"]))
                        else:
                            open_or_active_matches += 1
                if matched_ids:
                    rule_status = "matched"
                    rule_reason = (
                        f"Matches {len(matched_ids)} closed market rule(s). Ready to propose resolution."
                    )
                elif open_or_active_matches > 0:
                    rule_status = "market_not_closed"
                    rule_reason = (
                        f"Linked market rule(s) match this period, but the market is not closed for resolution yet."
                    )
                elif period_mismatches:
                    rule_status = "period_mismatch"
                    uniq = ", ".join(sorted(set(period_mismatches))[:3])
                    rule_reason = (
                        f"Reading period '{r['period'] or '—'}' does not match linked market period ({uniq})."
                    )
                else:
                    rule_status = "no_rule_link"
                    rule_reason = "No matching threshold rule or release type found for this reading."

            item["rule_match_status"] = rule_status
            item["rule_match_reason"] = rule_reason
            item["matched_market_ids"] = matched_ids
            items.append(item)
        next_cursor = _encode_cursor({"id": int(rows[-1]["id"])}) if has_more and rows else None
        return _page_envelope(
            items,
            limit=limit,
            has_more=has_more,
            next_cursor=next_cursor,
            total=total,
            filters={
                "source": source.strip(),
                "series_code": series_code.strip(),
                "period": period.strip(),
                "release_type": release_type.strip(),
            },
        )

    @app.get("/api/admin/v2/data-sources/{source_id}/runs")
    def control_source_runs(
        source_id: int,
        outcome: str = "",
        job_type: str = "",
        limit: int = DEFAULT_LIMIT,
        cursor: str | None = None,
        include_total: bool = True,
        user=Depends(admin_roles("read_only")),
        con=Depends(conn),
    ):
        limit = _validate_limit(limit)
        if not con.execute("SELECT 1 FROM data_sources WHERE id=?", (source_id,)).fetchone():
            raise HTTPException(404, "No such data source")
        clauses = ["source_id=?"]
        args: list[Any] = [source_id]
        if outcome.strip():
            clauses.append("outcome=?")
            args.append(outcome.strip())
        if job_type.strip():
            clauses.append("job_type=?")
            args.append(job_type.strip())
        where_base = " AND ".join(clauses)
        total = (
            con.execute(f"SELECT COUNT(*) FROM sync_runs WHERE {where_base}", args).fetchone()[0]
            if include_total
            else None
        )
        last_id = _cursor_id(_decode_cursor(cursor))
        page_clauses = list(clauses)
        page_args = list(args)
        if last_id is not None:
            page_clauses.append("id < ?")
            page_args.append(last_id)
        rows = con.execute(
            f"SELECT * FROM sync_runs WHERE {' AND '.join(page_clauses)} ORDER BY id DESC LIMIT ?",
            [*page_args, limit + 1],
        ).fetchall()
        has_more = len(rows) > limit
        rows = rows[:limit]
        next_cursor = _encode_cursor({"id": int(rows[-1]["id"])}) if has_more and rows else None
        return _page_envelope(
            [dict(r) for r in rows],
            limit=limit,
            has_more=has_more,
            next_cursor=next_cursor,
            total=total,
            filters={"outcome": outcome.strip(), "job_type": job_type.strip()},
        )

    @app.get("/api/admin/webhooks/{webhook_id}/deliveries")
    def control_webhook_deliveries(
        webhook_id: int,
        status: str = "",
        event: str = "",
        limit: int = DEFAULT_LIMIT,
        cursor: str | None = None,
        include_total: bool = True,
        user=Depends(admin_roles("owner", "read_only")),
        con=Depends(conn),
    ):
        limit = _validate_limit(limit)
        if not con.execute("SELECT 1 FROM webhooks WHERE id=?", (webhook_id,)).fetchone():
            raise HTTPException(404, "No such webhook")
        clauses = ["webhook_id=?"]
        args: list[Any] = [webhook_id]
        if status.strip():
            clauses.append("status=?")
            args.append(status.strip())
        if event.strip():
            clauses.append("event=?")
            args.append(event.strip())
        where_base = " AND ".join(clauses)
        total = (
            con.execute(f"SELECT COUNT(*) FROM webhook_deliveries WHERE {where_base}", args).fetchone()[0]
            if include_total
            else None
        )
        last_id = _cursor_id(_decode_cursor(cursor))
        page_clauses = list(clauses)
        page_args = list(args)
        if last_id is not None:
            page_clauses.append("id < ?")
            page_args.append(last_id)
        rows = con.execute(
            "SELECT id,webhook_id,event,status,attempts,response_code,last_error,"
            "created,next_attempt_at,completed_at "
            f"FROM webhook_deliveries WHERE {' AND '.join(page_clauses)} ORDER BY id DESC LIMIT ?",
            [*page_args, limit + 1],
        ).fetchall()
        has_more = len(rows) > limit
        rows = rows[:limit]
        next_cursor = _encode_cursor({"id": int(rows[-1]["id"])}) if has_more and rows else None
        return _page_envelope(
            [dict(r) for r in rows],
            limit=limit,
            has_more=has_more,
            next_cursor=next_cursor,
            total=total,
            filters={"status": status.strip(), "event": event.strip()},
        )

    @app.get("/api/admin/evidence")
    def control_evidence_list(
        run_id: int | None = None,
        url_contains: str = "",
        content_type: str = "",
        limit: int = DEFAULT_LIMIT,
        cursor: str | None = None,
        include_total: bool = True,
        user=Depends(admin_roles("resolver", "read_only")),
        con=Depends(conn),
    ):
        limit = _validate_limit(limit)
        clauses = ["1=1"]
        args: list[Any] = []
        if run_id is not None:
            clauses.append("run_id=?")
            args.append(run_id)
        if url_contains.strip():
            clauses.append("url LIKE ?")
            args.append(f"%{url_contains.strip()}%")
        if content_type.strip():
            clauses.append("content_type=?")
            args.append(content_type.strip())
        where_base = " AND ".join(clauses)
        total = (
            con.execute(f"SELECT COUNT(*) FROM raw_payloads WHERE {where_base}", args).fetchone()[0]
            if include_total
            else None
        )
        last_id = _cursor_id(_decode_cursor(cursor))
        page_clauses = list(clauses)
        page_args = list(args)
        if last_id is not None:
            page_clauses.append("id < ?")
            page_args.append(last_id)
        rows = con.execute(
            "SELECT id,run_id,url,hash,sha256,fetched,artifact_path,http_status,"
            "content_type,LENGTH(body) AS body_bytes "
            f"FROM raw_payloads WHERE {' AND '.join(page_clauses)} ORDER BY id DESC LIMIT ?",
            [*page_args, limit + 1],
        ).fetchall()
        has_more = len(rows) > limit
        rows = rows[:limit]
        next_cursor = _encode_cursor({"id": int(rows[-1]["id"])}) if has_more and rows else None
        return _page_envelope(
            [dict(r) for r in rows],
            limit=limit,
            has_more=has_more,
            next_cursor=next_cursor,
            total=total,
            filters={
                "run_id": run_id,
                "url_contains": url_contains.strip(),
                "content_type": content_type.strip(),
            },
        )

    @app.post("/api/admin/evidence/{payload_id}/verify")
    def control_evidence_verify(
        payload_id: int,
        request: Request,
        body: EvidenceVerifyRequest | None = None,
        user=Depends(admin_roles("resolver", "owner")),
        con=Depends(conn),
    ):
        row = con.execute("SELECT * FROM raw_payloads WHERE id=?", (payload_id,)).fetchone()
        if not row:
            raise HTTPException(404, "Evidence payload not found")
        expected = row["sha256"] or row["hash"]
        storage_mode = "artifact" if row["artifact_path"] else "inline_body"
        artifact_exists: bool | None = None
        actual: str | None = None
        if row["artifact_path"]:
            try:
                target = evidence.resolve_artifact_path(row["artifact_path"])
                artifact_exists = target.is_file()
                if artifact_exists:
                    actual = evidence.sha256_digest(target.read_bytes())
            except ValueError:
                artifact_exists = False
        else:
            actual = evidence.sha256_digest(row["body"])
        verified = bool(expected and actual and actual == expected)
        reason = (body.reason if body else "Operator integrity check").strip()
        with db.tx(con):
            _write_audit(
                con,
                user["id"],
                "evidence-verified",
                "raw_payload",
                payload_id,
                {
                    "verified": verified,
                    "storage_mode": storage_mode,
                    "expected_sha256": expected,
                    "actual_sha256": actual,
                },
                reason=reason,
                outcome="success" if verified else "mismatch",
                request_id=_req_id(request),
            )
        return {
            "id": payload_id,
            "verified": verified,
            "storage_mode": storage_mode,
            "artifact_exists": artifact_exists,
            "expected_sha256": expected,
            "actual_sha256": actual,
        }

    # ------------------------------------------------------------------
    # 8. Permission-Aware Global Relational Search
    # ------------------------------------------------------------------
    ALL_SEARCH_TYPES = (
        "users", "markets", "orders", "trades", "disputes",
        "determinations", "ledger", "payments", "suggestions", "audit",
    )

    @app.get("/api/admin/search")
    def control_search(
        q: str = "",
        types: str = "",
        limit: int = DEFAULT_SEARCH_LIMIT,
        user=Depends(admin_roles("read_only", "support", "finance", "resolver", "market_creator")),
        con=Depends(conn),
    ):
        term = q.strip()
        if len(term) < 1:
            raise HTTPException(400, "Search query q must not be empty")
        if len(term) > 120:
            raise HTTPException(400, "Search query q is too long (max 120 characters)")
        limit = _validate_limit(limit, maximum=MAX_SEARCH_LIMIT)

        requested = (
            [t.strip().lower() for t in types.split(",") if t.strip()]
            if types.strip()
            else list(ALL_SEARCH_TYPES)
        )
        unknown = [t for t in requested if t not in ALL_SEARCH_TYPES]
        if unknown:
            raise HTTPException(400, f"Unknown search type(s): {', '.join(unknown)}")

        # Permission-filter entity types based on centralized institutional RBAC roles
        role = rbac.normalize_role(user["admin_role"])
        allowed_types = rbac.allowed_search_types(role)

        denied_types = [t for t in requested if t not in allowed_types]
        active_types = [t for t in requested if t in allowed_types]
        can_view_pii = rbac.can_view_pii(role)

        clean_num = term.lstrip("#")
        exact_id = int(clean_num) if clean_num.isdigit() and len(clean_num) <= 18 else None
        like = f"%{term}%"
        per_type = max(1, min(limit, 10))
        results: list[dict[str, Any]] = []

        def add_result(entity_type: str, entity_id: Any, label: str, status: str | None = None, context: dict[str, Any] | None = None):
            results.append({
                "entity_type": entity_type,
                "id": entity_id,
                "label": label,
                "status": status,
                "context": context or {},
            })

        if "users" in active_types:
            if exact_id is not None:
                rows = con.execute(
                    "SELECT id,name,phone,kyc_status,is_admin,admin_role FROM users "
                    "WHERE is_bot=0 AND (id=? OR phone LIKE ? OR name LIKE ?) LIMIT ?",
                    (exact_id, like, like, per_type),
                ).fetchall()
            else:
                rows = con.execute(
                    "SELECT id,name,phone,kyc_status,is_admin,admin_role FROM users "
                    "WHERE is_bot=0 AND (phone LIKE ? OR name LIKE ?) LIMIT ?",
                    (like, like, per_type),
                ).fetchall()
            for r in rows:
                add_result(
                    "users",
                    int(r["id"]),
                    f"{r['name']} (#{r['id']})",
                    r["kyc_status"],
                    {
                        "phone": r["phone"] if can_view_pii else _mask_phone(r["phone"]),
                        "is_admin": bool(r["is_admin"]),
                        "admin_role": r["admin_role"] if r["is_admin"] else None,
                    },
                )

        if "markets" in active_types:
            if exact_id is not None:
                rows = con.execute(
                    "SELECT id,title,category,status,source FROM markets "
                    "WHERE id=? OR title LIKE ? OR source LIKE ? LIMIT ?",
                    (exact_id, like, like, per_type),
                ).fetchall()
            else:
                rows = con.execute(
                    "SELECT id,title,category,status,source FROM markets "
                    "WHERE title LIKE ? OR source LIKE ? LIMIT ?",
                    (like, like, per_type),
                ).fetchall()
            for r in rows:
                add_result("markets", int(r["id"]), r["title"], r["status"], {
                    "category": r["category"],
                    "source": r["source"],
                })

        if "orders" in active_types and exact_id is not None:
            row = con.execute(
                "SELECT id,market_id,user_id,side,price,qty,remaining,status FROM orders WHERE id=?",
                (exact_id,),
            ).fetchone()
            if row:
                add_result(
                    "orders",
                    int(row["id"]),
                    f"Order #{row['id']} ({row['side'].upper()} {row['qty']}@{row['price']})",
                    row["status"],
                    {"market_id": int(row["market_id"]), "user_id": int(row["user_id"])},
                )

        if "trades" in active_types and exact_id is not None:
            row = con.execute(
                "SELECT id,market_id,yes_price,qty,created FROM trades WHERE id=?",
                (exact_id,),
            ).fetchone()
            if row:
                add_result(
                    "trades",
                    int(row["id"]),
                    f"Trade #{row['id']} ({row['qty']}@{row['yes_price']})",
                    "executed",
                    {"market_id": int(row["market_id"]), "created": row["created"]},
                )

        if "disputes" in active_types:
            if exact_id is not None:
                rows = con.execute(
                    "SELECT id,market_id,determination_id,status,reason FROM disputes "
                    "WHERE id=? OR market_id=? LIMIT ?",
                    (exact_id, exact_id, per_type),
                ).fetchall()
            else:
                rows = con.execute(
                    "SELECT id,market_id,determination_id,status,reason FROM disputes "
                    "WHERE reason LIKE ? ORDER BY id DESC LIMIT ?",
                    (like, per_type),
                ).fetchall()
            for r in rows:
                add_result("disputes", int(r["id"]), f"Dispute #{r['id']} on market #{r['market_id']}", r["status"], {
                    "market_id": int(r["market_id"]),
                    "determination_id": int(r["determination_id"]),
                })

        if "determinations" in active_types:
            if exact_id is not None:
                rows = con.execute(
                    "SELECT id,market_id,outcome,observed_value,status FROM determinations "
                    "WHERE id=? OR market_id=? LIMIT ?",
                    (exact_id, exact_id, per_type),
                ).fetchall()
            else:
                rows = con.execute(
                    "SELECT id,market_id,outcome,observed_value,status FROM determinations "
                    "WHERE observed_value LIKE ? ORDER BY id DESC LIMIT ?",
                    (like, per_type),
                ).fetchall()
            for r in rows:
                add_result(
                    "determinations",
                    int(r["id"]),
                    f"Determination #{r['id']} ({r['outcome']}: {r['observed_value']})",
                    r["status"],
                    {"market_id": int(r["market_id"])},
                )

        if "ledger" in active_types:
            if exact_id is not None:
                rows = con.execute(
                    "SELECT id,user_id,account,amount,kind,ref FROM ledger "
                    "WHERE id=? OR ref=? ORDER BY id DESC LIMIT ?",
                    (exact_id, term, per_type),
                ).fetchall()
            else:
                # Exact match uses ix_ledger_ref index without full-table LIKE scan
                rows = con.execute(
                    "SELECT id,user_id,account,amount,kind,ref FROM ledger "
                    "WHERE ref=? ORDER BY id DESC LIMIT ?",
                    (term, per_type),
                ).fetchall()
            for r in rows:
                add_result(
                    "ledger",
                    int(r["id"]),
                    f"Ledger #{r['id']} ({r['account']} {r['amount']:+d} RWF)",
                    r["kind"],
                    {"ref": r["ref"], "user_id": r["user_id"]},
                )

        if "payments" in active_types:
            if exact_id is not None:
                rows = con.execute(
                    "SELECT id,user_id,direction,amount,reference,status FROM payments "
                    "WHERE id=? OR reference=? LIMIT ?",
                    (exact_id, term, per_type),
                ).fetchall()
            else:
                rows = con.execute(
                    "SELECT id,user_id,direction,amount,reference,status FROM payments "
                    "WHERE reference=? LIMIT ?",
                    (term, per_type),
                ).fetchall()
            for r in rows:
                add_result(
                    "payments",
                    int(r["id"]),
                    f"{r['direction'].title()} #{r['id']} ({r['amount']} RWF)",
                    r["status"],
                    {"reference": r["reference"], "user_id": int(r["user_id"])},
                )

        if "suggestions" in active_types:
            if exact_id is not None:
                rows = con.execute(
                    "SELECT id,question,category,status FROM suggestions "
                    "WHERE id=? OR question LIKE ? LIMIT ?",
                    (exact_id, like, per_type),
                ).fetchall()
            else:
                rows = con.execute(
                    "SELECT id,question,category,status FROM suggestions "
                    "WHERE question LIKE ? LIMIT ?",
                    (like, per_type),
                ).fetchall()
            for r in rows:
                add_result("suggestions", int(r["id"]), r["question"], r["status"], {
                    "category": r["category"],
                })

        if "audit" in active_types:
            if exact_id is not None:
                rows = con.execute(
                    "SELECT id,action,target_type,target_id,outcome,created FROM admin_audit "
                    "WHERE id=? OR target_id=? ORDER BY id DESC LIMIT ?",
                    (exact_id, exact_id, per_type),
                ).fetchall()
            else:
                rows = con.execute(
                    "SELECT id,action,target_type,target_id,outcome,created FROM admin_audit "
                    "WHERE action=? ORDER BY id DESC LIMIT ?",
                    (term, per_type),
                ).fetchall()
            for r in rows:
                add_result(
                    "audit",
                    int(r["id"]),
                    f"{r['action']} on {r['target_type']}" + (f" #{r['target_id']}" if r["target_id"] is not None else ""),
                    r["outcome"],
                    {"target_type": r["target_type"], "target_id": r["target_id"], "created": r["created"]},
                )

        bounded = results[:limit]
        return {
            "query": term,
            "items": bounded,
            "returned": len(bounded),
            "limit": limit,
            "truncated": len(results) > limit,
            "searched_types": active_types,
            "excluded_by_permission": denied_types,
        }

    # ------------------------------------------------------------------
    # 9. Operational Platform Visibility (Real Backend Records Only)
    # ------------------------------------------------------------------
    @app.get("/api/admin/api-keys/{key_id}/usage")
    def control_api_key_usage(
        key_id: int,
        hours: int = Query(default=24, ge=1, le=168),
        limit: int = Query(default=120, ge=1, le=500),
        user=Depends(admin_roles("owner", "read_only")),
        con=Depends(conn),
    ):
        key = con.execute(
            "SELECT id,name,prefix,scopes,rate_limit,enabled,created,last_used_at "
            "FROM api_keys WHERE id=?",
            (key_id,),
        ).fetchone()
        if not key:
            raise HTTPException(404, "API key not found")
        now_min = int(time.time() // 60)
        since_min = now_min - (hours * 60)
        rows = con.execute(
            "SELECT minute, count FROM api_key_usage "
            "WHERE key_id=? AND minute>=? ORDER BY minute DESC LIMIT ?",
            (key_id, since_min, limit),
        ).fetchall()
        total_requests = con.execute(
            "SELECT COALESCE(SUM(count),0) FROM api_key_usage WHERE key_id=? AND minute>=?",
            (key_id, since_min),
        ).fetchone()[0]
        last_hour_requests = con.execute(
            "SELECT COALESCE(SUM(count),0) FROM api_key_usage WHERE key_id=? AND minute>=?",
            (key_id, now_min - 60),
        ).fetchone()[0]
        return {
            "api_key": dict(key),
            "window_hours": hours,
            "total_requests": int(total_requests),
            "last_hour_requests": int(last_hour_requests),
            "buckets": [dict(r) for r in rows],
        }

    @app.get("/api/admin/health/workers")
    def control_health_workers(
        user=Depends(admin_roles("read_only")),
        con=Depends(conn),
    ):
        now = time.time()
        leases = []
        for r in con.execute("SELECT * FROM worker_leases ORDER BY job_name ASC").fetchall():
            item = dict(r)
            item["expired"] = float(r["lease_expiry"]) <= now
            item["age_seconds"] = round(max(0.0, now - float(r["updated"])), 2)
            leases.append(item)
        overdue_opens = con.execute(
            "SELECT COUNT(*) FROM markets WHERE status='scheduled' AND open_at>0 AND open_at<=?",
            (now,),
        ).fetchone()[0]
        overdue_closes = con.execute(
            "SELECT COUNT(*) FROM markets WHERE status IN ('open','paused') AND closes_at<=?",
            (now,),
        ).fetchone()[0]
        pending_settlements = con.execute(
            "SELECT COUNT(*) FROM determinations d JOIN markets m ON m.id=d.market_id "
            "WHERE m.status='determined' AND d.status='approved' AND d.dispute_until IS NOT NULL "
            "AND d.dispute_until<=?",
            (now,),
        ).fetchone()[0]
        worker_health = worker.get_worker_health(con, now=now)
        return {
            "checked_at": now,
            "embedded_worker_enabled": worker_health["embedded_worker_enabled"],
            "worker_status": worker_health["worker_status"],
            "worker_mode": worker_health["worker_mode"],
            "heartbeat_owner": worker_health["heartbeat_owner"],
            "last_heartbeat_at": worker_health["last_heartbeat_at"],
            "heartbeat_age_seconds": worker_health["heartbeat_age_seconds"],
            "stale_after_seconds": worker_health["stale_after_seconds"],
            "step_health": worker_health.get("step_health", {}),
            "degraded_steps": worker_health.get("degraded_steps", []),
            "worker_errors": worker_health.get("worker_errors", {}),
            "leases": leases,
            "due_lifecycle_backlog": {
                "overdue_scheduled_opens": int(overdue_opens),
                "overdue_closes": int(overdue_closes),
                "pending_settlements_ready": int(pending_settlements),
            },
            "instrumentation": {
                "heartbeat_history": "not_instrumented",
                "note": "worker_leases records active/last lease ownership; per-step failures are stored in meta[worker_step_health].",
            },
        }

    @app.get("/api/admin/health/push")
    def control_health_push(
        user=Depends(admin_roles("read_only")),
        con=Depends(conn),
    ):
        vapid_configured = bool(
            os.getenv("WEBPUSH_VAPID_PUBLIC_KEY", "").strip()
            and os.getenv("WEBPUSH_VAPID_PRIVATE_KEY", "").strip()
            and os.getenv("WEBPUSH_VAPID_SUBJECT", "").strip()
        )
        sub_active = con.execute(
            "SELECT COUNT(*) FROM push_subscriptions WHERE active=1"
        ).fetchone()[0]
        sub_inactive = con.execute(
            "SELECT COUNT(*) FROM push_subscriptions WHERE active=0"
        ).fetchone()[0]
        outbox_counts = {
            r["status"]: int(r["cnt"])
            for r in con.execute("SELECT status, COUNT(*) AS cnt FROM push_outbox GROUP BY status").fetchall()
        }
        delivery_counts = {
            r["status"]: int(r["cnt"])
            for r in con.execute("SELECT status, COUNT(*) AS cnt FROM push_deliveries GROUP BY status").fetchall()
        }
        recent_failures = [
            dict(r)
            for r in con.execute(
                "SELECT id,event_id,subscription_id,status,attempts,next_attempt,sent_at,last_error "
                "FROM push_deliveries WHERE status IN ('failed','invalid') ORDER BY id DESC LIMIT 20"
            ).fetchall()
        ]
        return {
            "checked_at": time.time(),
            "vapid_configured": vapid_configured,
            "subscriptions": {"active": int(sub_active), "inactive": int(sub_inactive)},
            "outbox_by_status": outbox_counts,
            "deliveries_by_status": delivery_counts,
            "recent_failures": recent_failures,
        }

    @app.get("/api/admin/health/backups")
    def control_health_backups(
        verify_checksums: bool = False,
        user=Depends(admin_roles("read_only")),
    ):
        backup_dir = Path(settings.backup_directory)
        offsite_provider = (os.getenv("BACKUP_OFFSITE_PROVIDER", "none") or "none").strip().lower()
        items: list[dict[str, Any]] = []
        directory_exists = backup_dir.is_dir()
        if directory_exists:
            files = sorted(
                backup_dir.glob("isoko-*.sqlite"),
                key=lambda p: (p.stat().st_mtime_ns, p.name),
                reverse=True,
            )
            for path in files[:25]:
                st = path.stat()
                sidecar = Path(f"{path}.sha256")
                checksum_ok: bool | None = None
                checksum_error: str | None = None
                if verify_checksums and _role_allowed(user, "owner"):
                    try:
                        res = backups.verify_checksum_sidecar(path)
                        checksum_ok = bool(res["verified"]) if res["present"] else None
                    except Exception as exc:
                        checksum_ok = False
                        checksum_error = str(exc)[:200]
                items.append({
                    "filename": path.name,
                    "size_bytes": int(st.st_size),
                    "modified_at": float(st.st_mtime),
                    "checksum_sidecar_present": sidecar.is_file(),
                    "checksum_verified": checksum_ok,
                    "checksum_error": checksum_error,
                })
        return {
            "checked_at": time.time(),
            "backup_directory_configured": str(backup_dir),
            "directory_exists": directory_exists,
            "backup_count": len(items),
            "latest_backup": items[0] if items else None,
            "backups": items,
            "offsite_provider": offsite_provider,
            "backup_interval_seconds": int(settings.backup_interval_seconds),
            "instrumentation": {
                "restore_drill_history": "not_instrumented",
                "offsite_upload_ledger": "not_instrumented",
                "note": "Backup files and .sha256 sidecars are read directly from disk. Restore drills are CLI-only (app/backups.py).",
            },
        }

    @app.get("/api/admin/health/sources")
    def control_health_sources(
        user=Depends(admin_roles("read_only")),
        con=Depends(conn),
    ):
        since_24h = time.time() - 86400
        sources = con.execute(
            "SELECT id,source_key,name,enabled,health,last_success,last_error,"
            "requests_used_today,request_day,request_limit,created,updated "
            "FROM data_sources ORDER BY id ASC"
        ).fetchall()
        latest_runs: dict[int, dict[str, Any]] = {}
        err_24h: dict[int, int] = {}
        if sources:
            sids = [int(s["id"]) for s in sources]
            ph = ",".join("?" for _ in sids)
            for row in con.execute(
                f"SELECT sr.* FROM sync_runs sr "
                f"JOIN (SELECT source_id, MAX(id) AS max_id FROM sync_runs "
                f"WHERE source_id IN ({ph}) GROUP BY source_id) latest "
                f"ON latest.max_id=sr.id",
                sids,
            ).fetchall():
                latest_runs[int(row["source_id"])] = dict(row)
            for row in con.execute(
                f"SELECT source_id, COUNT(*) AS cnt FROM sync_runs "
                f"WHERE source_id IN ({ph}) AND started>=? AND outcome='error' "
                f"GROUP BY source_id",
                [*sids, since_24h],
            ).fetchall():
                err_24h[int(row["source_id"])] = int(row["cnt"])
        source_items = []
        for s in sources:
            item = dict(s)
            item["enabled"] = bool(s["enabled"])
            item["latest_run"] = latest_runs.get(int(s["id"]))
            item["errors_24h"] = err_24h.get(int(s["id"]), 0)
            source_items.append(item)
        gates = [
            {
                **dict(r),
                "auto_propose_enabled": bool(r["auto_propose_enabled"]),
                "always_manual": bool(r["always_manual"]),
            }
            for r in con.execute("SELECT * FROM source_automation_gates ORDER BY source_key").fetchall()
        ]
        return {
            "checked_at": time.time(),
            "sources": source_items,
            "automation_gates": gates,
        }

    @app.get("/api/admin/health/postgres")
    def control_health_postgres(user=Depends(admin_roles("cap:health_read"))):
        pg_status = pg.health()
        # Never leak DSNs/passwords inside diagnostic error strings.
        if "error" in pg_status:
            pg_status = {**pg_status, "error": "PostgreSQL connection check failed"}
        active_backend = getattr(settings, "db_backend", "sqlite")
        return {
            "checked_at": time.time(),
            **pg_status,
            "active_backend": active_backend,
            "driver_available": pg.driver_name() is not None,
            "pool_available": db_adapter.pool_available(),
            "pool_initialized": db_adapter.is_pool_initialized(),
            "capabilities": {
                "schema_and_migration_defined": True,
                "index_parity_defined": True,
                "sqlite_to_pg_copy_cli_present": True,
                "request_path_integrated": True,
                "concurrency_verified_on_pg": False,
            },
            "note": (
                "Unified SQLite/PostgreSQL request-path adapter (app/db_adapter.py) is integrated and "
                "selectable via DB_BACKEND=postgres. Run tests/test_pg_integration.py against a live "
                "PostgreSQL 16 instance to verify locking and concurrency before production cutover."
            ),
        }

    @app.get("/api/admin/health/diagnostics")
    def control_health_diagnostics(
        user=Depends(admin_roles("cap:health_read", "read_only")),
        con=Depends(conn),
    ):
        """Return a sanitized system diagnostics snapshot containing zero secrets or PII."""
        now = time.time()
        since_24h = now - 86400.0
        env_path = Path(".env")
        src_rows = con.execute(
            "SELECT id, source_key, name, enabled, COALESCE(archived, 0) AS archived, "
            "config_encrypted, health, last_success, last_error, requests_used_today, "
            "request_day, request_limit, updated FROM data_sources ORDER BY id ASC"
        ).fetchall()
        sources_diag = []
        addr_map: dict[str, list[int]] = {}
        for sr in src_rows:
            sid = int(sr["id"])
            skey = str(sr["source_key"] or "")
            try:
                cfg = connectors.decrypt_config(sr["config_encrypted"], settings.connector_secret_key)
            except Exception:
                cfg = {}
            job_row = con.execute(
                "SELECT job_type, schedule_seconds, next_run, backoff_until FROM sync_jobs WHERE source_id=? ORDER BY next_run ASC LIMIT 1",
                (sid,),
            ).fetchone()
            run_counts = {
                str(r["outcome"]): int(r["cnt"])
                for r in con.execute(
                    "SELECT outcome, COUNT(*) AS cnt FROM sync_runs WHERE source_id=? AND started>=? GROUP BY outcome",
                    (sid, since_24h),
                ).fetchall()
            }
            feed_url = str(cfg.get("feed_url") or cfg.get("channel_input") or cfg.get("handle") or "").strip()
            if not int(sr["archived"] or 0) and feed_url and (
                skey.startswith("rss_atom") or skey.startswith("youtube_data_api") or skey.startswith("x_api")
            ):
                addr_map.setdefault(feed_url.lower().rstrip("/"), []).append(sid)
            poll_secs = cfg.get("poll_interval_seconds")
            is_manual = (poll_secs is not None and int(poll_secs) == 0) or (
                not skey.startswith(("rss_atom", "youtube_data_api", "x_api", "sportscore"))
                and int((sources.REGISTRY.get(skey) or {}).get("default_refresh_seconds") or 0) == 0
            )
            sources_diag.append({
                "id": sid,
                "source_key": skey,
                "name": sr["name"],
                "enabled": bool(sr["enabled"]),
                "archived": bool(sr["archived"]),
                "schedule_mode": "manual" if is_manual else ("paused" if not sr["enabled"] else "scheduled"),
                "health": sr["health"],
                "last_success": sr["last_success"],
                "last_error": sr["last_error"],
                "requests_used_today": int(sr["requests_used_today"] or 0),
                "request_limit": int(sr["request_limit"] or 0),
                "job_type": job_row["job_type"] if job_row else None,
                "schedule_seconds": int(job_row["schedule_seconds"]) if job_row else None,
                "next_run": job_row["next_run"] if job_row else None,
                "backoff_until": job_row["backoff_until"] if job_row else None,
                "runs_24h_by_outcome": run_counts,
            })

        awaiting_count = int(
            con.execute(
                "SELECT COUNT(*) FROM markets m WHERE m.status='closed' AND NOT EXISTS ("
                "SELECT 1 FROM determinations d WHERE d.market_id=m.id AND d.status IN ('proposed','approved','disputed','settled')"
                ")"
            ).fetchone()[0]
        )
        hb = con.execute(
            "SELECT updated FROM worker_leases WHERE job_name='worker_heartbeat'"
        ).fetchone()
        dup_groups = [
            {"address": k, "source_ids": v}
            for k, v in sorted(addr_map.items())
            if len(v) > 1
        ]
        return {
            "collected_at": now,
            "redacted": True,
            "environment": {
                "mode": settings.mode,
                "db_backend": settings.db_backend,
                "dotenv_present": env_path.is_file(),
                "youtube_api_key_set": bool(os.getenv("YOUTUBE_API_KEY") or os.getenv("YOUTUBE_DATA_API_KEY")),
                "x_bearer_token_set": bool(os.getenv("X_BEARER_TOKEN") or os.getenv("TWITTER_BEARER_TOKEN")),
                "connector_secret_key_is_weak": not secrets_tool.is_strong_connector_key(settings.connector_secret_key),
            },
            "worker_heartbeat": float(hb["updated"]) if hb and hb["updated"] is not None else None,
            "sources": sources_diag,
            "duplicate_source_groups": dup_groups,
            "closed_markets_awaiting_result": awaiting_count,
        }

    # ------------------------------------------------------------------
    # 9. Audited Batch Market Lifecycle Controls
    # ------------------------------------------------------------------
    @app.post("/api/admin/v2/markets/bulk-lifecycle")
    def control_bulk_market_lifecycle(
        body: BulkMarketLifecycleRequest,
        request: Request,
        user=Depends(admin_roles("market_creator")),
        con=Depends(conn),
    ):
        seen: set[int] = set()
        market_ids: list[int] = []
        for raw_id in body.market_ids:
            mid = int(raw_id)
            if mid > 0 and mid not in seen:
                seen.add(mid)
                market_ids.append(mid)
        if not market_ids:
            raise HTTPException(400, "At least one valid market ID is required")

        reason_text = body.reason.strip()
        req_id = _req_id(request)
        processed: list[dict[str, Any]] = []
        skipped: list[dict[str, Any]] = []

        with db.tx(con):
            lifecycle.process_due(con, settings.dispute_window_seconds)
            for market_id in market_ids:
                market = con.execute(
                    "SELECT * FROM markets WHERE id=?",
                    (market_id,),
                ).fetchone()
                if not market:
                    skipped.append({"market_id": market_id, "reason": "Market not found"})
                    continue

                cur_status = str(market["status"])
                if body.action == "publish":
                    if cur_status not in ("draft", "scheduled"):
                        skipped.append({
                            "market_id": market_id,
                            "status": cur_status,
                            "reason": "Only draft or scheduled markets can be published",
                        })
                        continue
                    now_ts = time.time()
                    if float(market["closes_at"] or 0) <= now_ts:
                        skipped.append({
                            "market_id": market_id,
                            "status": cur_status,
                            "reason": "Close time is in the past",
                        })
                        continue
                    if not all((market[f"title_{loc}"] or "").strip() and (market[f"rules_{loc}"] or "").strip() for loc in db.LOCALES):
                        skipped.append({
                            "market_id": market_id,
                            "status": cur_status,
                            "reason": "Complete title and rules in EN, FR, and RW first",
                        })
                        continue
                    wording_cols = (
                        "yes_label_en", "yes_label_fr", "yes_label_rw",
                        "no_label_en", "no_label_fr", "no_label_rw",
                        "yes_condition_en", "yes_condition_fr", "yes_condition_rw",
                        "no_condition_en", "no_condition_fr", "no_condition_rw",
                    )
                    if not all(isinstance(market[c], str) and market[c].strip() for c in wording_cols):
                        skipped.append({
                            "market_id": market_id,
                            "status": cur_status,
                            "reason": "Complete EN/FR/RW outcome labels & win conditions first",
                        })
                        continue
                    if market["event_id"] is not None:
                        ev = con.execute("SELECT * FROM events WHERE id=?", (market["event_id"],)).fetchone()
                        if not ev or not all((ev[f"title_{loc}"] or "").strip() for loc in db.LOCALES):
                            skipped.append({
                                "market_id": market_id,
                                "status": cur_status,
                                "reason": "Complete linked event title in EN, FR, and RW",
                            })
                            continue
                    if market["expected_publication_at"] is not None and market["expected_publication_at"] < market["closes_at"]:
                        skipped.append({
                            "market_id": market_id,
                            "status": cur_status,
                            "reason": "Closes after expected publication time",
                        })
                        continue
                    game = con.execute(
                        "SELECT g.id,g.status,g.status_text FROM market_links ml "
                        "JOIN games g ON g.id=ml.entity_id "
                        "WHERE ml.market_id=? AND ml.entity_type='game' LIMIT 1",
                        (market_id,),
                    ).fetchone()
                    if game and (
                        engine.nba_game_halted(game["status"], game["status_text"])
                        or not engine.nba_game_quote_allowed(con, market_id)
                    ):
                        skipped.append({
                            "market_id": market_id,
                            "status": cur_status,
                            "reason": "Linked sports fixture is outside a safe trading window",
                        })
                        continue
                    open_ts = now_ts if (not market["open_at"] or float(market["open_at"]) > now_ts) else float(market["open_at"])
                    con.execute("UPDATE markets SET open_at=? WHERE id=?", (open_ts, market_id))
                    lifecycle.transition(
                        con,
                        market_id,
                        cur_status,
                        "open",
                        "market-published",
                        user["id"],
                        {"bulk": True, "reason": reason_text, "opens_at": open_ts},
                    )
                    _write_audit(
                        con,
                        user["id"],
                        "market-published",
                        "market",
                        market_id,
                        {"bulk": True, "opens_at": open_ts},
                        reason=reason_text,
                        before={"status": cur_status},
                        after={"status": "open"},
                        request_id=req_id,
                    )
                    processed.append({
                        "market_id": market_id,
                        "from_status": cur_status,
                        "to_status": "open",
                        "orders_cancelled": 0,
                    })
                elif body.action == "pause":
                    if cur_status != "open":
                        skipped.append({
                            "market_id": market_id,
                            "status": cur_status,
                            "reason": "Only open markets can be paused",
                        })
                        continue
                    cancelled = con.execute(
                        "UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
                        (market_id,),
                    ).rowcount
                    lifecycle.transition(
                        con,
                        market_id,
                        "open",
                        "paused",
                        "market-paused",
                        user["id"],
                        {"orders_cancelled": cancelled, "bulk": True, "reason": reason_text},
                    )
                    _write_audit(
                        con,
                        user["id"],
                        "market-paused",
                        "market",
                        market_id,
                        {"orders_cancelled": cancelled, "bulk": True},
                        reason=reason_text,
                        before={"status": "open"},
                        after={"status": "paused"},
                        request_id=req_id,
                    )
                    processed.append({
                        "market_id": market_id,
                        "from_status": "open",
                        "to_status": "paused",
                        "orders_cancelled": int(cancelled or 0),
                    })
                elif body.action == "resume":
                    if cur_status != "paused":
                        skipped.append({
                            "market_id": market_id,
                            "status": cur_status,
                            "reason": "Only paused markets can resume",
                        })
                        continue
                    game = con.execute(
                        "SELECT g.id,g.status,g.status_text FROM market_links ml "
                        "JOIN games g ON g.id=ml.entity_id "
                        "WHERE ml.market_id=? AND ml.entity_type='game' LIMIT 1",
                        (market_id,),
                    ).fetchone()
                    if game:
                        if engine.nba_game_halted(game["status"], game["status_text"]):
                            skipped.append({
                                "market_id": market_id,
                                "status": cur_status,
                                "reason": "Provider marks game postponed or cancelled",
                            })
                            continue
                        if not engine.nba_game_quote_allowed(con, market_id):
                            skipped.append({
                                "market_id": market_id,
                                "status": cur_status,
                                "reason": "Outside fresh quoting window",
                            })
                            continue
                    lifecycle.transition(
                        con,
                        market_id,
                        "paused",
                        "open",
                        "market-resumed",
                        user["id"],
                        {"bulk": True, "reason": reason_text},
                    )
                    if game:
                        lifecycle.audit(
                            con,
                            market_id,
                            "nba-game-reopened",
                            "paused",
                            "open",
                            user["id"],
                            {"game_id": game["id"], "bulk": True},
                        )
                    _write_audit(
                        con,
                        user["id"],
                        "market-resumed",
                        "market",
                        market_id,
                        {"bulk": True},
                        reason=reason_text,
                        before={"status": "paused"},
                        after={"status": "open"},
                        request_id=req_id,
                    )
                    processed.append({
                        "market_id": market_id,
                        "from_status": "paused",
                        "to_status": "open",
                        "orders_cancelled": 0,
                    })
                else:
                    if cur_status not in ("draft", "scheduled", "open", "paused"):
                        skipped.append({
                            "market_id": market_id,
                            "status": cur_status,
                            "reason": "Market cannot be closed from current state",
                        })
                        continue
                    cancelled = con.execute(
                        "UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
                        (market_id,),
                    ).rowcount
                    lifecycle.transition(
                        con,
                        market_id,
                        cur_status,
                        "closed",
                        "market-closed",
                        user["id"],
                        {"closed_at": time.time(), "orders_cancelled": cancelled, "bulk": True, "reason": reason_text},
                    )
                    _write_audit(
                        con,
                        user["id"],
                        "market-closed",
                        "market",
                        market_id,
                        {"orders_cancelled": cancelled, "bulk": True},
                        reason=reason_text,
                        before={"status": cur_status},
                        after={"status": "closed"},
                        request_id=req_id,
                    )
                    processed.append({
                        "market_id": market_id,
                        "from_status": cur_status,
                        "to_status": "closed",
                        "orders_cancelled": int(cancelled or 0),
                    })

        return {
            "action": body.action,
            "processed": processed,
            "skipped": skipped,
        }

    # ------------------------------------------------------------------
    # 10. Real-Time Operational Telemetry SSE Stream
    # ------------------------------------------------------------------
    @app.get("/api/admin/v2/stream")
    async def control_telemetry_stream(
        request: Request,
        max_events: int | None = Query(default=None, ge=1, le=50),
        user=Depends(admin_roles("read_only")),
    ):
        def read_posture_snapshot() -> dict[str, Any]:
            connection = db.open_connection(settings)
            try:
                now = time.time()
                since_24h = now - 86400
                stop_row = connection.execute(
                    "SELECT value FROM meta WHERE key='trading_emergency_stop'"
                ).fetchone()
                liq_row = connection.execute(
                    "SELECT value FROM meta WHERE key='liquidity_bot_enabled'"
                ).fetchone()
                worker_health = worker.get_worker_health(connection, now=now)
                return {
                    "ts": now,
                    "emergency_stop": bool(stop_row and stop_row["value"] == "1"),
                    "liquidity_enabled": bool(liq_row and liq_row["value"] == "1"),
                    "worker_status": worker_health["worker_status"],
                    "worker_mode": worker_health["worker_mode"],
                    "heartbeat_age_seconds": worker_health["heartbeat_age_seconds"],
                    "stale_after_seconds": worker_health["stale_after_seconds"],
                    "open_markets": int(
                        connection.execute("SELECT COUNT(*) FROM markets WHERE status='open'").fetchone()[0]
                    ),
                    "open_orders": int(
                        connection.execute("SELECT COUNT(*) FROM orders WHERE status='open'").fetchone()[0]
                    ),
                    "trades_24h": int(
                        connection.execute("SELECT COUNT(*) FROM trades WHERE created>=?", (since_24h,)).fetchone()[0]
                    ),
                    "open_disputes": int(
                        connection.execute("SELECT COUNT(*) FROM disputes WHERE status='open'").fetchone()[0]
                    ),
                    "overdue_publications": int(
                        connection.execute(
                            "SELECT COUNT(*) FROM markets "
                            "WHERE expected_publication_at IS NOT NULL AND expected_publication_at<? "
                            "AND status NOT IN ('settled','voided','draft')",
                            (now,),
                        ).fetchone()[0]
                    ),
                    "pending_payments": int(
                        connection.execute("SELECT COUNT(*) FROM payments WHERE status='pending'").fetchone()[0]
                    ),
                    "latest_trade_id": int(
                        connection.execute("SELECT COALESCE(MAX(id), 0) FROM trades").fetchone()[0]
                    ),
                    "latest_order_id": int(
                        connection.execute("SELECT COALESCE(MAX(id), 0) FROM orders").fetchone()[0]
                    ),
                    "latest_audit_id": int(
                        connection.execute("SELECT COALESCE(MAX(id), 0) FROM admin_audit").fetchone()[0]
                    ),
                }
            finally:
                connection.close()

        async def event_generator():
            emitted = 0
            last_fingerprint: str | None = None
            last_keepalive = time.monotonic()
            while True:
                if await request.is_disconnected():
                    break
                snapshot = read_posture_snapshot()
                fingerprint = json.dumps(
                    {k: v for k, v in snapshot.items() if k != "ts"},
                    sort_keys=True,
                )
                if fingerprint != last_fingerprint or emitted == 0:
                    last_fingerprint = fingerprint
                    last_keepalive = time.monotonic()
                    emitted += 1
                    yield f"event: posture\ndata: {json.dumps(snapshot, separators=(',', ':'))}\n\n"
                elif time.monotonic() - last_keepalive >= 15:
                    last_keepalive = time.monotonic()
                    yield ": keepalive\n\n"
                if max_events is not None and emitted >= max_events:
                    break
                await asyncio.sleep(3)

        return StreamingResponse(
            event_generator(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    # ------------------------------------------------------------------
    # 11. Unified Data-to-Market Operating Model (Sources, Templates, Events)
    # ------------------------------------------------------------------
    @app.get("/api/admin/v2/sources/overview")
    def control_sources_overview(
        user=Depends(admin_roles("read_only")),
        con=Depends(conn),
    ):
        reg = sources.registry()
        instances_rows = con.execute("SELECT * FROM data_sources ORDER BY id ASC").fetchall()
        instances_by_key: dict[str, list[dict[str, Any]]] = {}
        latest_run_by_source: dict[int, dict[str, Any]] = {}
        for row in instances_rows:
            run_row = con.execute(
                "SELECT id, job_type, started, ended, outcome, http_status, requests_used, records_changed, error "
                "FROM sync_runs WHERE source_id=? ORDER BY id DESC LIMIT 1",
                (row["id"],),
            ).fetchone()
            if run_row:
                latest_run_by_source[int(row["id"])] = dict(run_row)
            instances_by_key.setdefault(row["source_key"], []).append({
                "id": int(row["id"]),
                "source_key": row["source_key"],
                "name": row["name"],
                "enabled": bool(row["enabled"]),
                "health": row["health"],
                "last_success": row["last_success"],
                "last_error": row["last_error"],
                "requests_used_today": int(row["requests_used_today"] or 0),
                "request_limit": int(row["request_limit"] or 0),
                "latest_run": latest_run_by_source.get(int(row["id"])),
            })

        gates_by_key = {
            r["source_key"]: {
                "auto_propose_enabled": bool(r["auto_propose_enabled"]),
                "manual_confirmations_count": int(r["manual_confirmations_count"] or 0),
                "required_confirmations": int(r["required_confirmations"] or 0),
                "always_manual": bool(r["always_manual"]),
                "consecutive_errors": int(r["consecutive_errors"] or 0),
                "last_error": r["last_error"],
            }
            for r in con.execute("SELECT * FROM source_automation_gates").fetchall()
        }

        obs_counts = {
            r["source"]: int(r["cnt"])
            for r in con.execute("SELECT source, COUNT(*) AS cnt FROM observations GROUP BY source").fetchall()
        }
        event_counts = {
            r["source_key"]: int(r["cnt"])
            for r in con.execute(
                "SELECT COALESCE(source_key, CASE WHEN sport='basketball' THEN 'sportscore' "
                "WHEN provider_ref LIKE 'rpl:%' THEN 'rpl_official' ELSE 'unknown' END) AS source_key, "
                "COUNT(*) AS cnt FROM games GROUP BY 1"
            ).fetchall()
        }
        linked_market_counts = {
            r["source_key"]: int(r["cnt"])
            for r in con.execute(
                "SELECT COALESCE(g.source_key, CASE WHEN g.sport='basketball' THEN 'sportscore' "
                "WHEN g.provider_ref LIKE 'rpl:%' THEN 'rpl_official' ELSE 'unknown' END) AS source_key, "
                "COUNT(DISTINCT ml.market_id) AS cnt "
                "FROM market_links ml JOIN games g ON g.id=ml.entity_id "
                "WHERE ml.entity_type='game' GROUP BY 1"
            ).fetchall()
        }
        series_market_counts: dict[str, int] = {}
        for row in con.execute(
            "SELECT series_code, COUNT(DISTINCT market_id) AS cnt "
            "FROM market_links WHERE series_code IS NOT NULL AND series_code!='' GROUP BY series_code"
        ).fetchall():
            sc = str(row["series_code"])
            cnt = int(row["cnt"])
            sk = (
                "nisr_cpi" if sc.startswith("RWA.CPI.")
                else "bnr_fx" if sc.startswith("RWA.FX.")
                else "bnr_cbr" if sc.startswith("RWA.MACRO.BNR.CBR")
                else "open_meteo" if sc.startswith("RWA.WEATHER.")
                else "rse" if sc.startswith("RWA.RSE.")
                else "rdb" if sc.startswith("RWA.RDB.")
                else "worldbank" if sc.startswith("RWA.WB.")
                else None
            )
            if sk:
                series_market_counts[sk] = series_market_counts.get(sk, 0) + cnt

        items = []
        for key, defn in reg.items():
            if key == "dummy":
                continue
            cap = market_templates.get_source_capability(key, mode=settings.mode)
            insts = instances_by_key.get(key, [])
            primary_inst = insts[0] if insts else None
            latest_run = primary_inst["latest_run"] if primary_inst else None
            # Choose the most recent run across all instances of this source_key
            for inst in insts:
                cand = inst.get("latest_run")
                if cand and (not latest_run or (cand.get("id", 0) > latest_run.get("id", 0))):
                    latest_run = cand
            feature_blocked = (
                (key == "bnr_fx" and not bool(settings.feature_bnr_fx))
                or (key == "bnr_cbr" and not bool(settings.feature_bnr_cbr))
                or (key == "api_football" and not bool(settings.feature_api_football))
            )
            default_refresh = int(defn.get("default_refresh_seconds") or 0)
            is_manual_only = default_refresh == 0 or cap["ingestion_mode"] in ("operator_manual", "manual_only")
            if key == "api_football" and feature_blocked:
                status_label = "feature_off"
            elif primary_inst and primary_inst["health"] == "error":
                status_label = "error"
            elif cap["ingestion_mode"] == "scheduled" and primary_inst and primary_inst["enabled"]:
                status_label = "active_scheduled"
            elif cap["ingestion_mode"] == "operator_manual":
                status_label = "Manual"
            elif cap["ingestion_mode"] == "manual_only":
                status_label = "Manual"
            else:
                status_label = "not_configured" if not primary_inst else "disabled"

            items.append({
                "source_key": key,
                "name": defn["name"],
                "category": defn.get("category", "other"),
                "version": defn.get("version", "1"),
                "schema": defn.get("schema", []),
                "attribution": defn.get("attribution", {}),
                "default_refresh_seconds": default_refresh,
                "schedule_mode": "manual" if is_manual_only else "scheduled",
                "schedule_label": "Manual" if is_manual_only else f"Every {max(1, default_refresh // 60)}m",
                "capability": cap,
                "feature_blocked": feature_blocked,
                "status": status_label,
                "instance_count": len(insts),
                "instances": insts,
                "primary_instance_id": primary_inst["id"] if primary_inst else None,
                "enabled": any(i["enabled"] for i in insts),
                "health": primary_inst["health"] if primary_inst else ("unknown" if latest_run is None else latest_run.get("outcome")),
                "last_success": primary_inst["last_success"] if primary_inst else None,
                "last_error": primary_inst["last_error"] if primary_inst else None,
                "latest_run": latest_run,
                "observation_count": obs_counts.get(key, 0),
                "event_count": event_counts.get(key, 0),
                "linked_market_count": linked_market_counts.get(key, 0) + series_market_counts.get(key, 0),
                "gate": gates_by_key.get(key),
            })

        return {
            "mode": settings.mode,
            "sources": items,
            "feature_flags": {
                "bnr_fx": bool(settings.feature_bnr_fx),
                "bnr_cbr": bool(settings.feature_bnr_cbr),
                "api_football": bool(settings.feature_api_football),
            },
        }

    @app.get("/api/admin/v2/market-templates")
    def control_market_templates(
        category: str = "",
        event_kind: str = "",
        user=Depends(admin_roles("read_only")),
        con=Depends(conn),
    ):
        market_templates.ensure_default_templates(con)
        clauses = ["enabled=1"]
        args: list[Any] = []
        if category.strip():
            clauses.append("category=?")
            args.append(category.strip())
        if event_kind.strip():
            clauses.append("event_kind=?")
            args.append(event_kind.strip())
        rows = con.execute(
            f"SELECT * FROM market_templates WHERE {' AND '.join(clauses)} ORDER BY category, name",
            args,
        ).fetchall()
        items = []
        for r in rows:
            items.append({
                "template_key": r["template_key"],
                "name": r["name"],
                "category": r["category"],
                "event_kind": r["event_kind"],
                "outcome_mode": r["outcome_mode"],
                "resolution_source": r["resolution_source"],
                "title_pattern": r["title_pattern"],
                "rules_pattern": r["rules_pattern"],
                "required_inputs": _parse_json_safe(r["required_inputs_json"]) or [],
                "default_open_offset_seconds": int(r["default_open_offset_seconds"] or 0),
                "default_close_offset_seconds": int(r["default_close_offset_seconds"] or 0),
                "default_real_money_eligible": bool(r["default_real_money_eligible"]),
                "description": r["description"] or "",
            })
        return {"templates": items}

    def _build_event_items(
        con,
        *,
        kind: str = "",
    ) -> list[dict[str, Any]]:
        items: list[dict[str, Any]] = []
        if kind in ("", "fixture"):
            g_rows = con.execute(
                "SELECT id, sport, league, provider_ref, provider_id, home_team_name, away_team_name, "
                "home_score, away_score, status, status_text, start_time, season, matchweek, "
                "postponed_from, source_key, last_updated, updated "
                "FROM games ORDER BY id DESC"
            ).fetchall()
            game_ids = [int(r["id"]) for r in g_rows]
            markets_by_game: dict[int, list[dict[str, Any]]] = {}
            if game_ids:
                ph = ",".join("?" for _ in game_ids)
                for mr in con.execute(
                    "SELECT ml.entity_id AS game_id, ml.outcome AS outcome_key, "
                    "m.id, m.title, m.status "
                    "FROM market_links ml JOIN markets m ON m.id=ml.market_id "
                    f"WHERE ml.entity_type='game' AND ml.entity_id IN ({ph}) "
                    "ORDER BY m.id ASC",
                    game_ids,
                ).fetchall():
                    markets_by_game.setdefault(int(mr["game_id"]), []).append({
                        "id": int(mr["id"]),
                        "title": mr["title"],
                        "status": mr["status"],
                        "outcome_key": mr["outcome_key"] or "moneyline",
                    })
            for r in g_rows:
                inferred_source = r["source_key"] or (
                    "sportscore" if r["sport"] == "basketball"
                    else "rpl_official" if (r["provider_ref"] or "").startswith("rpl:")
                    else "sportscore"
                )
                comp = (
                    "NBA" if r["league"] == "national-basketball-association"
                    else "Rwanda Premier League" if r["league"] == "rwanda-premier-league"
                    else (r["league"] or r["sport"] or "Sports").replace("-", " ").title()
                )
                home = (r["home_team_name"] or "").strip() or "TBD"
                away = (r["away_team_name"] or "").strip() or "TBD"
                title = f"{home} vs {away}"
                linked = markets_by_game.get(int(r["id"]), [])
                raw_status = (r["status"] or "upcoming").strip().lower()
                start_epoch = _normalize_epoch(r["start_time"])
                if raw_status in ("cancelled", "canceled", "abandoned"):
                    eligibility = "cancelled"
                elif raw_status in ("finished", "final", "ft"):
                    eligibility = "finished"
                elif linked:
                    eligibility = "has_markets"
                elif start_epoch is None:
                    eligibility = "missing_schedule"
                else:
                    eligibility = "ready"
                tpl_key = "nba_moneyline_2way" if r["sport"] == "basketball" else "football_3way_90m"
                items.append({
                    "event_kind": "fixture",
                    "entity_id": int(r["id"]),
                    "external_id": r["provider_ref"] or r["provider_id"] or f"game:{r['id']}",
                    "source_key": inferred_source,
                    "category": "Sports",
                    "competition": comp,
                    "league": r["league"] or "",
                    "season": r["season"] or "",
                    "matchweek": r["matchweek"],
                    "title": title,
                    "home_team": home,
                    "away_team": away,
                    "home_score": r["home_score"],
                    "away_score": r["away_score"],
                    "start_time": start_epoch,
                    "status": raw_status,
                    "status_text": r["status_text"] or "",
                    "rescheduled": bool(r["postponed_from"]),
                    "linked_markets": linked,
                    "market_count": len(linked),
                    "template_key": tpl_key,
                    "eligibility_status": eligibility,
                    "updated": _normalize_epoch(r["last_updated"] or r["updated"]),
                })

        if kind in ("", "group"):
            e_rows = con.execute(
                "SELECT id, category, title, description, mutually_exclusive, source_key, created "
                "FROM events WHERE COALESCE(event_kind, 'group') != 'fixture' ORDER BY id DESC"
            ).fetchall()
            event_ids = [int(r["id"]) for r in e_rows]
            markets_by_event: dict[int, list[dict[str, Any]]] = {}
            if event_ids:
                ph = ",".join("?" for _ in event_ids)
                for mr in con.execute(
                    f"SELECT id, event_id, title, status FROM markets WHERE event_id IN ({ph}) ORDER BY id ASC",
                    event_ids,
                ).fetchall():
                    markets_by_event.setdefault(int(mr["event_id"]), []).append({
                        "id": int(mr["id"]),
                        "title": mr["title"],
                        "status": mr["status"],
                        "outcome_key": "bucket",
                    })
            for r in e_rows:
                linked = markets_by_event.get(int(r["id"]), [])
                title_lower = (r["title"] or "").lower()
                inferred_source = r["source_key"] or (
                    "nisr_cpi" if "cpi" in title_lower
                    else "open_meteo" if ("rain" in title_lower or "weather" in title_lower or "meteo" in title_lower)
                    else "rpl_official" if "rwanda premier league" in title_lower
                    else "manual"
                )
                tpl_key = (
                    "cpi_bucket_group" if "cpi" in title_lower
                    else "weather_rain_bucket_group" if ("rain" in title_lower or "weather" in title_lower)
                    else "manual_binary"
                )
                items.append({
                    "event_kind": "group",
                    "entity_id": int(r["id"]),
                    "external_id": f"event:{r['id']}",
                    "source_key": inferred_source,
                    "category": r["category"] or "Economy",
                    "competition": r["category"] or "Market group",
                    "league": "",
                    "season": "",
                    "matchweek": None,
                    "title": r["title"],
                    "home_team": None,
                    "away_team": None,
                    "home_score": None,
                    "away_score": None,
                    "start_time": None,
                    "status": "grouped" if linked else "empty",
                    "status_text": "Mutually exclusive" if r["mutually_exclusive"] else "Group",
                    "rescheduled": False,
                    "linked_markets": linked,
                    "market_count": len(linked),
                    "template_key": tpl_key,
                    "eligibility_status": "has_markets" if linked else "ready",
                    "updated": _normalize_epoch(r["created"]),
                })
        return items

    def _filter_event_items(
        all_items: list[dict[str, Any]],
        *,
        q: str = "",
        category: str = "",
        competition: str = "",
        source_key: str = "",
        status: str = "",
        eligibility: str = "",
        matchweek: int | None = None,
    ) -> list[dict[str, Any]]:
        needle = q.strip().lower()
        out = []
        for row_item in all_items:
            if category.strip() and row_item["category"].lower() != category.strip().lower():
                continue
            if competition.strip() and competition.strip().lower() not in (
                row_item["competition"].lower(),
                row_item["league"].lower(),
            ):
                continue
            if source_key.strip() and row_item["source_key"] != source_key.strip():
                continue
            if status.strip() and row_item["status"] != status.strip().lower():
                continue
            if eligibility.strip() and row_item["eligibility_status"] != eligibility.strip().lower():
                continue
            if matchweek is not None and row_item["matchweek"] != matchweek:
                continue
            if needle:
                hay = f"{row_item['title']} {row_item['external_id']} {row_item['competition']} {row_item['category']} mw {row_item['matchweek'] or ''}".lower()
                if needle not in hay:
                    continue
            out.append(row_item)
        return out

    def _create_markets_for_fixture(
        con,
        *,
        entity_id: int,
        template_row,
        user_id: int,
        creation_mode: str = "draft",
        open_at_override: float | None = None,
        closes_at_override: float | None = None,
        real_money_eligible: bool = False,
    ) -> dict[str, Any]:
        game = con.execute("SELECT * FROM games WHERE id=?", (entity_id,)).fetchone()
        if not game:
            raise HTTPException(404, "Event fixture not found")
        home = (game["home_team_name"] or "").strip()
        away = (game["away_team_name"] or "").strip()
        if not home or not away:
            raise HTTPException(400, "Fixture is missing home or away team names")

        now = time.time()
        start_ts = _normalize_epoch(game["start_time"])
        if start_ts is None:
            start_ts = now + 86400
        closes_at = float(closes_at_override) if closes_at_override is not None else (
            start_ts + 5 * 3600 if game["sport"] == "basketball" else start_ts
        )
        open_at = (
            float(open_at_override)
            if open_at_override is not None
            else max(now, closes_at + int(template_row["default_open_offset_seconds"] or 0))
        )
        if closes_at <= open_at:
            open_at = max(0.0, closes_at - 3600)

        existing_links = {
            (r["outcome"] or "moneyline")
            for r in con.execute(
                "SELECT outcome FROM market_links WHERE entity_type='game' AND entity_id=?",
                (entity_id,),
            ).fetchall()
        }

        mode_key = str(template_row["outcome_mode"])
        if mode_key == "three_way_90m":
            specs = []
            for okey in ("home", "draw", "away"):
                copy = market_copy.rpl_market_copy(okey, home, away, template_row["resolution_source"])
                specs.append({"outcome_key": okey, **copy})
        elif mode_key == "binary_moneyline":
            copy = market_copy.nba_market_copy(home, away)
            specs = [{"outcome_key": "moneyline", **copy}]
        else:
            t_en = f"{home} vs {away}"
            r_en = (
                f"YES if the official outcome confirms {home}. Source: {template_row['resolution_source']}. "
                "Trading pauses if postponed; void if the game is not played within 48 hours of its scheduled start."
            )
            r_fr = (
                f"OUI si le résultat officiel confirme {home}. Source : {template_row['resolution_source']}. "
                "Les échanges sont suspendus en cas de report ; annulé si le match n'est pas disputé dans les 48 heures suivant l'heure prévue."
            )
            r_rw = (
                f"YEGO niba ibisubizo byemewe bigaragaza {home}. Isoko ry'amakuru: {template_row['resolution_source']}. "
                "Ubucuruzi buhagarikwa iyo umukino wimuwe; isoko risubizwaho niba umukino utakinwe mu masaha 48 nyuma y'igihe wari uteganyijwe."
            )
            copy = market_copy.binary_market_wording(
                title_en=t_en, title_fr=t_en, title_rw=t_en,
                short_label_en=home, short_label_fr=home, short_label_rw=home,
                rules_en=r_en,
                rules_fr=r_fr,
                rules_rw=r_rw,
            )
            specs = [{"outcome_key": "yes_no", "title_en": t_en, "title_fr": t_en, "title_rw": t_en, **copy}]

        raw_status = (game["status"] or "upcoming").strip().lower()
        can_auto_open = (
            creation_mode == "auto"
            and settings.mode == "play"
            and raw_status in ("upcoming", "scheduled")
            and not engine.nba_game_halted(raw_status, game["status_text"])
        )

        parent_event_id = market_events.ensure_fixture_event(con, int(entity_id))

        created: list[dict[str, Any]] = []
        skipped: list[dict[str, Any]] = []
        opened = 0
        for spec in specs:
            okey = spec["outcome_key"]
            if okey in existing_links or (mode_key == "binary_moneyline" and existing_links):
                skipped.append({"outcome_key": okey, "reason": "Market already linked for this outcome"})
                continue
            target_status = "open" if can_auto_open else "draft"
            s_labels = market_events.fixture_short_labels(okey, home, away)
            sl_en = s_labels["en"] or spec.get("short_label_en", home)
            sl_rw = s_labels["rw"] or spec.get("short_label_rw", sl_en)
            sl_fr = s_labels["fr"] or spec.get("short_label_fr", sl_en)
            market_id = int(
                con.execute(
                    "INSERT INTO markets "
                    "(event_id,category,title,title_rw,title_en,title_fr,rules,rules_rw,rules_en,rules_fr,"
                    "source,closes_at,status,created,open_at,expected_publication_at,latest_determination_at,"
                    "contract_type,game_id,outcome_key,short_label_en,short_label_rw,short_label_fr,"
                    "yes_label_en,yes_label_fr,yes_label_rw,no_label_en,no_label_fr,no_label_rw,"
                    "yes_condition_en,yes_condition_fr,yes_condition_rw,"
                    "no_condition_en,no_condition_fr,no_condition_rw,wording_reviewed,real_money_eligible) "
                    "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    (
                        parent_event_id,
                        template_row["category"],
                        spec["title_en"],
                        spec["title_rw"],
                        spec["title_en"],
                        spec["title_fr"],
                        spec["rules_en"],
                        spec["rules_rw"],
                        spec["rules_en"],
                        spec["rules_fr"],
                        template_row["resolution_source"],
                        closes_at,
                        target_status,
                        now,
                        open_at,
                        closes_at + 3 * 3600,
                        closes_at + 48 * 3600,
                        "moneyline" if mode_key == "binary_moneyline" else okey,
                        entity_id,
                        okey,
                        sl_en,
                        sl_rw,
                        sl_fr,
                        spec["yes_label_en"],
                        spec["yes_label_fr"],
                        spec["yes_label_rw"],
                        spec["no_label_en"],
                        spec["no_label_fr"],
                        spec["no_label_rw"],
                        spec["yes_condition_en"],
                        spec["yes_condition_fr"],
                        spec["yes_condition_rw"],
                        spec["no_condition_en"],
                        spec["no_condition_fr"],
                        spec["no_condition_rw"],
                        0,
                        int(bool(real_money_eligible)),
                    ),
                ).lastrowid
            )
            con.execute(
                "INSERT INTO market_links (market_id, entity_type, entity_id, outcome) "
                "VALUES (?, 'game', ?, ?)",
                (market_id, entity_id, okey),
            )
            spec["title"] = spec["title_en"]
            if target_status == "open":
                opened += 1
                # Seed balanced default quote config from reusable category profile when a play-mode LP exists
                bot_user = con.execute("SELECT id FROM users WHERE is_bot=1 LIMIT 1").fetchone()
                if bot_user:
                    from . import liquidity as liquidity_profiles
                    prof = liquidity_profiles.resolve_default_profile(con, template_row["category"] or "sports")
                    default_fair = 50 if mode_key == "binary_moneyline" else (34 if okey == "home" else 33)
                    liquidity_profiles.upsert_market_maker(
                        con,
                        market_id,
                        bot_user["id"],
                        fair_price=default_fair,
                        spread=int(prof["spread"]),
                        size=int(prof["quote_size"]),
                        inventory_cap=int(prof["inventory_cap"]),
                        max_loss=int(prof["max_loss"]),
                        profile_id=prof.get("id"),
                        mode=str(prof.get("mode", "automated")),
                        enabled=1,
                        paused=0,
                        override_profile=0,
                        max_order_size=prof.get("max_order_size"),
                        replenishment_enabled=int(prof.get("replenishment_enabled", 1)),
                        updated_by=user_id,
                    )
                    liquidity_profiles.ensure_maker_bankroll(con, bot_user["id"], db.post)
                    bot_flag = con.execute("SELECT value FROM meta WHERE key='liquidity_bot_enabled'").fetchone()
                    if bot_flag and bot_flag["value"] == "1":
                        try:
                            engine.refresh_liquidity(con, market_id, settings.fee_per_contract)
                        except Exception:
                            pass
            lifecycle.audit(
                con,
                market_id,
                "market-auto-created-from-event" if target_status == "open" else "market-draft-created-from-event",
                None,
                target_status,
                user_id,
                {
                    "fixture_id": entity_id,
                    "event_id": parent_event_id,
                    "template_key": template_row["template_key"],
                    "outcome_key": okey,
                    "mode": creation_mode,
                },
            )
            created.append({
                "id": market_id,
                "event_id": parent_event_id,
                "title": spec["title"],
                "short_label": s_labels["en"],
                "status": target_status,
                "outcome_key": okey,
            })
        return {"created": created, "skipped": skipped, "opened": opened, "event_id": parent_event_id}

    @app.get("/api/admin/v2/events")
    def control_unified_events(
        q: str = "",
        kind: str = "",
        category: str = "",
        competition: str = "",
        source_key: str = "",
        status: str = "",
        eligibility: str = "",
        matchweek: int | None = None,
        sort: str = "schedule_asc",
        limit: int = 25,
        offset: int = 0,
        user=Depends(admin_roles("read_only")),
        con=Depends(conn),
    ):
        limit = max(1, min(int(limit or 25), 500))
        offset = max(0, int(offset or 0))
        if kind and kind not in ("fixture", "group"):
            raise HTTPException(400, "kind must be 'fixture' or 'group'")

        all_unfiltered = _build_event_items(con, kind="")
        all_kind_filtered = all_unfiltered if not kind else [i for i in all_unfiltered if i["event_kind"] == kind]

        summary = {
            "total": len(all_unfiltered),
            "fixtures": sum(1 for i in all_unfiltered if i["event_kind"] == "fixture"),
            "groups": sum(1 for i in all_unfiltered if i["event_kind"] == "group"),
            "ready": sum(1 for i in all_unfiltered if i["eligibility_status"] == "ready"),
            "has_markets": sum(1 for i in all_unfiltered if i["eligibility_status"] == "has_markets"),
            "missing_schedule": sum(1 for i in all_unfiltered if i["eligibility_status"] == "missing_schedule"),
            "finished": sum(1 for i in all_unfiltered if i["eligibility_status"] == "finished"),
        }

        competitions = sorted({i["competition"] for i in all_unfiltered if i.get("competition")})
        categories = sorted({i["category"] for i in all_unfiltered if i.get("category")})
        sources_list = sorted({i["source_key"] for i in all_unfiltered if i.get("source_key")})
        matchweeks = sorted({int(i["matchweek"]) for i in all_unfiltered if i.get("matchweek") is not None})

        filtered = _filter_event_items(
            all_kind_filtered,
            q=q,
            category=category,
            competition=competition,
            source_key=source_key,
            status=status,
            eligibility=eligibility,
            matchweek=matchweek,
        )

        if sort == "actionable":
            def _actionable_key(x: dict[str, Any]):
                elig = x.get("eligibility_status") or ""
                # 0: ready/has_markets upcoming or live, 1: missing_schedule, 2: finished/cancelled
                if elig in ("ready", "has_markets"):
                    bucket = 0
                    ts_key = x["start_time"] if x["start_time"] is not None else float("inf")
                elif elig == "missing_schedule":
                    bucket = 1
                    ts_key = -(x["updated"] or 0)
                else:
                    bucket = 2
                    ts_key = -(x["start_time"] or 0)
                return (bucket, ts_key, -x["entity_id"])
            filtered.sort(key=_actionable_key)
        elif sort == "schedule_asc":
            filtered.sort(key=lambda x: (x["start_time"] is None, x["start_time"] or 0, -x["entity_id"]))
        elif sort == "schedule_desc":
            filtered.sort(key=lambda x: (x["start_time"] is None, -(x["start_time"] or 0), -x["entity_id"]))
        elif sort == "title":
            filtered.sort(key=lambda x: (x["title"] or "").lower())
        elif sort == "status":
            filtered.sort(key=lambda x: (x["eligibility_status"], x["start_time"] or 0))
        else:  # newest
            filtered.sort(key=lambda x: (-(x["updated"] or 0), -x["entity_id"]))

        total = len(filtered)
        page_items = filtered[offset: offset + limit]
        return {
            "items": page_items,
            "total": total,
            "offset": offset,
            "limit": limit,
            "mode": settings.mode,
            "summary": summary,
            "filters": {
                "categories": categories,
                "competitions": competitions,
                "sources": sources_list,
                "matchweeks": matchweeks,
            },
        }

    @app.post("/api/admin/v2/events/batch-create-markets")
    def control_batch_create_markets_from_events(
        body: BatchCreateMarketsRequest,
        request: Request,
        user=Depends(admin_roles("market_creator")),
        con=Depends(conn),
    ):
        market_templates.ensure_default_templates(con)
        tpl_rows = {
            r["template_key"]: r
            for r in con.execute("SELECT * FROM market_templates WHERE enabled=1").fetchall()
        }
        if body.template_key and body.template_key not in tpl_rows:
            raise HTTPException(404, f"Unknown market template '{body.template_key}'")

        all_fixtures = _build_event_items(con, kind="fixture")
        if body.apply_to_filtered:
            targets = _filter_event_items(
                all_fixtures,
                q=body.q,
                category=body.category,
                competition=body.competition,
                source_key=body.source_key,
                status=body.status,
                eligibility=body.eligibility,
                matchweek=body.matchweek,
            )
        elif body.entity_ids:
            id_set = {int(i) for i in body.entity_ids}
            targets = [f for f in all_fixtures if f["entity_id"] in id_set]
        else:
            raise HTTPException(400, "Select at least one fixture or enable apply_to_filtered")

        if not targets:
            return {
                "creation_mode": body.creation_mode,
                "mode": settings.mode,
                "fixtures_processed": 0,
                "markets_created": 0,
                "markets_opened": 0,
                "skipped_fixtures": [],
                "created": [],
            }

        created_all: list[dict[str, Any]] = []
        skipped_fixtures: list[dict[str, Any]] = []
        opened_total = 0
        req_id = _req_id(request)
        with db.tx(con):
            for fx in targets:
                if not body.include_finished and fx["status"] in ("finished", "final", "ft", "cancelled", "canceled", "abandoned"):
                    skipped_fixtures.append({"entity_id": fx["entity_id"], "title": fx["title"], "reason": f"Fixture status is {fx['status']}"})
                    continue
                tpl_key = body.template_key or fx["template_key"]
                tpl = tpl_rows.get(tpl_key)
                if not tpl:
                    skipped_fixtures.append({"entity_id": fx["entity_id"], "title": fx["title"], "reason": f"Missing template {tpl_key}"})
                    continue
                res = _create_markets_for_fixture(
                    con,
                    entity_id=fx["entity_id"],
                    template_row=tpl,
                    user_id=user["id"],
                    creation_mode=body.creation_mode,
                    real_money_eligible=body.real_money_eligible,
                )
                created_all.extend(res["created"])
                opened_total += res["opened"]
                if not res["created"] and res["skipped"]:
                    skipped_fixtures.append({"entity_id": fx["entity_id"], "title": fx["title"], "reason": "All outcomes already have markets"})

            if created_all:
                _write_audit(
                    con,
                    user["id"],
                    "event-batch-markets-created",
                    "game",
                    None,
                    {
                        "creation_mode": body.creation_mode,
                        "fixtures_targeted": len(targets),
                        "created_market_ids": [c["id"] for c in created_all],
                        "opened_count": opened_total,
                    },
                    reason=f"Batch {body.creation_mode} created {len(created_all)} market(s) across {len(targets)} fixture(s)",
                    request_id=req_id,
                )

        return {
            "creation_mode": body.creation_mode,
            "mode": settings.mode,
            "fixtures_processed": len(targets),
            "markets_created": len(created_all),
            "markets_opened": opened_total,
            "skipped_fixtures": skipped_fixtures,
            "created": created_all,
        }

    @app.post("/api/admin/v2/events/{kind}/{entity_id}/create-markets")
    def control_create_markets_from_event(
        kind: Literal["fixture", "group"],
        entity_id: int,
        body: CreateMarketsFromEventRequest,
        request: Request,
        user=Depends(admin_roles("market_creator")),
        con=Depends(conn),
    ):
        market_templates.ensure_default_templates(con)
        tpl = con.execute(
            "SELECT * FROM market_templates WHERE template_key=? AND enabled=1",
            (body.template_key,),
        ).fetchone()
        if not tpl:
            raise HTTPException(404, f"Unknown market template '{body.template_key}'")
        if kind != "fixture":
            raise HTTPException(
                400,
                "Group events require threshold inputs. Use Markets -> Create Market to add markets to a group.",
            )

        req_id = _req_id(request)
        with db.tx(con):
            res = _create_markets_for_fixture(
                con,
                entity_id=entity_id,
                template_row=tpl,
                user_id=user["id"],
                creation_mode=body.creation_mode,
                open_at_override=body.open_at,
                closes_at_override=body.closes_at,
                real_money_eligible=body.real_money_eligible,
            )
            if res["created"]:
                _write_audit(
                    con,
                    user["id"],
                    "event-draft-markets-created" if body.creation_mode == "draft" else "event-auto-markets-created",
                    "game",
                    entity_id,
                    {
                        "template_key": body.template_key,
                        "creation_mode": body.creation_mode,
                        "created_market_ids": [c["id"] for c in res["created"]],
                        "opened_count": res["opened"],
                        "skipped_outcomes": [s["outcome_key"] for s in res["skipped"]],
                    },
                    reason=f"Created {len(res['created'])} market(s) via template {body.template_key} ({body.creation_mode})",
                    request_id=req_id,
                )

        return {
            "event_kind": kind,
            "entity_id": entity_id,
            "template_key": body.template_key,
            "creation_mode": body.creation_mode,
            "created": res["created"],
            "skipped": res["skipped"],
            "opened": res["opened"],
        }

    @app.post("/api/admin/v2/observations/{obs_id}/create-market")
    def control_create_market_from_observation(
        obs_id: int,
        body: CreateMarketFromObservationRequest,
        request: Request,
        user=Depends(admin_roles("market_creator")),
        con=Depends(conn),
    ):
        obs = con.execute("SELECT * FROM observations WHERE id=?", (obs_id,)).fetchone()
        if not obs:
            raise HTTPException(404, "Observation not found")
        unit_lower = str(obs["unit"] or "").strip().lower()
        series_code = str(obs["series_code"] or "").strip()
        if unit_lower == "count" or series_code.startswith("RWA.SPORTS.RPL."):
            raise HTTPException(400, "Fixture import counts cannot create numeric markets. Open Markets -> Events instead.")
        if not series_code:
            raise HTTPException(400, "Observation has no series_code")

        target_period = (body.period_override or obs["period"] or "").strip()
        release_type = str(obs["release_type"] or "first_published")
        source_name_map = {
            "open_meteo": "Open-Meteo Kigali / Meteo Rwanda",
            "nisr_cpi": "NISR Consumer Price Index (Urban YoY)",
            "bnr_fx": "BNR Official Exchange Rate (Average USD/RWF)",
            "bnr_cbr": "National Bank of Rwanda (MPC Policy Rate)",
            "rse": "Rwanda Stock Exchange (rse.rw)",
            "worldbank": "World Bank Open Data (Rwanda)",
            "culture_feed": "Culture & Entertainment Feed (Charts, Reviews, Awards & Festivals)",
        }
        source_label = source_name_map.get(str(obs["source"]), str(obs["source"]))
        unit_label = f" {obs['unit']}" if obs["unit"] else ""
        comp_words = {
            ">=": "at least",
            ">": "above",
            "<=": "at most",
            "<": "below",
            "==": "exactly",
        }
        comp_word = comp_words[body.comparison]
        now = time.time()
        target_status = body.initial_status
        if settings.mode != "play" and target_status != "draft":
            target_status = "draft"

        if body.closes_at is not None:
            closes_at = float(body.closes_at)
        elif target_status == "closed":
            closes_at = now - 60
        else:
            closes_at = now + 7 * 86400
        open_at = min(now - 3600, closes_at - 3600) if target_status == "closed" else now

        series_human = (
            "Kigali total rainfall" if series_code == "RWA.WEATHER.KIGALI.RAIN.MM"
            else "Kigali max temperature" if series_code == "RWA.WEATHER.KIGALI.TMAX.C"
            else "Rwanda Urban CPI YoY inflation" if series_code == "RWA.CPI.URBAN.YOY"
            else "Rwanda Urban CPI MoM inflation" if series_code == "RWA.CPI.URBAN.MOM"
            else "BNR average USD/RWF rate" if series_code == "RWA.FX.USD.RWF.AVG"
            else "BNR Central Bank Rate (CBR)" if series_code == "RWA.MACRO.BNR.CBR"
            else "Rwanda annual inflation (World Bank)" if series_code == "RWA.WB.CPI.YOY"
            else "Weekly streaming movie views" if series_code == "GLOBAL.CULTURE.MOVIE_CHARTS"
            else "Film Tomatometer critic score" if series_code == "GLOBAL.CULTURE.ROTTEN_TOMATOES"
            else "Artist highest daily YouTube views" if series_code == "GLOBAL.CULTURE.MUSIC_VIEWS"
            else "Kigali Arts & Film Festival attendance" if series_code == "RWA.CULTURE.FESTIVAL"
            else "Global TV series weekly hours watched" if series_code == "GLOBAL.CULTURE.TELEVISION"
            else "Video game launch milestone" if series_code == "GLOBAL.CULTURE.GAMING"
            else "Major awards winner announcement" if series_code == "GLOBAL.CULTURE.AWARDS"
            else series_code
        )

        created: list[dict[str, Any]] = []
        skipped: list[dict[str, Any]] = []
        event_group_id = body.event_group_id
        req_id = _req_id(request)
        with db.tx(con):
            if body.create_event_group or (len(body.thresholds) > 1 and not event_group_id):
                grp_title = (body.event_group_title or f"{series_human} — {target_period}").strip()
                event_group_id = market_events.ensure_series_event(
                    con,
                    external_ref=f"series:{series_code}:{target_period}",
                    category=body.category,
                    title=grp_title,
                    description=f"Linked to official series {series_code} ({source_label}) for period {target_period}.",
                    source_key=str(obs["source"]),
                    mutually_exclusive=bool(body.mutually_exclusive),
                    starts_at=closes_at,
                    metadata={
                        "series_code": series_code,
                        "period": target_period,
                        "unit": market_events.unit_for_series(series_code, obs["unit"]),
                    },
                    event_kind="indicator",
                )
            elif event_group_id is not None:
                ev = con.execute("SELECT id FROM events WHERE id=?", (event_group_id,)).fetchone()
                if not ev:
                    raise HTTPException(404, "Selected event group not found")

            for thr in body.thresholds:
                thr_val = float(thr)
                dup = con.execute(
                    "SELECT ml.market_id FROM market_links ml "
                    "JOIN markets m ON m.id=ml.market_id "
                    "WHERE ml.entity_type='observation' AND ml.series_code=? AND ml.period=? "
                    "AND ml.comparison=? AND ml.threshold_value=? AND m.status != 'voided' LIMIT 1",
                    (series_code, target_period, body.comparison, thr_val),
                ).fetchone()
                if dup:
                    skipped.append({
                        "threshold_value": thr_val,
                        "existing_market_id": int(dup["market_id"]),
                        "reason": "Duplicate threshold market already exists for this series and period",
                    })
                    continue
                thr_str = f"{thr_val:g}"
                s_labels = market_events.format_threshold_short_labels(
                    body.comparison, thr_val, None, series_code, obs["unit"]
                ) or {"en": f"{thr_str}{unit_label}", "rw": f"{thr_str}{unit_label}", "fr": f"{thr_str}{unit_label}"}
                copy = market_copy.indicator_market_copy(
                    series_human_en=series_human,
                    series_code=series_code,
                    period=target_period,
                    comparison=body.comparison,
                    threshold_value=thr_val,
                    upper_threshold_value=None,
                    unit_suffix=unit_label,
                    source_label=source_label,
                    release_type=release_type,
                    rule_footer_en="First-published official reading governs settlement.",
                    short_labels=s_labels,
                    title_override=body.title_override.strip() if (body.title_override and len(body.thresholds) == 1) else None,
                )
                title = copy["title_en"]
                market_id = int(
                    con.execute(
                        "INSERT INTO markets "
                        "(event_id,category,title,title_rw,title_en,title_fr,rules,rules_rw,rules_en,rules_fr,"
                        "source,closes_at,status,created,open_at,expected_publication_at,latest_determination_at,"
                        "outcome_key,short_label_en,short_label_rw,short_label_fr,"
                        "yes_label_en,yes_label_fr,yes_label_rw,no_label_en,no_label_fr,no_label_rw,"
                        "yes_condition_en,yes_condition_fr,yes_condition_rw,"
                        "no_condition_en,no_condition_fr,no_condition_rw,wording_reviewed,real_money_eligible) "
                        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                        (
                            event_group_id,
                            body.category,
                            copy["title_en"],
                            copy["title_rw"],
                            copy["title_en"],
                            copy["title_fr"],
                            copy["rules_en"],
                            copy["rules_rw"],
                            copy["rules_en"],
                            copy["rules_fr"],
                            source_label,
                            closes_at,
                            target_status,
                            now,
                            open_at,
                            closes_at + 3 * 3600,
                            closes_at + 48 * 3600,
                            "threshold",
                            copy["short_label_en"],
                            copy["short_label_rw"],
                            copy["short_label_fr"],
                            copy["yes_label_en"],
                            copy["yes_label_fr"],
                            copy["yes_label_rw"],
                            copy["no_label_en"],
                            copy["no_label_fr"],
                            copy["no_label_rw"],
                            copy["yes_condition_en"],
                            copy["yes_condition_fr"],
                            copy["yes_condition_rw"],
                            copy["no_condition_en"],
                            copy["no_condition_fr"],
                            copy["no_condition_rw"],
                            0,
                            int(bool(body.real_money_eligible)),
                        ),
                    ).lastrowid
                )
                con.execute(
                    "INSERT INTO market_links "
                    "(market_id,entity_type,series_code,comparison,threshold_value,unit,period,release_type) "
                    "VALUES (?,'observation',?,?,?,?,?,?)",
                    (market_id, series_code, body.comparison, thr_val, market_events.unit_for_series(series_code, obs["unit"]), target_period, release_type),
                )
                lifecycle.audit(
                    con,
                    market_id,
                    "market-created-from-observation",
                    None,
                    target_status,
                    user["id"],
                    {
                        "observation_id": obs_id,
                        "series_code": series_code,
                        "period": target_period,
                        "comparison": body.comparison,
                        "threshold_value": thr_val,
                        "event_group_id": event_group_id,
                    },
                )
                created.append({
                    "id": market_id,
                    "title": title,
                    "short_label": s_labels["en"],
                    "status": target_status,
                    "threshold_value": thr_val,
                    "event_group_id": event_group_id,
                })

            _write_audit(
                con,
                user["id"],
                "observation-markets-created",
                "observation",
                obs_id,
                {
                    "series_code": series_code,
                    "period": target_period,
                    "event_group_id": event_group_id,
                    "created_market_ids": [c["id"] for c in created],
                    "initial_status": target_status,
                },
                reason=f"Created {len(created)} market(s) linked to {series_code} {target_period}",
                request_id=req_id,
            )

        return {
            "observation_id": obs_id,
            "series_code": series_code,
            "period": target_period,
            "event_group_id": event_group_id,
            "created": created,
            "skipped": skipped,
        }

    # ------------------------------------------------------------------
    # Flexible Weather & Economic Scheduling Endpoints
    # ------------------------------------------------------------------
    def _build_contract_specs(
        *,
        structure: str,
        comparison: str,
        thresholds: list[float] | None,
        bucket_edges: list[float] | None,
        baseline_rate: float | None,
        default_thresholds: list[float],
        default_bucket_edges: list[float],
    ) -> list[dict[str, Any]]:
        if structure == "buckets":
            raw_edges = bucket_edges if bucket_edges and len(bucket_edges) >= 1 else default_bucket_edges
            edges = sorted({float(x) for x in raw_edges})
            if len(edges) != len(raw_edges):
                raise HTTPException(400, "Bucket boundaries must be distinct ascending numbers")
            specs: list[dict[str, Any]] = [
                {"comparison": "<", "threshold_value": edges[0], "upper_threshold_value": None, "outcome_key": "bucket"}
            ]
            for i in range(len(edges) - 1):
                specs.append(
                    {
                        "comparison": "between_co",
                        "threshold_value": edges[i],
                        "upper_threshold_value": edges[i + 1],
                        "outcome_key": "bucket",
                    }
                )
            specs.append(
                {"comparison": ">=", "threshold_value": edges[-1], "upper_threshold_value": None, "outcome_key": "bucket"}
            )
            return specs
        if structure == "mpc_decision":
            if baseline_rate is None:
                raise HTTPException(400, "Provide baseline_rate (%) to generate MPC Cut / Hold / Hike outcomes")
            base_val = round(float(baseline_rate), 4)
            return [
                {"comparison": "<", "threshold_value": base_val, "upper_threshold_value": None, "outcome_key": "cut", "mpc_label": "Cut"},
                {"comparison": "==", "threshold_value": base_val, "upper_threshold_value": None, "outcome_key": "hold", "mpc_label": "Hold"},
                {"comparison": ">", "threshold_value": base_val, "upper_threshold_value": None, "outcome_key": "hike", "mpc_label": "Hike"},
            ]
        vals = thresholds if thresholds and len(thresholds) >= 1 else default_thresholds
        return [
            {"comparison": comparison, "threshold_value": float(v), "upper_threshold_value": None, "outcome_key": "threshold"}
            for v in vals
        ]

    def _persist_scheduled_indicator_markets(
        con,
        *,
        user_id: int,
        req_id: str | None,
        external_ref: str,
        category: str,
        series_code: str,
        period: str,
        unit: str,
        source_key: str,
        source_label: str,
        release_type: str,
        series_human: str,
        group_title: str,
        group_description: str,
        event_group_id: int | None,
        mutually_exclusive: bool,
        event_metadata: dict[str, Any],
        open_at: float,
        closes_at: float,
        expected_publication_at: float,
        latest_determination_at: float,
        initial_status: str,
        real_money_eligible: bool,
        title_override: str | None,
        rule_footer: str,
        specs: list[dict[str, Any]],
        audit_action: str,
    ) -> dict[str, Any]:
        target_status = initial_status
        if settings.mode != "play" and target_status != "draft":
            target_status = "draft"

        comp_words = {
            ">=": "at least",
            ">": "above",
            "<=": "at most",
            "<": "below",
            "==": "exactly",
        }
        now = time.time()
        created: list[dict[str, Any]] = []
        skipped: list[dict[str, Any]] = []
        resolved_event_id = event_group_id

        with db.tx(con):
            if resolved_event_id is not None:
                ev = con.execute("SELECT id FROM events WHERE id=?", (resolved_event_id,)).fetchone()
                if not ev:
                    raise HTTPException(404, "Selected event group not found")
            elif len(specs) > 1 or True:
                resolved_event_id = market_events.ensure_series_event(
                    con,
                    external_ref=external_ref,
                    category=category,
                    title=group_title,
                    description=group_description,
                    source_key=source_key,
                    mutually_exclusive=mutually_exclusive,
                    starts_at=closes_at,
                    metadata=event_metadata,
                    event_kind="indicator",
                )

            for spec in specs:
                comp = spec["comparison"]
                thr_val = float(spec["threshold_value"])
                upper_val = float(spec["upper_threshold_value"]) if spec.get("upper_threshold_value") is not None else None
                dup = con.execute(
                    "SELECT ml.market_id, m.event_id FROM market_links ml "
                    "JOIN markets m ON m.id=ml.market_id "
                    "WHERE ml.entity_type='observation' AND ml.series_code=? AND ml.period=? "
                    "AND ml.comparison=? AND ml.threshold_value=? "
                    "AND COALESCE(ml.upper_threshold_value, -999999)=COALESCE(?, -999999) "
                    "AND m.status != 'voided' LIMIT 1",
                    (series_code, period, comp, thr_val, upper_val),
                ).fetchone()
                if dup:
                    skipped.append(
                        {
                            "comparison": comp,
                            "threshold_value": thr_val,
                            "upper_threshold_value": upper_val,
                            "existing_market_id": int(dup["market_id"]),
                            "existing_event_id": int(dup["event_id"]) if dup["event_id"] is not None else None,
                            "reason": "Duplicate contract already exists for this series, period, and threshold",
                        }
                    )
                    continue

                unit_suffix = unit if unit in ("%", "°C") else (f" {unit}" if unit else "")
                s_labels = market_events.format_threshold_short_labels(
                    comp, thr_val, upper_val, series_code, unit
                ) or {"en": f"{thr_val:g}{unit_suffix}", "rw": f"{thr_val:g}{unit_suffix}", "fr": f"{thr_val:g}{unit_suffix}"}

                copy = market_copy.indicator_market_copy(
                    series_human_en=series_human,
                    series_code=series_code,
                    period=period,
                    comparison=comp,
                    threshold_value=thr_val,
                    upper_threshold_value=upper_val,
                    unit_suffix=unit_suffix,
                    source_label=source_label,
                    release_type=release_type,
                    rule_footer_en=rule_footer,
                    short_labels=s_labels,
                    title_override=title_override.strip() if (title_override and len(specs) == 1) else None,
                    mpc_label=spec.get("mpc_label"),
                )
                title = copy["title_en"]
                s_labels = {
                    "en": copy["short_label_en"],
                    "fr": copy["short_label_fr"],
                    "rw": copy["short_label_rw"],
                }
                okey = str(spec.get("outcome_key") or "threshold")
                market_id = int(
                    con.execute(
                        "INSERT INTO markets "
                        "(event_id,category,title,title_rw,title_en,title_fr,rules,rules_rw,rules_en,rules_fr,"
                        "source,closes_at,status,created,open_at,expected_publication_at,latest_determination_at,"
                        "outcome_key,short_label_en,short_label_rw,short_label_fr,"
                        "yes_label_en,yes_label_fr,yes_label_rw,no_label_en,no_label_fr,no_label_rw,"
                        "yes_condition_en,yes_condition_fr,yes_condition_rw,"
                        "no_condition_en,no_condition_fr,no_condition_rw,wording_reviewed,metadata_json,real_money_eligible) "
                        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                        (
                            resolved_event_id,
                            category,
                            copy["title_en"],
                            copy["title_rw"],
                            copy["title_en"],
                            copy["title_fr"],
                            copy["rules_en"],
                            copy["rules_rw"],
                            copy["rules_en"],
                            copy["rules_fr"],
                            source_label,
                            closes_at,
                            target_status,
                            now,
                            open_at,
                            expected_publication_at,
                            latest_determination_at,
                            okey,
                            copy["short_label_en"],
                            copy["short_label_rw"],
                            copy["short_label_fr"],
                            copy["yes_label_en"],
                            copy["yes_label_fr"],
                            copy["yes_label_rw"],
                            copy["no_label_en"],
                            copy["no_label_fr"],
                            copy["no_label_rw"],
                            copy["yes_condition_en"],
                            copy["yes_condition_fr"],
                            copy["yes_condition_rw"],
                            copy["no_condition_en"],
                            copy["no_condition_fr"],
                            copy["no_condition_rw"],
                            0,
                            json.dumps(event_metadata, separators=(",", ":")),
                            int(bool(real_money_eligible)),
                        ),
                    ).lastrowid
                )
                con.execute(
                    "INSERT INTO market_links "
                    "(market_id,entity_type,series_code,comparison,threshold_value,upper_threshold_value,unit,period,release_type) "
                    "VALUES (?,'observation',?,?,?,?,?,?,?)",
                    (market_id, series_code, comp, thr_val, upper_val, unit, period, release_type),
                )
                lifecycle.audit(
                    con,
                    market_id,
                    audit_action,
                    None,
                    target_status,
                    user_id,
                    {
                        "series_code": series_code,
                        "period": period,
                        "comparison": comp,
                        "threshold_value": thr_val,
                        "upper_threshold_value": upper_val,
                        "event_group_id": resolved_event_id,
                    },
                )
                created.append(
                    {
                        "id": market_id,
                        "title": title,
                        "short_label": s_labels["en"],
                        "outcome_key": okey,
                        "status": target_status,
                        "comparison": comp,
                        "threshold_value": thr_val,
                        "upper_threshold_value": upper_val,
                        "event_group_id": resolved_event_id,
                    }
                )

            _write_audit(
                con,
                user_id,
                audit_action,
                "event",
                resolved_event_id,
                {
                    "series_code": series_code,
                    "period": period,
                    "created_market_ids": [c["id"] for c in created],
                    "skipped_count": len(skipped),
                    "initial_status": target_status,
                },
                reason=f"Scheduled {len(created)} market(s) for {series_code} ({period})",
                request_id=req_id,
            )

        return {
            "series_code": series_code,
            "period": period,
            "event_group_id": resolved_event_id,
            "initial_status": target_status,
            "created": created,
            "skipped": skipped,
        }

    @app.get("/api/admin/v2/weather/capabilities")
    def control_weather_capabilities(
        station_key: str = Query(default="kigali"),
        variable_key: str = Query(default="rain"),
        preset: str = Query(default="next_7_days"),
        date: str | None = Query(default=None),
        month: str | None = Query(default=None),
        start_date: str | None = Query(default=None),
        end_date: str | None = Query(default=None),
        preview_forecast: bool = Query(default=False),
        user=Depends(admin_roles("read_only")),
        con=Depends(conn),
    ):
        try:
            st_key = open_meteo.normalize_station_key(station_key)
            var_key = open_meteo.normalize_variable_key(variable_key)
            win = open_meteo.resolve_date_window(
                preset,
                date_str=date,
                month_str=month,
                start_date=start_date,
                end_date=end_date,
            )
        except open_meteo.WeatherSourceError as exc:
            raise HTTPException(400, str(exc)) from exc

        series_code = open_meteo.series_code_for_weather(st_key, var_key)
        station = open_meteo.WEATHER_STATIONS[st_key]
        variable = open_meteo.WEATHER_VARIABLES[var_key]

        latest_obs_row = con.execute(
            "SELECT id, period, value, unit, COALESCE(published, retrieved_at, updated) AS observed_at, source_url "
            "FROM observations WHERE series_code=? ORDER BY id DESC LIMIT 1",
            (series_code,),
        ).fetchone()
        latest_observation = dict(latest_obs_row) if latest_obs_row else None

        forecast_preview: dict[str, Any] = {
            "requested": bool(preview_forecast),
            "available": False,
            "reason": win["note"],
            "data": None,
        }
        if preview_forecast:
            if win["window_kind"] == "scheduled_outlook":
                forecast_preview["reason"] = win["note"]
            else:
                try:
                    use_archive = win["window_kind"] == "historical_observation"
                    url = open_meteo.build_open_meteo_url(
                        st_key,
                        start_date=win["start_date"],
                        end_date=win["end_date"],
                        use_archive=use_archive,
                    )
                    resp = connectors.fetch_safe(url, headers={"User-Agent": open_meteo.USER_AGENT}, timeout=12.0)
                    status_code = int(getattr(resp, "status_code", 200) or 200)
                    if status_code >= 400:
                        forecast_preview["reason"] = f"Open-Meteo returned HTTP {status_code}"
                    else:
                        raw = getattr(resp, "content", None) or str(getattr(resp, "text", "")).encode("utf-8")
                        parsed = open_meteo.parse_open_meteo_json(raw)
                        metric_val = parsed.get(variable["parsed_field"])
                        forecast_preview = {
                            "requested": True,
                            "available": True,
                            "api_mode": win["api_mode"],
                            "url": url,
                            "aggregate_value": metric_val,
                            "unit": variable["unit"],
                            "parsed": parsed,
                            "reason": win["note"],
                        }
                except Exception as exc:
                    forecast_preview["reason"] = f"Forecast preview unavailable: {exc}"

        return {
            "today_kigali": open_meteo.today_kigali().isoformat(),
            "forecast_horizon_days": open_meteo.FORECAST_HORIZON_DAYS,
            "max_schedule_horizon_days": open_meteo.MAX_SCHEDULE_HORIZON_DAYS,
            "series_code": series_code,
            "station": station,
            "variable": variable,
            "stations": list(open_meteo.WEATHER_STATIONS.values()),
            "variables": list(open_meteo.WEATHER_VARIABLES.values()),
            "presets": [
                {"key": "today", "label": "Today"},
                {"key": "tomorrow", "label": "Tomorrow"},
                {"key": "date", "label": "Specific date"},
                {"key": "next_7_days", "label": "Next 7 days"},
                {"key": "month", "label": "Calendar month"},
                {"key": "range", "label": "Custom range"},
            ],
            "resolved_window": win,
            "latest_observation": latest_observation,
            "forecast_preview": forecast_preview,
        }

    @app.post("/api/admin/v2/weather/schedule")
    def control_schedule_weather_markets(
        body: ScheduleWeatherMarketsRequest,
        request: Request,
        user=Depends(admin_roles("market_creator")),
        con=Depends(conn),
    ):
        try:
            st_key = open_meteo.normalize_station_key(body.station_key)
            var_key = open_meteo.normalize_variable_key(body.variable_key)
            win = open_meteo.resolve_date_window(
                body.preset,
                date_str=body.date,
                month_str=body.month,
                start_date=body.start_date,
                end_date=body.end_date,
            )
        except open_meteo.WeatherSourceError as exc:
            raise HTTPException(400, str(exc)) from exc

        if win["window_kind"] == "historical_observation" and body.initial_status == "open":
            raise HTTPException(400, "Historical weather windows cannot be opened for live trading; use draft or closed.")

        station = open_meteo.WEATHER_STATIONS[st_key]
        variable = open_meteo.WEATHER_VARIABLES[var_key]
        series_code = open_meteo.series_code_for_weather(st_key, var_key)
        period = win["period"]

        exp_pub = float(body.expected_publication_at) if body.expected_publication_at is not None else float(win["expected_publication_at"])
        closes_at = float(body.closes_at) if body.closes_at is not None else float(win["closes_at"])
        open_at = float(body.open_at) if body.open_at is not None else min(time.time(), closes_at - 60.0)
        if open_at >= closes_at:
            raise HTTPException(400, "Market open_at must be strictly earlier than closes_at")
        if closes_at > exp_pub:
            raise HTTPException(400, "Market closes_at cannot be after expected_publication_at")
        latest_det = exp_pub + 48 * 3600.0

        specs = _build_contract_specs(
            structure=body.structure,
            comparison=body.comparison,
            thresholds=body.thresholds,
            bucket_edges=body.bucket_edges,
            baseline_rate=None,
            default_thresholds=variable["default_thresholds"],
            default_bucket_edges=variable["default_thresholds"][:2],
        )
        mutually_excl = (body.structure == "buckets") if body.mutually_exclusive is None else bool(body.mutually_exclusive)
        series_human = f"{station['short_name']} {variable['label_en'].lower()}"
        group_title = (body.event_group_title or f"{station['short_name']} {variable['label_en']} — {period}").strip()
        group_desc = (
            f"Station {station['name']} ({station['latitude']}, {station['longitude']}) · "
            f"Open-Meteo {variable['aggregation']}({variable['api_field']}) · {win['start_date']} to {win['end_date']} (Africa/Kigali)."
        )
        rule_footer = (
            f"Verified for {station['name']} ({station['latitude']}, {station['longitude']}) in Africa/Kigali timezone "
            f"using {variable['aggregation']}({variable['api_field']}) across {win['start_date']}..{win['end_date']} "
            f"via Open-Meteo Archive / Meteo Rwanda."
        )
        metadata = {
            "station_key": st_key,
            "station_name": station["name"],
            "latitude": station["latitude"],
            "longitude": station["longitude"],
            "variable_key": var_key,
            "api_field": variable["api_field"],
            "aggregation": variable["aggregation"],
            "series_code": series_code,
            "period": period,
            "start_date": win["start_date"],
            "end_date": win["end_date"],
            "window_kind": win["window_kind"],
            "data_horizon": win["data_horizon"],
            "forecast_available": win["forecast_available"],
        }

        res = _persist_scheduled_indicator_markets(
            con,
            user_id=user["id"],
            req_id=_req_id(request),
            external_ref=f"weather:{series_code}:{period}",
            category=body.category,
            series_code=series_code,
            period=period,
            unit=variable["unit"],
            source_key="open_meteo",
            source_label="Open-Meteo Rwanda / Meteo Rwanda",
            release_type="post_window_archive",
            series_human=series_human,
            group_title=group_title,
            group_description=group_desc,
            event_group_id=body.event_group_id,
            mutually_exclusive=mutually_excl,
            event_metadata=metadata,
            open_at=open_at,
            closes_at=closes_at,
            expected_publication_at=exp_pub,
            latest_determination_at=latest_det,
            initial_status=body.initial_status,
            real_money_eligible=body.real_money_eligible,
            title_override=body.title_override,
            rule_footer=rule_footer,
            specs=specs,
            audit_action="weather-markets-scheduled",
        )
        return {**res, "resolved_window": win, "station": station, "variable": variable}

    @app.get("/api/admin/v2/economics/capabilities")
    def control_economics_capabilities(
        indicator_key: str = Query(default="nisr_cpi_yoy"),
        period: str | None = Query(default=None),
        user=Depends(admin_roles("read_only")),
        con=Depends(conn),
    ):
        resolved = _resolve_economic_schedule(indicator_key, period=period)
        indicators_out: list[dict[str, Any]] = []
        for k, spec in ECONOMIC_INDICATORS.items():
            obs_row = con.execute(
                "SELECT id, period, value, unit, COALESCE(published, retrieved_at, updated) AS observed_at, source_url "
                "FROM observations WHERE series_code=? ORDER BY id DESC LIMIT 1",
                (spec["series_code"],),
            ).fetchone()
            indicators_out.append(
                {
                    **spec,
                    "latest_observation": dict(obs_row) if obs_row else None,
                }
            )
        selected = next((x for x in indicators_out if x["key"] == indicator_key), indicators_out[0])
        return {
            "today_kigali": open_meteo.today_kigali().isoformat(),
            "selected_indicator": selected,
            "indicators": indicators_out,
            "resolved_schedule": {
                "period": resolved["period"],
                "open_at": resolved["open_at"],
                "closes_at": resolved["closes_at"],
                "expected_publication_at": resolved["expected_publication_at"],
                "latest_determination_at": resolved["latest_determination_at"],
            },
        }

    @app.post("/api/admin/v2/economics/schedule")
    def control_schedule_economic_markets(
        body: ScheduleEconomicMarketsRequest,
        request: Request,
        user=Depends(admin_roles("market_creator")),
        con=Depends(conn),
    ):
        resolved = _resolve_economic_schedule(
            body.indicator_key,
            period=body.period,
            closes_at=body.closes_at,
            expected_publication_at=body.expected_publication_at,
            open_at=body.open_at,
        )
        spec = resolved["indicator"]
        if body.structure == "mpc_decision" and not spec.get("supports_mpc"):
            raise HTTPException(400, f"Indicator '{body.indicator_key}' does not support MPC Cut/Hold/Hike decisions")

        baseline_rate = body.baseline_rate
        if body.structure == "mpc_decision" and baseline_rate is None:
            latest_obs = con.execute(
                "SELECT value FROM observations WHERE series_code=? ORDER BY id DESC LIMIT 1",
                (spec["series_code"],),
            ).fetchone()
            if latest_obs and latest_obs["value"] is not None:
                try:
                    baseline_rate = float(str(latest_obs["value"]).strip().rstrip("%"))
                except ValueError:
                    baseline_rate = None

        specs = _build_contract_specs(
            structure=body.structure,
            comparison=body.comparison,
            thresholds=body.thresholds,
            bucket_edges=body.bucket_edges,
            baseline_rate=baseline_rate,
            default_thresholds=spec["default_thresholds"],
            default_bucket_edges=spec["default_bucket_edges"],
        )
        mutually_excl = (
            body.structure in ("buckets", "mpc_decision")
            if body.mutually_exclusive is None
            else bool(body.mutually_exclusive)
        )
        period = resolved["period"]
        target_cat = (body.category or spec["category"]).strip()
        group_title = (body.event_group_title or f"{spec['label_en']} — {period}").strip()
        group_desc = f"{spec['attribution']}. Reporting period {period}. Closes prior to expected official release."
        rule_footer = f"First-published official release governs settlement ({spec['attribution']})."
        metadata = {
            "indicator_key": spec["key"],
            "series_code": spec["series_code"],
            "period": period,
            "cadence": spec["cadence"],
            "expected_publication_at": resolved["expected_publication_at"],
            "closes_at": resolved["closes_at"],
        }

        res = _persist_scheduled_indicator_markets(
            con,
            user_id=user["id"],
            req_id=_req_id(request),
            external_ref=f"econ:{spec['series_code']}:{period}",
            category=target_cat,
            series_code=spec["series_code"],
            period=period,
            unit=spec["unit"],
            source_key=spec["source_key"],
            source_label=spec["source_label"],
            release_type=spec["release_type"],
            series_human=spec["label_en"],
            group_title=group_title,
            group_description=group_desc,
            event_group_id=body.event_group_id,
            mutually_exclusive=mutually_excl,
            event_metadata=metadata,
            open_at=resolved["open_at"],
            closes_at=resolved["closes_at"],
            expected_publication_at=resolved["expected_publication_at"],
            latest_determination_at=resolved["latest_determination_at"],
            initial_status=body.initial_status,
            real_money_eligible=body.real_money_eligible,
            title_override=body.title_override,
            rule_footer=rule_footer,
            specs=specs,
            audit_action="economic-markets-scheduled",
        )
        return {
            **res,
            "indicator": spec,
            "open_at": resolved["open_at"],
            "closes_at": resolved["closes_at"],
            "expected_publication_at": resolved["expected_publication_at"],
            "latest_determination_at": resolved["latest_determination_at"],
        }

    @app.post("/api/admin/v2/events/create-with-markets")
    def control_create_event_with_markets(
        body: CreateMultiOutcomeEventRequest,
        request: Request,
        user=Depends(admin_roles("market_creator")),
        con=Depends(conn),
    ):
        now = time.time()
        if body.category not in seed.CATEGORIES:
            raise HTTPException(400, f"Unknown category '{body.category}'")
        if body.closes_at <= now or body.closes_at <= body.open_at:
            raise HTTPException(400, "closes_at must be in the future and strictly after open_at")
        if body.expected_publication_at is not None and body.expected_publication_at < body.closes_at:
            raise HTTPException(400, "expected_publication_at cannot be earlier than closes_at")
        if body.latest_determination_at is not None and body.latest_determination_at < body.closes_at:
            raise HTTPException(400, "latest_determination_at cannot be earlier than closes_at")
        if body.event_id is None:
            if len(body.event_title_en.strip()) < 5:
                raise HTTPException(400, "Provide an Event Title (minimum 5 characters)")
            if len(body.outcomes) < 2:
                raise HTTPException(400, "Multi-outcome events require at least 2 outcome contracts")

        target_status = "open" if (body.initial_status == "open" and settings.mode == "play") else "draft"
        req_id = _req_id(request)
        created_markets: list[dict[str, Any]] = []

        idem_key = (body.idempotency_key or "").strip()
        idem_ref = f"idem:{idem_key}" if idem_key else None

        with db.tx(con):
            event_id = body.event_id
            if event_id is not None:
                ev = con.execute("SELECT id, category FROM events WHERE id=?", (event_id,)).fetchone()
                if not ev:
                    raise HTTPException(404, "Selected event group not found")
                if ev["category"] != body.category:
                    raise HTTPException(400, "Market category must match the selected event group category")
                if con.execute(
                    "SELECT 1 FROM markets WHERE event_id=? AND status IN ('settled','voided') LIMIT 1",
                    (event_id,),
                ).fetchone():
                    raise HTTPException(400, "Cannot add contracts to a settled event group")
                for outcome in body.outcomes:
                    t_chk = outcome.title_en.strip().lower()
                    sl_chk = outcome.short_label_en.strip().lower()
                    dup_child = con.execute(
                        "SELECT id, title FROM markets WHERE event_id=? AND status != 'voided' "
                        "AND (LOWER(TRIM(COALESCE(title_en, title)))=? OR LOWER(TRIM(COALESCE(short_label_en,'')))=?) LIMIT 1",
                        (event_id, t_chk, sl_chk),
                    ).fetchone()
                    if dup_child:
                        raise HTTPException(
                            409,
                            f"Duplicate outcome already exists in Event #{event_id} (Market #{dup_child['id']}: {dup_child['title']}).",
                        )
            else:
                if idem_ref:
                    idem_hit = con.execute(
                        "SELECT id, title FROM events WHERE external_ref=? LIMIT 1",
                        (idem_ref,),
                    ).fetchone()
                    if idem_hit:
                        raise HTTPException(
                            409,
                            f"This submission was already created as Event #{idem_hit['id']} ({idem_hit['title']}). Start a new draft before submitting again.",
                        )
                ev_en = body.event_title_en.strip()
                dup_ev = con.execute(
                    "SELECT e.id, e.title FROM events e "
                    "WHERE e.category=? AND LOWER(TRIM(COALESCE(e.title_en, e.title)))=? "
                    "AND ABS(COALESCE(e.starts_at, 0) - ?) < 86400 "
                    "AND EXISTS (SELECT 1 FROM markets m WHERE m.event_id=e.id AND m.status != 'voided') "
                    "LIMIT 1",
                    (body.category, ev_en.lower(), body.closes_at),
                ).fetchone()
                if dup_ev:
                    raise HTTPException(
                        409,
                        f"A matching event already exists (Event #{dup_ev['id']}: {dup_ev['title']}). Open it or attach outcomes to it instead of creating a duplicate.",
                    )
                ev_rw = body.event_title_rw.strip() or ev_en
                ev_fr = body.event_title_fr.strip() or ev_en
                desc_en = body.event_description_en.strip()
                desc_rw = body.event_description_rw.strip() or desc_en
                desc_fr = body.event_description_fr.strip() or desc_en
                event_id = int(
                    con.execute(
                        "INSERT INTO events (category,title,title_rw,title_en,title_fr,"
                        "description,description_rw,description_en,description_fr,"
                        "mutually_exclusive,event_kind,source_key,external_ref,starts_at,created) "
                        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                        (
                            body.category,
                            ev_en,
                            ev_rw,
                            ev_en,
                            ev_fr,
                            desc_en,
                            desc_rw,
                            desc_en,
                            desc_fr,
                            int(bool(body.mutually_exclusive)),
                            "multi",
                            "manual",
                            idem_ref,
                            body.closes_at,
                            now,
                        ),
                    ).lastrowid
                )
                for content_type in ("title", "description"):
                    for loc in db.LOCALES:
                        con.execute(
                            "INSERT INTO translation_reviews (locale,content_key,reviewed,updated) VALUES (?,?,?,?)",
                            (loc, f"event.{event_id}.{content_type}", int(loc == "en"), now),
                        )

            for idx, outcome in enumerate(body.outcomes):
                t_en = outcome.title_en.strip()
                t_rw = outcome.title_rw.strip() or t_en
                t_fr = outcome.title_fr.strip() or t_en
                r_en = outcome.rules_en.strip()
                r_rw = outcome.rules_rw.strip() or r_en
                r_fr = outcome.rules_fr.strip() or r_en
                sl_en = outcome.short_label_en.strip()
                sl_rw = outcome.short_label_rw.strip() or sl_en
                sl_fr = outcome.short_label_fr.strip() or sl_en
                okey = (outcome.outcome_key or f"outcome_{idx + 1}").strip().lower().replace(" ", "_")

                market_id = int(
                    seed.insert(
                        con,
                        body.category,
                        t_en,
                        r_en,
                        body.source.strip(),
                        body.closes_at,
                        event_id,
                        status=target_status,
                        open_at=body.open_at,
                        expected_publication_at=body.expected_publication_at,
                        latest_determination_at=body.latest_determination_at,
                        delay_policy=body.delay_policy.strip(),
                        revision_policy=body.revision_policy.strip(),
                        cancellation_policy=body.cancellation_policy.strip(),
                        title_translations={"rw": t_rw, "en": t_en, "fr": t_fr},
                        rule_translations={"rw": r_rw, "en": r_en, "fr": r_fr},
                        short_label_translations={"rw": sl_rw, "en": sl_en, "fr": sl_fr},
                        outcome_key=okey,
                        wording_reviewed=0,
                        real_money_eligible=int(bool(body.real_money_eligible)),
                    )
                )
                lifecycle.audit(
                    con,
                    market_id,
                    "market-created-in-event",
                    None,
                    target_status,
                    user["id"],
                    {"event_id": event_id, "outcome_key": okey, "short_label": sl_en},
                )
                created_markets.append(
                    {
                        "id": market_id,
                        "title": t_en,
                        "short_label": sl_en,
                        "outcome_key": okey,
                        "status": target_status,
                    }
                )

            _write_audit(
                con,
                user["id"],
                "event-with-markets-created",
                "event",
                event_id,
                {
                    "category": body.category,
                    "created_market_ids": [m["id"] for m in created_markets],
                    "initial_status": target_status,
                },
                reason=f"Created {len(created_markets)} outcome contract(s) under event #{event_id}",
                request_id=req_id,
            )

        return {
            "event_id": event_id,
            "category": body.category,
            "initial_status": target_status,
            "created": created_markets,
        }

    from . import trading_ops

    def _ensure_maker_user_local(con):
        row = con.execute("SELECT id FROM users WHERE is_bot=1 LIMIT 1").fetchone()
        if row:
            return row["id"]
        import secrets
        from . import branding
        phone = f"+250799{secrets.randbelow(1_000_000):06d}"
        return con.execute(
            "INSERT INTO users (phone, name, pw_hash, deposit_limit, created, is_bot) "
            "VALUES (?,?,?,?,?,1)",
            (phone, f"{branding.BRAND['name']} Liquidity Bot", secrets.token_urlsafe(32), 0, time.time()),
        ).lastrowid

    trading_ops.register_trading_ops_routes(
        app,
        conn=conn,
        settings=settings,
        admin_roles=admin_roles,
        write_audit=_write_audit,
        ensure_maker_user=_ensure_maker_user_local,
    )

    from . import discovery_ops

    discovery_ops.register_discovery_ops_routes(
        app,
        conn=conn,
        settings=settings,
        admin_roles=admin_roles,
        write_audit=_write_audit,
    )
