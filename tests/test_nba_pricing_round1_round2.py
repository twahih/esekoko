"""TDD regression suite for Esekoko NBA pricing, execution, sync, events, and links."""
import time
import pytest
from fastapi.testclient import TestClient

from app import db, engine, lifecycle, main as m, migrations, social
from app.config import Settings


def _make_app(tmp_path):
    db_path = str(tmp_path / "test_pricing.db")
    s = Settings(mode="play", db_path=db_path, csrf_required=0, dispute_window_seconds=60)
    return m.create_app(s), db_path


def _register_and_login(client, name, phone, password="Password123!"):
    r = client.post("/api/register", json={
        "name": name, "phone": phone, "password": password, "adult": True,
    })
    assert r.status_code == 200, r.text
    token = r.json()["session_token"]
    return {"Authorization": f"Bearer {token}"}


def _make_admin(con, phone):
    norm = "250" + phone[1:] if phone.startswith("0") else phone
    sec = m.totp_secret()
    con.execute(
        "UPDATE users SET is_admin=1, admin_role='super_admin', totp_secret=?, totp_enabled=1 WHERE phone=?",
        (sec, norm),
    )
    con.commit()
    return con.execute("SELECT id FROM users WHERE phone=?", (norm,)).fetchone()["id"], norm, sec


def _login_admin(client, phone, sec, password="Password123!"):
    r = client.post("/api/admin/login", json={
        "phone": phone, "password": password, "totp_code": m.totp_code(sec),
    })
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['session_token']}"}


def _insert_market(con, title, status="open", event_id=None, closes_at=None):
    now = time.time()
    closes = closes_at if closes_at is not None else now + 7200
    cur = con.execute(
        "INSERT INTO markets (category,title,title_en,title_fr,title_rw,rules,source,open_at,closes_at,status,event_id,created) "
        "VALUES ('Sports',?,?,?,?, 'Official result', 'SportScore', ?, ?, ?, ?, ?)",
        (title, title, title, title, now - 60, closes, status, event_id, now - 120),
    )
    con.commit()
    return cur.lastrowid


def test_market_view_exposes_bids_and_midpoint_without_inventing_prices(tmp_path):
    app, db_path = _make_app(tmp_path)
    with TestClient(app) as client:
        hdr_a = _register_and_login(client, "Alice", "0781110001")
        hdr_b = _register_and_login(client, "Bob", "0781110002")
        con = db.connect(db_path)
        mid_two = _insert_market(con, "Two-sided NBA game")
        mid_one = _insert_market(con, "One-sided NBA game")
        mid_empty = _insert_market(con, "Empty NBA game")

        # Two-sided book: YES bid 47, NO bid 47 => ask_yes 53, ask_no 53, midpoint_yes 50
        r1 = client.post("/api/orders", json={"market_id": mid_two, "side": "yes", "price": 47, "qty": 10}, headers=hdr_a)
        r2 = client.post("/api/orders", json={"market_id": mid_two, "side": "no", "price": 47, "qty": 10}, headers=hdr_b)
        assert r1.status_code == 200 and r2.status_code == 200

        # One-sided book: only NO bid 40 => ask_yes 60, ask_no None, midpoint_yes None
        r3 = client.post("/api/orders", json={"market_id": mid_one, "side": "no", "price": 40, "qty": 5}, headers=hdr_b)
        assert r3.status_code == 200

        d_two = client.get(f"/api/markets/{mid_two}").json()
        assert d_two["ask_yes"] == 53
        assert d_two["ask_no"] == 53
        assert d_two["best_yes_bid"] == 47
        assert d_two["best_no_bid"] == 47
        assert d_two["midpoint_yes"] == 50
        assert d_two["book_state"] == "two_sided"

        d_one = client.get(f"/api/markets/{mid_one}").json()
        assert d_one["ask_yes"] == 60
        assert d_one["ask_no"] is None
        assert d_one["best_yes_bid"] is None
        assert d_one["best_no_bid"] == 40
        assert d_one["midpoint_yes"] is None
        assert d_one["book_state"] == "one_sided"

        d_empty = client.get(f"/api/markets/{mid_empty}").json()
        assert d_empty["ask_yes"] is None
        assert d_empty["ask_no"] is None
        assert d_empty["best_yes_bid"] is None
        assert d_empty["best_no_bid"] is None
        assert d_empty["midpoint_yes"] is None
        assert d_empty["last"] is None
        assert d_empty["book_state"] == "empty"
        con.close()


def test_portfolio_marks_prefer_midpoint_and_never_invent_50(tmp_path):
    app, db_path = _make_app(tmp_path)
    with TestClient(app) as client:
        hdr_a = _register_and_login(client, "Alice", "0781110011")
        hdr_b = _register_and_login(client, "Bob", "0781110012")
        con = db.connect(db_path)
        mid = _insert_market(con, "Midpoint mark market")
        mid_empty = _insert_market(con, "Empty mark market")

        # Create a stale trade at YES=20
        uid_a = con.execute("SELECT id FROM users WHERE phone='250781110011'").fetchone()["id"]
        uid_b = con.execute("SELECT id FROM users WHERE phone='250781110012'").fetchone()["id"]
        client.post("/api/orders", json={"market_id": mid, "side": "yes", "price": 20, "qty": 10}, headers=hdr_a)
        client.post("/api/orders", json={"market_id": mid, "side": "no", "price": 80, "qty": 10}, headers=hdr_b)

        # Now place live two-sided book around midpoint 70 (YES bid 66, NO bid 26 => ask_yes 74)
        client.post("/api/orders", json={"market_id": mid, "side": "yes", "price": 66, "qty": 5}, headers=hdr_a)
        client.post("/api/orders", json={"market_id": mid, "side": "no", "price": 26, "qty": 5}, headers=hdr_b)

        # Give Alice a position in empty market with zero resting orders and zero trades
        con.execute(
            "INSERT INTO positions (user_id, market_id, yes, no, yes_cost_total, no_cost_total) "
            "VALUES (?, ?, 4, 0, 120, 0)",
            (uid_a, mid_empty),
        )
        con.commit()

        pf = client.get("/api/portfolio", headers=hdr_a).json()
        pos_mid = next(p for p in pf["positions"] if p["id"] == mid)
        pos_empty = next(p for p in pf["positions"] if p["id"] == mid_empty)

        # Must mark at midpoint 70 (not stale last=20!)
        assert pos_mid["chance"] == 70
        # Empty book with no trade must NOT invent 50!
        assert pos_empty["chance"] is None
        assert pos_empty["mark_value"] is None
        assert pos_empty["unrealized_pnl"] is None
        con.close()


def test_place_combo_does_not_silently_rest_with_locked_cash(tmp_path):
    app, db_path = _make_app(tmp_path)
    with TestClient(app) as client:
        hdr_a = _register_and_login(client, "Alice", "0781110021")
        hdr_b = _register_and_login(client, "Bob", "0781110022")
        con = db.connect(db_path)
        m1 = _insert_market(con, "Combo leg 1")
        m2 = _insert_market(con, "Combo leg 2")

        # Only provide liquidity on m1; m2 has NO matching offer at price 50
        client.post("/api/orders", json={"market_id": m1, "side": "no", "price": 50, "qty": 10}, headers=hdr_b)

        uid_a = con.execute("SELECT id FROM users WHERE phone='250781110021'").fetchone()["id"]
        # Calling place_combo without explicit tif must default to IOC and not rest unfilled leg
        res = engine.place_combo(
            con,
            uid_a,
            [
                {"market_id": m1, "side": "yes", "price": 50, "qty": 5},
                {"market_id": m2, "side": "yes", "price": 50, "qty": 5},
            ],
            fee=1,
        )
        assert res["legs"][0]["filled"] == 5
        assert res["legs"][0]["resting"] == 0
        assert res["legs"][1]["filled"] == 0
        assert res["legs"][1]["resting"] == 0
        assert res["legs"][1]["cancelled"] == 5
        open_orders = con.execute(
            "SELECT COUNT(*) FROM orders WHERE user_id=? AND status='open'", (uid_a,)
        ).fetchone()[0]
        assert open_orders == 0
        con.close()


def test_quick_bet_enforces_confirmed_max_price_server_side(tmp_path):
    app, db_path = _make_app(tmp_path)
    with TestClient(app) as client:
        hdr_a = _register_and_login(client, "Alice", "0781110031")
        hdr_b = _register_and_login(client, "Bob", "0781110032")
        con = db.connect(db_path)
        mid = _insert_market(con, "Slippage capped market")

        # Offer 5 at ask_yes=50 (NO bid 50) and 5 at ask_yes=65 (NO bid 35)
        client.post("/api/orders", json={"market_id": mid, "side": "no", "price": 50, "qty": 5}, headers=hdr_b)
        client.post("/api/orders", json={"market_id": mid, "side": "no", "price": 35, "qty": 5}, headers=hdr_b)

        # Quote for 1000 RWF with max_price=99 shows avg_price > 50 and higher fill levels
        q = client.post(
            "/api/quote",
            json={"market_id": mid, "side": "yes", "amount": 1000, "max_price": 99},
            headers=hdr_a,
        )
        assert q.status_code == 200, q.text
        qj = q.json()
        assert qj["contracts"] == 10
        assert qj["average_price"] > 50

        # Passing max_price=50 caps fills to the 5 contracts @ 50 only (never silently charges 65!)
        qb = client.post(
            "/api/quick-bets",
            json={"market_id": mid, "side": "yes", "amount": 1000, "max_price": 50},
            headers=hdr_a,
        )
        assert qb.status_code == 200, qb.text
        qbj = qb.json()
        assert qbj["filled"] == 5
        assert all(f["price"] <= 50 for f in qbj["fills"])
        con.close()


def test_admin_nba_markets_listing_is_read_only(tmp_path):
    app, db_path = _make_app(tmp_path)
    with TestClient(app) as client:
        _register_and_login(client, "AdminRO", "0782220011")
        con = db.connect(db_path)
        _, a_phone, a_sec = _make_admin(con, "0782220011")
        hdr = _login_admin(client, a_phone, a_sec)
        con.execute("UPDATE meta SET value='1' WHERE key='liquidity_bot_enabled'")
        game_id = con.execute(
            "INSERT INTO games "
            "(sport,league,provider_ref,status,status_text,home_score,away_score,"
            "start_time,home_team_name,away_team_name,last_updated,freshness,updated,live_minute) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            ("basketball", "national-basketball-association", "readonly-nba-test",
             "upcoming", "Scheduled", None, None,
             time.time() + 7200, "Boston Celtics", "Miami Heat",
             time.time(), "fresh", time.time(), None),
        ).lastrowid
        con.commit()

        before_markets = con.execute("SELECT COUNT(*) FROM markets").fetchone()[0]
        before_links = con.execute("SELECT COUNT(*) FROM market_links").fetchone()[0]
        before_audit = con.execute("SELECT COUNT(*) FROM market_audit").fetchone()[0]

        res = client.get("/api/admin/nba/markets", headers=hdr)
        assert res.status_code == 200, res.text
        row = next(r for r in res.json() if r["game_id"] == game_id)
        assert row["market_id"] is None
        assert row["market_status"] is None

        after_markets = con.execute("SELECT COUNT(*) FROM markets").fetchone()[0]
        after_links = con.execute("SELECT COUNT(*) FROM market_links").fetchone()[0]
        after_audit = con.execute("SELECT COUNT(*) FROM market_audit").fetchone()[0]
        assert after_markets == before_markets
        assert after_links == before_links
        assert after_audit == before_audit
        con.close()


def test_liquidity_enabled_endpoint_toggles_maker_on_and_off(tmp_path):
    app, db_path = _make_app(tmp_path)
    with TestClient(app) as client:
        _register_and_login(client, "AdminMaker", "0782220012")
        con = db.connect(db_path)
        _, a_phone, a_sec = _make_admin(con, "0782220012")
        hdr = _login_admin(client, a_phone, a_sec)
        mid = _insert_market(con, "Maker toggle game")
        con.close()

        cfg = client.post(
            "/api/admin/liquidity/markets",
            json={
                "market_id": mid, "fair_price": 50, "spread": 10,
                "size": 5, "inventory_cap": 20, "max_loss": 1000,
            },
            headers=hdr,
        )
        assert cfg.status_code == 200, cfg.text

        on = client.post("/api/admin/liquidity/enabled", json={"enabled": True}, headers=hdr)
        assert on.status_code == 200, on.text
        assert on.json()["enabled"] is True

        con = db.connect(db_path)
        bot_id = con.execute("SELECT id FROM users WHERE is_bot=1").fetchone()["id"]
        open_on = con.execute(
            "SELECT COUNT(*) FROM orders WHERE user_id=? AND status='open'", (bot_id,)
        ).fetchone()[0]
        assert open_on >= 2
        con.close()

        off = client.post("/api/admin/liquidity/enabled", json={"enabled": False}, headers=hdr)
        assert off.status_code == 200, off.text
        assert off.json()["enabled"] is False

        con = db.connect(db_path)
        open_off = con.execute(
            "SELECT COUNT(*) FROM orders WHERE user_id=? AND status='open'", (bot_id,)
        ).fetchone()[0]
        assert open_off == 0
        con.close()


def test_mutually_exclusive_void_scope_market_vs_event_and_blocks_double_yes(tmp_path):
    app, db_path = _make_app(tmp_path)
    with TestClient(app) as client:
        hdr_a = _register_and_login(client, "TraderA", "0781110041")
        hdr_b = _register_and_login(client, "TraderB", "0781110042")
        _register_and_login(client, "AdminOne", "0782220001")
        _register_and_login(client, "AdminTwo", "0782220002")
        con = db.connect(db_path)
        a1_id, a1_phone, a1_sec = _make_admin(con, "0782220001")
        a2_id, a2_phone, a2_sec = _make_admin(con, "0782220002")
        h1 = _login_admin(client, a1_phone, a1_sec)
        h2 = _login_admin(client, a2_phone, a2_sec)

        ev_id = con.execute(
            "INSERT INTO events (category,title,title_en,title_fr,title_rw,description,mutually_exclusive,created) "
            "VALUES ('Sports','Soccer Match','Soccer Match','Match de foot','Umukino','',1,?)",
            (time.time(),),
        ).lastrowid
        m_home = _insert_market(con, "Home win", status="open", event_id=ev_id)
        m_draw = _insert_market(con, "Draw", status="open", event_id=ev_id)
        m_away = _insert_market(con, "Away win", status="open", event_id=ev_id)
        con.commit()

        # Alice & Bob trade on m_home so we verify balanced refund on single-option void
        r1 = client.post("/api/orders", json={"market_id": m_home, "side": "yes", "price": 60, "qty": 4}, headers=hdr_a)
        r2 = client.post("/api/orders", json={"market_id": m_home, "side": "no", "price": 40, "qty": 4}, headers=hdr_b)
        assert r1.status_code == 200 and r2.status_code == 200

        # Close ONLY m_home and void ONLY m_home (default void_scope='market')
        assert client.post(f"/api/admin/markets/{m_home}/close", headers=h1).status_code == 200
        prop = client.post(
            f"/api/admin/markets/{m_home}/determine",
            json={
                "outcome": "void",
                "observed_value": "Option voided",
                "source_url": "https://example.com/notice",
                "evidence_copy": "This single selection was invalidated by rules.",
                "void_scope": "market",
            },
            headers=h1,
        )
        assert prop.status_code == 200, prop.text
        det_id = prop.json()["id"]
        assert client.post(f"/api/admin/markets/{m_home}/determinations/{det_id}/approve", headers=h2).status_code == 200
        lifecycle.process_due(con, 60, now=time.time() + 120)

        statuses = {
            r["id"]: (r["status"], r["outcome"])
            for r in con.execute("SELECT id,status,outcome FROM markets WHERE event_id=?", (ev_id,)).fetchall()
        }
        assert statuses[m_home] == ("voided", "void")
        assert statuses[m_draw] == ("open", None)
        assert statuses[m_away] == ("open", None)
        assert con.execute("SELECT COALESCE(SUM(amount),0) FROM ledger").fetchone()[0] == 0

        # Whole-event cancel (void_scope='event') must cascade void to ALL non-final siblings
        ev_cancel = con.execute(
            "INSERT INTO events (category,title,title_en,title_fr,title_rw,description,mutually_exclusive,created) "
            "VALUES ('Sports','Cancelled Match','Cancelled Match','Match annulé','Umukino wahagaritswe','',1,?)",
            (time.time(),),
        ).lastrowid
        mc_home = _insert_market(con, "Home win C", status="open", event_id=ev_cancel)
        mc_draw = _insert_market(con, "Draw C", status="open", event_id=ev_cancel)
        mc_away = _insert_market(con, "Away win C", status="open", event_id=ev_cancel)
        con.commit()

        assert client.post(f"/api/admin/markets/{mc_home}/close", headers=h1).status_code == 200
        prop_c = client.post(
            f"/api/admin/markets/{mc_home}/determine",
            json={
                "outcome": "void",
                "observed_value": "Event cancelled",
                "source_url": "https://example.com/cancelled",
                "evidence_copy": "Whole match abandoned and cancelled by federation.",
                "void_scope": "event",
            },
            headers=h1,
        )
        assert prop_c.status_code == 200, prop_c.text
        det_c = prop_c.json()["id"]
        assert client.post(f"/api/admin/markets/{mc_home}/determinations/{det_c}/approve", headers=h2).status_code == 200
        lifecycle.process_due(con, 60, now=time.time() + 120)

        statuses_c = {
            r["id"]: (r["status"], r["outcome"])
            for r in con.execute("SELECT id,status,outcome FROM markets WHERE event_id=?", (ev_cancel,)).fetchall()
        }
        assert statuses_c[mc_home] == ("voided", "void")
        assert statuses_c[mc_draw] == ("voided", "void")
        assert statuses_c[mc_away] == ("voided", "void")
        assert con.execute("SELECT COALESCE(SUM(amount),0) FROM ledger").fetchone()[0] == 0

        # Separate event: determined 'yes' sibling must block approving another 'yes'
        ev2 = con.execute(
            "INSERT INTO events (category,title,title_en,title_fr,title_rw,description,mutually_exclusive,created) "
            "VALUES ('Sports','Soccer 2','Soccer 2','Match 2','Umukino 2','',1,?)",
            (time.time(),),
        ).lastrowid
        m2a = _insert_market(con, "Team A", status="closed", event_id=ev2)
        m2b = _insert_market(con, "Team B", status="closed", event_id=ev2)
        con.commit()
        con.execute(
            "INSERT INTO determinations (market_id,outcome,observed_value,source_url,evidence_copy,proposer_id,approver_id,status,proposed_at,approved_at,dispute_until) "
            "VALUES (?, 'yes', 'Win', 'https://example.com', 'A won', ?, ?, 'approved', ?, ?, ?)",
            (m2a, a1_id, a2_id, time.time() - 10, time.time() - 5, time.time() + 3600),
        )
        con.execute("UPDATE markets SET status='determined', outcome='yes' WHERE id=?", (m2a,))
        d2b = con.execute(
            "INSERT INTO determinations (market_id,outcome,observed_value,source_url,evidence_copy,proposer_id,status,proposed_at) "
            "VALUES (?, 'yes', 'Win', 'https://example.com', 'B won', ?, 'proposed', ?)",
            (m2b, a1_id, time.time() - 2),
        ).lastrowid
        con.commit()

        r_block = client.post(
            f"/api/admin/markets/{m2b}/determinations/{d2b}/approve",
            headers=h2,
        )
        assert r_block.status_code == 409
        con.close()


def test_market_links_migration_dedupes_and_enforces_uniqueness(tmp_path):
    app, db_path = _make_app(tmp_path)
    con = db.connect(db_path)
    # Check migration 30 exists
    versions = {r["version"] for r in con.execute("SELECT version FROM schema_migrations").fetchall()}
    assert 30 in versions
    # Insert a link then try inserting a duplicate for the same game
    m1 = _insert_market(con, "Game link 1")
    m2 = _insert_market(con, "Game link 2")
    con.execute("INSERT INTO market_links (market_id, entity_type, entity_id, outcome) VALUES (?, 'game', 999, NULL)", (m1,))
    con.commit()
    with pytest.raises(Exception):
        con.execute("INSERT INTO market_links (market_id, entity_type, entity_id, outcome) VALUES (?, 'game', 999, NULL)", (m2,))
        con.commit()
    con.rollback()
    con.close()


def test_social_post_serializes_live_midpoint_chance_without_60_40_fallback(tmp_path):
    app, db_path = _make_app(tmp_path)
    with TestClient(app) as client:
        hdr_a = _register_and_login(client, "Alice", "0781110051")
        hdr_b = _register_and_login(client, "Bob", "0781110052")
        con = db.connect(db_path)
        mid = _insert_market(con, "Social card game")
        mid_empty = _insert_market(con, "Social empty game")
        uid_a = con.execute("SELECT id FROM users WHERE phone='250781110051'").fetchone()["id"]

        # Create trade + two-sided book midpoint 72 (YES bid 70, NO bid 26 => ask_yes 74)
        client.post("/api/orders", json={"market_id": mid, "side": "yes", "price": 70, "qty": 5}, headers=hdr_a)
        client.post("/api/orders", json={"market_id": mid, "side": "no", "price": 26, "qty": 5}, headers=hdr_b)
        con.execute(
            "INSERT OR REPLACE INTO positions (user_id, market_id, yes, no, yes_cost_total, no_cost_total) "
            "VALUES (?, ?, 3, 0, 210, 0)",
            (uid_a, mid),
        )
        con.execute(
            "INSERT OR REPLACE INTO positions (user_id, market_id, yes, no, yes_cost_total, no_cost_total) "
            "VALUES (?, ?, 2, 0, 100, 0)",
            (uid_a, mid_empty),
        )
        con.commit()

        p_res = client.post(
            "/api/social/posts",
            json={
                "target_type": "market",
                "target_id": str(mid),
                "body": "My position",
                "attach_market_ids": [mid, mid_empty],
            },
            headers=hdr_a,
        )
        assert p_res.status_code in (200, 201), p_res.text
        pos_list = p_res.json()["positions"]
        p_live = next(p for p in pos_list if p["market_id"] == str(mid))
        p_empty = next(p for p in pos_list if p["market_id"] == str(mid_empty))
        assert p_live["chance_pct"] == 72
        assert p_empty["chance_pct"] is None
        con.close()
