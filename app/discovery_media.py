"""Security-hardened media extraction, publisher logo uploads, and same-origin media caching.

Security invariants:
- Never acts as an open proxy: media proxy endpoints look up URLs strictly by DB row ID.
- Strict magic-byte sniffing allows ONLY PNG, JPEG, WEBP, and GIF (rejects SVG/HTML/JS).
- Uploaded logo filenames are random UUIDs confined strictly within `logo_dir(db_path)`.
- External HTML and image fetches go through `connectors.safe_url`
  (blocking loopback/private/link-local/metadata IPs and re-validating redirects), respect
  robots.txt for article HTML discovery, enforce strict timeouts and byte caps, and MUST
  execute outside database transactions.
- Never bypasses bot challenges (e.g. Cloudflare 403), access restrictions, or publisher terms.
- Responses are served with `X-Content-Type-Options: nosniff` so eSokoko's strict CSP
  (`img-src 'self' data:`) remains intact without allowing arbitrary external hosts.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import threading
import time
import uuid
from html.parser import HTMLParser
from pathlib import Path
from typing import Any
from urllib.parse import urljoin, urlparse
from urllib.robotparser import RobotFileParser

from . import connectors, db_core as db, http_safe

MAX_LOGO_BYTES = 2 * 1024 * 1024  # 2 MiB
MAX_CACHED_IMAGE_BYTES = 4 * 1024 * 1024  # 4 MiB
MAX_HTML_BYTES = 524_288  # 512 KiB (captures <head>, JSON-LD, and lead <article> image)
NEGATIVE_CACHE_TTL_SECONDS = 900  # 15 minutes cooldown for blocked/403/404 remote images
USER_AGENT = "EsekokoDiscovery/1.0 (+https://esekoko.rw)"
_SAFE_FILENAME_RE = re.compile(r"^[a-zA-Z0-9_-]{4,80}\.(?:png|jpg|webp|gif)$")
_TRACKING_IMG_RE = re.compile(
    r"(?:1x1|pixel|spacer|beacon|track(?:er|ing)?|feedburner|doubleclick|googlesyndication|"
    r"analytics|statcounter|quantserve|adserver|avatar-default|gravatar\.com/avatar|"
    r"blank\.(?:gif|png)|transparent\.(?:gif|png))",
    re.IGNORECASE,
)
_NON_HERO_HINT_RE = re.compile(
    r"(?:\blogo\b|\bfavicon\b|\bavatar\b|\bauthor\b|\bbyline\b|\bbadge\b|\bicon\b|"
    r"\bsprite\b|\bwatermark\b|\badvert\b|\bad-banner\b|\bsponsor\b|\bnewsletter\b|"
    r"/uploads/authors/|/theme_[^/]+/images/logo|/avatars?/|/emoji/)",
    re.IGNORECASE,
)
_IMAGE_EXT_RE = re.compile(r"\.(?:jpe?g|jfif|png|webp|gif|avif)(?:$|\?)", re.IGNORECASE)

EXT_TO_MIME: dict[str, str] = {
    "png": "image/png",
    "jpg": "image/jpeg",
    "webp": "image/webp",
    "gif": "image/gif",
}

_neg_cache_lock = threading.Lock()
_neg_cache: dict[str, tuple[float, str]] = {}
_robots_cache_lock = threading.Lock()
_robots_cache: dict[str, tuple[float, str | None]] = {}


class MediaValidationError(ValueError):
    """Raised when an uploaded image or fetched remote media fails safety checks."""


def _media_root(db_path: str | None = None) -> Path:
    env_dir = (os.getenv("DISCOVERY_MEDIA_DIR") or "").strip()
    if env_dir:
        return Path(env_dir).resolve()
    if db_path and db_path != ":memory:":
        return (Path(db_path).resolve().parent / "discovery_media").resolve()
    return (Path.cwd() / "discovery_media").resolve()


def logo_dir(db_path: str | None = None) -> Path:
    d = (_media_root(db_path) / "logos").resolve()
    d.mkdir(parents=True, exist_ok=True)
    return d


def cache_dir(db_path: str | None = None) -> Path:
    d = (_media_root(db_path) / "cache").resolve()
    d.mkdir(parents=True, exist_ok=True)
    return d


def sniff_image_type(raw: bytes) -> tuple[str, str]:
    """Validate real image magic bytes; returns (ext, content_type). Rejects SVG/HTML/XML."""
    if not raw:
        raise MediaValidationError("Image file is empty")
    if len(raw) >= 8 and raw.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png", "image/png"
    if len(raw) >= 3 and raw.startswith(b"\xff\xd8\xff"):
        return "jpg", "image/jpeg"
    if len(raw) >= 12 and raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        return "webp", "image/webp"
    if len(raw) >= 6 and (raw.startswith(b"GIF87a") or raw.startswith(b"GIF89a")):
        return "gif", "image/gif"
    head_l = raw[:256].lstrip().lower()
    if head_l.startswith((b"<svg", b"<?xml", b"<!doctype", b"<html", b"<script")):
        raise MediaValidationError("SVG, HTML, and XML uploads are not permitted")
    raise MediaValidationError("Unsupported image format. Please upload a PNG, JPEG, WebP, or GIF image.")


def _confined_path(base_dir: Path, filename: str) -> Path:
    if not _SAFE_FILENAME_RE.match(filename):
        raise MediaValidationError("Invalid media filename")
    base = base_dir.resolve()
    target = (base / filename).resolve()
    if not str(target).startswith(str(base) + os.sep):
        raise MediaValidationError("Invalid media path")
    return target


def save_source_logo(db_path: str | None, source_id: int, raw: bytes) -> tuple[str, str]:
    """Validate and save an uploaded publisher logo. Returns (filename, public_url)."""
    if len(raw) > MAX_LOGO_BYTES:
        raise MediaValidationError("Logo file exceeds the 2 MB maximum size")
    ext, _mime = sniff_image_type(raw)
    filename = f"src_{int(source_id)}_{uuid.uuid4().hex[:12]}.{ext}"
    target = _confined_path(logo_dir(db_path), filename)
    target.write_bytes(raw)
    return filename, f"/api/discovery/source-logos/{filename}"


def resolve_source_logo_file(db_path: str | None, filename: str) -> tuple[Path, str] | None:
    """Resolve a safely confined uploaded logo file and its MIME type."""
    try:
        path = _confined_path(logo_dir(db_path), filename)
    except MediaValidationError:
        return None
    if not path.is_file():
        return None
    ext = path.suffix.lstrip(".").lower()
    return path, EXT_TO_MIME.get(ext, "application/octet-stream")


def delete_local_logo_if_managed(db_path: str | None, logo_url: str | None) -> None:
    if not logo_url:
        return
    prefix = "/api/discovery/source-logos/"
    if not logo_url.startswith(prefix):
        return
    filename = logo_url[len(prefix) :].strip()
    try:
        path = _confined_path(logo_dir(db_path), filename)
    except MediaValidationError:
        return
    try:
        if path.is_file():
            path.unlink()
    except OSError:
        pass


def is_local_logo_url(url: str | None) -> bool:
    return bool(url and str(url).startswith("/api/discovery/source-logos/"))


def source_logo_proxy_url(source_id: int | None, logo_url: str | None) -> str | None:
    """Return same-origin URL safe under `img-src 'self' data:`."""
    raw = str(logo_url or "").strip()
    if not raw:
        return None
    if raw.startswith("/api/discovery/source-logos/"):
        return raw
    if source_id and raw.startswith(("https://", "http://")):
        return f"/api/discovery/media/source/{int(source_id)}"
    return None


def item_image_proxy_url(item_id: int | None, thumbnail_url: str | None) -> str | None:
    """Return same-origin URL safe under `img-src 'self' data:`."""
    raw = str(thumbnail_url or "").strip()
    if not raw:
        return None
    if raw.startswith("/api/discovery/"):
        return raw
    if item_id and raw.startswith(("https://", "http://")):
        return f"/api/discovery/media/item/{int(item_id)}"
    return None


def is_usable_image_url(url: str | None) -> bool:
    raw = str(url or "").strip()
    if not raw:
        return False
    parsed = urlparse(raw)
    if parsed.scheme not in ("https", "http") or not parsed.netloc:
        return False
    if _TRACKING_IMG_RE.search(raw):
        return False
    return True


def _is_likely_non_hero_image(url: str, *, alt: str = "", cls: str = "") -> bool:
    if _TRACKING_IMG_RE.search(url):
        return True
    if _NON_HERO_HINT_RE.search(url):
        return True
    hint = f"{alt} {cls}".strip()
    if hint and _NON_HERO_HINT_RE.search(hint):
        return True
    return False


def _cache_paths_for_url(db_path: str | None, url: str) -> tuple[Path, str]:
    digest = hashlib.sha256(url.encode("utf-8")).hexdigest()[:32]
    base = cache_dir(db_path)
    return base, digest


def load_cached_remote_image(db_path: str | None, url: str) -> tuple[Path, str] | None:
    base, digest = _cache_paths_for_url(db_path, url)
    for ext, mime in EXT_TO_MIME.items():
        candidate = (base / f"{digest}.{ext}").resolve()
        if str(candidate).startswith(str(base.resolve()) + os.sep) and candidate.is_file():
            return candidate, mime
    return None


def _get_negative_cache(url: str) -> str | None:
    now = time.time()
    with _neg_cache_lock:
        entry = _neg_cache.get(url)
        if not entry:
            return None
        expires_at, reason = entry
        if expires_at <= now:
            _neg_cache.pop(url, None)
            return None
        return reason


def _set_negative_cache(url: str, reason: str, ttl: float = NEGATIVE_CACHE_TTL_SECONDS) -> None:
    with _neg_cache_lock:
        if len(_neg_cache) > 1000:
            now = time.time()
            expired = [k for k, (exp, _) in _neg_cache.items() if exp <= now]
            for k in expired:
                _neg_cache.pop(k, None)
        _neg_cache[url] = (time.time() + ttl, reason[:180])


def clear_negative_cache(url: str | None = None) -> None:
    with _neg_cache_lock:
        if url is None:
            _neg_cache.clear()
        else:
            _neg_cache.pop(url, None)


def fetch_and_cache_remote_image(
    db_path: str | None,
    url: str,
    *,
    timeout: float = 6.0,
    max_bytes: int = MAX_CACHED_IMAGE_BYTES,
    bypass_negative_cache: bool = False,
) -> tuple[Path, str]:
    """SSRF-safe fetch + magic-byte validation + local disk cache for a DB-allowlisted image URL."""
    cached = load_cached_remote_image(db_path, url)
    if cached is not None:
        return cached

    if not bypass_negative_cache:
        neg_reason = _get_negative_cache(url)
        if neg_reason:
            raise MediaValidationError(neg_reason)

    parsed = urlparse(url)
    if parsed.scheme not in ("https", "http"):
        raise MediaValidationError("Unsupported image URL scheme")
    current_url = connectors.safe_url(url)

    raw_chunks: list[bytes] = []
    total = 0
    try:
        for _ in range(4):
            with http_safe.pooled_stream(
                "GET",
                current_url,
                headers={
                    "User-Agent": USER_AGENT,
                    "Accept": "image/avif,image/webp,image/png,image/jpeg,image/gif,*/*;q=0.5",
                },
                timeout=timeout,
                follow_redirects=False,
            ) as resp:
                if resp.status_code in (301, 302, 303, 307, 308):
                    loc = resp.headers.get("location")
                    if not loc:
                        raise MediaValidationError("Redirect missing location header")
                    current_url = connectors.safe_url(urljoin(current_url, loc))
                    continue
                if resp.status_code >= 400:
                    cf_flag = (resp.headers.get("cf-mitigated") or "").lower()
                    if cf_flag == "challenge":
                        msg = f"Publisher bot challenge blocked remote image (HTTP {resp.status_code})"
                    else:
                        msg = f"Remote image returned HTTP {resp.status_code}"
                    _set_negative_cache(url, msg)
                    raise MediaValidationError(msg)
                ct = (resp.headers.get("content-type") or "").split(";", 1)[0].strip().lower()
                if ct and ct not in (
                    "image/png",
                    "image/jpeg",
                    "image/jpg",
                    "image/pjpeg",
                    "image/jfif",
                    "image/webp",
                    "image/gif",
                    "application/octet-stream",
                    "binary/octet-stream",
                ):
                    if ct.startswith("image/svg") or "html" in ct or "xml" in ct:
                        msg = f"Disallowed image content type: {ct}"
                        _set_negative_cache(url, msg)
                        raise MediaValidationError(msg)
                cl = resp.headers.get("content-length")
                if cl and cl.isdigit() and int(cl) > max_bytes:
                    raise MediaValidationError("Remote image exceeds maximum allowed size")
                raw_chunks = []
                total = 0
                for chunk in resp.iter_bytes():
                    if not chunk:
                        continue
                    total += len(chunk)
                    if total > max_bytes:
                        raise MediaValidationError("Remote image exceeds maximum allowed size")
                    raw_chunks.append(chunk)
                break
        else:
            raise MediaValidationError("Too many image redirects")
    except MediaValidationError:
        raise
    except Exception as exc:
        msg = f"Remote image fetch failed: {str(exc)[:100]}"
        _set_negative_cache(url, msg, ttl=300)
        raise MediaValidationError(msg) from exc

    raw = b"".join(raw_chunks)
    ext, mime = sniff_image_type(raw)
    base, digest = _cache_paths_for_url(db_path, url)
    filename = f"{digest}.{ext}"
    target = (base / filename).resolve()
    if not str(target).startswith(str(base.resolve()) + os.sep):
        raise MediaValidationError("Invalid cache target")
    tmp = target.with_suffix(f".{uuid.uuid4().hex[:6]}.tmp")
    tmp.write_bytes(raw)
    tmp.replace(target)
    clear_negative_cache(url)
    return target, mime


def _pick_from_srcset(srcset: str) -> str | None:
    best_url = None
    best_w = -1
    for part in (srcset or "").split(","):
        tokens = part.strip().split()
        if not tokens:
            continue
        url = tokens[0].strip()
        w = 0
        if len(tokens) >= 2 and tokens[1].endswith("w"):
            try:
                w = int(tokens[1][:-1])
            except ValueError:
                w = 0
        if url and w >= best_w:
            best_w = w
            best_url = url
    return best_url


def _extract_jsonld_images(raw_json: str) -> list[str]:
    found: list[str] = []

    def _collect(val: Any) -> None:
        if isinstance(val, str):
            found.append(val.strip())
        elif isinstance(val, list):
            for item in val:
                _collect(item)
        elif isinstance(val, dict):
            url_v = val.get("url") or val.get("contentUrl") or val.get("@id")
            if isinstance(url_v, str) and url_v.startswith(("https://", "http://", "/")):
                found.append(url_v.strip())

    def _walk(node: Any) -> None:
        if isinstance(node, list):
            for item in node:
                _walk(item)
            return
        if not isinstance(node, dict):
            return
        ntype = str(node.get("@type") or "").lower()
        is_article_like = any(
            k in ntype for k in ("newsarticle", "article", "blogposting", "report", "videoobject", "webpage")
        )
        # Prefer article/video nodes first, still scan @graph
        if is_article_like or not node.get("@graph"):
            if "image" in node:
                _collect(node["image"])
            if "thumbnailUrl" in node:
                _collect(node["thumbnailUrl"])
        if "@graph" in node:
            _walk(node["@graph"])

    try:
        data = json.loads((raw_json or "").strip())
    except Exception:
        return found
    _walk(data)
    return found


class _ArticleMetaParser(HTMLParser):
    """Stdlib HTML parser extracting og:image, twitter:image, JSON-LD, link[image_src], lead article <img>, and site icons."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.og_images: list[str] = []
        self.twitter_images: list[str] = []
        self.jsonld_images: list[str] = []
        self.link_images: list[str] = []
        self.article_images: list[tuple[int, str]] = []
        self.icons: list[tuple[int, str]] = []

        self._in_jsonld = False
        self._jsonld_buf: list[str] = []
        self._article_depth = 0
        self._main_depth = 0
        self._skip_depth = 0

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        t = tag.lower()
        amap = {k.lower(): (v or "").strip() for k, v in attrs if k}
        cls = amap.get("class") or ""

        if t in ("header", "nav", "footer", "aside"):
            self._skip_depth += 1
        elif t == "article":
            self._article_depth += 1
        elif t == "main":
            self._main_depth += 1

        if t == "script":
            stype = (amap.get("type") or "").lower()
            if "ld+json" in stype:
                self._in_jsonld = True
                self._jsonld_buf = []
            return

        if t == "meta":
            key = (amap.get("property") or amap.get("name") or "").lower()
            content = amap.get("content") or ""
            if not content:
                return
            if key in ("og:image", "og:image:secure_url", "og:image:url"):
                self.og_images.append(content)
            elif key in ("twitter:image", "twitter:image:src"):
                self.twitter_images.append(content)
            return

        if t == "link":
            rel = (amap.get("rel") or "").lower()
            href = amap.get("href") or ""
            if not href:
                return
            if "image_src" in rel:
                self.link_images.append(href)
            elif "apple-touch-icon" in rel:
                self.icons.append((100, href))
            elif "icon" in rel:
                sizes = (amap.get("sizes") or "").lower()
                ltype = (amap.get("type") or "").lower()
                score = 50
                if "png" in ltype or href.lower().endswith(".png"):
                    score += 20
                if "192" in sizes or "180" in sizes or "128" in sizes or "96" in sizes:
                    score += 15
                if "svg" in ltype or href.lower().endswith(".svg"):
                    score = -1
                if score >= 0:
                    self.icons.append((score, href))
            return

        if t == "img" and (self._article_depth > 0 or self._main_depth > 0) and self._skip_depth == 0:
            raw_src = (
                amap.get("data-src")
                or amap.get("data-lazy-src")
                or amap.get("data-original")
                or ""
            )
            if not raw_src and amap.get("srcset"):
                raw_src = _pick_from_srcset(amap["srcset"]) or ""
            if not raw_src:
                raw_src = amap.get("src") or ""
            if not raw_src or raw_src.lower().startswith("data:"):
                return
            if _is_likely_non_hero_image(raw_src, alt=amap.get("alt") or "", cls=cls):
                return
            try:
                w = int(re.sub(r"[^0-9]", "", amap.get("width") or "") or 0)
            except ValueError:
                w = 0
            try:
                h = int(re.sub(r"[^0-9]", "", amap.get("height") or "") or 0)
            except ValueError:
                h = 0
            if (0 < w < 120) or (0 < h < 80):
                return
            score = 0
            if self._article_depth > 0:
                score += 40
            if self._main_depth > 0:
                score += 20
            if "hero" in cls.lower() or "featured" in cls.lower() or "wp-post-image" in cls.lower():
                score += 35
            if w >= 600:
                score += 25
            elif w >= 300:
                score += 10
            if _IMAGE_EXT_RE.search(raw_src):
                score += 10
            self.article_images.append((score, raw_src))

    def handle_data(self, data: str) -> None:
        if self._in_jsonld and data:
            self._jsonld_buf.append(data)

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if t == "script" and self._in_jsonld:
            self._in_jsonld = False
            self.jsonld_images.extend(_extract_jsonld_images("".join(self._jsonld_buf)))
            self._jsonld_buf = []
        elif t in ("header", "nav", "footer", "aside") and self._skip_depth > 0:
            self._skip_depth -= 1
        elif t == "article" and self._article_depth > 0:
            self._article_depth -= 1
        elif t == "main" and self._main_depth > 0:
            self._main_depth -= 1


def _normalize_extracted_url(base_url: str, raw_url: str, *, allow_non_hero: bool = False) -> str | None:
    candidate = urljoin(base_url, (raw_url or "").strip())
    parsed = urlparse(candidate)
    if parsed.scheme == "http":
        candidate = "https://" + candidate[len("http://") :]
        parsed = urlparse(candidate)
    if parsed.scheme != "https" or not parsed.netloc:
        return None
    if _TRACKING_IMG_RE.search(candidate):
        return None
    if not allow_non_hero and _NON_HERO_HINT_RE.search(candidate):
        return None
    if candidate.lower().split("?", 1)[0].endswith(".svg"):
        return None
    return candidate[:1000]


def _is_robots_allowed_for_page(page_url: str, *, timeout: float = 4.0) -> bool:
    """Check cached robots.txt before fetching article HTML. Fails closed only when explicitly disallowed."""
    parsed = urlparse(page_url)
    if parsed.scheme != "https" or not parsed.netloc:
        return False
    origin = f"https://{parsed.netloc}"
    now = time.time()
    robots_text: str | None = None
    with _robots_cache_lock:
        cached = _robots_cache.get(origin)
        if cached and cached[0] > now:
            robots_text = cached[1]
            cache_hit = True
        else:
            cache_hit = False

    if not cache_hit:
        robots_url = f"{origin}/robots.txt"
        try:
            safe_robots = connectors.safe_url(robots_url)
            resp = http_safe.pooled_request(
                "GET",
                safe_robots,
                headers={"User-Agent": USER_AGENT},
                timeout=timeout,
                follow_redirects=False,
            )
            if resp.status_code == 200:
                robots_text = resp.text[:64_000]
            elif resp.status_code == 404:
                robots_text = ""
            else:
                robots_text = None
        except Exception:
            robots_text = None
        with _robots_cache_lock:
            _robots_cache[origin] = (now + 1800, robots_text)

    if not robots_text:
        return True
    try:
        rp = RobotFileParser()
        rp.parse(robots_text.splitlines())
        return bool(rp.can_fetch(USER_AGENT, page_url))
    except Exception:
        return True


def extract_page_media(
    page_url: str,
    *,
    html_text: str | None = None,
    timeout: float = 8.0,
    fetcher=None,
    check_robots: bool = True,
) -> dict[str, str | None]:
    """Extract best article featured image and publisher icon from an article or homepage URL.

    Priority: og:image -> twitter:image -> JSON-LD image/thumbnailUrl -> link[image_src] -> <article><img>.
    Filters out publisher logos, author avatars, ads, SVGs, and tracking pixels for featured image.
    Must be called outside DB transactions when performing network I/O.
    """
    canon = connectors.safe_url(page_url)
    if html_text is None:
        if fetcher is None and check_robots and not _is_robots_allowed_for_page(canon):
            return {"image_url": None, "icon_url": None, "error": "Disallowed by robots.txt"}
        if fetcher is not None:
            resp = fetcher(canon)
            status = int(getattr(resp, "status_code", 200) or 200)
            if status >= 400:
                return {"image_url": None, "icon_url": None, "error": f"HTTP {status}"}
            raw_bytes = getattr(resp, "content", None)
            if raw_bytes is None:
                raw_bytes = str(getattr(resp, "text", "") or "").encode("utf-8")
            html_text = bytes(raw_bytes)[:MAX_HTML_BYTES].decode("utf-8", errors="replace")
        else:
            current_url = canon
            html_bytes = b""
            for _ in range(4):
                with http_safe.pooled_stream(
                    "GET",
                    current_url,
                    headers={
                        "User-Agent": USER_AGENT,
                        "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.1",
                    },
                    timeout=timeout,
                    follow_redirects=False,
                ) as resp:
                    if resp.status_code in (301, 302, 303, 307, 308):
                        loc = resp.headers.get("location")
                        if not loc:
                            return {"image_url": None, "icon_url": None, "error": "Redirect missing location"}
                        current_url = connectors.safe_url(urljoin(current_url, loc))
                        continue
                    if resp.status_code >= 400:
                        cf_flag = (resp.headers.get("cf-mitigated") or "").lower()
                        err = (
                            f"Bot challenge blocked extraction (HTTP {resp.status_code})"
                            if cf_flag == "challenge"
                            else f"HTTP {resp.status_code}"
                        )
                        return {"image_url": None, "icon_url": None, "error": err}
                    ct = (resp.headers.get("content-type") or "").lower()
                    if ct and "html" not in ct and "xml" not in ct:
                        return {"image_url": None, "icon_url": None, "error": f"Non-HTML response ({ct[:40]})"}
                    chunks: list[bytes] = []
                    total = 0
                    for chunk in resp.iter_bytes():
                        if not chunk:
                            continue
                        chunks.append(chunk)
                        total += len(chunk)
                        if total >= MAX_HTML_BYTES:
                            break
                    html_bytes = b"".join(chunks)[:MAX_HTML_BYTES]
                    canon = current_url
                    break
            html_text = html_bytes.decode("utf-8", errors="replace")

    parser = _ArticleMetaParser()
    try:
        parser.feed(html_text[:MAX_HTML_BYTES])
    except Exception:
        pass

    sorted_article_imgs = [
        cand for _score, cand in sorted(parser.article_images, key=lambda x: x[0], reverse=True)
    ]

    image_url = None
    for cand in (
        *parser.og_images,
        *parser.twitter_images,
        *parser.jsonld_images,
        *parser.link_images,
        *sorted_article_imgs,
    ):
        norm = _normalize_extracted_url(canon, cand, allow_non_hero=False)
        if norm:
            image_url = norm
            break

    icon_url = None
    for _score, cand in sorted(parser.icons, key=lambda x: x[0], reverse=True):
        norm = _normalize_extracted_url(canon, cand, allow_non_hero=True)
        if norm:
            icon_url = norm
            break

    return {"image_url": image_url, "icon_url": icon_url}


def enrich_items_missing_images(
    con,
    item_ids: list[int],
    *,
    max_items: int = 6,
    extractor=None,
) -> dict[str, Any]:
    """Best-effort automatic featured-image extraction for freshly ingested article rows.

    MUST execute outside DB transactions. Respects robots.txt, SSRF guards, and bot challenges.
    """
    db.assert_not_in_transaction(con, "discovery_media.enrich_items_missing_images")
    clean_ids = [int(i) for i in item_ids if i and int(i) > 0][: max(0, min(12, int(max_items)))]
    if not clean_ids:
        return {"checked": 0, "updated": 0, "errors": []}

    ph = ",".join("?" for _ in clean_ids)
    rows = con.execute(
        f"SELECT id, canonical_url, data_source_id FROM content_items "
        f"WHERE id IN ({ph}) AND item_type='article' "
        f"AND (thumbnail_url IS NULL OR TRIM(thumbnail_url)='') "
        f"AND deleted_upstream=0 AND COALESCE(withdrawn, 0)=0",
        tuple(clean_ids),
    ).fetchall()
    if not rows:
        return {"checked": 0, "updated": 0, "errors": []}

    extract_fn = extractor or extract_page_media
    checked = 0
    updated = 0
    errors: list[str] = []

    for row in rows:
        item_id = int(row["id"])
        url = str(row["canonical_url"] or "").strip()
        if not url.startswith(("https://", "http://")):
            continue
        checked += 1
        try:
            found = extract_fn(url)
            img = found.get("image_url")
            icon = found.get("icon_url")
            if img:
                with db.tx(con):
                    con.execute(
                        "UPDATE content_items SET thumbnail_url=? "
                        "WHERE id=? AND (thumbnail_url IS NULL OR TRIM(thumbnail_url)='')",
                        (img, item_id),
                    )
                updated += 1
            sid = row["data_source_id"]
            if icon and sid is not None:
                with db.tx(con):
                    con.execute(
                        "UPDATE data_sources SET logo_url=?, updated=? "
                        "WHERE id=? AND (logo_url IS NULL OR TRIM(logo_url)='')",
                        (icon, time.time(), int(sid)),
                    )
            if not img and found.get("error"):
                errors.append(f"item {item_id}: {found['error']}")
        except Exception as exc:
            errors.append(f"item {item_id}: {str(exc)[:120]}")

    return {"checked": checked, "updated": updated, "errors": errors[:10]}


def backfill_missing_media(
    con,
    *,
    limit_items: int = 20,
    limit_sources: int = 10,
    extractor=None,
) -> dict[str, Any]:
    """Backfill missing `content_items.thumbnail_url` and `data_sources.logo_url` outside DB tx."""
    db.assert_not_in_transaction(con, "discovery_media.backfill_missing_media")
    extract_fn = extractor or extract_page_media

    items_checked = 0
    items_updated = 0
    sources_checked = 0
    sources_updated = 0
    errors: list[str] = []

    item_rows = con.execute(
        "SELECT id, canonical_url, data_source_id FROM content_items "
        "WHERE item_type='article' AND (thumbnail_url IS NULL OR TRIM(thumbnail_url)='') "
        "AND deleted_upstream=0 AND COALESCE(withdrawn, 0)=0 "
        "AND status NOT IN ('rejected','retracted') "
        "ORDER BY published_at DESC, id DESC LIMIT ?",
        (max(1, min(50, int(limit_items))),),
    ).fetchall()

    source_icon_candidates: dict[int, str] = {}
    for row in item_rows:
        item_id = int(row["id"])
        url = str(row["canonical_url"] or "").strip()
        if not url.startswith(("https://", "http://")):
            continue
        items_checked += 1
        try:
            found = extract_fn(url)
            img = found.get("image_url")
            icon = found.get("icon_url")
            if img:
                with db.tx(con):
                    con.execute(
                        "UPDATE content_items SET thumbnail_url=? WHERE id=? AND (thumbnail_url IS NULL OR TRIM(thumbnail_url)='')",
                        (img, item_id),
                    )
                items_updated += 1
            elif found.get("error"):
                errors.append(f"item {item_id}: {found['error']}")
            sid = row["data_source_id"]
            if icon and sid is not None and int(sid) not in source_icon_candidates:
                source_icon_candidates[int(sid)] = icon
        except Exception as exc:
            errors.append(f"item {item_id}: {str(exc)[:120]}")

    src_rows = con.execute(
        "SELECT id, source_key, name FROM data_sources "
        "WHERE (source_key LIKE 'rss_atom%' OR source_key LIKE 'youtube_data_api%' OR source_key LIKE 'x_api%') "
        "AND (logo_url IS NULL OR TRIM(logo_url)='') AND COALESCE(archived, 0)=0 "
        "ORDER BY id DESC LIMIT ?",
        (max(1, min(30, int(limit_sources))),),
    ).fetchall()

    for srow in src_rows:
        sid = int(srow["id"])
        sources_checked += 1
        icon = source_icon_candidates.get(sid)
        if not icon:
            sample = con.execute(
                "SELECT canonical_url FROM content_items WHERE data_source_id=? "
                "AND item_type='article' AND canonical_url LIKE 'https://%' "
                "ORDER BY id DESC LIMIT 1",
                (sid,),
            ).fetchone()
            if sample and sample["canonical_url"]:
                parsed = urlparse(str(sample["canonical_url"]))
                if parsed.scheme == "https" and parsed.netloc:
                    homepage = f"https://{parsed.netloc}/"
                    try:
                        found = extract_fn(homepage)
                        icon = found.get("icon_url") or found.get("image_url")
                        if not icon and found.get("error"):
                            errors.append(f"source {sid}: {found['error']}")
                    except Exception as exc:
                        errors.append(f"source {sid}: {str(exc)[:120]}")
        if icon:
            with db.tx(con):
                con.execute(
                    "UPDATE data_sources SET logo_url=?, updated=? "
                    "WHERE id=? AND (logo_url IS NULL OR TRIM(logo_url)='')",
                    (icon, time.time(), sid),
                )
            sources_updated += 1

    return {
        "items_checked": items_checked,
        "items_updated": items_updated,
        "sources_checked": sources_checked,
        "sources_updated": sources_updated,
        "errors": errors[:10],
    }
