"""Launch markets & Rwanda market supply seed. Figures checked 28 December 2026."""
import datetime as dt
import json
import time
from pathlib import Path

from . import db, engine, lifecycle, market_copy
from .platform.db import dialect
from .sources import rpl_official

CATEGORIES = (
    "Economy",
    "Sports",
    "Weather & farming",
    "Finance",
    "Companies",
    "Tech & business",
    "Culture",
)
KIGALI = dt.timezone(dt.timedelta(hours=2))
LOCALE_DIRECTORY = Path(__file__).resolve().parent.parent / "esekoko-brand" / "locales"

VOID = " If the source publishes nothing that settles this by 60 days after closing, the market is void."
VOID_CPI_15D = " If the source publishes nothing that settles this by 15 days after expected publication, the market is void."

DEC_2026_CPI_CLOSES = "2027-01-08T23:59:00"
DEC_2026_CPI_EXPECTED_PUB = "2027-01-10T10:00:00"
CPI_ANCHOR_TITLE = "Will urban inflation for December 2026 be above 21.5%?"
CPI_EVENT_TITLE = "What will NISR Urban CPI year-on-year inflation be for December 2026?"

CPI_BUCKETS = [
    (
        "Will NISR Urban CPI year-on-year inflation for December 2026 be 22.0% or below?",
        "YES if NISR's first-published annual Urban CPI (Feb 2014=100, not Rural or Overall) "
        "for December 2026 is 22.0% or below (<= 22.0%).",
        "lte",
        22.0,
        None,
    ),
    (
        "Will NISR Urban CPI year-on-year inflation for December 2026 be between 22.1% and 23.5%?",
        "YES if NISR's first-published annual Urban CPI (Feb 2014=100, not Rural or Overall) "
        "for December 2026 is strictly above 22.0% and at or below 23.5% (22.0% < x <= 23.5%).",
        "between_oc",
        22.0,
        23.5,
    ),
    (
        "Will NISR Urban CPI year-on-year inflation for December 2026 be above 23.5%?",
        "YES if NISR's first-published annual Urban CPI (Feb 2014=100, not Rural or Overall) "
        "for December 2026 is strictly above 23.5% (> 23.5%).",
        "gt",
        23.5,
        None,
    ),
]

DRAFT_LAUNCH_TITLES = frozenset({
    "Will BNR raise its policy rate at its first 2027 decision?",
    "Will APR FC win the 2026-27 Rwanda Premier League?",
    "Will Rayon Sports win the 2026-27 Rwanda Premier League?",
    "Will another club win the 2026-27 Rwanda Premier League?",
    "Will annual urban food inflation for January 2027 be below 35%?",
})

with (LOCALE_DIRECTORY / "market-titles.json").open(encoding="utf-8") as file:
    MARKET_TITLES = {row["en"]: row for row in json.load(file) if "en" in row}
with (LOCALE_DIRECTORY / "market-rules.json").open(encoding="utf-8") as file:
    MARKET_RULES = {row["en_title"]: row for row in json.load(file) if "en_title" in row}

LAUNCH = [
    ("Economy", CPI_ANCHOR_TITLE,
     "YES if NISR's annual urban CPI change for December 2026 is strictly above 21.5% "
     "(November 2026 was 21.5%). First published figure counts.",
     "NISR Consumer Price Index", DEC_2026_CPI_CLOSES),
    ("Economy", "Will BNR raise its policy rate at its first 2027 decision?",
     "YES if the first Monetary Policy Committee decision announced in 2027 sets the Central Bank Rate "
     "strictly above 9.50% p.a. Trading is halted before the announcement (08:00 CAT).",
     "National Bank of Rwanda", "2027-02-23T08:00:00"),
    ("Economy", "Will the dollar cost more than RWF 1,500 on 31 March 2027?",
     "YES if BNR's official Average USD/RWF rate for 31 March 2027 (or the prior Kigali business day if not published) "
     "is strictly above RWF 1,500. Buying/Selling rates are excluded.",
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
    ("Finance", "Will Rwanda 91-day T-Bill average yield exceed 7.50% in Q1 2027?",
     "YES if any primary BNR 91-day Treasury Bill auction held during Q1 2027 (Jan-Mar 2027) records an official "
     "weighted average yield strictly above 7.50% per annum.",
     "BNR Treasury Bill Auction", "2027-03-29"),
    ("Companies", "Will BK Group PLC (BOK) close above RWF 760 on the RSE by 31 March 2027?",
     "YES if Bank of Kigali Group PLC (ticker: BOK) posts an official daily closing share price strictly above RWF 760 "
     "on the Rwanda Stock Exchange equity board on or before 31 March 2027.",
     "Rwanda Stock Exchange", "2027-03-31"),
]

# Official 2026-27 Rwanda Premier League 3-way matchday events (from rwandapremierleague.rw Matchweek 16)
RPL_MATCHDAY_EVENTS = [
    {
        "event_title": "Rwanda Premier League: Al Hilal SC vs Gorilla FC (8 Jan 2027)",
        "provider_ref": "rpl:442",
        "matchweek": 16,
        "home": "AL HILAL SC",
        "away": "GORILLA FC",
        "kickoff": "2027-01-08T16:00:00",
        "markets": [
            ("home_win", "Will Al Hilal SC defeat Gorilla FC?"),
            ("draw", "Will Al Hilal SC vs Gorilla FC end in a draw?"),
            ("away_win", "Will Gorilla FC defeat Al Hilal SC?"),
        ],
    },
    {
        "event_title": "Rwanda Premier League: Kiyovu Sports vs Mukura VS (8 Jan 2027)",
        "provider_ref": "rpl:443",
        "matchweek": 16,
        "home": "KIYOVU SPORTS",
        "away": "MUKURA VS",
        "kickoff": "2027-01-08T19:00:00",
        "markets": [
            ("home_win", "Will Kiyovu Sports defeat Mukura VS?"),
            ("draw", "Will Kiyovu Sports vs Mukura VS end in a draw?"),
            ("away_win", "Will Mukura VS defeat Kiyovu Sports?"),
        ],
    },
]

# Progressive automation gates (Slice 6) — all start OFF (`auto_propose_enabled=0`)
AUTOMATION_GATES = (
    ("nisr_cpi", 6, 0),
    ("rpl_official", 20, 0),
    ("bnr_fx", 10, 0),
    ("open_meteo", 6, 0),
    ("rse", 6, 0),
    ("worldbank", 6, 0),
    ("culture_feed", 6, 0),
    ("bnr_cbr", 999, 1),
    ("rpl_champion", 999, 1),
)

CULTURE_EVENTS = [
    {
        "title": "Oscar Winner: Best Picture (99th Academy Awards)",
        "description": "Mutually exclusive outcomes for Best Picture winner at the 99th Academy Awards (test market data).",
        "description_rw": "Ibisubizo bitabangikana ku filime nziza mu bihembo bya Oscars (amakuru yo kugerageza).",
        "description_fr": "Issues mutuellement exclusives pour le meilleur film aux Oscars (données de test).",
        "mutually_exclusive": True,
        "closes": "2027-03-14T22:00:00",
        "source": "Official Awards Ceremony (Culture Feed — Test Data)",
        "metadata": {
            "topic": "awards",
            "subtopic": "oscars",
            "frequency": "annual",
            "featured": True,
            "is_test_data": True,
        },
        "series_code": "GLOBAL.CULTURE.AWARDS",
        "period": "2027",
        "unit": "winner",
        "markets": [
            (
                "The Odyssey",
                "Will The Odyssey win Best Picture at the 2027 Academy Awards?",
                "YES if The Odyssey is officially announced as Best Picture winner at the 99th Academy Awards. Test market using Culture Feed snapshot.",
                "eq",
                1.0,
            ),
            (
                "Sinners",
                "Will Sinners win Best Picture at the 2027 Academy Awards?",
                "YES if Sinners is officially announced as Best Picture winner at the 99th Academy Awards. Test market using Culture Feed snapshot.",
                "eq",
                2.0,
            ),
            (
                "Hamnet",
                "Will Hamnet win Best Picture at the 2027 Academy Awards?",
                "YES if Hamnet is officially announced as Best Picture winner at the 99th Academy Awards. Test market using Culture Feed snapshot.",
                "eq",
                3.0,
            ),
            (
                "Another film",
                "Will another film win Best Picture at the 2027 Academy Awards?",
                "YES if any film other than The Odyssey, Sinners, or Hamnet wins Best Picture at the 99th Academy Awards. Test market using Culture Feed snapshot.",
                "eq",
                4.0,
            ),
        ],
    },
    {
        "title": "Burna Boy: Highest daily YouTube view count (January 2027)",
        "description": "Daily peak global YouTube view milestones tracked via Culture Feed (test data).",
        "description_rw": "Indebwa nyinshi za Burna Boy kuri YouTube ku munsi muri Mutarama 2027 (amakuru yo kugerageza).",
        "description_fr": "Records quotidiens de vues YouTube pour Burna Boy en janvier 2027 (données de test).",
        "mutually_exclusive": False,
        "closes": "2027-01-31T23:59:00",
        "source": "YouTube Global Music Charts (Culture Feed — Test Data)",
        "metadata": {
            "topic": "music",
            "subtopic": "music-charts",
            "frequency": "daily",
            "is_test_data": True,
        },
        "series_code": "GLOBAL.CULTURE.MUSIC_VIEWS",
        "period": "2027-01",
        "unit": "M views",
        "markets": [
            (
                "Above 14M",
                "Will Burna Boy surpass 14M daily global YouTube views in January 2027?",
                "YES if Burna Boy records strictly above 14.0M global daily views on YouTube Charts at any point in January 2027. Test market using Culture Feed snapshot.",
                "gt",
                14.0,
            ),
            (
                "Above 14.5M",
                "Will Burna Boy surpass 14.5M daily global YouTube views in January 2027?",
                "YES if Burna Boy records strictly above 14.5M global daily views on YouTube Charts at any point in January 2027. Test market using Culture Feed snapshot.",
                "gt",
                14.5,
            ),
        ],
    },
    {
        "title": "Remain · Rotten Tomatoes score",
        "description": "Tomatometer critic review score thresholds upon opening weekend (test data).",
        "description_rw": "Amanota y'abanyamakuru ba Rotten Tomatoes ku filime Remain (amakuru yo kugerageza).",
        "description_fr": "Seuils de score critique Tomatometer pour Remain (données de test).",
        "mutually_exclusive": False,
        "closes": "2027-02-15T23:59:00",
        "source": "Rotten Tomatoes Tomatometer (Culture Feed — Test Data)",
        "metadata": {
            "topic": "movies",
            "subtopic": "rotten-tomatoes",
            "frequency": "weekly",
            "is_test_data": True,
        },
        "series_code": "GLOBAL.CULTURE.ROTTEN_TOMATOES",
        "period": "2027-W07",
        "unit": "%",
        "markets": [
            (
                "Above 65",
                "Will Remain score above 65% on Rotten Tomatoes?",
                "YES if the verified Tomatometer critic score for Remain is strictly above 65% at snapshot close. Test market using Culture Feed snapshot.",
                "gt",
                65.0,
            ),
            (
                "Above 70",
                "Will Remain score above 70% on Rotten Tomatoes?",
                "YES if the verified Tomatometer critic score for Remain is strictly above 70% at snapshot close. Test market using Culture Feed snapshot.",
                "gt",
                70.0,
            ),
        ],
    },
    {
        "title": "How many views will the #1 streaming movie have this week?",
        "description": "Global weekly #1 streaming movie view milestones (test data).",
        "description_rw": "Indebwa z'amafilime ya mbere mu cyumweru ku isi (amakuru yo kugerageza).",
        "description_fr": "Vues mondiales hebdomadaires du film #1 en streaming (données de test).",
        "mutually_exclusive": False,
        "closes": "2027-01-17T23:59:00",
        "source": "Streaming Charts / Box Office (Culture Feed — Test Data)",
        "metadata": {
            "topic": "movies",
            "subtopic": "movie-charts",
            "frequency": "weekly",
            "is_test_data": True,
        },
        "series_code": "GLOBAL.CULTURE.MOVIE_CHARTS",
        "period": "2027-W02",
        "unit": "M views",
        "markets": [
            (
                "At least 18 million",
                "Will the #1 streaming movie reach at least 18M weekly views?",
                "YES if the global weekly #1 streaming movie achieves at least 18.0M views for the reported week. Test market using Culture Feed snapshot.",
                "gte",
                18.0,
            ),
            (
                "At least 15 million",
                "Will the #1 streaming movie reach at least 15M weekly views?",
                "YES if the global weekly #1 streaming movie achieves at least 15.0M views for the reported week. Test market using Culture Feed snapshot.",
                "gte",
                15.0,
            ),
        ],
    },
    {
        "title": "TIME's Person of the Year 2027",
        "description": "Annual TIME Person of the Year selection (test data).",
        "description_rw": "Umuntu w'umwaka wa TIME 2027 (amakuru yo kugerageza).",
        "description_fr": "Personnalité de l'année 2027 selon TIME (données de test).",
        "mutually_exclusive": True,
        "closes": "2027-12-08T23:59:00",
        "source": "TIME Magazine (Culture Feed — Test Data)",
        "metadata": {
            "topic": "people",
            "subtopic": "people",
            "frequency": "annual",
            "is_test_data": True,
        },
        "series_code": "GLOBAL.CULTURE.AWARDS",
        "period": "2027-TIME",
        "unit": "winner",
        "markets": [
            (
                "AI / Tech Leader",
                "Will TIME name an AI or tech leader Person of the Year 2027?",
                "YES if TIME Magazine names an AI concept or technology executive as Person of the Year for 2027. Test market data.",
                "eq",
                1.0,
            ),
            (
                "World Leader",
                "Will TIME name a head of state Person of the Year 2027?",
                "YES if TIME Magazine names a sitting head of state or government as Person of the Year for 2027. Test market data.",
                "eq",
                2.0,
            ),
        ],
    },
]

CULTURE_SINGLES = [
    (
        "Will Kigali Film & Arts Festival 2027 surpass 25,000 attendees?",
        "YES if official organizers report strictly more than 25,000 total attendees for Kigali Film & Arts Festival 2027. Test market linked to RWA.CULTURE.FESTIVAL.",
        "Kigali Cultural Calendar (Culture Feed — Test Data)",
        "2027-07-31T23:59:00",
        {"topic": "art", "subtopic": "festivals", "frequency": "annual", "is_test_data": True},
        ("RWA.CULTURE.FESTIVAL", "2027", "gt", 25000.0, None, "attendees"),
    ),
    (
        "Will GTA VI release on console before October 2027?",
        "YES if Grand Theft Auto VI launches commercially on PlayStation 5 or Xbox Series X|S before 1 October 2027. Test market data.",
        "Publisher Release Disclosures (Culture Feed — Test Data)",
        "2027-09-30T23:59:00",
        {"topic": "video-games", "subtopic": "releases", "frequency": "annual", "is_test_data": True},
        ("GLOBAL.CULTURE.GAMING", "2027-Q3", "gte", 1.0, None, "M copies"),
    ),
    (
        "Will the top global TV series exceed 40M hours watched this week?",
        "YES if the #1 ranked streaming TV series logs strictly above 40.0M weekly hours watched. Test market linked to GLOBAL.CULTURE.TELEVISION.",
        "TV Streaming Charts (Culture Feed — Test Data)",
        "2027-01-24T23:59:00",
        {"topic": "television", "subtopic": "tv-charts", "frequency": "weekly", "is_test_data": True},
        ("GLOBAL.CULTURE.TELEVISION", "2027-W03", "gt", 40.0, None, "M hours"),
    ),
    (
        "Will a Rwandan artist surpass 1M monthly streams on Spotify in Q1 2027?",
        "YES if at least one Rwandan solo recording artist records strictly above 1.0M monthly listeners/streams reported in Culture Feed for Q1 2027. Test market data.",
        "Music Streaming Charts (Culture Feed — Test Data)",
        "2027-03-31T23:59:00",
        {"topic": "music", "subtopic": "music-charts", "frequency": "monthly", "is_test_data": True},
        ("GLOBAL.CULTURE.MUSIC_VIEWS", "2027-Q1-RWA", "gt", 1.0, None, "M views"),
    ),
]

LAUNCH_OBSERVATION_LINKS = {
    "Will BNR raise its policy rate at its first 2027 decision?": ("RWA.MACRO.BNR.CBR", "2027-Q1", "gt", 9.50, None, "pct_pa"),
    "Will the dollar cost more than RWF 1,500 on 31 March 2027?": ("RWA.FX.USD.RWF.AVG", "2027-03-31", "gt", 1500.0, None, "rwf_per_usd"),
    "Will Kigali's March-May 2027 rains be above normal?": ("RWA.WEATHER.KIGALI.RAIN.MM", "2027-MAM", "gt", 380.0, None, "mm"),
    "Will a new company list shares on the RSE before July 2027?": ("RWA.RSE.LISTINGS", "2027-H1", "gt", 10.0, None, "count"),
    "Will RDB report higher registered investment for 2026 than for 2025?": ("RWA.RDB.INVESTMENT", "2026", "gt", 3200.0, None, "usd_millions"),
    "Will Rwanda 91-day T-Bill average yield exceed 7.50% in Q1 2027?": ("RWA.FIN.TBILL.91D", "2027-Q1", "gt", 7.50, None, "pct_pa"),
    "Will BK Group PLC (BOK) close above RWF 760 on the RSE by 31 March 2027?": ("RWA.RSE.BOK", "2027-03-31", "gt", 760.0, None, "rwf"),
}


def _parse_kigali_iso(day_or_dt):
    parsed = dt.datetime.fromisoformat(day_or_dt)
    if "T" not in day_or_dt and " " not in day_or_dt:
        parsed = parsed.replace(hour=0, minute=0, second=0)
    return parsed.replace(tzinfo=KIGALI).timestamp()


def _ensure_observation_link(con, market_id, series_code, period, comparison, threshold_value, upper_threshold_value, unit):
    existing = con.execute(
        "SELECT id FROM market_links WHERE market_id=? AND series_code=? LIMIT 1",
        (market_id, series_code),
    ).fetchone()
    if existing:
        con.execute(
            "UPDATE market_links SET comparison=?, threshold_value=?, upper_threshold_value=?, "
            "period=?, unit=?, release_type='first_published' WHERE id=?",
            (comparison, threshold_value, upper_threshold_value, period, unit, existing["id"]),
        )
        return existing["id"]
    return con.execute(
        "INSERT INTO market_links "
        "(market_id, entity_type, entity_id, outcome, series_code, period, comparison, "
        "threshold_value, upper_threshold_value, unit, release_type) "
        "VALUES (?, 'observation', 0, NULL, ?, ?, ?, ?, ?, ?, 'first_published')",
        (market_id, series_code, period, comparison, threshold_value, upper_threshold_value, unit),
    ).lastrowid


def _ensure_cpi_market_link(con, market_id, comparison, threshold_value, upper_threshold_value=None):
    return _ensure_observation_link(
        con,
        market_id,
        "RWA.CPI.URBAN.YOY",
        "2026-12",
        comparison,
        threshold_value,
        upper_threshold_value,
        "pct_yoy",
    )


def _market_has_live_activity(con, market_id):
    open_orders = con.execute(
        "SELECT COUNT(*) FROM orders WHERE market_id=? AND status='open'",
        (market_id,),
    ).fetchone()[0]
    live_positions = con.execute(
        "SELECT COUNT(*) FROM positions WHERE market_id=? AND (yes>0 OR no>0)",
        (market_id,),
    ).fetchone()[0]
    return bool(open_orders or live_positions)


def _void_open_market_safely(con, market_row, reason):
    """Cancel open orders and void settle any active positions via lifecycle path instead of mutating live rows."""
    market_id = market_row["id"]
    if market_row["status"] in ("open", "paused", "scheduled", "draft"):
        lifecycle._close(con, market_row, "seed-reconcile-closed", time.time())
    engine._settle_market(con, market_id, "void", reason)
    lifecycle.audit(con, market_id, "seed-reconcile-voided", "closed", "voided", details={"reason": reason})


def _reconcile_existing_markets(con, dec_closes, dec_expected_pub, dec_latest_det):
    """Safely enforce draft status & Dec 2026 CPI schedule on pre-existing databases."""
    for title in DRAFT_LAUNCH_TITLES:
        row = con.execute("SELECT * FROM markets WHERE title=?", (title,)).fetchone()
        if not row or row["status"] in ("draft", "settled", "voided"):
            continue
        if _market_has_live_activity(con, row["id"]):
            _void_open_market_safely(con, row, "Pre-pilot market moved to draft via lifecycle void path")
        else:
            prev_status = row["status"]
            con.execute("UPDATE markets SET status='draft' WHERE id=?", (row["id"],))
            lifecycle.audit(con, row["id"], "seed-moved-to-draft", prev_status, "draft", details={})

    anchor = con.execute("SELECT * FROM markets WHERE title=?", (CPI_ANCHOR_TITLE,)).fetchone()
    if anchor:
        _ensure_cpi_market_link(con, anchor["id"], "gt", 21.5, None)
        needs_schedule = (
            abs((anchor["closes_at"] or 0) - dec_closes) > 1.0
            or anchor["expected_publication_at"] is None
            or abs((anchor["latest_determination_at"] or 0) - dec_latest_det) > 1.0
            or "60 days" in (anchor["rules"] or "")
        )
        if needs_schedule and anchor["status"] not in ("settled", "voided"):
            if _market_has_live_activity(con, anchor["id"]):
                _void_open_market_safely(con, anchor, "CPI anchor schedule superseded before Slice 2")
            else:
                base_rules = (
                    "YES if NISR's annual urban CPI change for December 2026 is strictly above 21.5% "
                    "(November 2026 was 21.5%). First published figure counts." + VOID_CPI_15D
                )
                rule_tr = MARKET_RULES.get(CPI_ANCHOR_TITLE, {})
                con.execute(
                    "UPDATE markets SET closes_at=?, expected_publication_at=?, latest_determination_at=?, "
                    "rules=?, rules_rw=?, rules_en=?, rules_fr=? WHERE id=?",
                    (
                        dec_closes,
                        dec_expected_pub,
                        dec_latest_det,
                        base_rules,
                        rule_tr.get("rw", base_rules),
                        rule_tr.get("en", base_rules),
                        rule_tr.get("fr", base_rules),
                        anchor["id"],
                    ),
                )
                lifecycle.audit(
                    con,
                    anchor["id"],
                    "seed-cpi-schedule-updated",
                    anchor["status"],
                    anchor["status"],
                    details={"closes_at": dec_closes, "expected_publication_at": dec_expected_pub},
                )


def insert(con, category, title, rules, source, closes_at, event_id=None, *,
           status="open", open_at=0, expected_publication_at=None,
           latest_determination_at=None, delay_policy="Follow the published market rules.",
           revision_policy="Use the first official publication unless the rules say otherwise.",
           cancellation_policy="Void if the event is cancelled and the rules do not define another outcome.",
           title_translations=None, rule_translations=None,
           short_label_translations=None, wording_translations=None,
           outcome_key=None, wording_reviewed=0, real_money_eligible=0, auto_wording=True):
    created = time.time()
    latest_determination_at = latest_determination_at or closes_at + 60 * 86400
    title_translations = title_translations if title_translations is not None else (
        MARKET_TITLES.get(title, {"rw": title, "en": title, "fr": title}))
    if rule_translations is None:
        rule_tr = MARKET_RULES.get(title)
        if rule_tr:
            rule_translations = rule_tr
        else:
            rule_translations = {
                "en": rules,
                "fr": f"OUI si les conditions du marché sont remplies pour: {title}. {rules}",
                "rw": f"YEGO niba amabwiriza y'isoko yubahirijwe kuri: {title}. {rules}",
            }
    localized_title = {
        locale: (
            title_translations[locale]
            if (title_translations is not None and locale in title_translations and title_translations[locale] is not None)
            else title
        )
        for locale in db.LOCALES
    }
    if not localized_title["en"]:
        localized_title["en"] = title
    localized_rules = {
        locale: (
            rule_translations[locale]
            if (rule_translations is not None and locale in rule_translations and rule_translations[locale] is not None)
            else ""
        )
        for locale in db.LOCALES
    }
    if not localized_rules["en"]:
        localized_rules["en"] = rules
    sl_tr = short_label_translations or {}
    preserve_empty_draft_locales = (
        status == "draft"
        and rule_translations is not None
        and not localized_rules["fr"].strip()
        and not localized_rules["rw"].strip()
    )
    if auto_wording:
        derived_wording = market_copy.binary_market_wording(
            title_en=localized_title["en"],
            title_fr=localized_title["fr"] or localized_title["en"],
            title_rw=localized_title["rw"] or localized_title["en"],
            short_label_en=sl_tr.get("en", ""),
            short_label_fr=sl_tr.get("fr", ""),
            short_label_rw=sl_tr.get("rw", ""),
            rules_en=localized_rules["en"],
            rules_fr=localized_rules["fr"],
            rules_rw=localized_rules["rw"],
        )
        if not preserve_empty_draft_locales:
            localized_rules["fr"] = derived_wording["rules_fr"]
            localized_rules["rw"] = derived_wording["rules_rw"]
    else:
        derived_wording = {
            "short_label_en": sl_tr.get("en", "") or None,
            "short_label_fr": sl_tr.get("fr", "") or None,
            "short_label_rw": sl_tr.get("rw", "") or None,
            "yes_label_en": None, "yes_label_fr": None, "yes_label_rw": None,
            "no_label_en": None, "no_label_fr": None, "no_label_rw": None,
            "yes_condition_en": None, "yes_condition_fr": None, "yes_condition_rw": None,
            "no_condition_en": None, "no_condition_fr": None, "no_condition_rw": None,
        }
    if wording_translations:
        for k, v in wording_translations.items():
            if v:
                derived_wording[k] = v
    market_id = con.execute(
        "INSERT INTO markets (event_id, category, title, title_rw, title_en, title_fr, "
        "rules, rules_rw, rules_en, rules_fr, source, closes_at, created, status, "
        "open_at, expected_publication_at, latest_determination_at, delay_policy, revision_policy, "
        "cancellation_policy, outcome_key, short_label_en, short_label_fr, short_label_rw, "
        "yes_label_en, yes_label_fr, yes_label_rw, no_label_en, no_label_fr, no_label_rw, "
        "yes_condition_en, yes_condition_fr, yes_condition_rw, "
        "no_condition_en, no_condition_fr, no_condition_rw, wording_reviewed, real_money_eligible) "
        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (event_id, category, title, localized_title["rw"], localized_title["en"],
         localized_title["fr"], rules, localized_rules["rw"], localized_rules["en"],
         localized_rules["fr"], source, closes_at, created, status, open_at,
         expected_publication_at, latest_determination_at, delay_policy, revision_policy,
         cancellation_policy, outcome_key,
         derived_wording["short_label_en"], derived_wording["short_label_fr"], derived_wording["short_label_rw"],
         derived_wording["yes_label_en"], derived_wording["yes_label_fr"], derived_wording["yes_label_rw"],
         derived_wording["no_label_en"], derived_wording["no_label_fr"], derived_wording["no_label_rw"],
         derived_wording["yes_condition_en"], derived_wording["yes_condition_fr"], derived_wording["yes_condition_rw"],
         derived_wording["no_condition_en"], derived_wording["no_condition_fr"], derived_wording["no_condition_rw"],
         int(bool(wording_reviewed)), int(bool(real_money_eligible)))).lastrowid
    con.execute(
        "INSERT INTO market_audit (market_id, action, from_status, to_status, details, created) "
        "VALUES (?,'created',NULL,?,'{}',?)", (market_id, status, created))
    for content_type in ("title", "rules"):
        for locale in db.LOCALES:
            con.execute(
                "INSERT INTO translation_reviews (locale,content_key,reviewed,updated) "
                "VALUES (?,?,?,?) "
                "ON CONFLICT (locale, content_key) DO NOTHING",
                (locale, f"market.{market_id}.{content_type}", int(locale == "en"), created),
            )
    return market_id


def _ensure_automation_gates(con):
    now = time.time()
    for source_key, req, always_manual in AUTOMATION_GATES:
        con.execute(
            "INSERT INTO source_automation_gates "
            "(source_key,auto_propose_enabled,manual_confirmations_count,required_confirmations,"
            "shadow_parity_days,always_manual,consecutive_errors,last_error,updated) "
            "VALUES (?,0,0,?,0,?,0,NULL,?) "
            "ON CONFLICT (source_key) DO NOTHING",
            (source_key, req, always_manual, now),
        )


def _seed_rpl_matchday_supply(con):
    now = time.time()
    team_ids = rpl_official.seed_rpl_teams(con)
    for spec in RPL_MATCHDAY_EVENTS:
        kickoff_ts = _parse_kigali_iso(spec["kickoff"])
        latest_det = kickoff_ts + rpl_official.POSTPONEMENT_WINDOW_SECONDS
        exp_pub = kickoff_ts + 3 * 3600
        game_row = con.execute(
            "SELECT id FROM games WHERE sport='football' AND provider_ref=?",
            (spec["provider_ref"],),
        ).fetchone()
        if not game_row:
            game_id = con.execute(
                "INSERT INTO games (sport,league,provider_ref,home_team_id,away_team_id,"
                "home_team_name,away_team_name,start_time,status,status_text,"
                "season,matchweek,regulation_only,last_updated,updated,freshness) "
                "VALUES ('football','rwanda-premier-league',?,?,?,?,?,?,'upcoming','Scheduled',"
                "'2026-27',?,1,?,?,'fresh')",
                (
                    spec["provider_ref"],
                    team_ids.get(spec["home"]),
                    team_ids.get(spec["away"]),
                    spec["home"],
                    spec["away"],
                    kickoff_ts,
                    spec["matchweek"],
                    now,
                    now,
                ),
            ).lastrowid
        else:
            game_id = game_row["id"]

        ev_title = spec["event_title"]
        ev_row = con.execute("SELECT id FROM events WHERE title=?", (ev_title,)).fetchone()
        if not ev_row:
            ev_tr = MARKET_TITLES.get(ev_title, {})
            ev_desc = "Official 90m+stoppage mutually exclusive 3-way Rwanda Premier League match outcome."
            ev_id = con.execute(
                "INSERT INTO events (category,title,title_rw,title_en,title_fr,description,"
                "description_rw,description_en,description_fr,mutually_exclusive,created) "
                "VALUES (?,?,?,?,?,?,?,?,?,1,?)",
                (
                    "Sports",
                    ev_title,
                    ev_tr.get("rw", ev_title),
                    ev_title,
                    ev_tr.get("fr", ev_title),
                    ev_desc,
                    "Ibisubizo bitabangikana by'umukino wa Rwanda Premier League mu minota 90 n'inyongera.",
                    ev_desc,
                    "Issues mutuellement exclusives du match de Rwanda Premier League (90 min + temps additionnel).",
                    now,
                ),
            ).lastrowid
            for content_type in ("title", "description"):
                for locale in db.LOCALES:
                    con.execute(
                        "INSERT INTO translation_reviews (locale,content_key,reviewed,updated) "
                        "VALUES (?,?,?,?) "
                        "ON CONFLICT (locale, content_key) DO NOTHING",
                        (locale, f"event.{ev_id}.{content_type}", int(locale == "en"), now),
                    )
        else:
            ev_id = ev_row["id"]

        for outcome_key, m_title in spec["markets"]:
            m_row = con.execute("SELECT id FROM markets WHERE title=?", (m_title,)).fetchone()
            if not m_row:
                rpl_wording = market_copy.rpl_market_copy(
                    outcome_key, spec["home"], spec["away"], "FERWAFA / Rwanda Premier League"
                )
                r_tr = MARKET_RULES.get(m_title, {})
                en_rules = r_tr.get("en", rpl_wording["rules_en"])
                rule_tr = {
                    "en": en_rules,
                    "fr": r_tr.get("fr", rpl_wording["rules_fr"]),
                    "rw": r_tr.get("rw", rpl_wording["rules_rw"]),
                }
                mid = insert(
                    con,
                    "Sports",
                    m_title,
                    en_rules,
                    "FERWAFA / Rwanda Premier League",
                    kickoff_ts,
                    event_id=ev_id,
                    status="open",
                    expected_publication_at=exp_pub,
                    latest_determination_at=latest_det,
                    rule_translations=rule_tr,
                    wording_translations=rpl_wording,
                    outcome_key=outcome_key,
                    wording_reviewed=0,
                    real_money_eligible=0,
                )
            else:
                mid = m_row["id"]
                con.execute("UPDATE markets SET event_id=? WHERE id=?", (ev_id, mid))
            link = con.execute(
                "SELECT id FROM market_links WHERE market_id=? AND entity_type='game' AND entity_id=?",
                (mid, game_id),
            ).fetchone()
            if not link:
                con.execute(
                    "INSERT INTO market_links (market_id,entity_type,entity_id,outcome) "
                    "VALUES (?,'game',?,?)",
                    (mid, game_id, outcome_key),
                )


def _seed_culture_markets(con):
    now = time.time()
    ev_cols = dialect.table_columns(con, "events")
    m_cols = dialect.table_columns(con, "markets")
    has_ev_meta = "metadata_json" in ev_cols
    has_m_meta = "metadata_json" in m_cols

    for spec in CULTURE_EVENTS:
        ev_title = spec["title"]
        closes_ts = _parse_kigali_iso(spec["closes"])
        meta_json = json.dumps(spec["metadata"], sort_keys=True)
        ev_row = con.execute("SELECT id FROM events WHERE title=?", (ev_title,)).fetchone()
        if not ev_row:
            ev_tr = MARKET_TITLES.get(ev_title, {})
            if has_ev_meta:
                ev_id = con.execute(
                    "INSERT INTO events (category,title,title_rw,title_en,title_fr,description,"
                    "description_rw,description_en,description_fr,mutually_exclusive,metadata_json,created) "
                    "VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
                    (
                        "Culture",
                        ev_title,
                        ev_tr.get("rw", ev_title),
                        ev_title,
                        ev_tr.get("fr", ev_title),
                        spec["description"],
                        spec.get("description_rw", spec["description"]),
                        spec["description"],
                        spec.get("description_fr", spec["description"]),
                        int(bool(spec["mutually_exclusive"])),
                        meta_json,
                        now,
                    ),
                ).lastrowid
            else:
                ev_id = con.execute(
                    "INSERT INTO events (category,title,title_rw,title_en,title_fr,description,"
                    "description_rw,description_en,description_fr,mutually_exclusive,created) "
                    "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                    (
                        "Culture",
                        ev_title,
                        ev_tr.get("rw", ev_title),
                        ev_title,
                        ev_tr.get("fr", ev_title),
                        spec["description"],
                        spec.get("description_rw", spec["description"]),
                        spec["description"],
                        spec.get("description_fr", spec["description"]),
                        int(bool(spec["mutually_exclusive"])),
                        now,
                    ),
                ).lastrowid
            for content_type in ("title", "description"):
                for locale in db.LOCALES:
                    con.execute(
                        "INSERT INTO translation_reviews (locale,content_key,reviewed,updated) "
                        "VALUES (?,?,?,?) "
                        "ON CONFLICT (locale, content_key) DO NOTHING",
                        (locale, f"event.{ev_id}.{content_type}", int(locale == "en"), now),
                    )
        else:
            ev_id = ev_row["id"]
            if has_ev_meta:
                con.execute("UPDATE events SET metadata_json=? WHERE id=?", (meta_json, ev_id))

        for short_label, m_title, m_rules, cmp_op, tv in spec["markets"]:
            m_row = con.execute("SELECT id FROM markets WHERE title=?", (m_title,)).fetchone()
            if not m_row:
                mid = insert(
                    con,
                    "Culture",
                    m_title,
                    m_rules + VOID,
                    spec["source"],
                    closes_ts,
                    event_id=ev_id,
                    status="open",
                    expected_publication_at=closes_ts + 3600,
                    latest_determination_at=closes_ts + 15 * 86400,
                    short_label_translations={"en": short_label, "fr": short_label, "rw": short_label},
                    outcome_key="culture_outcome",
                    wording_reviewed=0,
                    real_money_eligible=0,
                )
            else:
                mid = m_row["id"]
                con.execute("UPDATE markets SET event_id=? WHERE id=?", (ev_id, mid))
            if has_m_meta:
                con.execute("UPDATE markets SET metadata_json=? WHERE id=?", (meta_json, mid))
            _ensure_observation_link(
                con, mid, spec["series_code"], spec["period"], cmp_op, tv, None, spec["unit"]
            )

    for m_title, m_rules, m_source, day, meta, link in CULTURE_SINGLES:
        closes_ts = _parse_kigali_iso(day)
        meta_json = json.dumps(meta, sort_keys=True)
        m_row = con.execute("SELECT id FROM markets WHERE title=?", (m_title,)).fetchone()
        if not m_row:
            mid = insert(
                con,
                "Culture",
                m_title,
                m_rules + VOID,
                m_source,
                closes_ts,
                status="open",
                expected_publication_at=closes_ts + 3600,
                latest_determination_at=closes_ts + 15 * 86400,
                wording_reviewed=0,
                real_money_eligible=0,
            )
        else:
            mid = m_row["id"]
        if has_m_meta:
            con.execute("UPDATE markets SET metadata_json=? WHERE id=?", (meta_json, mid))
        sc, per, cmp_op, tv, uv, unit = link
        _ensure_observation_link(con, mid, sc, per, cmp_op, tv, uv, unit)


def markets(path):
    dec_closes = _parse_kigali_iso(DEC_2026_CPI_CLOSES)
    dec_expected_pub = _parse_kigali_iso(DEC_2026_CPI_EXPECTED_PUB)
    dec_latest_det = dec_expected_pub + 15 * 86400

    con = db.connect(path)
    with db.tx(con):
        if not con.execute("SELECT 1 FROM markets").fetchone():
            for category, title, rules, source, day in LAUNCH:
                closes = _parse_kigali_iso(day)
                is_anchor_cpi = title == CPI_ANCHOR_TITLE
                status = "draft" if title in DRAFT_LAUNCH_TITLES else "open"
                market_id = insert(
                    con,
                    category,
                    title,
                    rules + (VOID_CPI_15D if is_anchor_cpi else VOID),
                    source,
                    closes,
                    status=status,
                    expected_publication_at=dec_expected_pub if is_anchor_cpi else None,
                    latest_determination_at=dec_latest_det if is_anchor_cpi else None,
                    real_money_eligible=0,
                )
                if is_anchor_cpi:
                    _ensure_cpi_market_link(con, market_id, "gt", 21.5, None)
        else:
            _reconcile_existing_markets(con, dec_closes, dec_expected_pub, dec_latest_det)

        # Ensure additional LAUNCH categories/markets (e.g. Finance / Companies) exist cleanly on upgrades
        for category, title, rules, source, day in LAUNCH:
            existing_m = con.execute("SELECT id FROM markets WHERE title=?", (title,)).fetchone()
            if not existing_m:
                closes = _parse_kigali_iso(day)
                status = "draft" if title in DRAFT_LAUNCH_TITLES else "open"
                mid = insert(
                    con,
                    category,
                    title,
                    rules + (VOID_CPI_15D if title == CPI_ANCHOR_TITLE else VOID),
                    source,
                    closes,
                    status=status,
                    real_money_eligible=0,
                )
            else:
                mid = existing_m["id"]
            if title in LAUNCH_OBSERVATION_LINKS:
                sc, per, cmp_op, tv, uv, unit = LAUNCH_OBSERVATION_LINKS[title]
                _ensure_observation_link(con, mid, sc, per, cmp_op, tv, uv, unit)

        # Keep Rwanda Premier League Season Champion event inserted first for localization test expectations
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
                        "INSERT INTO translation_reviews (locale,content_key,reviewed,updated) "
                        "VALUES (?,?,?,?) "
                        "ON CONFLICT (locale, content_key) DO NOTHING",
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
                insert(con, values[0], values[1], values[2] + VOID,
                       values[3], closes, event_id, status="draft", real_money_eligible=0)
            else:
                con.execute("UPDATE markets SET event_id=? WHERE id=?", (event_id, row["id"]))

        # Calibrated Dec 2026 CPI Mutually Exclusive 3-Bucket Event (active Slice 2 pilot)
        cpi_event = con.execute("SELECT id FROM events WHERE title=?", (CPI_EVENT_TITLE,)).fetchone()
        if not cpi_event:
            cpi_desc = "Mutually exclusive Urban CPI YoY % outcomes for December 2026."
            cpi_tr = MARKET_TITLES.get(CPI_EVENT_TITLE, {})
            cpi_event_id = con.execute(
                "INSERT INTO events (category,title,title_rw,title_en,title_fr,description,"
                "description_rw,description_en,description_fr,mutually_exclusive,created) "
                "VALUES (?,?,?,?,?,?,?,?,?,1,?)",
                (
                    "Economy",
                    CPI_EVENT_TITLE,
                    cpi_tr.get("rw", CPI_EVENT_TITLE),
                    CPI_EVENT_TITLE,
                    cpi_tr.get("fr", CPI_EVENT_TITLE),
                    cpi_desc,
                    "Ibisubizo bitabangikana by'izamuka ry'ibiciro mu mijyi mu Ukuboza 2026.",
                    cpi_desc,
                    "Issues mutuellement exclusives de l'IPC urbain annuel pour décembre 2026.",
                    time.time(),
                ),
            ).lastrowid
            for content_type in ("title", "description"):
                for locale in db.LOCALES:
                    con.execute(
                        "INSERT INTO translation_reviews (locale,content_key,reviewed,updated) "
                        "VALUES (?,?,?,?) "
                        "ON CONFLICT (locale, content_key) DO NOTHING",
                        (locale, f"event.{cpi_event_id}.{content_type}", int(locale == "en"), time.time()),
                    )
        else:
            cpi_event_id = cpi_event["id"]
            con.execute("UPDATE events SET mutually_exclusive=1 WHERE id=?", (cpi_event_id,))

        for title, rules, comparison, low_val, high_val in CPI_BUCKETS:
            existing = con.execute("SELECT id FROM markets WHERE title=?", (title,)).fetchone()
            if not existing:
                if high_val is not None:
                    sl_tr = {"en": f"{low_val:g}% – {high_val:g}%", "fr": f"{low_val:g} % – {high_val:g} %", "rw": f"{low_val:g}% – {high_val:g}%"}
                elif comparison == "lte":
                    sl_tr = {"en": f"<= {low_val:g}%", "fr": f"<= {low_val:g} %", "rw": f"<= {low_val:g}%"}
                else:
                    sl_tr = {"en": f"> {low_val:g}%", "fr": f"> {low_val:g} %", "rw": f"> {low_val:g}%"}
                market_id = insert(
                    con,
                    "Economy",
                    title,
                    rules + VOID_CPI_15D,
                    "NISR Consumer Price Index",
                    dec_closes,
                    event_id=cpi_event_id,
                    status="open",
                    expected_publication_at=dec_expected_pub,
                    latest_determination_at=dec_latest_det,
                    short_label_translations=sl_tr,
                    outcome_key="bucket",
                    real_money_eligible=0,
                )
            else:
                market_id = existing["id"]
                con.execute("UPDATE markets SET event_id=? WHERE id=?", (cpi_event_id, market_id))
            _ensure_cpi_market_link(con, market_id, comparison, low_val, high_val)

        # RPL teams, canonical external_ids, and 3-way matchday events (Slice 3)
        _seed_rpl_matchday_supply(con)

        # Culture test events & markets (Kalshi-inspired Culture category)
        _seed_culture_markets(con)

        # Slice 6 automation gate baseline
        _ensure_automation_gates(con)
    con.close()
