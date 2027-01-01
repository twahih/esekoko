"""Stage 5 tests: Deterministic story clustering, period guards, split/merge (`cluster_lock=1`), and redirects."""
from __future__ import annotations

import time
from pathlib import Path

from fastapi.testclient import TestClient

from app import db, discovery_clustering, main
from app.config import Settings
from app.sources import rss_atom


def _setup_app(tmp_path: Path):
    path = str(tmp_path / "clustering_stage5.db")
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


def _make_admin(path: str, app, phone: str, role: str, name: str = "Editor"):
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
    step_up = client.post("/api/admin/totp/step-up", json={"code": main.totp_code(secret)})
    assert step_up.status_code == 200, step_up.text
    return client


def _insert_cluster_with_item(
    con,
    *,
    title: str,
    excerpt: str = "",
    category: str = "Sports",
    published_at: float,
    url: str,
    publisher: str = "Times RW",
    status: str = "in_review",
    cluster_lock: int = 0,
) -> tuple[int, int]:
    cid = int(
        con.execute(
            "INSERT INTO story_clusters "
            "(category, title_en, title_fr, title_rw, summary_en, summary_fr, summary_rw, "
            "summary_origin, status, source_count, first_seen_at, last_updated_at, published_at) "
            "VALUES (?, ?, '', '', ?, '', '', 'editorial', ?, 1, ?, ?, ?)",
            (
                category,
                title,
                excerpt,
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
            "VALUES ('article', ?, '', ?, ?, ?, 'en', ?, ?, '', ?, ?, ?, ?, 0, 1, ?)",
            (
                url,
                f"hash-{url}",
                title,
                excerpt,
                publisher,
                f"Source: {publisher}",
                published_at,
                published_at,
                cid,
                cluster_lock,
                status,
            ),
        ).lastrowid
    )
    return cid, iid


def test_deterministic_scoring_precision_and_recall():
    base_ts = 1_760_000_000.0

    # Same derby match reported by two outlets within 4 hours -> merges
    derby = discovery_clustering.score_cluster_pair(
        title_a="APR FC beats Rayon Sports 2-1 in Kigali derby clash",
        title_b="Rayon Sports beaten 2-1 by APR FC in Kigali derby",
        category_a="Sports",
        category_b="Sports",
        published_a=base_ts,
        published_b=base_ts + 4 * 3600,
    )
    assert derby["matched"] is True
    assert derby["period_conflict"] is False

    # Matchweek 16 vs Matchweek 17 -> MUST stay separate
    mw = discovery_clustering.score_cluster_pair(
        title_a="APR FC faces Rayon Sports in Matchweek 16 preview",
        title_b="APR FC faces Rayon Sports in Matchweek 17 preview",
        category_a="Sports",
        category_b="Sports",
        published_a=base_ts,
        published_b=base_ts + 2 * 3600,
    )
    assert mw["period_conflict"] is True
    assert mw["matched"] is False

    # Q1 vs Q2 GDP report -> MUST stay separate
    quarter = discovery_clustering.score_cluster_pair(
        title_a="NISR releases Rwanda GDP growth figures for Q1 2026",
        title_b="NISR releases Rwanda GDP growth figures for Q2 2026",
        category_a="Economy",
        category_b="Economy",
        published_a=base_ts,
        published_b=base_ts + 3600,
    )
    assert quarter["period_conflict"] is True
    assert quarter["matched"] is False

    # Month abbreviation conflict (Jan vs Feb) -> MUST stay separate
    month = discovery_clustering.score_cluster_pair(
        title_a="BNR maintains central bank rate in Jan policy meeting",
        title_b="BNR maintains central bank rate in February policy meeting",
        category_a="Finance",
        category_b="Finance",
        published_a=base_ts,
        published_b=base_ts + 3600,
    )
    assert month["period_conflict"] is True
    assert month["matched"] is False

    # Same headline > 48 hours apart -> MUST stay separate
    stale = discovery_clustering.score_cluster_pair(
        title_a="APR FC beats Rayon Sports in Kigali derby clash",
        title_b="APR FC beats Rayon Sports in Kigali derby clash",
        category_a="Sports",
        category_b="Sports",
        published_a=base_ts,
        published_b=base_ts + 50 * 3600,
    )
    assert stale["in_window"] is False
    assert stale["matched"] is False

    # Shared entities lift borderline headlines inside 48h window
    ent_match = discovery_clustering.score_cluster_pair(
        title_a="BK Group posts higher net profit margin",
        title_b="BK Group quarterly profit rises on lending growth",
        category_a="Companies",
        category_b="Companies",
        published_a=base_ts,
        published_b=base_ts + 6 * 3600,
        entities_a={42},
        entities_b={42},
    )
    assert ent_match["shared_entity_ids"] == [42]
    assert ent_match["matched"] is True


def test_rss_ingestion_uses_stage5_period_guards(tmp_path: Path):
    path, _settings, _app = _setup_app(tmp_path)
    con = db.connect(path)
    now = time.time()

    with db.tx(con):
        first = rss_atom.ingest_normalized_items(
            con,
            parsed_items=[
                {
                    "item_type": "article",
                    "canonical_url": "https://example.org/matchweek-16",
                    "external_id": "mw16",
                    "content_hash": "hash-mw16",
                    "title": "APR FC vs Rayon Sports Matchweek 16 lineup confirmed",
                    "excerpt": "Derby squad news for Matchweek 16.",
                    "language": "en",
                    "publisher_name": "Example Sports",
                    "attribution_text": "Source: Example Sports",
                    "author": "",
                    "channel_id": None,
                    "duration_seconds": None,
                    "thumbnail_url": None,
                    "published_at": now,
                },
                {
                    "item_type": "article",
                    "canonical_url": "https://example.org/matchweek-17",
                    "external_id": "mw17",
                    "content_hash": "hash-mw17",
                    "title": "APR FC vs Rayon Sports Matchweek 17 lineup confirmed",
                    "excerpt": "Derby squad news for Matchweek 17.",
                    "language": "en",
                    "publisher_name": "Example Sports",
                    "attribution_text": "Source: Example Sports",
                    "author": "",
                    "channel_id": None,
                    "duration_seconds": None,
                    "thumbnail_url": None,
                    "published_at": now + 1800,
                },
                {
                    "item_type": "article",
                    "canonical_url": "https://example.org/matchweek-16-recap",
                    "external_id": "mw16-2",
                    "content_hash": "hash-mw16-2",
                    "title": "Rayon Sports vs APR FC Matchweek 16 lineup news",
                    "excerpt": "Matchweek 16 update.",
                    "language": "en",
                    "publisher_name": "Kigali Desk",
                    "attribution_text": "Source: Kigali Desk",
                    "author": "",
                    "channel_id": None,
                    "duration_seconds": None,
                    "thumbnail_url": None,
                    "published_at": now + 3600,
                },
            ],
            feed_url="https://example.org/rss.xml",
            raw_bytes=b"<rss></rss>",
            default_category="Sports",
            is_test_data=True,
            now=now,
        )
    con.close()

    # Matchweek 16 duplicate merges, Matchweek 17 stays separate -> exactly 2 clusters
    assert first["items_created"] == 3
    assert len(first["cluster_ids"]) == 2


def test_split_merge_lock_recluster_and_redirect_api(tmp_path: Path):
    path, _settings, app = _setup_app(tmp_path)
    editor = _make_admin(path, app, "0788100501", "content_operator", "Editor One")
    support = _make_admin(path, app, "0788100502", "support", "Support User")
    anon = TestClient(app)

    now = time.time()
    con = db.connect(path)
    with db.tx(con):
        # Cluster A with 2 items that look similar (to test Split + lock protection against re-clustering)
        cid_a, item_a1 = _insert_cluster_with_item(
            con,
            title="BNR holds policy rate steady at Kigali briefing",
            excerpt="Central bank keeps benchmark rate unchanged.",
            category="Finance",
            published_at=now - 3600,
            url="https://example.org/bnr-1",
            publisher="Outlet One",
            status="published",
        )
        item_a2 = int(
            con.execute(
                "INSERT INTO content_items "
                "(item_type, canonical_url, external_id, content_hash, title, excerpt, language, "
                "publisher_name, attribution_text, author, published_at, fetched_at, cluster_id, "
                "cluster_lock, deleted_upstream, is_test_data, status) "
                "VALUES ('article', 'https://example.org/bnr-2', '', 'hash-bnr-2', "
                "'BNR holds policy rate steady during Kigali briefing', "
                "'Second report on the rate hold.', 'en', 'Outlet Two', 'Source: Outlet Two', '', ?, ?, ?, 0, 0, 1, 'published')",
                (now - 3000, now - 3000, cid_a),
            ).lastrowid
        )
        con.execute("UPDATE story_clusters SET source_count=2 WHERE id=?", (cid_a,))

        # Cluster B (merge candidate) + an extra entity link on Cluster B
        cid_b, _item_b1 = _insert_cluster_with_item(
            con,
            title="BNR policy rate announcement highlights Kigali briefing",
            excerpt="Additional coverage of BNR monetary policy.",
            category="Finance",
            published_at=now - 1800,
            url="https://example.org/bnr-3",
            publisher="Outlet Three",
            status="in_review",
        )
        ent_id = int(
            con.execute("SELECT id FROM entities ORDER BY id ASC LIMIT 1").fetchone()["id"]
        )
        con.execute(
            "INSERT INTO content_links "
            "(source_type, source_id, target_type, target_id, link_kind, confidence, origin, status, created_at) "
            "VALUES ('cluster', ?, 'entity', ?, 'about', 0.9, 'human', 'approved', ?)",
            (cid_b, ent_id, now),
        )

        # Two separate unlocked duplicate clusters C & D to prove recluster moves unlocked items
        cid_c, _item_c1 = _insert_cluster_with_item(
            con,
            title="Rwanda coffee exports surge across European markets",
            excerpt="Export volume grew significantly.",
            category="Economy",
            published_at=now - 7200,
            url="https://example.org/coffee-1",
            publisher="Agri News",
            status="in_review",
        )
        cid_d, item_d1 = _insert_cluster_with_item(
            con,
            title="Rwanda coffee exports surge in European markets",
            excerpt="Second report on export growth.",
            category="Economy",
            published_at=now - 6800,
            url="https://example.org/coffee-2",
            publisher="Biz Daily",
            status="in_review",
        )
    con.close()

    # RBAC checks: unauthenticated & support role cannot mutate clustering
    assert anon.post(
        f"/api/admin/v2/discovery/clusters/{cid_a}/split",
        json={"content_item_id": item_a2, "reason": "Unauthorized split attempt"},
    ).status_code == 401
    assert support.post(
        f"/api/admin/v2/discovery/clusters/{cid_a}/split",
        json={"content_item_id": item_a2, "reason": "Forbidden split attempt"},
    ).status_code == 403
    assert support.post(
        f"/api/admin/v2/discovery/clusters/{cid_b}/merge",
        json={"target_cluster_id": cid_a, "reason": "Forbidden merge attempt"},
    ).status_code == 403
    assert support.post("/api/admin/v2/discovery/clustering/run").status_code == 403

    # Merge candidates returns ranked candidates including cid_b for cid_a
    mc_res = editor.get(f"/api/admin/v2/discovery/clusters/{cid_a}/merge-candidates")
    assert mc_res.status_code == 200, mc_res.text
    cand_ids = [c["id"] for c in mc_res.json()["candidates"]]
    assert cid_b in cand_ids

    # Split item_a2 out of cid_a -> new cluster created with cluster_lock=1
    split_res = editor.post(
        f"/api/admin/v2/discovery/clusters/{cid_a}/split",
        json={
            "content_item_id": item_a2,
            "title_en": "Separate BNR briefing angle",
            "category": "Finance",
            "reason": "Distinct editorial focus",
        },
    )
    assert split_res.status_code == 200, split_res.text
    split_data = split_res.json()
    split_cid = split_data["new_cluster_id"]
    assert split_data["cluster_lock"] == 1
    assert split_cid != cid_a

    # Reject splitting the sole remaining item of a cluster
    bad_split = editor.post(
        f"/api/admin/v2/discovery/clusters/{cid_a}/split",
        json={"content_item_id": item_a1, "reason": "Should reject single item"},
    )
    assert bad_split.status_code == 400

    # Reject self-merge
    bad_merge = editor.post(
        f"/api/admin/v2/discovery/clusters/{cid_a}/merge",
        json={"target_cluster_id": cid_a, "reason": "Cannot merge self"},
    )
    assert bad_merge.status_code == 400

    # Merge cid_b into cid_a -> preserves links, sets redirect, locks moved items
    merge_res = editor.post(
        f"/api/admin/v2/discovery/clusters/{cid_b}/merge",
        json={"target_cluster_id": cid_a, "reason": "Same BNR announcement"},
    )
    assert merge_res.status_code == 200, merge_res.text
    merge_data = merge_res.json()
    assert merge_data["links_moved"] == 1
    assert merge_data["cluster_lock"] == 1

    # Already-merged cluster cannot be merged again
    remerge = editor.post(
        f"/api/admin/v2/discovery/clusters/{cid_b}/merge",
        json={"target_cluster_id": split_cid, "reason": "Already merged"},
    )
    assert remerge.status_code == 400

    # Public reader endpoint redirects merged cid_b -> cid_a transparently
    reader = TestClient(app)
    reg = reader.post(
        "/api/register",
        json={"phone": "0788100509", "name": "Reader One", "password": "password1", "adult": True},
    )
    assert reg.status_code == 200, reg.text
    pub_res = reader.get(f"/api/discovery/stories/{cid_b}")
    assert pub_res.status_code == 200, pub_res.text
    pub_json = pub_res.json()
    assert pub_json["id"] == cid_a
    assert pub_json["redirected_from_cluster_id"] == cid_b

    # Run automated clustering pass: locked split item_a2 MUST NOT move back; unlocked item_d1 SHOULD merge into cid_c
    run_res = editor.post(
        "/api/admin/v2/discovery/clustering/run",
        json={"reason": "Verify lock protection and unlocked merge"},
    )
    assert run_res.status_code == 200, run_res.text
    run_data = run_res.json()
    assert run_data["locked_skipped"] >= 2  # split item_a2 + merged item_b1
    assert run_data["moved_count"] == 1
    assert run_data["moved"][0]["item_id"] == item_d1
    assert run_data["moved"][0]["from_cluster_id"] == cid_d
    assert run_data["moved"][0]["to_cluster_id"] == cid_c

    # Verify item_a2 is still inside split_cid with cluster_lock=1
    con = db.connect(path)
    row_a2 = con.execute("SELECT cluster_id, cluster_lock FROM content_items WHERE id=?", (item_a2,)).fetchone()
    assert row_a2["cluster_id"] == split_cid
    assert row_a2["cluster_lock"] == 1

    # Verify revision audit entries recorded for split and merge
    split_revs = con.execute(
        "SELECT COUNT(*) FROM content_revisions WHERE action='split' AND target_id=?",
        (cid_a,),
    ).fetchone()[0]
    merge_revs = con.execute(
        "SELECT COUNT(*) FROM content_revisions WHERE action='merge' AND target_id=?",
        (cid_b,),
    ).fetchone()[0]
    assert split_revs >= 1
    assert merge_revs >= 1

    # Verify link from cid_b was copied to cid_a
    copied_link = con.execute(
        "SELECT status FROM content_links WHERE source_type='cluster' AND source_id=? AND target_type='entity' AND target_id=?",
        (cid_a, ent_id),
    ).fetchone()
    assert copied_link is not None
    assert copied_link["status"] == "approved"
    con.close()

    # Toggle cluster_lock off and back on via API
    unlock_res = editor.post(
        f"/api/admin/v2/discovery/items/{item_a2}/cluster-lock",
        json={"locked": False, "reason": "Allow re-evaluation later"},
    )
    assert unlock_res.status_code == 200, unlock_res.text
    assert unlock_res.json()["cluster_lock"] == 0

    lock_res = editor.post(
        f"/api/admin/v2/discovery/items/{item_a2}/cluster-lock",
        json={"locked": True, "reason": "Lock again for editorial safety"},
    )
    assert lock_res.status_code == 200, lock_res.text
    assert lock_res.json()["cluster_lock"] == 1
