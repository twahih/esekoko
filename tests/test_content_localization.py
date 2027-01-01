import time

from app import db, seed


def test_existing_market_event_and_clarification_content_is_backfilled(tmp_path):
    path = str(tmp_path / "localized.db")
    db.init(path, "play")
    seed.markets(path)
    con = db.connect(path)
    market = con.execute(
        "SELECT id,title FROM markets WHERE title=?",
        ("Will urban inflation for December 2026 be above 21.5%?",),
    ).fetchone()
    event = con.execute("SELECT id,title FROM events LIMIT 1").fetchone()
    with db.tx(con):
        con.execute(
            "UPDATE markets SET title_rw=NULL,title_en=NULL,title_fr=NULL,"
            "rules_rw=NULL,rules_en=NULL,rules_fr=NULL WHERE id=?",
            (market["id"],),
        )
        con.execute(
            "UPDATE events SET title_rw=NULL,title_en=NULL,title_fr=NULL,"
            "description_rw=NULL,description_en=NULL,description_fr=NULL WHERE id=?",
            (event["id"],),
        )
        clarification_id = con.execute(
            "INSERT INTO market_clarifications (market_id,author_id,text,created) "
            "VALUES (?,1,'The existing clarification is preserved.',?)",
            (market["id"], time.time()),
        ).lastrowid
        con.execute(
            "UPDATE market_clarifications SET text_rw=NULL,text_en=NULL,text_fr=NULL WHERE id=?",
            (clarification_id,),
        )
    con.close()

    db.init(path, "play")
    con = db.connect(path)
    migrated_market = con.execute("SELECT * FROM markets WHERE id=?", (market["id"],)).fetchone()
    migrated_event = con.execute("SELECT * FROM events WHERE id=?", (event["id"],)).fetchone()
    migrated_clarification = con.execute(
        "SELECT * FROM market_clarifications WHERE id=?", (clarification_id,)
    ).fetchone()
    assert migrated_market["title"] == market["title"]
    assert migrated_market["title_rw"] == "Ese izamuka ry'ibiciro mu mijyi mu Ukuboza 2026 rizarenga 21.5%?"
    assert "igihembwe" not in migrated_market["rules_rw"]
    assert "strictly above 21.5%" in migrated_market["rules_en"]
    assert "dépasse strictement 21,5 %" in migrated_market["rules_fr"]
    assert migrated_event["title_rw"] == "Ni iyihe kipe izatwara shampiyona y'u Rwanda ya 2026-27?"
    assert migrated_event["description_en"] == "Mutually exclusive champion outcomes."
    assert migrated_clarification["text"] == "The existing clarification is preserved."
    assert migrated_clarification["text_rw"] == migrated_clarification["text"]
    assert con.execute(
        "SELECT reviewed FROM translation_reviews WHERE locale='rw' AND content_key=?",
        (f"market.{market['id']}.rules",),
    ).fetchone()["reviewed"] == 0
    con.close()


def test_empty_translation_drafts_survive_database_restart(tmp_path):
    path = str(tmp_path / "draft.db")
    db.init(path, "play")
    con = db.connect(path)
    with db.tx(con):
        market_id = seed.insert(
            con,
            "Economy",
            "Will the new draft remain untranslated?",
            "Yes only if the published value meets the exact threshold.",
            "National Statistics Institute",
            time.time() + 3600,
            status="draft",
            title_translations={"rw": "", "en": "Will the new draft remain untranslated?", "fr": ""},
            rule_translations={
                "rw": "",
                "en": "Yes only if the published value meets the exact threshold.",
                "fr": "",
            },
        )
    con.close()

    db.init(path, "play")
    con = db.connect(path)
    row = con.execute("SELECT title_rw,title_fr,rules_rw,rules_fr FROM markets WHERE id=?",
                      (market_id,)).fetchone()
    assert tuple(row) == ("", "", "", "")
    con.close()
