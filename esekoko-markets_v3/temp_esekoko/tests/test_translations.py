import csv
import json

from app import db, seed, translations


def _write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False), encoding="utf-8")


def test_translation_csv_exports_content_and_imports_reviews(tmp_path, monkeypatch):
    locale_dir = tmp_path / "locales"
    locale_dir.mkdir()
    for locale in db.LOCALES:
        _write_json(locale_dir / f"{locale}.json", {
            "home.title": f"Home {locale}",
            "_meta": {"needsReview": ["home.title"] if locale != "en" else []},
        })
    _write_json(locale_dir / "market-titles.json", [
        {"en": "Seed title", "rw": "Umutwe", "fr": "Titre"},
    ])
    _write_json(locale_dir / "market-rules.json", [
        {"en_title": "Seed title", "en": "Rules", "rw": "Amategeko", "fr": "Règles"},
    ])
    _write_json(locale_dir / "months.rw.json", ["Mutarama"])
    monkeypatch.setattr(translations, "LOCALES", locale_dir)

    database = str(tmp_path / "translations.db")
    db.init(database, "play")
    seed.markets(database)
    con = db.connect(database)
    market_id = con.execute(
        "SELECT id FROM markets WHERE title='Will urban inflation for December 2026 be above 21.5%?'"
    ).fetchone()["id"]
    con.close()

    export_path = tmp_path / "export.csv"
    translations.export_csv(database, export_path)
    with export_path.open(encoding="utf-8-sig", newline="") as file:
        rows = list(csv.DictReader(file))
    assert any(row["content_key"] == "ui:home.title" for row in rows)
    assert any(row["content_key"] == "seed-rules:0" and row["reviewed"] == "0" for row in rows)
    assert any(row["content_key"] == f"db:market:{market_id}:title" for row in rows)

    import_path = tmp_path / "import.csv"
    with import_path.open("w", encoding="utf-8", newline="") as file:
        writer = csv.DictWriter(file, fieldnames=translations.CSV_FIELDS)
        writer.writeheader()
        writer.writerows([
            {
                "content_key": "ui:home.title",
                "locale": "rw",
                "text": "Umutwe wagenzuwe",
                "reviewed": "1",
            },
            {
                "content_key": f"db:market:{market_id}:title",
                "locale": "fr",
                "text": "Question traduite",
                "reviewed": "1",
            },
        ])
    translations.import_csv(database, import_path)

    rw_content = json.loads((locale_dir / "rw.json").read_text(encoding="utf-8"))
    assert rw_content["home.title"] == "Umutwe wagenzuwe"
    assert "home.title" not in rw_content["_meta"]["needsReview"]
    con = db.connect(database)
    assert con.execute("SELECT title_fr FROM markets WHERE id=?", (market_id,)).fetchone()[0] == "Question traduite"
    assert con.execute(
        "SELECT reviewed FROM translation_reviews WHERE locale='fr' AND content_key=?",
        (f"market.{market_id}.title",),
    ).fetchone()[0] == 1
    con.close()
