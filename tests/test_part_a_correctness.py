"""Failing tests reproducing Part A data-correctness causes in the backend API."""
import time

import pytest
from fastapi.testclient import TestClient

from app import db, main
from app.config import Settings


@pytest.fixture
def env(tmp_path):
    db_path = str(tmp_path / "part_a.db")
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


def _insert_open_market(db_path, *, title="Will CPI exceed 22%?", open_at=0, game_venue=None):
    con = db.connect(db_path)
    now = time.time()
    game_id = None
    if game_venue is not None:
        con.execute(
            "INSERT INTO teams (sport, league, name, abbreviation, updated) VALUES (?,?,?,?,?)",
            ("football", "rwanda-premier-league", "Alpha FC", "ALP", now),
        )
        t1 = con.execute("SELECT last_insert_rowid()").fetchone()[0]
        con.execute(
            "INSERT INTO teams (sport, league, name, abbreviation, updated) VALUES (?,?,?,?,?)",
            ("football", "rwanda-premier-league", "Beta FC", "BET", now),
        )
        t2 = con.execute("SELECT last_insert_rowid()").fetchone()[0]
        con.execute(
            "INSERT INTO games (sport, league, provider_ref, home_team_id, away_team_id, "
            "status, start_time, venue, home_team_name, away_team_name, updated, last_updated) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                "football",
                "rwanda-premier-league",
                "test:1",
                t1,
                t2,
                "upcoming",
                now + 3600,
                game_venue,
                "Alpha FC",
                "Beta FC",
                now,
                now,
            ),
        )
        game_id = con.execute("SELECT last_insert_rowid()").fetchone()[0]

    con.execute(
        "INSERT INTO markets (category, title, title_en, title_rw, title_fr, "
        "rules, rules_en, rules_rw, rules_fr, source, closes_at, status, created, "
        "open_at, expected_publication_at, latest_determination_at, game_id) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (
            "Economy" if game_id is None else "Sports",
            title,
            title,
            title,
            title,
            "YES if condition is met.",
            "YES if condition is met.",
            "YEGO niba bibaye.",
            "OUI si vrai.",
            "Official Source",
            now + 7200,
            "open",
            now - 600,
            open_at,
            now + 10800,
            now + 86400,
            game_id,
        ),
    )
    mid = con.execute("SELECT last_insert_rowid()").fetchone()[0]
    con.commit()
    con.close()
    return mid


def test_part_a_market_timeline_open_at_and_created(env):
    app, db_path = env
    mid = _insert_open_market(db_path, open_at=0)
    assert TestClient(app).get(f"/api/markets/{mid}").status_code == 401
    c = _register(app, "250780000091", "Reader")
    r = c.get(f"/api/markets/{mid}")
    assert r.status_code == 200
    data = r.json()
    # open_at=0 in DB means unset, never Unix epoch 0 (Jan 1 1970)
    assert data["open_at"] is None
    # Real creation timestamp must be exposed
    assert isinstance(data.get("created"), (int, float))
    assert data["created"] > 1_000_000_000


def test_part_a_market_game_venue_passed_through(env):
    app, db_path = env
    mid = _insert_open_market(db_path, title="Will Alpha FC win?", game_venue="Amahoro Stadium")
    assert TestClient(app).get(f"/api/markets/{mid}").status_code == 401
    c = _register(app, "250780000092", "Reader")
    data = c.get(f"/api/markets/{mid}").json()
    assert data["game"] is not None
    assert data["game"]["venue"] == "Amahoro Stadium"


def test_part_a_book_state_reflects_empty_one_sided_two_sided(env):
    app, db_path = env
    mid = _insert_open_market(db_path)
    maker = _register(app, "250780000101", "Maker")
    assert TestClient(app).get(f"/api/markets/{mid}").status_code == 401
    reader = _register(app, "250780000102", "Reader")

    empty = reader.get(f"/api/markets/{mid}").json()
    assert empty.get("book_state") == "empty"

    # Rest only a YES bid -> only ask_no exists -> one_sided
    r1 = maker.post(
        "/api/orders",
        json={"market_id": mid, "side": "yes", "price": 40, "qty": 10, "time_in_force": "gtc"},
    )
    assert r1.status_code == 200, r1.text
    one_sided = reader.get(f"/api/markets/{mid}").json()
    assert one_sided.get("book_state") == "one_sided"
    assert one_sided["ask_yes"] is None
    assert one_sided["ask_no"] == 60

    # Rest a NO bid -> both asks exist -> two_sided
    r2 = maker.post(
        "/api/orders",
        json={"market_id": mid, "side": "no", "price": 55, "qty": 10, "time_in_force": "gtc"},
    )
    assert r2.status_code == 200, r2.text
    two_sided = reader.get(f"/api/markets/{mid}").json()
    assert two_sided.get("book_state") == "two_sided"
    assert two_sided["ask_yes"] == 45
    assert two_sided["ask_no"] == 60


def test_part_a_portfolio_reconciles_open_netting_and_fees_and_counts(env):
    app, db_path = env
    mid = _insert_open_market(db_path)
    maker = _register(app, "250780000201", "Maker")
    trader = _register(app, "250780000202", "Trader")

    # Maker offers YES @ 40 (NO bid 60) and NO @ 70 (YES bid 30)
    assert maker.post(
        "/api/orders",
        json={"market_id": mid, "side": "no", "price": 60, "qty": 20, "time_in_force": "gtc"},
    ).status_code == 200
    assert maker.post(
        "/api/orders",
        json={"market_id": mid, "side": "yes", "price": 30, "qty": 20, "time_in_force": "gtc"},
    ).status_code == 200

    # Trader buys 10 YES @ 40, then buys 4 NO @ 70 (nets 4 pairs: paid 4*40 + 4*70 = 440, gets 400 -> -40 realized netting!)
    assert trader.post(
        "/api/orders",
        json={"market_id": mid, "side": "yes", "price": 40, "qty": 10, "time_in_force": "ioc"},
    ).status_code == 200
    assert trader.post(
        "/api/orders",
        json={"market_id": mid, "side": "no", "price": 70, "qty": 4, "time_in_force": "ioc"},
    ).status_code == 200

    me = trader.get("/api/me").json()
    assert len(me["orders"]) == 0
    # Resting order in /api/me must carry real `created` timestamp
    maker_me = maker.get("/api/me").json()
    assert len(maker_me["orders"]) == 2
    assert isinstance(maker_me["orders"][0].get("created"), (int, float))
    assert maker_me["orders"][0]["created"] > 1_000_000_000

    pf = trader.get("/api/portfolio").json()
    # Exact reconciliation identity:
    # equity_change == settled_realized_pnl + netting_realized_pnl + unrealized_pnl - fees_paid
    assert "total_deposits" in pf
    assert "fees_paid" in pf
    assert "netting_realized_pnl" in pf
    assert "settled_realized_pnl" in pf
    assert "equity" in pf
    assert "equity_change" in pf

    # 4 pairs netted: (4*40 + 4*70) = 440 cost vs 400 payout -> -40 realized netting
    assert pf["netting_realized_pnl"] == -40
    assert pf["settled_realized_pnl"] == 0
    assert pf["realized_pnl"] == -40
    assert pf["fees_paid"] > 0
    # Exact reconciliation identity with fee-inclusive per-position unrealized_pnl:
    # open_position_fees = cost_paid_total - cost_total are already deducted inside unrealized_pnl
    open_fees = sum(p["cost_paid_total"] - p["cost_total"] for p in pf["positions"])
    assert pf["equity_change"] == (
        pf["settled_realized_pnl"]
        + pf["netting_realized_pnl"]
        + pf["unrealized_pnl"]
        - (pf["fees_paid"] - open_fees)
    )
    assert pf["equity"] - pf["total_deposits"] == pf["equity_change"]

    # Counts object exposes true DB totals distinct from capped list lengths
    counts = pf.get("counts")
    assert counts is not None
    assert counts["open_positions"] == 1
    assert counts["open_orders"] == 0
    assert counts["orders_total"] == 2
    assert counts["trades_total"] == 2
    assert counts["ledger_total"] >= 4
    assert counts["settled_total"] == 0
