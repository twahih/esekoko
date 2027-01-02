"""NBA game market draft synchronization & auto-publishing helpers."""
from __future__ import annotations

import time
from typing import Any

from . import db_core as db, engine, lifecycle, market_copy, market_events
from .config import Settings
from .nba_makers import configure_nba_market_maker
from .schemas import WORDING_FIELDS
from .worker_callbacks import _game_timestamp


def game_team_names(game: Any) -> tuple[str | None, str | None]:
    home = (game["home_team_name"] or "").strip()
    away = (game["away_team_name"] or "").strip()
    return home or None, away or None


def sync_game_market_copy(con: Any, game: Any, market_id: int, start: float) -> None:
    market = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
    if not market or market["status"] in lifecycle.FINAL_STATES:
        return
    copy = market_copy.nba_market_copy(*game_team_names(game))
    title = copy["title_en"]
    rules = copy["rules_en"]
    latest = start + 48 * 60 * 60
    closes = start + 5 * 60 * 60
    expected = start + 6 * 60 * 60
    has_activity = bool(
        con.execute("SELECT 1 FROM trades WHERE market_id=? LIMIT 1", (market_id,)).fetchone()
        or con.execute(
            "SELECT 1 FROM positions WHERE market_id=? AND (yes>0 OR no>0) LIMIT 1",
            (market_id,),
        ).fetchone()
        or con.execute(
            "SELECT 1 FROM orders WHERE market_id=? AND status='open' AND remaining>0 LIMIT 1",
            (market_id,),
        ).fetchone()
    )
    values = (
        title,
        copy["title_rw"],
        title,
        copy["title_fr"],
        rules,
        copy["rules_rw"],
        rules,
        copy["rules_fr"],
        "NBA.com official final score",
        closes,
        start,
        expected,
        latest,
        "Trading pauses for postponement; an exchange operator must reopen after the provider confirms a new start. "
        "Void if the game is not played within 48 hours of its scheduled start.",
        "Use the final score shown by NBA.com; a later correction requires a new two-operator review.",
        "A cancelled game is halted and can only be reopened by an exchange operator; otherwise void under the 48-hour rule.",
    )
    current_vals = tuple(
        market[key]
        for key in (
            "title",
            "title_rw",
            "title_en",
            "title_fr",
            "rules",
            "rules_rw",
            "rules_en",
            "rules_fr",
            "source",
            "closes_at",
            "open_at",
            "expected_publication_at",
            "latest_determination_at",
            "delay_policy",
            "revision_policy",
            "cancellation_policy",
        )
    )
    desired = (*values[:9], closes, start, expected, latest, *values[13:])
    missing_wording = any(not (market[f] or "").strip() for f in WORDING_FIELDS)
    if (not has_activity and current_vals != desired) or missing_wording:
        if not has_activity and current_vals != desired:
            con.execute(
                "UPDATE markets SET title=?,title_rw=?,title_en=?,title_fr=?,rules=?,rules_rw=?,"
                "rules_en=?,rules_fr=?,source=?,closes_at=?,open_at=?,expected_publication_at=?,"
                "latest_determination_at=?,delay_policy=?,revision_policy=?,cancellation_policy=?,"
                "yes_label_en=COALESCE(NULLIF(yes_label_en,''),?),"
                "yes_label_fr=COALESCE(NULLIF(yes_label_fr,''),?),"
                "yes_label_rw=COALESCE(NULLIF(yes_label_rw,''),?),"
                "no_label_en=COALESCE(NULLIF(no_label_en,''),?),"
                "no_label_fr=COALESCE(NULLIF(no_label_fr,''),?),"
                "no_label_rw=COALESCE(NULLIF(no_label_rw,''),?),"
                "yes_condition_en=COALESCE(NULLIF(yes_condition_en,''),?),"
                "yes_condition_fr=COALESCE(NULLIF(yes_condition_fr,''),?),"
                "yes_condition_rw=COALESCE(NULLIF(yes_condition_rw,''),?),"
                "no_condition_en=COALESCE(NULLIF(no_condition_en,''),?),"
                "no_condition_fr=COALESCE(NULLIF(no_condition_fr,''),?),"
                "no_condition_rw=COALESCE(NULLIF(no_condition_rw,''),?) "
                "WHERE id=?",
                (
                    *desired,
                    copy["yes_label_en"],
                    copy["yes_label_fr"],
                    copy["yes_label_rw"],
                    copy["no_label_en"],
                    copy["no_label_fr"],
                    copy["no_label_rw"],
                    copy["yes_condition_en"],
                    copy["yes_condition_fr"],
                    copy["yes_condition_rw"],
                    copy["no_condition_en"],
                    copy["no_condition_fr"],
                    copy["no_condition_rw"],
                    market_id,
                ),
            )
            now = time.time()
            for locale in db.LOCALES:
                reviewed = int(locale != "rw")
                for content in ("title", "rules"):
                    con.execute(
                        "INSERT INTO translation_reviews (locale,content_key,reviewed,updated) "
                        "VALUES (?,?,?,?) ON CONFLICT(locale,content_key) DO UPDATE SET "
                        "reviewed=excluded.reviewed,updated=excluded.updated",
                        (locale, f"market.{market_id}.{content}", reviewed, now),
                    )
            lifecycle.audit(
                con,
                market_id,
                "nba-game-market-rules-localized",
                market["status"],
                market["status"],
                details={"source": "NBA.com", "kinyarwanda_needs_review": True},
            )
        elif missing_wording:
            con.execute(
                "UPDATE markets SET "
                "yes_label_en=COALESCE(NULLIF(yes_label_en,''),?),"
                "yes_label_fr=COALESCE(NULLIF(yes_label_fr,''),?),"
                "yes_label_rw=COALESCE(NULLIF(yes_label_rw,''),?),"
                "no_label_en=COALESCE(NULLIF(no_label_en,''),?),"
                "no_label_fr=COALESCE(NULLIF(no_label_fr,''),?),"
                "no_label_rw=COALESCE(NULLIF(no_label_rw,''),?),"
                "yes_condition_en=COALESCE(NULLIF(yes_condition_en,''),?),"
                "yes_condition_fr=COALESCE(NULLIF(yes_condition_fr,''),?),"
                "yes_condition_rw=COALESCE(NULLIF(yes_condition_rw,''),?),"
                "no_condition_en=COALESCE(NULLIF(no_condition_en,''),?),"
                "no_condition_fr=COALESCE(NULLIF(no_condition_fr,''),?),"
                "no_condition_rw=COALESCE(NULLIF(no_condition_rw,''),?) WHERE id=?",
                (
                    copy["yes_label_en"],
                    copy["yes_label_fr"],
                    copy["yes_label_rw"],
                    copy["no_label_en"],
                    copy["no_label_fr"],
                    copy["no_label_rw"],
                    copy["yes_condition_en"],
                    copy["yes_condition_fr"],
                    copy["yes_condition_rw"],
                    copy["no_condition_en"],
                    copy["no_condition_fr"],
                    copy["no_condition_rw"],
                    market_id,
                ),
            )
    elif has_activity and start + 5 * 60 * 60 > market["closes_at"]:
        con.execute("UPDATE markets SET closes_at=? WHERE id=?", (closes, market_id))
        lifecycle.audit(
            con,
            market_id,
            "nba-game-rescheduled",
            market["status"],
            market["status"],
            details={"closes_at": closes},
        )


def auto_publish_nba_market(
    con: Any,
    game: Any,
    market_id: int,
    settings: Settings,
    now: float | None = None,
) -> bool:
    now = time.time() if now is None else now
    start = _game_timestamp(game["start_time"])
    if (
        settings.mode != "play"
        or game["status"] not in ("upcoming", "scheduled")
        or start is None
        or start <= now
        or engine.nba_game_halted(game["status"], game["status_text"])
    ):
        return False
    market = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
    if not market or market["status"] != "draft":
        return False
    if any(not (market[f] or "").strip() for f in WORDING_FIELDS):
        home, away = game_team_names(game)
        if not home or not away:
            return False
        copy = market_copy.nba_market_copy(home, away)
        con.execute(
            "UPDATE markets SET "
            "yes_label_en=COALESCE(NULLIF(yes_label_en,''),?),"
            "yes_label_fr=COALESCE(NULLIF(yes_label_fr,''),?),"
            "yes_label_rw=COALESCE(NULLIF(yes_label_rw,''),?),"
            "no_label_en=COALESCE(NULLIF(no_label_en,''),?),"
            "no_label_fr=COALESCE(NULLIF(no_label_fr,''),?),"
            "no_label_rw=COALESCE(NULLIF(no_label_rw,''),?),"
            "yes_condition_en=COALESCE(NULLIF(yes_condition_en,''),?),"
            "yes_condition_fr=COALESCE(NULLIF(yes_condition_fr,''),?),"
            "yes_condition_rw=COALESCE(NULLIF(yes_condition_rw,''),?),"
            "no_condition_en=COALESCE(NULLIF(no_condition_en,''),?),"
            "no_condition_fr=COALESCE(NULLIF(no_condition_fr,''),?),"
            "no_condition_rw=COALESCE(NULLIF(no_condition_rw,''),?) WHERE id=?",
            (
                copy["yes_label_en"],
                copy["yes_label_fr"],
                copy["yes_label_rw"],
                copy["no_label_en"],
                copy["no_label_fr"],
                copy["no_label_rw"],
                copy["yes_condition_en"],
                copy["yes_condition_fr"],
                copy["yes_condition_rw"],
                copy["no_condition_en"],
                copy["no_condition_fr"],
                copy["no_condition_rw"],
                market_id,
            ),
        )
    configure_nba_market_maker(con, market_id, 50)
    con.execute(
        "UPDATE markets SET status='open', "
        "open_at=CASE WHEN open_at IS NULL OR open_at<=0 THEN ? ELSE open_at END "
        "WHERE id=? AND status='draft'",
        (now, market_id),
    )
    lifecycle.audit(
        con,
        market_id,
        "nba-game-market-auto-published",
        "draft",
        "open",
        details={
            "game_id": game["id"],
            "fair_price": 50,
            "start_time": game["start_time"],
        },
    )
    enabled = con.execute(
        "SELECT value FROM meta WHERE key='liquidity_bot_enabled'"
    ).fetchone()
    if enabled and enabled["value"] == "1":
        engine.refresh_liquidity(con, market_id, settings.fee_per_contract)
    return True


def ensure_game_market_draft(con: Any, game_id: int, settings: Settings) -> int | None:
    game = con.execute(
        "SELECT * FROM games WHERE id=? AND sport='basketball' "
        "AND league='national-basketball-association'",
        (game_id,),
    ).fetchone()
    if not game or game["status"] not in ("upcoming", "scheduled", "live", "finished", "final"):
        return None
    home, away = game_team_names(game)
    if not home or not away:
        return None
    parent_event_id = market_events.ensure_fixture_event(con, int(game_id))
    linked = con.execute(
        "SELECT market_id, outcome FROM market_links WHERE entity_type='game' AND entity_id=? "
        "ORDER BY id LIMIT 1",
        (game_id,),
    ).fetchone()
    if linked:
        market_id = linked["market_id"]
        start = _game_timestamp(game["start_time"])
        if start is not None:
            sync_game_market_copy(con, game, market_id, start)
        labels = market_events.fixture_short_labels("moneyline", home, away)
        con.execute(
            "UPDATE markets SET event_id=COALESCE(event_id, ?), game_id=COALESCE(game_id, ?), "
            "outcome_key=COALESCE(NULLIF(outcome_key,''), 'moneyline'), "
            "short_label_en=COALESCE(NULLIF(short_label_en,''), ?), "
            "short_label_rw=COALESCE(NULLIF(short_label_rw,''), ?), "
            "short_label_fr=COALESCE(NULLIF(short_label_fr,''), ?) "
            "WHERE id=?",
            (parent_event_id, int(game_id), labels["en"], labels["rw"], labels["fr"], market_id),
        )
        auto_publish_nba_market(con, game, market_id, settings)
        return market_id
    start = _game_timestamp(game["start_time"])
    if start is None:
        return None
    copy = market_copy.nba_market_copy(home, away)
    labels = market_events.fixture_short_labels("moneyline", home, away)
    title = copy["title_en"]
    rules = copy["rules_en"]
    closes_at = start + 5 * 60 * 60
    market_id = con.execute(
        "INSERT INTO markets (event_id,category,title,title_rw,title_en,title_fr,rules,rules_rw,"
        "rules_en,rules_fr,source,closes_at,"
        "status,created,open_at,expected_publication_at,latest_determination_at,"
        "delay_policy,revision_policy,cancellation_policy,contract_type,game_id,"
        "outcome_key,short_label_en,short_label_rw,short_label_fr,"
        "yes_label_en,yes_label_fr,yes_label_rw,no_label_en,no_label_fr,no_label_rw,"
        "yes_condition_en,yes_condition_fr,yes_condition_rw,"
        "no_condition_en,no_condition_fr,no_condition_rw,wording_reviewed) "
        "VALUES (?,'Sports',?,?,?,?,?,?,?,?, 'NBA.com official final score',?,'draft',?,?,?,?,?,?,?,'moneyline',?,'moneyline',?,?,?,"
        "?,?,?,?,?,?,?,?,?,?,?,?,0)",
        (
            parent_event_id,
            title,
            copy["title_rw"],
            title,
            copy["title_fr"],
            rules,
            copy["rules_rw"],
            rules,
            copy["rules_fr"],
            closes_at,
            time.time(),
            start,
            start + 6 * 60 * 60,
            start + 48 * 60 * 60,
            "Trading pauses for postponement; an exchange operator must reopen after the provider confirms a new start. "
            "Void if the game is not played within 48 hours of its scheduled start.",
            "Use the final score shown by NBA.com; a later correction requires a new two-operator review.",
            "A cancelled game is halted and can only be reopened by an exchange operator; otherwise void under the 48-hour rule.",
            int(game_id),
            labels["en"],
            labels["rw"],
            labels["fr"],
            copy["yes_label_en"],
            copy["yes_label_fr"],
            copy["yes_label_rw"],
            copy["no_label_en"],
            copy["no_label_fr"],
            copy["no_label_rw"],
            copy["yes_condition_en"],
            copy["yes_condition_fr"],
            copy["yes_condition_rw"],
            copy["no_condition_en"],
            copy["no_condition_fr"],
            copy["no_condition_rw"],
        ),
    ).lastrowid
    now = time.time()
    for locale in db.LOCALES:
        reviewed = int(locale != "rw")
        for content in ("title", "rules"):
            con.execute(
                "INSERT INTO translation_reviews (locale,content_key,reviewed,updated) "
                "VALUES (?,?,?,?)",
                (locale, f"market.{market_id}.{content}", reviewed, now),
            )
    con.execute(
        "INSERT INTO market_links (market_id,entity_type,entity_id,outcome) "
        "VALUES (?,'game',?,'home')",
        (market_id, game_id),
    )
    lifecycle.audit(
        con,
        market_id,
        "nba-game-market-drafted",
        None,
        "draft",
        details={
            "game_id": game_id,
            "event_id": parent_event_id,
            "provider_ref": game["provider_ref"],
        },
    )
    auto_publish_nba_market(con, game, market_id, settings)
    return market_id
