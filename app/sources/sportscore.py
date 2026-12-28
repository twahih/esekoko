"""Server-side SportScore public basketball connector."""

import random
import time

import httpx


BASE_URL = "https://sportscore.com"
ATTRIBUTION = {"text": "Powered by SportScore", "link": "https://sportscore.com/", "required": True}
LAST_REQUEST_ATTEMPTS = 0


def _get(url: str, timeout: float = 12.0, retries: int = 3):
    global LAST_REQUEST_ATTEMPTS
    LAST_REQUEST_ATTEMPTS = 0
    for attempt in range(retries):
        LAST_REQUEST_ATTEMPTS += 1
        try:
            response = httpx.get(
                url,
                timeout=timeout,
                headers={"User-Agent": "Esekoko-NBA-inspection/1.0"},
            )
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


def fixtures(date: str, competition_slug: str, retries: int = 3):
    return _get(
        f"{BASE_URL}/api/v1/fixtures/?sport=basketball&date={date}"
        f"&competition={competition_slug}",
        retries=retries,
    )


def live():
    return _get(f"{BASE_URL}/api/v1/basketball/live/", retries=1)


def detail(slug: str):
    return _get(f"{BASE_URL}/api/v1/match/?sport=basketball&slug={slug}")


def standings(competition_slug: str, retries: int = 3):
    return _get(
        f"{BASE_URL}/api/v1/standings/?sport=basketball&slug={competition_slug}",
        retries=retries,
    )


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
            "provider_ref": match.get("url") or f"{match.get('home_slug','')}-vs-{match.get('away_slug','')}",
            "home": match.get("home"),
            "away": match.get("away"),
            "home_slug": match.get("home_slug"),
            "away_slug": match.get("away_slug"),
            "home_score": match.get("home_score"),
            "away_score": match.get("away_score"),
            "status": match.get("status") or "unknown",
            "status_text": match.get("status_text"),
            "start_time": match.get("time"),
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
        "start_time": match.get("time"),
        "live_minute": match.get("live_minute"),
        "venue": match.get("venue"),
        "periods": match.get("periods"),
        "box_score": match.get("box_score"),
    }
