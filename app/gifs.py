"""Server-side GIF search adapter with local test provider and optional Giphy/Tenor."""
from __future__ import annotations

import json
import os
import urllib.parse
import urllib.request
from typing import Any

# Curated local animated SVG GIF cards (safe, offline-ready, no external keys required).
LOCAL_GIFS: list[dict[str, Any]] = [
    {
        "id": "local-bullish",
        "title": "Bullish Run",
        "tags": ["bullish", "up", "green", "yes", "win", "pump", "market", "trade"],
        "bg": "#08291E",
        "accent": "#2EE6A6",
        "label": "YES ↑",
        "sub": "ALL IN",
    },
    {
        "id": "local-bearish",
        "title": "Bearish Drop",
        "tags": ["bearish", "down", "red", "no", "fade", "drop", "sell", "short"],
        "bg": "#3A1216",
        "accent": "#F87171",
        "label": "NO ↓",
        "sub": "FADING IT",
    },
    {
        "id": "local-letsgo",
        "title": "Let's Go!",
        "tags": ["lets go", "hype", "fire", "lit", "gg", "win", "goal", "nba", "sports"],
        "bg": "#0E2438",
        "accent": "#6FA8FF",
        "label": "LET'S GO",
        "sub": "GAME ON",
    },
    {
        "id": "local-clutch",
        "title": "Clutch Moment",
        "tags": ["clutch", "buzzer", "nba", "basketball", "late", "overtime", "close"],
        "bg": "#2B1F0A",
        "accent": "#F0A342",
        "label": "CLUTCH",
        "sub": "BUZZER BEATER",
    },
    {
        "id": "local-popcorn",
        "title": "Watching Closely",
        "tags": ["popcorn", "watching", "wait", "hold", "live", "drama", "news"],
        "bg": "#1A2226",
        "accent": "#E5F0EC",
        "label": "WATCHING",
        "sub": "EYES ON IT",
    },
    {
        "id": "local-smooth",
        "title": "Smooth Sailing",
        "tags": ["smooth", "coasting", "easy", "lock", "cruise", "wave", "chill"],
        "bg": "#0A2A2E",
        "accent": "#2EE6A6",
        "label": "SMOOTH",
        "sub": "COASTING",
    },
    {
        "id": "local-sweating",
        "title": "Sweating It",
        "tags": ["sweat", "nervous", "close", "stress", "help", "overtime", "risk"],
        "bg": "#2E1A12",
        "accent": "#FB923C",
        "label": "SWEATING",
        "sub": "SO CLOSE",
    },
    {
        "id": "local-gg",
        "title": "GG Respect",
        "tags": ["gg", "kool", "cool", "nice", "respect", "good", "deal", "win"],
        "bg": "#132920",
        "accent": "#2EE6A6",
        "label": "GG",
        "sub": "NICE CALL",
    },
]

ALLOWED_REMOTE_HOSTS = (
    "media.giphy.com",
    "i.giphy.com",
    "media0.giphy.com",
    "media1.giphy.com",
    "media2.giphy.com",
    "media3.giphy.com",
    "media4.giphy.com",
    "media.tenor.com",
    "c.tenor.com",
    "static.klipy.com",
    "media.klipy.com",
    "cdn.klipy.com",
)


def _svg_data_url(item: dict[str, Any]) -> str:
    label = item["label"]
    sub = item["sub"]
    bg = item["bg"]
    accent = item["accent"]
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 180" width="320" height="180">'
        f'<rect width="320" height="180" rx="14" fill="{bg}"/>'
        f'<rect x="10" y="10" width="300" height="160" rx="10" fill="none" stroke="{accent}" '
        f'stroke-opacity="0.35" stroke-width="2">'
        f'<animate attributeName="stroke-opacity" values="0.2;0.75;0.2" dur="1.8s" repeatCount="indefinite"/>'
        f'</rect>'
        f'<circle cx="48" cy="40" r="8" fill="{accent}" opacity="0.25">'
        f'<animate attributeName="r" values="6;14;6" dur="2s" repeatCount="indefinite"/></circle>'
        f'<circle cx="272" cy="140" r="10" fill="{accent}" opacity="0.2">'
        f'<animate attributeName="r" values="8;16;8" dur="2.2s" repeatCount="indefinite"/></circle>'
        f'<text x="160" y="92" text-anchor="middle" font-family="system-ui,sans-serif" '
        f'font-size="40" font-weight="900" fill="{accent}">{label}'
        f'<animate attributeName="opacity" values="0.82;1;0.82" dur="1.6s" repeatCount="indefinite"/></text>'
        f'<text x="160" y="124" text-anchor="middle" font-family="system-ui,sans-serif" '
        f'font-size="13" font-weight="700" letter-spacing="2" fill="#E6F2EC" opacity="0.8">{sub}</text>'
        f'<text x="294" y="160" text-anchor="end" font-family="system-ui,sans-serif" '
        f'font-size="9" font-weight="800" fill="{accent}" opacity="0.7">GIF</text>'
        f'</svg>'
    )
    return "data:image/svg+xml;utf8," + urllib.parse.quote(svg, safe="")


def local_catalog(query: str = "", limit: int = 12) -> list[dict[str, Any]]:
    q = (query or "").strip().lower()
    items = []
    for item in LOCAL_GIFS:
        haystack = " ".join([item["title"], item["label"], item["sub"], *item["tags"]]).lower()
        if q and q not in haystack:
            continue
        url = _svg_data_url(item)
        items.append(
            {
                "id": item["id"],
                "title": item["title"],
                "url": url,
                "preview_url": url,
                "width": 320,
                "height": 180,
                "provider": "local",
            }
        )
        if len(items) >= limit:
            break
    return items


def is_allowed_gif_url(url: str | None) -> bool:
    if not url:
        return True
    s = url.strip()
    if s.startswith("data:image/svg+xml;utf8,") and len(s) <= 8000:
        return True
    parsed = urllib.parse.urlparse(s)
    return parsed.scheme == "https" and (parsed.hostname or "").lower() in ALLOWED_REMOTE_HOSTS


def search_gifs(query: str = "", limit: int = 12) -> dict[str, Any]:
    """Search GIFs via configured provider, falling back honestly to local catalog."""
    safe_limit = max(1, min(int(limit or 12), 24))
    provider = os.getenv("GIF_PROVIDER", "local").strip().lower()
    q = (query or "").strip()

    if provider == "giphy":
        api_key = os.getenv("GIPHY_API_KEY", "").strip()
        if api_key:
            try:
                endpoint = "search" if q else "trending"
                params = {"api_key": api_key, "limit": str(safe_limit), "rating": "pg-13"}
                if q:
                    params["q"] = q
                url = f"https://api.giphy.com/v1/gifs/{endpoint}?{urllib.parse.urlencode(params)}"
                with urllib.request.urlopen(url, timeout=6) as resp:
                    payload = json.loads(resp.read().decode("utf-8"))
                results = []
                for g in payload.get("data", []):
                    images = g.get("images") or {}
                    fixed = images.get("fixed_height") or {}
                    preview = images.get("fixed_height_small") or fixed
                    if fixed.get("url"):
                        results.append(
                            {
                                "id": f"giphy-{g.get('id','')}",
                                "title": g.get("title") or "GIF",
                                "url": fixed["url"],
                                "preview_url": preview.get("url") or fixed["url"],
                                "width": int(fixed.get("width") or 320),
                                "height": int(fixed.get("height") or 180),
                                "provider": "giphy",
                            }
                        )
                return {"provider": "giphy", "configured": True, "items": results}
            except Exception as exc:
                return {
                    "provider": "local",
                    "configured": False,
                    "warning": f"Giphy unavailable ({type(exc).__name__}); showing built-in GIFs.",
                    "items": local_catalog(q, safe_limit),
                }

    if provider == "tenor":
        api_key = os.getenv("TENOR_API_KEY", "").strip()
        if api_key:
            try:
                endpoint = "search" if q else "featured"
                params = {"key": api_key, "limit": str(safe_limit), "contentfilter": "medium"}
                if q:
                    params["q"] = q
                url = f"https://tenor.googleapis.com/v2/{endpoint}?{urllib.parse.urlencode(params)}"
                with urllib.request.urlopen(url, timeout=6) as resp:
                    payload = json.loads(resp.read().decode("utf-8"))
                results = []
                for g in payload.get("results", []):
                    fmts = g.get("media_formats") or {}
                    gif_fmt = fmts.get("gif") or {}
                    tiny = fmts.get("tinygif") or gif_fmt
                    if gif_fmt.get("url"):
                        dims = gif_fmt.get("dims") or [320, 180]
                        results.append(
                            {
                                "id": f"tenor-{g.get('id','')}",
                                "title": g.get("content_description") or "GIF",
                                "url": gif_fmt["url"],
                                "preview_url": tiny.get("url") or gif_fmt["url"],
                                "width": int(dims[0]),
                                "height": int(dims[1]),
                                "provider": "tenor",
                            }
                        )
                return {"provider": "tenor", "configured": True, "items": results}
            except Exception as exc:
                return {
                    "provider": "local",
                    "configured": False,
                    "warning": f"Tenor unavailable ({type(exc).__name__}); showing built-in GIFs.",
                    "items": local_catalog(q, safe_limit),
                }

    if provider == "klipy":
        api_key = os.getenv("KLIPY_API_KEY", "").strip()
        if api_key:
            try:
                endpoint = "search" if q else "trending"
                params = {"per_page": str(safe_limit), "page": "1"}
                if q:
                    params["q"] = q
                url = (
                    f"https://api.klipy.com/api/v1/{urllib.parse.quote(api_key, safe='')}"
                    f"/gifs/{endpoint}?{urllib.parse.urlencode(params)}"
                )
                req = urllib.request.Request(url, headers={"Accept": "application/json"})
                with urllib.request.urlopen(req, timeout=6) as resp:
                    payload = json.loads(resp.read().decode("utf-8"))
                raw_items = (payload.get("data") or {}).get("data") or payload.get("data") or []
                results = []
                for g in raw_items:
                    files = (g.get("file") or {})
                    hd = files.get("hd") or files.get("md") or files.get("sm") or {}
                    sm = files.get("sm") or hd
                    gif_url = (hd.get("gif") or {}).get("url") or (sm.get("gif") or {}).get("url")
                    preview_url = (sm.get("gif") or {}).get("url") or gif_url
                    if gif_url and is_allowed_gif_url(gif_url):
                        results.append(
                            {
                                "id": f"klipy-{g.get('id','')}",
                                "title": g.get("title") or "GIF",
                                "url": gif_url,
                                "preview_url": preview_url,
                                "width": int((hd.get("gif") or {}).get("width") or 320),
                                "height": int((hd.get("gif") or {}).get("height") or 180),
                                "provider": "klipy",
                            }
                        )
                return {"provider": "klipy", "configured": True, "items": results}
            except Exception as exc:
                return {
                    "provider": "local",
                    "configured": False,
                    "warning": f"KLIPY unavailable ({type(exc).__name__}); showing built-in GIFs.",
                    "items": local_catalog(q, safe_limit),
                }

    return {
        "provider": "local",
        "configured": False,
        "items": local_catalog(q, safe_limit),
    }
