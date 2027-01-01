"""Regression tests for SportScore sync (no auto-markets) and duplicate data-source protection."""
import time
import pytest
from fastapi.testclient import TestClient

from app import db, main as m
from app.config import Settings
from app.sources import sportscore


def _setup_owner(tmp_path):
    db_path = str(tmp_path / "sources_bug.db")
    s = Settings(
        db_path=db_path,
        mode="play",
        csrf_required=0,
        connector_secret_key="test-secret-key-with-at-least-32-chars",
    )
    app = m.create_app(s)
    client = TestClient(app)
    r = client.post("/api/register", json={
        "name": "Owner",
        "phone": "0782221111",
        "password": "Password123!",
        "adult": True,
    })
    assert r.status_code == 200, r.text
    con = db.connect(db_path)
    sec = m.totp_secret()
    con.execute(
        "UPDATE users SET is_admin=1, admin_role='super_admin', totp_secret=?, totp_enabled=1 "
        "WHERE phone='250782221111'",
        (sec,),
    )
    con.commit()
    con.close()
    login = client.post("/api/admin/login", json={
        "phone": "250782221111",
        "password": "Password123!",
        "totp_code": m.totp_code(sec),
    })
    assert login.status_code == 200, login.text
    headers = {"Authorization": f"Bearer {login.json()['session_token']}"}
    return app, client, db_path, headers


def test_sportscore_scheduled_full_sync_does_not_auto_create_nba_markets(tmp_path, monkeypatch):
    app, client, db_path, headers = _setup_owner(tmp_path)
    future_ts = int(time.time()) + 86400
    fixtures_payload = {
        "matches": [
            {
                "home": "Boston Celtics",
                "away": "Miami Heat",
                "home_score": None,
                "away_score": None,
                "status": "upcoming",
                "status_text": "Scheduled",
                "time": time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime(future_ts)),
                "url": "/basketball/match/miami-heat-vs-boston-celtics/",
                "competition_slug": "national-basketball-association",
                "home_slug": "boston-celtics",
                "away_slug": "miami-heat",
            },
            {
                "home": "Los Angeles Lakers",
                "away": "Denver Nuggets",
                "home_score": "114",
                "away_score": "108",
                "status": "finished",
                "status_text": "Final",
                "time": time.strftime("%Y-%m-%dT%H:%M:%S+00:00", time.gmtime(time.time() - 7200)),
                "url": "/basketball/match/denver-nuggets-vs-los-angeles-lakers/",
                "competition_slug": "national-basketball-association",
                "home_slug": "los-angeles-lakers",
                "away_slug": "denver-nuggets",
            },
        ]
    }
    monkeypatch.setattr(sportscore, "fixtures", lambda day, slug="national-basketball-association", **kwargs: fixtures_payload)
    monkeypatch.setattr(sportscore, "live", lambda **kwargs: {"matches": []})
    monkeypatch.setattr(sportscore, "standings", lambda slug="national-basketball-association", **kwargs: {"tables": []})

    con = db.connect(db_path)
    con.execute("UPDATE meta SET value='1' WHERE key='liquidity_bot_enabled'")
    con.commit()
    before_markets = con.execute("SELECT COUNT(*) FROM markets").fetchone()[0]
    before_events = con.execute("SELECT COUNT(*) FROM events").fetchone()[0]
    before_links = con.execute("SELECT COUNT(*) FROM market_links").fetchone()[0]

    created = client.post("/api/admin/data-sources", json={
        "source_key": "sportscore",
        "name": "SportScore NBA",
        "enabled": True,
        "config": {"competition_slug": "national-basketball-association"},
        "request_limit": 3000,
    }, headers=headers)
    assert created.status_code == 200, created.text
    source_id = created.json()["id"]

    # Skip live job temporarily so lifespan triggers scheduled-full immediately
    con.execute("UPDATE sync_jobs SET next_run=? WHERE source_id=? AND job_type='live'", (time.time() + 3600, source_id))
    con.execute("UPDATE sync_jobs SET next_run=0 WHERE source_id=? AND job_type='full'", (source_id,))
    con.commit()

    with TestClient(app):
        deadline = time.time() + 5.0
        while time.time() < deadline:
            full_done = con.execute(
                "SELECT 1 FROM sync_runs WHERE source_id=? AND job_type='scheduled-full' LIMIT 1",
                (source_id,),
            ).fetchone()
            if full_done:
                break
            time.sleep(0.05)

    games = con.execute(
        "SELECT id, status, source_key FROM games WHERE sport='basketball' "
        "AND league='national-basketball-association'"
    ).fetchall()
    assert len(games) == 2
    # Neither connecting nor syncing SportScore may auto-create markets, events, or links!
    after_markets = con.execute("SELECT COUNT(*) FROM markets").fetchone()[0]
    after_events = con.execute("SELECT COUNT(*) FROM events").fetchone()[0]
    after_links = con.execute("SELECT COUNT(*) FROM market_links").fetchone()[0]
    assert after_markets == before_markets, f"Expected no auto-created markets, got {after_markets - before_markets}"
    assert after_events == before_events, f"Expected no auto-created events, got {after_events - before_events}"
    assert after_links == before_links, f"Expected no auto-created market links, got {after_links - before_links}"
    assert all(g["source_key"] == "sportscore" for g in games)
    con.close()


def test_duplicate_data_source_rejected_at_api_and_db_level(tmp_path):
    app, client, db_path, headers = _setup_owner(tmp_path)
    with client:
        first = client.post("/api/admin/data-sources", json={
            "source_key": "sportscore",
            "name": "SportScore NBA",
            "enabled": False,
            "config": {"competition_slug": "national-basketball-association"},
            "request_limit": 3000,
        }, headers=headers)
        assert first.status_code == 200, first.text
        source_id = first.json()["id"]

        dup = client.post("/api/admin/data-sources", json={
            "source_key": "sportscore",
            "name": "SportScore NBA Copy",
            "enabled": False,
            "config": {"competition_slug": "national-basketball-association"},
            "request_limit": 3000,
        }, headers=headers)
        assert dup.status_code == 409, f"Expected 409 Conflict for duplicate source_key, got {dup.status_code}: {dup.text}"

        # Updating the existing source must still succeed
        upd = client.put(f"/api/admin/data-sources/{source_id}", json={
            "source_key": "sportscore",
            "name": "SportScore NBA Updated",
            "enabled": False,
            "config": {"competition_slug": "national-basketball-association"},
            "request_limit": 2500,
        }, headers=headers)
        assert upd.status_code == 200, upd.text

        # Adding a different source type must still succeed
        other = client.post("/api/admin/data-sources", json={
            "source_key": "rpl_official",
            "name": "Rwanda Premier League",
            "enabled": False,
            "config": {},
            "request_limit": 500,
        }, headers=headers)
        assert other.status_code == 200, other.text

        # DB constraint must also reject a direct duplicate insert
        con = db.connect(db_path)
        now = time.time()
        with pytest.raises(Exception):
            con.execute(
                "INSERT INTO data_sources "
                "(source_key,name,enabled,config_encrypted,health,request_limit,created,updated) "
                "VALUES ('sportscore','Raw Dup',0,'{}','unknown',100,?,?)",
                (now, now),
            )
            con.commit()
        con.rollback()
        con.close()


def test_migration_32_dedupes_existing_duplicate_data_sources(tmp_path):
    from app import migrations
    db_path = str(tmp_path / "dedupe_sources.db")
    db.init(db_path, "play")
    con = db.connect(db_path)
    # Remove migration 32 record & index temporarily to simulate a legacy DB with duplicate data_sources
    con.execute("DROP INDEX IF EXISTS ux_data_sources_source_key")
    con.execute("DELETE FROM schema_migrations WHERE version=32")
    now = time.time()
    dup1 = con.execute(
        "INSERT INTO data_sources (source_key,name,enabled,config_encrypted,health,request_limit,created,updated) "
        "VALUES ('sportscore','Disabled Dup',0,'{}','unknown',3000,?,?)",
        (now, now),
    ).lastrowid
    keep = con.execute(
        "INSERT INTO data_sources (source_key,name,enabled,config_encrypted,health,request_limit,created,updated) "
        "VALUES ('sportscore','Enabled Main',1,'{}','healthy',3000,?,?)",
        (now + 1, now + 1),
    ).lastrowid
    con.execute(
        "INSERT INTO sync_jobs (source_id,job_type,schedule_seconds,next_run) VALUES (?,'live',900,?)",
        (dup1, now),
    )
    con.execute(
        "INSERT INTO sync_runs (source_id,job_type,started,ended,outcome,requests_used,records_changed) "
        "VALUES (?,'manual',?,?,'success',1,2)",
        (dup1, now, now + 1),
    )
    con.commit()

    migrations.run(con)
    rows = con.execute("SELECT id, name, enabled FROM data_sources WHERE source_key='sportscore'").fetchall()
    assert len(rows) == 1
    assert rows[0]["id"] == keep
    assert rows[0]["name"] == "Enabled Main"
    assert con.execute("SELECT COUNT(*) FROM sync_jobs WHERE source_id=?", (keep,)).fetchone()[0] == 1
    assert con.execute("SELECT COUNT(*) FROM sync_runs WHERE source_id=?", (keep,)).fetchone()[0] == 1
    con.close()


def test_public_nba_endpoints_only_return_games_with_published_markets(tmp_path):
    db_path = str(tmp_path / "public_nba_filter.db")
    app = m.create_app(Settings(
        db_path=db_path,
        mode="play",
        connector_secret_key="test-secret-key-with-at-least-32-chars",
        csrf_required=0,
    ))
    con = db.connect(db_path)
    now = time.time()
    future = "2027-01-10T01:00:00+00:00"
    with db.tx(con):
        unlinked_id = con.execute(
            "INSERT INTO games (sport,league,provider_ref,status,start_time,home_team_name,away_team_name,last_updated,freshness,updated,source_key) "
            "VALUES ('basketball','national-basketball-association','unlinked-game','upcoming',?,'Boston Celtics','Chicago Bulls',?,'fresh',?,'sportscore')",
            (future, now, now),
        ).lastrowid
        draft_id = con.execute(
            "INSERT INTO games (sport,league,provider_ref,status,start_time,home_team_name,away_team_name,last_updated,freshness,updated,source_key) "
            "VALUES ('basketball','national-basketball-association','draft-game','upcoming',?,'Miami Heat','New York Knicks',?,'fresh',?,'sportscore')",
            (future, now, now),
        ).lastrowid
        open_id = con.execute(
            "INSERT INTO games (sport,league,provider_ref,status,start_time,home_team_name,away_team_name,last_updated,freshness,updated,source_key) "
            "VALUES ('basketball','national-basketball-association','open-game','upcoming',?,'Detroit Pistons','New Orleans Pelicans',?,'fresh',?,'sportscore')",
            (future, now, now),
        ).lastrowid
        draft_market = con.execute(
            "INSERT INTO markets (category,title,title_rw,title_en,title_fr,rules,rules_rw,rules_en,rules_fr,source,closes_at,status,created) "
            "VALUES ('Sports','Draft','Draft','Draft','Draft','R','R','R','R','NBA',?,'draft',?)",
            (now + 86400, now),
        ).lastrowid
        con.execute(
            "INSERT INTO market_links (market_id,entity_type,entity_id,outcome) VALUES (?,'game',?,'home')",
            (draft_market, draft_id),
        )
        open_market = con.execute(
            "INSERT INTO markets (category,title,title_rw,title_en,title_fr,rules,rules_rw,rules_en,rules_fr,source,closes_at,status,created) "
            "VALUES ('Sports','Open','Open','Open','Open','R','R','R','R','NBA',?,'open',?)",
            (now + 86400, now),
        ).lastrowid
        con.execute(
            "INSERT INTO market_links (market_id,entity_type,entity_id,outcome) VALUES (?,'game',?,'home')",
            (open_market, open_id),
        )
    con.close()

    assert TestClient(app).get("/api/nba/games").status_code == 401
    pub = TestClient(app)
    assert pub.post("/api/register", json={"phone": "0781000301", "name": "Reader", "password": "password1", "adult": True}).status_code == 200
    res = pub.get("/api/nba/games")
    assert res.status_code == 200, res.text
    returned_ids = [g["id"] for g in res.json()["games"]]
    assert returned_ids == [open_id], f"Expected only published game {open_id}, got {returned_ids}"
    assert res.json()["games"][0]["market"]["id"] == open_market

    assert pub.get(f"/api/nba/games/{unlinked_id}").status_code == 404
    assert pub.get(f"/api/nba/games/{draft_id}").status_code == 404
    detail = pub.get(f"/api/nba/games/{open_id}")
    assert detail.status_code == 200
    assert detail.json()["market"]["id"] == open_market

    # Finished game with draft-only market must remain draft and hidden publicly
    con = db.connect(db_path)
    with db.tx(con):
        fin_draft_gid = con.execute(
            "INSERT INTO games (sport,league,provider_ref,status,start_time,home_team_name,away_team_name,last_updated,freshness,updated,source_key) "
            "VALUES ('basketball','national-basketball-association','fin-draft-game','finished',?,'LAL','BOS',?,'final',?,'sportscore')",
            (future, now, now),
        ).lastrowid
        fin_draft_mid = con.execute(
            "INSERT INTO markets (category,title,title_rw,title_en,title_fr,rules,rules_rw,rules_en,rules_fr,source,closes_at,status,created) "
            "VALUES ('Sports','FinDraft','FinDraft','FinDraft','FinDraft','R','R','R','R','NBA',?,'draft',?)",
            (now + 86400, now),
        ).lastrowid
        con.execute(
            "INSERT INTO market_links (market_id,entity_type,entity_id,outcome) VALUES (?,'game',?,'home')",
            (fin_draft_mid, fin_draft_gid),
        )
    con.close()
    # Rebooting app triggers sync_nba_games / close_or_pause_game_market
    app2 = m.create_app(Settings(
        db_path=db_path,
        mode="play",
        connector_secret_key="test-secret-key-with-at-least-32-chars",
        csrf_required=0,
    ))
    pub2 = TestClient(app2)
    assert pub2.post("/api/login", json={"phone": "0781000301", "password": "password1"}).status_code == 200
    con = db.connect(db_path)
    assert con.execute("SELECT status FROM markets WHERE id=?", (fin_draft_mid,)).fetchone()["status"] == "draft"
    con.close()
    assert [g["id"] for g in pub2.get("/api/nba/games").json()["games"]] == [open_id]
    assert pub2.get(f"/api/nba/games/{fin_draft_gid}").status_code == 404


def test_public_rpl_endpoint_only_returns_matches_with_published_markets(tmp_path):
    db_path = str(tmp_path / "public_rpl_filter.db")
    app = m.create_app(Settings(
        db_path=db_path,
        mode="play",
        connector_secret_key="test-secret-key-with-at-least-32-chars",
        csrf_required=0,
    ))
    con = db.connect(db_path)
    now = time.time()
    future = "2027-01-12T13:00:00+00:00"
    with db.tx(con):
        unlinked_id = con.execute(
            "INSERT INTO games (sport,league,provider_ref,status,start_time,home_team_name,away_team_name,last_updated,freshness,updated,source_key) "
            "VALUES ('football','rwanda-premier-league','rpl-unlinked','upcoming',?,'APR FC','Rayon Sports',?,'fresh',?,'rpl_official')",
            (future, now, now),
        ).lastrowid
        draft_id = con.execute(
            "INSERT INTO games (sport,league,provider_ref,status,start_time,home_team_name,away_team_name,last_updated,freshness,updated,source_key) "
            "VALUES ('football','rwanda-premier-league','rpl-draft','upcoming',?,'Police FC','AS Kigali',?,'fresh',?,'rpl_official')",
            (future, now, now),
        ).lastrowid
        draft_m = con.execute(
            "INSERT INTO markets (category,title,title_rw,title_en,title_fr,rules,rules_rw,rules_en,rules_fr,source,closes_at,status,created) "
            "VALUES ('Sports','Draft RPL','Draft RPL','Draft RPL','Draft RPL','R','R','R','R','RPL',?,'draft',?)",
            (now + 86400, now),
        ).lastrowid
        con.execute(
            "INSERT INTO market_links (market_id,entity_type,entity_id,outcome) VALUES (?,'game',?,'home_win')",
            (draft_m, draft_id),
        )
    con.close()

    assert TestClient(app).get("/api/rpl/matches").status_code == 401
    pub = TestClient(app)
    assert pub.post("/api/register", json={"phone": "0781000302", "name": "Reader", "password": "password1", "adult": True}).status_code == 200
    res = pub.get("/api/rpl/matches")
    assert res.status_code == 200, res.text
    ids = {m["id"] for m in res.json()["matches"]}
    assert unlinked_id not in ids, f"Unlinked RPL match {unlinked_id} leaked publicly"
    assert draft_id not in ids, f"Draft-only RPL match {draft_id} leaked publicly"
