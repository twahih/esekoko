"""SSRF-safe, robots-checked RSS 2.0, Atom 1.0, and YouTube Channel Atom ingestion.

Stage 2 Design Invariants (Zero-AI, Zero-X-cost):
- Rejects DOCTYPE / ENTITY XML declarations (XXE guard) before parsing with stdlib ElementTree.
- Validates feed URLs via `connectors.safe_url` (HTTPS required, blocks loopback/private/metadata IPs).
- Verifies `robots.txt` prior to external feed fetches.
- Truncates all stored excerpts strictly to `<= 300` characters (`EXCERPT_MAX_CHARS`).
- Enforces CC BY 4.0 attribution metadata for official institutions (`statistics.gov.rw`, `bnr.rw`, etc.).
- Archives raw XML bytes in `raw_payloads` (`evidence.store_raw_payload`) before creating `content_items`.
- Never downloads or caches YouTube media files; parses `yt:videoId` and links to canonical YouTube URLs.
"""
from __future__ import annotations

import datetime as dt
import email.utils
import hashlib
import json
import re
import time
import xml.etree.ElementTree as ET
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse
from urllib.robotparser import RobotFileParser

from .. import connectors, db_core as db, discovery_clustering, discovery_media, evidence
from . import runner

SOURCE_KEY = "rss_atom"
USER_AGENT = "EsekokoDiscovery/1.0 (+https://esekoko.rw)"
EXCERPT_MAX_CHARS = 300
DEFAULT_POLL_INTERVAL_SECONDS = 1800
MIN_POLL_INTERVAL_SECONDS = 300
MAX_POLL_INTERVAL_SECONDS = 86400

TRACKING_QUERY_PARAMS = frozenset({
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "fbclid",
    "gclid",
    "mc_cid",
    "mc_eid",
    "igshid",
})

OFFICIAL_CC_BY_HOSTS: dict[str, str] = {
    "statistics.gov.rw": "Source: National Institute of Statistics of Rwanda (CC BY 4.0)",
    "bnr.rw": "Source: National Bank of Rwanda (CC BY 4.0)",
    "www.bnr.rw": "Source: National Bank of Rwanda (CC BY 4.0)",
    "rwandapremierleague.rw": "Source: Rwanda Premier League Official",
    "ferwafa.rw": "Source: FERWAFA Official",
}

_TAG_RE = re.compile(r"<[^>]+>")
_IMG_SRC_RE = re.compile(
    r"""<img[^>]+src\s*=\s*["']([^"']+)["']""",
    re.IGNORECASE,
)
_IMG_TINY_RE = re.compile(
    r"""(?:width|height)\s*=\s*["']?(?:0|1|2)["']?(?:\s|>|/)""",
    re.IGNORECASE,
)
_TRACKING_IMG_RE = re.compile(
    r"(?:1x1|pixel|spacer|beacon|feedburner|doubleclick|googlesyndication|analytics)",
    re.IGNORECASE,
)
_NON_HERO_MEDIA_RE = re.compile(
    r"(?:/uploads/authors?/|/authors?/|/avatars?/|/logos?/|/favicons?/|/icons?/|/sprites?/|/badges?/|watermark)",
    re.IGNORECASE,
)
_IMAGE_EXT_RE = re.compile(r"\.(?:jpe?g|jfif|png|webp|avif|gif)(?:$|\?)", re.IGNORECASE)
_WS_RE = re.compile(r"\s+")
_XML_UNSAFE_RE = re.compile(rb"<!(?:DOCTYPE|ENTITY)\b", re.IGNORECASE)
_TOKEN_RE = re.compile(r"[a-z0-9]{3,}")
_STOP_WORDS = frozenset({
    "the", "and", "for", "with", "from", "that", "this", "into", "over",
    "after", "amid", "before", "under", "les", "des", "une", "pour", "dans",
    "sur", "avec", "kuri", "muri", "nka", "aho", "rwanda", "kigali",
})


class RssAtomError(ValueError):
    """Raised when RSS/Atom validation, robots.txt, safety, or XML parsing fails."""


def validate_feed_url(url: str) -> str:
    raw = str(url or "").strip()
    if not raw:
        raise RssAtomError("Feed URL is required")
    parsed = urlparse(raw)
    if parsed.scheme != "https":
        raise RssAtomError("Feed URL must use HTTPS")
    if parsed.username or parsed.password:
        raise RssAtomError("Feed URL cannot contain embedded credentials")
    try:
        connectors.safe_url(raw)
    except ValueError as exc:
        raise RssAtomError(str(exc)) from exc
    return raw


def _normalize_poll_interval(value: Any, default: int = DEFAULT_POLL_INTERVAL_SECONDS) -> int:
    if value is None:
        base = int(default)
        if base <= 0:
            return 0
        return max(MIN_POLL_INTERVAL_SECONDS, min(MAX_POLL_INTERVAL_SECONDS, base))
    v = int(value)
    if v <= 0:
        return 0
    return max(MIN_POLL_INTERVAL_SECONDS, min(MAX_POLL_INTERVAL_SECONDS, v))


def canonicalize_feed_address(raw_url: str) -> str:
    """Return canonical HTTPS feed address for duplicate detection."""
    validated = validate_feed_url(raw_url)
    parsed = urlparse(validated)
    host = (parsed.hostname or "").lower().rstrip(".")
    port = parsed.port
    netloc = host if (port is None or port == 443) else f"{host}:{port}"
    path = parsed.path or "/"
    if len(path) > 1:
        path = path.rstrip("/")
    kept = sorted(
        (k, v)
        for k, v in parse_qsl(parsed.query, keep_blank_values=False)
        if k.lower() not in TRACKING_QUERY_PARAMS
    )
    return urlunparse(("https", netloc, path, "", urlencode(kept), ""))


def check_robots_allowed(
    url: str,
    *,
    robots_text: str | None = None,
    fetcher=None,
) -> bool:
    validate_feed_url(url)
    parsed = urlparse(url)
    if robots_text is None:
        robots_url = f"https://{parsed.netloc}/robots.txt"
        call = fetcher or (lambda u: connectors.fetch_safe(u, headers={"User-Agent": USER_AGENT}, timeout=15.0))
        try:
            resp = call(robots_url)
        except Exception as exc:
            raise RssAtomError(f"Failed to verify robots.txt for {parsed.netloc}: {exc}") from exc
        status = int(getattr(resp, "status_code", 200) or 200)
        if status == 404:
            return True
        if status >= 400:
            raise RssAtomError(f"Failed to verify robots.txt (HTTP {status})")
        body = getattr(resp, "text", None)
        if body is None:
            raw_bytes = getattr(resp, "content", b"") or b""
            body = raw_bytes.decode("utf-8", errors="replace")
        robots_text = str(body)

    rp = RobotFileParser()
    rp.parse(robots_text.splitlines())
    if not rp.can_fetch(USER_AGENT, url):
        raise RssAtomError(f"robots.txt disallows fetching {url} for {USER_AGENT}")
    return True


def canonicalize_url(raw_url: str) -> str:
    raw = str(raw_url or "").strip()
    if not raw:
        raise RssAtomError("Item URL is empty")
    parsed = urlparse(raw)
    if parsed.scheme not in ("http", "https"):
        raise RssAtomError(f"Unsupported URL scheme: {parsed.scheme}")
    host = (parsed.hostname or "").lower()
    if not host:
        raise RssAtomError("URL host is missing")
    port = parsed.port
    netloc = host if (port is None or (parsed.scheme == "https" and port == 443) or (parsed.scheme == "http" and port == 80)) else f"{host}:{port}"
    kept_params = [
        (k, v)
        for k, v in parse_qsl(parsed.query, keep_blank_values=False)
        if k.lower() not in TRACKING_QUERY_PARAMS
    ]
    path = parsed.path or "/"
    if len(path) > 1 and path.endswith("/"):
        path = path.rstrip("/")
    query = urlencode(kept_params)
    return urlunparse((parsed.scheme.lower(), netloc, path, "", query, ""))


def sanitize_excerpt(raw_text: str | None, max_len: int = EXCERPT_MAX_CHARS) -> str:
    from .. import discovery_text

    return discovery_text.clean_discovery_text(raw_text, max_len=max_len)


def _parse_timestamp(raw: str | None, fallback: float) -> float:
    text = str(raw or "").strip()
    if not text:
        return fallback
    try:
        iso = text.replace("Z", "+00:00")
        parsed_dt = dt.datetime.fromisoformat(iso)
        if parsed_dt.tzinfo is None:
            parsed_dt = parsed_dt.replace(tzinfo=dt.timezone.utc)
        return parsed_dt.timestamp()
    except ValueError:
        pass
    try:
        parsed_mail = email.utils.parsedate_to_datetime(text)
        if parsed_mail.tzinfo is None:
            parsed_mail = parsed_mail.replace(tzinfo=dt.timezone.utc)
        return parsed_mail.timestamp()
    except (TypeError, ValueError):
        return fallback


def _local_name(tag: str) -> str:
    if "}" in tag:
        return tag.rsplit("}", 1)[1].lower()
    if ":" in tag:
        return tag.rsplit(":", 1)[1].lower()
    return tag.lower()


def _child_text(elem: ET.Element, *names: str) -> str:
    targets = {n.lower() for n in names}
    for child in elem:
        if _local_name(child.tag) in targets:
            txt = "".join(child.itertext()).strip()
            if txt:
                return txt
    return ""


def _clean_media_url(raw_url: str | None) -> str | None:
    cand = str(raw_url or "").strip()
    if not cand:
        return None
    if cand.startswith("http://"):
        cand = "https://" + cand[len("http://"):]
    if not cand.startswith("https://"):
        return None
    if _TRACKING_IMG_RE.search(cand):
        return None
    if _NON_HERO_MEDIA_RE.search(cand):
        return None
    if cand.lower().split("?", 1)[0].endswith(".svg"):
        return None
    return cand[:1000]


def _extract_img_from_html(raw_html: str | None) -> str | None:
    text = str(raw_html or "")
    if not text:
        return None
    for match in re.finditer(r"<img\b[^>]*>", text, re.IGNORECASE):
        tag = match.group(0)
        if _IMG_TINY_RE.search(tag):
            continue
        src_m = _IMG_SRC_RE.search(tag)
        if src_m:
            url = _clean_media_url(src_m.group(1))
            if url:
                return url
    return None


def _extract_entry_image(entry: ET.Element, raw_html_fallback: str = "") -> str | None:
    """Extract the strongest article image URL from RSS/Atom entry elements."""
    # 1. media:content / media:thumbnail / enclosure / itunes:image
    media_content_url = None
    media_thumb_url = None
    enclosure_url = None
    itunes_url = None
    for child in entry:
        lname = _local_name(child.tag)
        if lname == "content":
            c_url = _clean_media_url(child.attrib.get("url"))
            c_type = (child.attrib.get("type") or "").lower()
            c_med = (child.attrib.get("medium") or "").lower()
            if c_url and (c_med == "image" or c_type.startswith("image/") or _IMAGE_EXT_RE.search(c_url)):
                media_content_url = media_content_url or c_url
        elif lname == "thumbnail":
            t_url = _clean_media_url(child.attrib.get("url"))
            if t_url:
                media_thumb_url = media_thumb_url or t_url
        elif lname == "group":
            for gchild in child:
                glname = _local_name(gchild.tag)
                if glname == "thumbnail":
                    t_url = _clean_media_url(gchild.attrib.get("url"))
                    if t_url:
                        media_thumb_url = media_thumb_url or t_url
                elif glname == "content":
                    c_url = _clean_media_url(gchild.attrib.get("url"))
                    c_type = (gchild.attrib.get("type") or "").lower()
                    c_med = (gchild.attrib.get("medium") or "").lower()
                    if c_url and (c_med == "image" or c_type.startswith("image/") or _IMAGE_EXT_RE.search(c_url)):
                        media_content_url = media_content_url or c_url
        elif lname == "enclosure":
            e_url = _clean_media_url(child.attrib.get("url"))
            e_type = (child.attrib.get("type") or "").lower()
            if e_url and (e_type.startswith("image/") or _IMAGE_EXT_RE.search(e_url)):
                enclosure_url = enclosure_url or e_url
        elif lname == "image":
            i_url = _clean_media_url(child.attrib.get("href") or "".join(child.itertext()).strip())
            if i_url:
                itunes_url = itunes_url or i_url

    for cand in (media_content_url, media_thumb_url, enclosure_url, itunes_url):
        if cand:
            return cand
    return _extract_img_from_html(raw_html_fallback)


def extract_feed_logo_url(raw_bytes: bytes) -> str | None:
    """Safely extract feed-level publisher logo URL from RSS <image> or Atom <icon>/<logo>."""
    if not raw_bytes or not raw_bytes.strip() or _XML_UNSAFE_RE.search(raw_bytes):
        return None
    try:
        root = ET.fromstring(raw_bytes)
    except ET.ParseError:
        return None
    root_name = _local_name(root.tag)
    container = (root if root_name == "channel" else root.find("channel")) if (root_name == "rss" or root.find("channel") is not None) else root
    if container is None:
        return None
    for child in container:
        lname = _local_name(child.tag)
        if lname == "image":
            href = _clean_media_url(child.attrib.get("href"))
            if href:
                return href
            nested = _clean_media_url(_child_text(child, "url"))
            if nested:
                return nested
        elif lname in ("icon", "logo"):
            txt = _clean_media_url("".join(child.itertext()).strip())
            if txt:
                return txt
    return None


def _resolve_attribution(
    *,
    publisher_name: str,
    feed_url: str,
    canonical_link: str,
    feed_kind: str,
    item_type: str = "",
    attribution_license: str = "",
) -> str:
    host = (urlparse(canonical_link or feed_url).hostname or "").lower()
    if host in OFFICIAL_CC_BY_HOSTS:
        return OFFICIAL_CC_BY_HOSTS[host]
    if attribution_license.strip():
        return f"{publisher_name} ({attribution_license.strip()})"
    if feed_kind == "official_rss":
        return f"{publisher_name} (CC BY 4.0)"
    if feed_kind == "youtube_atom" or item_type == "youtube_video":
        return f"YouTube · {publisher_name}"
    return f"Source: {publisher_name}"


def parse_feed_xml(
    raw_bytes: bytes,
    *,
    feed_url: str,
    feed_kind: str = "news_rss",
    publisher_name: str = "",
    default_language: str = "en",
    attribution_license: str = "",
    now: float | None = None,
) -> list[dict[str, Any]]:
    if not raw_bytes or not raw_bytes.strip():
        raise RssAtomError("Feed response body is empty")
    if _XML_UNSAFE_RE.search(raw_bytes):
        raise RssAtomError("Unsafe XML DOCTYPE or ENTITY declaration rejected")

    try:
        root = ET.fromstring(raw_bytes)
    except ET.ParseError as exc:
        raise RssAtomError(f"Malformed XML feed: {exc}") from exc

    ts = time.time() if now is None else float(now)
    root_name = _local_name(root.tag)
    items: list[dict[str, Any]] = []

    if root_name == "rss" or root.find("channel") is not None:
        channel = root if root_name == "channel" else root.find("channel")
        if channel is None:
            raise RssAtomError("RSS feed missing <channel>")
        chan_title = publisher_name.strip() or sanitize_excerpt(_child_text(channel, "title"), 120) or urlparse(feed_url).netloc
        chan_lang = (default_language or _child_text(channel, "language") or "en")[:2].lower()
        if chan_lang not in ("en", "fr", "rw"):
            chan_lang = "en"

        for entry in channel:
            if _local_name(entry.tag) != "item":
                continue
            title = sanitize_excerpt(_child_text(entry, "title"), 240)
            link_raw = _child_text(entry, "link") or _child_text(entry, "guid")
            if not title or not link_raw:
                continue
            try:
                canon = canonicalize_url(link_raw)
            except RssAtomError:
                continue
            raw_desc = _child_text(entry, "description", "summary", "encoded")
            raw_html = _child_text(entry, "encoded", "content", "description", "summary")
            excerpt = sanitize_excerpt(raw_desc, EXCERPT_MAX_CHARS)
            thumb_url = _extract_entry_image(entry, raw_html_fallback=raw_html)
            author = sanitize_excerpt(_child_text(entry, "author", "creator"), 120)
            pub_ts = _parse_timestamp(_child_text(entry, "pubdate", "date", "published", "updated"), ts)
            ext_id = _child_text(entry, "guid") or canon
            item_type = "official_data" if feed_kind == "official_rss" else "article"
            content_hash = hashlib.sha256(f"{title.lower()}|{canon}".encode("utf-8")).hexdigest()
            items.append({
                "item_type": item_type,
                "canonical_url": canon,
                "external_id": ext_id[:200],
                "content_hash": content_hash,
                "title": title,
                "excerpt": excerpt,
                "language": chan_lang,
                "publisher_name": chan_title,
                "attribution_text": _resolve_attribution(
                    publisher_name=chan_title,
                    feed_url=feed_url,
                    canonical_link=canon,
                    feed_kind=feed_kind,
                    item_type=item_type,
                    attribution_license=attribution_license,
                ),
                "author": author,
                "channel_id": None,
                "duration_seconds": None,
                "thumbnail_url": thumb_url,
                "published_at": pub_ts,
            })
        return items

    if root_name == "feed":
        feed_title = publisher_name.strip() or sanitize_excerpt(_child_text(root, "title"), 120) or urlparse(feed_url).netloc
        lang_pref = (default_language or "en")[:2].lower()
        if lang_pref not in ("en", "fr", "rw"):
            lang_pref = "en"

        for entry in root:
            if _local_name(entry.tag) != "entry":
                continue
            title = sanitize_excerpt(_child_text(entry, "title"), 240)
            if not title:
                continue
            yt_video_id = _child_text(entry, "videoid")
            yt_channel_id = _child_text(entry, "channelid") or None

            link_href = ""
            for child in entry:
                if _local_name(child.tag) == "link":
                    href = (child.attrib.get("href") or "").strip()
                    rel = (child.attrib.get("rel") or "alternate").strip().lower()
                    if href and (rel == "alternate" or not link_href):
                        link_href = href
                        if rel == "alternate":
                            break
            if yt_video_id:
                canon = f"https://www.youtube.com/watch?v={yt_video_id.strip()}"
                item_type = "youtube_video"
                ext_id = yt_video_id.strip()
            else:
                if not link_href:
                    continue
                try:
                    canon = canonicalize_url(link_href)
                except RssAtomError:
                    continue
                item_type = "official_data" if feed_kind == "official_rss" else (
                    "youtube_video" if feed_kind == "youtube_atom" else "article"
                )
                ext_id = _child_text(entry, "id") or canon

            author = ""
            raw_summary = _child_text(entry, "summary", "content")
            for child in entry:
                lname = _local_name(child.tag)
                if lname == "author":
                    author = sanitize_excerpt(_child_text(child, "name"), 120)
                elif lname == "group" and not raw_summary:
                    raw_summary = _child_text(child, "description")
            thumb_url = _extract_entry_image(entry, raw_html_fallback=raw_summary)

            pub_ts = _parse_timestamp(_child_text(entry, "published", "updated"), ts)
            excerpt = sanitize_excerpt(raw_summary, EXCERPT_MAX_CHARS)
            content_hash = hashlib.sha256(f"{title.lower()}|{canon}".encode("utf-8")).hexdigest()
            items.append({
                "item_type": item_type,
                "canonical_url": canon,
                "external_id": ext_id[:200],
                "content_hash": content_hash,
                "title": title,
                "excerpt": excerpt,
                "language": lang_pref,
                "publisher_name": author if (item_type == "youtube_video" and not publisher_name.strip() and author) else feed_title,
                "attribution_text": _resolve_attribution(
                    publisher_name=(author if (item_type == "youtube_video" and not publisher_name.strip() and author) else feed_title),
                    feed_url=feed_url,
                    canonical_link=canon,
                    feed_kind="youtube_atom" if item_type == "youtube_video" else feed_kind,
                    item_type=item_type,
                    attribution_license=attribution_license,
                ),
                "author": author,
                "channel_id": yt_channel_id,
                "duration_seconds": None,
                "thumbnail_url": thumb_url,
                "published_at": pub_ts,
            })
        return items

    raise RssAtomError(f"Unsupported XML feed root <{root.tag}>; expected RSS <rss> or Atom <feed>")


def _title_tokens(title: str) -> set[str]:
    return {
        tok
        for tok in _TOKEN_RE.findall((title or "").lower())
        if tok not in _STOP_WORDS
    }


def _find_matching_cluster(
    con,
    *,
    title: str,
    category: str,
    published_at: float,
    excerpt: str = "",
    entity_ids: list[int] | set[int] | None = None,
) -> int | None:
    """Deterministic Stage 5 overlap check within +/-48h with period conflict & entity guards."""
    match = discovery_clustering.find_best_cluster_match(
        con,
        title=title,
        category=category,
        published_at=published_at,
        excerpt=excerpt,
        entity_ids=entity_ids,
    )
    return int(match["cluster_id"]) if match else None


def _match_entity_ids(con, text: str) -> list[int]:
    return discovery_clustering.match_entity_ids_for_text(con, text)


def ingest_normalized_items(
    con,
    *,
    parsed_items: list[dict[str, Any]],
    feed_url: str,
    raw_bytes: bytes,
    source_key: str = SOURCE_KEY,
    feed_kind: str = "news_rss",
    content_type: str = "application/xml",
    data_source_id: int | None = None,
    run_id: int | None = None,
    default_category: str = "Economy",
    actor_id: int | None = None,
    is_test_data: bool = False,
    http_status: int = 200,
    http_meta_extra: dict[str, Any] | None = None,
    revision_reason: str = "Ingested via RSS/Atom connector",
    now: float | None = None,
) -> dict[str, Any]:
    """Archive raw bytes in `raw_payloads` and ingest deduplicated `content_items` + draft clusters."""
    ts = time.time() if now is None else float(now)
    meta = {"source_key": source_key, "feed_kind": feed_kind, "item_count": len(parsed_items)}
    if http_meta_extra:
        meta.update(http_meta_extra)

    payload_res = evidence.store_raw_payload(
        con,
        run_id,
        feed_url,
        raw_bytes,
        http_status=http_status,
        content_type=content_type,
        http_meta=meta,
        save_artifact=False,
    )
    raw_payload_id = (
        int(payload_res["id"])
        if isinstance(payload_res, dict) and "id" in payload_res
        else (int(payload_res) if payload_res is not None else None)
    )

    from .. import discovery_text

    default_cat = (default_category or "Economy").strip() or "Economy"
    created_item_ids: list[int] = []
    deduped_count = 0
    touched_cluster_ids: list[int] = []

    for raw_item in parsed_items:
        item = dict(raw_item)
        item["title"] = discovery_text.clean_discovery_title(item.get("title"), max_len=240) or str(item.get("title") or "")[:240]
        item["excerpt"] = discovery_text.clean_discovery_text(item.get("excerpt"), max_len=EXCERPT_MAX_CHARS)
        item["publisher_name"] = discovery_text.clean_publisher_name(
            item.get("publisher_name"), item_type=str(item.get("item_type") or "")
        )
        item_embeddable = 1 if item.get("embeddable", True) else 0
        category = discovery_text.infer_category(
            item["title"],
            item["excerpt"],
            default_category=default_cat,
            publisher_name=item["publisher_name"],
        )

        if item.get("item_type") in ("youtube_video", "x_post") and item.get("external_id"):
            existing = con.execute(
                "SELECT id, cluster_id, deleted_upstream, COALESCE(withdrawn, 0) AS withdrawn, status, thumbnail_url "
                "FROM content_items "
                "WHERE canonical_url=? OR content_hash=? OR (item_type=? AND external_id=?) LIMIT 1",
                (item["canonical_url"], item["content_hash"], item["item_type"], item["external_id"]),
            ).fetchone()
        else:
            existing = con.execute(
                "SELECT id, cluster_id, deleted_upstream, COALESCE(withdrawn, 0) AS withdrawn, status, thumbnail_url "
                "FROM content_items WHERE canonical_url=? OR content_hash=? LIMIT 1",
                (item["canonical_url"], item["content_hash"]),
            ).fetchone()
        if existing:
            deduped_count += 1
            existing_thumb = str(existing["thumbnail_url"] or "").strip()
            incoming_thumb = str(item.get("thumbnail_url") or "").strip()
            if not existing_thumb and incoming_thumb:
                con.execute(
                    "UPDATE content_items SET thumbnail_url=? WHERE id=?",
                    (incoming_thumb, int(existing["id"])),
                )
            if (
                existing["cluster_id"] is not None
                and not int(existing["withdrawn"] or 0)
                and not int(existing["deleted_upstream"] or 0)
                and str(existing["status"] or "") not in ("retracted", "rejected")
            ):
                cid = int(existing["cluster_id"])
                if cid not in touched_cluster_ids:
                    touched_cluster_ids.append(cid)
            continue

        matched_entity_ids = _match_entity_ids(con, f"{item['title']} {item['excerpt']}")
        cluster_id = _find_matching_cluster(
            con,
            title=item["title"],
            category=category,
            published_at=item["published_at"],
            excerpt=item["excerpt"],
            entity_ids=matched_entity_ids,
        )
        if cluster_id is None:
            lang = item["language"]
            t_en = item["title"]
            s_en = item["excerpt"]
            cluster_id = int(
                con.execute(
                    "INSERT INTO story_clusters "
                    "(world_event_id, category, title_en, title_fr, title_rw, "
                    "summary_en, summary_fr, summary_rw, summary_origin, status, "
                    "lead_source_id, source_count, merged_into_cluster_id, "
                    "first_seen_at, last_updated_at, published_at, reviewed_by, reviewed_at) "
                    "VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, 'editorial', 'in_review', ?, 1, NULL, ?, ?, NULL, NULL, NULL)",
                    (
                        category,
                        t_en,
                        t_en if lang == "fr" else "",
                        t_en if lang == "rw" else "",
                        s_en,
                        s_en if lang == "fr" else "",
                        s_en if lang == "rw" else "",
                        data_source_id,
                        item["published_at"],
                        ts,
                    ),
                ).lastrowid
            )
            con.execute(
                "INSERT INTO content_revisions "
                "(target_type, target_id, action, actor_type, actor_id, before_json, after_json, reason, created_at) "
                "VALUES ('cluster', ?, 'draft', ?, ?, NULL, ?, ?, ?)",
                (
                    cluster_id,
                    "human" if actor_id else "system",
                    actor_id,
                    json.dumps({"canonical_url": item["canonical_url"][:180]}),
                    revision_reason[:400],
                    ts,
                ),
            )
        else:
            con.execute(
                "UPDATE story_clusters SET source_count = source_count + 1, last_updated_at = ? WHERE id = ?",
                (ts, cluster_id),
            )

        item_id = int(
            con.execute(
                "INSERT INTO content_items "
                "(item_type, data_source_id, raw_payload_id, canonical_url, external_id, content_hash, "
                "title, excerpt, language, publisher_name, attribution_text, author, channel_id, "
                "duration_seconds, thumbnail_url, embeddable, published_at, fetched_at, cluster_id, cluster_lock, "
                "ai_confidence, deleted_upstream, is_test_data, status) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, NULL, 0, ?, 'in_review')",
                (
                    item["item_type"],
                    data_source_id,
                    raw_payload_id,
                    item["canonical_url"],
                    item["external_id"],
                    item["content_hash"],
                    item["title"],
                    item["excerpt"][:EXCERPT_MAX_CHARS],
                    item["language"],
                    item["publisher_name"],
                    item["attribution_text"],
                    item["author"],
                    item["channel_id"],
                    item["duration_seconds"],
                    item["thumbnail_url"],
                    item_embeddable,
                    item["published_at"],
                    ts,
                    cluster_id,
                    1 if is_test_data else 0,
                ),
            ).lastrowid
        )
        created_item_ids.append(item_id)
        if cluster_id not in touched_cluster_ids:
            touched_cluster_ids.append(cluster_id)

        # Deterministic alias entity matching (zero AI) creating suggested links for human review
        for entity_id in matched_entity_ids:
            already = con.execute(
                "SELECT id FROM content_links "
                "WHERE source_type='cluster' AND source_id=? AND target_type='entity' AND target_id=? LIMIT 1",
                (cluster_id, entity_id),
            ).fetchone()
            if not already:
                con.execute(
                    "INSERT INTO content_links "
                    "(source_type, source_id, target_type, target_id, link_kind, confidence, origin, "
                    "approved_by, approved_at, status, created_at) "
                    "VALUES ('cluster', ?, 'entity', ?, 'about', 0.85, 'rule', NULL, NULL, 'suggested', ?)",
                    (cluster_id, entity_id, ts),
                )

    return {
        "source_key": source_key,
        "feed_url": feed_url,
        "raw_payload_id": raw_payload_id,
        "items_seen": len(parsed_items),
        "items_created": len(created_item_ids),
        "items_deduped": deduped_count,
        "created_item_ids": created_item_ids,
        "cluster_ids": touched_cluster_ids,
    }


def ingest_feed_bytes(
    con,
    *,
    raw_bytes: bytes,
    feed_url: str,
    data_source_id: int | None = None,
    run_id: int | None = None,
    feed_kind: str = "news_rss",
    publisher_name: str = "",
    default_category: str = "Economy",
    default_language: str = "en",
    attribution_license: str = "",
    actor_id: int | None = None,
    is_test_data: bool = False,
    http_status: int = 200,
    max_items: int | None = None,
    now: float | None = None,
) -> dict[str, Any]:
    """Archive raw XML bytes in `raw_payloads` and ingest deduplicated `content_items` + draft clusters."""
    ts = time.time() if now is None else float(now)
    canon_feed = validate_feed_url(feed_url)
    parsed_items = parse_feed_xml(
        raw_bytes,
        feed_url=canon_feed,
        feed_kind=feed_kind,
        publisher_name=publisher_name,
        default_language=default_language,
        attribution_license=attribution_license,
        now=ts,
    )
    if max_items is not None and int(max_items) > 0:
        parsed_items = parsed_items[: int(max_items)]
    feed_logo_url = extract_feed_logo_url(raw_bytes)
    if data_source_id is not None and feed_logo_url:
        con.execute(
            "UPDATE data_sources SET logo_url=?, updated=? "
            "WHERE id=? AND (logo_url IS NULL OR TRIM(logo_url)='')",
            (feed_logo_url, ts, data_source_id),
        )
    res = ingest_normalized_items(
        con,
        parsed_items=parsed_items,
        feed_url=canon_feed,
        raw_bytes=raw_bytes,
        source_key=SOURCE_KEY,
        feed_kind=feed_kind,
        content_type="application/xml",
        data_source_id=data_source_id,
        run_id=run_id,
        default_category=default_category,
        actor_id=actor_id,
        is_test_data=is_test_data,
        http_status=http_status,
        now=ts,
    )
    if feed_logo_url:
        res["feed_logo_url"] = feed_logo_url
    return res


def fetch_and_ingest_feed(
    con,
    *,
    feed_url: str,
    data_source_id: int | None = None,
    feed_kind: str = "news_rss",
    publisher_name: str = "",
    default_category: str = "Economy",
    default_language: str = "en",
    attribution_license: str = "",
    actor_id: int | None = None,
    robots_text: str | None = None,
    fetcher=None,
) -> dict[str, Any]:
    db.assert_not_in_transaction(con, "rss_atom.fetch_and_ingest_feed")
    canon = validate_feed_url(feed_url)
    check_robots_allowed(canon, robots_text=robots_text, fetcher=fetcher)
    started = time.time()
    call = fetcher or (lambda u: connectors.fetch_safe(u, headers={"User-Agent": USER_AGENT}, timeout=15.0))
    resp = call(canon)
    status = int(getattr(resp, "status_code", 200) or 200)
    if status >= 400:
        raise RssAtomError(f"Feed returned HTTP {status}")
    raw_bytes = getattr(resp, "content", None)
    if raw_bytes is None:
        raw_bytes = str(getattr(resp, "text", "") or "").encode("utf-8")

    with db.tx(con):
        result = ingest_feed_bytes(
            con,
            raw_bytes=bytes(raw_bytes),
            feed_url=canon,
            data_source_id=data_source_id,
            feed_kind=feed_kind,
            publisher_name=publisher_name,
            default_category=default_category,
            default_language=default_language,
            attribution_license=attribution_license,
            actor_id=actor_id,
            is_test_data=False,
            http_status=status,
            now=started,
        )
        if data_source_id is not None:
            con.execute(
                "INSERT INTO sync_runs (source_id, job_type, started, ended, outcome, http_status, requests_used, records_changed) "
                "VALUES (?, 'operator-rss-ingest', ?, ?, 'success', ?, 1, ?)",
                (data_source_id, started, time.time(), status, result["items_created"]),
            )
            con.execute(
                "UPDATE data_sources SET health='healthy', last_success=?, last_error=NULL, updated=? WHERE id=?",
                (time.time(), time.time(), data_source_id),
            )
        else:
            runner.record_operator_sync_run(
                con,
                source_key=SOURCE_KEY,
                job_type="operator-rss-ingest",
                started=started,
                outcome="success",
                records_changed=result["items_created"],
                http_status=status,
                requests_used=1,
            )
    created_ids = result.get("created_item_ids") or []
    if created_ids and fetcher is None:
        try:
            enrichment = discovery_media.enrich_items_missing_images(con, created_ids, max_items=6)
            result["media_enrichment"] = enrichment
        except Exception:
            pass
    return result


def run_scheduled_poll(
    con,
    source_row,
    job_row,
    config: dict[str, Any],
    *,
    secret_key: str = "",
    fetcher=None,
) -> dict[str, Any]:
    """Runner callback invoked by `runner.run_source_job` for scheduled RSS/Atom polling."""
    db.assert_not_in_transaction(con, "rss_atom.run_scheduled_poll")
    feed_url = str(config.get("feed_url") or "").strip()
    canon = validate_feed_url(feed_url)
    check_robots_allowed(canon, fetcher=fetcher)
    started = time.time()
    call = fetcher or (lambda u: connectors.fetch_safe(u, headers={"User-Agent": USER_AGENT}, timeout=15.0))
    resp = call(canon)
    status = int(getattr(resp, "status_code", 200) or 200)
    if status >= 400:
        raise RssAtomError(f"Feed returned HTTP {status}")
    raw_bytes = getattr(resp, "content", None)
    if raw_bytes is None:
        raw_bytes = str(getattr(resp, "text", "") or "").encode("utf-8")

    raw_poll = config.get("poll_interval_seconds")
    if raw_poll is None or int(raw_poll or 0) <= 0:
        poll_secs = _normalize_poll_interval(job_row["schedule_seconds"], DEFAULT_POLL_INTERVAL_SECONDS)
    else:
        poll_secs = _normalize_poll_interval(raw_poll, DEFAULT_POLL_INTERVAL_SECONDS)
    max_items_raw = config.get("max_results")
    max_items = int(max_items_raw) if max_items_raw not in (None, "", 0) else None

    with db.tx(con):
        result = ingest_feed_bytes(
            con,
            raw_bytes=bytes(raw_bytes),
            feed_url=canon,
            data_source_id=int(source_row["id"]),
            feed_kind=str(config.get("feed_kind") or "news_rss"),
            publisher_name=str(config.get("publisher_name") or source_row["name"] or ""),
            default_category=str(config.get("default_category") or "Economy"),
            default_language=str(config.get("language") or "en"),
            attribution_license=str(config.get("attribution_license") or ""),
            is_test_data=False,
            http_status=status,
            max_items=max_items,
            now=started,
        )
    created_ids = result.get("created_item_ids") or []
    if created_ids and fetcher is None:
        try:
            discovery_media.enrich_items_missing_images(con, created_ids, max_items=6)
        except Exception:
            pass
    return {
        "requests_used": 1,
        "records_changed": int(result.get("items_created") or 0),
        "next_interval": poll_secs if poll_secs > 0 else DEFAULT_POLL_INTERVAL_SECONDS,
        "http_status": status,
    }

