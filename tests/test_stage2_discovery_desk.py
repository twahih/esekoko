"""Stage 2 tests: Dual-DB Discovery schema, entity seeding, SSRF-safe RSS/Official/YouTube ingestion,
Editorial Desk RBAC isolation, step-up allowlisting, soft linking, Watch curation & revision audit.
"""
from __future__ import annotations

import time
from fastapi.testclient import TestClient

from app import db, db_adapter, discovery_ops, main, pg, rbac
from app.config import Settings
from app.sources import rss_atom


def _setup_app(tmp_path):
    path = str(tmp_path / "stage2.db")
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


def _make_admin(path, app, phone, role, name="Admin"):
    client = TestClient(app)
    res = client.post(
        "/api/register",
        json={"phone": phone, "name": name, "password": "password1", "adult": True},
    )
    assert res.status_code == 200, res.text
    norm_phone = res.json()["phone"] if "phone" in res.json() else f"250{phone.lstrip('0')}"
    con = db.connect(path)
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
    return client, secret, norm_phone


def test_migration_35_dual_db_schema_and_pg_parity(tmp_path):
    path, _app = _setup_app(tmp_path)
    con = db.connect(path)
    try:
        version = con.execute("SELECT MAX(version) FROM schema_migrations").fetchone()[0]
        assert int(version) >= 35

        sqlite_tables = {
            r["name"]
            for r in con.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
        }
        expected_discovery_tables = {
            "entities",
            "entity_aliases",
            "world_events",
            "story_clusters",
            "content_items",
            "content_links",
            "user_follows",
            "watch_queue_items",
            "user_watch_progress",
            "agent_jobs",
            "ai_usage_ledger",
            "content_revisions",
        }
        assert expected_discovery_tables.issubset(sqlite_tables)

        for tbl in expected_discovery_tables:
            assert f"CREATE TABLE IF NOT EXISTS {tbl}" in pg.POSTGRES_SCHEMA

        for parent in ("events", "markets"):
            cols = {r["name"] for r in con.execute(f"PRAGMA table_info({parent})").fetchall()}
            assert "world_event_id" in cols
            assert f"ALTER TABLE {parent} ADD COLUMN IF NOT EXISTS world_event_id" in pg.POSTGRES_SCHEMA

        serial_pk_tables = {
            "entities",
            "world_events",
            "story_clusters",
            "content_items",
            "content_links",
            "watch_queue_items",
            "agent_jobs",
            "ai_usage_ledger",
            "content_revisions",
        }
        assert serial_pk_tables.issubset(db_adapter.TABLES_WITH_ID_PK)
    finally:
        con.close()


def test_initial_entity_seeding_idempotent(tmp_path):
    path, _app = _setup_app(tmp_path)
    con = db.connect(path)
    try:
        before_entities = con.execute("SELECT COUNT(*) FROM entities").fetchone()[0]
        before_aliases = con.execute("SELECT COUNT(*) FROM entity_aliases").fetchone()[0]
        assert before_entities >= 16

        slugs = {r["slug"] for r in con.execute("SELECT slug FROM entities").fetchall()}
        assert {"inst-nisr", "inst-bnr", "league-nba", "league-rpl", "company-bk-group", "metric-rwanda-urban-cpi"}.issubset(slugs)

        # Running seed_initial_entities again must remain idempotent.
        discovery_ops.seed_initial_entities(con)
        con.commit()
        after_entities = con.execute("SELECT COUNT(*) FROM entities").fetchone()[0]
        after_aliases = con.execute("SELECT COUNT(*) FROM entity_aliases").fetchone()[0]
        assert after_entities == before_entities
        assert after_aliases == before_aliases
    finally:
        con.close()


def test_rss_atom_security_truncation_attribution_youtube(tmp_path):
    path, _app = _setup_app(tmp_path)

    # 1. URL / SSRF / XXE / robots.txt protections
    for bad_url in (
        "http://statistics.gov.rw/rss.xml",
        "https://127.0.0.1/rss.xml",
        "https://169.254.169.254/latest/meta-data",
        "https://user:pass@statistics.gov.rw/rss.xml",
    ):
        try:
            rss_atom.validate_feed_url(bad_url)
            raise AssertionError(f"Expected RssAtomError for {bad_url}")
        except rss_atom.RssAtomError:
            pass

    xxe_xml = b'<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><rss></rss>'
    con = db.connect(path)
    try:
        try:
            rss_atom.parse_feed_xml(xxe_xml, feed_url="https://statistics.gov.rw/rss.xml", default_language="en", publisher_name="NISR")
            raise AssertionError("Expected XXE XML rejection")
        except rss_atom.RssAtomError:
            pass

        try:
            rss_atom.check_robots_allowed(
                "https://example.org/private/feed.xml",
                robots_text="User-agent: *\nDisallow: /private/\n",
            )
            raise AssertionError("Expected robots.txt disallow rejection")
        except rss_atom.RssAtomError:
            pass
        assert rss_atom.check_robots_allowed(
            "https://statistics.gov.rw/rss.xml",
            robots_text="User-agent: *\nDisallow: /admin/\n",
        ) is True

        # 2. Long description truncation <= 300 chars + CC BY 4.0 attribution + tracking param stripping
        long_body = "<p>National Institute of Statistics of Rwanda confirms Urban CPI updates. " + ("word " * 120) + "</p>"
        rss_xml = f"""<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>NISR Releases</title>
    <item>
      <title>NISR releases monthly Urban CPI inflation bulletin</title>
      <link>https://statistics.gov.rw/publication/cpi-dec-2026/?utm_source=test&amp;utm_medium=rss</link>
      <description>{long_body}</description>
      <pubDate>Thu, 31 Dec 2026 10:00:00 GMT</pubDate>
    </item>
  </channel>
</rss>""".encode("utf-8")

        with db.tx(con):
            res1 = rss_atom.ingest_feed_bytes(
                con,
                raw_bytes=rss_xml,
                feed_url="https://statistics.gov.rw/rss.xml",
                feed_kind="official_rss",
                publisher_name="NISR",
                default_category="Economy",
                default_language="en",
                is_test_data=True,
            )
        assert res1["items_seen"] == 1
        assert res1["items_created"] == 1
        ci = con.execute("SELECT * FROM content_items WHERE id=?", (res1["created_item_ids"][0],)).fetchone()
        assert ci["item_type"] == "official_data"
        assert ci["canonical_url"] == "https://statistics.gov.rw/publication/cpi-dec-2026"
        assert len(ci["excerpt"]) <= rss_atom.EXCERPT_MAX_CHARS
        assert "<p>" not in ci["excerpt"]
        assert "CC BY 4.0" in ci["attribution_text"]
        assert ci["raw_payload_id"] is not None

        # Dedup check on identical feed re-ingest
        with db.tx(con):
            res2 = rss_atom.ingest_feed_bytes(
                con,
                raw_bytes=rss_xml,
                feed_url="https://statistics.gov.rw/rss.xml",
                feed_kind="official_rss",
                publisher_name="NISR",
                default_category="Economy",
                default_language="en",
                is_test_data=True,
            )
        assert res2["items_created"] == 0
        assert res2["items_deduped"] == 1

        # 3. YouTube channel Atom feed parsing (no video download)
        yt_atom = """<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015"
      xmlns:media="http://search.yahoo.com/mrss/"
      xmlns="http://www.w3.org/2005/Atom">
  <title>BNR Official Channel</title>
  <entry>
    <id>yt:video:dQw4w9WgXcQ</id>
    <yt:videoId>dQw4w9WgXcQ</yt:videoId>
    <yt:channelId>UC_BNR_TEST</yt:channelId>
    <title>BNR Monetary Policy Briefing</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=dQw4w9WgXcQ&amp;feature=rss"/>
    <published>2026-12-31T08:00:00+00:00</published>
    <media:group>
      <media:description>Governor briefing on policy rate decision.</media:description>
      <media:thumbnail url="https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"/>
    </media:group>
  </entry>
</feed>""".encode("utf-8")

        with db.tx(con):
            yt_res = rss_atom.ingest_feed_bytes(
                con,
                raw_bytes=yt_atom,
                feed_url="https://www.youtube.com/feeds/videos.xml?channel_id=UC_BNR_TEST",
                feed_kind="youtube_atom",
                publisher_name="BNR Official YouTube",
                default_category="Finance",
                default_language="en",
                is_test_data=True,
            )
        assert yt_res["items_created"] == 1
        yt_ci = con.execute("SELECT * FROM content_items WHERE id=?", (yt_res["created_item_ids"][0],)).fetchone()
        assert yt_ci["item_type"] == "youtube_video"
        assert yt_ci["external_id"] == "dQw4w9WgXcQ"
        assert yt_ci["channel_id"] == "UC_BNR_TEST"
        assert yt_ci["canonical_url"] == "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
        assert yt_ci["thumbnail_url"] == "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg"
        assert "YouTube" in yt_ci["attribution_text"]
    finally:
        con.close()


def test_content_operator_rbac_isolation_and_step_up_allowlist(tmp_path, monkeypatch):
    for key in ("NVIDIA_API_KEY", "GEMINI_API_KEY", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "LLM_API_KEY"):
        monkeypatch.delenv(key, raising=False)
    path, app = _setup_app(tmp_path)
    editor, _, _ = _make_admin(path, app, "0783100001", "content_operator", "Editor")
    sysop, _, sys_phone = _make_admin(path, app, "0783100002", "system_operator", "SysOp")
    market_admin, _, _ = _make_admin(path, app, "0783100003", "market_creator", "MarketOps")

    # Zero-AI / zero-X posture reported cleanly
    ov = editor.get("/api/admin/v2/discovery/overview")
    assert ov.status_code == 200, ov.text
    ov_json = ov.json()
    assert ov_json["ai_posture"]["ai_enabled"] is False
    assert ov_json["ai_posture"]["monthly_cap_usd"] == 10.0
    assert ov_json["ai_posture"]["monthly_spend_usd"] == 0.0
    assert ov_json["x_posture"]["x_enabled"] is False

    # content_operator strictly blocked from market creation, determinations, and user PII
    assert editor.post(
        "/api/admin/markets",
        json={
            "category": "Economy",
            "title": "Blocked Market",
            "source": "NISR",
            "rules": "Rules",
            "opens_at": int(time.time()),
            "closes_at": int(time.time()) + 3600,
        },
    ).status_code == 403
    assert editor.get("/api/admin/v2/users").status_code == 403
    assert editor.post(
        "/api/admin/markets/1/determine",
        json={"outcome": "yes", "observed_value": "5.0", "source_url": "https://statistics.gov.rw", "evidence_copy": "x"},
    ).status_code == 403

    # content_operator CANNOT add allowlisted Discovery feeds
    add_res = editor.post(
        "/api/admin/v2/discovery/sources",
        json={
            "name": "Blocked Editor Feed",
            "feed_url": "https://statistics.gov.rw/rss.xml",
            "feed_kind": "official_rss",
            "publisher_name": "NISR",
            "default_category": "Economy",
            "language": "en",
            "reason": "Test RBAC",
        },
    )
    assert add_res.status_code == 403

    # system_operator without fresh step-up receives step_up_required, with fresh step-up succeeds
    con = db.connect(path)
    con.execute("UPDATE sessions SET admin_2fa_verified_at=0 WHERE user_id=(SELECT id FROM users WHERE phone=?)", (sys_phone,))
    con.commit()
    con.close()

    stale_add = sysop.post(
        "/api/admin/v2/discovery/sources",
        json={
            "name": "News Feed 1",
            "feed_url": "https://example.org/news1.xml",
            "feed_kind": "news_rss",
            "publisher_name": "News 1",
            "default_category": "Economy",
            "language": "en",
            "reason": "Test step-up",
        },
    )
    assert stale_add.status_code == 403
    assert stale_add.json()["detail"]["code"] == "step_up_required"

    # Refresh step-up and enforce the V1 cap of 3 active news_rss feeds
    con = db.connect(path)
    con.execute("UPDATE sessions SET admin_2fa_verified_at=? WHERE user_id=(SELECT id FROM users WHERE phone=?)", (time.time(), sys_phone))
    con.commit()
    con.close()

    for idx in (1, 2, 3):
        ok_src = sysop.post(
            "/api/admin/v2/discovery/sources",
            json={
                "name": f"News Feed {idx}",
                "feed_url": f"https://example.org/news{idx}.xml",
                "feed_kind": "news_rss",
                "publisher_name": f"News {idx}",
                "default_category": "Economy",
                "language": "en",
                "reason": "Within V1 cap",
            },
        )
        assert ok_src.status_code == 200, ok_src.text

    cap_fail = sysop.post(
        "/api/admin/v2/discovery/sources",
        json={
            "name": "News Feed 4",
            "feed_url": "https://example.org/news4.xml",
            "feed_kind": "news_rss",
            "publisher_name": "News 4",
            "default_category": "Economy",
            "language": "en",
            "reason": "Exceeds V1 3-news-RSS cap",
        },
    )
    assert cap_fail.status_code == 400

    # Create a real open market via market_creator for soft-link testing
    mkt_res = market_admin.post(
        "/api/admin/markets",
        json={
            "category": "Finance",
            "title": "Will BNR hold CBR steady?",
            "source": "BNR",
            "rules": "Resolves YES if BNR holds CBR.",
            "opens_at": int(time.time()) - 60,
            "closes_at": int(time.time()) + 86400,
        },
    )
    assert mkt_res.status_code == 200, mkt_res.text
    market_id = mkt_res.json()["id"]
    con = db.connect(path)
    con.execute("UPDATE markets SET status='open' WHERE id=?", (market_id,))
    con.commit()
    con.close()

    # Editor ingests a YouTube Atom snapshot & curates end-to-end
    yt_xml = """<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <yt:videoId>BNR_VID_001</yt:videoId>
    <yt:channelId>UC_BNR_TEST</yt:channelId>
    <title>BNR Policy Press Conference</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=BNR_VID_001"/>
    <published>2026-12-31T09:00:00+00:00</published>
    <content>Central Bank of Rwanda officials outline inflation outlook.</content>
  </entry>
</feed>"""
    ing = editor.post(
        "/api/admin/v2/discovery/ingest-preview",
        json={
            "feed_url": "https://www.youtube.com/feeds/videos.xml?channel_id=UC_BNR_TEST",
            "feed_kind": "youtube_atom",
            "publisher_name": "BNR Official",
            "default_category": "Finance",
            "language": "en",
            "xml_payload": yt_xml,
            "is_test_data": True,
        },
    )
    assert ing.status_code == 200, ing.text
    cid = ing.json()["cluster_ids"][0]
    item_id = ing.json()["created_item_ids"][0]

    # Edit trilingual brief, then revert to verbatim excerpt
    patch_res = editor.patch(
        f"/api/admin/v2/discovery/clusters/{cid}",
        json={
            "title_rw": "BNR yasobanuye ibyemezo by'inyungu fatizo",
            "summary_en": "Edited editorial summary for EN readers.",
            "summary_fr": "Resume editorial pour les lecteurs FR.",
            "summary_rw": "Incamake y'abanyamakuru kuri politiki y'ifaranga.",
            "reason": "Trilingual brief update",
        },
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["cluster"]["summary_rw"] == "Incamake y'abanyamakuru kuri politiki y'ifaranga."

    rev_res = editor.patch(
        f"/api/admin/v2/discovery/clusters/{cid}",
        json={"revert_to_excerpt": True, "reason": "Revert EN to verbatim excerpt"},
    )
    assert rev_res.status_code == 200
    assert "Central Bank of Rwanda officials outline inflation outlook" in rev_res.json()["cluster"]["summary_en"]

    # Add soft link & approve it
    lk_res = editor.post(
        f"/api/admin/v2/discovery/clusters/{cid}/links",
        json={"target_type": "market", "target_id": market_id, "link_kind": "prediction_card", "reason": "Link open market"},
    )
    assert lk_res.status_code == 200
    link_id = lk_res.json()["link"]["id"]
    assert lk_res.json()["link"]["status"] == "suggested"

    app_lk = editor.post(
        f"/api/admin/v2/discovery/links/{link_id}/decision",
        json={"decision": "approve", "reason": "Verified open market match"},
    )
    assert app_lk.status_code == 200
    assert app_lk.json()["link"]["status"] == "approved"

    # Curate Watch queue
    wq_add = editor.post(
        "/api/admin/v2/discovery/watch-queue",
        json={"content_item_id": item_id, "batch_date": "2026-12-31", "status": "published", "reason": "Add press clip to Watch"},
    )
    assert wq_add.status_code == 200
    assert len(editor.get("/api/admin/v2/discovery/watch-queue?batch_date=2026-12-31").json()["items"]) == 1

    # Approve & publish, escalate opportunity, and confirm immutable revision history
    pub = editor.post(
        f"/api/admin/v2/discovery/clusters/{cid}/decision",
        json={"action": "approve_publish", "reason": "Verified BNR source"},
    )
    assert pub.status_code == 200
    assert pub.json()["cluster"]["status"] == "published"

    esc = editor.post(
        f"/api/admin/v2/discovery/clusters/{cid}/escalate",
        json={"title": "Will Q1 2027 inflation stay below 5%?", "category": "Economy", "notes": "Based on BNR press briefing"},
    )
    assert esc.status_code == 200
    assert esc.json()["suggestion_id"] >= 1

    detail = editor.get(f"/api/admin/v2/discovery/clusters/{cid}").json()
    actions = {r["action"] for r in detail["revisions"]}
    assert {"draft", "edit", "link", "watch_curate", "approve"}.issubset(actions)
