"""Launch markets. Figures quoted in the rules were checked on 22 December 2026."""
import datetime as dt
import json
import time
from pathlib import Path

from . import db

CATEGORIES = ("Economy", "Sports", "Weather & farming", "Tech & business")
KIGALI = dt.timezone(dt.timedelta(hours=2))
LOCALE_DIRECTORY = Path(__file__).resolve().parent.parent / "esekoko-brand" / "locales"

VOID = " If the source publishes nothing that settles this by 60 days after closing, the market is void."

with (LOCALE_DIRECTORY / "market-titles.json").open(encoding="utf-8") as file:
    MARKET_TITLES = {row["en"]: row for row in json.load(file) if "en" in row}
with (LOCALE_DIRECTORY / "market-rules.json").open(encoding="utf-8") as file:
    MARKET_RULES = {row["en_title"]: row for row in json.load(file) if "en_title" in row}

LAUNCH = [
    ("Economy", "Will urban inflation for December 2026 be above 21.5%?",
     "YES if NISR's annual urban CPI change for December 2026 is strictly above 21.5% "
     "(November 2026 was 21.5%). First published figure counts.",
     "NISR Consumer Price Index", "2027-01-09"),
    ("Economy", "Will BNR raise its policy rate at its first 2027 decision?",
     "YES if the first Monetary Policy Committee decision announced in 2027 sets the Central Bank Rate "
     "above 9.5%. Trading is halted before the announcement.",
     "National Bank of Rwanda", "2027-02-10"),
    ("Economy", "Will the dollar cost more than RWF 1,500 on 31 March 2027?",
     "YES if BNR's average USD rate for 31 March 2027 is strictly above RWF 1,500.",
     "BNR exchange rate table", "2027-03-30"),
    ("Sports", "Will APR FC win the 2026-27 Rwanda Premier League?",
     "YES if APR FC is officially declared champion of the 2026-27 season.",
     "FERWAFA / Rwanda Premier League", "2027-05-01"),
    ("Sports", "Will Rayon Sports win the 2026-27 Rwanda Premier League?",
     "YES if Rayon Sports is officially declared champion of the 2026-27 season.",
     "FERWAFA / Rwanda Premier League", "2027-05-01"),
    ("Sports", "Will another club win the 2026-27 Rwanda Premier League?",
     "YES if a club other than APR FC or Rayon Sports is officially declared champion of the "
     "2026-27 season.", "FERWAFA / Rwanda Premier League", "2027-05-01"),
    ("Weather & farming", "Will annual urban food inflation for January 2027 be below 35%?",
     "YES if NISR's annual change in urban food and non-alcoholic beverage prices for January 2027 is "
     "strictly below 35%.", "NISR Consumer Price Index", "2027-02-09"),
    ("Weather & farming", "Will Kigali's March-May 2027 rains be above normal?",
     "YES if Meteo Rwanda's end-of-season assessment classes March-May 2027 rainfall in Kigali as above "
     "normal.", "Meteo Rwanda", "2027-03-01"),
    ("Tech & business", "Will a new company list shares on the RSE before July 2027?",
     "YES if shares of a company not listed on 22 December 2026 start trading on the Rwanda Stock "
     "Exchange by 30 June 2027. Bonds do not count.", "Rwanda Stock Exchange", "2027-06-30"),
    ("Tech & business", "Will RDB report higher registered investment for 2026 than for 2025?",
     "YES if the total value of registered investments RDB reports for 2026 is above the 2025 total "
     "given in the same publication.", "Rwanda Development Board", "2027-03-31"),
]


def insert(con, category, title, rules, source, closes_at, event_id=None, *,
           status="open", open_at=0, expected_publication_at=None,
           latest_determination_at=None, delay_policy="Follow the published market rules.",
           revision_policy="Use the first official publication unless the rules say otherwise.",
           cancellation_policy="Void if the event is cancelled and the rules do not define another outcome.",
           title_translations=None, rule_translations=None):
    created = time.time()
    latest_determination_at = latest_determination_at or closes_at + 60 * 86400
    title_translations = title_translations if title_translations is not None else (
        MARKET_TITLES.get(title, {"rw": title, "en": title, "fr": title}))
    rule_translations = rule_translations if rule_translations is not None else (
        MARKET_RULES.get(title, {"rw": rules, "en": rules, "fr": rules}))
    localized_title = {locale: title_translations.get(locale, title) for locale in db.LOCALES}
    localized_rules = {locale: rule_translations.get(locale, rules) for locale in db.LOCALES}
    market_id = con.execute(
        "INSERT INTO markets (event_id, category, title, title_rw, title_en, title_fr, "
        "rules, rules_rw, rules_en, rules_fr, source, closes_at, created, status, "
        "open_at, expected_publication_at, latest_determination_at, delay_policy, revision_policy, "
        "cancellation_policy) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (event_id, category, title, localized_title["rw"], localized_title["en"],
         localized_title["fr"], rules, localized_rules["rw"], localized_rules["en"],
         localized_rules["fr"], source, closes_at, created, status, open_at,
         expected_publication_at, latest_determination_at, delay_policy, revision_policy,
         cancellation_policy)).lastrowid
    con.execute(
        "INSERT INTO market_audit (market_id, action, from_status, to_status, details, created) "
        "VALUES (?,'created',NULL,?,'{}',?)", (market_id, status, created))
    for content_type in ("title", "rules"):
        for locale in db.LOCALES:
            con.execute(
                "INSERT OR IGNORE INTO translation_reviews (locale,content_key,reviewed,updated) "
                "VALUES (?,?,?,?)",
                (locale, f"market.{market_id}.{content_type}", int(locale == "en"), created),
            )
    return market_id


def markets(path):
    con = db.connect(path)
    with db.tx(con):
        if not con.execute("SELECT 1 FROM markets").fetchone():
            for category, title, rules, source, day in LAUNCH:
                closes = dt.datetime.fromisoformat(day).replace(hour=0, tzinfo=KIGALI).timestamp()
                insert(con, category, title, rules + VOID, source, closes)
        event_title = "Who wins the 2026-27 Rwanda Premier League?"
        event = con.execute("SELECT id FROM events WHERE title=?", (event_title,)).fetchone()
        if not event:
            event_description = "Mutually exclusive champion outcomes."
            translations = MARKET_TITLES.get(event_title, {})
            event_id = con.execute(
                "INSERT INTO events (category,title,title_rw,title_en,title_fr,description,"
                "description_rw,description_en,description_fr,mutually_exclusive,created) "
                "VALUES (?,?,?,?,?,?,?,?,?,1,?)",
                ("Sports", event_title, translations.get("rw", event_title), event_title,
                 translations.get("fr", event_title), event_description,
                 "Ibisubizo by'iri soko bisobanura ibizaba kuri shampiyona.",
                 event_description,
                 "Les résultats de ce marché portent sur le championnat.", time.time())).lastrowid
            for content_type in ("title", "description"):
                for locale in db.LOCALES:
                    con.execute(
                        "INSERT OR IGNORE INTO translation_reviews (locale,content_key,reviewed,updated) "
                        "VALUES (?,?,?,?)",
                        (locale, f"event.{event_id}.{content_type}", int(locale == "en"), time.time()),
                    )
        else:
            event_id = event["id"]
            con.execute("UPDATE events SET mutually_exclusive=1 WHERE id=?", (event_id,))
        for title in (
            "Will APR FC win the 2026-27 Rwanda Premier League?",
            "Will Rayon Sports win the 2026-27 Rwanda Premier League?",
            "Will another club win the 2026-27 Rwanda Premier League?",
        ):
            row = con.execute("SELECT id FROM markets WHERE title=?", (title,)).fetchone()
            if not row:
                values = next(item for item in LAUNCH if item[1] == title)
                closes = dt.datetime.fromisoformat(values[4]).replace(hour=0, tzinfo=KIGALI).timestamp()
                market_id = insert(con, values[0], values[1], values[2] + VOID,
                                  values[3], closes, event_id)
            else:
                market_id = row["id"]
                con.execute("UPDATE markets SET event_id=? WHERE id=?", (event_id, market_id))
    con.close()
