"""Tests for Today discovery polish: clean text, categorisation, locks, sensitive blocking,
story engagement (like/comment/reply/save/report), moderation queue, notifications, saved tab,
embeddable flag, and Watch focus handoff.
"""
from __future__ import annotations

import time
from fastapi.testclient import TestClient

from app import db, discovery_search, discovery_text, main
from app.config import Settings


def _setup_app(tmp_path):
    discovery_search.invalidate_discovery_cache("test_setup")
    path = str(tmp_path / "today_polish.db")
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


def _seed_cluster_and_item(
    path: str,
    *,
    title: str,
    summary: str,
    category: str = "Economy",
    item_type: str = "article",
    publisher: str = "Rwanda News",
    youtube_video_id: str | None = None,
    embeddable: int = 1,
    language: str = "en",
):
    now = time.time()
    con = db.connect(path)
    try:
        with db.tx(con):
            ccur = con.execute(
                "INSERT INTO story_clusters "
                "(category, title_en, title_fr, title_rw, summary_en, summary_fr, summary_rw, "
                "status, source_count, first_seen_at, last_updated_at, published_at) "
                "VALUES (?,?,?,?,?,?,?,'published',1,?,?,?)",
                (category, title, title, title, summary, summary, summary, now, now, now),
            )
            cid = int(ccur.lastrowid)
            url = (
                f"https://www.youtube.com/watch?v={youtube_video_id}"
                if youtube_video_id
                else f"https://example.org/story-{cid}"
            )
            icur = con.execute(
                "INSERT INTO content_items "
                "(item_type, canonical_url, external_id, content_hash, title, excerpt, "
                "language, publisher_name, attribution_text, published_at, fetched_at, "
                "cluster_id, status, embeddable) "
                "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (
                    item_type,
                    url,
                    youtube_video_id or f"ext-{cid}",
                    f"hash-{cid}-{now}",
                    title,
                    summary,
                    language,
                    publisher,
                    f"Source: {publisher}",
                    now,
                    now,
                    cid,
                    "published",
                    embeddable,
                ),
            )
            iid = int(icur.lastrowid)
            return cid, iid
    finally:
        con.close()


def _seed_linked_open_market(path: str, cluster_id: int, title: str = "Will inflation ease?"):
    now = time.time()
    con = db.connect(path)
    try:
        with db.tx(con):
            mcur = con.execute(
                "INSERT INTO markets "
                "(title, title_en, title_fr, title_rw, rules, source, category, status, closes_at, created, short_label_en) "
                "VALUES (?,?,?,?,?,?,?,'open',?,?,?)",
                (
                    title,
                    title,
                    title,
                    title,
                    "Official rules",
                    "NISR",
                    "Economy",
                    now + 86400 * 5,
                    now,
                    "Yes",
                ),
            )
            mid = int(mcur.lastrowid)
            con.execute(
                "INSERT INTO content_links "
                "(source_type, source_id, target_type, target_id, link_kind, confidence, origin, status, created_at) "
                "VALUES ('cluster', ?, 'market', ?, 'prediction_card', 1.0, 'human', 'approved', ?)",
                (cluster_id, mid, now),
            )
            return mid
    finally:
        con.close()


def test_clean_text_and_publisher_normalization():
    raw_title = "🚨 BIG UPDATE: Central Bank holds policy rate | Subscribe now"
    cleaned_title = discovery_text.clean_discovery_title(raw_title)
    assert "🚨" not in cleaned_title
    assert "subscribe" not in cleaned_title.lower()
    assert "Central Bank holds policy rate" in cleaned_title

    raw_desc = (
        "Inflation dropped to 4.2% this month in Kigali.\n"
        "Subscribe https://youtu.be/abc123\n"
        "Facebook: https://facebook.com/example Twitter: @example_rw #Rwanda"
    )
    cleaned_desc = discovery_text.clean_discovery_text(raw_desc)
    assert "https://" not in cleaned_desc
    assert "subscribe" not in cleaned_desc.lower()
    assert "@example_rw" not in cleaned_desc
    assert "Inflation dropped to 4.2%" in cleaned_desc

    assert discovery_text.clean_publisher_name("Auto from Youtube", item_type="youtube_video") == "YouTube"
    assert discovery_text.clean_publisher_name("Attributed press", item_type="article") == "Press"


def test_categorisation_en_fr_rw_and_uncategorised():
    # Unrelated relationship advice MUST NOT be labelled Economy
    assert (
        discovery_text.infer_category(
            "Wihubuka mu rukundo! Dore uko wamenya umukunzi ugukwiriye",
            "Inama z'urukundo ku bakundana.",
            default_category="Economy",
        )
        == "Uncategorised"
    )
    assert (
        discovery_text.infer_category(
            "Tour du Rwanda cycling stage winner celebrates",
            "Big crowd at the stadium",
        )
        == "Sports"
    )
    assert (
        discovery_text.infer_category(
            "La banque centrale maintient son taux directeur",
            "Politique monétaire stable",
        )
        == "Finance"
    )
    assert (
        discovery_text.infer_category(
            "Abahinzi bishimiye umusaruro mwiza w'ikawa",
            "Imvura yaguye neza mu gihugu",
        )
        == "Weather & farming"
    )


def test_sensitive_story_blocks_prediction_cards(tmp_path):
    path, app = _setup_app(tmp_path)
    cid, _ = _seed_cluster_and_item(
        path,
        title="Fatal crash kills three passengers on highway",
        summary="Police confirmed deaths after the fatal accident.",
        category="Uncategorised",
    )
    _seed_linked_open_market(path, cid, title="Will road safety rules tighten?")
    reader = _register_user(app, "+250788100001", "Alice")

    story = reader.get(f"/api/discovery/stories/{cid}").json()
    assert story["sensitive_blocked"] is True
    assert story["prediction_cards"] == []

    feed = reader.get("/api/discovery/feed?tab=latest").json()
    hit = next(c for c in feed["clusters"] if c["id"] == cid)
    assert hit["sensitive_blocked"] is True
    assert hit["prediction_cards"] == []


def test_story_like_save_comment_reply_report_moderation_and_notifications(tmp_path):
    path, app = _setup_app(tmp_path)
    cid, iid = _seed_cluster_and_item(
        path,
        title="Rwanda coffee exports reach record volume",
        summary="Subscribe https://youtu.be/xyz123 Growers recorded strong harvest across regions.",
        category="Weather & farming",
        item_type="youtube_video",
        publisher="Auto from Youtube",
        youtube_video_id="dQw4w9WgXcQ",
        embeddable=0,
        language="rw",
    )

    alice = _register_user(app, "+250788200001", "Alice")
    bob = _register_user(app, "+250788200002", "Bob")
    admin = _login_admin(_register_user(app, "+250788200003", "Admin"), path, "+250788200003")

    # Feed cleans summary/publisher and exposes embeddable=False
    alice_feed = alice.get("/api/discovery/feed?tab=latest").json()
    card = next(c for c in alice_feed["clusters"] if c["id"] == cid)
    assert "https://" not in card["summary_en"]
    assert card["items"][0]["publisher_name"] == "YouTube"
    assert card["items"][0]["embeddable"] is False

    # Like and Save by Alice (cache viewer isolation check against Bob!)
    r_like = alice.post(f"/api/social/stories/{cid}/like")
    assert r_like.status_code == 200 and r_like.json()["liked_by_me"] is True
    r_save = alice.post(f"/api/social/stories/{cid}/save")
    assert r_save.status_code == 200 and r_save.json()["saved_by_me"] is True

    bob_feed = bob.get("/api/discovery/feed?tab=latest").json()
    bob_card = next(c for c in bob_feed["clusters"] if c["id"] == cid)
    assert bob_card["liked_by_me"] is False
    assert bob_card["saved_by_me"] is False
    assert bob_card["likes_count"] == 1

    # Saved tab returns story for Alice, empty for Bob
    assert [c["id"] for c in alice.get("/api/discovery/feed?tab=saved").json()["clusters"]] == [cid]
    assert bob.get("/api/discovery/feed?tab=saved").json()["clusters"] == []

    # Comment by Alice, Reply by Bob -> Alice receives comment_reply notification
    p_res = alice.post(
        "/api/social/posts",
        json={"target_type": "cluster", "target_id": str(cid), "body": "Great export news!"},
    )
    assert p_res.status_code == 200, p_res.text
    post_id = p_res.json()["id"]

    rep_res = bob.post(
        "/api/social/posts",
        json={"target_type": "cluster", "target_id": str(cid), "parent_id": post_id, "body": "Agreed!"},
    )
    assert rep_res.status_code == 200, rep_res.text

    alice_story = alice.get(f"/api/discovery/stories/{cid}").json()
    assert len(alice_story["community_posts"]) == 1
    assert len(alice_story["community_posts"][0]["replies"]) == 1

    # Follow topic -> followed_story notification appears for Bob
    assert bob.post("/api/discovery/follows", json={"target_type": "category", "target_id": "Weather & farming"}).status_code == 200
    bob_notifs = bob.get("/api/notifications").json()
    assert any(n["type"] == "followed_story" and n["cluster_id"] == cid for n in bob_notifs)

    alice_notifs = alice.get("/api/notifications").json()
    assert any(n["type"] == "comment_reply" and n["cluster_id"] == cid for n in alice_notifs)

    # Watch focus_item returns requested YouTube video even when not in daily watch batch
    watch = alice.get(f"/api/discovery/watch?item_id={iid}").json()
    assert watch["focus_item"] is not None
    assert watch["focus_item"]["id"] == iid
    assert watch["focus_item"]["saved_by_me"] is True
    assert watch["focus_item"]["embeddable"] is False

    # Report story -> shows in admin moderation queue -> hide -> restore -> dismiss
    rep = bob.post(f"/api/social/stories/{cid}/report", json={"reason": "Needs review"})
    assert rep.status_code == 200, rep.text
    report_id = rep.json()["report_id"]

    queue = admin.get("/api/admin/moderation/queue").json()
    hit_rep = next(r for r in queue if r["report_id"] == report_id)
    assert hit_rep["target_kind"] == "cluster"
    assert hit_rep["cluster_id"] == cid

    assert admin.post(f"/api/admin/moderation/clusters/{cid}/hide", json={"reason": "Temp hide"}).status_code == 200
    con = db.connect(path)
    try:
        st = con.execute("SELECT status FROM story_clusters WHERE id=?", (cid,)).fetchone()["status"]
        assert st != "published"
    finally:
        con.close()

    assert admin.post(f"/api/admin/moderation/clusters/{cid}/restore", json={"reason": "Verified OK"}).status_code == 200
    assert admin.post(f"/api/admin/moderation/reports/{report_id}/dismiss", json={"reason": "Checked"}).status_code == 200

    # Reporter Bob gets report_resolved notification
    bob_notifs_after = bob.get("/api/notifications").json()
    assert any(n["type"] == "report_resolved" and n["cluster_id"] == cid for n in bob_notifs_after)


def test_editor_category_update_sets_category_lock(tmp_path):
    path, app = _setup_app(tmp_path)
    cid, _ = _seed_cluster_and_item(
        path,
        title="Special editorial report",
        summary="General overview item",
        category="Uncategorised",
    )
    admin = _login_admin(_register_user(app, "+250788300001", "Admin"), path, "+250788300001")

    res = admin.patch(f"/api/admin/v2/discovery/clusters/{cid}", json={"category": "Culture"})
    assert res.status_code == 200, res.text
    detail = admin.get(f"/api/admin/v2/discovery/clusters/{cid}").json()
    assert detail["cluster"]["category"] == "Culture"
    assert int(detail["cluster"]["category_lock"]) == 1
