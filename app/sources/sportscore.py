"""Server-side SportScore public sports connector (basketball & football)."""

from __future__ import annotations

from dataclasses import dataclass
import random
import threading
import time
from typing import Any

import httpx


BASE_URL = "https://sportscore.com"
ATTRIBUTION = {"text": "Powered by SportScore", "link": "https://sportscore.com/", "required": True}
LAST_REQUEST_ATTEMPTS = 0
_ATTEMPTS_TLS = threading.local()
_ORIG_HTTPX_GET = httpx.get
_CLIENT_LOCK = threading.Lock()
_CLIENT: httpx.Client | None = None
_DEFAULT_HEADERS = {"User-Agent": "EsekokoMarkets/1.0 (+https://esekoko.rw)"}


def _get_client() -> httpx.Client:
    """Return a shared pooled httpx.Client for SportScore requests."""
    global _CLIENT
    with _CLIENT_LOCK:
        if _CLIENT is None or _CLIENT.is_closed:
            _CLIENT = httpx.Client(
                headers=_DEFAULT_HEADERS,
                limits=httpx.Limits(max_connections=20, max_keepalive_connections=10),
                follow_redirects=True,
            )
        return _CLIENT


def close_client() -> None:
    """Close and reset the shared SportScore httpx.Client."""
    global _CLIENT
    with _CLIENT_LOCK:
        if _CLIENT is not None:
            try:
                _CLIENT.close()
            finally:
                _CLIENT = None


@dataclass
class FetchTelemetry:
    """Thread-safe per-call telemetry for SportScore requests."""

    attempts: int = 0
    last_status: int | None = None
    url: str = ""


def get_last_request_attempts() -> int:
    return int(getattr(_ATTEMPTS_TLS, "last_request_attempts", LAST_REQUEST_ATTEMPTS))


def _record_attempt(telemetry: FetchTelemetry | None, attempts: int, status: int | None = None, url: str = "") -> None:
    global LAST_REQUEST_ATTEMPTS
    LAST_REQUEST_ATTEMPTS = attempts
    _ATTEMPTS_TLS.last_request_attempts = attempts
    if telemetry is not None:
        telemetry.attempts = attempts
        if status is not None:
            telemetry.last_status = status
        if url:
            telemetry.url = url


def _get(
    url: str,
    timeout: float = 12.0,
    retries: int = 3,
    telemetry: FetchTelemetry | None = None,
) -> Any:
    _record_attempt(telemetry, 0, url=url)
    for attempt in range(retries):
        _record_attempt(telemetry, attempt + 1, url=url)
        try:
            if httpx.get is not _ORIG_HTTPX_GET:
                response = httpx.get(
                    url,
                    timeout=timeout,
                    headers=_DEFAULT_HEADERS,
                )
            else:
                response = _get_client().get(url, timeout=timeout)
            _record_attempt(telemetry, attempt + 1, status=response.status_code, url=url)
            if response.status_code == 429:
                retry_after = float(response.headers.get("Retry-After", 1))
                if attempt == retries - 1:
                    response.raise_for_status()
                time.sleep(min(retry_after, 60) + random.random())
                continue
            if response.status_code >= 500:
                if attempt == retries - 1:
                    response.raise_for_status()
                time.sleep((2 ** attempt) + random.random())
                continue
            response.raise_for_status()
            return response.json()
        except (httpx.TimeoutException, httpx.TransportError):
            if attempt == retries - 1:
                raise
            time.sleep((2 ** attempt) + random.random())
    raise RuntimeError("SportScore request failed")


def fixtures(
    date: str,
    competition_slug: str,
    retries: int = 3,
    sport: str = "basketball",
    telemetry: FetchTelemetry | None = None,
):
    return _get(
        f"{BASE_URL}/api/v1/fixtures/?sport={sport}&date={date}"
        f"&competition={competition_slug}",
        retries=retries,
        telemetry=telemetry,
    )


def live(sport: str = "basketball", telemetry: FetchTelemetry | None = None):
    return _get(f"{BASE_URL}/api/v1/{sport}/live/", retries=1, telemetry=telemetry)


def detail(slug: str, sport: str = "basketball", telemetry: FetchTelemetry | None = None):
    return _get(f"{BASE_URL}/api/v1/match/?sport={sport}&slug={slug}", telemetry=telemetry)


def standings(
    competition_slug: str,
    retries: int = 3,
    sport: str = "basketball",
    telemetry: FetchTelemetry | None = None,
):
    return _get(
        f"{BASE_URL}/api/v1/standings/?sport={sport}&slug={competition_slug}",
        retries=retries,
        telemetry=telemetry,
    )


def _parse_start_time(match: dict[str, Any]) -> float | None:
    """Normalize SportScore time fields into a UTC Unix timestamp when possible."""
    import datetime as dt

    candidates = (
        match.get("start_timestamp"),
        match.get("timestamp"),
        match.get("start_time"),
        match.get("start_at"),
        match.get("kickoff"),
        match.get("time"),
    )
    for raw in candidates:
        if raw is None or isinstance(raw, bool):
            continue
        if isinstance(raw, (int, float)):
            val = float(raw)
            if val > 1e12:
                val /= 1000.0
            if val > 1_000_000_000:
                return val
            continue
        text = str(raw).strip()
        if not text:
            continue
        try:
            num = float(text)
            if num > 1e12:
                num /= 1000.0
            if num > 1_000_000_000:
                return num
            continue
        except ValueError:
            pass
        iso = text.replace("Z", "+00:00")
        try:
            parsed = dt.datetime.fromisoformat(iso)
            if parsed.tzinfo is None:
                parsed = parsed.replace(tzinfo=dt.timezone.utc)
            return parsed.timestamp()
        except ValueError:
            pass
        for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M", "%d.%m.%Y %H:%M"):
            try:
                parsed = dt.datetime.strptime(text, fmt).replace(tzinfo=dt.timezone.utc)
                return parsed.timestamp()
            except ValueError:
                continue
    # Fallback: combine separate date + time strings when present
    date_part = str(match.get("date") or "").strip()
    time_part = str(match.get("time") or "").strip()
    if date_part and time_part and ":" in time_part and len(time_part) <= 8:
        for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d %H:%M"):
            try:
                parsed = dt.datetime.strptime(f"{date_part} {time_part}", fmt).replace(tzinfo=dt.timezone.utc)
                return parsed.timestamp()
            except ValueError:
                continue
    if date_part:
        try:
            parsed = dt.datetime.strptime(date_part[:10], "%Y-%m-%d").replace(tzinfo=dt.timezone.utc)
            return parsed.timestamp()
        except ValueError:
            pass
    return None


def normalize_matches(payload):
    if not isinstance(payload, dict) or not isinstance(payload.get("matches"), list):
        raise ValueError("Unexpected SportScore matches payload")
    records = []
    for match in payload["matches"]:
        if not isinstance(match, dict):
            continue
        if not match.get("home") or not match.get("away"):
            continue
        records.append({
            "provider_ref": match.get("url") or f"{match.get('home_slug', '')}-vs-{match.get('away_slug', '')}",
            "home": match.get("home"),
            "away": match.get("away"),
            "home_slug": match.get("home_slug"),
            "away_slug": match.get("away_slug"),
            "home_score": match.get("home_score"),
            "away_score": match.get("away_score"),
            "home_shootout_score": match.get("home_shootout_score"),
            "away_shootout_score": match.get("away_shootout_score"),
            "status": match.get("status") or "unknown",
            "status_text": match.get("status_text"),
            "start_time": _parse_start_time(match),
            "live_minute": match.get("live_minute"),
            "periods": match.get("periods"),
            "competition_slug": match.get("competition_slug"),
        })
    return records


def normalize_detail(payload):
    if not isinstance(payload, dict) or not isinstance(payload.get("match"), dict):
        raise ValueError("Unexpected SportScore match-detail payload")
    match = payload["match"]
    return {
        "provider_id": match.get("id"),
        "provider_ref": match.get("url"),
        "home": match.get("home"),
        "away": match.get("away"),
        "home_score": match.get("home_score"),
        "away_score": match.get("away_score"),
        "status": match.get("status") or "unknown",
        "status_text": match.get("status_text"),
        "start_time": _parse_start_time(match),
        "live_minute": match.get("live_minute"),
        "venue": match.get("venue"),
        "periods": match.get("periods"),
        "box_score": match.get("box_score"),
    }


def normalize_standings(payload):
    if not isinstance(payload, dict):
        raise ValueError("Unexpected SportScore standings payload")
    tables = payload.get("tables") or payload.get("standings") or []
    rows_out = []
    if isinstance(tables, list):
        for tbl in tables:
            raw_rows = tbl.get("rows") if isinstance(tbl, dict) else tbl
            if not isinstance(raw_rows, list):
                continue
            for r in raw_rows:
                if not isinstance(r, dict):
                    continue
                team_name = r.get("team") or r.get("name") or (r.get("team_data") or {}).get("name")
                if not team_name:
                    continue
                rows_out.append({
                    "position": r.get("position") or r.get("rank"),
                    "team": team_name,
                    "team_slug": r.get("team_slug") or r.get("slug"),
                    "played": r.get("played") or r.get("matches"),
                    "wins": r.get("wins"),
                    "draws": r.get("draws"),
                    "losses": r.get("losses"),
                    "points": r.get("points"),
                })
    return rows_out
