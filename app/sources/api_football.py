"""Optional API-Football adapter for secondary Rwanda Premier League cross-checks.

Disabled by default (`FEATURE_API_FOOTBALL=0`) and requires `API_SPORTS_KEY` env var.
Never auto-settles markets.
"""

from __future__ import annotations

import os
from typing import Any

from .. import http_safe
from . import rpl_official

SOURCE_KEY = "api_football"
BASE_URL = "https://v3.football.api-sports.io"


class ApiFootballError(ValueError):
    """Raised when API-Football is disabled, misconfigured, or returns invalid payloads."""


def is_enabled() -> bool:
    return os.getenv("FEATURE_API_FOOTBALL", "0").strip().lower() in ("1", "true", "yes", "on")


def has_api_key() -> bool:
    return bool(os.getenv("API_SPORTS_KEY", "").strip())


def normalize_api_football_fixtures(payload: dict[str, Any]) -> list[dict[str, Any]]:
    if not isinstance(payload, dict) or not isinstance(payload.get("response"), list):
        raise ApiFootballError("Unexpected API-Football payload")
    records = []
    for item in payload["response"]:
        if not isinstance(item, dict):
            continue
        fx = item.get("fixture") or {}
        teams = item.get("teams") or {}
        goals = item.get("goals") or {}
        home = (teams.get("home") or {}).get("name") or ""
        away = (teams.get("away") or {}).get("name") or ""
        if not home or not away:
            continue
        records.append({
            "external_id": str(fx.get("id") or ""),
            "date": fx.get("date"),
            "status_short": ((fx.get("status") or {}).get("short") or "").upper(),
            "home": home,
            "away": away,
            "home_canonical": rpl_official.canonicalize_rpl_team(home),
            "away_canonical": rpl_official.canonicalize_rpl_team(away),
            "home_score": goals.get("home"),
            "away_score": goals.get("away"),
        })
    return records


def fetch_rpl_fixtures(*, season: int = 2026, league_id: int = 407, date: str | None = None) -> list[dict[str, Any]]:
    if not is_enabled():
        raise ApiFootballError("API-Football fallback is disabled (set FEATURE_API_FOOTBALL=1 to enable)")
    api_key = os.getenv("API_SPORTS_KEY", "").strip()
    if not api_key:
        raise ApiFootballError("API_SPORTS_KEY environment variable is not configured")
    params: dict[str, Any] = {"league": league_id, "season": season}
    if date:
        params["date"] = date
    resp = http_safe.pooled_request(
        "GET",
        f"{BASE_URL}/fixtures",
        params=params,
        headers={"x-apisports-key": api_key, "User-Agent": "EsekokoMarkets/1.0"},
        timeout=12.0,
    )
    resp.raise_for_status()
    return normalize_api_football_fixtures(resp.json())
