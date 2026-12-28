import sqlite3
import time
import json
import asyncio
from contextlib import suppress

import pytest
from fastapi.testclient import TestClient

from app import db, engine, main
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
    assert game["market"]["ask_yes"] == 65
    assert game["market"]["ask_no"] == 45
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


def test_nba_result_and_void_settle_with_two_admins_and_balanced_ledger(tmp_path):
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
                    "VALUES ('Sports','NBA winner','NBA rules','NBA.com',?,'open',?)",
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
                    "evidence_copy": "Saved NBA.com result evidence for test",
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

        source = "https://www.nba.com/game/hou-vs-okc-0022600446"
        win_market, win_game = game_market(
            "/basketball/match/houston-rockets-vs-oklahoma-city-thunder/",
            "Houston Rockets", "Oklahoma City Thunder")
        assert home_holder.post("/api/orders", json={
            "market_id": win_market, "side": "yes", "price": 50, "qty": 5,
        }).status_code == 200
        assert away_holder.post("/api/orders", json={
            "market_id": win_market, "side": "no", "price": 50, "qty": 5,
        }).status_code == 200
        settle(win_market, win_game, "no", "Home: 102; Away: 119", source)

        void_market, void_game = game_market(
            "/basketball/match/toronto-raptors-vs-los-angeles-lakers/",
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
    assert anonymous.get("/api/markets/999999").json()["code"] == "not_found"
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
    market = league["markets"][0]
    detail = user.get(f"/api/markets/{market['id']}").json()
    assert all(league[f"title_{locale}"] for locale in ("rw", "en", "fr"))
    assert all(market[f"title_{locale}"] for locale in ("rw", "en", "fr"))
    assert all(detail[f"rules_{locale}"] for locale in ("rw", "en", "fr"))


def test_full_journey(app, tmp_path):
    a, b, boss, resolver, spectator = (
        client(app, "0781111111"), client(app, "0782222222"),
        client(app, "0783333333"), client(app, "0784444444"),
        client(app, "0785555555"))
    make_admin(boss, tmp_path, "250783333333")
    make_admin(resolver, tmp_path, "250784444444")
    event = next(e for e in a.get("/api/events").json() if "Premier League" in e["title"])
    m = event["markets"][0]["id"]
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
    public_details = TestClient(app).get(f"/api/markets/{m}").json()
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
    market = a.get("/api/markets").json()[0]["id"]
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

        def start(self, *a):
            raise TimeoutError

        def status(self, *a):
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


def test_identity(app):
    a, b = client(app, "0781111111"), client(app, "0782222222")
    good = {"national_id": "1199580012345678", "birth_date": "1995-04-02"}
    assert a.post("/api/kyc", json={**good, "birth_date": "1996-04-02"}).status_code == 400
    assert a.post("/api/kyc", json={"national_id": "1201580012345678", "birth_date": "2015-01-01"}).status_code == 400
    assert a.post("/api/kyc", json=good).json()["status"] == "verified"
    assert b.post("/api/kyc", json=good).status_code == 400                      # one account per ID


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
    m = a.get("/api/markets").json()[0]["id"]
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
    async def exercise_stream():
        sent = []
        first_body = asyncio.Event()

        async def receive():
            return {"type": "http.request", "body": b"", "more_body": False}

        async def send(message):
            sent.append(message)
            if message["type"] == "http.response.body" and message.get("body"):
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
            "headers": [],
            "client": ("127.0.0.1", 12345),
            "server": ("testserver", 80),
        }
        task = asyncio.create_task(app(scope, receive, send))
        await asyncio.wait_for(first_body.wait(), timeout=5)
        task.cancel()
        with suppress(asyncio.CancelledError):
            await task
        return sent

    sent = asyncio.run(exercise_stream())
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
    league = next(event for event in events if "Premier League" in event["title"])
    assert len(league["markets"]) == 3
    assert league["mutually_exclusive"] is True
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
    event = next(e for e in user.get("/api/events").json() if "Premier League" in e["title"])
    market_id = event["markets"][0]["id"]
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
    events = trader.get("/api/events").json()
    event = next(e for e in events if "Premier League" in e["title"])
    sibling, target = [m["id"] for m in event["markets"][:2]]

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
    assert proposer.get(f"/api/markets/{market}").json()["status"] == "settled"
    sibling = proposer.get(f"/api/markets/{ids[1]}").json()
    assert (sibling["status"], sibling["outcome"]) == ("draft", None)


def test_exclusive_event_approver_with_sibling_trade_is_conflicted(app, tmp_path):
    trader, counterparty, proposer = (
        client(app, "0781111111"), client(app, "0782222222"), client(app, "0783333333"))
    make_admin(proposer, tmp_path, "250783333333")
    event = next(e for e in trader.get("/api/events").json() if "Premier League" in e["title"])
    sibling, target = [m["id"] for m in event["markets"][:2]]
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
    details = user.get(f"/api/markets/{market_id}").json()
    assert details["status"] == "closed"
    assert details["void_due"] == 1
    assert any(entry["action"] == "latest-determination-date-missed"
               for entry in details["audit"])


def test_late_yes_proposal_must_be_rejected_before_void_can_be_approved(app, tmp_path):
    proposer, approver = client(app, "0783333333"), client(app, "0784444444")
    make_admin(proposer, tmp_path, "250783333333")
    make_admin(approver, tmp_path, "250784444444")
    market_id = proposer.get("/api/markets").json()[0]["id"]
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
