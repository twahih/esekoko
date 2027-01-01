"""Export and import reviewed UI and market-content translations."""
import argparse
import csv
import json
import os
import tempfile
import time
from pathlib import Path

from . import db

ROOT = Path(__file__).resolve().parent.parent
LOCALES = ROOT / "esekoko-brand" / "locales"
CSV_FIELDS = ("content_key", "locale", "text", "reviewed")
DB_CONTENT = {
    "market": {
        "title": ("markets", "title"),
        "rules": ("markets", "rules"),
    },
    "event": {
        "title": ("events", "title"),
        "description": ("events", "description"),
    },
    "clarification": {
        "text": ("market_clarifications", "text"),
    },
}


def _open_database(path):
    con = db.connect(path)
    mode_row = con.execute("SELECT value FROM meta WHERE key='mode'").fetchone()
    mode = mode_row["value"] if mode_row else "play"
    con.close()
    db.init(path, mode)
    return db.connect(path)


def _reviewed(con, locale, content_key, default):
    row = con.execute(
        "SELECT reviewed FROM translation_reviews WHERE locale=? AND content_key=?",
        (locale, content_key),
    ).fetchone()
    return bool(row["reviewed"]) if row else default


def _review_key(database_key):
    entity, row_id, content_type = database_key.split(":")
    return f"{entity}.{row_id}.{content_type}"


def _rows(con):
    for locale in db.LOCALES:
        path = LOCALES / f"{locale}.json"
        with path.open(encoding="utf-8") as file:
            content = json.load(file)
        needs_review = set(content.get("_meta", {}).get("needsReview", []))
        for key, text in content.items():
            if isinstance(text, str):
                yield (f"ui:{key}", locale, text, int(locale == "en" or key not in needs_review))

    for filename, prefix, value_key in (
        ("market-titles.json", "seed-title", "title"),
        ("market-rules.json", "seed-rules", "rules"),
    ):
        with (LOCALES / filename).open(encoding="utf-8") as file:
            values = json.load(file)
        for index, item in enumerate(values):
            for locale in db.LOCALES:
                key = f"{prefix}:{index}"
                default_reviewed = locale == "en"
                yield (
                    key,
                    locale,
                    item.get(locale, ""),
                    int(_reviewed(con, locale, key, default_reviewed)),
                )

    months_path = LOCALES / "months.rw.json"
    with months_path.open(encoding="utf-8") as file:
        for index, text in enumerate(json.load(file)):
            key = f"month:{index}"
            yield (
                key,
                "rw",
                text,
                int(_reviewed(con, "rw", key, False)),
            )

    for entity, fields in DB_CONTENT.items():
        table = next(iter(fields.values()))[0]
        columns = sorted({f"{base}_{locale}" for _, base in fields.values() for locale in db.LOCALES})
        records = con.execute(
            f"SELECT id,{','.join(columns)} FROM {table} ORDER BY id"
        ).fetchall()
        for record in records:
            for content_type, (_, field) in fields.items():
                content_key = f"{entity}:{record['id']}:{content_type}"
                review_key = _review_key(content_key)
                for locale in db.LOCALES:
                    column = f"{field}_{locale}"
                    text = record[column]
                    yield (
                        f"db:{content_key}",
                        locale,
                        text or "",
                        int(_reviewed(con, locale, review_key, locale == "en")),
                    )


def export_csv(database, output):
    con = _open_database(database)
    try:
        with Path(output).open("w", encoding="utf-8-sig", newline="") as file:
            writer = csv.writer(file)
            writer.writerow(CSV_FIELDS)
            writer.writerows(_rows(con))
    finally:
        con.close()


def _load_json(path, cache):
    if path not in cache:
        with path.open(encoding="utf-8") as file:
            cache[path] = json.load(file)
    return cache[path]


def _parse_record(record):
    key = record["content_key"]
    locale = record["locale"]
    if locale not in db.LOCALES:
        raise ValueError(f"Unsupported locale {locale!r} in {key}")
    reviewed_text = record["reviewed"].strip().lower()
    if reviewed_text not in ("0", "1", "false", "true", "no", "yes"):
        raise ValueError(f"Invalid reviewed value for {key}: {record['reviewed']!r}")
    reviewed = int(reviewed_text in ("1", "true", "yes"))
    text = record["text"]
    if reviewed and not text.strip():
        raise ValueError(f"Reviewed translation is empty: {key} ({locale})")
    return key, locale, text, reviewed


def _apply_static(key, locale, text, reviewed, cache, reviews):
    if key.startswith("ui:"):
        name = key[3:]
        path = LOCALES / f"{locale}.json"
        content = _load_json(path, cache)
        if name not in content or not isinstance(content[name], str):
            raise ValueError(f"Unknown UI string {name!r}")
        content[name] = text
        needs_review = set(content.get("_meta", {}).get("needsReview", []))
        if locale != "en":
            if reviewed:
                needs_review.discard(name)
            else:
                needs_review.add(name)
            content.setdefault("_meta", {})["needsReview"] = sorted(needs_review)
        return

    for prefix, filename in (
        ("seed-title:", "market-titles.json"),
        ("seed-rules:", "market-rules.json"),
    ):
        if key.startswith(prefix):
            index = int(key[len(prefix):])
            path = LOCALES / filename
            items = _load_json(path, cache)
            if index < 0 or index >= len(items):
                raise ValueError(f"Unknown seed translation row {index}")
            items[index][locale] = text
            items[index].setdefault("_meta", {}).setdefault("needsReview", [])
            flags = set(items[index]["_meta"]["needsReview"])
            if reviewed:
                flags.discard(locale)
            else:
                flags.add(locale)
            items[index]["_meta"]["needsReview"] = sorted(flags)
            reviews.append((locale, key, reviewed))
            return

    if key.startswith("month:"):
        index = int(key.split(":", 1)[1])
        if locale != "rw":
            raise ValueError("Month names are only exported for Kinyarwanda")
        path = LOCALES / "months.rw.json"
        months = _load_json(path, cache)
        if index < 0 or index >= len(months):
            raise ValueError(f"Unknown month translation row {index}")
        months[index] = text
        reviews.append((locale, key, reviewed))
        return

    if key.startswith("db:"):
        return

    raise ValueError(f"Unknown translation key {key!r}")


def _apply_database(con, key, locale, text, reviewed):
    parts = key.split(":")
    if len(parts) != 3 or parts[0] not in DB_CONTENT:
        raise ValueError(f"Invalid database translation key {key!r}")
    entity, row_id_text, content_type = parts
    if content_type not in DB_CONTENT[entity]:
        raise ValueError(f"Unknown database content type in {key!r}")
    try:
        row_id = int(row_id_text)
    except ValueError as error:
        raise ValueError(f"Invalid database row ID in {key!r}") from error
    table, base_field = DB_CONTENT[entity][content_type]
    localized_field = f"{base_field}_{locale}"
    review_key = _review_key(key)
    row = con.execute(f"SELECT id FROM {table} WHERE id=?", (row_id,)).fetchone()
    if not row:
        raise ValueError(f"Database translation target no longer exists: {key}")
    if locale == "en":
        con.execute(
            f"UPDATE {table} SET {localized_field}=?,{base_field}=? WHERE id=?",
            (text, text, row_id),
        )
    else:
        con.execute(
            f"UPDATE {table} SET {localized_field}=? WHERE id=?",
            (text, row_id),
        )
    con.execute(
        "INSERT INTO translation_reviews (locale,content_key,reviewed,updated) VALUES (?,?,?,?) "
        "ON CONFLICT(locale,content_key) DO UPDATE SET reviewed=excluded.reviewed,updated=excluded.updated",
        (locale, review_key, reviewed, time.time()),
    )


def _write_json_files(cache):
    for path, content in cache.items():
        temporary = None
        try:
            with tempfile.NamedTemporaryFile(
                "w", encoding="utf-8", newline="\n", dir=path.parent, delete=False,
                prefix=f".{path.name}.",
            ) as file:
                temporary = Path(file.name)
                json.dump(content, file, ensure_ascii=False, indent=2)
                file.write("\n")
            os.replace(temporary, path)
        finally:
            if temporary and temporary.exists():
                temporary.unlink()


def import_csv(database, source):
    with Path(source).open(encoding="utf-8-sig", newline="") as file:
        reader = csv.DictReader(file)
        if reader.fieldnames is None or not set(CSV_FIELDS).issubset(reader.fieldnames):
            raise ValueError(f"CSV must include columns: {', '.join(CSV_FIELDS)}")
        records = [_parse_record(record) for record in reader]

    con = _open_database(database)
    cache = {}
    review_updates = []
    try:
        for key, locale, text, reviewed in records:
            _apply_static(key, locale, text, reviewed, cache, review_updates)
        with db.tx(con):
            for key, locale, text, reviewed in records:
                if key.startswith("db:"):
                    _apply_database(con, key[3:], locale, text, reviewed)
            for locale, key, reviewed in review_updates:
                con.execute(
                    "INSERT INTO translation_reviews (locale,content_key,reviewed,updated) VALUES (?,?,?,?) "
                    "ON CONFLICT(locale,content_key) DO UPDATE SET reviewed=excluded.reviewed,updated=excluded.updated",
                    (locale, key, reviewed, time.time()),
                )
        _write_json_files(cache)
    finally:
        con.close()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    export_parser = commands.add_parser("export", help="Export translations to CSV")
    export_parser.add_argument("--db", required=True, help="SQLite database path")
    export_parser.add_argument("--output", required=True, help="CSV file path")
    import_parser = commands.add_parser("import", help="Import edited translation CSV")
    import_parser.add_argument("--db", required=True, help="SQLite database path")
    import_parser.add_argument("--input", required=True, help="CSV file path")
    args = parser.parse_args()
    if args.command == "export":
        export_csv(args.db, args.output)
    else:
        import_csv(args.db, args.input)


if __name__ == "__main__":
    main()
