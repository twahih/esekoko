"""Redis cache, rate-limiting, and pub/sub helper with safe in-memory fallback.

When REDIS_URL is configured and the `redis` package is installed, operations
use Redis so multiple API workers share rate limits and live SSE fan-out.
When Redis is absent, operations fall back to a thread-safe in-memory store
so local development and stdlib tests run without external services.
"""
import json
import logging
import os
import threading
import time
from collections import deque

log = logging.getLogger("isoko.cache")

try:
    import redis as _redis_mod  # type: ignore
except ImportError:
    _redis_mod = None


class _MemoryBackend:
    def __init__(self):
        self._lock = threading.Lock()
        self._kv: dict[str, tuple[str, float | None]] = {}
        self._rates: dict[str, deque[float]] = {}
        self._subscribers: dict[str, list[deque[str]]] = {}

    def get(self, key: str) -> str | None:
        now = time.time()
        with self._lock:
            entry = self._kv.get(key)
            if not entry:
                return None
            value, expires = entry
            if expires is not None and expires <= now:
                self._kv.pop(key, None)
                return None
            return value

    def set(self, key: str, value: str, ttl_seconds: int | None = None) -> None:
        expires = (time.time() + ttl_seconds) if ttl_seconds else None
        with self._lock:
            self._kv[key] = (value, expires)

    def delete(self, key: str) -> None:
        with self._lock:
            self._kv.pop(key, None)

    def check_rate_limit(self, key: str, limit: int, window_seconds: int) -> bool:
        now = time.time()
        cutoff = now - window_seconds
        with self._lock:
            bucket = self._rates.setdefault(key, deque())
            while bucket and bucket[0] <= cutoff:
                bucket.popleft()
            if len(bucket) >= limit:
                return False
            bucket.append(now)
            return True

    def publish(self, channel: str, payload: str) -> int:
        with self._lock:
            queues = list(self._subscribers.get(channel, ()))
            for q in queues:
                q.append(payload)
            return len(queues)

    def ping(self) -> bool:
        return True


class CacheClient:
    """Unified interface over Redis (preferred) and in-memory fallback."""

    def __init__(self, redis_url: str | None = None):
        self.redis_url = (redis_url if redis_url is not None else os.getenv("REDIS_URL", "")).strip()
        self._memory = _MemoryBackend()
        self._redis = None
        if self.redis_url and _redis_mod is not None:
            try:
                client = _redis_mod.Redis.from_url(
                    self.redis_url,
                    decode_responses=True,
                    socket_timeout=2,
                    socket_connect_timeout=2,
                )
                client.ping()
                self._redis = client
            except Exception as exc:
                log.warning("Redis unavailable (%s); falling back to memory store", exc)
                self._redis = None

    @property
    def backend_name(self) -> str:
        return "redis" if self._redis is not None else "memory"

    def get(self, key: str) -> str | None:
        if self._redis is not None:
            try:
                return self._redis.get(key)
            except Exception as exc:
                log.warning("Redis GET failed (%s); using memory fallback", exc)
        return self._memory.get(key)

    def set(self, key: str, value: str, ttl_seconds: int | None = None) -> None:
        if self._redis is not None:
            try:
                if ttl_seconds:
                    self._redis.setex(key, int(ttl_seconds), value)
                else:
                    self._redis.set(key, value)
                return
            except Exception as exc:
                log.warning("Redis SET failed (%s); using memory fallback", exc)
        self._memory.set(key, value, ttl_seconds=ttl_seconds)

    def delete(self, key: str) -> None:
        if self._redis is not None:
            try:
                self._redis.delete(key)
                return
            except Exception as exc:
                log.warning("Redis DELETE failed (%s); using memory fallback", exc)
        self._memory.delete(key)

    def check_rate_limit(self, key: str, limit: int, window_seconds: int) -> bool:
        """Return True if the request is allowed, False if throttled."""
        if self._redis is not None:
            try:
                rk = f"rl:{key}"
                pipe = self._redis.pipeline()
                pipe.incr(rk)
                pipe.ttl(rk)
                count, ttl = pipe.execute()
                if ttl is None or ttl < 0:
                    self._redis.expire(rk, int(window_seconds))
                return int(count) <= int(limit)
            except Exception as exc:
                log.warning("Redis rate-limit failed (%s); using memory fallback", exc)
        return self._memory.check_rate_limit(key, limit, window_seconds)

    def publish(self, channel: str, message: dict | str) -> int:
        payload = message if isinstance(message, str) else json.dumps(message)
        if self._redis is not None:
            try:
                return int(self._redis.publish(channel, payload))
            except Exception as exc:
                log.warning("Redis publish failed (%s); using memory fallback", exc)
        return self._memory.publish(channel, payload)

    def health(self) -> dict:
        if self._redis is not None:
            try:
                ok = bool(self._redis.ping())
                return {"backend": "redis", "ok": ok, "configured": True}
            except Exception as exc:
                return {"backend": "redis", "ok": False, "configured": True, "error": str(exc)}
        return {
            "backend": "memory",
            "ok": True,
            "configured": bool(self.redis_url),
            "driver_installed": _redis_mod is not None,
        }


_DEFAULT_CACHE: CacheClient | None = None


def get_cache(redis_url: str | None = None) -> CacheClient:
    global _DEFAULT_CACHE
    if redis_url is not None:
        return CacheClient(redis_url)
    if _DEFAULT_CACHE is None:
        _DEFAULT_CACHE = CacheClient()
    return _DEFAULT_CACHE
