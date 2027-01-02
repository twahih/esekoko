"""SSRF-guarded outbound HTTP fetching with pooled httpx.Client reuse and tx-free guards."""
from __future__ import annotations

import ipaddress
import socket
import threading
from typing import Any
from urllib.parse import urlparse

from . import db_core as db

_CLIENT_LOCK = threading.Lock()
_CLIENT: Any = None
_ORIG_HTTPX_FUNCS: dict[str, Any] = {}


def _httpx_mod():
    import httpx  # Lazy import so stdlib-only unit test suites load cleanly

    if not _ORIG_HTTPX_FUNCS:
        for name in ("request", "get", "post", "stream"):
            fn = getattr(httpx, name, None)
            if fn is not None:
                _ORIG_HTTPX_FUNCS[name] = fn
    return httpx


def get_http_client():
    """Return a shared thread-safe pooled httpx.Client for outbound connectors."""
    global _CLIENT
    hx = _httpx_mod()
    client_cls = getattr(hx, "Client", None)
    if client_cls is None:
        return None
    with _CLIENT_LOCK:
        if _CLIENT is None or getattr(_CLIENT, "is_closed", False):
            limits_cls = getattr(hx, "Limits", None)
            kwargs: dict[str, Any] = {"follow_redirects": False}
            if limits_cls is not None:
                kwargs["limits"] = limits_cls(max_connections=20, max_keepalive_connections=10)
            _CLIENT = client_cls(**kwargs)
        return _CLIENT


def close_http_client() -> None:
    """Close and reset the shared pooled httpx.Client."""
    global _CLIENT
    with _CLIENT_LOCK:
        if _CLIENT is not None:
            try:
                _CLIENT.close()
            finally:
                _CLIENT = None


def pooled_stream(
    method: str,
    url: str,
    *,
    con: Any = None,
    headers: dict[str, str] | None = None,
    timeout: float = 15.0,
    follow_redirects: bool = False,
):
    """Stream an HTTP response using the shared pooled httpx.Client outside any transaction."""
    db.assert_not_in_transaction(con, f"HTTP stream {method.upper()} {url}")
    hx = _httpx_mod()
    cur_stream = getattr(hx, "stream", None)
    orig_stream = _ORIG_HTTPX_FUNCS.get("stream")
    if cur_stream is not None and orig_stream is not None and cur_stream is not orig_stream:
        return cur_stream(
            method.upper(),
            url,
            headers=headers,
            timeout=timeout,
            follow_redirects=follow_redirects,
        )
    client = get_http_client()
    if client is not None and hasattr(client, "stream"):
        return client.stream(
            method.upper(),
            url,
            headers=headers,
            timeout=timeout,
            follow_redirects=follow_redirects,
        )
    return cur_stream(
        method.upper(),
        url,
        headers=headers,
        timeout=timeout,
        follow_redirects=follow_redirects,
    )


def pooled_request(
    method: str,
    url: str,
    *,
    con: Any = None,
    headers: dict[str, str] | None = None,
    params: dict[str, Any] | None = None,
    content: bytes | str | None = None,
    data: Any = None,
    json: Any = None,
    timeout: float = 15.0,
    follow_redirects: bool = False,
):
    """Execute an HTTP request via shared pooled client while respecting test monkeypatches."""
    db.assert_not_in_transaction(con, f"HTTP {method.upper()} {url}")
    hx = _httpx_mod()
    m_upper = method.upper()
    m_lower = method.lower()

    # Honor explicit monkeypatches on httpx.get / httpx.post / httpx.request in tests
    if m_lower in ("get", "post"):
        cur_fn = getattr(hx, m_lower, None)
        orig_fn = _ORIG_HTTPX_FUNCS.get(m_lower)
        if cur_fn is not None and orig_fn is not None and cur_fn is not orig_fn:
            kw: dict[str, Any] = {"timeout": timeout}
            if headers is not None:
                kw["headers"] = headers
            if params is not None:
                kw["params"] = params
            if content is not None:
                kw["content"] = content
            if data is not None:
                kw["data"] = data
            if json is not None:
                kw["json"] = json
            if follow_redirects:
                kw["follow_redirects"] = follow_redirects
            return cur_fn(url, **kw)

    cur_req = getattr(hx, "request", None)
    orig_req = _ORIG_HTTPX_FUNCS.get("request")
    if cur_req is not None and orig_req is not None and cur_req is not orig_req:
        return cur_req(
            m_upper,
            url,
            headers=headers,
            params=params,
            content=content,
            data=data,
            json=json,
            timeout=timeout,
            follow_redirects=follow_redirects,
        )

    client = get_http_client()
    if client is not None:
        return client.request(
            m_upper,
            url,
            headers=headers,
            params=params,
            content=content,
            data=data,
            json=json,
            timeout=timeout,
            follow_redirects=follow_redirects,
        )
    if cur_req is not None:
        return cur_req(
            m_upper,
            url,
            headers=headers,
            params=params,
            content=content,
            data=data,
            json=json,
            timeout=timeout,
            follow_redirects=follow_redirects,
        )
    fallback = getattr(hx, m_lower)
    return fallback(url, headers=headers, timeout=timeout, **(
        {"json": json} if json is not None else {"data": data} if data is not None else {}
    ))


def safe_url(url: str) -> str:
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ValueError("URL must use HTTP or HTTPS")
    hostname = parsed.hostname.lower().rstrip(".")
    if hostname == "localhost" or hostname.endswith(".localhost") or hostname.endswith(".local"):
        raise ValueError("Private and local addresses are blocked")
    try:
        addresses = {item[4][0] for item in socket.getaddrinfo(hostname, parsed.port or 443)}
    except socket.gaierror:
        raise ValueError("URL hostname could not be resolved")
    for address in addresses:
        ip = ipaddress.ip_address(address)
        if (
            ip.is_private
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_multicast
            or ip.is_reserved
            or ip.is_unspecified
        ):
            raise ValueError("Private and local addresses are blocked")
    return url


def fetch_safe(
    url: str,
    headers: dict[str, str] | None = None,
    timeout: float = 15,
    method: str = "GET",
    content: bytes | str | None = None,
    *,
    con: Any = None,
):
    db.assert_not_in_transaction(con, f"fetch_safe({method.upper()} {url})")
    hx = _httpx_mod()
    current = safe_url(url)
    request_headers = dict(headers or {})
    request_method = method.upper()
    request_content = content
    for _ in range(5):
        response = pooled_request(
            request_method,
            current,
            con=con,
            headers=request_headers,
            content=request_content,
            timeout=timeout,
            follow_redirects=False,
        )
        if response.status_code in (301, 302, 303, 307, 308):
            location = response.headers.get("location")
            if not location:
                raise RuntimeError("Redirect has no location")
            next_url = safe_url(str(hx.URL(current).join(location)))
            if urlparse(next_url).netloc != urlparse(current).netloc:
                request_headers.pop("Authorization", None)
                request_headers.pop("X-Esekoko-Signature", None)
            if response.status_code in (301, 302, 303) and request_method != "GET":
                request_method = "GET"
                request_content = None
                request_headers.pop("Content-Type", None)
                request_headers.pop("Content-Length", None)
            current = next_url
            continue
        response.raise_for_status()
        return response
    raise RuntimeError("Too many redirects")
