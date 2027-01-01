"""Tests for live split-pill odds honesty, link-kind gating, clustering precision, and merge hygiene."""

from __future__ import annotations

import time
from fastapi.testclient import TestClient

from app import ai_pipeline, db, discovery_clustering, discovery_public, main
from app.config import Settings


def _setup_app(tmp_path):
    path = str(tmp_path / "split_test.db")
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


def _seed_market(con, *, title: str, category: str = "Sports", status: str = "open", event_id=None, closes_delta=86400 * 3):
    now = time.time()
    cur = con.execute(
        "INSERT INTO markets (title, title_en, title_fr, title_rw, rules, source, category, status, closes_at, created, event_id, short_label_en) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
        (title, title, title, title, "Rules", "Official", category, status, now + closes_delta, now, event_id, title),
    )
    return int(cur.lastrowid)


def _seed_cluster_and_link(
    con,
    *,
    title_en: str,
    summary_en: str,
    category: str,
    target_type: str,
    target_id: int,
    link_status: str = "approved",
    link_kind: str = "prediction_card",
    item_type: str = "article",
):
    now = time.time()
    cur = con.execute(
        "INSERT INTO story_clusters (category, title_en, title_fr, title_rw, summary_en, summary_fr, summary_rw, "
        "status, source_count, first_seen_at, last_updated_at, published_at) "
        "VALUES (?,?,?,?,?,?,?,'published',1,?,?,?)",
        (category, title_en, title_en, title_en, summary_en, summary_en, summary_en, now, now, now),
    )
    cluster_id = int(cur.lastrowid)
    cur_i = con.execute(
        "INSERT INTO content_items (item_type, canonical_url, content_hash, title, excerpt, language, publisher_name, published_at, fetched_at, cluster_id, status) "
        "VALUES (?,?,?,?,?,'en','The New Times',?,?,?,'published')",
        (
            item_type,
            f"https://example.com/{cluster_id}-{int(now * 1000)}",
            f"hash-{cluster_id}-{int(now * 1000)}",
            title_en,
            summary_en,
            now,
            now,
            cluster_id,
        ),
    )
    item_id = int(cur_i.lastrowid)
    con.execute(
        "INSERT INTO content_links (source_type, source_id, target_type, target_id, link_kind, confidence, origin, status, created_at) "
        "VALUES ('cluster',?,?,?,?,0.9,'human',?,?)",
        (cluster_id, target_type, target_id, link_kind, link_status, now),
    )
    return cluster_id, item_id


def test_market_quote_snapshot_never_defaults_to_50(tmp_path):
    path, app = _setup_app(tmp_path)
    _register_user(app, "0788101001")
    now = time.time()
    con = db.connect(path)
    try:
        mid = _seed_market(con, title="Will inflation fall below 5%?", category="Economy")
        row = con.execute("SELECT * FROM markets WHERE id=?", (mid,)).fetchone()
        snap = discovery_public._market_quote_snapshot(con, row, 1)
        assert snap["has_price"] is False
        assert snap["probability_pct"] is None
        assert snap["price_source"] == "none"

        uid = con.execute("SELECT id FROM users LIMIT 1").fetchone()["id"]
        o1 = int(
            con.execute(
                "INSERT INTO orders (user_id, market_id, side, price, qty, remaining, status, created) VALUES (?,?,?,?,?,?,?,?)",
                (uid, mid, "yes", 73, 5, 0, "filled", now),
            ).lastrowid
        )
        o2 = int(
            con.execute(
                "INSERT INTO orders (user_id, market_id, side, price, qty, remaining, status, created) VALUES (?,?,?,?,?,?,?,?)",
                (uid, mid, "no", 27, 5, 0, "filled", now),
            ).lastrowid
        )
        con.execute(
            "INSERT INTO trades (market_id, yes_price, qty, taker_order, maker_order, created) VALUES (?,?,?,?,?,?)",
            (mid, 73, 5, o1, o2, now),
        )
        con.commit()
        snap_trade = discovery_public._market_quote_snapshot(con, row, 1)
        assert snap_trade["has_price"] is True
        assert snap_trade["probability_pct"] == 73
        assert snap_trade["price_source"] == "last_trade"
    finally:
        con.close()


def test_ai_pipeline_drops_low_confidence_market_links():
    parsed = {
        "title_en": "Player leaves club",
        "title_fr": "Un joueur quitte le club",
        "title_rw": "Umukinnyi yavuye mu ikipe",
        "summary_en": "Burundian winger leaves for a new challenge.",
        "summary_fr": "L'ailier burundais part pour un nouveau défi.",
        "summary_rw": "Umukinnyi yagiye mu kindi kipe.",
        "category": "Sports",
        "suggested_links": [
            {"target_type": "market", "target_id": 16, "confidence": 0.40},
            {"target_type": "event", "target_id": 8, "confidence": 0.69},
            {"target_type": "market", "target_id": 22, "confidence": 0.85},
            {"target_type": "entity", "target_id": 3, "confidence": 0.40},
        ],
    }
    cleaned = ai_pipeline._validate_draft_payload(parsed, fallback_category="Sports")
    market_links = [lk for lk in cleaned["suggested_links"] if lk["target_type"] in ("market", "event")]
    assert [lk["target_id"] for lk in market_links] == [22]


def test_clustering_rejects_generic_shared_entities_and_merge_skips_market_links(tmp_path):
    now = time.time()
    # Two unrelated matches sharing generic league/sponsor entities (BK Group, FERWAFA)
    res = discovery_clustering.score_cluster_pair(
        title_a="APR FC coach Taleb will not rush Ouattara back from injury",
        title_b="Kiyovu SC fight back to beat Al Merrikh 2-1 in BK Pro League",
        category_a="Sports",
        category_b="Sports",
        published_a=now,
        published_b=now + 3600,
        entities_a={2, 5, 9, 101},
        entities_b={2, 5, 9, 202},
    )
    assert res["matched"] is False, f"Unrelated matches should not merge: {res}"

    # merge_clusters MUST NOT copy approved market/event links onto target cluster
    path, app = _setup_app(tmp_path)
    _register_user(app, "0788101002")
    con = db.connect(path)
    try:
        mid = _seed_market(con, title="Al Hilal SC vs APR FC — APR FC to win (90 min)")
        src_cid, _ = _seed_cluster_and_link(
            con,
            title_en="APR FC injury report",
            summary_en="Coach update",
            category="Sports",
            target_type="market",
            target_id=mid,
            link_status="approved",
        )
        dst_cid, _ = _seed_cluster_and_link(
            con,
            title_en="Kiyovu SC beats Al Merrikh 2-1",
            summary_en="Match recap",
            category="Sports",
            target_type="entity",
            target_id=9,
            link_status="approved",
        )
        con.execute(
            "INSERT INTO content_links (source_type, source_id, target_type, target_id, link_kind, confidence, origin, status, created_at) "
            "VALUES ('cluster',?,'entity',101,'about',0.9,'human','approved',?)",
            (src_cid, now),
        )
        con.commit()
        discovery_clustering.merge_clusters(con, source_cluster_id=src_cid, target_cluster_id=dst_cid, actor_id=1)
        dst_market_links = con.execute(
            "SELECT * FROM content_links WHERE source_type='cluster' AND source_id=? AND target_type IN ('market', 'event')",
            (dst_cid,),
        ).fetchall()
        dst_entity_links = con.execute(
            "SELECT * FROM content_links WHERE source_type='cluster' AND source_id=? AND target_type='entity' AND target_id=101",
            (dst_cid,),
        ).fetchall()
        assert len(dst_market_links) == 0
        assert len(dst_entity_links) == 1
    finally:
        con.close()


def test_sports_relevance_and_non_sports_neutral_context(tmp_path):
    path, app = _setup_app(tmp_path)
    con = db.connect(path)
    try:
        match_mid = _seed_market(con, title="Al Hilal SC vs APR FC — APR FC to win (90 min)", category="Sports")
        econ_mid = _seed_market(con, title="Will Rwanda CPI drop below 5%?", category="Economy")

        # 1. Both teams mentioned -> "Al Hilal SC vs APR FC, 90 minutes"
        c_both, _ = _seed_cluster_and_link(
            con,
            title_en="APR FC ready to face Al Hilal SC",
            summary_en="Preview of the big derby.",
            category="Sports",
            target_type="market",
            target_id=match_mid,
        )
        # 2. Only one team mentioned -> "Next match"
        c_one, _ = _seed_cluster_and_link(
            con,
            title_en="APR FC midfielder returns to training",
            summary_en="Squad boost ahead of weekend.",
            category="Sports",
            target_type="market",
            target_id=match_mid,
        )
        # 3. Neither team mentioned -> suppressed!
        c_none, _ = _seed_cluster_and_link(
            con,
            title_en="Kiyovu SC beats Al Merrikh 2-1",
            summary_en="Comeback win in Kigali.",
            category="Sports",
            target_type="market",
            target_id=match_mid,
        )
        # 4. Non-sports Yes/No -> zero sports words, is_yes_no=True
        c_econ, _ = _seed_cluster_and_link(
            con,
            title_en="NISR releases monthly inflation report",
            summary_en="Headline CPI eased slightly.",
            category="Economy",
            target_type="market",
            target_id=econ_mid,
        )
        # 5. Non-prediction_card link kind -> never renders prediction card
        c_related, _ = _seed_cluster_and_link(
            con,
            title_en="General central bank commentary",
            summary_en="Policy backdrop.",
            category="Economy",
            target_type="market",
            target_id=econ_mid,
            link_kind="about",
        )
        con.commit()
    finally:
        con.close()

    client = _register_user(app, "0788101003")

    r_both = client.get(f"/api/discovery/stories/{c_both}").json()
    assert len(r_both["prediction_cards"]) == 1
    assert "vs" in r_both["prediction_cards"][0]["context_line_en"]
    assert "90 minutes" in r_both["prediction_cards"][0]["context_line_en"]
    assert r_both["prediction_cards"][0]["has_price"] is False
    assert r_both["prediction_cards"][0]["options"][0]["probability_pct"] is None

    r_one = client.get(f"/api/discovery/stories/{c_one}").json()
    assert len(r_one["prediction_cards"]) == 1
    assert r_one["prediction_cards"][0]["context_line_en"] == "Next match"
    assert r_one["prediction_cards"][0]["link_relevance"] == "team_next_match"

    r_none = client.get(f"/api/discovery/stories/{c_none}").json()
    assert len(r_none["prediction_cards"]) == 0

    r_econ = client.get(f"/api/discovery/stories/{c_econ}").json()
    assert len(r_econ["prediction_cards"]) == 1
    ecard = r_econ["prediction_cards"][0]
    assert ecard["is_yes_no"] is True
    assert "90 minutes" not in (ecard.get("context_line_en") or "")
    assert "Next match" not in (ecard.get("context_line_en") or "")
    assert " vs " not in (ecard.get("context_line_en") or "")

    r_rel = client.get(f"/api/discovery/stories/{c_related}").json()
    assert len(r_rel["prediction_cards"]) == 0
