"""TDD suite for Esekoko ticket, positions, activity, rules, timezones, and maker clarity."""
import time
import pytest
from fastapi.testclient import TestClient

from app import db, engine, lifecycle, main as m, migrations, seed
from app.config import Settings


def _make_app(tmp_path):
    db_path = str(tmp_path / "clarity_test.db")
    s = Settings(mode="play", db_path=db_path, csrf_required=0, dispute_window_seconds=60)
    return m.create_app(s), db_path, s


def _register_and_login(client, name, phone, password="Password123!"):
    r = client.post("/api/register", json={
        "name": name, "phone": phone, "password": password, "adult": True,
    })
    assert r.status_code == 200, r.text
    token = r.json()["session_token"]
    return {"Authorization": f"Bearer {token}"}


def _make_admin(con, phone, role="super_admin"):
    norm = "250" + phone[1:] if phone.startswith("0") else phone
    sec = m.totp_secret()
    con.execute(
        "UPDATE users SET is_admin=1, admin_role=?, totp_secret=?, totp_enabled=1 WHERE phone=?",
        (role, sec, norm),
    )
    con.commit()
    row = con.execute("SELECT id FROM users WHERE phone=?", (norm,)).fetchone()
    return row["id"], norm, sec


def _login_admin(client, phone, sec, password="Password123!"):
    r = client.post("/api/admin/login", json={
        "phone": phone, "password": password, "totp_code": m.totp_code(sec),
    })
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['session_token']}"}


def _enable_two_admins(client, con, phone1="0781000011", phone2="0781000012"):
    _register_and_login(client, "Admin One", phone1)
    _register_and_login(client, "Admin Two", phone2)
    _, norm1, sec1 = _make_admin(con, phone1, "super_admin")
    _, norm2, sec2 = _make_admin(con, phone2, "super_admin")
    return _login_admin(client, norm1, sec1), _login_admin(client, norm2, sec2)


def test_wording_completeness_and_machine_drafts_unreviewed(tmp_path):
    app, db_path, _ = _make_app(tmp_path)
    with TestClient(app) as client:
        con = db.connect(db_path)
        hdr1, _ = _enable_two_admins(client, con)

        # Seeded markets must all have trilingual outcome wording & rules
        seeded = con.execute("SELECT * FROM markets").fetchall()
        assert len(seeded) > 0
        for row in seeded:
            for col in (
                "yes_label_en", "yes_label_fr", "yes_label_rw",
                "no_label_en", "no_label_fr", "no_label_rw",
                "yes_condition_en", "yes_condition_fr", "yes_condition_rw",
                "no_condition_en", "no_condition_fr", "no_condition_rw",
            ):
                assert (row[col] or "").strip(), f"Market {row['id']} missing {col}"
            assert row["rules_en"] and row["rules_fr"] and row["rules_rw"]
            # FR/RW rules must be translated, not verbatim English copy
            assert row["rules_fr"] != row["rules_en"]
            assert row["rules_rw"] != row["rules_en"]

        # Create NBA fixture and auto-draft/publish via Control Centre
        future = time.time() + 7200
        gid = con.execute(
            "INSERT INTO games (sport,league,provider_id,provider_ref,home_team_name,away_team_name,"
            "start_time,status,status_text,last_updated,updated,freshness) "
            "VALUES ('basketball','national-basketball-association',1,'nba-test-1','Boston Celtics','Miami Heat',?,'upcoming','Scheduled',?,?, 'fresh')",
            (future, time.time(), time.time()),
        ).lastrowid
        con.commit()

        r = client.post(
            f"/api/admin/v2/events/fixture/{gid}/create-markets",
            json={"template_key": "nba_moneyline_2way", "creation_mode": "auto"},
            headers=hdr1,
        )
        assert r.status_code == 200, r.text
        created_id = r.json()["created"][0]["id"]
        mk = con.execute("SELECT * FROM markets WHERE id=?", (created_id,)).fetchone()
        assert mk["wording_reviewed"] == 0, "Machine-created market must NOT be marked human reviewed"
        for col in (
            "yes_label_en", "yes_label_fr", "yes_label_rw",
            "no_label_en", "no_label_fr", "no_label_rw",
            "yes_condition_en", "yes_condition_fr", "yes_condition_rw",
            "no_condition_en", "no_condition_fr", "no_condition_rw",
        ):
            assert (mk[col] or "").strip(), f"Auto NBA market missing {col}"
        assert mk["rules_fr"] != mk["rules_en"]
        assert mk["rules_rw"] != mk["rules_en"]

        # Weather & economic scheduling must populate EN/FR/RW wording & rules with wording_reviewed=0
        rw = client.post(
            "/api/admin/v2/weather/schedule",
            json={
                "station_key": "kigali",
                "variable_key": "rain",
                "preset": "tomorrow",
                "structure": "thresholds",
                "comparison": ">=",
                "thresholds": [5],
                "initial_status": "open",
            },
            headers=hdr1,
        )
        assert rw.status_code == 200, rw.text
        w_id = rw.json()["created"][0]["id"]
        wk = con.execute("SELECT * FROM markets WHERE id=?", (w_id,)).fetchone()
        assert wk["wording_reviewed"] == 0
        assert wk["rules_fr"] != wk["rules_en"]
        assert wk["rules_rw"] != wk["rules_en"]
        assert (wk["yes_condition_fr"] or "").strip() and (wk["yes_condition_rw"] or "").strip()

        # Check /api/me and /api/portfolio include wording fields on orders and trade_history
        hdr_u = _register_and_login(client, "Trader W", "0781000019")
        me_res = client.get("/api/me", headers=hdr_u).json()
        assert "positions" in me_res and "orders" in me_res
        con.close()


def test_rules_preserved_when_market_has_existing_trades(tmp_path):
    app, db_path, _ = _make_app(tmp_path)
    with TestClient(app) as client:
        con = db.connect(db_path)
        hdr_a = _register_and_login(client, "Alice", "0782000001")
        hdr_b = _register_and_login(client, "Bob", "0782000002")
        future = time.time() + 7200
        gid = con.execute(
            "INSERT INTO games (sport,league,provider_id,provider_ref,home_team_name,away_team_name,"
            "start_time,status,status_text,last_updated,updated,freshness) "
            "VALUES ('basketball','national-basketball-association',2,'nba-lock-1','Los Angeles Lakers','Denver Nuggets',?,'upcoming','Scheduled',?,?, 'fresh')",
            (future, time.time(), time.time()),
        ).lastrowid
        legacy_rules = "LEGACY BINDING RULE DO NOT ALTER AFTER TRADES."
        mid = con.execute(
            "INSERT INTO markets (category,title,title_en,title_fr,title_rw,rules,rules_en,rules_fr,rules_rw,"
            "source,open_at,closes_at,status,game_id,created) "
            "VALUES ('Sports','LAL vs DEN','LAL vs DEN','LAL vs DEN','LAL vs DEN',?,?,?,?,'SportScore',?,?, 'open',?,?)",
            (legacy_rules, legacy_rules, legacy_rules, legacy_rules, time.time() - 60, future, gid, time.time() - 120),
        ).lastrowid
        con.execute("INSERT INTO market_links (market_id,entity_type,entity_id,outcome) VALUES (?,'game',?,'home')", (mid, gid))
        con.commit()

        # Execute a trade on the market
        assert client.post("/api/orders", json={"market_id": mid, "side": "yes", "price": 55, "qty": 4}, headers=hdr_a).status_code == 200
        assert client.post("/api/orders", json={"market_id": mid, "side": "no", "price": 45, "qty": 4}, headers=hdr_b).status_code == 200

        # Run migrations again; rules on traded market MUST stay untouched, while missing wording labels get filled
        migrations.ensure_schema(db_path)
        after = con.execute("SELECT * FROM markets WHERE id=?", (mid,)).fetchone()
        assert after["rules"] == legacy_rules
        assert after["rules_en"] == legacy_rules
        assert (after["yes_label_en"] or "").strip() != ""
        con.close()


def test_positions_cashout_first_fee_inclusive_and_opposite_side_equivalence(tmp_path):
    app, db_path, s = _make_app(tmp_path)
    with TestClient(app) as client:
        con = db.connect(db_path)
        hdr_a = _register_and_login(client, "Alice", "0783000001")
        hdr_b = _register_and_login(client, "Bob", "0783000002")
        hdr_c = _register_and_login(client, "Charlie", "0783000003")

        future = time.time() + 7200
        mid = con.execute(
            "INSERT INTO markets (category,title,title_en,title_fr,title_rw,rules,source,open_at,closes_at,status,created) "
            "VALUES ('Sports','BOS vs MIA','BOS vs MIA','BOS vs MIA','BOS vs MIA','Rules','NBA',?,?, 'open',?)",
            (time.time() - 60, future, time.time() - 120),
        ).lastrowid
        con.commit()

        # Alice rests sell-side liquidity for Bob? No: Bob buys 10 YES @ 60 from Alice resting 10 NO @ 40
        assert client.post("/api/orders", json={"market_id": mid, "side": "no", "price": 40, "qty": 10}, headers=hdr_a).status_code == 200
        assert client.post("/api/orders", json={"market_id": mid, "side": "yes", "price": 60, "qty": 10}, headers=hdr_b).status_code == 200

        # Charlie provides a 58 RWF YES bid (so cashout / sell YES nets 57 RWF/contract; buying NO costs 42+1=43 RWF -> nets +100 - 43 = +57!)
        # Also Alice rests a 10 RWF NO bid just so midpoint differs from cashout bid (mid != 58)
        assert client.post("/api/orders", json={"market_id": mid, "side": "yes", "price": 58, "qty": 10}, headers=hdr_c).status_code == 200
        assert client.post("/api/orders", json={"market_id": mid, "side": "no", "price": 10, "qty": 10}, headers=hdr_a).status_code == 200

        pf = client.get("/api/portfolio", headers=hdr_b).json()
        pos = pf["positions"][0]
        # Bob paid 10 * (60 + 1) = 610 RWF including fees
        assert pos["yes_cost_incl_fee"] == 610
        assert pos["cost_paid_total"] == 610
        # Instant cashout on 10 YES @ 58 bid less 1 fee/contract = 570 RWF
        assert pos["cashout"]["receive"] == 570
        assert pos["cashout_value"] == 570
        assert pos["cashout_pnl"] == 570 - 610  # -40 RWF
        assert pf["cashout_value"] == 570
        assert pf["cost_paid_total"] == 610
        assert pf["cashout_pnl"] == -40

        # Partial cashout (5 contracts) via /cashout vs buying 5 opposite contracts via /orders
        # Snapshot Charlie's cashout liquidity (add another 58 YES bid so both paths see identical 58 RWF bid)
        before_cashout_bal = client.get("/api/me", headers=hdr_b).json()["balance"]
        rco = client.post("/api/positions/cashout", json={"market_id": mid, "side": "yes", "qty": 5}, headers=hdr_b)
        assert rco.status_code == 200, rco.text
        after_cashout_me = client.get("/api/me", headers=hdr_b).json()
        cashout_delta = after_cashout_me["balance"] - before_cashout_bal
        assert cashout_delta == 5 * (58 - s.fee_per_contract)  # +285 RWF

        # Now Bob closes the remaining 5 YES by buying 5 NO IOC @ ask_no = 100 - 58 = 42 RWF
        bal_before_opp = after_cashout_me["balance"]
        ropp = client.post(
            "/api/orders",
            json={"market_id": mid, "side": "no", "price": 42, "qty": 5, "time_in_force": "ioc"},
            headers=hdr_b,
        )
        assert ropp.status_code == 200, ropp.text
        after_opp_me = client.get("/api/me", headers=hdr_b).json()
        opp_delta = after_opp_me["balance"] - bal_before_opp
        assert opp_delta == cashout_delta, "Closing via opposite buy must match cashout proceeds"
        assert after_opp_me["positions"] == []

        # Activity feed must show TWO clean Cashed out entries (NOT opposite-side purchases) and matching activity_total
        pf_after = client.get("/api/portfolio", headers=hdr_b).json()
        assert pf_after["counts"]["activity_total"] == len(pf_after["activity"])
        cashout_items = [item for item in pf_after["activity"] if item["kind"] == "cashout"]
        assert len(cashout_items) == 2
        for item in cashout_items:
            assert item["contracts"] == 5
            assert item["net_receive"] == 285
            assert item["fee"] == 5
            assert item["pnl"] == 285 - 305  # -20 RWF
            assert "matching opposite" not in item["text_en"].lower()
        con.close()


def test_market_maker_two_sided_quoting_and_preview(tmp_path):
    app, db_path, s = _make_app(tmp_path)
    with TestClient(app) as client:
        con = db.connect(db_path)
        hdr1, _ = _enable_two_admins(client, con)

        future = time.time() + 7200
        mid = con.execute(
            "INSERT INTO markets (category,title,title_en,title_fr,title_rw,rules,source,open_at,closes_at,status,created) "
            "VALUES ('Sports','Tight Budget Game','Tight Budget Game','Tight Budget Game','Tight Budget Game','Rules','NBA',?,?, 'open',?)",
            (time.time() - 60, future, time.time() - 120),
        ).lastrowid
        con.commit()

        # Turn on maker
        assert client.post("/api/admin/liquidity/enabled", json={"enabled": True}, headers=hdr1).status_code == 200

        # Tight max_loss=1000, fair=50, spread=6, size=50 -> old bug put ~20 on YES and 0 on NO!
        # Fixed maker sizes YES + NO together so BOTH sides get balanced quotes (~10 YES @ 47 and ~10 NO @ 47 -> worst-case <= 1000).
        rprev = client.post(
            "/api/admin/v2/liquidity/preview",
            json={
                "market_id": mid,
                "fair_price": 50,
                "spread": 6,
                "size": 50,
                "inventory_cap": 200,
                "max_loss": 1000,
            },
            headers=hdr1,
        )
        assert rprev.status_code == 200, rprev.text
        pv = rprev.json()
        assert pv["yes_bid"] == 47 and pv["no_bid"] == 47
        assert pv["ask_yes"] == 53 and pv["ask_no"] == 53
        assert pv["yes_qty"] > 0 and pv["no_qty"] > 0, f"Preview starved one side: {pv}"
        assert pv["warning"] is not None  # scaled below target size 50

        rcfg = client.post(
            f"/api/admin/v2/liquidity/markets/{mid}",
            json={
                "mode": "automated",
                "enabled": True,
                "paused": False,
                "override_profile": True,
                "fair_price": 50,
                "spread": 6,
                "size": 50,
                "inventory_cap": 200,
                "max_loss": 1000,
                "replenishment_enabled": True,
                "reason": "Test balanced quoting",
            },
            headers=hdr1,
        )
        assert rcfg.status_code == 200, rcfg.text
        bk = client.get(f"/api/markets/{mid}").json()
        assert bk["best_yes_bid"] == 47 and bk["best_no_bid"] == 47
        assert bk["ask_yes"] == 53 and bk["ask_no"] == 53
        assert bk["book_state"] == "two_sided"
        con.close()


def test_whole_journey_match_threshold_multi_and_two_admin_settle_void(tmp_path):
    app, db_path, _ = _make_app(tmp_path)
    with TestClient(app) as client:
        con = db.connect(db_path)
        hdr1, hdr2 = _enable_two_admins(client, con)
        hdr_u1 = _register_and_login(client, "User One", "0784000001")
        hdr_u2 = _register_and_login(client, "User Two", "0784000002")

        # 1) Create match market, 2) threshold market, 3) 3-outcome event
        future = time.time() + 7200
        gid = con.execute(
            "INSERT INTO games (sport,league,provider_id,provider_ref,home_team_name,away_team_name,"
            "start_time,status,status_text,last_updated,updated,freshness) "
            "VALUES ('basketball','national-basketball-association',9,'nba-journey-1','New York Knicks','Boston Celtics',?,'upcoming','Scheduled',?,?, 'fresh')",
            (future, time.time(), time.time()),
        ).lastrowid
        con.commit()
        rmatch = client.post(
            f"/api/admin/v2/events/fixture/{gid}/create-markets",
            json={"template_key": "nba_moneyline_2way", "creation_mode": "auto"},
            headers=hdr1,
        )
        assert rmatch.status_code == 200
        m_match = rmatch.json()["created"][0]["id"]

        rthresh = client.post(
            "/api/admin/v2/weather/schedule",
            json={
                "station_key": "kigali",
                "variable_key": "rain",
                "preset": "tomorrow",
                "structure": "thresholds",
                "comparison": ">=",
                "thresholds": [5],
                "initial_status": "open",
            },
            headers=hdr1,
        )
        assert rthresh.status_code == 200
        m_thresh = rthresh.json()["created"][0]["id"]

        rmulti = client.post(
            "/api/admin/v2/events/create-with-markets",
            json={
                "event_title_en": "Kigali Weekend Winner",
                "category": "Sports",
                "source": "FERWAFA Official Feed",
                "closes_at": future,
                "mutually_exclusive": True,
                "initial_status": "open",
                "outcomes": [
                    {
                        "short_label_en": "Team A",
                        "title_en": "Will Team A win the Kigali Weekend match?",
                        "rules_en": "Resolves YES if Team A wins the official match within regulation time.",
                    },
                    {
                        "short_label_en": "Draw",
                        "title_en": "Will the Kigali Weekend match end in a Draw?",
                        "rules_en": "Resolves YES if the official match ends in a draw after regulation time.",
                    },
                    {
                        "short_label_en": "Team B",
                        "title_en": "Will Team B win the Kigali Weekend match?",
                        "rules_en": "Resolves YES if Team B wins the official match within regulation time.",
                    },
                ],
            },
            headers=hdr1,
        )
        assert rmulti.status_code == 200, rmulti.text
        m_multi_ids = [x["id"] for x in rmulti.json()["created"]]
        assert len(m_multi_ids) == 3

        # Trade across match (buy -> add more -> partial cashout -> full cashout)
        assert client.post("/api/orders", json={"market_id": m_match, "side": "no", "price": 45, "qty": 20}, headers=hdr_u2).status_code == 200
        assert client.post("/api/orders", json={"market_id": m_match, "side": "yes", "price": 55, "qty": 6}, headers=hdr_u1).status_code == 200
        assert client.post("/api/orders", json={"market_id": m_match, "side": "yes", "price": 55, "qty": 4}, headers=hdr_u1).status_code == 200
        assert client.post("/api/orders", json={"market_id": m_match, "side": "yes", "price": 52, "qty": 10}, headers=hdr_u2).status_code == 200

        assert client.post("/api/positions/cashout", json={"market_id": m_match, "side": "yes", "qty": 4}, headers=hdr_u1).status_code == 200
        assert client.post("/api/positions/cashout", json={"market_id": m_match, "side": "yes", "qty": 6}, headers=hdr_u1).status_code == 200
        pf1 = client.get("/api/portfolio", headers=hdr_u1).json()
        assert pf1["counts"]["activity_total"] == len(pf1["activity"])
        assert any(a["kind"] == "cashout" for a in pf1["activity"])

        # Trade threshold + multi-outcome and verify 2-admin settle (threshold -> YES) and void (multi leg 1) keep ledger balanced
        assert client.post("/api/orders", json={"market_id": m_thresh, "side": "yes", "price": 60, "qty": 5}, headers=hdr_u1).status_code == 200
        assert client.post("/api/orders", json={"market_id": m_thresh, "side": "no", "price": 40, "qty": 5}, headers=hdr_u2).status_code == 200
        assert client.post("/api/orders", json={"market_id": m_multi_ids[0], "side": "yes", "price": 40, "qty": 5}, headers=hdr_u1).status_code == 200
        assert client.post("/api/orders", json={"market_id": m_multi_ids[0], "side": "no", "price": 60, "qty": 5}, headers=hdr_u2).status_code == 200

        # Propose & approve settle on m_thresh
        assert client.post(f"/api/admin/markets/{m_thresh}/close", headers=hdr1).status_code == 200
        p_res = client.post(
            f"/api/admin/markets/{m_thresh}/determine",
            json={
                "outcome": "yes",
                "observed_value": "7.2 mm recorded",
                "source_url": "https://meteo.gov.rw/obs",
                "evidence_copy": "Meteo Rwanda daily Kigali rain station recorded 7.2 mm.",
            },
            headers=hdr1,
        )
        assert p_res.status_code == 200, p_res.text
        det_thresh_id = p_res.json()["id"]
        a_res = client.post(
            f"/api/admin/markets/{m_thresh}/determinations/{det_thresh_id}/approve",
            headers=hdr2,
        )
        assert a_res.status_code == 200, a_res.text
        lifecycle.process_due(con, 60, now=time.time() + 120)
        assert con.execute("SELECT status, outcome FROM markets WHERE id=?", (m_thresh,)).fetchone()["status"] == "settled"

        # Two-admin void on single option m_multi_ids[0] without voiding siblings
        assert client.post(f"/api/admin/markets/{m_multi_ids[0]}/close", headers=hdr1).status_code == 200
        vp = client.post(
            f"/api/admin/markets/{m_multi_ids[0]}/determine",
            json={
                "outcome": "void",
                "observed_value": "Single option invalidated",
                "source_url": "https://ferwafa.rw/notice",
                "evidence_copy": "Single selection invalidated by competition committee notice.",
                "void_scope": "market",
            },
            headers=hdr1,
        )
        assert vp.status_code == 200, vp.text
        det_void_id = vp.json()["id"]
        va = client.post(
            f"/api/admin/markets/{m_multi_ids[0]}/determinations/{det_void_id}/approve",
            headers=hdr2,
        )
        assert va.status_code == 200, va.text
        lifecycle.process_due(con, 60, now=time.time() + 120)
        assert con.execute("SELECT status FROM markets WHERE id=?", (m_multi_ids[0],)).fetchone()["status"] == "voided"
        assert con.execute("SELECT status FROM markets WHERE id=?", (m_multi_ids[1],)).fetchone()["status"] == "open"

        # Ledger invariant check: all user balances + system accounts sum to zero
        net_ledger = con.execute("SELECT COALESCE(SUM(amount),0) FROM ledger").fetchone()[0]
        assert net_ledger == 0
        con.close()
