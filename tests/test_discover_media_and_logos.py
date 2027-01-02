"""Tests for Discover real article images, source logos, Control Centre logo upload/backfill,
attribution cleanup, and Instagram/TikTok-style comments sorting/deletion APIs.
"""
from __future__ import annotations

import base64
import time
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from app import db, discovery_media, discovery_search, main
from app.config import Settings
from app.sources import rss_atom


# Minimal valid 1x1 PNG bytes
_TINY_PNG = base64.b64decode(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
)


def _setup_app(tmp_path):
    discovery_search.invalidate_discovery_cache("test_media_setup")
    path = str(tmp_path / "discover_media.db")
    bdir = str(tmp_path / "backups")
    settings = Settings(
        db_path=path,
        mode="play",
        csrf_required=0,
        backup_directory=bdir,
        admin_step_up_ttl_seconds=300,
    )
    app = main.create_app(settings)
    return path, app


def _register_user(app, phone: str, name: str = "Reader"):
    client = TestClient(app)
    res = client.post(
        "/api/register",
        json={"phone": phone, "name": name, "password": "password1", "adult": True},
    )
    assert res.status_code == 200, res.text
    return client


def _login_admin(client: TestClient, path: str, phone: str, role: str = "owner"):
    me = client.get("/api/me")
    norm_phone = me.json()["phone"] if me.status_code == 200 and "phone" in me.json() else phone
    secret = main.totp_secret()
    con = db.connect(path)
    try:
        with db.tx(con):
            con.execute(
                "UPDATE users SET is_admin=1, admin_role=?, totp_secret=?, totp_enabled=1 WHERE phone=?",
                (role, secret, norm_phone),
            )
    finally:
        con.close()
    login = client.post(
        "/api/admin/login",
        json={"phone": norm_phone, "password": "password1", "totp_code": main.totp_code(secret)},
    )
    assert login.status_code == 200, login.text
    return client


def _seed_source(path: str, name: str = "The New Times", logo_url: str | None = None) -> int:
    con = db.connect(path)
    try:
        with db.tx(con):
            now = time.time()
            cur = con.execute(
                "INSERT INTO data_sources "
                "(source_key, name, enabled, config_encrypted, logo_url, created, updated) "
                "VALUES (?,?,?,?,?,?,?)",
                (
                    "rss_atom",
                    name,
                    1,
                    '{"feed_kind":"news_rss","publisher_name":"The New Times","feed_url":"https://www.newtimes.co.rw/rss"}',
                    logo_url,
                    now,
                    now,
                ),
            )
            return int(cur.lastrowid)
    finally:
        con.close()


def _seed_story_with_item(
    path: str,
    *,
    source_id: int | None = None,
    title: str = "APR visit Mukura in crucial clash",
    publisher: str = "The New Times",
    thumbnail_url: str | None = "https://www.newtimes.co.rw/images/apr.jpg",
    attribution_text: str = "The New Times",
    item_type: str = "article",
) -> tuple[int, int]:
    now = time.time()
    con = db.connect(path)
    try:
        with db.tx(con):
            ccur = con.execute(
                "INSERT INTO story_clusters "
                "(category, title_en, title_fr, title_rw, summary_en, summary_fr, summary_rw, "
                "status, source_count, first_seen_at, last_updated_at, published_at) "
                "VALUES (?,?,?,?,?,?,?,'published',1,?,?,?)",
                ("Sports", title, title, title, "Match preview summary.", "Match preview.", "Match preview.", now, now, now),
            )
            cid = int(ccur.lastrowid)
            icur = con.execute(
                "INSERT INTO content_items "
                "(item_type, data_source_id, canonical_url, external_id, content_hash, title, excerpt, "
                "language, publisher_name, attribution_text, thumbnail_url, published_at, fetched_at, "
                "cluster_id, status) "
                "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (
                    item_type,
                    source_id,
                    f"https://www.newtimes.co.rw/article/{cid}",
                    f"ext-{cid}",
                    f"hash-{cid}-{now}",
                    title,
                    "Match preview summary.",
                    "en",
                    publisher,
                    attribution_text,
                    thumbnail_url,
                    now,
                    now,
                    cid,
                    "published",
                ),
            )
            return cid, int(icur.lastrowid)
    finally:
        con.close()


def test_rss_extracts_images_channel_logo_and_clean_attribution():
    xml = b"""<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
      <channel>
        <title>The New Times</title>
        <link>https://www.newtimes.co.rw</link>
        <image>
          <url>https://www.newtimes.co.rw/logo.png</url>
          <title>The New Times</title>
        </image>
        <item>
          <title>Rally Championship expands</title>
          <link>https://www.newtimes.co.rw/sports/rally</link>
          <guid>rally-1</guid>
          <description><![CDATA[<p>Five rounds across East Africa.</p>]]></description>
          <media:content url="https://www.newtimes.co.rw/uploads/rally.jpg" medium="image" />
        </item>
        <item>
          <title>Coffee exports surge</title>
          <link>https://www.newtimes.co.rw/business/coffee</link>
          <guid>coffee-2</guid>
          <enclosure url="https://www.newtimes.co.rw/uploads/coffee.jpg" type="image/jpeg" length="1234" />
          <description><![CDATA[<p>Strong seasonal harvest.</p>]]></description>
        </item>
        <item>
          <title>Inline HTML image story</title>
          <link>https://www.newtimes.co.rw/news/inline</link>
          <guid>inline-3</guid>
          <description><![CDATA[<img src="https://www.newtimes.co.rw/uploads/inline.webp" /><p>Story body.</p>]]></description>
        </item>
      </channel>
    </rss>"""

    assert rss_atom.extract_feed_logo_url(xml) == "https://www.newtimes.co.rw/logo.png"

    parsed = rss_atom.parse_feed_xml(
        xml,
        feed_url="https://www.newtimes.co.rw/rss",
        feed_kind="news_rss",
        publisher_name="The New Times",
    )
    assert len(parsed) == 3
    assert parsed[0]["thumbnail_url"] == "https://www.newtimes.co.rw/uploads/rally.jpg"
    assert parsed[1]["thumbnail_url"] == "https://www.newtimes.co.rw/uploads/coffee.jpg"
    assert parsed[2]["thumbnail_url"] == "https://www.newtimes.co.rw/uploads/inline.webp"
    for item in parsed:
        assert "youtube" not in item["attribution_text"].lower()


def test_sniff_image_type_rejects_svg_and_html():
    assert discovery_media.sniff_image_type(_TINY_PNG) == ("png", "image/png")
    with pytest.raises(discovery_media.MediaValidationError):
        discovery_media.sniff_image_type(b"<svg xmlns='http://www.w3.org/2000/svg'></svg>")
    with pytest.raises(discovery_media.MediaValidationError):
        discovery_media.sniff_image_type(b"<html><script>alert(1)</script></html>")
    assert discovery_media.sniff_image_type(b"GIF89a\x01\x00\x01\x00") == ("gif", "image/gif")
    assert discovery_media.sniff_image_type(b"\xff\xd8\xff\xe0\x00\x10JFIF") == ("jpg", "image/jpeg")


def test_ssrf_blocking_on_remote_media_fetch_and_html_extract(tmp_path):
    db_path = str(tmp_path / "ssrf.db")
    with pytest.raises(ValueError):
        discovery_media.fetch_and_cache_remote_image(db_path, "http://127.0.0.1/secret.png")
    with pytest.raises(ValueError):
        discovery_media.fetch_and_cache_remote_image(db_path, "http://169.254.169.254/latest/meta-data/")
    with pytest.raises(discovery_media.MediaValidationError):
        discovery_media.fetch_and_cache_remote_image(db_path, "file:///etc/passwd")
    with pytest.raises(ValueError):
        discovery_media.extract_page_media("http://127.0.0.1:8001/api/health")

    # Also verify HTML meta parser extracts og:image and PNG icon while skipping SVG
    extracted = discovery_media.extract_page_media(
        "https://www.newtimes.co.rw/article/42",
        html_text=(
            "<html><head>"
            '<meta property="og:image" content="/uploads/hero.jpg" />'
            '<link rel="icon" type="image/svg+xml" href="/icon.svg" />'
            '<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />'
            "</head></html>"
        ),
    )
    assert extracted["image_url"] == "https://www.newtimes.co.rw/uploads/hero.jpg"
    assert extracted["icon_url"] == "https://www.newtimes.co.rw/apple-touch-icon.png"


def test_source_logo_upload_serve_validation_and_delete(tmp_path):
    path, app = _setup_app(tmp_path)
    src_id = _seed_source(path, name="The New Times")
    cid, iid = _seed_story_with_item(path, source_id=src_id)

    reader = _register_user(app, "+250788410001", "Alice")
    admin = _login_admin(_register_user(app, "+250788410002", "Admin"), path, "+250788410002")

    data_url = f"data:image/png;base64,{base64.b64encode(_TINY_PNG).decode('ascii')}"

    # Unprivileged reader cannot upload logos
    denied = reader.post(
        f"/api/admin/v2/discovery/sources/{src_id}/logo",
        json={"data_base64": data_url, "filename": "logo.png"},
    )
    assert denied.status_code in (401, 403)

    # SVG is strictly rejected
    svg_b64 = base64.b64encode(b"<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>").decode("ascii")
    bad_svg = admin.post(
        f"/api/admin/v2/discovery/sources/{src_id}/logo",
        json={"data_base64": f"data:image/svg+xml;base64,{svg_b64}", "filename": "evil.svg"},
    )
    assert bad_svg.status_code == 400

    # Oversized (> 2 MB) rejected
    big_b64 = base64.b64encode(_TINY_PNG + b"\x00" * (2 * 1024 * 1024 + 64)).decode("ascii")
    too_big = admin.post(
        f"/api/admin/v2/discovery/sources/{src_id}/logo",
        json={"data_base64": big_b64, "filename": "big.png"},
    )
    assert too_big.status_code == 400

    # Valid PNG upload succeeds and serves with nosniff
    ok = admin.post(
        f"/api/admin/v2/discovery/sources/{src_id}/logo",
        json={"data_base64": data_url, "filename": "nt.png"},
    )
    assert ok.status_code == 200, ok.text
    logo_url = ok.json()["logo_url"]
    assert logo_url.startswith("/api/discovery/source-logos/")

    served = reader.get(logo_url)
    assert served.status_code == 200
    assert served.headers.get("content-type") == "image/png"
    assert served.headers.get("x-content-type-options") == "nosniff"
    assert served.content == _TINY_PNG

    # Path traversal is rejected
    trav = reader.get("/api/discovery/source-logos/..%2F..%2Fetc%2Fpasswd")
    assert trav.status_code in (400, 404)

    # Feed exposes publisher_logo_url & same-origin thumbnail_proxy_url
    feed = reader.get("/api/discovery/feed?tab=latest").json()
    card = next(c for c in feed["clusters"] if c["id"] == cid)
    assert card["publisher_logo_url"] == logo_url
    assert card["items"][0]["source_logo_url"] == logo_url
    assert card["items"][0]["thumbnail_proxy_url"] == f"/api/discovery/media/item/{iid}"

    # Unknown media ID returns 404 (no open proxy)
    assert reader.get("/api/discovery/media/item/999999").status_code == 404
    assert reader.get("/api/discovery/media/source/999999").status_code == 404

    # Delete removes logo from DB and filesystem
    deleted = admin.delete(f"/api/admin/v2/discovery/sources/{src_id}/logo")
    assert deleted.status_code == 200, deleted.text
    assert reader.get(logo_url).status_code == 404


def test_social_comments_sort_top_newest_and_owner_delete(tmp_path):
    path, app = _setup_app(tmp_path)
    src_id = _seed_source(path)
    cid, _ = _seed_story_with_item(path, source_id=src_id)

    alice = _register_user(app, "+250788420001", "Alice")
    bob = _register_user(app, "+250788420002", "Bob")

    p1 = alice.post(
        "/api/social/posts",
        json={"target_type": "cluster", "target_id": str(cid), "body": "First comment"},
    ).json()
    p2 = bob.post(
        "/api/social/posts",
        json={"target_type": "cluster", "target_id": str(cid), "body": "Popular comment"},
    ).json()
    # Reply on p1
    rep = bob.post(
        "/api/social/posts",
        json={"target_type": "cluster", "target_id": str(cid), "parent_id": p1["id"], "body": "Nice take!"},
    ).json()
    assert rep["id"]

    # Like p2 so it ranks first under sort=top
    assert alice.post(f"/api/social/posts/{p2['id']}/like").status_code == 200

    top_res = alice.get(f"/api/social/posts?target_type=cluster&target_id={cid}&sort=top").json()
    assert top_res["total_count"] == 3
    assert [it["id"] for it in top_res["items"]] == [p2["id"], p1["id"]]

    newest_res = alice.get(f"/api/social/posts?target_type=cluster&target_id={cid}&sort=newest").json()
    assert [it["id"] for it in newest_res["items"]] == [p2["id"], p1["id"]]

    # Bob cannot delete Alice's comment
    deny = bob.delete(f"/api/social/posts/{p1['id']}")
    assert deny.status_code == 403

    # Alice deletes her own comment -> also hides its reply
    rem = alice.delete(f"/api/social/posts/{p1['id']}")
    assert rem.status_code == 200, rem.text

    after = alice.get(f"/api/social/posts?target_type=cluster&target_id={cid}&sort=newest").json()
    assert after["total_count"] == 1
    assert [it["id"] for it in after["items"]] == [p2["id"]]


def test_admin_media_backfill_endpoint(tmp_path):
    path, app = _setup_app(tmp_path)
    src_id = _seed_source(path, logo_url=None)
    cid, iid = _seed_story_with_item(path, source_id=src_id, thumbnail_url=None)
    admin = _login_admin(_register_user(app, "+250788430001", "Admin"), path, "+250788430001")

    with patch.object(
        discovery_media,
        "extract_page_media",
        return_value={
            "image_url": "https://www.newtimes.co.rw/images/og-apr.jpg",
            "icon_url": "https://www.newtimes.co.rw/apple-touch-icon.png",
        },
    ):
        res = admin.post(
            "/api/admin/v2/discovery/media/backfill",
            json={"limit_items": 10, "limit_sources": 5},
        )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["items_updated"] == 1
    assert body["sources_updated"] == 1

    feed = admin.get("/api/discovery/feed?tab=latest").json()
    card = next(c for c in feed["clusters"] if c["id"] == cid)
    assert card["items"][0]["thumbnail_url"] == "https://www.newtimes.co.rw/images/og-apr.jpg"
    assert card["items"][0]["thumbnail_proxy_url"] == f"/api/discovery/media/item/{iid}"
    assert card["publisher_logo_url"] == f"/api/discovery/media/source/{src_id}"


def test_html_extract_jsonld_and_article_img_skip_non_hero():
    # JSON-LD @graph NewsArticle fallback when og:image & twitter:image are absent
    html_jsonld = """
    <html><head>
      <script type="application/ld+json">
      {
        "@context": "https://schema.org",
        "@graph": [
          {"@type": "Organization", "logo": "https://www.example.rw/logo.png"},
          {"@type": "NewsArticle", "image": {"@type": "ImageObject", "url": "https://www.example.rw/uploads/story-hero.jpg"}}
        ]
      }
      </script>
    </head><body></body></html>
    """
    out_ld = discovery_media.extract_page_media("https://www.newtimes.co.rw/article/1", html_text=html_jsonld)
    assert out_ld["image_url"] == "https://www.example.rw/uploads/story-hero.jpg"

    # Main <article> <img> fallback skips header logo, author photo, and tiny tracker pixels
    html_article = """
    <html><body>
      <header><img src="/images/site-logo.png" width="200" height="60" /></header>
      <article>
        <img src="/uploads/authors/reporter.jpg" width="400" height="400" />
        <img src="/pixel.gif" width="1" height="1" />
        <img src="/uploads/2026/diplomacy-main.jfif" width="1200" height="675" />
      </article>
      <footer><img src="/images/partner-banner.png" width="300" height="90" /></footer>
    </body></html>
    """
    out_art = discovery_media.extract_page_media("https://www.newtimes.co.rw/article/2", html_text=html_article)
    assert out_art["image_url"] == "https://www.newtimes.co.rw/uploads/2026/diplomacy-main.jfif"


def test_rss_jfif_and_author_skip_plus_dedupe_backfill(tmp_path):
    xml = b"""<?xml version="1.0" encoding="UTF-8"?>
    <rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
      <channel>
        <title>The New Times</title>
        <link>https://www.newtimes.co.rw</link>
        <item>
          <title>Rwanda expands diplomatic footprint</title>
          <link>https://www.newtimes.co.rw/article/41503/news/politics/diplomacy</link>
          <guid>nt-41503</guid>
          <description><![CDATA[<p>Diplomatic missions update.</p>]]></description>
          <enclosure url="https://www.newtimes.co.rw/thenewtimes/uploads/authors/john.jpg" type="image/jpeg" />
          <media:content url="https://www.newtimes.co.rw/thenewtimes/uploads/images/2026/12/hero.jfif" medium="image" />
        </item>
      </channel>
    </rss>"""
    parsed = rss_atom.parse_feed_xml(
        xml,
        feed_url="https://www.newtimes.co.rw/rssFeed/14",
        feed_kind="news_rss",
        publisher_name="The New Times",
    )
    assert len(parsed) == 1
    assert parsed[0]["thumbnail_url"] == "https://www.newtimes.co.rw/thenewtimes/uploads/images/2026/12/hero.jfif"

    # Seed existing row with NULL thumbnail_url, then re-ingest via dedupe -> must backfill thumbnail_url
    path, _app = _setup_app(tmp_path)
    src_id = _seed_source(path)
    con = db.connect(path)
    try:
        with db.tx(con):
            con.execute(
                "INSERT INTO story_clusters (category, title_en, summary_en, status, source_count, first_seen_at, last_updated_at, published_at) "
                "VALUES ('Economy', 'Rwanda expands diplomatic footprint', 'Update', 'in_review', 1, ?, ?, ?)",
                (time.time(), time.time(), time.time()),
            )
            cid = int(con.execute("SELECT last_insert_rowid()").fetchone()[0])
            con.execute(
                "INSERT INTO content_items (item_type, data_source_id, canonical_url, external_id, content_hash, title, excerpt, language, publisher_name, attribution_text, thumbnail_url, published_at, fetched_at, cluster_id, status) "
                "VALUES ('article', ?, ?, 'nt-41503', 'oldhash', 'Rwanda expands diplomatic footprint', 'Update', 'en', 'The New Times', 'The New Times', NULL, ?, ?, ?, 'in_review')",
                (src_id, parsed[0]["canonical_url"], time.time(), time.time(), cid),
            )
            res = rss_atom.ingest_normalized_items(
                con,
                parsed_items=parsed,
                feed_url="https://www.newtimes.co.rw/rssFeed/14",
                raw_bytes=xml,
                data_source_id=src_id,
            )
        assert res["items_deduped"] == 1
        row = con.execute("SELECT thumbnail_url FROM content_items WHERE canonical_url=?", (parsed[0]["canonical_url"],)).fetchone()
        assert row["thumbnail_url"] == "https://www.newtimes.co.rw/thenewtimes/uploads/images/2026/12/hero.jfif"
    finally:
        con.close()


def test_negative_cache_and_enrich_items_missing_images(tmp_path):
    class FakeBlockedResp:
        status_code = 403
        headers = {"cf-mitigated": "challenge", "content-type": "text/html"}

        def __enter__(self):
            return self

        def __exit__(self, *_args):
            return False

    db_path = str(tmp_path / "negcache.db")
    blocked_url = "https://www.newtimes.co.rw/thenewtimes/uploads/images/blocked-test-999.jfif"
    discovery_media.clear_negative_cache(blocked_url)
    calls = {"n": 0}

    def fake_stream(*args, **kwargs):
        calls["n"] += 1
        return FakeBlockedResp()

    with patch("app.discovery_media.connectors.safe_url", return_value=blocked_url), patch(
        "app.discovery_media.http_safe.pooled_stream", side_effect=fake_stream
    ):
        with pytest.raises(discovery_media.MediaValidationError, match="bot challenge"):
            discovery_media.fetch_and_cache_remote_image(db_path, blocked_url)
        first_calls = calls["n"]
        # Second call immediately hits 15-min negative cache without repeating upstream HTTP request
        with pytest.raises(discovery_media.MediaValidationError):
            discovery_media.fetch_and_cache_remote_image(db_path, blocked_url)
        assert calls["n"] == first_calls == 1
    discovery_media.clear_negative_cache(blocked_url)

    # Post-ingest automatic enrichment updates blank article rows outside transactions
    path, _app = _setup_app(tmp_path)
    src_id = _seed_source(path, logo_url=None)
    _cid, iid = _seed_story_with_item(path, source_id=src_id, thumbnail_url=None)
    con = db.connect(path)
    try:
        out = discovery_media.enrich_items_missing_images(
            con,
            [iid],
            max_items=6,
            extractor=lambda _u: {
                "image_url": "https://www.ktpress.rw/wp-content/uploads/hero.jpg",
                "icon_url": "https://www.ktpress.rw/favicon.png",
            },
        )
        assert out["updated"] == 1
        item_row = con.execute("SELECT thumbnail_url FROM content_items WHERE id=?", (iid,)).fetchone()
        src_row = con.execute("SELECT logo_url FROM data_sources WHERE id=?", (src_id,)).fetchone()
        assert item_row["thumbnail_url"] == "https://www.ktpress.rw/wp-content/uploads/hero.jpg"
        assert src_row["logo_url"] == "https://www.ktpress.rw/favicon.png"
    finally:
        con.close()

