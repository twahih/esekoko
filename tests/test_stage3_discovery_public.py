"""Stage 3 tests: Public Discovery API (/api/discovery/*).

Verifies:
- Mandatory sign-in (401 on every endpoint when unauthenticated).
- Neutral `for_you` ranking invariant (inflating trading volume on an unfollowed stale market produces ZERO rank change).
- Strict Prediction Card gate (shown ONLY when link.status == 'approved' AND target market is 'open' with closes_at > now).
- Mutually exclusive event probabilities normalized to sum to 100%.
- Story detail merge redirect (`merged_into_cluster_id`) and X `deleted_upstream=1` filtering.
- Finite Watch queue, persisted `user_watch_progress`, hard `all_caught_up` state, and reset.
- Follow/unfollow CRUD + entity search.
- Bidirectional Context lookup (`market_id`, `event_id`).
"""
from __future__ import annotations

import datetime as dt
import time
from fastapi.testclient import TestClient

from app import db, main
from app.config import Settings


def _setup_app(tmp_path):
    path = str(tmp_path / "stage3.db")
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


def _seed_market(con, *, title: str, category: str = "Sports", status: str = "open", closes_at: float | None = None, event_id: int | None = None, short_label: str = ""):
    now = time.time()
    c_at = closes_at if closes_at is not None else now + 86400 * 7
    cur = con.execute(
        "INSERT INTO markets (title, title_en, title_fr, title_rw, rules, source, category, status, closes_at, created, event_id, short_label_en) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
        (title, title, f"FR: {title}", f"RW: {title}", "Rules", "Official test source", category, status, c_at, now, event_id, short_label or title),
    )
    return int(cur.lastrowid)


def _seed_cluster(
    con,
    *,
    title: str,
    category: str = "Sports",
    status: str = "published",
    published_at: float | None = None,
    merged_into: int | None = None,
    source_count: int = 1,
):
    now = time.time()
    pub = published_at if published_at is not None else now
    cur = con.execute(
        "INSERT INTO story_clusters (category, title_en, title_fr, title_rw, summary_en, summary_fr, summary_rw, status, source_count, merged_into_cluster_id, first_seen_at, last_updated_at, published_at) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (category, title, f"FR {title}", f"RW {title}", "Summary", "Résumé", "Incamake", status, source_count, merged_into, pub, pub, pub),
    )
    return int(cur.lastrowid)


def _seed_item(
    con,
    *,
    cluster_id: int | None,
    item_type: str = "article",
    url: str,
    title: str,
    publisher: str = "Rwanda News",
    external_id: str | None = None,
    deleted_upstream: int = 0,
    status: str = "published",
    published_at: float | None = None,
):
    now = time.time()
    pub = published_at if published_at is not None else now
    cur = con.execute(
        "INSERT INTO content_items (item_type, canonical_url, external_id, content_hash, title, excerpt, publisher_name, attribution_text, published_at, fetched_at, cluster_id, deleted_upstream, status) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (item_type, url, external_id, f"hash-{url}", title, f"Excerpt for {title}", publisher, f"Source: {publisher}", pub, now, cluster_id, deleted_upstream, status),
    )
    return int(cur.lastrowid)


def _link(con, *, cluster_id: int, target_type: str, target_id: int, status: str = "approved", link_kind: str = "prediction_card"):
    now = time.time()
    con.execute(
        "INSERT INTO content_links (source_type, source_id, target_type, target_id, link_kind, status, created_at) "
        "VALUES ('cluster', ?, ?, ?, ?, ?, ?)",
        (cluster_id, target_type, target_id, link_kind, status, now),
    )


def test_discovery_endpoints_require_authentication(tmp_path):
    _path, app = _setup_app(tmp_path)
    anon = TestClient(app)

    for method, url, kwargs in [
        ("GET", "/api/discovery/feed", {}),
        ("GET", "/api/discovery/stories/1", {}),
        ("GET", "/api/discovery/watch", {}),
        ("POST", "/api/discovery/watch/1/progress", {"json": {"completed": True}}),
        ("POST", "/api/discovery/watch/reset", {"json": {}}),
        ("GET", "/api/discovery/entities", {}),
        ("GET", "/api/discovery/follows", {}),
        ("POST", "/api/discovery/follows", {"json": {"target_type": "category", "target_id": "Sports"}}),
        ("DELETE", "/api/discovery/follows?target_type=category&target_id=Sports", {}),
        ("GET", "/api/discovery/context?market_id=1", {}),
    ]:
        resp = anon.request(method, url, **kwargs)
        assert resp.status_code == 401, f"{method} {url} returned {resp.status_code}"


def test_neutral_ranking_ignores_trading_volume(tmp_path):
    path, app = _setup_app(tmp_path)
    now = time.time()
    con = db.connect(path)
    try:
        m_hot = _seed_market(con, title="Stale Heavily Traded Market", category="Economy")
        fresh_c = _seed_cluster(con, title="Fresh Unlinked Story", category="Economy", published_at=now - 60)
        _seed_item(con, cluster_id=fresh_c, url="https://example.com/fresh", title="Fresh", publisher="Source A", published_at=now - 60)
        stale_c = _seed_cluster(con, title="Stale Market Story", category="Economy", published_at=now - 86400 * 5)
        _seed_item(con, cluster_id=stale_c, url="https://example.com/stale", title="Stale", publisher="Source B", published_at=now - 86400 * 5)
        _link(con, cluster_id=stale_c, target_type="market", target_id=m_hot, status="approved")
        con.commit()
    finally:
        con.close()

    client = _register_user(app, "0788100001")
    before = client.get("/api/discovery/feed?tab=for_you").json()
    assert [c["id"] for c in before["clusters"]] == [fresh_c, stale_c]
    assert before["ranking_policy"] == "neutral_freshness_follows_variety"

    # Inflate trading volume heavily on m_hot (linked to stale_c)
    con = db.connect(path)
    try:
        uid = con.execute("SELECT id FROM users LIMIT 1").fetchone()["id"]
        o1 = int(
            con.execute(
                "INSERT INTO orders (user_id, market_id, side, price, qty, remaining, status, created) "
                "VALUES (?,?,?,?,?,?,?,?)",
                (uid, m_hot, "yes", 55, 1000, 0, "filled", now - 20),
            ).lastrowid
        )
        o2 = int(
            con.execute(
                "INSERT INTO orders (user_id, market_id, side, price, qty, remaining, status, created) "
                "VALUES (?,?,?,?,?,?,?,?)",
                (uid, m_hot, "no", 45, 1000, 0, "filled", now - 20),
            ).lastrowid
        )
        for i in range(50):
            con.execute(
                "INSERT INTO trades (market_id, yes_price, qty, taker_order, maker_order, created) VALUES (?,?,?,?,?,?)",
                (m_hot, 55 + (i % 10), 1000, o1, o2, now - 10),
            )
        con.commit()
    finally:
        con.close()

    after = client.get("/api/discovery/feed?tab=for_you").json()
    assert [c["id"] for c in after["clusters"]] == [fresh_c, stale_c]


def test_prediction_card_strict_gate_and_mutually_exclusive_normalization(tmp_path):
    path, app = _setup_app(tmp_path)
    now = time.time()
    con = db.connect(path)
    try:
        # 1. Closed / paused / expired / open markets
        m_open = _seed_market(con, title="Open Approved Market", status="open", closes_at=now + 86400)
        m_closed = _seed_market(con, title="Closed Market", status="closed", closes_at=now + 86400)
        m_paused = _seed_market(con, title="Paused Market", status="paused", closes_at=now + 86400)
        m_expired = _seed_market(con, title="Expired Market", status="open", closes_at=now - 60)
        m_suggested = _seed_market(con, title="Suggested Link Market", status="open", closes_at=now + 86400)
        m_rejected = _seed_market(con, title="Rejected Link Market", status="open", closes_at=now + 86400)

        # 2. Mutually exclusive 3-outcome event
        ev_cur = con.execute(
            "INSERT INTO events (title, category, mutually_exclusive, created) VALUES (?,?,?,?)",
            ("Title Winner", "Sports", 1, now),
        )
        ev_id = int(ev_cur.lastrowid)
        m_a = _seed_market(con, title="Team A", event_id=ev_id, short_label="Team A")
        m_b = _seed_market(con, title="Team B", event_id=ev_id, short_label="Team B")
        m_d = _seed_market(con, title="Draw", event_id=ev_id, short_label="Draw")

        c_gated = _seed_cluster(con, title="Gated Links Story", category="Sports")
        _seed_item(con, cluster_id=c_gated, url="https://example.com/gated", title="Gated", published_at=now)
        _link(con, cluster_id=c_gated, target_type="market", target_id=m_open, status="approved")
        _link(con, cluster_id=c_gated, target_type="market", target_id=m_closed, status="approved")
        _link(con, cluster_id=c_gated, target_type="market", target_id=m_paused, status="approved")
        _link(con, cluster_id=c_gated, target_type="market", target_id=m_expired, status="approved")
        _link(con, cluster_id=c_gated, target_type="market", target_id=m_suggested, status="suggested")
        _link(con, cluster_id=c_gated, target_type="market", target_id=m_rejected, status="rejected")
        _link(con, cluster_id=c_gated, target_type="event", target_id=ev_id, status="approved")

        # Draft story must NOT appear in public feed
        _seed_cluster(con, title="Unpublished Draft Story", status="draft")
        con.commit()
    finally:
        con.close()

    client = _register_user(app, "0788100002")

    # Seed actual live trades so event options have real prices (no fake 50% default)
    con = db.connect(path)
    try:
        uid = con.execute("SELECT id FROM users LIMIT 1").fetchone()["id"]
        for mid, px in ((m_a, 50), (m_b, 30), (m_d, 25)):
            o1 = int(
                con.execute(
                    "INSERT INTO orders (user_id, market_id, side, price, qty, remaining, status, created) "
                    "VALUES (?,?,?,?,?,?,?,?)",
                    (uid, mid, "yes", px, 10, 0, "filled", now - 20),
                ).lastrowid
            )
            o2 = int(
                con.execute(
                    "INSERT INTO orders (user_id, market_id, side, price, qty, remaining, status, created) "
                    "VALUES (?,?,?,?,?,?,?,?)",
                    (uid, mid, "no", 100 - px, 10, 0, "filled", now - 20),
                ).lastrowid
            )
            con.execute(
                "INSERT INTO trades (market_id, yes_price, qty, taker_order, maker_order, created) VALUES (?,?,?,?,?,?)",
                (mid, px, 10, o1, o2, now - 10),
            )
        con.commit()
    finally:
        con.close()

    feed = client.get("/api/discovery/feed?tab=latest").json()
    assert feed["total"] == 1
    story = feed["clusters"][0]
    assert story["id"] == c_gated
    cards = story["prediction_cards"]
    # Only the single approved+open market AND the approved+open event may pass
    target_keys = {(c["target_type"], c["target_id"]) for c in cards}
    assert target_keys == {("market", m_open), ("event", ev_id)}

    ev_card = next(c for c in cards if c["target_type"] == "event")
    assert ev_card["mutually_exclusive"] is True
    assert len(ev_card["options"]) == 3
    assert sum(o["probability_pct"] for o in ev_card["options"]) == 100


def test_story_merge_redirect_and_deleted_x_post_filtered(tmp_path):
    path, app = _setup_app(tmp_path)
    now = time.time()
    con = db.connect(path)
    try:
        target = _seed_cluster(con, title="Canonical Merged Story", category="Economy")
        merged = _seed_cluster(con, title="Old Duplicate Story", category="Economy", merged_into=target)
        _seed_item(con, cluster_id=target, item_type="article", url="https://example.com/a1", title="Kept Article")
        _seed_item(con, cluster_id=target, item_type="x_post", url="https://x.com/u/status/1", title="Deleted Post", deleted_upstream=1)
        con.commit()
    finally:
        con.close()

    client = _register_user(app, "0788100003")
    res = client.get(f"/api/discovery/stories/{merged}")
    assert res.status_code == 200
    data = res.json()
    assert data["id"] == target
    assert data["redirected_from_cluster_id"] == merged
    titles = [it["title"] for it in data["items"]]
    assert titles == ["Kept Article"]


def test_watch_finite_batch_progress_all_caught_up_and_reset(tmp_path):
    path, app = _setup_app(tmp_path)
    now = time.time()
    today = dt.datetime.now(dt.timezone(dt.timedelta(hours=2))).strftime("%Y-%m-%d")
    con = db.connect(path)
    try:
        c = _seed_cluster(con, title="Video Story", category="Sports")
        v1 = _seed_item(con, cluster_id=c, item_type="youtube_video", url="https://www.youtube.com/watch?v=dQw4w9WgXcQ", external_id="dQw4w9WgXcQ", title="Clip 1", publisher="Sports TV")
        v2 = _seed_item(con, cluster_id=c, item_type="youtube_video", url="https://youtu.be/M7lc1UVf-VE", external_id="M7lc1UVf-VE", title="Clip 2", publisher="Sports TV")
        q1 = int(con.execute("INSERT INTO watch_queue_items (content_item_id, batch_date, position, status, created_at) VALUES (?,?,0,'published',?)", (v1, today, now)).lastrowid)
        q2 = int(con.execute("INSERT INTO watch_queue_items (content_item_id, batch_date, position, status, created_at) VALUES (?,?,1,'published',?)", (v2, today, now)).lastrowid)
        con.commit()
    finally:
        con.close()

    client = _register_user(app, "0788100004")
    initial = client.get("/api/discovery/watch").json()
    assert initial["finite"] is True
    assert initial["total_count"] == 2
    assert initial["completed_count"] == 0
    assert initial["all_caught_up"] is False
    assert [it["youtube_video_id"] for it in initial["items"]] == ["dQw4w9WgXcQ", "M7lc1UVf-VE"]

    p1 = client.post(f"/api/discovery/watch/{q1}/progress", json={"completed": True, "skipped": False}).json()
    assert p1["completed_count"] == 1
    assert p1["all_caught_up"] is False

    p2 = client.post(f"/api/discovery/watch/{q2}/progress", json={"completed": False, "skipped": True}).json()
    assert p2["completed_count"] == 2
    assert p2["all_caught_up"] is True

    after_done = client.get("/api/discovery/watch").json()
    assert after_done["all_caught_up"] is True

    reset = client.post("/api/discovery/watch/reset", json={})
    assert reset.status_code == 200
    after_reset = client.get("/api/discovery/watch").json()
    assert after_reset["completed_count"] == 0
    assert after_reset["all_caught_up"] is False


def test_follows_and_bidirectional_context_lookup(tmp_path):
    path, app = _setup_app(tmp_path)
    now = time.time()
    con = db.connect(path)
    try:
        m = _seed_market(con, title="Context Market", category="Economy")
        c_eco = _seed_cluster(con, title="Economy Update", category="Economy", published_at=now)
        c_spo = _seed_cluster(con, title="Sports Update", category="Sports", published_at=now - 10)
        _link(con, cluster_id=c_eco, target_type="market", target_id=m, status="approved")
        con.commit()
    finally:
        con.close()

    client = _register_user(app, "0788100005")
    # Follow Economy category
    assert client.post("/api/discovery/follows", json={"target_type": "category", "target_id": "Economy"}).status_code == 200
    following = client.get("/api/discovery/feed?tab=following").json()
    assert [c["id"] for c in following["clusters"]] == [c_eco]

    # Bidirectional Context tab lookup by market_id
    ctx = client.get(f"/api/discovery/context?market_id={m}").json()
    assert [s["id"] for s in ctx["stories"]] == [c_eco]

    # Unfollow removes it from following tab
    assert client.delete("/api/discovery/follows?target_type=category&target_id=Economy").status_code == 200
    following_after = client.get("/api/discovery/feed?tab=following").json()
    assert following_after["clusters"] == []


def test_unified_discovery_search(tmp_path):
    path, app = _setup_app(tmp_path)
    anon = TestClient(app)
    assert anon.get("/api/discovery/search?q=kigali").status_code == 401

    now = time.time()
    con = db.connect(path)
    try:
        m = _seed_market(con, title="Kigali inflation rate above 5%", category="Economy")
        c = _seed_cluster(con, title="Kigali Consumer Price Update", category="Economy", published_at=now)
        _seed_item(con, cluster_id=c, url="https://example.com/kigali-cpi", title="CPI report", publisher="NISR")
        _link(con, cluster_id=c, target_type="market", target_id=m, status="approved")
        con.commit()
    finally:
        con.close()

    client = _register_user(app, "0788100006")
    res = client.get("/api/discovery/search?q=Kigali")
    assert res.status_code == 200
    data = res.json()
    assert any(s["id"] == c for s in data["stories"])
    assert any(mk["market_id"] == m for mk in data["markets"])

    feed_q = client.get("/api/discovery/feed?tab=for_you&q=Consumer").json()
    assert [cl["id"] for cl in feed_q["clusters"]] == [c]

