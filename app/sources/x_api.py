"""Official X (Twitter) API v2 connector & compliance sync for eSokoko Discovery (Stage 4).

Design & compliance invariants:
- Official pay-per-use X API v2 (`https://api.x.com/2`) only; zero scraping.
- Reads `X_BEARER_TOKEN` (fallback `TWITTER_BEARER_TOKEN`) strictly from server-side env.
  Never stores or exposes the token in DB configs, raw_payloads, logs, or API responses.
- Enforces incremental `since_id` cursoring so already-ingested posts are never re-fetched.
- Enforces 24h UTC resource deduplication in `app.cache` so repeated reads are never double-billed.
- Records every unique billed read in `ai_usage_ledger` (`service='x_api'`):
  - Post read: `$0.005` per unique post returned
  - User/profile read: `$0.010` per unique profile returned
- Enforces a hard monthly credit cap (`X_MONTHLY_BUDGET_USD`); halts cleanly with HTTP 429
  (`is_quota_exhausted=True`) before exceeding budget.
- Deletion/suspension sync (`sync_deletions`) marks removed/suspended posts `deleted_upstream=1`,
  retracts empty parent clusters, logs `content_revisions`, and records `agent_jobs (x_sync_deletes)`.
- Strict AI exclusion: `is_ai_eligible()` always returns `False` for `x_post` items — X content
  is strictly excluded from AI model training, fine-tuning, and unauthorized LLM summarization.
"""
from __future__ import annotations

import datetime as dt
import hashlib
import json
import os
import re
import time
from typing import Any
from urllib.parse import urlencode, urlparse

from .. import cache as cache_mod, connectors, db_core as db
from . import rss_atom

SOURCE_KEY = "x_api"
X_API_BASE = "https://api.x.com/2"
USER_AGENT = rss_atom.USER_AGENT

POST_READ_USD = 0.005
PROFILE_READ_USD = 0.010

DEFAULT_MONTHLY_BUDGET_USD = 12.0
DEFAULT_POLL_INTERVAL_SECONDS = 1800
MIN_POLL_INTERVAL_SECONDS = 300
MAX_POLL_INTERVAL_SECONDS = 86400
DEFAULT_DELETE_SYNC_INTERVAL_SECONDS = 3600
DEFAULT_MAX_RESULTS = 10
MIN_MAX_RESULTS = 5
MAX_RESULTS_LIMIT = 100
DELETE_SYNC_BATCH_SIZE = 100
PROFILE_CACHE_TTL_SECONDS = 86400
DEDUP_CACHE_TTL_SECONDS = 86400

ALLOWED_X_WEB_HOSTS = frozenset({"x.com", "www.x.com", "mobile.x.com", "twitter.com", "www.twitter.com", "mobile.twitter.com"})
ALLOWED_X_API_HOSTS = frozenset({"api.x.com"})
_HANDLE_RE = re.compile(r"^[A-Za-z0-9_]{1,15}$")
_NUMERIC_ID_RE = re.compile(r"^\d{1,30}$")
_RESERVED_PATHS = frozenset({"home", "explore", "notifications", "messages", "i", "search", "settings", "compose", "intent", "share"})
_DELETED_ERROR_MARKERS = (
    "not found",
    "not-found",
    "deleted",
    "suspended",
    "forbidden",
    "not authorized",
    "authorization error",
    "disallowed-resource",
    "resource-not-found",
)
_BEARER_RE = re.compile(r"(Bearer\s+)[A-Za-z0-9._~+/=-]+", re.IGNORECASE)


class XApiError(ValueError):
    """Base error raised for X API validation, configuration, or HTTP failures."""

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


class XApiAuthError(XApiError):
    """Raised when X_BEARER_TOKEN is missing, invalid, or rejected."""

    def __init__(self, message: str = "X API authentication failed", **kwargs):
        kwargs.setdefault("status_code", 503)
        super().__init__(message, **kwargs)


class XBudgetExceededError(XApiError):
    """Raised when the hard monthly X API spend cap or upstream rate limit is reached."""

    def __init__(self, message: str = "Monthly X API budget cap reached; polling paused", **kwargs):
        kwargs.setdefault("status_code", 429)
        kwargs.setdefault("reason", "budget_exceeded")
        kwargs["is_quota_exhausted"] = True
        super().__init__(message, **kwargs)


class XAccountNotFoundError(XApiError):
    """Raised when an X handle or user ID does not resolve to an active account."""

    def __init__(self, message: str = "X account not found or unavailable", **kwargs):
        kwargs.setdefault("status_code", 404)
        kwargs.setdefault("reason", "user_not_found")
        super().__init__(message, **kwargs)


def get_bearer_token(env=None) -> str:
    src = env if env is not None else os.environ
    return (
        (src.get("X_BEARER_TOKEN") or "").strip()
        or (src.get("TWITTER_BEARER_TOKEN") or "").strip()
    )


def has_bearer_token(env=None) -> bool:
    return bool(get_bearer_token(env))


def get_monthly_budget_usd(env=None) -> float:
    src = env if env is not None else os.environ
    raw = (src.get("X_MONTHLY_BUDGET_USD") or "").strip()
    if not raw:
        return DEFAULT_MONTHLY_BUDGET_USD
    try:
        val = float(raw)
        return max(0.0, val)
    except ValueError:
        return DEFAULT_MONTHLY_BUDGET_USD


def _redact_secret(text: str, token: str = "") -> str:
    cleaned = str(text or "")
    if token and len(token) >= 6:
        cleaned = cleaned.replace(token, "[REDACTED]")
    cleaned = _BEARER_RE.sub(r"\1[REDACTED]", cleaned)
    return cleaned[:400]


def _normalize_poll_interval(value: int | None, default: int = DEFAULT_POLL_INTERVAL_SECONDS) -> int:
    if value is None:
        return max(MIN_POLL_INTERVAL_SECONDS, min(MAX_POLL_INTERVAL_SECONDS, int(default)))
    v = int(value)
    if v == 0:
        return 0
    return max(MIN_POLL_INTERVAL_SECONDS, min(MAX_POLL_INTERVAL_SECONDS, v))


def _normalize_max_results(value: int | None, default: int = DEFAULT_MAX_RESULTS) -> int:
    try:
        v = int(value if value is not None else default)
    except (TypeError, ValueError):
        v = default
    return max(MIN_MAX_RESULTS, min(MAX_RESULTS_LIMIT, v))


def _month_start_ts(now: float | None = None) -> float:
    ts = time.time() if now is None else float(now)
    d = dt.datetime.fromtimestamp(ts, tz=dt.timezone.utc).replace(
        day=1, hour=0, minute=0, second=0, microsecond=0
    )
    return d.timestamp()


def _utc_day(now: float | None = None) -> str:
    ts = time.time() if now is None else float(now)
    return dt.datetime.fromtimestamp(ts, tz=dt.timezone.utc).strftime("%Y-%m-%d")


def _safe_https_url(raw_url: str | None) -> str | None:
    if not raw_url:
        return None
    u = str(raw_url).strip()
    if not u.startswith("https://"):
        return None
    parsed = urlparse(u)
    if parsed.scheme != "https" or not parsed.hostname:
        return None
    return u[:500]


def is_ai_eligible(item: dict[str, Any] | Any) -> bool:
    """Strictly exclude X (Twitter) posts from AI model training and unauthorized LLM pipelines."""
    if item is None:
        return False
    if isinstance(item, dict):
        item_type = str(item.get("item_type") or "")
        canon = str(item.get("canonical_url") or "")
    else:
        try:
            item_type = str(item["item_type"] or "")
        except Exception:
            item_type = ""
        try:
            canon = str(item["canonical_url"] or "")
        except Exception:
            canon = ""
    if item_type == "x_post":
        return False
    if canon:
        host = (urlparse(canon).hostname or "").lower()
        if host in ALLOWED_X_WEB_HOSTS:
            return False
    return True


def filter_ai_eligible_items(items: list[Any]) -> list[Any]:
    """Return only items legally eligible for AI assistance (excludes all X posts)."""
    return [it for it in items if is_ai_eligible(it)]


def parse_account_reference(raw_input: str) -> dict[str, str]:
    """Parse @handle, handle, x.com/twitter.com profile URL, or numeric X user ID safely."""
    raw = (raw_input or "").strip()
    if not raw:
        raise XApiError("X handle, profile URL, or numeric user ID is required")

    if raw.startswith("http://"):
        raise XApiError("X profile URL must use HTTPS")

    if raw.startswith("https://"):
        parsed = urlparse(raw)
        host = (parsed.hostname or "").lower()
        if parsed.scheme != "https" or host not in ALLOWED_X_WEB_HOSTS:
            raise XApiError("Only official https://x.com or https://twitter.com profile URLs are allowed")
        segments = [seg for seg in (parsed.path or "").split("/") if seg]
        if not segments:
            raise XApiError("X profile URL must include an @handle path")
        first = segments[0].lstrip("@")
        if first.lower() in _RESERVED_PATHS or not _HANDLE_RE.match(first):
            raise XApiError("Invalid X handle in profile URL")
        return {
            "kind": "username",
            "value": first,
            "user_id": "",
            "username": first,
            "canonical_input": f"https://x.com/{first}",
        }

    if _NUMERIC_ID_RE.match(raw):
        return {
            "kind": "user_id",
            "value": raw,
            "user_id": raw,
            "username": "",
            "canonical_input": f"https://x.com/i/user/{raw}",
        }

    candidate = raw.lstrip("@").strip()
    if not _HANDLE_RE.match(candidate) or candidate.lower() in _RESERVED_PATHS:
        raise XApiError("Enter a valid X @handle (1-15 letters, digits, or underscores), numeric ID, or x.com URL")
    return {
        "kind": "username",
        "value": candidate,
        "user_id": "",
        "username": candidate,
        "canonical_input": f"https://x.com/{candidate}",
    }


def _parse_iso_ts(raw_ts: str | None, fallback: float | None = None) -> float:
    ts_fallback = time.time() if fallback is None else float(fallback)
    if not raw_ts:
        return ts_fallback
    try:
        cleaned = str(raw_ts).strip().replace("Z", "+00:00")
        return dt.datetime.fromisoformat(cleaned).timestamp()
    except Exception:
        return ts_fallback


def _build_api_url(endpoint: str, params: dict[str, Any] | None = None) -> str:
    ep = "/" + endpoint.lstrip("/")
    url = f"{X_API_BASE}{ep}"
    if params:
        clean_params = {k: str(v) for k, v in params.items() if v is not None and v != ""}
        if clean_params:
            url = f"{url}?{urlencode(clean_params)}"
    parsed = urlparse(url)
    if parsed.scheme != "https" or (parsed.hostname or "").lower() not in ALLOWED_X_API_HOSTS:
        raise XApiError("Blocked outbound URL outside official api.x.com")
    return url


def _x_get(
    endpoint: str,
    *,
    params: dict[str, Any] | None = None,
    bearer_token: str = "",
    fetcher=None,
    timeout: float = 15.0,
) -> tuple[dict[str, Any], int]:
    token = (bearer_token or get_bearer_token()).strip()
    if not token:
        raise XApiAuthError(
            "X_BEARER_TOKEN is not configured on the backend server",
            status_code=503,
            reason="missing_token",
        )
    url = _build_api_url(endpoint, params)
    headers = {
        "Authorization": f"Bearer {token}",
        "User-Agent": USER_AGENT,
        "Accept": "application/json",
    }
    do_fetch = fetcher or connectors.fetch_safe
    try:
        resp = do_fetch(url, headers=headers, timeout=timeout)
    except XApiError:
        raise
    except Exception as exc:
        raise XApiError(
            f"X API request failed: {_redact_secret(str(exc), token)}",
            status_code=502,
            reason="network_error",
            requests_used=1,
        )

    status = int(getattr(resp, "status_code", 502))
    try:
        data = resp.json() if getattr(resp, "content", b"") else {}
    except Exception:
        data = {}

    if status == 401 or status == 403:
        detail = _redact_secret(
            (data.get("detail") if isinstance(data, dict) else "")
            or (data.get("title") if isinstance(data, dict) else "")
            or "Unauthorized",
            token,
        )
        raise XApiAuthError(
            f"X API authentication error ({status}): {detail}",
            status_code=503 if status == 401 else 403,
            reason="auth_error",
            requests_used=1,
        )
    if status == 429:
        raise XBudgetExceededError(
            "X API rate limit or credit cap reached; polling paused",
            status_code=429,
            reason="rate_limited",
            requests_used=1,
        )
    if status == 404:
        raise XAccountNotFoundError(
            "X resource not found",
            status_code=404,
            reason="not_found",
            requests_used=1,
        )
    if status >= 400:
        detail = _redact_secret(
            (data.get("detail") if isinstance(data, dict) else "")
            or (data.get("title") if isinstance(data, dict) else "")
            or f"HTTP {status}",
            token,
        )
        raise XApiError(
            f"X API returned HTTP {status}: {detail}",
            status_code=502 if status >= 500 else 400,
            reason="http_error",
            requests_used=1,
        )
    return (data if isinstance(data, dict) else {}), status


def get_monthly_usage_summary(con, *, budget_usd: float | None = None, now: float | None = None) -> dict[str, Any]:
    """Return current UTC calendar month X API spend & read counts from `ai_usage_ledger`."""
    cap = get_monthly_budget_usd() if budget_usd is None else max(0.0, float(budget_usd))
    month_start = _month_start_ts(now)
    rows = con.execute(
        "SELECT model_or_endpoint, COALESCE(SUM(input_tokens_or_units), 0) AS units, "
        "COALESCE(SUM(estimated_usd), 0.0) AS spend "
        "FROM ai_usage_ledger WHERE service='x_api' AND created_at >= ? "
        "GROUP BY model_or_endpoint",
        (month_start,),
    ).fetchall()
    total_spend = 0.0
    posts_read = 0
    profiles_read = 0
    other_units = 0
    for r in rows:
        ep = str(r["model_or_endpoint"] or "")
        units = int(r["units"] or 0)
        spend = float(r["spend"] or 0.0)
        total_spend += spend
        if "users" in ep and "tweets" not in ep:
            profiles_read += units
        elif "tweets" in ep:
            posts_read += units
        else:
            other_units += units
    return {
        "month_start_ts": month_start,
        "monthly_spend_usd": round(total_spend, 6),
        "monthly_cap_usd": round(cap, 2),
        "remaining_usd": round(max(0.0, cap - total_spend), 6),
        "budget_exhausted": bool(cap <= 0 or total_spend >= cap - 1e-9),
        "posts_read_month": posts_read,
        "profiles_read_month": profiles_read,
        "other_units_month": other_units,
    }


def _check_budget_available(
    con,
    *,
    estimated_cost_usd: float,
    budget_usd: float | None = None,
    now: float | None = None,
) -> dict[str, Any]:
    summary = get_monthly_usage_summary(con, budget_usd=budget_usd, now=now)
    cap = summary["monthly_cap_usd"]
    spent = summary["monthly_spend_usd"]
    if cap <= 0 or spent + max(0.0, estimated_cost_usd) > cap + 1e-9:
        raise XBudgetExceededError(
            f"Monthly X API budget cap reached (${spent:.3f} / ${cap:.2f}); polling paused",
            status_code=429,
            reason="budget_exceeded",
        )
    return summary


def _record_usage_ledger(
    con,
    *,
    endpoint: str,
    units: int,
    unit_cost_usd: float,
    job_id: int | None = None,
    now: float | None = None,
) -> float:
    if units <= 0:
        return 0.0
    ts = time.time() if now is None else float(now)
    cost = round(units * unit_cost_usd, 6)
    con.execute(
        "INSERT INTO ai_usage_ledger "
        "(service, model_or_endpoint, input_tokens_or_units, output_tokens, estimated_usd, job_id, created_at) "
        "VALUES ('x_api', ?, ?, 0, ?, ?, ?)",
        (endpoint[:120], int(units), cost, job_id, ts),
    )
    return cost


def _count_unseen_resource_ids(
    cache,
    *,
    kind: str,
    resource_ids: list[str],
    now: float | None = None,
) -> list[str]:
    """Filter IDs not yet seen in the current UTC 24h billing dedup window."""
    if not resource_ids:
        return []
    day = _utc_day(now)
    unseen: list[str] = []
    seen_local: set[str] = set()
    for rid in resource_ids:
        rid_s = str(rid or "").strip()
        if not rid_s or rid_s in seen_local:
            continue
        seen_local.add(rid_s)
        ckey = f"x:seen:{kind}:{day}:{rid_s}"
        if cache is None or not cache.get(ckey):
            unseen.append(rid_s)
    return unseen


def _mark_seen_resource_ids(cache, *, kind: str, resource_ids: list[str], now: float | None = None) -> None:
    if cache is None or not resource_ids:
        return
    day = _utc_day(now)
    for rid in resource_ids:
        rid_s = str(rid or "").strip()
        if rid_s:
            cache.set(f"x:seen:{kind}:{day}:{rid_s}", "1", ttl_seconds=DEDUP_CACHE_TTL_SECONDS)


def _format_user_payload(user_obj: dict[str, Any]) -> dict[str, Any]:
    uid = str(user_obj.get("id") or "").strip()
    username = str(user_obj.get("username") or "").strip().lstrip("@")
    name = str(user_obj.get("name") or username or uid).strip()
    if not uid or not username:
        raise XAccountNotFoundError("X API returned incomplete account metadata")
    return {
        "user_id": uid,
        "username": username,
        "name": name,
        "profile_image_url": _safe_https_url(user_obj.get("profile_image_url")),
        "verified": bool(user_obj.get("verified")),
        "canonical_url": f"https://x.com/{username}",
    }


def resolve_user(
    account_input: str,
    *,
    bearer_token: str = "",
    cache=None,
    fetcher=None,
    con=None,
    budget_usd: float | None = None,
    job_id: int | None = None,
    now: float | None = None,
) -> dict[str, Any]:
    """Resolve an X @handle, URL, or numeric user ID via official API v2 (24h cached)."""
    parsed = parse_account_reference(account_input)
    c = cache if cache is not None else cache_mod.get_cache()
    cache_key = f"x:profile:{parsed['kind']}:{parsed['value'].lower()}"
    cached_raw = c.get(cache_key) if c is not None else None
    if cached_raw:
        try:
            cached_obj = json.loads(cached_raw)
            if isinstance(cached_obj, dict) and cached_obj.get("user_id") and cached_obj.get("username"):
                return {**cached_obj, "requests_used": 0, "billed_usd": 0.0, "cache_hit": True}
        except Exception:
            pass

    if con is not None:
        _check_budget_available(con, estimated_cost_usd=PROFILE_READ_USD, budget_usd=budget_usd, now=now)

    endpoint = (
        f"/users/{parsed['value']}"
        if parsed["kind"] == "user_id"
        else f"/users/by/username/{parsed['value']}"
    )
    payload, _status = _x_get(
        endpoint,
        params={"user.fields": "id,name,username,profile_image_url,verified"},
        bearer_token=bearer_token,
        fetcher=fetcher,
    )
    user_data = payload.get("data")
    if not isinstance(user_data, dict) or not user_data.get("id"):
        raise XAccountNotFoundError(f"X account not found: {account_input}")
    info = _format_user_payload(user_data)

    billed_usd = 0.0
    if con is not None:
        unseen = _count_unseen_resource_ids(c, kind="user", resource_ids=[info["user_id"]], now=now)
        if unseen:
            billed_usd = _record_usage_ledger(
                con,
                endpoint="users/by/username" if parsed["kind"] == "username" else "users/id",
                units=len(unseen),
                unit_cost_usd=PROFILE_READ_USD,
                job_id=job_id,
                now=now,
            )
            _mark_seen_resource_ids(c, kind="user", resource_ids=unseen, now=now)

    serialized = json.dumps(info, sort_keys=True, separators=(",", ":"))
    if c is not None:
        c.set(cache_key, serialized, ttl_seconds=PROFILE_CACHE_TTL_SECONDS)
        c.set(f"x:profile:username:{info['username'].lower()}", serialized, ttl_seconds=PROFILE_CACHE_TTL_SECONDS)
        c.set(f"x:profile:user_id:{info['user_id']}", serialized, ttl_seconds=PROFILE_CACHE_TTL_SECONDS)
    return {**info, "requests_used": 1, "billed_usd": billed_usd, "cache_hit": False}


def _max_numeric_id(ids: list[str], current: str = "") -> str:
    best_int = int(current) if current and _NUMERIC_ID_RE.match(current) else 0
    best_str = str(current) if best_int > 0 else ""
    for raw in ids:
        s = str(raw or "").strip()
        if _NUMERIC_ID_RE.match(s):
            val = int(s)
            if val > best_int:
                best_int = val
                best_str = s
    return best_str


def _build_title_from_text(text: str, username: str) -> str:
    first_line = " ".join((text or "").strip().splitlines()[:1]).strip()
    if not first_line:
        return f"Post by @{username}"
    if len(first_line) <= 110:
        return first_line
    cut = first_line[:107].rsplit(" ", 1)[0].strip()
    return (cut or first_line[:107]) + "..."


def _normalize_tweet_item(
    tweet: dict[str, Any],
    *,
    user_info: dict[str, Any],
    media_map: dict[str, dict[str, Any]],
    default_language: str = "en",
    publisher_override: str = "",
    fallback_ts: float | None = None,
) -> dict[str, Any] | None:
    tid = str(tweet.get("id") or "").strip()
    text = str(tweet.get("text") or "").strip()
    if not tid or not _NUMERIC_ID_RE.match(tid) or not text:
        return None

    username = user_info["username"]
    display_name = (publisher_override or user_info.get("name") or f"@{username}").strip()
    canon_url = f"https://x.com/{username}/status/{tid}"
    from .. import discovery_text

    excerpt = discovery_text.clean_discovery_text(text, max_len=rss_atom.EXCERPT_MAX_CHARS)
    cleaned_line = discovery_text.clean_discovery_title(text.splitlines()[0] if text else "", max_len=110)
    title = cleaned_line or _build_title_from_text(text, username)
    published_at = _parse_iso_ts(tweet.get("created_at"), fallback=fallback_ts)
    lang_raw = str(tweet.get("lang") or default_language or "en").lower().split("-")[0]
    lang = lang_raw if lang_raw in ("en", "fr", "rw") else (default_language if default_language in ("en", "fr", "rw") else "en")

    thumb_url: str | None = None
    attachments = tweet.get("attachments") or {}
    media_keys = attachments.get("media_keys") if isinstance(attachments, dict) else None
    if isinstance(media_keys, list):
        for mk in media_keys:
            m = media_map.get(str(mk))
            if m:
                candidate = _safe_https_url(m.get("url") or m.get("preview_image_url"))
                if candidate:
                    thumb_url = candidate
                    break

    content_hash = hashlib.sha256(f"x_post:{tid}:{text}".encode("utf-8")).hexdigest()
    attribution = f"Post by @{username} on X · {canon_url}"
    return {
        "item_type": "x_post",
        "canonical_url": canon_url,
        "external_id": tid,
        "content_hash": content_hash,
        "title": title[:240],
        "excerpt": excerpt,
        "language": lang,
        "publisher_name": display_name[:120],
        "attribution_text": attribution[:240],
        "author": f"@{username}"[:100],
        "channel_id": user_info["user_id"],
        "duration_seconds": None,
        "thumbnail_url": thumb_url,
        "published_at": published_at,
    }


def _find_latest_since_id(con, *, user_id: str, username: str) -> str:
    row = con.execute(
        "SELECT external_id FROM content_items "
        "WHERE item_type='x_post' AND (channel_id=? OR LOWER(author)=LOWER(?)) "
        "AND external_id IS NOT NULL ORDER BY LENGTH(external_id) DESC, external_id DESC LIMIT 1",
        (user_id, f"@{username}"),
    ).fetchone()
    if row and row["external_id"] and _NUMERIC_ID_RE.match(str(row["external_id"])):
        return str(row["external_id"])
    return ""


def ingest_account(
    con,
    *,
    account_input: str,
    data_source_id: int | None = None,
    publisher_name: str = "",
    default_category: str = "Economy",
    default_language: str = "en",
    resolved_user_id: str = "",
    resolved_username: str = "",
    resolved_display_name: str = "",
    since_id: str = "",
    max_results: int = DEFAULT_MAX_RESULTS,
    include_replies: bool = False,
    include_retweets: bool = False,
    bearer_token: str = "",
    budget_usd: float | None = None,
    cache=None,
    fetcher=None,
    actor_id: int | None = None,
    is_test_data: bool = False,
    record_operator_run: bool = False,
    job_id: int | None = None,
    now: float | None = None,
) -> dict[str, Any]:
    """Fetch new posts for one official X account with `since_id`, 24h dedup, and budget cap."""
    db.assert_not_in_transaction(con, "x_api.ingest_account")
    ts = time.time() if now is None else float(now)
    c = cache if cache is not None else cache_mod.get_cache()
    token = (bearer_token or get_bearer_token()).strip()
    if not token:
        raise XApiAuthError("X_BEARER_TOKEN is not configured on the backend server")

    requests_used = 0
    total_billed = 0.0
    if resolved_user_id and resolved_username:
        user_info = {
            "user_id": resolved_user_id.strip(),
            "username": resolved_username.strip().lstrip("@"),
            "name": (resolved_display_name or publisher_name or resolved_username).strip(),
            "profile_image_url": None,
            "verified": False,
            "canonical_url": f"https://x.com/{resolved_username.strip().lstrip('@')}",
        }
    else:
        user_res = resolve_user(
            account_input,
            bearer_token=token,
            cache=c,
            fetcher=fetcher,
            con=con,
            budget_usd=budget_usd,
            job_id=job_id,
            now=ts,
        )
        requests_used += int(user_res.get("requests_used", 0))
        total_billed += float(user_res.get("billed_usd", 0.0))
        user_info = {
            "user_id": user_res["user_id"],
            "username": user_res["username"],
            "name": user_res["name"],
            "profile_image_url": user_res.get("profile_image_url"),
            "verified": bool(user_res.get("verified")),
            "canonical_url": user_res["canonical_url"],
        }

    # Always check monthly budget before polling timeline (require room for at least 1 post read)
    _check_budget_available(con, estimated_cost_usd=POST_READ_USD, budget_usd=budget_usd, now=ts)

    cursor = (since_id or "").strip()
    if not cursor or not _NUMERIC_ID_RE.match(cursor):
        cursor = _find_latest_since_id(con, user_id=user_info["user_id"], username=user_info["username"])

    limit = _normalize_max_results(max_results, DEFAULT_MAX_RESULTS)
    excludes: list[str] = []
    if not include_replies:
        excludes.append("replies")
    if not include_retweets:
        excludes.append("retweets")

    params: dict[str, Any] = {
        "max_results": limit,
        "tweet.fields": "created_at,lang,author_id,public_metrics,entities,attachments,referenced_tweets",
        "expansions": "author_id,attachments.media_keys",
        "media.fields": "url,preview_image_url,type",
    }
    if cursor:
        params["since_id"] = cursor
    if excludes:
        params["exclude"] = ",".join(excludes)

    payload, http_status = _x_get(
        f"/users/{user_info['user_id']}/tweets",
        params=params,
        bearer_token=token,
        fetcher=fetcher,
    )
    requests_used += 1

    raw_tweets = payload.get("data") if isinstance(payload.get("data"), list) else []
    includes = payload.get("includes") if isinstance(payload.get("includes"), dict) else {}
    media_list = includes.get("media") if isinstance(includes.get("media"), list) else []
    media_map = {str(m["media_key"]): m for m in media_list if isinstance(m, dict) and m.get("media_key")}

    # Dedup post IDs inside 24h UTC window before billing `ai_usage_ledger`
    returned_ids = [str(tw.get("id") or "").strip() for tw in raw_tweets if isinstance(tw, dict) and tw.get("id")]
    unseen_ids = _count_unseen_resource_ids(c, kind="post", resource_ids=returned_ids, now=ts)
    if unseen_ids:
        total_billed += _record_usage_ledger(
            con,
            endpoint="users/tweets",
            units=len(unseen_ids),
            unit_cost_usd=POST_READ_USD,
            job_id=job_id,
            now=ts,
        )
        _mark_seen_resource_ids(c, kind="post", resource_ids=unseen_ids, now=ts)

    normalized_items: list[dict[str, Any]] = []
    for tw in raw_tweets:
        if not isinstance(tw, dict):
            continue
        norm = _normalize_tweet_item(
            tw,
            user_info=user_info,
            media_map=media_map,
            default_language=default_language,
            publisher_override=publisher_name,
            fallback_ts=ts,
        )
        if norm:
            normalized_items.append(norm)

    meta = payload.get("meta") if isinstance(payload.get("meta"), dict) else {}
    next_since_id = _max_numeric_id(
        [str(meta.get("newest_id") or ""), *returned_ids],
        current=cursor,
    )

    safe_raw = json.dumps(
        {
            "account": user_info["username"],
            "user_id": user_info["user_id"],
            "since_id": cursor or None,
            "newest_id": next_since_id or None,
            "returned_count": len(raw_tweets),
            "billed_unique_posts": len(unseen_ids),
            "posts": [
                {
                    "id": it["external_id"],
                    "url": it["canonical_url"],
                    "published_at": it["published_at"],
                    "excerpt": it["excerpt"],
                }
                for it in normalized_items
            ],
        },
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")

    ingest_res = rss_atom.ingest_normalized_items(
        con,
        parsed_items=normalized_items,
        raw_bytes=safe_raw,
        feed_url=user_info["canonical_url"],
        source_key=f"x_api_{user_info['username'].lower()}"[:60],
        feed_kind="x_api",
        data_source_id=data_source_id,
        default_category=default_category,
        http_status=http_status,
        content_type="application/json",
        http_meta_extra={
            "connector": SOURCE_KEY,
            "user_id": user_info["user_id"],
            "username": user_info["username"],
            "since_id": cursor or None,
            "newest_id": next_since_id or None,
            "billed_unique_posts": len(unseen_ids),
            "billed_usd": round(total_billed, 6),
        },
        actor_id=actor_id,
        is_test_data=is_test_data,
        revision_reason=f"Ingested X posts from @{user_info['username']} via official API v2",
        now=ts,
    )

    if record_operator_run and data_source_id is not None:
        con.execute(
            "INSERT INTO sync_runs "
            "(source_id, job_type, started, ended, outcome, http_status, requests_used, records_changed) "
            "VALUES (?, 'operator-x-ingest', ?, ?, 'success', ?, ?, ?)",
            (data_source_id, ts, time.time(), http_status, requests_used, ingest_res["items_created"]),
        )
        con.execute(
            "UPDATE data_sources SET health='healthy', last_success=?, last_error=NULL, updated=? WHERE id=?",
            (time.time(), time.time(), data_source_id),
        )

    usage = get_monthly_usage_summary(con, budget_usd=budget_usd, now=ts)
    return {
        **ingest_res,
        "account": user_info,
        "since_id_used": cursor or None,
        "newest_since_id": next_since_id or None,
        "requests_used": requests_used,
        "billed_unique_posts": len(unseen_ids),
        "billed_usd": round(total_billed, 6),
        "ai_training_allowed": False,
        "usage": usage,
    }


def sync_config_with_resolved_account(
    con,
    *,
    source_id: int,
    config: dict[str, Any],
    account_info: dict[str, Any],
    newest_since_id: str | None = None,
    secret_key: str,
) -> dict[str, Any]:
    """Persist resolved X user_id/username and incremental `since_id` without ever storing secrets."""
    updated = dict(config)
    changed = False
    if account_info.get("user_id") and updated.get("resolved_user_id") != account_info["user_id"]:
        updated["resolved_user_id"] = account_info["user_id"]
        changed = True
    if account_info.get("username") and updated.get("resolved_username") != account_info["username"]:
        updated["resolved_username"] = account_info["username"]
        changed = True
    if account_info.get("name") and updated.get("resolved_display_name") != account_info["name"]:
        updated["resolved_display_name"] = account_info["name"]
        changed = True
    if account_info.get("canonical_url") and updated.get("feed_url") != account_info["canonical_url"]:
        updated["feed_url"] = account_info["canonical_url"]
        changed = True
    if newest_since_id and _NUMERIC_ID_RE.match(str(newest_since_id)):
        best = _max_numeric_id([str(newest_since_id)], current=str(updated.get("since_id") or ""))
        if best and best != updated.get("since_id"):
            updated["since_id"] = best
            changed = True
    if updated.get("ai_training_allowed") is not False:
        updated["ai_training_allowed"] = False
        changed = True

    if changed:
        enc = connectors.encrypt_config(updated, secret_key)
        con.execute(
            "UPDATE data_sources SET config_encrypted=?, updated=? WHERE id=?",
            (enc, time.time(), source_id),
        )
    return updated


def _error_marks_deleted(err_obj: dict[str, Any]) -> bool:
    combined = " ".join(
        str(err_obj.get(k) or "")
        for k in ("type", "title", "detail", "parameter")
    ).lower()
    return any(marker in combined for marker in _DELETED_ERROR_MARKERS)


def sync_deletions(
    con,
    *,
    bearer_token: str = "",
    budget_usd: float | None = None,
    cache=None,
    fetcher=None,
    actor_id: int | None = None,
    batch_size: int = DELETE_SYNC_BATCH_SIZE,
    now: float | None = None,
) -> dict[str, Any]:
    """Verify active X posts still exist upstream; mark deleted/suspended posts immediately.

    Records an `agent_jobs` (`x_sync_deletes`) audit entry, logs `content_revisions`
    for every retracted item, and retracts parent clusters left with zero active items.
    """
    db.assert_not_in_transaction(con, "x_api.sync_deletions")
    ts = time.time() if now is None else float(now)
    c = cache if cache is not None else cache_mod.get_cache()
    token = (bearer_token or get_bearer_token()).strip()
    if not token:
        raise XApiAuthError("X_BEARER_TOKEN is not configured on the backend server")

    with db.tx(con):
        job_id = int(
            con.execute(
                "INSERT INTO agent_jobs "
                "(job_type, payload_json, status, attempts, max_attempts, run_after, error, provider, model_version, created_at, updated_at) "
                "VALUES ('x_sync_deletes', ?, 'running', 1, 3, ?, NULL, 'x_api', 'v2', ?, ?)",
                (json.dumps({"batch_size": int(batch_size)}), ts, ts, ts),
            ).lastrowid
        )

    active_rows = con.execute(
        "SELECT id, external_id, cluster_id, canonical_url FROM content_items "
        "WHERE item_type='x_post' AND deleted_upstream=0 AND external_id IS NOT NULL "
        "ORDER BY id ASC"
    ).fetchall()

    if not active_rows:
        con.execute(
            "UPDATE agent_jobs SET status='completed', updated_at=? WHERE id=?",
            (time.time(), job_id),
        )
        return {
            "job_id": job_id,
            "checked": 0,
            "deleted_count": 0,
            "retracted_cluster_ids": [],
            "requests_used": 0,
            "billed_usd": 0.0,
        }

    by_ext_id: dict[str, list[Any]] = {}
    for row in active_rows:
        eid = str(row["external_id"] or "").strip()
        if eid and _NUMERIC_ID_RE.match(eid):
            by_ext_id.setdefault(eid, []).append(row)

    all_ids = list(by_ext_id.keys())
    step = max(1, min(DELETE_SYNC_BATCH_SIZE, int(batch_size)))
    requests_used = 0
    total_billed = 0.0
    deleted_ids: list[str] = []
    deleted_item_ids: list[int] = []
    touched_clusters: set[int] = set()

    try:
        for i in range(0, len(all_ids), step):
            chunk = all_ids[i : i + step]
            _check_budget_available(con, estimated_cost_usd=0.0, budget_usd=budget_usd, now=ts)

            payload, _status = _x_get(
                "/tweets",
                params={"ids": ",".join(chunk), "tweet.fields": "id"},
                bearer_token=token,
                fetcher=fetcher,
            )
            requests_used += 1

            alive_ids: set[str] = set()
            for item in payload.get("data") or []:
                if isinstance(item, dict) and item.get("id"):
                    alive_ids.add(str(item["id"]))

            # Only bill unique live resources not already seen today
            unseen_alive = _count_unseen_resource_ids(c, kind="post", resource_ids=list(alive_ids), now=ts)
            if unseen_alive:
                total_billed += _record_usage_ledger(
                    con,
                    endpoint="tweets/lookup",
                    units=len(unseen_alive),
                    unit_cost_usd=POST_READ_USD,
                    job_id=job_id,
                    now=ts,
                )
                _mark_seen_resource_ids(c, kind="post", resource_ids=unseen_alive, now=ts)

            error_deleted_ids: set[str] = set()
            for err in payload.get("errors") or []:
                if isinstance(err, dict) and _error_marks_deleted(err):
                    val = str(err.get("value") or err.get("resource_id") or "").strip()
                    if val in chunk:
                        error_deleted_ids.add(val)

            for eid in chunk:
                if eid not in alive_ids or eid in error_deleted_ids:
                    deleted_ids.append(eid)
                    for row in by_ext_id.get(eid, []):
                        item_id = int(row["id"])
                        con.execute(
                            "UPDATE content_items SET deleted_upstream=1, status='retracted' WHERE id=?",
                            (item_id,),
                        )
                        con.execute(
                            "INSERT INTO content_revisions "
                            "(target_type, target_id, action, actor_type, actor_id, before_json, after_json, reason, created_at) "
                            "VALUES ('content_item', ?, 'retract', ?, ?, ?, ?, ?, ?)",
                            (
                                item_id,
                                "human" if actor_id else "system",
                                actor_id,
                                json.dumps({"deleted_upstream": 0, "external_id": eid}),
                                json.dumps({"deleted_upstream": 1, "status": "retracted", "external_id": eid}),
                                "X upstream deletion or account suspension compliance sync",
                                ts,
                            ),
                        )
                        deleted_item_ids.append(item_id)
                        if row["cluster_id"] is not None:
                            touched_clusters.add(int(row["cluster_id"]))

        retracted_clusters: list[int] = []
        for cid in sorted(touched_clusters):
            remaining_active = con.execute(
                "SELECT COUNT(*) FROM content_items "
                "WHERE cluster_id=? AND deleted_upstream=0 AND status NOT IN ('rejected','retracted')",
                (cid,),
            ).fetchone()[0]
            if int(remaining_active or 0) == 0:
                con.execute(
                    "UPDATE story_clusters SET status='retracted', last_updated_at=? WHERE id=? AND status!='retracted'",
                    (ts, cid),
                )
                con.execute(
                    "INSERT INTO content_revisions "
                    "(target_type, target_id, action, actor_type, actor_id, before_json, after_json, reason, created_at) "
                    "VALUES ('cluster', ?, 'retract', ?, ?, NULL, ?, ?, ?)",
                    (
                        cid,
                        "human" if actor_id else "system",
                        actor_id,
                        json.dumps({"status": "retracted"}),
                        "All source items removed by X deletion compliance sync",
                        ts,
                    ),
                )
                retracted_clusters.append(cid)

        con.execute(
            "UPDATE agent_jobs SET status='completed', payload_json=?, updated_at=? WHERE id=?",
            (
                json.dumps({
                    "checked": len(all_ids),
                    "deleted_count": len(deleted_item_ids),
                    "retracted_cluster_ids": retracted_clusters,
                    "billed_usd": round(total_billed, 6),
                }),
                time.time(),
                job_id,
            ),
        )
        return {
            "job_id": job_id,
            "checked": len(all_ids),
            "deleted_external_ids": deleted_ids,
            "deleted_item_ids": deleted_item_ids,
            "deleted_count": len(deleted_item_ids),
            "retracted_cluster_ids": retracted_clusters,
            "requests_used": requests_used,
            "billed_usd": round(total_billed, 6),
        }
    except Exception as exc:
        con.execute(
            "UPDATE agent_jobs SET status='failed', error=?, updated_at=? WHERE id=?",
            (_redact_secret(str(exc), token), time.time(), job_id),
        )
        raise


def test_connection(
    config: dict[str, Any],
    *,
    bearer_token: str = "",
    cache=None,
    fetcher=None,
    con=None,
) -> dict[str, Any]:
    """Validate X handle resolution and report configuration/budget posture without exposing tokens."""
    handle_ref = str(config.get("handle") or config.get("resolved_username") or config.get("feed_url") or "")
    parsed = parse_account_reference(handle_ref)
    token = (bearer_token or str(config.get("bearer_token") or "") or get_bearer_token()).strip()
    if not token:
        return {
            "ok": False,
            "has_bearer_token": False,
            "account_parsed": parsed["canonical_input"],
            "detail": "X_BEARER_TOKEN is not configured on the backend server",
        }
    info = resolve_user(
        handle_ref,
        bearer_token=token,
        cache=cache,
        fetcher=fetcher,
        con=con,
    )
    return {
        "ok": True,
        "has_bearer_token": True,
        "user_id": info["user_id"],
        "username": info["username"],
        "name": info["name"],
        "canonical_url": info["canonical_url"],
        "since_id": config.get("since_id") or None,
        "requests_used": int(info.get("requests_used", 0)),
        "ai_training_allowed": False,
    }


def run_scheduled_poll(
    con,
    source_row,
    job_row,
    config: dict[str, Any],
    *,
    secret_key: str,
    bearer_token: str = "",
    budget_usd: float | None = None,
    cache=None,
    fetcher=None,
) -> dict[str, Any]:
    """Handler passed into `runner.run_source_job` for scheduled X API v2 polls."""
    handle_ref = str(config.get("handle") or config.get("resolved_username") or config.get("feed_url") or "")
    poll_secs = _normalize_poll_interval(config.get("poll_interval_seconds"), DEFAULT_POLL_INTERVAL_SECONDS)
    effective_token = (bearer_token or str(config.get("bearer_token") or "")).strip()
    result = ingest_account(
        con,
        account_input=handle_ref,
        data_source_id=int(source_row["id"]),
        publisher_name=str(config.get("publisher_name") or ""),
        default_category=str(config.get("default_category") or "Economy"),
        default_language=str(config.get("language") or "en"),
        resolved_user_id=str(config.get("resolved_user_id") or ""),
        resolved_username=str(config.get("resolved_username") or ""),
        resolved_display_name=str(config.get("resolved_display_name") or ""),
        since_id=str(config.get("since_id") or ""),
        max_results=int(config.get("max_results") or DEFAULT_MAX_RESULTS),
        include_replies=bool(cfg_val) if (cfg_val := config.get("include_replies")) is not None else False,
        include_retweets=bool(cfg_rt) if (cfg_rt := config.get("include_retweets")) is not None else False,
        bearer_token=effective_token,
        budget_usd=budget_usd,
        cache=cache,
        fetcher=fetcher,
        job_id=int(job_row["id"]) if job_row and "id" in job_row.keys() else None,
    )
    with db.tx(con):
        sync_config_with_resolved_account(
            con,
            source_id=int(source_row["id"]),
            config=config,
            account_info=result["account"],
            newest_since_id=result.get("newest_since_id"),
            secret_key=secret_key,
        )
    return {
        "requests_used": int(result.get("requests_used", 0)),
        "records_changed": int(result.get("items_created", 0)),
        "next_interval": max(MIN_POLL_INTERVAL_SECONDS, poll_secs),
        "http_status": 200,
    }
