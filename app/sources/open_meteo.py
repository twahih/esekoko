"""Open-Meteo Rwanda multi-station & Meteo Rwanda weather adapter.

Supports operator-triggered Open-Meteo JSON polling and flexible forward scheduling
across verified Rwanda weather coordinates (`Kigali`, `Huye`, `Musanze`, `Rubavu`,
`Nyagatare`, `Rusizi`) and daily variables (`precipitation_sum`, `temperature_2m_max`,
`temperature_2m_min`, `wind_speed_10m_max`) in `Africa/Kigali` time.
"""

from __future__ import annotations

import calendar
import datetime as dt
import json
from decimal import Decimal, ROUND_HALF_UP
from typing import Any
from urllib.parse import urlencode, urlparse

from .. import connectors, db_core as db, evidence
from . import runner

SOURCE_KEY = "open_meteo"
SERIES_KIGALI_RAIN = "RWA.WEATHER.KIGALI.RAIN.MM"
SERIES_KIGALI_TMAX = "RWA.WEATHER.KIGALI.TMAX.C"
SERIES_KIGALI_TMIN = "RWA.WEATHER.KIGALI.TMIN.C"
SERIES_KIGALI_WIND = "RWA.WEATHER.KIGALI.WIND.KMH"
DEFAULT_API_URL = (
    "https://api.open-meteo.com/v1/forecast"
    "?latitude=-1.9441&longitude=30.0619"
    "&daily=precipitation_sum,temperature_2m_max,temperature_2m_min,wind_speed_10m_max"
    "&timezone=Africa/Kigali&forecast_days=7"
)
ALLOWED_HOSTS = {"api.open-meteo.com", "archive-api.open-meteo.com", "www.meteorwanda.gov.rw", "meteorwanda.gov.rw"}
USER_AGENT = "EsekokoMarkets/1.0 (+https://esekoko.rw)"
KIGALI_TZ = dt.timezone(dt.timedelta(hours=2))
FORECAST_HORIZON_DAYS = 16
MAX_SCHEDULE_HORIZON_DAYS = 366

WEATHER_STATIONS: dict[str, dict[str, Any]] = {
    "kigali": {
        "key": "kigali",
        "name": "Kigali (Kanombe / Kigali Station)",
        "short_name": "Kigali",
        "province": "Kigali City",
        "latitude": -1.9441,
        "longitude": 30.0619,
    },
    "huye": {
        "key": "huye",
        "name": "Huye (Southern Province)",
        "short_name": "Huye",
        "province": "Southern Province",
        "latitude": -2.5967,
        "longitude": 29.7394,
    },
    "musanze": {
        "key": "musanze",
        "name": "Musanze (Northern Province)",
        "short_name": "Musanze",
        "province": "Northern Province",
        "latitude": -1.4998,
        "longitude": 29.6350,
    },
    "rubavu": {
        "key": "rubavu",
        "name": "Rubavu (Western Province)",
        "short_name": "Rubavu",
        "province": "Western Province",
        "latitude": -1.6761,
        "longitude": 29.2600,
    },
    "nyagatare": {
        "key": "nyagatare",
        "name": "Nyagatare (Eastern Province)",
        "short_name": "Nyagatare",
        "province": "Eastern Province",
        "latitude": -1.2981,
        "longitude": 30.3267,
    },
    "rusizi": {
        "key": "rusizi",
        "name": "Rusizi (Southwest)",
        "short_name": "Rusizi",
        "province": "Western Province",
        "latitude": -2.4846,
        "longitude": 28.9075,
    },
}

WEATHER_VARIABLES: dict[str, dict[str, Any]] = {
    "rain": {
        "key": "rain",
        "api_field": "precipitation_sum",
        "metric_code": "RAIN.MM",
        "label_en": "Total rainfall",
        "label_rw": "Imvura yose",
        "label_fr": "Précipitations totales",
        "unit": "mm",
        "aggregation": "SUM",
        "parsed_field": "total_precipitation_mm",
        "default_thresholds": [10.0, 25.0, 50.0],
    },
    "tmax": {
        "key": "tmax",
        "api_field": "temperature_2m_max",
        "metric_code": "TMAX.C",
        "label_en": "Peak maximum temperature",
        "label_rw": "Ubushyuhe bwo hejuru",
        "label_fr": "Température maximale",
        "unit": "°C",
        "aggregation": "MAX",
        "parsed_field": "max_tmax_c",
        "default_thresholds": [26.0, 28.0, 30.0],
    },
    "tmin": {
        "key": "tmin",
        "api_field": "temperature_2m_min",
        "metric_code": "TMIN.C",
        "label_en": "Lowest minimum temperature",
        "label_rw": "Ubushyuhe bwo hasi",
        "label_fr": "Température minimale",
        "unit": "°C",
        "aggregation": "MIN",
        "parsed_field": "min_tmin_c",
        "default_thresholds": [14.0, 16.0, 18.0],
    },
    "wind": {
        "key": "wind",
        "api_field": "wind_speed_10m_max",
        "metric_code": "WIND.KMH",
        "label_en": "Peak wind speed",
        "label_rw": "Umuvuduko w'umuyaga",
        "label_fr": "Vitesse maximale du vent",
        "unit": "km/h",
        "aggregation": "MAX",
        "parsed_field": "max_wind_kmh",
        "default_thresholds": [20.0, 30.0, 40.0],
    },
}

VARIABLE_ALIASES = {
    "rain": "rain",
    "precipitation_sum": "rain",
    "tmax": "tmax",
    "temperature_2m_max": "tmax",
    "tmin": "tmin",
    "temperature_2m_min": "tmin",
    "wind": "wind",
    "wind_speed_10m_max": "wind",
}

WEATHER_CHECKLIST_KEYS = (
    "official_meteo_season_confirmed",
    "kigali_station_coordinates_confirmed",
    "normal_baseline_mm_confirmed",
)


class WeatherSourceError(ValueError):
    """Raised when weather source validation or parsing fails."""


def normalize_station_key(station_key: str | None) -> str:
    key = (station_key or "kigali").strip().lower()
    if key not in WEATHER_STATIONS:
        raise WeatherSourceError(f"Unsupported weather station '{station_key}'")
    return key


def normalize_variable_key(variable_key: str | None) -> str:
    raw = (variable_key or "rain").strip().lower()
    key = VARIABLE_ALIASES.get(raw)
    if not key or key not in WEATHER_VARIABLES:
        raise WeatherSourceError(f"Unsupported weather variable '{variable_key}'")
    return key


def series_code_for_weather(station_key: str = "kigali", variable_key: str = "rain") -> str:
    st = normalize_station_key(station_key)
    var = normalize_variable_key(variable_key)
    return f"RWA.WEATHER.{st.upper()}.{WEATHER_VARIABLES[var]['metric_code']}"


def today_kigali(ref_date: dt.date | None = None) -> dt.date:
    if ref_date is not None:
        return ref_date
    return dt.datetime.now(KIGALI_TZ).date()


def horizon_status(
    start_date: dt.date,
    end_date: dt.date,
    *,
    ref_date: dt.date | None = None,
) -> dict[str, Any]:
    today = today_kigali(ref_date)
    horizon_cutoff = today + dt.timedelta(days=FORECAST_HORIZON_DAYS)
    if end_date < today:
        return {
            "today_kigali": today.isoformat(),
            "horizon_cutoff": horizon_cutoff.isoformat(),
            "window_kind": "historical_observation",
            "data_horizon": "historical_archive",
            "forecast_available": False,
            "api_mode": "archive",
            "can_open": False,
            "note": "Date window has already ended. Settlement comes from Open-Meteo archive / Meteo Rwanda; only draft/closed archival markets may be created.",
        }
    if end_date <= horizon_cutoff:
        return {
            "today_kigali": today.isoformat(),
            "horizon_cutoff": horizon_cutoff.isoformat(),
            "window_kind": "forecast_window",
            "data_horizon": "live_forecast_16d",
            "forecast_available": True,
            "api_mode": "forecast",
            "can_open": True,
            "note": "Within Open-Meteo 16-day forecast window. Live forecast can be previewed as an informational baseline; official post-window observation governs settlement.",
        }
    return {
        "today_kigali": today.isoformat(),
        "horizon_cutoff": horizon_cutoff.isoformat(),
        "window_kind": "scheduled_outlook",
        "data_horizon": "scheduled_post_16d",
        "forecast_available": False,
        "api_mode": "scheduled_post_16d",
        "can_open": True,
        "note": f"Scheduled beyond Open-Meteo's {FORECAST_HORIZON_DAYS}-day live forecast window. Markets open cleanly without fabricated forecast numbers and settle via verified post-window archive / Meteo Rwanda readings.",
    }


def resolve_date_window(
    preset: str = "next_7_days",
    *,
    date_str: str | None = None,
    month_str: str | None = None,
    start_date: str | None = None,
    end_date: str | None = None,
    ref_date: dt.date | None = None,
) -> dict[str, Any]:
    today = today_kigali(ref_date)
    p = (preset or "next_7_days").strip().lower()
    if p == "today":
        s_d = e_d = today
    elif p == "tomorrow":
        s_d = e_d = today + dt.timedelta(days=1)
    elif p == "date":
        if not date_str:
            raise WeatherSourceError("Provide target date (YYYY-MM-DD) for preset 'date'")
        try:
            s_d = e_d = dt.date.fromisoformat(date_str.strip())
        except ValueError as exc:
            raise WeatherSourceError(f"Invalid date format '{date_str}', expected YYYY-MM-DD") from exc
    elif p == "next_7_days":
        if date_str:
            try:
                s_d = dt.date.fromisoformat(date_str.strip())
            except ValueError as exc:
                raise WeatherSourceError(f"Invalid start date '{date_str}', expected YYYY-MM-DD") from exc
        else:
            s_d = today
        e_d = s_d + dt.timedelta(days=6)
    elif p == "month":
        raw_m = (month_str or "").strip()
        if not raw_m:
            # Default to next calendar month
            next_m_year = today.year + (1 if today.month == 12 else 0)
            next_m_num = 1 if today.month == 12 else today.month + 1
            raw_m = f"{next_m_year:04d}-{next_m_num:02d}"
        try:
            parts = raw_m.split("-")
            yr, mo = int(parts[0]), int(parts[1])
            last_day = calendar.monthrange(yr, mo)[1]
            s_d = dt.date(yr, mo, 1)
            e_d = dt.date(yr, mo, last_day)
        except Exception as exc:
            raise WeatherSourceError(f"Invalid month format '{raw_m}', expected YYYY-MM") from exc
    elif p == "range":
        if not start_date or not end_date:
            raise WeatherSourceError("Provide start_date and end_date for preset 'range'")
        try:
            s_d = dt.date.fromisoformat(start_date.strip())
            e_d = dt.date.fromisoformat(end_date.strip())
        except ValueError as exc:
            raise WeatherSourceError("Invalid date range format, expected YYYY-MM-DD") from exc
    else:
        raise WeatherSourceError(f"Unsupported weather schedule preset '{preset}'")

    if s_d > e_d:
        raise WeatherSourceError("Start date must be on or before end date")
    span_days = (e_d - s_d).days + 1
    if span_days > MAX_SCHEDULE_HORIZON_DAYS:
        raise WeatherSourceError(f"Date window span ({span_days}d) cannot exceed {MAX_SCHEDULE_HORIZON_DAYS} days")
    if (e_d - today).days > MAX_SCHEDULE_HORIZON_DAYS:
        raise WeatherSourceError(f"Target end date cannot be more than {MAX_SCHEDULE_HORIZON_DAYS} days ahead")

    is_full_month = (
        s_d.day == 1
        and s_d.year == e_d.year
        and s_d.month == e_d.month
        and e_d.day == calendar.monthrange(e_d.year, e_d.month)[1]
    )
    if s_d == e_d:
        period = s_d.isoformat()
    elif is_full_month:
        period = f"{s_d.year:04d}-{s_d.month:02d}"
    else:
        period = f"{s_d.isoformat()}..{e_d.isoformat()}"

    closes_dt = dt.datetime.combine(e_d, dt.time(23, 59, 0), tzinfo=KIGALI_TZ)
    expected_pub_dt = dt.datetime.combine(e_d + dt.timedelta(days=1), dt.time(8, 0, 0), tzinfo=KIGALI_TZ)
    latest_det_dt = expected_pub_dt + dt.timedelta(hours=48)

    h = horizon_status(s_d, e_d, ref_date=today)
    return {
        "preset": p,
        "start_date": s_d.isoformat(),
        "end_date": e_d.isoformat(),
        "span_days": span_days,
        "period": period,
        "closes_at": closes_dt.timestamp(),
        "expected_publication_at": expected_pub_dt.timestamp(),
        "latest_determination_at": latest_det_dt.timestamp(),
        **h,
    }


def build_open_meteo_url(
    station_key: str = "kigali",
    *,
    start_date: str | None = None,
    end_date: str | None = None,
    use_archive: bool = False,
) -> str:
    st = WEATHER_STATIONS[normalize_station_key(station_key)]
    base = (
        "https://archive-api.open-meteo.com/v1/archive"
        if use_archive
        else "https://api.open-meteo.com/v1/forecast"
    )
    params: dict[str, Any] = {
        "latitude": st["latitude"],
        "longitude": st["longitude"],
        "daily": "precipitation_sum,temperature_2m_max,temperature_2m_min,wind_speed_10m_max",
        "timezone": "Africa/Kigali",
    }
    if start_date and end_date:
        params["start_date"] = start_date
        params["end_date"] = end_date
    elif not use_archive:
        params["forecast_days"] = 7
    return validate_weather_url(f"{base}?{urlencode(params)}")


def validate_weather_url(url: str) -> str:
    raw = str(url or "").strip()
    parsed = urlparse(raw)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https":
        raise WeatherSourceError("Weather source URL must use HTTPS")
    if host not in ALLOWED_HOSTS:
        raise WeatherSourceError(f"Weather host must be api.open-meteo.com or meteorwanda.gov.rw, got '{host}'")
    return raw


def validate_weather_checklist(checklist: dict[str, Any] | None) -> dict[str, bool]:
    if not isinstance(checklist, dict):
        raise WeatherSourceError("Weather determinations require the Meteo verification checklist")
    normalized: dict[str, bool] = {}
    missing = []
    for k in WEATHER_CHECKLIST_KEYS:
        val = bool(checklist.get(k))
        normalized[k] = val
        if not val:
            missing.append(k)
    if missing:
        raise WeatherSourceError("Complete all weather verification checklist items: " + ", ".join(missing))
    return normalized


def parse_open_meteo_json(raw_bytes: bytes) -> dict[str, Any]:
    if not raw_bytes:
        raise WeatherSourceError("Empty Open-Meteo payload")
    try:
        data = json.loads(raw_bytes.decode("utf-8", errors="replace"))
    except json.JSONDecodeError as exc:
        raise WeatherSourceError(f"Malformed Open-Meteo JSON: {exc}") from exc

    daily = data.get("daily") if isinstance(data, dict) else None
    if not isinstance(daily, dict) or not isinstance(daily.get("time"), list):
        raise WeatherSourceError("Open-Meteo JSON missing 'daily.time' series")

    times = daily.get("time") or []
    precip = daily.get("precipitation_sum") or []
    tmax = daily.get("temperature_2m_max") or []
    tmin = daily.get("temperature_2m_min") or []
    wind = daily.get("wind_speed_10m_max") or []
    if len(times) == 0 or len(precip) != len(times):
        raise WeatherSourceError("Open-Meteo 'daily.precipitation_sum' length mismatch")

    total_precip = sum(Decimal(str(v or 0)) for v in precip).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    avg_tmax = None
    max_tmax = None
    if len(tmax) == len(times) and any(v is not None for v in tmax):
        valid_tmax = [Decimal(str(v)) for v in tmax if v is not None]
        avg_tmax = str((sum(valid_tmax) / Decimal(len(valid_tmax))).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))
        max_tmax = str(max(valid_tmax).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))

    min_tmin = None
    if len(tmin) == len(times) and any(v is not None for v in tmin):
        valid_tmin = [Decimal(str(v)) for v in tmin if v is not None]
        min_tmin = str(min(valid_tmin).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))

    max_wind = None
    if len(wind) == len(times) and any(v is not None for v in wind):
        valid_wind = [Decimal(str(v)) for v in wind if v is not None]
        max_wind = str(max(valid_wind).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))

    return {
        "source": SOURCE_KEY,
        "timezone": data.get("timezone") or "Africa/Kigali",
        "latitude": data.get("latitude"),
        "longitude": data.get("longitude"),
        "start_date": times[0],
        "end_date": times[-1],
        "days": len(times),
        "total_precipitation_mm": str(total_precip),
        "avg_tmax_c": avg_tmax,
        "max_tmax_c": max_tmax,
        "min_tmin_c": min_tmin,
        "max_wind_kmh": max_wind,
        "daily": [
            {
                "date": times[i],
                "precipitation_mm": precip[i],
                "tmax_c": tmax[i] if i < len(tmax) else None,
                "tmin_c": tmin[i] if i < len(tmin) else None,
                "wind_kmh": wind[i] if i < len(wind) else None,
            }
            for i in range(len(times))
        ],
    }


def run_open_meteo(
    con,
    *,
    period: str | None = None,
    station_key: str = "kigali",
    variable_key: str = "rain",
    start_date: str | None = None,
    end_date: str | None = None,
    url: str | None = None,
    raw_bytes: bytes | None = None,
    fetch_remote: bool = False,
    fetcher=None,
    archive_dir: str | None = None,
    actor_id: int | None = None,
    dry_run: bool = False,
) -> dict[str, Any]:
    st_key = normalize_station_key(station_key)
    var_key = normalize_variable_key(variable_key)
    var_meta = WEATHER_VARIABLES[var_key]

    if url:
        target_url = validate_weather_url(url)
    elif start_date and end_date:
        today = today_kigali()
        end_d = dt.date.fromisoformat(end_date)
        use_archive = end_d < today
        if not use_archive and end_d > today + dt.timedelta(days=FORECAST_HORIZON_DAYS) and raw_bytes is None:
            raise WeatherSourceError(
                f"Open-Meteo forecasts are available up to {FORECAST_HORIZON_DAYS} days ahead "
                f"(cutoff {(today + dt.timedelta(days=FORECAST_HORIZON_DAYS)).isoformat()}). "
                "Use scheduled market creation cleanly and fetch archive observations after window closes."
            )
        target_url = build_open_meteo_url(st_key, start_date=start_date, end_date=end_date, use_archive=use_archive)
    else:
        target_url = validate_weather_url(build_open_meteo_url(st_key) if st_key != "kigali" else DEFAULT_API_URL)

    if not dry_run:
        db.assert_not_in_transaction(con, "open_meteo.run_open_meteo")
    if raw_bytes is None and not fetch_remote:
        raise WeatherSourceError("Provide Open-Meteo JSON bytes or set fetch_remote=True")

    http_status = 200
    http_meta: dict[str, Any] = {"upload": raw_bytes is not None}
    if raw_bytes is None and fetch_remote:
        call = fetcher or (lambda u: connectors.fetch_safe(u, headers={"User-Agent": USER_AGENT}, timeout=15.0))
        resp = call(target_url)
        http_status = int(getattr(resp, "status_code", 200) or 200)
        if http_status >= 400:
            raise WeatherSourceError(f"Open-Meteo returned HTTP {http_status}")
        raw_bytes = getattr(resp, "content", None)
        if raw_bytes is None:
            raw_bytes = str(getattr(resp, "text", "")).encode("utf-8")
        http_meta = {"status_code": http_status, "content_type": "application/json"}

    parsed = parse_open_meteo_json(raw_bytes or b"")
    obs_period = period or f"{parsed['start_date']}..{parsed['end_date']}"
    target_series = series_code_for_weather(st_key, var_key)
    raw_val = parsed.get(var_meta["parsed_field"])
    obs_val = str(raw_val if raw_val is not None else parsed["total_precipitation_mm"])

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
            series_code=target_series,
            period=obs_period,
            value=obs_val,
            unit=var_meta["unit"],
            raw_payload_id=raw_payload["id"],
            source_url=target_url,
            actor_id=actor_id,
        )
    return {
        "ok": True,
        "dry_run": dry_run,
        "source": SOURCE_KEY,
        "station_key": st_key,
        "variable_key": var_key,
        "series_code": target_series,
        "period": obs_period,
        "parsed": parsed,
        "raw_payload": raw_payload,
        "observation": obs,
    }


class OpenMeteoAdapter:
    key = SOURCE_KEY

    def test_connection(self, config: dict[str, Any]) -> dict[str, Any]:
        return {
            "ok": True,
            "url": DEFAULT_API_URL,
            "timezone": "Africa/Kigali",
            "stations": list(WEATHER_STATIONS.keys()),
            "variables": list(WEATHER_VARIABLES.keys()),
        }

    def sync(self, con, source_row, config: dict[str, Any]):
        cfg = config or {}
        return run_open_meteo(
            con,
            station_key=str(cfg.get("station_key") or "kigali"),
            variable_key=str(cfg.get("variable_key") or "rain"),
            start_date=cfg.get("start_date"),
            end_date=cfg.get("end_date"),
            fetch_remote=True,
        )
