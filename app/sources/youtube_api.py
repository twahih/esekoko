"""Official YouTube Data API v3 connector for eSokoko Discovery.

Replaces robots.txt-blocked YouTube RSS/Atom feeds with quota-conscious official
YouTube Data API v3 calls:
- Resolves channel URLs, @handles, or UC... IDs -> authoritative channelId & uploads playlist ID.
- Polls `playlistItems.list` (1 quota unit/call) — never uses `search.list` for routine polling.
- Deduplicates video IDs against `content_items` BEFORE calling `videos.list`.
- Batches new video IDs (up to 50/request) to `videos.list` (1 quota unit/batch) for full metadata
  (title, description excerpt <= 300 chars, publishedAt, thumbnail, channel title, ISO-8601 duration,
  statistics/status metadata).
- Caches channel metadata (24h), playlist items, and video batches via `app.cache`.
- Never stores or exposes `YOUTUBE_API_KEY` in DB configs, raw_payloads, logs, or frontend responses.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import os
import re
import time
from typing import Any
from urllib.parse import parse_qs, urlencode, urlparse

import httpx

from .. import cache as cache_mod, connectors, db_core as db
from . import rss_atom, runner

SOURCE_KEY = "youtube_data_api"
USER_AGENT = rss_atom.USER_AGENT
YOUTUBE_API_BASE = "https://www.googleapis.com/youtube/v3"

DEFAULT_POLL_INTERVAL_SECONDS = 1800
MIN_POLL_INTERVAL_SECONDS = 300
MAX_POLL_INTERVAL_SECONDS = 86400
DEFAULT_MAX_RESULTS = 10
MAX_RESULTS_LIMIT = 50
CHANNEL_CACHE_TTL_SECONDS = 86400
PLAYLIST_CACHE_TTL_SECONDS = 300
VIDEOS_CACHE_TTL_SECONDS = 900

ALLOWED_YOUTUBE_HOSTS = frozenset({"youtube.com", "www.youtube.com", "m.youtube.com"})
_CHANNEL_ID_RE = re.compile(r"^UC[A-Za-z0-9_-]{20,30}$")
_HANDLE_RE = re.compile(r"^@[A-Za-z0-9._-]{3,50}$")
_VIDEO_ID_RE = re.compile(r"^[A-Za-z0-9_-]{6,20}$")
_ISO_DURATION_RE = re.compile(
    r"^P(?:(?P<days>\d+)D)?(?:T(?:(?P<hours>\d+)H)?(?:(?P<minutes>\d+)M)?(?:(?P<seconds>\d+)S)?)?$"
)
_QUOTA_REASONS = frozenset({
    "quotaExceeded",
    "dailyLimitExceeded",
    "dailyLimitExceededUnreg",
    "rateLimitExceeded",
    "userRateLimitExceeded",
})
_AUTH_REASONS = frozenset({
    "keyInvalid",
    "keyExpired",
    "accessNotConfigured",
    "ipRefererBlocked",
    "forbidden",
})
_NOT_FOUND_REASONS = frozenset({"channelNotFound", "playlistNotFound"})
_UNAVAILABLE_TITLES = frozenset({"deleted video", "private video"})
_KEY_PARAM_RE = re.compile(r"([?&]key=)[^&\s\"']+", re.IGNORECASE)


class YouTubeApiError(ValueError):
    """Base error raised for YouTube Data API validation, configuration, or HTTP errors."""

    def __init__(
        self,
        message: str,
        *,
        status_code: int = 400,
        reason: str = "",
        is_quota_exhausted: bool = False,
        requests_used: int = 0,
    ):
        super().__init__(message)
        self.status_code = int(status_code)
        self.reason = reason
        self.is_quota_exhausted = bool(is_quota_exhausted)
        self.requests_used = int(requests_used)


class YouTubeQuotaExceededError(YouTubeApiError):
    """Raised when YouTube Data API v3 quota or rate limit is exhausted."""

    def __init__(self, message: str = "YouTube Data API quota exceeded; try again after quota reset", **kwargs):
        kwargs.setdefault("status_code", 429)
        kwargs.setdefault("reason", "quotaExceeded")
        kwargs["is_quota_exhausted"] = True
        super().__init__(message, **kwargs)


class YouTubeChannelNotFoundError(YouTubeApiError):
    """Raised when a channel ID, @handle, or URL does not resolve to an active YouTube channel."""

    def __init__(self, message: str = "YouTube channel not found or unavailable", **kwargs):
        kwargs.setdefault("status_code", 404)
        kwargs.setdefault("reason", "channelNotFound")
        super().__init__(message, **kwargs)


class YouTubeApiAuthError(YouTubeApiError):
    """Raised when YOUTUBE_API_KEY is missing, invalid, or restricted."""

    def __init__(self, message: str = "YouTube Data API authentication failed", **kwargs):
        kwargs.setdefault("status_code", 503)
        super().__init__(message, **kwargs)


def get_api_key(env=None) -> str:
    src = env if env is not None else os.environ
    return (
        (src.get("YOUTUBE_API_KEY") or "").strip()
        or (src.get("YOUTUBE_DATA_API_KEY") or "").strip()
    )


def has_api_key(env=None) -> bool:
    return bool(get_api_key(env))


def _redact_secret(text: str, api_key: str | None = None) -> str:
    cleaned = _KEY_PARAM_RE.sub(r"\1[REDACTED]", str(text or ""))
    if api_key and len(api_key) >= 6:
        cleaned = cleaned.replace(api_key, "[REDACTED]")
    return cleaned


def parse_channel_reference(raw_input: str) -> dict[str, Any]:
    """Parse a channel ID (UC...), @handle, or YouTube HTTPS channel URL cleanly."""
    raw = str(raw_input or "").strip()
    if not raw:
        raise YouTubeApiError("YouTube channel URL, @handle, or channel ID is required", status_code=400)

    if _CHANNEL_ID_RE.match(raw):
        return {
            "kind": "id",
            "value": raw,
            "channel_id": raw,
            "canonical_input": f"https://www.youtube.com/channel/{raw}",
        }

    if _HANDLE_RE.match(raw):
        handle = raw
        return {
            "kind": "handle",
            "value": handle,
            "channel_id": None,
            "canonical_input": f"https://www.youtube.com/{handle}",
        }

    parsed = urlparse(raw)
    if parsed.scheme != "https":
        raise YouTubeApiError(
            "YouTube channel must be an HTTPS youtube.com URL, @handle, or UC... channel ID",
            status_code=400,
        )
    if parsed.username or parsed.password:
        raise YouTubeApiError("YouTube URL cannot contain embedded credentials", status_code=400)

    host = (parsed.hostname or "").lower().rstrip(".")
    if host not in ALLOWED_YOUTUBE_HOSTS:
        raise YouTubeApiError(
            "Unsupported host; expected youtube.com channel URL, @handle, or UC... channel ID",
            status_code=400,
        )

    path = (parsed.path or "").strip()
    qs = parse_qs(parsed.query or "")

    # Support legacy https://www.youtube.com/feeds/videos.xml?channel_id=UC...
    if path.rstrip("/") == "/feeds/videos.xml":
        cid = (qs.get("channel_id") or [""])[0].strip()
        if _CHANNEL_ID_RE.match(cid):
            return {
                "kind": "id",
                "value": cid,
                "channel_id": cid,
                "canonical_input": f"https://www.youtube.com/channel/{cid}",
            }
        raise YouTubeApiError("YouTube feed URL is missing a valid UC... channel_id", status_code=400)

    segments = [seg for seg in path.split("/") if seg]
    if not segments:
        raise YouTubeApiError("YouTube URL is missing a channel path (/channel/UC..., /@handle)", status_code=400)

    first = segments[0]
    if first == "channel" and len(segments) >= 2:
        cid = segments[1].strip()
        if not _CHANNEL_ID_RE.match(cid):
            raise YouTubeApiError("Invalid YouTube channel ID in /channel/ URL", status_code=400)
        return {
            "kind": "id",
            "value": cid,
            "channel_id": cid,
            "canonical_input": f"https://www.youtube.com/channel/{cid}",
        }

    if first.startswith("@"):
        if not _HANDLE_RE.match(first):
            raise YouTubeApiError("Invalid YouTube @handle format", status_code=400)
        return {
            "kind": "handle",
            "value": first,
            "channel_id": None,
            "canonical_input": f"https://www.youtube.com/{first}",
        }

    if first == "user" and len(segments) >= 2:
        uname = segments[1].strip()
        if not re.match(r"^[A-Za-z0-9._-]{2,60}$", uname):
            raise YouTubeApiError("Invalid YouTube username in /user/ URL", status_code=400)
        return {
            "kind": "username",
            "value": uname,
            "channel_id": None,
            "canonical_input": f"https://www.youtube.com/user/{uname}",
        }

    if first == "c" and len(segments) >= 2:
        slug = segments[1].strip()
        if not re.match(r"^[A-Za-z0-9._-]{2,60}$", slug):
            raise YouTubeApiError("Invalid YouTube custom channel slug", status_code=400)
        return {
            "kind": "custom",
            "value": slug,
            "channel_id": None,
            "canonical_input": f"https://www.youtube.com/c/{slug}",
        }

    if first not in ("watch", "playlist", "shorts", "live", "feed", "results") and re.match(
        r"^[A-Za-z0-9._-]{3,60}$", first
    ):
        return {
            "kind": "custom",
            "value": first,
            "channel_id": None,
            "canonical_input": f"https://www.youtube.com/@{first}",
        }

    raise YouTubeApiError(
        "Unrecognized YouTube channel URL; supply a UC... channel ID, @handle, or /channel/... URL",
        status_code=400,
    )


def parse_iso8601_duration(raw_duration: str | None) -> int | None:
    """Convert ISO-8601 duration (e.g. PT4M13S) into whole seconds, or None for live/empty."""
    text = str(raw_duration or "").strip()
    if not text:
        return None
    m = _ISO_DURATION_RE.match(text)
    if not m:
        return None
    days = int(m.group("days") or 0)
    hours = int(m.group("hours") or 0)
    minutes = int(m.group("minutes") or 0)
    seconds = int(m.group("seconds") or 0)
    total = days * 86400 + hours * 3600 + minutes * 60 + seconds
    return total if total > 0 else None


def _pick_thumbnail_url(thumbnails: dict[str, Any] | None, video_id: str | None = None) -> str | None:
    if isinstance(thumbnails, dict):
        for key in ("maxres", "standard", "high", "medium", "default"):
            entry = thumbnails.get(key)
            if isinstance(entry, dict):
                url = str(entry.get("url") or "").strip()
                if url.startswith("https://"):
                    return url
    if video_id and _VIDEO_ID_RE.match(video_id):
        return f"https://i.ytimg.com/vi/{video_id}/hqdefault.jpg"
    return None


def _normalize_language(snippet: dict[str, Any], default_language: str = "en") -> str:
    for field_name in ("defaultAudioLanguage", "defaultLanguage"):
        raw = str(snippet.get(field_name) or "").strip().lower()
        if raw:
            short = raw.split("-", 1)[0][:2]
            if short in ("en", "fr", "rw"):
                return short
    pref = (default_language or "en")[:2].lower()
    return pref if pref in ("en", "fr", "rw") else "en"


def _normalize_poll_interval(raw: Any, default: int = DEFAULT_POLL_INTERVAL_SECONDS) -> int:
    if raw is None or raw == "":
        return int(default)
    try:
        val = int(float(raw))
    except (TypeError, ValueError):
        return int(default)
    if val <= 0:
        return 0
    return max(MIN_POLL_INTERVAL_SECONDS, min(MAX_POLL_INTERVAL_SECONDS, val))


def _normalize_max_results(raw: Any, default: int = DEFAULT_MAX_RESULTS) -> int:
    if raw is None or raw == "":
        return int(default)
    try:
        val = int(float(raw))
    except (TypeError, ValueError):
        return int(default)
    return max(1, min(MAX_RESULTS_LIMIT, val))


def _parse_google_error_payload(resp: Any, api_key: str) -> tuple[int, str, str]:
    status = int(getattr(resp, "status_code", 500) or 500)
    reason = ""
    msg = f"YouTube Data API returned HTTP {status}"
    try:
        data = resp.json() if hasattr(resp, "json") else json.loads(getattr(resp, "text", "") or "{}")
    except Exception:
        data = {}
    if isinstance(data, dict) and isinstance(data.get("error"), dict):
        err = data["error"]
        raw_msg = str(err.get("message") or "").strip()
        if raw_msg:
            msg = raw_msg
        errs = err.get("errors")
        if isinstance(errs, list) and errs and isinstance(errs[0], dict):
            reason = str(errs[0].get("reason") or "").strip()
    return status, reason, _redact_secret(msg, api_key)


def _api_get(
    endpoint: str,
    params: dict[str, Any],
    *,
    api_key: str,
    fetcher=None,
    requests_counter: list[int] | None = None,
) -> dict[str, Any]:
    """Perform an SSRF-safe GET to YouTube Data API v3 passing the key strictly via header."""
    clean_params = {k: v for k, v in params.items() if v is not None and v != ""}
    query = urlencode(sorted(clean_params.items()))
    url = f"{YOUTUBE_API_BASE}/{endpoint.lstrip('/')}" + (f"?{query}" if query else "")
    headers = {
        "User-Agent": USER_AGENT,
        "Accept": "application/json",
        "X-goog-api-key": api_key,
    }
    if requests_counter is not None:
        requests_counter[0] += 1

    try:
        if fetcher is not None:
            resp = fetcher(url, headers=headers)
        else:
            resp = connectors.fetch_safe(url, headers=headers, timeout=15.0)
    except httpx.HTTPStatusError as exc:
        resp = exc.response
        status, reason, msg = _parse_google_error_payload(resp, api_key)
        used = requests_counter[0] if requests_counter else 1
        if status == 429 or reason in _QUOTA_REASONS:
            raise YouTubeQuotaExceededError(f"YouTube Data API quota exhausted: {msg}", requests_used=used) from exc
        if status == 401 or reason in _AUTH_REASONS:
            raise YouTubeApiAuthError(
                f"YouTube Data API key rejected ({reason or status}): {msg}",
                status_code=503 if status in (401, 403) else status,
                reason=reason,
                requests_used=used,
            ) from exc
        if status == 404 or reason in _NOT_FOUND_REASONS:
            raise YouTubeChannelNotFoundError(msg, reason=reason, requests_used=used) from exc
        raise YouTubeApiError(msg, status_code=502 if status >= 500 else 400, reason=reason, requests_used=used) from exc
    except Exception as exc:
        used = requests_counter[0] if requests_counter else 1
        raise YouTubeApiError(
            f"YouTube Data API request failed: {_redact_secret(str(exc), api_key)}",
            status_code=502,
            requests_used=used,
        ) from exc

    status = int(getattr(resp, "status_code", 200) or 200)
    if status >= 400:
        _status, reason, msg = _parse_google_error_payload(resp, api_key)
        used = requests_counter[0] if requests_counter else 1
        if status == 429 or reason in _QUOTA_REASONS:
            raise YouTubeQuotaExceededError(f"YouTube Data API quota exhausted: {msg}", requests_used=used)
        if status == 401 or reason in _AUTH_REASONS:
            raise YouTubeApiAuthError(
                f"YouTube Data API key rejected ({reason or status}): {msg}",
                status_code=503 if status in (401, 403) else status,
                reason=reason,
                requests_used=used,
            )
        if status == 404 or reason in _NOT_FOUND_REASONS:
            raise YouTubeChannelNotFoundError(msg, reason=reason, requests_used=used)
        raise YouTubeApiError(msg, status_code=502 if status >= 500 else 400, reason=reason, requests_used=used)

    try:
        payload = resp.json() if hasattr(resp, "json") else json.loads(getattr(resp, "text", "") or "{}")
    except Exception as exc:
        raise YouTubeApiError("Malformed JSON returned by YouTube Data API", status_code=502) from exc
    if not isinstance(payload, dict):
        raise YouTubeApiError("Unexpected response shape from YouTube Data API", status_code=502)
    return payload


def resolve_channel(
    channel_input: str,
    *,
    api_key: str | None = None,
    cache: cache_mod.CacheClient | None = None,
    fetcher=None,
    force_refresh: bool = False,
    requests_counter: list[int] | None = None,
) -> dict[str, Any]:
    """Resolve URL, @handle, or UC... channel ID to canonical channel ID & uploads playlist ID."""
    parsed = parse_channel_reference(channel_input)
    resolved_key = api_key if api_key is not None else get_api_key()
    if not resolved_key:
        raise YouTubeApiAuthError("YOUTUBE_API_KEY is not configured in backend environment", status_code=503)

    c_client = cache or cache_mod.get_cache()
    cache_key = f"yt:channel:{parsed['kind']}:{parsed['value']}"
    if not force_refresh:
        cached = c_client.get(cache_key)
        if cached:
            try:
                data = json.loads(cached)
                if isinstance(data, dict) and data.get("channel_id") and data.get("uploads_playlist_id"):
                    return {**data, "cache_hit": True}
            except Exception:
                pass

    attempts: list[dict[str, str]] = []
    if parsed["kind"] == "id":
        attempts.append({"id": parsed["value"]})
    elif parsed["kind"] == "handle":
        attempts.append({"forHandle": parsed["value"]})
    elif parsed["kind"] == "username":
        attempts.append({"forUsername": parsed["value"]})
    else:
        attempts.append({"forHandle": f"@{parsed['value']}"})
        attempts.append({"forUsername": parsed["value"]})

    channel_item = None
    for qparams in attempts:
        resp = _api_get(
            "channels",
            {"part": "snippet,contentDetails", **qparams},
            api_key=resolved_key,
            fetcher=fetcher,
            requests_counter=requests_counter,
        )
        items = resp.get("items") or []
        if items and isinstance(items[0], dict):
            channel_item = items[0]
            break

    if not channel_item:
        raise YouTubeChannelNotFoundError(
            f"YouTube channel not found for '{parsed['value']}'",
            requests_used=(requests_counter[0] if requests_counter else 1),
        )

    channel_id = str(channel_item.get("id") or "").strip()
    snippet = channel_item.get("snippet") or {}
    content_details = channel_item.get("contentDetails") or {}
    related = content_details.get("relatedPlaylists") or {}
    uploads_playlist_id = str(related.get("uploads") or "").strip()
    if not uploads_playlist_id and channel_id.startswith("UC"):
        uploads_playlist_id = f"UU{channel_id[2:]}"

    if not channel_id or not uploads_playlist_id:
        raise YouTubeChannelNotFoundError(
            "Resolved channel is missing channel ID or uploads playlist ID",
            requests_used=(requests_counter[0] if requests_counter else 1),
        )

    channel_title = rss_atom.sanitize_excerpt(snippet.get("title"), 120) or channel_id
    out = {
        "channel_id": channel_id,
        "uploads_playlist_id": uploads_playlist_id,
        "channel_title": channel_title,
        "custom_url": str(snippet.get("customUrl") or "").strip(),
        "canonical_url": f"https://www.youtube.com/channel/{channel_id}",
        "thumbnail_url": _pick_thumbnail_url(snippet.get("thumbnails")),
        "resolved_at": time.time(),
        "cache_hit": False,
    }
    c_client.set(cache_key, json.dumps(out, separators=(",", ":")), ttl_seconds=CHANNEL_CACHE_TTL_SECONDS)
    c_client.set(
        f"yt:channel:id:{channel_id}",
        json.dumps(out, separators=(",", ":")),
        ttl_seconds=CHANNEL_CACHE_TTL_SECONDS,
    )
    return out


def fetch_playlist_items(
    uploads_playlist_id: str,
    *,
    max_results: int = DEFAULT_MAX_RESULTS,
    api_key: str | None = None,
    cache: cache_mod.CacheClient | None = None,
    cache_ttl_seconds: int = PLAYLIST_CACHE_TTL_SECONDS,
    fetcher=None,
    force_refresh: bool = False,
    requests_counter: list[int] | None = None,
) -> dict[str, Any]:
    """Fetch recent upload IDs + fallback snippets via `playlistItems.list` (1 unit/call)."""
    resolved_key = api_key if api_key is not None else get_api_key()
    if not resolved_key:
        raise YouTubeApiAuthError("YOUTUBE_API_KEY is not configured in backend environment", status_code=503)

    capped = _normalize_max_results(max_results)
    c_client = cache or cache_mod.get_cache()
    cache_key = f"yt:playlist:{uploads_playlist_id}:{capped}"
    if not force_refresh and cache_ttl_seconds > 0:
        cached = c_client.get(cache_key)
        if cached:
            try:
                data = json.loads(cached)
                if isinstance(data, dict) and isinstance(data.get("entries"), list):
                    return {**data, "cache_hit": True}
            except Exception:
                pass

    payload = _api_get(
        "playlistItems",
        {
            "part": "snippet,contentDetails",
            "playlistId": uploads_playlist_id,
            "maxResults": capped,
        },
        api_key=resolved_key,
        fetcher=fetcher,
        requests_counter=requests_counter,
    )

    raw_items = payload.get("items") or []
    entries: list[dict[str, Any]] = []
    skipped_unavailable = 0
    seen_ids: set[str] = set()

    for entry in raw_items:
        if not isinstance(entry, dict):
            continue
        snippet = entry.get("snippet") or {}
        cd = entry.get("contentDetails") or {}
        res_id = snippet.get("resourceId") or {}
        video_id = str(cd.get("videoId") or res_id.get("videoId") or "").strip()
        raw_title = str(snippet.get("title") or "").strip()
        if not video_id or not _VIDEO_ID_RE.match(video_id):
            skipped_unavailable += 1
            continue
        if raw_title.lower() in _UNAVAILABLE_TITLES:
            skipped_unavailable += 1
            continue
        if video_id in seen_ids:
            continue
        seen_ids.add(video_id)
        entries.append({
            "video_id": video_id,
            "title": raw_title,
            "description": str(snippet.get("description") or ""),
            "published_at": str(cd.get("videoPublishedAt") or snippet.get("publishedAt") or ""),
            "channel_id": str(snippet.get("videoOwnerChannelId") or snippet.get("channelId") or ""),
            "channel_title": str(snippet.get("videoOwnerChannelTitle") or snippet.get("channelTitle") or ""),
            "thumbnails": snippet.get("thumbnails") or {},
        })

    out = {
        "playlist_id": uploads_playlist_id,
        "entries": entries,
        "skipped_unavailable": skipped_unavailable,
        "etag": payload.get("etag"),
        "fetched_at": time.time(),
        "cache_hit": False,
    }
    if cache_ttl_seconds > 0:
        c_client.set(cache_key, json.dumps(out, separators=(",", ":")), ttl_seconds=int(cache_ttl_seconds))
    return out


def fetch_video_details(
    video_ids: list[str],
    *,
    api_key: str | None = None,
    cache: cache_mod.CacheClient | None = None,
    fetcher=None,
    force_refresh: bool = False,
    requests_counter: list[int] | None = None,
) -> dict[str, dict[str, Any]]:
    """Batch-enrich up to 50 video IDs per `videos.list` call (1 quota unit/batch)."""
    clean_ids = [vid.strip() for vid in video_ids if vid and _VIDEO_ID_RE.match(vid.strip())]
    if not clean_ids:
        return {}

    resolved_key = api_key if api_key is not None else get_api_key()
    if not resolved_key:
        raise YouTubeApiAuthError("YOUTUBE_API_KEY is not configured in backend environment", status_code=503)

    c_client = cache or cache_mod.get_cache()
    details_by_id: dict[str, dict[str, Any]] = {}
    uncached_ids: list[str] = []

    if not force_refresh:
        for vid in clean_ids:
            cached = c_client.get(f"yt:video:{vid}")
            if cached:
                try:
                    parsed = json.loads(cached)
                    if isinstance(parsed, dict):
                        if parsed:
                            details_by_id[vid] = parsed
                        continue
                except Exception:
                    pass
            uncached_ids.append(vid)
    else:
        uncached_ids = list(clean_ids)

    for start in range(0, len(uncached_ids), 50):
        chunk = uncached_ids[start : start + 50]
        payload = _api_get(
            "videos",
            {
                "part": "snippet,contentDetails,status,statistics",
                "id": ",".join(chunk),
            },
            api_key=resolved_key,
            fetcher=fetcher,
            requests_counter=requests_counter,
        )
        chunk_items = [it for it in (payload.get("items") or []) if isinstance(it, dict)]
        returned_ids: set[str] = set()
        for vid_obj in chunk_items:
            vid = str(vid_obj.get("id") or "").strip()
            if vid:
                details_by_id[vid] = vid_obj
                returned_ids.add(vid)
                c_client.set(
                    f"yt:video:{vid}",
                    json.dumps(vid_obj, separators=(",", ":")),
                    ttl_seconds=VIDEOS_CACHE_TTL_SECONDS,
                )
        for missing_vid in chunk:
            if missing_vid not in returned_ids:
                c_client.set(
                    f"yt:video:{missing_vid}",
                    "{}",
                    ttl_seconds=VIDEOS_CACHE_TTL_SECONDS,
                )

    return details_by_id


def _filter_unseen_video_ids(con, candidate_ids: list[str]) -> tuple[list[str], int]:
    """Check `content_items` before calling `videos.list` so already-ingested IDs cost 0 quota."""
    if not candidate_ids:
        return [], 0
    urls = [f"https://www.youtube.com/watch?v={vid}" for vid in candidate_ids]
    ph_urls = ",".join("?" for _ in urls)
    ph_ids = ",".join("?" for _ in candidate_ids)
    rows = con.execute(
        f"SELECT external_id, canonical_url FROM content_items "
        f"WHERE canonical_url IN ({ph_urls}) OR (item_type='youtube_video' AND external_id IN ({ph_ids}))",
        (*urls, *candidate_ids),
    ).fetchall()
    existing_ids: set[str] = set()
    existing_urls: set[str] = set()
    for row in rows:
        if row["external_id"]:
            existing_ids.add(str(row["external_id"]))
        if row["canonical_url"]:
            existing_urls.add(str(row["canonical_url"]))

    unseen: list[str] = []
    deduped = 0
    for vid in candidate_ids:
        canon = f"https://www.youtube.com/watch?v={vid}"
        if vid in existing_ids or canon in existing_urls:
            deduped += 1
        else:
            unseen.append(vid)
    return unseen, deduped


def _build_normalized_video_item(
    video_id: str,
    video_obj: dict[str, Any],
    *,
    playlist_entry: dict[str, Any] | None = None,
    resolved_channel_id: str = "",
    resolved_channel_title: str = "",
    publisher_override: str = "",
    default_language: str = "en",
    attribution_license: str = "",
    fallback_ts: float,
) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    status_obj = video_obj.get("status") or {}
    privacy = str(status_obj.get("privacyStatus") or "public").lower()
    upload_status = str(status_obj.get("uploadStatus") or "processed").lower()
    if privacy in ("private", "privacyStatusUnspecified".lower()) or upload_status in ("deleted", "rejected", "failed"):
        return None, None

    snippet = video_obj.get("snippet") or {}
    cd = video_obj.get("contentDetails") or {}
    stats = video_obj.get("statistics") or {}
    fb = playlist_entry or {}

    title = rss_atom.sanitize_excerpt(snippet.get("title") or fb.get("title"), 240)
    if not title or title.lower() in _UNAVAILABLE_TITLES:
        return None, None

    canon_url = f"https://www.youtube.com/watch?v={video_id}"
    channel_id = str(snippet.get("channelId") or fb.get("channel_id") or resolved_channel_id or "").strip() or None
    channel_title = (
        rss_atom.sanitize_excerpt(
            snippet.get("channelTitle") or fb.get("channel_title") or resolved_channel_title,
            120,
        )
        or (publisher_override.strip() or channel_id or "YouTube")
    )
    pub_name = publisher_override.strip() or channel_title
    attribution = (
        f"{pub_name} ({attribution_license.strip()})"
        if attribution_license.strip()
        else f"YouTube · {pub_name}"
    )
    raw_desc = snippet.get("description") if snippet.get("description") is not None else fb.get("description")
    excerpt = rss_atom.sanitize_excerpt(raw_desc, rss_atom.EXCERPT_MAX_CHARS)
    pub_ts = rss_atom._parse_timestamp(snippet.get("publishedAt") or fb.get("published_at"), fallback_ts)
    thumb = _pick_thumbnail_url(snippet.get("thumbnails") or fb.get("thumbnails"), video_id)
    duration_sec = parse_iso8601_duration(cd.get("duration"))
    lang = _normalize_language(snippet, default_language)
    content_hash = hashlib.sha256(f"youtube:{video_id}".encode("utf-8")).hexdigest()

    item = {
        "item_type": "youtube_video",
        "canonical_url": canon_url,
        "external_id": video_id,
        "content_hash": content_hash,
        "title": title,
        "excerpt": excerpt,
        "language": lang,
        "publisher_name": pub_name,
        "attribution_text": attribution,
        "author": channel_title,
        "channel_id": channel_id,
        "duration_seconds": duration_sec,
        "thumbnail_url": thumb,
        "embeddable": bool(status_obj.get("embeddable", True)),
        "published_at": pub_ts,
    }
    metadata = {
        "video_id": video_id,
        "channel_id": channel_id,
        "channel_title": channel_title,
        "published_at_iso": snippet.get("publishedAt") or fb.get("published_at"),
        "duration_iso": cd.get("duration"),
        "duration_seconds": duration_sec,
        "definition": cd.get("definition"),
        "privacy_status": privacy,
        "embeddable": status_obj.get("embeddable", True),
        "live_broadcast_content": snippet.get("liveBroadcastContent"),
        "tags": (snippet.get("tags") or [])[:15],
        "view_count": stats.get("viewCount"),
        "like_count": stats.get("likeCount"),
        "comment_count": stats.get("commentCount"),
    }
    return item, metadata


def test_connection(
    config: dict[str, Any],
    *,
    api_key: str | None = None,
    cache: cache_mod.CacheClient | None = None,
    fetcher=None,
) -> dict[str, Any]:
    """Validate YouTube Data API key, channel resolution, and uploads playlist visibility."""
    channel_ref = str(
        config.get("resolved_channel_id")
        or config.get("channel_input")
        or config.get("feed_url")
        or ""
    ).strip()
    effective_key = (api_key or str(config.get("api_key") or "")).strip() or None
    if not has_api_key() and not effective_key:
        parsed = parse_channel_reference(channel_ref) if channel_ref else None
        return {
            "ok": False,
            "has_api_key": False,
            "channel_parsed": parsed,
            "detail": "YOUTUBE_API_KEY is not configured in backend environment",
        }
    api_key = effective_key
    requests_counter = [0]
    channel_info = resolve_channel(
        channel_ref,
        api_key=api_key,
        cache=cache,
        fetcher=fetcher,
        force_refresh=True,
        requests_counter=requests_counter,
    )
    playlist_info = fetch_playlist_items(
        channel_info["uploads_playlist_id"],
        max_results=min(5, _normalize_max_results(config.get("max_results"), 5)),
        api_key=api_key,
        cache=cache,
        fetcher=fetcher,
        force_refresh=True,
        requests_counter=requests_counter,
    )
    return {
        "ok": True,
        "has_api_key": True,
        "channel_id": channel_info["channel_id"],
        "uploads_playlist_id": channel_info["uploads_playlist_id"],
        "channel_title": channel_info["channel_title"],
        "sample_video_count": len(playlist_info["entries"]),
        "requests_used": requests_counter[0],
    }


def ingest_channel(
    con,
    *,
    channel_input: str,
    data_source_id: int | None = None,
    run_id: int | None = None,
    publisher_name: str = "",
    default_category: str = "Culture",
    default_language: str = "en",
    attribution_license: str = "",
    resolved_channel_id: str = "",
    uploads_playlist_id: str = "",
    resolved_channel_title: str = "",
    max_results: int = DEFAULT_MAX_RESULTS,
    poll_interval_seconds: int = DEFAULT_POLL_INTERVAL_SECONDS,
    actor_id: int | None = None,
    is_test_data: bool = False,
    api_key: str | None = None,
    cache: cache_mod.CacheClient | None = None,
    fetcher=None,
    force_refresh: bool = False,
    record_operator_run: bool = True,
    now: float | None = None,
) -> dict[str, Any]:
    """Fetch uploads from a YouTube channel via Data API v3, deduplicate, and ingest into Discovery."""
    db.assert_not_in_transaction(con, "youtube_api.ingest_channel")
    started = time.time() if now is None else float(now)
    requests_counter = [0]
    capped_max = _normalize_max_results(max_results)
    poll_secs = _normalize_poll_interval(poll_interval_seconds)

    if resolved_channel_id and uploads_playlist_id:
        channel_info = {
            "channel_id": resolved_channel_id.strip(),
            "uploads_playlist_id": uploads_playlist_id.strip(),
            "channel_title": resolved_channel_title.strip() or publisher_name.strip() or resolved_channel_id.strip(),
            "canonical_url": f"https://www.youtube.com/channel/{resolved_channel_id.strip()}",
            "cache_hit": True,
        }
    else:
        channel_info = resolve_channel(
            channel_input,
            api_key=api_key,
            cache=cache,
            fetcher=fetcher,
            force_refresh=force_refresh,
            requests_counter=requests_counter,
        )

    playlist_data = fetch_playlist_items(
        channel_info["uploads_playlist_id"],
        max_results=capped_max,
        api_key=api_key,
        cache=cache,
        cache_ttl_seconds=min(poll_secs, PLAYLIST_CACHE_TTL_SECONDS) if poll_secs > 0 else 0,
        fetcher=fetcher,
        force_refresh=force_refresh,
        requests_counter=requests_counter,
    )

    entries = playlist_data["entries"]
    skipped_unavailable = int(playlist_data.get("skipped_unavailable") or 0)
    candidate_ids = [e["video_id"] for e in entries]
    entry_map = {e["video_id"]: e for e in entries}

    unseen_ids, pre_deduped = _filter_unseen_video_ids(con, candidate_ids)
    videos_by_id = (
        fetch_video_details(
            unseen_ids,
            api_key=api_key,
            cache=cache,
            fetcher=fetcher,
            force_refresh=force_refresh,
            requests_counter=requests_counter,
        )
        if unseen_ids
        else {}
    )

    parsed_items: list[dict[str, Any]] = []
    archived_videos: list[dict[str, Any]] = []
    for vid in unseen_ids:
        vobj = videos_by_id.get(vid)
        if not vobj:
            skipped_unavailable += 1
            continue
        item, meta = _build_normalized_video_item(
            vid,
            vobj,
            playlist_entry=entry_map.get(vid),
            resolved_channel_id=channel_info["channel_id"],
            resolved_channel_title=channel_info["channel_title"],
            publisher_override=publisher_name,
            default_language=default_language,
            attribution_license=attribution_license,
            fallback_ts=started,
        )
        if item is None:
            skipped_unavailable += 1
            continue
        parsed_items.append(item)
        if meta is not None:
            archived_videos.append(meta)

    archive_payload = {
        "source": SOURCE_KEY,
        "channel": {
            "channel_id": channel_info["channel_id"],
            "uploads_playlist_id": channel_info["uploads_playlist_id"],
            "channel_title": channel_info["channel_title"],
            "canonical_url": channel_info["canonical_url"],
        },
        "playlist_items_seen": len(candidate_ids),
        "pre_deduped": pre_deduped,
        "skipped_unavailable": skipped_unavailable,
        "videos": archived_videos,
    }
    raw_bytes = json.dumps(archive_payload, sort_keys=True, separators=(",", ":")).encode("utf-8")

    ingest_res = rss_atom.ingest_normalized_items(
        con,
        parsed_items=parsed_items,
        feed_url=channel_info["canonical_url"],
        raw_bytes=raw_bytes,
        source_key=SOURCE_KEY,
        feed_kind="youtube_api",
        content_type="application/json",
        data_source_id=data_source_id,
        run_id=run_id,
        default_category=default_category,
        actor_id=actor_id,
        is_test_data=is_test_data,
        http_status=200,
        http_meta_extra={
            "channel_id": channel_info["channel_id"],
            "uploads_playlist_id": channel_info["uploads_playlist_id"],
            "requests_used": requests_counter[0],
            "pre_deduped": pre_deduped,
            "skipped_unavailable": skipped_unavailable,
        },
        revision_reason="Ingested via YouTube Data API v3",
        now=started,
    )

    total_deduped = int(ingest_res["items_deduped"]) + pre_deduped
    result = {
        **ingest_res,
        "items_seen": len(candidate_ids),
        "items_deduped": total_deduped,
        "items_skipped_unavailable": skipped_unavailable,
        "requests_used": requests_counter[0],
        "channel": channel_info,
        "videos_metadata": archived_videos,
    }

    if record_operator_run:
        ended = time.time()
        today = dt.datetime.fromtimestamp(ended, tz=dt.timezone.utc).strftime("%Y-%m-%d")
        if data_source_id is not None:
            src_row = con.execute(
                "SELECT requests_used_today, request_day FROM data_sources WHERE id=?",
                (data_source_id,),
            ).fetchone()
            prev_used = (
                int(src_row["requests_used_today"] or 0)
                if src_row and src_row["request_day"] == today
                else 0
            )
            con.execute(
                "INSERT INTO sync_runs (source_id, job_type, started, ended, outcome, http_status, requests_used, records_changed) "
                "VALUES (?, 'operator-youtube-ingest', ?, ?, 'success', 200, ?, ?)",
                (data_source_id, started, ended, requests_counter[0], result["items_created"]),
            )
            con.execute(
                "UPDATE data_sources SET health='healthy', last_success=?, last_error=NULL, "
                "requests_used_today=?, request_day=?, updated=? WHERE id=?",
                (ended, prev_used + requests_counter[0], today, ended, data_source_id),
            )
        else:
            runner.record_operator_sync_run(
                con,
                source_key=SOURCE_KEY,
                job_type="operator-youtube-ingest",
                started=started,
                outcome="success",
                records_changed=result["items_created"],
                http_status=200,
                requests_used=requests_counter[0],
            )
    return result


def sync_config_with_resolved_channel(
    con,
    *,
    source_id: int,
    config: dict[str, Any],
    channel_info: dict[str, Any],
    secret_key: str,
) -> dict[str, Any]:
    """Persist resolved channel ID & uploads playlist ID back into encrypted source config."""
    updated = {
        **config,
        "resolved_channel_id": channel_info["channel_id"],
        "uploads_playlist_id": channel_info["uploads_playlist_id"],
        "resolved_channel_title": channel_info["channel_title"],
        "feed_url": config.get("feed_url") or channel_info["canonical_url"],
    }
    if not str(updated.get("publisher_name") or "").strip():
        updated["publisher_name"] = channel_info["channel_title"]
    if (
        updated.get("resolved_channel_id") != config.get("resolved_channel_id")
        or updated.get("uploads_playlist_id") != config.get("uploads_playlist_id")
        or updated.get("resolved_channel_title") != config.get("resolved_channel_title")
    ):
        con.execute(
            "UPDATE data_sources SET config_encrypted=?, updated=? WHERE id=?",
            (connectors.encrypt_config(updated, secret_key), time.time(), source_id),
        )
    return updated


def run_scheduled_poll(
    con,
    source_row,
    job_row,
    config: dict[str, Any],
    *,
    secret_key: str,
    api_key: str | None = None,
    fetcher=None,
) -> dict[str, Any]:
    """Runner callback invoked by `runner.run_source_job` for scheduled background YouTube polling."""
    channel_input = str(
        config.get("channel_input")
        or config.get("feed_url")
        or config.get("resolved_channel_id")
        or ""
    ).strip()
    poll_secs = _normalize_poll_interval(
        config.get("poll_interval_seconds"),
        int(job_row["schedule_seconds"] or DEFAULT_POLL_INTERVAL_SECONDS),
    )
    max_results = _normalize_max_results(config.get("max_results"), DEFAULT_MAX_RESULTS)
    effective_key = (api_key or str(config.get("api_key") or "")).strip() or None

    res = ingest_channel(
        con,
        channel_input=channel_input,
        data_source_id=int(source_row["id"]),
        publisher_name=str(config.get("publisher_name") or ""),
        default_category=str(config.get("default_category") or "Culture"),
        default_language=str(config.get("language") or "en"),
        attribution_license=str(config.get("attribution_license") or ""),
        resolved_channel_id=str(config.get("resolved_channel_id") or ""),
        uploads_playlist_id=str(config.get("uploads_playlist_id") or ""),
        resolved_channel_title=str(config.get("resolved_channel_title") or ""),
        max_results=max_results,
        poll_interval_seconds=poll_secs,
        is_test_data=False,
        api_key=effective_key,
        fetcher=fetcher,
        force_refresh=False,
        record_operator_run=False,
    )
    with db.tx(con):
        sync_config_with_resolved_channel(
            con,
            source_id=int(source_row["id"]),
            config=config,
            channel_info=res["channel"],
            secret_key=secret_key,
        )
    return {
        "requests_used": int(res.get("requests_used") or 0),
        "records_changed": int(res.get("items_created") or 0),
        "next_interval": poll_secs if poll_secs > 0 else DEFAULT_POLL_INTERVAL_SECONDS,
        "http_status": 200,
    }
