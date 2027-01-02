"""Stage 6 tests: FTS5/tsvector search parity, cursor pagination, neutral ranking,
greedy diversity cap, feed caching & invalidation, and authenticated SSE stream."""
from __future__ import annotations

import asyncio
import time
from pathlib import Path

from fastapi.testclient import TestClient

from app import db, discovery_search, main, pg
from app.config import Settings


def _setup_app(tmp_path: Path):
    path = str(tmp_path / "stage6_search.db")
    bdir = str(tmp_path / "backups")
    settings = Settings(
        db_path=path,
        mode="play",
        csrf_required=0,
        backup_directory=bdir,
        admin_step_up_ttl_seconds=300,
    )
    app = main.create_app(settings)
    return path, settings, app


def _register_user(app, phone: str, name: str = "Reader"):
    client = TestClient(app)
    res = client.post(
        "/api/register",
        json={"phone": phone, "name": name, "password": "password1", "adult": True},
    )
    assert res.status_code == 200, res.text
    return client


def _make_admin(path: str, app, phone: str, role: str, name: str = "Editor"):
    client = _register_user(app, phone, name)
    con = db.connect(path)
    norm_phone = f"250{phone.lstrip('0')}"
    secret = main.totp_secret()
    con.execute(
        "UPDATE users SET is_admin=1,admin_role=?,totp_secret=?,totp_enabled=1 WHERE phone=?",
        (role, secret, norm_phone),
    )
    con.commit()
    con.close()
    login = client.post(
        "/api/admin/login",
        json={"phone": norm_phone, "password": "password1", "totp_code": main.totp_code(secret)},
    )
    assert login.status_code == 200, login.text
    return client


def _insert_story(
    con,
    *,
    title_en: str,
    title_fr: str = "",
    title_rw: str = "",
    summary_en: str = "",
    category: str = "Economy",
    publisher: str = "Times RW",
    excerpt: str = "",
    published_at: float,
    status: str = "published",
    deleted_upstream: int = 0,
    url: str,
) -> tuple[int, int]:
    cid = int(
        con.execute(
            "INSERT INTO story_clusters "
            "(category, title_en, title_fr, title_rw, summary_en, summary_fr, summary_rw, "
            "summary_origin, status, source_count, first_seen_at, last_updated_at, published_at) "
            "VALUES (?, ?, ?, ?, ?, '', '', 'editorial', ?, 1, ?, ?, ?)",
            (
                category,
                title_en,
                title_fr,
                title_rw,
                summary_en,
                status,
                published_at,
                published_at,
                published_at if status == "published" else None,
            ),
        ).lastrowid
    )
    iid = int(
        con.execute(
            "INSERT INTO content_items "
            "(item_type, canonical_url, external_id, content_hash, title, excerpt, language, "
            "publisher_name, attribution_text, author, published_at, fetched_at, cluster_id, "
            "cluster_lock, deleted_upstream, is_test_data, status) "
            "VALUES ('article', ?, '', ?, ?, ?, 'en', ?, ?, '', ?, ?, ?, 0, ?, 1, ?)",
            (
                url,
                f"hash-{url}",
                title_en,
                excerpt or summary_en,
                publisher,
                f"Source: {publisher}",
                published_at,
                published_at,
                cid,
                deleted_upstream,
                status,
            ),
        ).lastrowid
    )
    return cid, iid


def test_migration_36_fts5_and_postgres_tsvector_parity(tmp_path: Path):
    path, _settings, _app = _setup_app(tmp_path)
    con = db.connect(path)
    version = con.execute("SELECT MAX(version) FROM schema_migrations").fetchone()[0]
    assert int(version) >= 36

    tables = {
        r["name"]
        for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
    }
    assert "story_clusters_fts" in tables
    assert "content_items_fts" in tables
    assert "entities_fts" in tables
    con.close()

    # PostgreSQL parity check: tsvector GIN & pg_trgm indexes declared in pg.POSTGRES_SCHEMA
    pg_sql = pg.POSTGRES_SCHEMA
    assert "CREATE EXTENSION IF NOT EXISTS pg_trgm" in pg_sql
    assert "ix_story_clusters_tsv" in pg_sql
    assert "ix_story_clusters_title_trgm" in pg_sql
    assert "ix_content_items_tsv" in pg_sql
    assert "ix_entities_tsv" in pg_sql
    assert "ix_entities_name_trgm" in pg_sql


def test_fts5_query_sanitization_multilingual_typo_and_pagination(tmp_path: Path):
    path, _settings, app = _setup_app(tmp_path)
    reader = _register_user(app, "0788600101", "Search Reader")

    # Sanitizer strips dangerous syntax & FTS operators
    assert discovery_search.build_fts5_query('") OR 1=1 NOT NEAR * : --') == '"1"*'
    assert discovery_search.build_fts5_query("   ") == ""
    assert discovery_search.build_fts5_query("Kigali cafés & économie") == '"kigali"* "cafés"* "économie"*'

    now = time.time()
    con = db.connect(path)
    with db.tx(con):
        c1, _ = _insert_story(
            con,
            title_en="Bralirwa announces expansion in Rubavu",
            title_fr="Bralirwa annonce une expansion régionale à Rubavu",
            title_rw="Bralirwa yatangaje kwagura ibikorwa i Rubavu",
            summary_en="Beverage maker expands production lines.",
            category="Companies",
            publisher="Kigali Business Wire",
            published_at=now - 600,
            url="https://example.org/bralirwa-1",
        )
        c2, _ = _insert_story(
            con,
            title_en="Rwanda coffee exports reach record quarter",
            summary_en="European buyers increase demand for specialty beans.",
            category="Economy",
            publisher="Isango Star",
            published_at=now - 1200,
            url="https://example.org/coffee-1",
        )
        c3, _ = _insert_story(
            con,
            title_en="Rwanda coffee harvests boosted by rainfall",
            summary_en="Farmers expect strong yields in Western Province.",
            category="Economy",
            publisher="Times RW",
            published_at=now - 1800,
            url="https://example.org/coffee-2",
        )
        # Draft story MUST NOT appear in reader search
        c_draft, _ = _insert_story(
            con,
            title_en="Unpublished Rwanda coffee secret draft",
            summary_en="Never shown to readers.",
            category="Economy",
            publisher="Internal Desk",
            published_at=now - 100,
            status="in_review",
            url="https://example.org/coffee-draft",
        )
        # Deleted upstream item should not match by its item text
        _insert_story(
            con,
            title_en="Public update headline",
            summary_en="Visible placeholder.",
            excerpt="DeletedUpstreamToken999",
            category="Culture",
            publisher="X Outlet",
            published_at=now - 2400,
            deleted_upstream=1,
            url="https://example.org/deleted-x",
        )
    con.close()

    # Exact prefix & multilingual diacritic-insensitive match
    r_fr = reader.get("/api/discovery/search?q=regionale")
    assert r_fr.status_code == 200, r_fr.text
    assert r_fr.json()["search_engine"] == "fts5"
    assert [s["id"] for s in r_fr.json()["stories"]] == [c1]

    # Publisher match via content_items_fts
    r_pub = reader.get("/api/discovery/search?q=Isango")
    assert r_pub.status_code == 200
    assert [s["id"] for s in r_pub.json()["stories"]] == [c2]

    # Typo tolerance ("Bralirw" missing trailing 'a', and "Rubavuu" extra char)
    r_typo = reader.get("/api/discovery/search?q=Bralirw")
    assert r_typo.status_code == 200
    assert c1 in [s["id"] for s in r_typo.json()["stories"]]

    r_typo_word = reader.get("/api/discovery/search?q=Rubavuu")
    assert r_typo_word.status_code == 200
    assert c1 in [s["id"] for s in r_typo_word.json()["stories"]]

    # Malicious FTS syntax does not raise 500
    r_bad = reader.get('/api/discovery/search?q=") OR * NOT (a:b')
    assert r_bad.status_code == 200

    # Draft story never returned; deleted upstream excerpt never matched
    r_draft = reader.get("/api/discovery/search?q=coffee")
    assert r_draft.status_code == 200
    draft_ids = [s["id"] for s in r_draft.json()["stories"]]
    assert c_draft not in draft_ids
    assert c2 in draft_ids and c3 in draft_ids

    r_del = reader.get("/api/discovery/search?q=DeletedUpstreamToken999")
    assert r_del.status_code == 200
    assert r_del.json()["stories"] == []

    # Cursor pagination across search results (limit=1)
    page1 = reader.get("/api/discovery/search?q=coffee&limit=1")
    assert page1.status_code == 200
    p1 = page1.json()
    assert len(p1["stories"]) == 1
    assert p1["has_more"] is True
    assert p1["next_cursor"]

    page2 = reader.get(f"/api/discovery/search?q=coffee&limit=1&cursor={p1['next_cursor']}")
    assert page2.status_code == 200
    p2 = page2.json()
    assert len(p2["stories"]) == 1
    assert p2["stories"][0]["id"] != p1["stories"][0]["id"]
    assert p2["has_more"] is False


def test_neutral_ranking_ignores_volume_and_enforces_diversity_cap(tmp_path: Path):
    path, _settings, app = _setup_app(tmp_path)
    reader = _register_user(app, "0788600102", "Neutral Reader")
    now = time.time()

    # Mandatory invariant: inflating trading volume/odds/bets produces EXACTLY 0 score delta
    base_story = {
        "id": 10,
        "published_at": now - 7200,
        "followed_match": False,
        "publishers": ["Times RW"],
    }
    inflated_story = {
        **base_story,
        "volume": 999_999_999,
        "trade_count": 500_000,
        "price_move_24h": 45.0,
        "open_interest": 10_000_000,
    }
    assert discovery_search.compute_neutral_rank_score(base_story, now=now) == discovery_search.compute_neutral_rank_score(
        inflated_story, now=now
    )

    # Greedy diversity pass: never >2 consecutive from same category or lead publisher
    con = db.connect(path)
    with db.tx(con):
        # Insert 4 newest Sports stories from the exact same publisher
        for idx in range(4):
            _insert_story(
                con,
                title_en=f"Sports update number {idx + 1}",
                category="Sports",
                publisher="SingleSportsPub",
                published_at=now - (idx * 60),
                url=f"https://example.org/sp-{idx}",
            )
        # Insert 2 slightly older Economy stories from a different publisher
        for idx in range(2):
            _insert_story(
                con,
                title_en=f"Economy brief number {idx + 1}",
                category="Economy",
                publisher="EcoDaily",
                published_at=now - (300 + idx * 60),
                url=f"https://example.org/ec-{idx}",
            )
    con.close()

    # Clear cache so feed computes cleanly
    discovery_search.invalidate_discovery_cache("test_reset")

    feed_res = reader.get("/api/discovery/feed?tab=for_you&limit=10")
    assert feed_res.status_code == 200, feed_res.text
    data = feed_res.json()
    assert data["ranking_policy"] == "neutral_freshness_follows_variety"
    assert data["diversity_cap"] == 2
    assert data["search_engine"] == "fts5"
    assert data["cache_hit"] is False

    clusters = data["clusters"]
    assert len(clusters) == 6
    # Verify max consecutive category <= 2 AND max consecutive lead publisher <= 2
    for i in range(len(clusters) - 2):
        cats = [c["category"] for c in clusters[i : i + 3]]
        pubs = [c["publishers"][0] for c in clusters[i : i + 3]]
        assert len(set(cats)) > 1, f"Exceeded max-2 consecutive category cap: {cats}"
        assert len(set(pubs)) > 1, f"Exceeded max-2 consecutive publisher cap: {pubs}"

    # Second identical request hits cache
    cached_res = reader.get("/api/discovery/feed?tab=for_you&limit=10")
    assert cached_res.status_code == 200
    assert cached_res.json()["cache_hit"] is True

    # Editorial mutation invalidates cache immediately
    editor = _make_admin(path, app, "0788600103", "content_operator", "Editor Six")
    target_id = clusters[0]["id"]
    edit_res = editor.patch(
        f"/api/admin/v2/discovery/clusters/{target_id}",
        json={"title_en": "Updated headline after edit", "reason": "Verify cache invalidation"},
    )
    assert edit_res.status_code == 200, edit_res.text

    after_edit = reader.get("/api/discovery/feed?tab=for_you&limit=10")
    assert after_edit.status_code == 200
    assert after_edit.json()["cache_hit"] is False


def test_discovery_stream_requires_auth_and_registers_sse(tmp_path: Path):
    _path, _settings, app = _setup_app(tmp_path)
    anon = TestClient(app)
    assert anon.get("/api/discovery/stream").status_code == 401

    def _iter_routes(routes):
        for r in routes:
            orig = getattr(r, "original_router", None)
            if orig is not None:
                yield from _iter_routes(orig.routes)
            else:
                yield r

    # Verify route exists with SSE streaming handler
    route = next((r for r in _iter_routes(app.routes) if getattr(r, "path", None) == "/api/discovery/stream"), None)
    assert route is not None

    async def _sample_first_chunk():
        class _FakeReq:
            async def is_disconnected(self):
                return False

        resp = await route.endpoint(_FakeReq(), user={"id": 1})
        assert resp.media_type == "text/event-stream"
        agen = resp.body_iterator
        chunk = await agen.__anext__()
        await agen.aclose()
        return chunk

    first_chunk = asyncio.run(_sample_first_chunk())
    assert "event: discovery" in first_chunk
    assert "discovery_update" in first_chunk
