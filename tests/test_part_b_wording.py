"""Tests for open_at audit backfill, Yes/No cost symmetry, and Part B wording gate."""
import time

import pytest
from fastapi.testclient import TestClient

from app import db, lifecycle, main
from app.config import Settings


@pytest.fixture
def env(tmp_path):
    db_path = str(tmp_path / "wording_sym.db")
    app = main.create_app(Settings(db_path=db_path, mode="play", csrf_required=0))
    return app, db_path


def _register(app, phone, name):
    c = TestClient(app)
    r = c.post(
        "/api/register",
        json={"phone": phone, "name": name, "password": "password1", "adult": True},
    )
    assert r.status_code == 200, r.text
    return c


def _make_admin(admin_client, db_path, phone):
    con = db.connect(db_path)
    secret = main.totp_secret()
    with db.tx(con):
        con.execute(
            "UPDATE users SET is_admin=1, admin_role='owner', totp_secret=?, totp_enabled=1 WHERE phone=?",
            (secret, phone),
        )
    con.close()
    r = admin_client.post(
        "/api/admin/login",
        json={"phone": phone, "password": "password1", "totp_code": main.totp_code(secret)},
    )
    assert r.status_code == 200, r.text


def _insert_market(db_path, *, title="Will Team A win?", status="open", open_at=0.0):
    con = db.connect(db_path)
    now = time.time()
    mid = con.execute(
        "INSERT INTO markets (category, title, title_en, title_rw, title_fr, "
        "rules, rules_en, rules_rw, rules_fr, source, closes_at, status, created, "
        "open_at, expected_publication_at, latest_determination_at) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (
            "Sports",
            title, title, title, title,
            "Yes if Team A wins.", "Yes if Team A wins.",
            "Yego niba Team A itsinze.", "Oui si Team A gagne.",
            "Official League",
            now + 7200,
            status,
            now - 1000,
            open_at,
            now + 10800,
            now + 86400,
        ),
    ).lastrowid
    con.commit()
    con.close()
    return mid


def test_open_at_recorded_on_transition_and_backfilled_only_from_real_audit(env):
    app, db_path = env
    m_real = _insert_market(db_path, title="Real audit open", status="open", open_at=0.0)
    m_baseline = _insert_market(db_path, title="Baseline only", status="open", open_at=0.0)
    m_draft = _insert_market(db_path, title="Never opened draft", status="draft", open_at=0.0)
    m_scheduled = _insert_market(db_path, title="Scheduled then opened", status="scheduled", open_at=0.0)

    real_ts = 1_750_000_123.0
    con = db.connect(db_path)
    with db.tx(con):
        con.execute(
            "INSERT INTO market_audit (market_id, actor_id, action, from_status, to_status, details, created) "
            "VALUES (?, NULL, 'created', NULL, 'open', '{}', ?)",
            (m_real, real_ts),
        )
        con.execute(
            "INSERT INTO market_audit (market_id, actor_id, action, from_status, to_status, details, created) "
            "VALUES (?, NULL, 'migration-baseline', NULL, 'open', '{}', ?)",
            (m_baseline, real_ts - 500),
        )
        con.execute(
            "INSERT INTO market_audit (market_id, actor_id, action, from_status, to_status, details, created) "
            "VALUES (?, NULL, 'created', NULL, 'draft', '{}', ?)",
            (m_draft, real_ts),
        )
        lifecycle.transition(con, m_scheduled, "scheduled", "open", "market-opened")
    con.close()

    # Re-run db.init() to execute the audit-only backfill.
    db.init(db_path, "play")

    assert TestClient(app).get(f"/api/markets/{m_real}").status_code == 401
    c = _register(app, "250780000991", "ReaderOpenAt")
    assert c.get(f"/api/markets/{m_real}").json()["open_at"] == pytest.approx(real_ts, abs=0.01)
    assert c.get(f"/api/markets/{m_baseline}").json()["open_at"] is None
    assert c.get(f"/api/markets/{m_draft}").json()["open_at"] is None
    sched_open = c.get(f"/api/markets/{m_scheduled}").json()["open_at"]
    assert isinstance(sched_open, (int, float)) and sched_open > 1_000_000_000


def test_buy_no_costs_same_as_complementary_yes_for_same_outcome(env):
    """Whenever 'No' on market A and 'Yes' on market B describe the same outcome at price p,
    both must quote and charge the exact same cost, fee, max payout, and profit."""
    app, db_path = env
    m_a = _insert_market(db_path, title="Will Team A win?")
    m_b = _insert_market(db_path, title="Will Team B win?")
    maker = _register(app, "250780001001", "MakerSym")
    buyer_no = _register(app, "250780001002", "BuyerNo")
    buyer_yes = _register(app, "250780001003", "BuyerYes")

    target_price = 62  # Both buyers pay 62 RWF per contract for Team B winning
    # On Market A ("Team A wins"), resting a YES bid at 38 (= 100 - 62) creates an ask_no at 62
    assert maker.post(
        "/api/orders",
        json={"market_id": m_a, "side": "yes", "price": 100 - target_price, "qty": 10, "time_in_force": "gtc"},
    ).status_code == 200
    # On Market B ("Team B wins"), resting a NO bid at 38 (= 100 - 62) creates an ask_yes at 62
    assert maker.post(
        "/api/orders",
        json={"market_id": m_b, "side": "no", "price": 100 - target_price, "qty": 10, "time_in_force": "gtc"},
    ).status_code == 200

    assert TestClient(app).get(f"/api/markets/{m_a}").status_code == 401
    reader = _register(app, "250780001004", "ReaderSym")
    a_view = reader.get(f"/api/markets/{m_a}").json()
    b_view = reader.get(f"/api/markets/{m_b}").json()
    assert a_view["ask_no"] == target_price
    assert b_view["ask_yes"] == target_price

    # Execute identical 5-contract IOC buys and compare cash spent (cost + fee) and payout
    before_no = buyer_no.get("/api/me").json()["balance"]
    before_yes = buyer_yes.get("/api/me").json()["balance"]

    r_no = buyer_no.post(
        "/api/orders",
        json={"market_id": m_a, "side": "no", "price": target_price, "qty": 5, "time_in_force": "ioc"},
    )
    r_yes = buyer_yes.post(
        "/api/orders",
        json={"market_id": m_b, "side": "yes", "price": target_price, "qty": 5, "time_in_force": "ioc"},
    )
    assert r_no.status_code == 200, r_no.text
    assert r_yes.status_code == 200, r_yes.text

    spent_no = before_no - buyer_no.get("/api/me").json()["balance"]
    spent_yes = before_yes - buyer_yes.get("/api/me").json()["balance"]

    pf_no = buyer_no.get("/api/portfolio").json()
    pf_yes = buyer_yes.get("/api/portfolio").json()
    assert pf_no["fees_paid"] == pf_yes["fees_paid"]
    assert spent_no == spent_yes == (5 * target_price + pf_no["fees_paid"])
    assert pf_no["positions"][0]["no"] == pf_yes["positions"][0]["yes"] == 5
    assert pf_no["positions"][0]["no_cost_total"] == pf_yes["positions"][0]["yes_cost_total"] == 5 * target_price
    assert r_no.json()["filled"] == r_yes.json()["filled"] == 5


def test_wording_required_before_publish_and_returned_by_market_view(env):
    app, db_path = env
    admin = _register(app, "250780002001", "AdminWording")
    _make_admin(admin, db_path, "250780002001")
    now = time.time()

    created = admin.post("/api/admin/markets", json={
        "category": "Economy",
        "title": "Will inflation be above 10% in Q4?",
        "title_fr": "L'inflation dépassera-t-elle 10 % au T4 ?",
        "title_rw": "Ibiciro bizarenga 10% muri Q4?",
        "rules": "Yes if NISR headline CPI exceeds 10%.",
        "rules_fr": "Oui si l'IPC publié dépasse 10 %.",
        "rules_rw": "Yego niba CPI ya NISR irenze 10%.",
        "source": "NISR",
        "closes_at": now + 3600,
    })
    assert created.status_code == 200, created.text
    mid = created.json()["id"]

    draft = admin.get(f"/api/markets/{mid}").json()
    assert draft["wording_complete"] is False
    assert draft["wording_reviewed"] is False
    assert "yes_condition_en" in draft["wording_missing"]

    # Publishing without wording must be rejected
    blocked = admin.post(f"/api/admin/markets/{mid}/schedule", json={
        "opens_at": now + 60, "closes_at": now + 1800,
    })
    assert blocked.status_code == 400
    assert "outcome labels and win conditions" in blocked.json()["detail"]

    # Saving complete EN/FR/RW wording marks complete & reviewed and allows scheduling
    saved = admin.post(f"/api/admin/markets/{mid}/wording", json={
        "yes_label_en": "Above 10%",
        "yes_label_fr": "Au-dessus de 10 %",
        "yes_label_rw": "Hejuru ya 10%",
        "no_label_en": "10% or below",
        "no_label_fr": "10 % ou moins",
        "no_label_rw": "10% cyangwa hasi",
        "yes_condition_en": "if headline CPI is above 10% for Q4",
        "yes_condition_fr": "si l'IPC global dépasse 10 % au T4",
        "yes_condition_rw": "niba CPI irenze 10% muri Q4",
        "no_condition_en": "if headline CPI is 10% or below for Q4",
        "no_condition_fr": "si l'IPC global est de 10 % ou moins au T4",
        "no_condition_rw": "niba CPI ari 10% cyangwa hasi muri Q4",
    })
    assert saved.status_code == 200, saved.text

    updated = admin.get(f"/api/markets/{mid}").json()
    assert updated["wording_complete"] is True
    assert updated["wording_reviewed"] is True
    assert updated["wording_missing"] == []
    assert updated["yes_condition"]["fr"] == "si l'IPC global dépasse 10 % au T4"

    ok = admin.post(f"/api/admin/markets/{mid}/schedule", json={
        "opens_at": now + 60, "closes_at": now + 1800,
    })
    assert ok.status_code == 200, ok.text


def test_nba_auto_publish_generates_complete_wording_and_opens_without_manual_work(env):
    app, db_path = env
    admin = _register(app, "250780003001", "AdminNbaAuto")
    _make_admin(admin, db_path, "250780003001")

    con = db.connect(db_path)
    now = time.time()
    with db.tx(con):
        con.execute("UPDATE meta SET value='1' WHERE key='liquidity_bot_enabled'")
        game_id = con.execute(
            "INSERT INTO games "
            "(sport,league,provider_ref,status,status_text,home_score,away_score,"
            "start_time,home_team_name,away_team_name,last_updated,freshness,updated,live_minute) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                "basketball",
                "national-basketball-association",
                "nba-auto-wording-test",
                "upcoming",
                "Scheduled",
                None,
                None,
                now + 7200,
                "Boston Celtics",
                "Miami Heat",
                now,
                "fresh",
                now,
                None,
            ),
        ).lastrowid
        app.state.ensure_game_market_draft(con, game_id)
    con.close()

    # Listing is read-only; sync drafted wording from game teams and auto-opened with no manual step
    listed = admin.get("/api/admin/nba/markets")
    assert listed.status_code == 200, listed.text
    row = next(r for r in listed.json() if r["game_id"] == game_id)
    assert row["market_status"] == "open"

    m = admin.get(f"/api/markets/{row['market_id']}").json()
    assert m["status"] == "open"
    assert m["open_at"] is not None
    assert m["wording_complete"] is True
    assert m["wording_reviewed"] is False
    assert m["wording_missing"] == []
    assert m["yes_label"] == {"en": "Boston Celtics", "fr": "Boston Celtics", "rw": "Boston Celtics"}
    assert m["no_label"] == {"en": "Miami Heat", "fr": "Miami Heat", "rw": "Miami Heat"}
    assert m["yes_condition"] == {
        "en": "if Boston Celtics wins",
        "fr": "si Boston Celtics gagne",
        "rw": "niba Boston Celtics itsinze",
    }
    assert m["no_condition"] == {
        "en": "if Miami Heat wins",
        "fr": "si Miami Heat gagne",
        "rw": "niba Miami Heat itsinze",
    }


def test_draft_publish_wording_suggestion_bulk_publish_and_actionable_events(env):
    app, db_path = env
    admin = _register(app, "250780004001", "AdminPublishFlow")
    _make_admin(admin, db_path, "250780004001")
    now = time.time()

    # 1. Expired draft with missing wording & past expected_publication_at
    con = db.connect(db_path)
    with db.tx(con):
        expired_draft_id = con.execute(
            "INSERT INTO markets (category, title, title_en, title_rw, title_fr, "
            "rules, rules_en, rules_rw, rules_fr, source, closes_at, status, created, "
            "open_at, expected_publication_at, latest_determination_at) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                "Finance",
                "Will RSE raise more than RWF 50B?",
                "Will RSE raise more than RWF 50B?",
                "RSE izakusanya arenga miliyari 50 RWF?",
                "La RSE lèvera-t-elle plus de 50 Mds RWF ?",
                "Yes if RSE annual equity raised exceeds RWF 50B.",
                "Yes if RSE annual equity raised exceeds RWF 50B.",
                "Yego niba imari ikusanyijwe irenze miliyari 50 RWF.",
                "Oui si le montant levé dépasse 50 Mds RWF.",
                "RSE",
                now - 3600,
                "draft",
                now - 7200,
                0.0,
                now - 1800,
                now + 86400,
            ),
        ).lastrowid

        # 2. Draft missing FR/RW translations
        untranslated_draft_id = con.execute(
            "INSERT INTO markets (category, title, title_en, title_rw, title_fr, "
            "rules, rules_en, rules_rw, rules_fr, source, closes_at, status, created) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                "Economy",
                "Will policy rate remain unchanged?",
                "Will policy rate remain unchanged?",
                "",
                "",
                "Yes if BNR holds CBR.",
                "Yes if BNR holds CBR.",
                "",
                "",
                "BNR",
                now + 7200,
                "draft",
                now - 600,
            ),
        ).lastrowid

        # 3. Ready draft for bulk publish
        ready_draft_id = con.execute(
            "INSERT INTO markets (category, title, title_en, title_rw, title_fr, "
            "rules, rules_en, rules_rw, rules_fr, source, closes_at, status, created, "
            "yes_label_en, yes_label_fr, yes_label_rw, no_label_en, no_label_fr, no_label_rw, "
            "yes_condition_en, yes_condition_fr, yes_condition_rw, no_condition_en, no_condition_fr, no_condition_rw, "
            "wording_reviewed) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                "Economy",
                "Will inflation fall below 5%?",
                "Will inflation fall below 5%?",
                "Ibiciro bizajya munsi ya 5%?",
                "L'inflation passera-t-elle sous 5 % ?",
                "Yes if NISR CPI is below 5%.",
                "Yes if NISR CPI is below 5%.",
                "Yego niba CPI iri munsi ya 5%.",
                "Oui si l'IPC est inférieur à 5 %.",
                "NISR",
                now + 10800,
                "draft",
                now - 300,
                "Yes", "Oui", "Yego", "No", "Non", "Oya",
                "if CPI < 5%", "si IPC < 5 %", "niba CPI < 5%",
                "if CPI >= 5%", "si IPC >= 5 %", "niba CPI >= 5%",
                1,
            ),
        ).lastrowid

        # Seed finished vs upcoming games for actionable sort test
        con.execute(
            "INSERT INTO games (sport,league,provider_ref,status,status_text,start_time,home_team_name,away_team_name,last_updated,freshness,updated) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            ("basketball", "national-basketball-association", "fin-1", "finished", "Final", now - 86400, "Finished Home", "Finished Away", now, "fresh", now),
        )
        con.execute(
            "INSERT INTO games (sport,league,provider_ref,status,status_text,start_time,home_team_name,away_team_name,last_updated,freshness,updated) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            ("basketball", "national-basketball-association", "up-1", "upcoming", "Scheduled", now + 86400, "Upcoming Home", "Upcoming Away", now, "fresh", now),
        )
    con.close()

    # Catalog v2 exposes blockers, readiness flags, and status_counts
    cat = admin.get("/api/admin/v2/markets", params={"status": "draft", "limit": 50})
    assert cat.status_code == 200, cat.text
    cat_body = cat.json()
    assert cat_body["status_counts"]["draft"] >= 3
    by_id = {m["id"]: m for m in cat_body["items"]}
    assert by_id[expired_draft_id]["publish_ready"] is False
    assert set(by_id[expired_draft_id]["publish_blockers"]) >= {"closes_in_past", "wording_missing"}
    assert by_id[untranslated_draft_id]["translations_complete"] is False
    assert "translations_missing" in by_id[untranslated_draft_id]["publish_blockers"]
    assert by_id[ready_draft_id]["publish_ready"] is True
    assert by_id[ready_draft_id]["publish_blockers"] == []

    # Wording suggestion returns all 12 keys
    sug_res = admin.get(f"/api/admin/markets/{expired_draft_id}/wording-suggestion")
    assert sug_res.status_code == 200, sug_res.text
    suggestion = sug_res.json()["suggestion"]
    expected_keys = {
        "yes_label_en", "yes_label_fr", "yes_label_rw",
        "no_label_en", "no_label_fr", "no_label_rw",
        "yes_condition_en", "yes_condition_fr", "yes_condition_rw",
        "no_condition_en", "no_condition_fr", "no_condition_rw",
    }
    assert expected_keys <= set(suggestion.keys())
    assert all(str(suggestion[k]).strip() for k in expected_keys)

    # Publishing expired draft without fixing wording/close time fails clearly
    fail_pub = admin.post(f"/api/admin/markets/{expired_draft_id}/publish", json={"publish_mode": "open_now"})
    assert fail_pub.status_code == 400

    # Save suggested wording and publish with a new closes_at; stale past expected_publication_at must auto-roll forward
    assert admin.post(f"/api/admin/markets/{expired_draft_id}/wording", json=suggestion).status_code == 200
    sched_pub = admin.post(
        f"/api/admin/markets/{expired_draft_id}/publish",
        json={
            "publish_mode": "schedule",
            "opens_at": now + 300,
            "closes_at": now + 7200,
            "review_wording": True,
        },
    )
    assert sched_pub.status_code == 200, sched_pub.text
    assert sched_pub.json()["status"] == "scheduled"
    sched_mkt = admin.get(f"/api/markets/{expired_draft_id}").json()
    assert sched_mkt["expected_publication_at"] > now + 7200

    # Promote scheduled market directly to open_now
    now_pub = admin.post(
        f"/api/admin/markets/{expired_draft_id}/publish",
        json={"publish_mode": "open_now", "review_wording": True},
    )
    assert now_pub.status_code == 200, now_pub.text
    assert now_pub.json()["status"] == "open"
    open_mkt = admin.get(f"/api/markets/{expired_draft_id}").json()
    assert open_mkt["wording_reviewed"] is True

    # Bulk publish opens ready_draft_id and skips untranslated_draft_id with reason
    bulk = admin.post(
        "/api/admin/v2/markets/bulk-lifecycle",
        json={
            "market_ids": [ready_draft_id, untranslated_draft_id],
            "action": "publish",
            "reason": "Batch review complete",
        },
    )
    assert bulk.status_code == 200, bulk.text
    bulk_data = bulk.json()
    assert [row["market_id"] for row in bulk_data["processed"]] == [ready_draft_id]
    assert bulk_data["processed"][0]["to_status"] == "open"
    assert len(bulk_data["skipped"]) == 1
    assert bulk_data["skipped"][0]["market_id"] == untranslated_draft_id
    assert bulk_data["skipped"][0]["reason"]

    # Event Catalogue sort=actionable puts upcoming games before finished games
    ev_res = admin.get("/api/admin/v2/events", params={"sort": "actionable", "limit": 20})
    assert ev_res.status_code == 200, ev_res.text
    ev_items = ev_res.json()["items"]
    idx_upcoming = next(i for i, e in enumerate(ev_items) if "Upcoming Home" in e["title"])
    idx_finished = next(i for i, e in enumerate(ev_items) if "Finished Home" in e["title"])
    assert idx_upcoming < idx_finished


