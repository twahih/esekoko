import sqlite3
import time
import json
import asyncio
from contextlib import suppress

import pytest
from fastapi.testclient import TestClient

from app import db, engine, main, push, worker
from app.config import Settings


@pytest.fixture
def app(tmp_path):
    return main.create_app(Settings(
        db_path=str(tmp_path / "api.db"), mode="play", csrf_required=0))


def client(app, phone):
    c = TestClient(app)
    r = c.post("/api/register", json={"phone": phone, "name": "Test", "password": "password1", "adult": True})
    assert r.status_code == 200, r.text
    return c


def make_admin(app_client, tmp_path, phone):
    con = db.connect(str(tmp_path / "api.db"))
    secret = main.totp_secret()
    con.execute(
        "UPDATE users SET is_admin=1,totp_secret=?,totp_enabled=1 WHERE phone=?",
        (secret, phone))
    con.commit()
    con.close()
    login = app_client.post("/api/admin/login", json={
        "phone": phone, "password": "password1", "totp_code": main.totp_code(secret),
    })
    assert login.status_code == 200


def _open_exclusive_sports_event(admin_client, title="Test Premier League", count=3):
    ev_res = admin_client.post("/api/admin/events", json={
        "category": "Sports",
        "title": title,
        "title_rw": title,
        "title_en": title,
        "title_fr": title,
        "mutually_exclusive": True,
    })
    assert ev_res.status_code == 200, ev_res.text
    event = ev_res.json()
    market_ids = []
    closes_at = time.time() + 3600
    for idx in range(count):
        m_title = f"{title} Outcome {idx + 1}"
        m_rules = "YES if this outcome wins officially."
        m_res = admin_client.post("/api/admin/markets", json={
            "category": "Sports",
            "event_id": event["id"],
            "title": m_title,
            "title_rw": m_title,
            "title_fr": m_title,
            "rules": m_rules,
            "rules_rw": m_rules,
            "rules_fr": m_rules,
            "source": "FERWAFA / Official League",
            "closes_at": closes_at,
        })
        assert m_res.status_code == 200, m_res.text
        mid = m_res.json()["id"]
        w_res = admin_client.post(f"/api/admin/markets/{mid}/wording", json={
            "yes_label_en": f"Outcome {idx + 1}",
            "yes_label_fr": f"Issue {idx + 1}",
            "yes_label_rw": f"Igisubizo {idx + 1}",
            "no_label_en": f"Not Outcome {idx + 1}",
            "no_label_fr": f"Pas Issue {idx + 1}",
            "no_label_rw": f"Si Igisubizo {idx + 1}",
            "yes_condition_en": f"if Outcome {idx + 1} is the winner",
            "yes_condition_fr": f"si Issue {idx + 1} gagne",
            "yes_condition_rw": f"niba Igisubizo {idx + 1} gitsinze",
            "no_condition_en": f"if Outcome {idx + 1} does not win",
            "no_condition_fr": f"si Issue {idx + 1} ne gagne pas",
            "no_condition_rw": f"niba Igisubizo {idx + 1} kidatsinze",
        })
        assert w_res.status_code == 200, w_res.text
        sched = admin_client.post(f"/api/admin/markets/{mid}/schedule", json={
            "opens_at": time.time() + 60,
            "closes_at": closes_at,
        })
        assert sched.status_code == 200, sched.text
        opened = admin_client.post(f"/api/admin/markets/{mid}/open")
        assert opened.status_code == 200, opened.text
        market_ids.append(mid)
    return event, market_ids


def test_game_market_trading_requires_fresh_and_open_game_state(app, tmp_path):
    user = client(app, "0781234999")
    con = db.connect(str(tmp_path / "api.db"))
    market = con.execute(
        "SELECT id FROM markets WHERE status='open' ORDER BY id LIMIT 1").fetchone()
    now = time.time()
    game_id = con.execute(
        "INSERT INTO games "
        "(sport,league,provider_ref,status,status_text,home_score,away_score,"
        "start_time,home_team_name,away_team_name,last_updated,freshness,updated,live_minute) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        ("basketball", "national-basketball-association",
         "test-houston-oklahoma", "live", "3rd quarter",
         "74", "76", now - 60, "Houston Rockets", "Oklahoma City Thunder",
         now, "fresh", now, "04:52")).lastrowid
    con.execute(
        "INSERT INTO market_links "
        "(market_id,entity_type,entity_id,outcome,comparison,series_code) "
        "VALUES (?,?,?,?,?,?)",
        (market["id"], "game", game_id, "home", "==", None))
    con.commit()
    con.close()

    quote = user.post("/api/quote", json={
        "market_id": market["id"], "side": "yes", "amount": 100, "max_price": 60,
    })
    assert quote.status_code == 200
    order = user.post("/api/orders", json={
        "market_id": market["id"], "side": "yes", "price": 60, "qty": 1,
    })
    assert order.status_code == 200

    con = db.connect(str(tmp_path / "api.db"))
    con.execute("UPDATE games SET last_updated=? WHERE id=?", (now - 46, game_id))
    con.commit()
    con.close()
    stale = user.post("/api/quote", json={
        "market_id": market["id"], "side": "yes", "amount": 100, "max_price": 60,
    })
    assert stale.status_code == 403
    assert "stale" in stale.json()["detail"].lower()

    con = db.connect(str(tmp_path / "api.db"))
    con.execute(
        "UPDATE games SET last_updated=?,status_text='4th quarter',live_minute='02:00' "
        "WHERE id=?", (time.time(), game_id))
    con.commit()
    con.close()
    late = user.post("/api/quote", json={
        "market_id": market["id"], "side": "yes", "amount": 100, "max_price": 60,
    })
    assert late.status_code == 403

    con = db.connect(str(tmp_path / "api.db"))
    con.execute(
        "UPDATE games SET last_updated=?,status_text='Overtime',live_minute='04:00' "
        "WHERE id=?", (time.time(), game_id))
    con.commit()
    con.close()
    overtime = user.post("/api/quote", json={
        "market_id": market["id"], "side": "yes", "amount": 100, "max_price": 60,
    })
    assert overtime.status_code == 403


def test_upcoming_game_auto_publishes_at_50_and_admin_price_change_quotes_and_trades(app, tmp_path):
    admin = client(app, "250781234988")
    make_admin(admin, tmp_path, "250781234988")
    user = client(app, "250781234989")
    con = db.connect(str(tmp_path / "api.db"))
    con.execute("UPDATE meta SET value='1' WHERE key='liquidity_bot_enabled'")
    game_id = con.execute(
        "INSERT INTO games "
        "(sport,league,provider_ref,status,status_text,home_score,away_score,"
        "start_time,home_team_name,away_team_name,last_updated,freshness,updated,live_minute) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        ("basketball", "national-basketball-association", "test-game-market",
         "upcoming", "Scheduled", None, None,
         time.time() + 3600, "Houston Rockets", "Oklahoma City Thunder",
         time.time(), "fresh", time.time(), None)).lastrowid
    con.commit()
    with db.tx(con):
        app.state.ensure_game_market_draft(con, game_id)
    con.close()

    listed = admin.get("/api/admin/nba/markets")
    assert listed.status_code == 200
    item = next(row for row in listed.json() if row["game_id"] == game_id)
    assert item["market_status"] == "open"
    assert item["fair_price"] == 50
    assert item["home_team_name"] == "Houston Rockets"
    assert item["away_team_name"] == "Oklahoma City Thunder"
    assert item["start_time"]

    updated = admin.post("/api/admin/nba/markets/publish", json={
        "game_ids": [game_id],
        "fair_price": 60,
        "spread": 10,
        "size": 2,
        "inventory_cap": 2,
        "max_loss": 200,
    })
    assert updated.status_code == 200, updated.text
    market_id = updated.json()["updated"][0]["market_id"]

    game = next(
        row for row in admin.get("/api/nba/games").json()["games"]
        if row["id"] == game_id
    )
    assert game["market"]["id"] == market_id
    assert game["market"]["ask_yes"] == 63
    assert game["market"]["ask_no"] == 43
    bought = user.post("/api/quick-bets", json={
        "market_id": market_id, "side": "yes", "amount": 500, "max_price": 65,
    })
    assert bought.status_code == 200, bought.text
    assert bought.json()["filled"] > 0
    portfolio = user.get("/api/portfolio")
    assert portfolio.status_code == 200
    position = next(item for item in portfolio.json()["positions"]
                    if item["id"] == market_id)
    assert position["yes"] == bought.json()["filled"]
    assert any(entry["kind"] == "trade" for entry in portfolio.json()["history"])


def test_started_game_is_never_auto_published_and_admin_gets_block_reason(app, tmp_path):
    admin = client(app, "250781234988")
    make_admin(admin, tmp_path, "250781234988")
    con = db.connect(str(tmp_path / "api.db"))
    game_id = con.execute(
        "INSERT INTO games "
        "(sport,league,provider_ref,status,status_text,home_score,away_score,"
        "start_time,home_team_name,away_team_name,last_updated,freshness,updated,live_minute) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        ("basketball", "national-basketball-association", "started-test",
         "live", "4th quarter", "40", "42",
         time.time() - 300, "Houston Rockets", "Oklahoma City Thunder",
         time.time(), "fresh", time.time(), None)).lastrowid
    con.commit()
    with db.tx(con):
        app.state.ensure_game_market_draft(con, game_id)
    con.close()

    listed = admin.get("/api/admin/nba/markets")
    item = next(row for row in listed.json() if row["game_id"] == game_id)
    assert item["market_status"] == "draft"
    assert "Q4 clock is unavailable" in item["publish_reason"]
    rejected = admin.post("/api/admin/nba/markets/publish", json={
        "game_ids": [game_id], "fair_price": 50, "spread": 10,
        "size": 2, "inventory_cap": 2, "max_loss": 200,
    })
    assert rejected.status_code == 409
    assert "q4" in rejected.json()["detail"].lower()


def test_admin_nba_list_localizes_from_authoritative_provider_teams(app, tmp_path):
    admin = client(app, "250781234988")
    make_admin(admin, tmp_path, "250781234988")
    con = db.connect(str(tmp_path / "api.db"))
    start = time.time() + 3600
    market_id = con.execute(
        "INSERT INTO markets "
        "(category,title,rules,source,closes_at,status,created) "
        "VALUES ('Sports','Will Home team beat Away team?','Generic rules','SportScore',?,'open',?)",
        (start + 5 * 3600, time.time())).lastrowid
    game_id = con.execute(
        "INSERT INTO games "
        "(sport,league,provider_ref,status,status_text,start_time,home_team_name,away_team_name,"
        "last_updated,freshness,updated) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
        ("basketball", "national-basketball-association",
         "/basketball/match/memphis-grizzlies-vs-los-angeles-lakers/",
         "upcoming", "Scheduled", start, "Los Angeles Lakers", "Memphis Grizzlies",
         time.time(), "fresh", time.time())
    ).lastrowid
    con.execute(
        "INSERT INTO market_links (market_id,entity_type,entity_id,outcome) "
        "VALUES (?,'game',?,'home')", (market_id, game_id))
    con.commit()
    with db.tx(con):
        app.state.ensure_game_market_draft(con, game_id)
    con.close()

    item = next(row for row in admin.get("/api/admin/nba/markets").json()
                if row["game_id"] == game_id)
    con = db.connect(str(tmp_path / "api.db"))
    market = con.execute(
        "SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
    rw_review = con.execute(
        "SELECT reviewed FROM translation_reviews "
        "WHERE locale='rw' AND content_key=?", (f"market.{market_id}.rules",)
    ).fetchone()
    con.close()
    assert item["home_team_name"] == "Los Angeles Lakers"
    assert item["away_team_name"] == "Memphis Grizzlies"
    assert item["market_status"] == "open"
    assert market["title"] == (
        "Who will win the NBA game: Memphis Grizzlies vs Los Angeles Lakers?")
    assert "including overtime" in market["rules_en"]
    assert "NBA.com" in market["rules_fr"]
    assert "masaha 48" in market["rules_rw"].lower()
    assert rw_review["reviewed"] == 0


def test_admin_nba_list_does_not_guess_team_sides_from_provider_slug(app, tmp_path):
    admin = client(app, "250781234988")
    make_admin(admin, tmp_path, "250781234988")
    con = db.connect(str(tmp_path / "api.db"))
    game_id = con.execute(
        "INSERT INTO games "
        "(sport,league,provider_ref,status,status_text,start_time,last_updated,freshness,updated) "
        "VALUES (?,?,?,?,?,?,?,?,?)",
        ("basketball", "national-basketball-association",
         "/basketball/match/new-orleans-pelicans-vs-toronto-raptors/",
         "upcoming", "Scheduled", time.time() + 3600, time.time(), "fresh", time.time())
    ).lastrowid
    con.commit()
    con.close()

    item = next(row for row in admin.get("/api/admin/nba/markets").json()
                if row["game_id"] == game_id)
    assert item["home_team_name"] is None
    assert item["away_team_name"] is None
    assert item["market_id"] is None
    assert "Team names are not available" in item["publish_reason"]


def test_synthetic_nba_fixture_settlement_and_void_are_approved_by_two_admins(tmp_path):
    path = str(tmp_path / "nba_settlement.db")
    app = main.create_app(Settings(
        db_path=path, mode="play", dispute_window_seconds=1, csrf_required=0))
    with TestClient(app):
        proposer = client(app, "250781234981")
        approver = client(app, "250781234982")
        home_holder = client(app, "250781234983")
        away_holder = client(app, "250781234984")

        def promote_to_admin(admin_client, phone):
            con = db.connect(path)
            secret = main.totp_secret()
            con.execute(
                "UPDATE users SET is_admin=1,totp_secret=?,totp_enabled=1 WHERE phone=?",
                (secret, phone))
            con.commit()
            con.close()
            login = admin_client.post("/api/admin/login", json={
                "phone": phone, "password": "password1",
                "totp_code": main.totp_code(secret),
            })
            assert login.status_code == 200

        promote_to_admin(proposer, "250781234981")
        promote_to_admin(approver, "250781234982")
        now = time.time()

        def game_market(provider_ref, home, away):
            con = db.connect(path)
            with db.tx(con):
                market_id = con.execute(
                    "INSERT INTO markets "
                    "(category,title,rules,source,closes_at,status,created) "
                    "VALUES ('Sports','SYNTHETIC_NBA_GAME_FIXTURE: NBA winner',"
                    "'Home team wins; Away team wins; otherwise Void',"
                    "'SYNTHETIC_NBA_GAME_FIXTURE',?,'open',?)",
                    (now + 10_000, now)).lastrowid
                game_id = con.execute(
                    "INSERT INTO games "
                    "(sport,league,provider_ref,status,status_text,home_score,away_score,"
                    "start_time,home_team_name,away_team_name,last_updated,freshness,updated) "
                    "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
                    ("basketball", "national-basketball-association", provider_ref,
                     "upcoming", "Scheduled", None, None, now + 3600, home, away,
                     now, "fresh", now)).lastrowid
                con.execute(
                    "INSERT INTO market_links (market_id,entity_type,entity_id,outcome) "
                    "VALUES (?,'game',?,'home')", (market_id, game_id))
            con.close()
            return market_id, game_id

        def settle(market_id, game_id, outcome, observed_value, source_url):
            assert proposer.post(f"/api/admin/markets/{market_id}/close").status_code == 200
            con = db.connect(path)
            with db.tx(con):
                if outcome == "void":
                    con.execute(
                        "UPDATE games SET status='cancelled',status_text='Cancelled' WHERE id=?",
                        (game_id,))
                else:
                    con.execute(
                        "UPDATE games SET status='finished',status_text='Final',"
                        "home_score='102',away_score='119',freshness='final' WHERE id=?",
                        (game_id,))
            con.close()
            proposed = proposer.post(
                f"/api/admin/markets/{market_id}/determine",
                json={
                    "outcome": outcome,
                    "observed_value": observed_value,
                    "source_url": source_url,
                    "evidence_copy": (
                        "Fictional test evidence only; not a real NBA result."
                    ),
                })
            assert proposed.status_code == 200, proposed.text
            approved = approver.post(
                f"/api/admin/markets/{market_id}/determinations/"
                f"{proposed.json()['id']}/approve")
            assert approved.status_code == 200, approved.text
            deadline = time.time() + 5
            while time.time() < deadline:
                con = db.connect(path)
                status = con.execute(
                    "SELECT status FROM markets WHERE id=?", (market_id,)
                ).fetchone()["status"]
                con.close()
                if status in ("settled", "voided"):
                    break
                time.sleep(0.1)
            assert status == ("voided" if outcome == "void" else "settled")
            duplicate = approver.post(
                f"/api/admin/markets/{market_id}/determinations/"
                f"{proposed.json()['id']}/approve")
            assert duplicate.status_code == 409

        source = "https://www.nba.com/game/synthetic-nba-game-fixture"
        win_market, win_game = game_market(
            "synthetic-houston-vs-oklahoma-city",
            "Houston Rockets", "Oklahoma City Thunder")
        assert home_holder.post("/api/orders", json={
            "market_id": win_market, "side": "yes", "price": 50, "qty": 5,
        }).status_code == 200
        assert away_holder.post("/api/orders", json={
            "market_id": win_market, "side": "no", "price": 50, "qty": 5,
        }).status_code == 200
        settle(win_market, win_game, "no", "Home: 102; Away: 119", source)

        void_market, void_game = game_market(
            "synthetic-toronto-vs-los-angeles",
            "Toronto Raptors", "Los Angeles Lakers")
        assert home_holder.post("/api/orders", json={
            "market_id": void_market, "side": "yes", "price": 50, "qty": 2,
        }).status_code == 200
        assert away_holder.post("/api/orders", json={
            "market_id": void_market, "side": "no", "price": 50, "qty": 2,
        }).status_code == 200
        settle(void_market, void_game, "void", "Game cancelled", "https://www.nba.com/")

        con = db.connect(path)
        fees = con.execute(
            "SELECT COALESCE(SUM(amount),0) FROM ledger WHERE account='fees'"
        ).fetchone()[0]
        total_ledger = con.execute(
            "SELECT COALESCE(SUM(amount),0) FROM ledger"
        ).fetchone()[0]
        user_balances_match_ledger = con.execute(
            "SELECT COUNT(*) FROM users u WHERE u.balance != "
            "(SELECT COALESCE(SUM(l.amount),0) FROM ledger l "
            "WHERE l.user_id=u.id AND l.account='user')"
        ).fetchone()[0]
        winning_balance = con.execute(
            "SELECT balance FROM users WHERE phone='250781234984'"
        ).fetchone()[0]
        remaining_positions = con.execute(
            "SELECT COUNT(*) FROM positions WHERE market_id IN (?,?) AND (yes>0 OR no>0)",
            (win_market, void_market)).fetchone()[0]
        con.close()
        assert fees == 14
        assert total_ledger == 0
        assert user_balances_match_ledger == 0
        assert winning_balance == 50_243
        assert remaining_positions == 0


def test_live_game_uses_lower_server_enforced_position_limit(app, tmp_path):
    user = client(app, "250781234955")
    con = db.connect(str(tmp_path / "api.db"))
    market_id = con.execute(
        "SELECT id FROM markets WHERE status='open' ORDER BY id LIMIT 1").fetchone()["id"]
    game_id = con.execute(
        "INSERT INTO games "
        "(sport,league,provider_ref,status,status_text,home_score,away_score,"
        "start_time,home_team_name,away_team_name,last_updated,freshness,updated,live_minute) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        ("basketball", "national-basketball-association", "test-live-cap",
         "live", "3rd quarter", "80", "82", time.time() - 300,
         "Houston Rockets", "Oklahoma City Thunder", time.time(), "fresh",
         time.time(), "04:00")).lastrowid
    con.execute(
        "INSERT INTO market_links (market_id,entity_type,entity_id,outcome) "
        "VALUES (?,'game',?,'home')", (market_id, game_id))
    con.execute(
        "UPDATE meta SET value='1' WHERE key='nba_live_position_limit'")
    con.commit()
    con.close()

    limited = user.post("/api/orders", json={
        "market_id": market_id, "side": "yes", "price": 60, "qty": 2,
    })
    assert limited.status_code == 403
    assert "live-game position limit" in limited.json()["detail"].lower()


def test_bulk_determination_approval_keeps_two_admin_rule(app, tmp_path):
    first = client(app, "250781234977")
    second = client(app, "250781234976")
    make_admin(first, tmp_path, "250781234977")
    make_admin(second, tmp_path, "250781234976")
    con = db.connect(str(tmp_path / "api.db"))
    proposer_id = con.execute(
        "SELECT id FROM users WHERE phone=?", ("250781234977",)).fetchone()["id"]
    market_id = con.execute(
        "SELECT id FROM markets WHERE status='open' ORDER BY id LIMIT 1").fetchone()["id"]
    con.execute("UPDATE markets SET status='closed' WHERE id=?", (market_id,))
    determination_id = con.execute(
        "INSERT INTO determinations "
        "(market_id,outcome,observed_value,source_url,evidence_copy,proposer_id,status,proposed_at) "
        "VALUES (?,'yes','final result','https://example.org/result','saved result',?,'proposed',?)",
        (market_id, proposer_id, time.time())).lastrowid
    con.commit()
    con.close()

    self_approval = first.post("/api/admin/determinations/approve-bulk", json={
        "items": [{"market_id": market_id, "determination_id": determination_id}],
    })
    assert self_approval.status_code == 403
    approval = second.post("/api/admin/determinations/approve-bulk", json={
        "items": [{"market_id": market_id, "determination_id": determination_id}],
    })
    assert approval.status_code == 200, approval.text
    con = db.connect(str(tmp_path / "api.db"))
    determination = con.execute(
        "SELECT approver_id,status FROM determinations WHERE id=?",
        (determination_id,)).fetchone()
    con.close()
    assert determination["status"] == "approved"
    assert determination["approver_id"] != proposer_id


def test_api_errors_include_stable_codes(app):
    anonymous = TestClient(app)
    assert anonymous.get("/api/me").json()["code"] == "auth_required"
    assert anonymous.get("/api/markets/999999").status_code == 401
    assert anonymous.get("/api/markets/999999").json()["code"] == "auth_required"
    authed = client(app, "0781111199")
    assert authed.get("/api/markets/999999").status_code == 404
    assert authed.get("/api/markets/999999").json()["code"] == "not_found"
    invalid = anonymous.post("/api/register", json={"phone": "bad"})
    assert invalid.status_code == 422
    assert invalid.json()["code"] == "invalid_request"


def test_react_client_is_served_at_root_and_legacy_is_removed(app, tmp_path, monkeypatch):
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<main>Esekoko React</main>", encoding="utf-8")
    (dist / "assets" / "client.js").write_text("export const app = true;", encoding="utf-8")
    monkeypatch.setattr(main, "FRONTEND_DIST", dist)
    browser = TestClient(app)

    assert "Esekoko React" in browser.get("/").text
    assert "Esekoko React" in browser.get("/events/42").text
    assert browser.get("/assets/client.js").text == "export const app = true;"
    assert browser.get("/legacy").status_code == 404
    assert browser.get("/legacy/#/account").status_code == 404
    assert browser.get("/static/app.js").status_code == 404
    missing_api = browser.get("/api/missing")
    assert missing_api.status_code == 404
    assert missing_api.json()["code"] == "not_found"


def test_seed_content_is_available_in_all_locales(app):
    user = client(app, "0781111111")
    events = user.get("/api/events").json()
    league = next(event for event in events if "Premier League" in event["title"])
    cpi_event = next(event for event in events if "Urban CPI" in event["title"])
    market = cpi_event["markets"][0]
    detail = user.get(f"/api/markets/{market['id']}").json()
    assert all(league[f"title_{locale}"] for locale in ("rw", "en", "fr"))
    assert all(cpi_event[f"title_{locale}"] for locale in ("rw", "en", "fr"))
    assert all(market[f"title_{locale}"] for locale in ("rw", "en", "fr"))
    assert all(detail[f"rules_{locale}"] for locale in ("rw", "en", "fr"))


def test_full_journey(app, tmp_path):
    a, b, boss, resolver, spectator = (
        client(app, "0781111111"), client(app, "0782222222"),
        client(app, "0783333333"), client(app, "0784444444"),
        client(app, "0785555555"))
    make_admin(boss, tmp_path, "250783333333")
    make_admin(resolver, tmp_path, "250784444444")
    event, market_ids = _open_exclusive_sports_event(boss)
    m = market_ids[0]
    assert a.post("/api/orders", json={"market_id": m, "side": "yes", "price": 60, "qty": 10}).status_code == 200
    assert b.get(f"/api/markets/{m}").json()["ask_no"] == 40
    assert b.post("/api/orders", json={"market_id": m, "side": "no", "price": 40, "qty": 10}).json()["filled"] == 10
    assert boss.post("/api/orders", json={"market_id": m, "side": "no", "price": 40, "qty": 1}).status_code == 403
    assert boss.post(f"/api/admin/markets/{m}/close").status_code == 200
    proposal = {"outcome": "yes", "observed_value": "Published result",
                "source_url": "https://example.org/result",
                "evidence_copy": "Saved official result evidence from the source"}
    assert a.post(f"/api/admin/markets/{m}/determine", json=proposal).status_code == 403
    proposed = boss.post(f"/api/admin/markets/{m}/determine", json=proposal)
    assert proposed.status_code == 200, proposed.text
    determination_id = proposed.json()["id"]
    assert boss.post(
        f"/api/admin/markets/{m}/determinations/{determination_id}/approve").status_code == 403
    approved = resolver.post(
        f"/api/admin/markets/{m}/determinations/{determination_id}/approve")
    assert approved.status_code == 200, approved.text
    fixed_deadline = approved.json()["dispute_until"]
    dispute = a.post(f"/api/markets/{m}/disputes",
                     json={"reason": "The source appears to show a different value"})
    assert dispute.status_code == 200
    second_dispute = b.post(f"/api/markets/{m}/disputes",
                            json={"reason": "I found a contradictory official release"})
    assert second_dispute.status_code == 200
    assert a.post(f"/api/markets/{m}/disputes",
                  json={"reason": "The same user cannot dispute twice"}).status_code == 409
    assert spectator.post(f"/api/markets/{m}/disputes",
                          json={"reason": "The source appears to show a different value"}).status_code == 403
    assert TestClient(app).get(f"/api/markets/{m}").status_code == 401
    public_details = spectator.get(f"/api/markets/{m}").json()
    assert public_details["disputes"] == []
    assert "details" not in public_details["audit"][0]
    assert boss.post(f"/api/admin/markets/{m}/disputes/1", json={
        "action": "dismiss", "reason": "The cited source confirms the proposed value",
    }).status_code == 200
    assert a.get(f"/api/markets/{m}").json()["status"] == "disputed"
    assert boss.post(f"/api/admin/markets/{m}/disputes/2", json={
        "action": "dismiss", "reason": "The cited source confirms the proposed value",
    }).status_code == 200
    assert a.get(f"/api/markets/{m}").json()["status"] == "determined"
    assert a.post(f"/api/markets/{m}/disputes", json={
        "reason": "A second dispute cannot reset or extend the window",
    }).status_code == 409
    con = db.connect(str(tmp_path / "api.db"))
    assert con.execute(
        "SELECT dispute_until FROM determinations WHERE id=?", (determination_id,)
    ).fetchone()[0] == fixed_deadline
    with db.tx(con):
        con.execute("UPDATE determinations SET dispute_until=? WHERE id=?",
                    (0, determination_id))
    con.close()
    worker.WorkerRuntime(Settings(db_path=str(tmp_path / "api.db"), mode="play", csrf_required=0)).run_lifecycle_step()
    assert a.get(f"/api/markets/{m}").json()["status"] == "settled"
    assert a.get("/api/me").json()["balance"] == 50_390
    assert a.get("/api/me").json()["balance"] == 50_390
    portfolio = a.get("/api/portfolio").json()
    assert portfolio["settled"][0]["profit_loss"] == 390
    assert portfolio["settled"][0]["determination"]["observed_value"] == "Published result"
    assert any(item["type"] == "settled" for item in a.get("/api/notifications").json())
    final_markets = a.get("/api/events").json()
    league = next(e for e in final_markets if e["id"] == event["id"])
    assert [(market["status"], market["outcome"]) for market in league["markets"]] == [
        ("settled", "yes"), ("settled", "no"), ("settled", "no"),
    ]


def test_dispute_is_once_per_market_across_determinations(app, tmp_path):
    a, b, boss, resolver = (
        client(app, "0781111111"), client(app, "0782222222"),
        client(app, "0783333333"), client(app, "0784444444"))
    make_admin(boss, tmp_path, "250783333333")
    make_admin(resolver, tmp_path, "250784444444")
    market = next(m["id"] for m in a.get("/api/markets").json() if "NISR" not in m["source"] and "Rwanda Premier League" not in m["source"])
    assert a.post("/api/orders", json={
        "market_id": market, "side": "yes", "price": 60, "qty": 1,
    }).status_code == 200
    assert b.post("/api/orders", json={
        "market_id": market, "side": "no", "price": 40, "qty": 1,
    }).status_code == 200
    assert boss.post(f"/api/admin/markets/{market}/close").status_code == 200
    proposal = {
        "outcome": "yes", "observed_value": "First official result",
        "source_url": "https://example.org/result",
        "evidence_copy": "Saved copy of the first official result",
    }
    first = boss.post(f"/api/admin/markets/{market}/determine", json=proposal).json()
    assert resolver.post(
        f"/api/admin/markets/{market}/determinations/{first['id']}/approve").status_code == 200
    dispute = a.post(f"/api/markets/{market}/disputes", json={
        "reason": "The result is not consistent with the saved source",
    })
    assert dispute.status_code == 200
    assert boss.post(f"/api/admin/markets/{market}/disputes/{dispute.json()['id']}", json={
        "action": "uphold", "reason": "The first determination needs correction",
    }).status_code == 200

    second = boss.post(f"/api/admin/markets/{market}/determine", json={
        **proposal, "observed_value": "Corrected official result",
    })
    assert second.status_code == 200, second.text
    assert resolver.post(
        f"/api/admin/markets/{market}/determinations/{second.json()['id']}/approve"
    ).status_code == 200
    repeated = a.post(f"/api/markets/{market}/disputes", json={
        "reason": "The same user cannot dispute this market again",
    })
    assert repeated.status_code == 409


def test_money_and_limits(app):
    a = client(app, "0781111111")
    assert a.post("/api/deposit", json={"amount": 60_000}).json()["status"] == "success"
    assert a.post("/api/deposit", json={"amount": 60_000}).status_code == 400   # daily limit
    assert a.post("/api/withdraw", json={"amount": 999_999}).status_code == 400
    assert a.post("/api/withdraw", json={"amount": 10_000}).json()["status"] == "success"
    assert a.get("/api/me").json()["balance"] == 100_000
    assert a.post("/api/limits/deposit", json={"amount": 500_000}).status_code == 400
    a.post("/api/limits/exclude", json={"days": 7})
    assert a.post("/api/deposit", json={"amount": 100}).status_code == 403
    assert a.post("/api/withdraw", json={"amount": 100}).status_code == 200      # can still take money out


def test_failed_withdrawal_is_refunded_once(tmp_path, monkeypatch):
    class Flaky:
        state = "pending"

        def start(self, *a, rail=None, account_hint=""):
            raise TimeoutError

        def status(self, *a, rail=None):
            return self.state

    provider = Flaky()
    monkeypatch.setattr(main.payments, "provider", lambda s: provider)
    a = client(main.create_app(Settings(
        db_path=str(tmp_path / "p.db"), mode="play", csrf_required=0)), "0781111111")
    pid = a.post("/api/withdraw", json={"amount": 5_000}).json()["id"]
    assert a.get("/api/me").json()["balance"] == 45_000     # held while unknown
    provider.state = "failed"
    for _ in range(2):
        assert a.post(f"/api/payments/{pid}/refresh").json()["status"] == "failed"
    assert a.get("/api/me").json()["balance"] == 50_000


def test_identity(app, tmp_path):
    a, b = client(app, "0781111111"), client(app, "0782222222")
    good = {"national_id": "1199580012345678", "birth_date": "1995-04-02"}
    assert a.post("/api/kyc", json={**good, "birth_date": "1996-04-02"}).status_code == 400
    assert a.post("/api/kyc", json={"national_id": "1201580012345678", "birth_date": "2015-01-01"}).status_code == 400
    assert a.post("/api/kyc", json=good).json()["status"] == "pending"
    assert b.post("/api/kyc", json=good).status_code == 400                      # one account per ID

    admin = client(app, "250783333333")
    make_admin(admin, tmp_path, "250783333333")
    user_id = a.get("/api/me").json()["id"]
    assert admin.post(f"/api/admin/kyc/{user_id}/approve").status_code == 200
    assert a.get("/api/me").json()["kyc_status"] == "verified"


def test_postgres_request_backend_fails_fast(tmp_path):
    with pytest.raises(RuntimeError, match="DB_BACKEND=postgres requires DATABASE_URL or PG_HOST"):
        main.create_app(Settings(
            db_path=str(tmp_path / "postgres.db"),
            mode="play",
            db_backend="postgres",
            csrf_required=0,
        ))


def test_auth(app):
    c = TestClient(app)
    assert c.get("/api/me").status_code == 401
    client(app, "0781111111")
    for _ in range(8):
        assert c.post("/api/login", json={"phone": "0781111111", "password": "wrong"}).status_code == 401
    assert c.post("/api/login", json={"phone": "0781111111", "password": "password1"}).status_code == 429


def test_real_mode_refuses_to_start_unconfigured(tmp_path):
    with pytest.raises(RuntimeError, match="Real-money mode refused"):
        main.create_app(Settings(db_path=str(tmp_path / "r.db"), mode="real"))


def test_brand_config_and_assets_are_served_from_brand_source(app):
    c = TestClient(app)
    config = c.get("/api/config").json()
    assert config["brand"]["name"] == "Esekoko"
    assert config["brand"]["default_locale"] == "rw"
    assert c.get(config["brand"]["logo"]["light"]).status_code == 200


def test_play_database_cannot_become_real(tmp_path):
    db.init(str(tmp_path / "x.db"), "play")
    with pytest.raises(RuntimeError):
        db.init(str(tmp_path / "x.db"), "real")


def test_admin_cannot_settle_a_market_they_hold(app, tmp_path):
    a, b, boss = (client(app, "0781111111"), client(app, "0782222222"),
                  client(app, "0783333333"))
    m = next(x["id"] for x in a.get("/api/markets").json() if "NISR" not in x["source"] and "Rwanda Premier League" not in x["source"])
    a.post("/api/orders", json={"market_id": m, "side": "yes", "price": 50, "qty": 1})
    b.post("/api/orders", json={"market_id": m, "side": "no", "price": 50, "qty": 1})
    make_admin(a, tmp_path, "250781111111")
    make_admin(boss, tmp_path, "250783333333")
    assert boss.post(f"/api/admin/markets/{m}/close").status_code == 200
    r = a.post(f"/api/admin/markets/{m}/determine", json={
        "outcome": "yes", "observed_value": "official figure",
        "source_url": "https://example.org/result",
        "evidence_copy": "Official figure saved for review",
    })
    assert r.status_code == 403


def test_quote_quick_bet_and_cashout(app, tmp_path):
    a, b = client(app, "0781111111"), client(app, "0782222222")
    market = a.get("/api/markets").json()[0]["id"]
    con = db.connect(str(tmp_path / "api.db"))
    with db.tx(con):
        con.execute("UPDATE markets SET closes_at=? WHERE id=?", (time.time() + 3600, market))
    con.close()
    assert b.post("/api/orders", json={
        "market_id": market, "side": "no", "price": 40, "qty": 10
    }).status_code == 200

    quote = a.post("/api/quote", json={
        "market_id": market, "side": "yes", "amount": 500, "max_price": 60
    }).json()
    assert (quote["contracts"], quote["average_price"], quote["fee"]) == (8, 60, 8)
    assert (quote["payout"], quote["profit"], quote["max_cost"]) == (800, 312, 488)

    result = a.post("/api/quick-bets", json={
        "market_id": market, "side": "yes", "amount": 500, "max_price": 60
    }).json()
    assert result["contracts"] == 8
    assert result["resting"] == 0
    assert result["cost"] == 488
    assert a.get("/api/me").json()["orders"] == []

    assert b.post("/api/orders", json={
        "market_id": market, "side": "yes", "price": 40, "qty": 8
    }).status_code == 200
    portfolio = a.get("/api/portfolio").json()
    assert portfolio["positions"][0]["cashout"]["receive"] == 312
    notices = a.get("/api/notifications").json()
    assert {notice["type"] for notice in notices} >= {"filled", "closing_soon"}
    quote = a.post("/api/quote/cashout", json={
        "market_id": market, "side": "yes", "qty": 8
    }).json()
    assert (quote["contracts"], quote["receive"]) == (8, 312)
    result = a.post("/api/positions/cashout", json={
        "market_id": market, "side": "yes", "qty": 8
    }).json()
    assert (result["contracts"], result["receive"], result["unfilled"]) == (8, 312, 0)
    assert a.get("/api/me").json()["balance"] == 49_824
    final_portfolio = a.get("/api/portfolio").json()
    assert final_portfolio["positions"] == []
    assert final_portfolio["value"] == final_portfolio["balance"] == 49_824
    assert final_portfolio["profit_loss"] == -176

    con = db.connect(str(tmp_path / "api.db"))
    assert con.execute("SELECT SUM(amount) FROM ledger").fetchone()[0] == 0
    yes, no = con.execute("SELECT SUM(yes), SUM(no) FROM positions").fetchone()
    assert (yes, no) == (0, 0)
    con.close()


def test_market_stream_sends_a_live_snapshot(app):
    reg = TestClient(app).post(
        "/api/register",
        json={"phone": "0781111188", "name": "Streamer", "password": "password1", "adult": True},
    )
    assert reg.status_code == 200, reg.text
    token = reg.json()["session_token"]

    async def exercise_stream(headers):
        sent = []
        first_body = asyncio.Event()

        disconnected = asyncio.Event()
        sent_req = False

        async def receive():
            nonlocal sent_req
            if not sent_req:
                sent_req = True
                return {"type": "http.request", "body": b"", "more_body": False}
            await disconnected.wait()
            return {"type": "http.disconnect"}

        async def send(message):
            sent.append(message)
            if message["type"] in ("http.response.start", "http.response.body"):
                if message["type"] == "http.response.start" and message.get("status") != 200:
                    first_body.set()
                elif message["type"] == "http.response.body" and message.get("body"):
                    first_body.set()

        scope = {
            "type": "http",
            "asgi": {"version": "3.0", "spec_version": "2.3"},
            "http_version": "1.1",
            "method": "GET",
            "scheme": "http",
            "path": "/api/markets/stream",
            "raw_path": b"/api/markets/stream",
            "query_string": b"",
            "root_path": "",
            "headers": headers,
            "client": ("127.0.0.1", 12345),
            "server": ("testserver", 80),
        }
        task = asyncio.create_task(app(scope, receive, send))
        await asyncio.wait_for(first_body.wait(), timeout=5)
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task
        return sent

    unauthed_sent = asyncio.run(exercise_stream([]))
    unauthed_start = next(m for m in unauthed_sent if m["type"] == "http.response.start")
    assert unauthed_start["status"] == 401

    sent = asyncio.run(exercise_stream([(b"authorization", f"Bearer {token}".encode())]))
    start = next(message for message in sent if message["type"] == "http.response.start")
    assert start["status"] == 200
    headers = {key.decode(): value.decode() for key, value in start["headers"]}
    assert headers["content-type"].startswith("text/event-stream")
    body = b"".join(
        message.get("body", b"")
        for message in sent
        if message["type"] == "http.response.body"
    ).decode()
    lines = body.splitlines()
    assert "event: markets" in lines
    payload = next(line for line in lines if line.startswith("data: "))
    assert json.loads(payload.removeprefix("data: "))


def test_grouped_events_and_play_only_liquidity_bot(app, tmp_path):
    user, boss = client(app, "0781111111"), client(app, "0783333333")
    make_admin(boss, tmp_path, "250783333333")
    events = user.get("/api/events").json()
    cpi_event = next(event for event in events if "Urban CPI" in event["title"])
    assert len(cpi_event["markets"]) == 3
    assert cpi_event["mutually_exclusive"] is True
    market = user.get("/api/markets").json()[0]["id"]

    configured = boss.post("/api/admin/liquidity/markets", json={
        "market_id": market, "fair_price": 50, "spread": 10,
        "size": 5, "inventory_cap": 20, "max_loss": 1_000,
    })
    assert configured.status_code == 200, configured.text
    assert boss.post("/api/admin/liquidity/kill", json={"enabled": True}).json()["enabled"]
    quote = user.post("/api/quote", json={
        "market_id": market, "side": "yes", "amount": 1_000, "max_price": 60
    }).json()
    assert quote["contracts"] == 5
    result = user.post("/api/quick-bets", json={
        "market_id": market, "side": "yes", "amount": 1_000, "max_price": 60
    }).json()
    assert result["contracts"] == 5
    status = boss.get("/api/admin/liquidity").json()
    assert status["enabled"] is True
    assert status["markets"][0]["loss_used"] > 0
    assert 0 < status["markets"][0]["remaining_headroom"] < 1_000
    assert boss.post("/api/admin/liquidity/kill", json={"enabled": False}).json()["enabled"] is False
    assert boss.get("/api/admin/liquidity").json()["markets"][0]["loss_used"] > 0


def test_settled_event_rejects_new_markets(app, tmp_path):
    user, boss = client(app, "0781111111"), client(app, "0783333333")
    make_admin(boss, tmp_path, "250783333333")
    event, market_ids = _open_exclusive_sports_event(boss, title="Settled Event Check", count=2)
    market_id = market_ids[0]
    con = db.connect(str(tmp_path / "api.db"))
    with db.tx(con):
        engine.resolve(con, market_id, "yes", "Official final standings")
    con.close()
    created = boss.post("/api/admin/markets", json={
        "category": "Sports", "event_id": event["id"],
        "title": "A late-added outcome in the same event",
        "rules": "This should not be allowed after one outcome settles.",
        "source": "Official league", "closes_at": 9_999_999_999,
    })
    assert created.status_code == 400


@pytest.mark.parametrize("close_position", [False, True])
def test_admin_cannot_settle_exclusive_event_after_sibling_trade(app, tmp_path, close_position):
    trader, counterparty, resolver = (
        client(app, "0781111111"), client(app, "0782222222"),
        client(app, "0784444444"))
    make_admin(resolver, tmp_path, "250784444444")
    _, market_ids = _open_exclusive_sports_event(resolver, title="Exclusive Conflict Check", count=2)
    sibling, target = market_ids[:2]

    assert counterparty.post("/api/orders", json={
        "market_id": sibling, "side": "yes", "price": 50, "qty": 2,
    }).status_code == 200
    assert trader.post("/api/orders", json={
        "market_id": sibling, "side": "no", "price": 50, "qty": 2,
    }).json()["filled"] == 2
    if close_position:
        assert counterparty.post("/api/orders", json={
            "market_id": sibling, "side": "no", "price": 50, "qty": 2,
        }).status_code == 200
        assert trader.post("/api/orders", json={
            "market_id": sibling, "side": "yes", "price": 50, "qty": 2,
        }).json()["filled"] == 2
        assert trader.get("/api/me").json()["positions"] == []

    make_admin(trader, tmp_path, "250781111111")
    make_admin(counterparty, tmp_path, "250782222222")
    assert counterparty.post(f"/api/admin/markets/{target}/close").status_code == 200
    response = trader.post(f"/api/admin/markets/{target}/determine", json={
        "outcome": "no", "observed_value": "No",
        "source_url": "https://example.org/result",
        "evidence_copy": "Source verified by test and saved",
    })
    assert response.status_code == 403


def test_event_exclusivity_is_explicit_and_independent_by_default(app, tmp_path):
    admin_client = client(app, "0783333333")
    make_admin(admin_client, tmp_path, "250783333333")
    for title, exclusive in (("Independent group", False), ("Winner-takes-all group", True)):
        created = admin_client.post("/api/admin/events", json={
            "category": "Sports", "title": title,
            "mutually_exclusive": exclusive,
        })
        assert created.status_code == 200
        event = next(e for e in admin_client.get("/api/events").json() if e["title"] == title)
        assert event["mutually_exclusive"] is exclusive


def test_nonexclusive_event_markets_are_settled_independently(app, tmp_path):
    proposer, approver = client(app, "0783333333"), client(app, "0784444444")
    make_admin(proposer, tmp_path, "250783333333")
    make_admin(approver, tmp_path, "250784444444")
    event = proposer.post("/api/admin/events", json={
        "category": "Sports", "title": "Independent sports propositions",
        "mutually_exclusive": False,
    }).json()
    now = time.time()
    ids = []
    for name in ("First proposition", "Second proposition"):
        response = proposer.post("/api/admin/markets", json={
            "category": "Sports", "event_id": event["id"],
            "title": f"Will {name.lower()} happen?",
            "rules": "Yes if the official source confirms the stated condition.",
            "source": "Official source", "closes_at": now + 600,
        })
        assert response.status_code == 200, response.text
        ids.append(response.json()["id"])
    market = ids[0]
    assert proposer.post(f"/api/admin/markets/{market}/close").status_code == 200
    proposal = proposer.post(f"/api/admin/markets/{market}/determine", json={
        "outcome": "yes", "observed_value": "Confirmed",
        "source_url": "https://example.org/result",
        "evidence_copy": "The published result confirms the condition",
    })
    assert proposal.status_code == 200, proposal.text
    determination_id = proposal.json()["id"]
    assert approver.post(
        f"/api/admin/markets/{market}/determinations/{determination_id}/approve").status_code == 200
    con = db.connect(str(tmp_path / "api.db"))
    with db.tx(con):
        con.execute("UPDATE determinations SET dispute_until=0 WHERE id=?", (determination_id,))
    con.close()
    worker.WorkerRuntime(Settings(db_path=str(tmp_path / "api.db"), mode="play", csrf_required=0)).run_lifecycle_step()
    assert proposer.get(f"/api/markets/{market}").json()["status"] == "settled"
    sibling = proposer.get(f"/api/markets/{ids[1]}").json()
    assert (sibling["status"], sibling["outcome"]) == ("draft", None)


def test_exclusive_event_approver_with_sibling_trade_is_conflicted(app, tmp_path):
    trader, counterparty, proposer = (
        client(app, "0781111111"), client(app, "0782222222"), client(app, "0783333333"))
    make_admin(proposer, tmp_path, "250783333333")
    _, market_ids = _open_exclusive_sports_event(proposer, title="Approver Conflict Check", count=2)
    sibling, target = market_ids[:2]
    assert counterparty.post("/api/orders", json={
        "market_id": sibling, "side": "yes", "price": 50, "qty": 1,
    }).status_code == 200
    assert trader.post("/api/orders", json={
        "market_id": sibling, "side": "no", "price": 50, "qty": 1,
    }).json()["filled"] == 1
    make_admin(counterparty, tmp_path, "250782222222")
    assert proposer.post(f"/api/admin/markets/{target}/close").status_code == 200
    proposal = proposer.post(f"/api/admin/markets/{target}/determine", json={
        "outcome": "no", "observed_value": "No winner",
        "source_url": "https://example.org/result",
        "evidence_copy": "Saved source evidence for the test",
    })
    assert proposal.status_code == 200, proposal.text
    determination_id = proposal.json()["id"]
    response = counterparty.post(
        f"/api/admin/markets/{target}/determinations/{determination_id}/approve")
    assert response.status_code == 403


def test_market_lifecycle_transitions_audit_and_rule_clarifications(app, tmp_path):
    admin_client = client(app, "0783333333")
    make_admin(admin_client, tmp_path, "250783333333")
    now = time.time()
    created = admin_client.post("/api/admin/markets", json={
        "category": "Economy", "title": "Will the test inflation rate rise?",
        "rules": "Yes only if the published rate rises from the stated baseline.",
        "title_rw": "Ese igipimo cy'izamuka ry'ibiciro kizarenga?",
        "title_fr": "L'inflation dépassera-t-elle le seuil indiqué ?",
        "rules_rw": "Yego niba imibare yatangajwe igaragaza ko igipimo cyazamutse ugereranyije n'igihembwe kibanziriza.",
        "rules_fr": "Oui uniquement si le taux publié dépasse celui du trimestre précédent.",
        "source": "National Statistics Institute", "closes_at": now + 600,
        "expected_publication_at": now + 900, "latest_determination_at": now + 1800,
    })
    assert created.status_code == 200, created.text
    market_id = created.json()["id"]
    draft = admin_client.get(f"/api/markets/{market_id}").json()
    assert draft["status"] == "draft"

    w_res = admin_client.post(f"/api/admin/markets/{market_id}/wording", json={
        "yes_label_en": "Rate rises",
        "yes_label_fr": "Le taux monte",
        "yes_label_rw": "Igipimo kirazamuka",
        "no_label_en": "Rate does not rise",
        "no_label_fr": "Le taux ne monte pas",
        "no_label_rw": "Igipimo ntikizamuka",
        "yes_condition_en": "if the published rate rises from the baseline",
        "yes_condition_fr": "si le taux publié dépasse la référence",
        "yes_condition_rw": "niba igipimo cyatangajwe kirenze ibanziriza",
        "no_condition_en": "if the published rate does not rise",
        "no_condition_fr": "si le taux publié ne dépasse pas la référence",
        "no_condition_rw": "niba igipimo cyatangajwe kitarenze ibanziriza",
    })
    assert w_res.status_code == 200, w_res.text
    bad_schedule = admin_client.post(f"/api/admin/markets/{market_id}/schedule", json={
        "opens_at": now + 60, "closes_at": now + 1000,
    })
    assert bad_schedule.status_code == 400
    scheduled = admin_client.post(f"/api/admin/markets/{market_id}/schedule", json={
        "opens_at": now + 60, "closes_at": now + 500,
    })
    assert scheduled.json()["status"] == "scheduled"
    assert admin_client.post(f"/api/admin/markets/{market_id}/pause").status_code == 409
    assert admin_client.post(f"/api/admin/markets/{market_id}/open").json()["status"] == "open"
    assert admin_client.post(f"/api/admin/markets/{market_id}/pause").json()["status"] == "paused"
    assert admin_client.post(f"/api/admin/markets/{market_id}/pause").status_code == 409
    assert admin_client.post(f"/api/admin/markets/{market_id}/resume").json()["status"] == "open"

    clarification = admin_client.post(f"/api/admin/markets/{market_id}/clarifications", json={
        "text": "The comparison is against the prior quarter's official rate.",
        "text_rw": "Igereranya rishingiye ku gipimo cyemewe cy'igihembwe kibanziriza.",
        "text_fr": "La comparaison porte sur le taux officiel du trimestre précédent.",
    })
    assert clarification.status_code == 200
    assert admin_client.post(f"/api/admin/markets/{market_id}/close").json()["status"] == "closed"
    details = admin_client.get(f"/api/markets/{market_id}").json()
    assert details["clarifications"][0]["text"].startswith("The comparison")
    assert details["clarifications"][0]["text_rw"].startswith("Igereranya")
    assert details["clarifications"][0]["text_fr"].startswith("La comparaison")
    actions = [entry["action"] for entry in details["audit"]]
    assert {"market-scheduled", "market-opened", "market-paused", "market-resumed",
            "market-closed", "clarification-added"}.issubset(actions)
    con = db.connect(str(tmp_path / "api.db"))
    with pytest.raises(sqlite3.IntegrityError, match="append-only"):
        con.execute("UPDATE market_audit SET action='tampered' WHERE market_id=?", (market_id,))
    con.close()


def test_market_cannot_be_scheduled_without_all_locales(app, tmp_path):
    admin_client = client(app, "0783333333")
    make_admin(admin_client, tmp_path, "250783333333")
    now = time.time()
    market = admin_client.post("/api/admin/markets", json={
        "category": "Economy",
        "title": "Will a missing translation block publication?",
        "rules": "The Yes condition is fully specified in the English draft.",
        "source": "National Statistics Institute",
        "closes_at": now + 3600,
    })
    assert market.status_code == 200
    response = admin_client.post(
        f"/api/admin/markets/{market.json()['id']}/schedule",
        json={"opens_at": now + 60, "closes_at": now + 1800},
    )
    assert response.status_code == 400
    assert "all three languages" in response.json()["detail"]


def test_close_time_and_latest_date_are_processed_automatically(app, tmp_path):
    user = client(app, "0781111111")
    market_id = user.get("/api/markets").json()[0]["id"]
    con = db.connect(str(tmp_path / "api.db"))
    with db.tx(con):
        con.execute("UPDATE markets SET closes_at=?, latest_determination_at=? WHERE id=?",
                    (0, 0, market_id))
    con.close()
    worker.WorkerRuntime(Settings(db_path=str(tmp_path / "api.db"), mode="play", csrf_required=0)).run_lifecycle_step()
    details = user.get(f"/api/markets/{market_id}").json()
    assert details["status"] == "closed"
    assert details["void_due"] == 1
    assert any(entry["action"] == "latest-determination-date-missed"
               for entry in details["audit"])


def test_late_yes_proposal_must_be_rejected_before_void_can_be_approved(app, tmp_path):
    proposer, approver = client(app, "0783333333"), client(app, "0784444444")
    make_admin(proposer, tmp_path, "250783333333")
    make_admin(approver, tmp_path, "250784444444")
    market_id = next(m["id"] for m in proposer.get("/api/markets").json() if "NISR" not in m["source"] and "Rwanda Premier League" not in m["source"])
    assert proposer.post(f"/api/admin/markets/{market_id}/close").status_code == 200
    proposal = {
        "outcome": "yes", "observed_value": "Reported before deadline",
        "source_url": "https://example.org/old-result",
        "evidence_copy": "Evidence captured before the determination deadline",
    }
    first = proposer.post(f"/api/admin/markets/{market_id}/determine", json=proposal)
    assert first.status_code == 200
    assert proposer.post(f"/api/admin/markets/{market_id}/determine", json=proposal).status_code == 409
    con = db.connect(str(tmp_path / "api.db"))
    with db.tx(con):
        con.execute("UPDATE markets SET latest_determination_at=0 WHERE id=?", (market_id,))
    con.close()
    approve = approver.post(
        f"/api/admin/markets/{market_id}/determinations/{first.json()['id']}/approve")
    assert approve.status_code == 409
    con = db.connect(str(tmp_path / "api.db"))
    assert con.execute("SELECT void_due FROM markets WHERE id=?", (market_id,)).fetchone()[0] == 1
    con.close()
    rejected = approver.post(
        f"/api/admin/markets/{market_id}/determinations/{first.json()['id']}/reject",
        json={"reason": "Latest determination date has passed; propose Void"},
    )
    assert rejected.status_code == 200
    proposal["outcome"] = "void"
    second = proposer.post(f"/api/admin/markets/{market_id}/determine", json=proposal)
    assert second.status_code == 200, second.text
    approved = approver.post(
        f"/api/admin/markets/{market_id}/determinations/{second.json()['id']}/approve")
    assert approved.status_code == 200, approved.text
    con = db.connect(str(tmp_path / "api.db"))
    with db.tx(con):
        con.execute("UPDATE determinations SET dispute_until=0 WHERE id=?", (second.json()["id"],))
    con.close()
    worker.WorkerRuntime(Settings(db_path=str(tmp_path / "api.db"), mode="play", csrf_required=0)).run_lifecycle_step()
    assert proposer.get(f"/api/markets/{market_id}").json()["status"] == "voided"


def test_settlement_adjustment_requires_second_admin_and_preserves_ledger(app, tmp_path):
    user, proposer, approver = (
        client(app, "0781111111"), client(app, "0783333333"), client(app, "0784444444"))
    make_admin(proposer, tmp_path, "250783333333")
    make_admin(approver, tmp_path, "250784444444")
    market_id = user.get("/api/markets").json()[0]["id"]
    con = db.connect(str(tmp_path / "api.db"))
    with db.tx(con):
        engine.resolve(con, market_id, "void", "Saved official cancellation evidence")
    con.close()
    proposed = proposer.post(f"/api/admin/markets/{market_id}/adjustments", json={
        "user_id": 1, "amount": 25, "reason": "Correct a verified settlement rounding error",
    })
    assert proposed.status_code == 200, proposed.text
    adjustment_id = proposed.json()["id"]
    assert proposer.post(
        f"/api/admin/markets/{market_id}/adjustments/{adjustment_id}/approve").status_code == 403
    before = user.get("/api/me").json()["balance"]
    approved = approver.post(
        f"/api/admin/markets/{market_id}/adjustments/{adjustment_id}/approve")
    assert approved.status_code == 200, approved.text
    assert user.get("/api/me").json()["balance"] == before + 25
    correction = proposer.post(f"/api/admin/markets/{market_id}/adjustments", json={
        "user_id": 1, "amount": -10, "reason": "Reverse an over-correction from the first review",
    })
    assert correction.status_code == 200, correction.text
    correction_id = correction.json()["id"]
    assert approver.post(
        f"/api/admin/markets/{market_id}/adjustments/{correction_id}/approve").status_code == 200
    assert user.get("/api/me").json()["balance"] == before + 15
    con = db.connect(str(tmp_path / "api.db"))
    assert con.execute("SELECT SUM(amount) FROM ledger").fetchone()[0] == 0
    assert con.execute("SELECT SUM(amount) FROM ledger WHERE user_id=1").fetchone()[0] == \
        con.execute("SELECT balance FROM users WHERE id=1").fetchone()[0]
    balance_now = con.execute("SELECT balance FROM users WHERE id=1").fetchone()[0]
    assert engine.reserved(con, 1, 1) <= balance_now
    yes, no = con.execute("SELECT COALESCE(SUM(yes),0), COALESCE(SUM(no),0) FROM positions").fetchone()
    collateral = con.execute("SELECT balance FROM system_accounts WHERE name='collateral'").fetchone()[0]
    assert collateral == yes * 100 == no * 100
    con.close()


def test_position_limits_never_block_reducing_position(app, tmp_path):
    maker = client(app, "250781234910")
    trader = client(app, "250781234911")
    admin = client(app, "250781234912")
    make_admin(admin, tmp_path, "250781234912")

    con = db.connect(str(tmp_path / "api.db"))
    market_id = con.execute(
        "SELECT id FROM markets WHERE status='open' ORDER BY id LIMIT 1").fetchone()["id"]
    now = time.time()
    game_id = con.execute(
        "INSERT INTO games "
        "(sport,league,provider_ref,status,status_text,home_score,away_score,"
        "start_time,home_team_name,away_team_name,last_updated,freshness,updated,live_minute) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        ("basketball", "national-basketball-association", "test-reduce-cap",
         "live", "3rd quarter", "80", "82", now - 300,
         "Boston Celtics", "New York Knicks", now, "fresh", now, "05:00")).lastrowid
    con.execute(
        "INSERT INTO market_links (market_id,entity_type,entity_id,outcome) "
        "VALUES (?,'game',?,'home')", (market_id, game_id))
    con.commit()
    con.close()

    # Maker provides two-sided liquidity
    assert maker.post("/api/orders", json={
        "market_id": market_id, "side": "no", "price": 40, "qty": 20, "tif": "gtc",
    }).status_code == 200
    assert maker.post("/api/orders", json={
        "market_id": market_id, "side": "yes", "price": 40, "qty": 20, "tif": "gtc",
    }).status_code == 200

    # Trader builds a 5 YES position while cap is default (100)
    assert trader.post("/api/orders", json={
        "market_id": market_id, "side": "yes", "price": 60, "qty": 5, "tif": "ioc",
    }).json()["filled"] == 5

    # Lower live-game cap to 2 (below trader's 5 YES holding)
    con = db.connect(str(tmp_path / "api.db"))
    with db.tx(con):
        con.execute("UPDATE meta SET value='2' WHERE key='nba_live_position_limit'")
    con.close()

    # Adding to YES is blocked
    assert trader.post("/api/orders", json={
        "market_id": market_id, "side": "yes", "price": 60, "qty": 1, "tif": "gtc",
    }).status_code == 403

    # Reducing via opposite-side BUY NO order (qty=2 -> nets YES down to 3) must succeed
    quote_reduce = trader.post("/api/quote", json={
        "market_id": market_id, "side": "no", "amount": 200, "max_price": 65,
    })
    assert quote_reduce.status_code == 200
    reduce_order = trader.post("/api/orders", json={
        "market_id": market_id, "side": "no", "price": 60, "qty": 2, "tif": "ioc",
    })
    assert reduce_order.status_code == 200
    assert reduce_order.json()["filled"] == 2

    # Reducing via quick-bet on opposite side (NO) must also succeed (YES drops further)
    qb_reduce = trader.post("/api/quick-bets", json={
        "market_id": market_id, "side": "no", "amount": 130, "max_price": 65,
    })
    assert qb_reduce.status_code == 200
    quick_bet = qb_reduce.json()
    assert quick_bet["contracts"] == 2
    assert quick_bet["filled"] == 2
    assert quick_bet["average_price"] == 60
    assert quick_bet["cost"] == 122
    position = next(
        item for item in trader.get("/api/me").json()["positions"]
        if item["market_id"] == market_id
    )
    assert position["yes"] == 1
    assert position["no"] == 0
    assert position["yes_cost_total"] == 60
    assert position["no_cost_total"] == 0

    # Overshooting past cap on opposite side (holding 1 YES, buying 4 NO -> would leave 3 NO > cap 2) is blocked
    assert trader.post("/api/orders", json={
        "market_id": market_id, "side": "no", "price": 60, "qty": 4, "tif": "gtc",
    }).status_code == 403


def test_pausing_game_blocks_new_fills(app, tmp_path):
    maker = client(app, "250781234920")
    taker = client(app, "250781234921")
    admin = client(app, "250781234922")
    make_admin(admin, tmp_path, "250781234922")

    con = db.connect(str(tmp_path / "api.db"))
    market_id = con.execute(
        "SELECT id FROM markets WHERE status='open' ORDER BY id LIMIT 1").fetchone()["id"]
    now = time.time()
    game_id = con.execute(
        "INSERT INTO games "
        "(sport,league,provider_ref,status,status_text,home_score,away_score,"
        "start_time,home_team_name,away_team_name,last_updated,freshness,updated,live_minute) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        ("basketball", "national-basketball-association", "test-pause-fills",
         "live", "2nd quarter", "50", "48", now - 300,
         "Boston Celtics", "New York Knicks", now, "fresh", now, "06:00")).lastrowid
    con.execute(
        "INSERT INTO market_links (market_id,entity_type,entity_id,outcome) "
        "VALUES (?,'game',?,'home')", (market_id, game_id))
    con.commit()
    con.close()

    # Maker rests a matching NO order at 40 (matches YES @ 60)
    assert maker.post("/api/orders", json={
        "market_id": market_id, "side": "no", "price": 40, "qty": 5, "tif": "gtc",
    }).status_code == 200

    # 1) Pausing the game in games table blocks new fills even at engine layer
    con = db.connect(str(tmp_path / "api.db"))
    with db.tx(con):
        con.execute("UPDATE games SET status='paused',status_text='Paused' WHERE id=?", (game_id,))
    assert taker.post("/api/orders", json={
        "market_id": market_id, "side": "yes", "price": 60, "qty": 2, "tif": "ioc",
    }).status_code == 403
    assert taker.post("/api/quick-bets", json={
        "market_id": market_id, "side": "yes", "amount": 200, "max_price": 65,
    }).status_code == 403
    taker_id = taker.get("/api/me").json()["id"]
    with pytest.raises(engine.TradeError, match="paused|closed"):
        with db.tx(con):
            engine.place_order(con, taker_id, market_id, "yes", 60, 2, 1, "ioc")
    trades_before = con.execute(
        "SELECT COUNT(*) FROM trades t JOIN orders o ON o.id=t.taker_order "
        "WHERE o.market_id=?", (market_id,)).fetchone()[0]
    assert trades_before == 0

    # 2) Resuming game, then pausing the market via admin pause also blocks all new fills
    with db.tx(con):
        con.execute("UPDATE games SET status='live',status_text='2nd quarter',last_updated=? WHERE id=?",
                    (time.time(), game_id))
    con.close()
    assert admin.post(f"/api/admin/markets/{market_id}/pause").status_code == 200
    assert taker.post("/api/orders", json={
        "market_id": market_id, "side": "yes", "price": 60, "qty": 2, "tif": "ioc",
    }).status_code == 403
    con = db.connect(str(tmp_path / "api.db"))
    trades_after = con.execute(
        "SELECT COUNT(*) FROM trades t JOIN orders o ON o.id=t.taker_order "
        "WHERE o.market_id=?", (market_id,)).fetchone()[0]
    con.close()
    assert trades_after == 0


def test_supported_order_features_and_play_payment_rails(app, tmp_path):
    trader = client(app, "250781234930")
    maker = client(app, "250781234931")
    con = db.connect(str(tmp_path / "api.db"))
    market_ids = [
        row["id"] for row in con.execute(
            "SELECT id FROM markets WHERE status='open' ORDER BY id LIMIT 2"
        ).fetchall()
    ]
    con.close()
    assert len(market_ids) == 2
    market_id, second_market_id = market_ids

    assert maker.post("/api/deposit", json={"amount": 5_000}).json()["status"] == "success"
    assert trader.post("/api/deposit", json={"amount": 5_000}).json()["status"] == "success"
    assert maker.post("/api/orders", json={
        "market_id": market_id, "side": "no", "price": 40, "qty": 2,
    }).status_code == 200
    assert maker.post("/api/orders", json={
        "market_id": second_market_id, "side": "no", "price": 50, "qty": 1,
    }).status_code == 200

    combo_legs = [
        {"market_id": market_id, "side": "yes", "price": 60, "qty": 2,
         "tif": "fok", "contract_type": "spread"},
        {"market_id": second_market_id, "side": "yes", "price": 50, "qty": 1,
         "tif": "fok", "contract_type": "total"},
    ]
    combo_quote = trader.post(
        "/api/sports/nba/combo/quote", json={"legs": combo_legs})
    assert combo_quote.status_code == 200
    assert combo_quote.json()["leg_count"] == 2
    placed_combo = trader.post("/api/combos", json={"legs": combo_legs})
    assert placed_combo.status_code == 200, placed_combo.text
    assert placed_combo.json()["leg_count"] == 2

    # Post-only crossing orders reject; passive post-only orders remain open.
    assert maker.post("/api/orders", json={
        "market_id": market_id, "side": "no", "price": 40, "qty": 1,
    }).status_code == 200
    crossing = trader.post("/api/orders", json={
        "market_id": market_id, "side": "yes", "price": 60, "qty": 1,
        "post_only": True,
    })
    assert crossing.status_code == 400
    passive = trader.post("/api/orders", json={
        "market_id": market_id, "side": "yes", "price": 55, "qty": 1,
        "post_only": True,
    })
    assert passive.status_code == 200
    assert passive.json()["resting"] == 1

    invalid_contract = trader.post("/api/orders", json={
        "market_id": market_id, "side": "yes", "price": 50, "qty": 1,
        "contract_type": "prop",
    })
    assert invalid_contract.status_code == 400

    for rail in ("momo", "airtel", "bank", "card"):
        deposit = trader.post("/api/deposit", json={"amount": 5_000, "method": rail})
        assert deposit.status_code == 200, deposit.text
        deposit_data = deposit.json()
        assert deposit_data["status"] == "success"
        assert deposit_data["rail"] == rail
        withdrawal = trader.post("/api/withdraw", json={"amount": 1_000, "rail": rail})
        assert withdrawal.status_code == 200, withdrawal.text
        assert withdrawal.json()["status"] == "success"

    unsupported_rail = trader.post(
        "/api/deposit", json={"amount": 5_000, "method": "unknown"})
    assert unsupported_rail.status_code == 400

    con = db.connect(str(tmp_path / "api.db"))
    user_id = con.execute(
        "SELECT id FROM users WHERE phone='250781234930'").fetchone()["id"]
    combo_count = con.execute(
        "SELECT COUNT(*) FROM combos WHERE user_id=?", (user_id,)).fetchone()[0]
    open_orders = con.execute(
        "SELECT COUNT(*) FROM orders WHERE user_id=? AND status='open'", (user_id,)
    ).fetchone()[0]
    payment_count = con.execute(
        "SELECT COUNT(*) FROM payments WHERE user_id=? AND status='success'", (user_id,)
    ).fetchone()[0]
    balances_match = db.health(con)["ok"]
    con.close()
    assert combo_count == 1
    assert open_orders == 1
    assert payment_count == 9
    assert balances_match


def test_round2_portfolio_cost_and_settlement_adjustments(app, tmp_path):
    a, b, boss, resolver = (
        client(app, "0782111111"), client(app, "0782222222"),
        client(app, "0782333333"), client(app, "0782444444"))
    make_admin(boss, tmp_path, "250782333333")
    make_admin(resolver, tmp_path, "250782444444")
    market_id = next(m["id"] for m in a.get("/api/markets").json() if "NISR" not in m["source"] and "Rwanda Premier League" not in m["source"])
    assert a.post("/api/orders", json={"market_id": market_id, "side": "yes", "price": 60, "qty": 5}).status_code == 200
    assert b.post("/api/orders", json={"market_id": market_id, "side": "no", "price": 40, "qty": 5}).status_code == 200

    # Reload /api/me and /api/portfolio preserve exact position cost basis
    me_pos = next(p for p in a.get("/api/me").json()["positions"] if p["market_id"] == market_id)
    assert me_pos["yes_cost_total"] == 300
    port_pos = next(p for p in a.get("/api/portfolio").json()["positions"] if p["id"] == market_id)
    assert port_pos["yes_cost_total"] == 300
    assert port_pos["cost_total"] == 300

    # Approve a settlement adjustment on the market and confirm P&L includes it
    assert boss.post(f"/api/admin/markets/{market_id}/close").status_code == 200
    prop = boss.post(f"/api/admin/markets/{market_id}/determine", json={
        "outcome": "yes", "observed_value": "Yes",
        "source_url": "https://example.org/r",
        "evidence_copy": "Official confirmed settlement result",
    }).json()
    assert resolver.post(
        f"/api/admin/markets/{market_id}/determinations/{prop['id']}/approve").status_code == 200
    con = db.connect(str(tmp_path / "api.db"))
    with db.tx(con):
        con.execute("UPDATE determinations SET dispute_until=0 WHERE id=?", (prop["id"],))
    uid_a = con.execute("SELECT id FROM users WHERE phone='250782111111'").fetchone()["id"]
    con.close()
    worker.WorkerRuntime(Settings(db_path=str(tmp_path / "api.db"), mode="play", csrf_required=0)).run_lifecycle_step()
    assert a.get(f"/api/markets/{market_id}").json()["status"] == "settled"
    adj = boss.post(f"/api/admin/markets/{market_id}/adjustments", json={
        "user_id": uid_a, "amount": 75, "reason": "Goodwill fee correction",
    })
    assert adj.status_code == 200
    assert resolver.post(
        f"/api/admin/markets/{market_id}/adjustments/{adj.json()['id']}/approve").status_code == 200

    settled = next(s for s in a.get("/api/portfolio").json()["settled"] if s["id"] == market_id)
    # 5 * (100 - 60) - 5 fee + 75 adjustment = 270
    assert settled["profit_loss"] == 270
    assert settled["adjustments"] == 75


def test_round2_recent_trades_and_mixed_timestamp_date_filter(app, tmp_path):
    a, b = client(app, "0783111111"), client(app, "0783222222")
    market_id = a.get("/api/markets").json()[0]["id"]
    assert a.post("/api/orders", json={"market_id": market_id, "side": "yes", "price": 55, "qty": 3}).status_code == 200
    assert b.post("/api/orders", json={"market_id": market_id, "side": "no", "price": 45, "qty": 3}).status_code == 200
    detail = a.get(f"/api/markets/{market_id}").json()
    assert len(detail["recent_trades"]) == 1
    assert detail["recent_trades"][0]["qty"] == 3
    assert detail["recent_trades"][0]["yes_price"] == 55
    assert detail["recent_trades"][0]["taker_side"] == "no"

    con = db.connect(str(tmp_path / "api.db"))
    now = time.time()
    with db.tx(con):
        for ref, start, home, away in (
            ("ep1", 1735390800.0, "BOS", "NYK"),  # 2024-12-28T13:00:00Z
            ("iso1", "2024-12-28T23:30:00Z", "LAL", "GSW"),
            ("other", "2024-12-29T01:00:00Z", "MIA", "CHI"),
        ):
            gid = con.execute(
                "INSERT INTO games (sport,league,provider_ref,status,start_time,home_team_name,away_team_name,updated) "
                "VALUES ('basketball','national-basketball-association',?,'upcoming',?,?,?,?)",
                (ref, start, home, away, now),
            ).lastrowid
            mid = con.execute(
                "INSERT INTO markets (category,title,title_rw,title_en,title_fr,rules,rules_rw,rules_en,rules_fr,source,closes_at,status,created) "
                "VALUES ('Sports',?,?,?,?, 'R','R','R','R','NBA',?,'open',?)",
                (ref, ref, ref, ref, now + 86400, now),
            ).lastrowid
            con.execute(
                "INSERT INTO market_links (market_id,entity_type,entity_id,outcome) VALUES (?,'game',?,'home')",
                (mid, gid),
            )
    con.close()
    res = a.get("/api/nba/games?date=2024-12-28").json()["games"]
    assert {g["provider_ref"] for g in res} == {"ep1", "iso1"}


def test_round2_trusted_proxy_rate_limit(tmp_path):
    registration = {
        "phone": "250780009001",
        "name": "Rate Limit",
        "password": "Password123!",
        "adult": True,
    }

    # Without TRUSTED_PROXIES, spoofed X-Forwarded-For must be ignored
    direct_app = main.create_app(Settings(
        db_path=str(tmp_path / "direct.db"), mode="play", csrf_required=0, trusted_proxies=""))
    c = TestClient(direct_app)
    invalid = c.post("/api/register", json={"phone": "bad"})
    assert invalid.status_code == 422
    for i in range(10):
        r = c.post("/api/register", json=registration,
                   headers={"X-Forwarded-For": f"1.2.3.{i}"})
        assert r.status_code != 429
    blocked = c.post("/api/register", json=registration,
                     headers={"X-Forwarded-For": "9.9.9.9"})
    assert blocked.status_code == 429

    # With TRUSTED_PROXIES='testclient', distinct forwarded IPs get independent buckets
    proxy_app = main.create_app(Settings(
        db_path=str(tmp_path / "proxy.db"), mode="play", csrf_required=0, trusted_proxies="testclient"))
    pc = TestClient(proxy_app)
    for _ in range(10):
        response = pc.post("/api/register", json=registration,
                           headers={"X-Forwarded-For": "203.0.113.10"})
        assert response.status_code != 429
    assert pc.post("/api/register", json=registration,
                   headers={"X-Forwarded-For": "203.0.113.10"}).status_code == 429
    assert pc.post("/api/register", json=registration,
                   headers={"X-Forwarded-For": "203.0.113.20"}).status_code != 429


def test_round2_suggestions_and_price_alerts_persisted(app):
    a = client(app, "0784111111")
    market_id = a.get("/api/markets").json()[0]["id"]

    created_sug = a.post("/api/suggestions", json={
        "question": "Will Kigali host BAL Finals 2027?",
        "description": "Resolves YES on official BAL announcement.",
        "category": "Sports",
        "determination_criteria": "BAL official press release confirms Kigali as host city.",
        "resolution_source": "https://bal.nba.com",
        "target_close_at": time.time() + 86400 * 30,
    })
    assert created_sug.status_code == 200, created_sug.text
    # Missing settlement source or close date must be rejected
    assert a.post("/api/suggestions", json={
        "question": "Will Kigali host BAL Finals 2029?",
        "description": "Resolves YES on official BAL announcement.",
        "category": "Sports",
        "determination_criteria": "BAL official press release confirms Kigali as host city.",
        "target_close_at": time.time() + 86400 * 30,
    }).status_code == 422
    assert a.post("/api/suggestions", json={
        "question": "Will Kigali host BAL Finals 2030?",
        "description": "Resolves YES on official BAL announcement.",
        "category": "Sports",
        "determination_criteria": "BAL official press release confirms Kigali as host city.",
        "resolution_source": "https://bal.nba.com",
    }).status_code == 422
    sug_id = created_sug.json()["id"]
    listed = a.get("/api/suggestions").json()
    assert any(item["id"] == sug_id for item in listed["items"])
    assert a.post(f"/api/suggestions/{sug_id}/interest").status_code == 200

    alert = a.post("/api/alerts", json={
        "market_id": market_id, "side": "yes", "direction": "above", "target_probability": 70,
    })
    assert alert.status_code == 200, alert.text
    alert_id = alert.json()["id"]
    assert any(item["id"] == alert_id for item in a.get("/api/alerts").json())
    assert a.patch(f"/api/alerts/{alert_id}", json={"status": "paused"}).json()["status"] == "paused"
    assert a.delete(f"/api/alerts/{alert_id}").status_code == 200
    assert not any(item["id"] == alert_id for item in a.get("/api/alerts").json())


def test_suggestion_persistence_interest_privacy_and_admin_review(app, tmp_path):
    owner = client(app, "250784111221")
    other_user = client(app, "250784111222")
    admin = client(app, "250784111223")
    make_admin(admin, tmp_path, "250784111223")

    created = owner.post("/api/suggestions", json={
        "question": "Will Kigali host the BAL Finals in 2028?",
        "description": "Resolves yes if the official league schedule names Kigali.",
        "category": "Sports",
        "determination_criteria": "Use the official BAL schedule published for the 2028 season.",
        "resolution_source": "https://bal.nba.com",
        "target_close_at": time.time() + 86400 * 60,
    })
    assert created.status_code == 200, created.text
    suggestion_id = created.json()["id"]

    interest = other_user.post(f"/api/suggestions/{suggestion_id}/interest")
    assert interest.status_code == 200
    assert interest.json() == {
        "ok": True, "interested_by_me": True, "interest_count": 1,
    }
    toggled_off = other_user.post(f"/api/suggestions/{suggestion_id}/interest")
    assert toggled_off.status_code == 200
    assert toggled_off.json()["interest_count"] == 0
    toggled_on = other_user.post(f"/api/suggestions/{suggestion_id}/interest")
    assert toggled_on.status_code == 200
    assert toggled_on.json()["interest_count"] == 1

    forbidden = other_user.patch(
        f"/api/suggestions/{suggestion_id}", json={"status": "withdrawn"})
    assert forbidden.status_code == 403

    clarify = admin.patch(f"/api/suggestions/{suggestion_id}", json={
        "status": "needs_clarification",
        "admin_note": "Please specify the official season schedule.",
    })
    assert clarify.status_code == 200, clarify.text
    owner_view = next(
        item for item in owner.get("/api/suggestions").json()["items"]
        if item["id"] == suggestion_id
    )
    assert owner_view["admin_note"] == "Please specify the official season schedule."
    assert owner_view["status"] == "needs_clarification"

    short_response = owner.patch(f"/api/suggestions/{suggestion_id}", json={
        "status": "submitted", "clarification_response": "Soon",
    })
    assert short_response.status_code == 400
    response = owner.patch(f"/api/suggestions/{suggestion_id}", json={
        "status": "submitted",
        "clarification_response": "The league publishes the schedule on its official site.",
    })
    assert response.status_code == 200, response.text

    internal_note = admin.patch(f"/api/suggestions/{suggestion_id}", json={
        "status": "under_review",
        "admin_note": "Private reviewer note.",
        "note_visibility": "internal",
    })
    assert internal_note.status_code == 200, internal_note.text
    owner_view = next(
        item for item in owner.get("/api/suggestions").json()["items"]
        if item["id"] == suggestion_id
    )
    assert owner_view["admin_note"] is None
    assert all(note["body"] != "Private reviewer note." for note in owner_view["notes"])
    assert all(history["note"] != "Private reviewer note." for history in owner_view["history"])

    admin_view = next(
        item for item in admin.get("/api/suggestions").json()["items"]
        if item["id"] == suggestion_id
    )
    assert any(note["body"] == "Private reviewer note." for note in admin_view["notes"])

    con = db.connect(str(tmp_path / "api.db"))
    markets_before = con.execute("SELECT COUNT(*) FROM markets").fetchone()[0]
    con.close()
    approved = admin.patch(f"/api/suggestions/{suggestion_id}", json={"status": "approved"})
    assert approved.status_code == 200, approved.text
    assert approved.json()["status"] == "approved"
    assert approved.json()["published_market_id"] is None
    publish_without_market = admin.patch(
        f"/api/suggestions/{suggestion_id}", json={"status": "published"})
    assert publish_without_market.status_code == 400
    con = db.connect(str(tmp_path / "api.db"))
    assert con.execute("SELECT COUNT(*) FROM markets").fetchone()[0] == markets_before
    assert con.execute(
        "SELECT COUNT(*) FROM suggestion_interests WHERE suggestion_id=?",
        (suggestion_id,),
    ).fetchone()[0] == 1
    con.close()


def test_push_subscription_is_user_scoped_and_outbox_delivery_is_idempotent(
    app, tmp_path, monkeypatch
):
    monkeypatch.setenv("WEBPUSH_VAPID_PUBLIC_KEY", "public-test-key")
    monkeypatch.setenv("WEBPUSH_VAPID_PRIVATE_KEY", "private-test-key")
    monkeypatch.setenv("WEBPUSH_VAPID_SUBJECT", "mailto:test@example.invalid")
    alice = client(app, "0781234501")
    bob = client(app, "0781234502")
    anonymous = TestClient(app)
    endpoint = "https://fcm.googleapis.com/fcm/send/test-endpoint"
    second_endpoint = "https://updates.push.services.mozilla.com/wpush/v2/test-endpoint"
    payload = {
        "endpoint": endpoint,
        "keys": {"p256dh": "p256dh-test", "auth": "auth-test"},
        "locale": "rw",
    }
    second_payload = {
        **payload,
        "endpoint": second_endpoint,
        "locale": "en",
    }

    config = anonymous.get("/api/push/config")
    assert config.status_code == 200
    assert config.json() == {"enabled": True, "public_key": "public-test-key"}
    assert anonymous.post("/api/push/subscriptions", json=payload).status_code == 401
    assert alice.post(
        "/api/push/subscriptions",
        json={**payload, "endpoint": "https://example.invalid/push/endpoint"},
    ).status_code == 400
    assert alice.post("/api/push/subscriptions", json=payload).status_code == 200
    assert alice.post(
        "/api/push/subscriptions", json=second_payload
    ).status_code == 200

    # A different authenticated account cannot remove the first user's device.
    assert bob.delete(
        "/api/push/subscriptions", params={"endpoint": endpoint}
    ).status_code == 200
    path = str(tmp_path / "api.db")
    con = db.connect(path)
    subscription = con.execute(
        "SELECT id,user_id,active FROM push_subscriptions WHERE endpoint=?",
        (endpoint,),
    ).fetchone()
    user_id = con.execute(
        "SELECT id FROM users WHERE phone='250781234501'"
    ).fetchone()["id"]
    assert subscription["user_id"] == user_id
    assert subscription["active"] == 1
    with db.tx(con):
        push.enqueue(con, user_id, "price_alert", "alert-1")
    con.close()

    sent = []

    def fake_sender(subscription_row, message):
        sent.append((subscription_row["endpoint"], message))

    assert push.dispatch_outbox(path, sender=fake_sender, now=100) == 2
    assert push.dispatch_outbox(path, sender=fake_sender, now=101) == 0
    assert {item[0] for item in sent} == {endpoint, second_endpoint}
    assert sent[0][1]["title"] == "Igiciro cyageze ku ntego"
    assert sent[0][1]["tag"] == f"price_alert:alert-1:user:{user_id}"

    con = db.connect(path)
    deliveries = con.execute(
        "SELECT status,attempts FROM push_deliveries ORDER BY id"
    ).fetchall()
    con.close()
    assert [(row["status"], row["attempts"]) for row in deliveries] == [
        ("sent", 1), ("sent", 1),
    ]

    con = db.connect(path)
    with db.tx(con):
        push.enqueue(con, user_id, "order_filled", "trade-2")
    con.close()

    class TemporaryPushError(Exception):
        response = type("Response", (), {"status_code": 503})()

    attempts = []
    failed_primary_once = False

    def retry_sender(subscription_row, message):
        nonlocal failed_primary_once
        attempts.append((subscription_row["endpoint"], message["tag"]))
        if subscription_row["endpoint"] == endpoint and not failed_primary_once:
            failed_primary_once = True
            raise TemporaryPushError("temporary service failure")

    assert push.dispatch_outbox(path, sender=retry_sender, now=200) == 1
    assert push.dispatch_outbox(path, sender=retry_sender, now=201) == 0
    assert push.dispatch_outbox(path, sender=retry_sender, now=203) == 1
    assert attempts.count((endpoint, f"order_filled:trade-2:user:{user_id}")) == 2
    assert attempts.count((second_endpoint, f"order_filled:trade-2:user:{user_id}")) == 1

    assert alice.delete(
        "/api/push/subscriptions", params={"endpoint": endpoint}
    ).status_code == 200
    con = db.connect(path)
    with db.tx(con):
        push.enqueue(con, user_id, "market_settled", "market-3")
    con.close()
    sent_after_unsubscribe = []

    def remaining_device_sender(subscription_row, message):
        sent_after_unsubscribe.append(subscription_row["endpoint"])

    assert push.dispatch_outbox(
        path, sender=remaining_device_sender, now=250
    ) == 1
    assert sent_after_unsubscribe == [second_endpoint]

    class ExpiredPushEndpoint(Exception):
        response = type("Response", (), {"status_code": 410})()

    def expired_sender(subscription_row, message):
        raise ExpiredPushEndpoint("subscription expired")

    con = db.connect(path)
    with db.tx(con):
        push.enqueue(con, user_id, "market_voided", "market-4")
    con.close()
    assert push.dispatch_outbox(path, sender=expired_sender, now=300) == 0
    con = db.connect(path)
    invalid_delivery = con.execute(
        "SELECT status,attempts FROM push_deliveries "
        "WHERE event_id LIKE 'market_voided:%'"
    ).fetchone()
    inactive_subscription = con.execute(
        "SELECT active FROM push_subscriptions WHERE endpoint=?", (second_endpoint,)
    ).fetchone()
    con.close()
    assert invalid_delivery["status"] == "invalid"
    assert invalid_delivery["attempts"] == 1
    assert inactive_subscription["active"] == 0


def test_push_delivery_failure_does_not_change_matched_trade_accounting(
    app, tmp_path, monkeypatch
):
    monkeypatch.setenv("WEBPUSH_VAPID_PUBLIC_KEY", "public-test-key")
    monkeypatch.setenv("WEBPUSH_VAPID_PRIVATE_KEY", "private-test-key")
    monkeypatch.setenv("WEBPUSH_VAPID_SUBJECT", "mailto:test@example.invalid")
    alice = client(app, "0781234521")
    bob = client(app, "0781234522")
    market_id = alice.get("/api/markets").json()[0]["id"]

    for user, endpoint in (
        (alice, "https://fcm.googleapis.com/fcm/send/alice-device"),
        (bob, "https://fcm.googleapis.com/fcm/send/bob-device"),
    ):
        response = user.post("/api/push/subscriptions", json={
            "endpoint": endpoint,
            "keys": {"p256dh": "p256dh-test", "auth": "auth-test"},
            "locale": "en",
        })
        assert response.status_code == 200, response.text

    assert alice.post("/api/orders", json={
        "market_id": market_id, "side": "yes", "price": 60, "qty": 2,
    }).status_code == 200
    filled = bob.post("/api/orders", json={
        "market_id": market_id, "side": "no", "price": 40, "qty": 2,
    })
    assert filled.status_code == 200, filled.text
    assert filled.json()["filled"] == 2

    path = str(tmp_path / "api.db")
    con = db.connect(path)
    before_health = db.health(con)
    before_ledger_rows = con.execute("SELECT COUNT(*) FROM ledger").fetchone()[0]
    before_balances = con.execute(
        "SELECT phone,balance FROM users WHERE phone IN ('250781234521','250781234522') "
        "ORDER BY phone"
    ).fetchall()
    assert con.execute("SELECT COUNT(*) FROM push_outbox").fetchone()[0] == 2
    con.close()

    class TemporaryPushError(Exception):
        response = type("Response", (), {"status_code": 503})()

    def unavailable_sender(subscription_row, message):
        raise TemporaryPushError("temporary service failure")

    assert push.dispatch_outbox(path, sender=unavailable_sender) == 0

    con = db.connect(path)
    after_health = db.health(con)
    after_ledger_rows = con.execute("SELECT COUNT(*) FROM ledger").fetchone()[0]
    after_balances = con.execute(
        "SELECT phone,balance FROM users WHERE phone IN ('250781234521','250781234522') "
        "ORDER BY phone"
    ).fetchall()
    pending = con.execute(
        "SELECT COUNT(*) FROM push_deliveries WHERE status='pending' AND attempts=1"
    ).fetchone()[0]
    con.close()
    assert before_health["ok"] and after_health["ok"]
    assert before_health["ledger_sum"] == after_health["ledger_sum"] == 0
    assert before_ledger_rows == after_ledger_rows
    assert [tuple(row) for row in before_balances] == [tuple(row) for row in after_balances]
    assert pending == 2


def test_watchlist_persists_per_authenticated_user(app):
    alice = client(app, "0781234511")
    bob = client(app, "0781234512")
    anonymous = TestClient(app)
    market_id = alice.get("/api/markets").json()[0]["id"]

    assert anonymous.get("/api/watchlist").status_code == 401
    assert alice.post(f"/api/watchlist/{market_id}").status_code == 200
    assert alice.get("/api/watchlist").json() == [market_id]
    assert bob.get("/api/watchlist").json() == []
    assert bob.delete(f"/api/watchlist/{market_id}").status_code == 200
    assert alice.get("/api/watchlist").json() == [market_id]
    assert alice.delete(f"/api/watchlist/{market_id}").status_code == 200
    assert alice.get("/api/watchlist").json() == []
