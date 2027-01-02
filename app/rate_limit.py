"""Rate-limiter port and CacheClient-backed implementation (in-memory & Redis)."""
from __future__ import annotations

from typing import Any, Protocol

from fastapi import HTTPException

from .cache import CacheClient, get_cache


class RateLimiter(Protocol):
    """Port for checking and enforcing fixed/sliding-window rate limits."""

    def check(self, key: Any, *, limit: int = 8, window_seconds: int = 300) -> bool: ...

    def enforce(
        self,
        key: Any,
        *,
        limit: int = 8,
        window_seconds: int = 300,
        detail: str = "Too many attempts. Try again in a few minutes.",
    ) -> None: ...


def _normalize_key(key: Any) -> str:
    if isinstance(key, (tuple, list)):
        return ":".join(str(part) for part in key)
    return str(key)


class CacheRateLimiter:
    """Thread-safe rate limiter delegating to CacheClient (in-memory deque or Redis)."""

    def __init__(self, cache_client: CacheClient | None = None, redis_url: str | None = None):
        self._cache = cache_client if cache_client is not None else get_cache(redis_url)

    def check(self, key: Any, *, limit: int = 8, window_seconds: int = 300) -> bool:
        return bool(
            self._cache.check_rate_limit(
                _normalize_key(key),
                limit=limit,
                window_seconds=window_seconds,
            )
        )

    def enforce(
        self,
        key: Any,
        *,
        limit: int = 8,
        window_seconds: int = 300,
        detail: str = "Too many attempts. Try again in a few minutes.",
    ) -> None:
        if not self.check(key, limit=limit, window_seconds=window_seconds):
            raise HTTPException(429, detail)
