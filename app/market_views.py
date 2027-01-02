"""Shared market read-models, risk/permission gates, price alert checks, and source-gate helpers."""
from __future__ import annotations

import json
import re
import time
from typing import Any

from fastapi import HTTPException

from . import connectors, engine, market_events, push
from .config import Settings
from .platform.outbox import store as outbox_store
from .schemas import _market_wording_meta
from .worker_callbacks import _game_timestamp

BROWSE_VALID_STATUS = {"all", "open", "closed"}
BROWSE_VALID_SORT = {"trending", "volatile", "new", "closing", "volume", "fifty"}
BROWSE_VALID_FREQ = {"all", "15m", "hourly", "daily", "weekly", "monthly", "quarterly", "annual"}


def connector_view(row: Any, secret_key: str) -> dict[str, Any]:
    definition = connectors.REGISTRY[row["type"]]
    config = connectors.decrypt_config(row["config_encrypted"], secret_key)
    return {
        "id": row["id"],
        "type": row["type"],
        "name": row["name"],
        "enabled": bool(row["enabled"]),
        "config": connectors.redact_config(config, definition["secret_fields"]),
        "last_run_at": row["last_run_at"],
        "last_error": row["last_error"],
        "next_run_at": row["next_run_at"],
        "created": row["created"],
        "updated": row["updated"],
    }


def market_scope(con: Any, market_id: int) -> tuple[Any, Any, list[int]]:
    market = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
    if not market:
        raise HTTPException(404, "No such market")
    event = (
        con.execute("SELECT * FROM events WHERE id=?", (market["event_id"],)).fetchone()
        if market["event_id"] is not None
        else None
    )
    if event and event["mutually_exclusive"]:
        ids = [
            row["id"]
            for row in con.execute(
                "SELECT id FROM markets WHERE event_id=?",
                (event["id"],),
            ).fetchall()
        ]
    else:
        ids = [market_id]
    return market, event, ids


def has_traded(con: Any, user_id: int, market_ids: list[int]) -> bool:
    placeholders = ",".join("?" for _ in market_ids)
    return bool(
        con.execute(
            f"SELECT 1 FROM trades t JOIN orders o ON o.id=t.taker_order OR o.id=t.maker_order "
            f"WHERE o.user_id=? AND o.market_id IN ({placeholders}) LIMIT 1",
            [user_id, *market_ids],
        ).fetchone()
    )


def has_position(con: Any, user_id: int, market_ids: list[int]) -> bool:
    placeholders = ",".join("?" for _ in market_ids)
    return bool(
        con.execute(
            f"SELECT 1 FROM positions WHERE user_id=? AND market_id IN ({placeholders}) "
            "AND (yes>0 OR no>0) LIMIT 1",
            [user_id, *market_ids],
        ).fetchone()
    )


def may_play(user: Any, con: Any, market_id: int | None = None, *, settings: Settings) -> None:
    """Gate for anything that puts more money at risk."""
    emergency = con.execute(
        "SELECT value FROM meta WHERE key='trading_emergency_stop'"
    ).fetchone()
    if emergency and emergency["value"] == "1":
        raise HTTPException(403, "Trading is stopped by the emergency switch")
    if user["excluded_until"] > time.time():
        raise HTTPException(403, "Your account is self-excluded")
    if user["is_admin"]:
        raise HTTPException(403, "Admin accounts settle markets, so they cannot trade")
    if market_id is not None:
        link = con.execute(
            "SELECT g.id,g.status,g.status_text,g.live_minute,g.last_updated,g.start_time,"
            "m.status AS market_status,m.void_due,m.latest_determination_at "
            "FROM market_links ml "
            "JOIN games g ON g.id=ml.entity_id "
            "JOIN markets m ON m.id=ml.market_id "
            "WHERE ml.market_id=? AND ml.entity_type='game'",
            (market_id,),
        ).fetchone()
        if link:
            if link["void_due"] or (
                link["latest_determination_at"] is not None
                and link["latest_determination_at"] <= time.time()
            ):
                raise HTTPException(403, "Trading is closed at the 48-hour game-result deadline")
            if link["market_status"] != "open":
                raise HTTPException(403, "This game market is not open for trading")
            if engine.nba_game_halted(link["status"], link["status_text"]):
                raise HTTPException(
                    403,
                    "Trading is halted for a postponed or cancelled game; an exchange operator must reopen it",
                )
            if link["status"] == "live":
                if not engine.nba_game_quote_allowed(con, market_id):
                    if not link["last_updated"] or time.time() - link["last_updated"] > 45:
                        raise HTTPException(403, "Live data is stale; trading is paused")
                    if re.search(
                        r"\b(?:overtime|ot)\b",
                        (link["status_text"] or "") + " " + (link["live_minute"] or ""),
                        re.IGNORECASE,
                    ):
                        raise HTTPException(403, "Trading is closed during overtime")
                    raise HTTPException(
                        403,
                        "Trading is paused in the final two minutes or while the fourth-quarter clock is unavailable",
                    )
            elif link["status"] in ("upcoming", "scheduled"):
                tipoff = _game_timestamp(link["start_time"])
                if tipoff is None or tipoff <= time.time():
                    raise HTTPException(
                        403,
                        "Trading is paused until the source confirms the game is live",
                    )
            else:
                raise HTTPException(403, "Trading is closed for this game")
    if market_id is not None and settings.mode == "real":
        eligible_row = con.execute(
            "SELECT real_money_eligible FROM markets WHERE id=?",
            (market_id,),
        ).fetchone()
        if eligible_row and not eligible_row["real_money_eligible"]:
            raise HTTPException(
                403,
                "This market is currently restricted to play-money mode pending legal approval",
            )
    if settings.mode == "real" and user["kyc_status"] != "verified":
        raise HTTPException(403, "Verify your national ID first")


def enforce_position_limit(
    con: Any,
    user_id: int,
    market_id: int,
    qty: int,
    side: str | None = None,
) -> None:
    limit = con.execute(
        "SELECT position_limit FROM risk_limits WHERE user_id=? AND market_id=?",
        (user_id, market_id),
    ).fetchone()
    game = con.execute(
        "SELECT g.status FROM market_links ml JOIN games g ON g.id=ml.entity_id "
        "WHERE ml.market_id=? AND ml.entity_type='game'",
        (market_id,),
    ).fetchone()
    max_position = limit["position_limit"] if limit else None
    live_game = bool(game and game["status"] == "live")
    if live_game:
        configured = con.execute(
            "SELECT value FROM meta WHERE key='nba_live_position_limit'"
        ).fetchone()
        live_limit = int(configured["value"]) if configured else 100
        max_position = min(max_position, live_limit) if max_position is not None else live_limit
    if max_position is None:
        return
    pos = engine.position(con, user_id, market_id)
    if side in ("yes", "no"):
        held_same = pos[side]
        held_opp = pos[engine.other(side)]
        resting_same = 0
        if live_game:
            resting_same = con.execute(
                "SELECT COALESCE(SUM(remaining),0) FROM orders "
                "WHERE user_id=? AND market_id=? AND side=? AND status='open'",
                (user_id, market_id, side),
            ).fetchone()[0]
        # Never block reducing/closing an opposite-side holding, even above the cap.
        if held_same + resting_same + qty <= held_opp:
            return
        projected = held_same + resting_same + qty - held_opp
    else:
        current_pos = pos["yes"] + pos["no"]
        resting = 0
        if live_game:
            resting = con.execute(
                "SELECT COALESCE(SUM(remaining),0) FROM orders "
                "WHERE user_id=? AND market_id=? AND status='open'",
                (user_id, market_id),
            ).fetchone()[0]
        projected = current_pos + resting + qty
    if projected > max_position:
        message = (
            "This trade exceeds the live-game position limit"
            if live_game
            else "This trade exceeds your per-market position limit"
        )
        raise HTTPException(403, message)


def market_view(con: Any, m: Any) -> dict[str, Any]:
    b = engine.book(con, m["id"])
    now = time.time()
    since_24h = now - 86400
    last = con.execute(
        "SELECT yes_price FROM trades WHERE market_id=? ORDER BY id DESC LIMIT 1",
        (m["id"],),
    ).fetchone()
    volume = con.execute(
        "SELECT COALESCE(SUM(qty),0) FROM trades WHERE market_id=?",
        (m["id"],),
    ).fetchone()[0]
    bot_volume = con.execute(
        "SELECT COALESCE(SUM(t.qty),0) FROM trades t "
        "JOIN orders o1 ON o1.id=t.taker_order "
        "JOIN orders o2 ON o2.id=t.maker_order "
        "JOIN users u1 ON u1.id=o1.user_id "
        "JOIN users u2 ON u2.id=o2.user_id "
        "WHERE t.market_id=? AND (u1.is_bot=1 OR u2.is_bot=1)",
        (m["id"],),
    ).fetchone()[0]
    human_volume = max(0, volume - bot_volume)
    volume_24h = con.execute(
        "SELECT COALESCE(SUM(qty),0) FROM trades WHERE market_id=? AND created>=?",
        (m["id"], since_24h),
    ).fetchone()[0]
    ref_24h = con.execute(
        "SELECT yes_price FROM trades WHERE market_id=? AND created>=? ORDER BY id ASC LIMIT 1",
        (m["id"], since_24h),
    ).fetchone()
    price_change_24h = (
        (last[0] - ref_24h[0]) if (last is not None and ref_24h is not None) else 0
    )
    status = "closed" if m["status"] == "open" and m["closes_at"] <= now else m["status"]
    m_keys = set(m.keys())
    event = (
        con.execute("SELECT * FROM events WHERE id=?", (m["event_id"],)).fetchone()
        if m["event_id"] is not None
        else None
    )
    link = con.execute(
        "SELECT * FROM market_links WHERE market_id=? ORDER BY id LIMIT 1",
        (m["id"],),
    ).fetchone()
    linked_game_id = (
        m["game_id"]
        if "game_id" in m_keys and m["game_id"] is not None
        else (link["entity_id"] if link and link["entity_type"] == "game" else None)
    )
    game_row = (
        con.execute(
            "SELECT id,sport,league,status,status_text,start_time,venue,home_team_name,away_team_name,"
            "home_score,away_score,live_minute,matchweek,season,provider_ref FROM games WHERE id=?",
            (linked_game_id,),
        ).fetchone()
        if linked_game_id is not None
        else None
    )
    ev_keys = set(event.keys()) if event else set()
    link_keys = set(link.keys()) if link else set()
    ev_meta_raw = event["metadata_json"] if event and "metadata_json" in ev_keys else None
    m_meta_raw = m["metadata_json"] if "metadata_json" in m_keys else None
    try:
        ev_meta = json.loads(ev_meta_raw) if ev_meta_raw else {}
    except Exception:
        ev_meta = {}
    try:
        m_meta = json.loads(m_meta_raw) if m_meta_raw else {}
    except Exception:
        m_meta = {}

    outcome_key = (
        (m["outcome_key"] if "outcome_key" in m_keys else None)
        or (link["outcome"] if link and "outcome" in link_keys else None)
        or (m["contract_type"] if "contract_type" in m_keys else None)
    )
    short_en = m["short_label_en"] if "short_label_en" in m_keys else None
    short_rw = m["short_label_rw"] if "short_label_rw" in m_keys else None
    short_fr = m["short_label_fr"] if "short_label_fr" in m_keys else None
    if not short_en:
        if game_row:
            derived = market_events.fixture_short_labels(
                outcome_key,
                game_row["home_team_name"],
                game_row["away_team_name"],
            )
            short_en, short_rw, short_fr = derived["en"], derived["rw"], derived["fr"]
        elif link and link["entity_type"] == "observation":
            derived = market_events.format_threshold_short_labels(
                link["comparison"] if "comparison" in link_keys else None,
                link["threshold_value"] if "threshold_value" in link_keys else None,
                link["upper_threshold_value"] if "upper_threshold_value" in link_keys else None,
                link["series_code"] if "series_code" in link_keys else None,
                link["unit"] if "unit" in link_keys else None,
            )
            if derived:
                short_en, short_rw, short_fr = derived["en"], derived["rw"], derived["fr"]
    series_code = link["series_code"] if link and "series_code" in link_keys else None
    comparison = link["comparison"] if link and "comparison" in link_keys else None
    thr_val = link["threshold_value"] if link and "threshold_value" in link_keys else None
    upper_thr_val = link["upper_threshold_value"] if link and "upper_threshold_value" in link_keys else None
    unit_val = (
        market_events.unit_for_series(
            series_code,
            link["unit"] if link and "unit" in link_keys else None,
        )
        or None
    )
    period_val = link["period"] if link and "period" in link_keys else None
    release_type_val = link["release_type"] if link and "release_type" in link_keys else None

    has_yes_bid = bool(b["yes"])
    has_no_bid = bool(b["no"])
    book_state = (
        "two_sided"
        if (has_yes_bid and has_no_bid)
        else "one_sided"
        if (has_yes_bid or has_no_bid)
        else "empty"
    )
    raw_open_at = m["open_at"] if "open_at" in m_keys else None
    normalized_open_at = raw_open_at if (raw_open_at is not None and raw_open_at > 0) else None
    created_at = m["created"] if "created" in m_keys else None
    history_rows = con.execute(
        "SELECT yes_price, created FROM trades WHERE market_id=? ORDER BY id DESC LIMIT 120",
        (m["id"],),
    ).fetchall()

    return {
        **{
            k: m[k]
            for k in (
                "id",
                "event_id",
                "category",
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
                "expected_publication_at",
                "latest_determination_at",
                "delay_policy",
                "revision_policy",
                "cancellation_policy",
                "void_due",
                "outcome",
                "evidence",
            )
        },
        "open_at": normalized_open_at,
        "created": created_at,
        "real_money_eligible": bool(m["real_money_eligible"]) if "real_money_eligible" in m_keys else False,
        "game_id": int(linked_game_id) if linked_game_id is not None else None,
        "contract_type": m["contract_type"] if "contract_type" in m_keys else "moneyline",
        "outcome_key": outcome_key,
        "short_label": short_en,
        "short_label_en": short_en,
        "short_label_rw": short_rw or short_en,
        "short_label_fr": short_fr or short_en,
        "series_code": series_code,
        "comparison": comparison,
        "threshold_value": thr_val,
        "upper_threshold_value": upper_thr_val,
        "unit": unit_val,
        "period": period_val,
        "release_type": release_type_val,
        "event_title": event["title"] if event else None,
        "event_title_rw": event["title_rw"] if event else None,
        "event_title_en": event["title_en"] if event else None,
        "event_title_fr": event["title_fr"] if event else None,
        "event_description": event["description"] if event else None,
        "event_kind": (event["event_kind"] if event and "event_kind" in ev_keys else None),
        "event_starts_at": (event["starts_at"] if event and "starts_at" in ev_keys else None),
        "event_source_key": (event["source_key"] if event and "source_key" in ev_keys else None),
        "event_mutually_exclusive": bool(event["mutually_exclusive"]) if event else False,
        "event_metadata": ev_meta,
        "metadata": m_meta,
        "game": (
            {
                "id": int(game_row["id"]),
                "sport": game_row["sport"],
                "league": game_row["league"],
                "status": game_row["status"],
                "status_text": game_row["status_text"],
                "start_time": game_row["start_time"],
                "venue": game_row["venue"],
                "home_team_name": game_row["home_team_name"],
                "away_team_name": game_row["away_team_name"],
                "home_score": game_row["home_score"],
                "away_score": game_row["away_score"],
                "live_minute": game_row["live_minute"],
                "matchweek": game_row["matchweek"],
                "season": game_row["season"],
                "provider_ref": game_row["provider_ref"],
            }
            if game_row
            else None
        ),
        "status": status,
        "max_order_size": (
            int(m["max_order_size"]) if "max_order_size" in m_keys and m["max_order_size"] else None
        ),
        "volume": volume,
        "human_volume": human_volume,
        "bot_volume": bot_volume,
        "volume_24h": volume_24h,
        "price_change_24h": price_change_24h,
        "last": last[0] if last else None,
        "history": [[r["created"], r["yes_price"]] for r in reversed(history_rows)],
        "book_state": book_state,
        **_market_wording_meta(m),
        "best_yes_bid": b["yes"][0][0] if b["yes"] else None,
        "best_no_bid": b["no"][0][0] if b["no"] else None,
        "ask_yes": 100 - b["no"][0][0] if b["no"] else None,
        "ask_no": 100 - b["yes"][0][0] if b["yes"] else None,
        "midpoint_yes": (
            round((b["yes"][0][0] + (100 - b["no"][0][0])) / 2)
            if b["yes"] and b["no"]
            else None
        ),
    }


def infer_frequency(
    meta_json: str | None,
    ev_meta_json: str | None,
    title_en: str | None,
    period: str | None,
) -> str:
    for raw in (meta_json, ev_meta_json):
        if not raw:
            continue
        try:
            parsed = json.loads(raw)
            freq = str(parsed.get("frequency") or "").strip().lower()
            if freq in BROWSE_VALID_FREQ and freq != "all":
                return freq
        except Exception:
            pass
    hay = f"{period or ''} {title_en or ''}".lower()
    if "15 min" in hay or "15-min" in hay or "15m" in hay:
        return "15m"
    if "hourly" in hay or "per hour" in hay:
        return "hourly"
    if "daily" in hay or "today" in hay or "per day" in hay:
        return "daily"
    if "week" in hay:
        return "weekly"
    if "quarter" in hay or " q1" in hay or " q2" in hay or " q3" in hay or " q4" in hay:
        return "quarterly"
    if "month" in hay:
        return "monthly"
    return "annual"


def event_sort_key(mv: dict[str, Any]) -> tuple[int, float, int]:
    okey = str(mv.get("outcome_key") or "").lower()
    order_map = {"home": 0, "home_win": 0, "draw": 1, "away": 2, "away_win": 2, "moneyline": 0}
    if okey in order_map:
        return (0, float(order_map[okey]), int(mv["id"]))
    thr = mv.get("threshold_value")
    if thr is not None:
        return (1, float(thr), int(mv["id"]))
    return (2, 0.0, int(mv["id"]))


def serialize_event(con: Any, event_row: Any) -> dict[str, Any]:
    ev_keys = set(event_row.keys())
    meta_raw = event_row["metadata_json"] if "metadata_json" in ev_keys else None
    try:
        meta_obj = json.loads(meta_raw) if meta_raw else {}
    except Exception:
        meta_obj = {}
    raw_markets = con.execute(
        "SELECT * FROM markets WHERE event_id=? AND status<>'draft' ORDER BY id",
        (event_row["id"],),
    ).fetchall()
    markets_out = [market_view(con, m) for m in raw_markets]
    markets_out.sort(key=event_sort_key)
    return {
        **{
            k: event_row[k]
            for k in (
                "id",
                "category",
                "title",
                "title_rw",
                "title_en",
                "title_fr",
                "description",
                "description_rw",
                "description_en",
                "description_fr",
            )
        },
        "mutually_exclusive": bool(event_row["mutually_exclusive"]),
        "source_key": event_row["source_key"] if "source_key" in ev_keys else None,
        "event_kind": event_row["event_kind"] if "event_kind" in ev_keys else "group",
        "external_ref": event_row["external_ref"] if "external_ref" in ev_keys else None,
        "starts_at": event_row["starts_at"] if "starts_at" in ev_keys else None,
        "metadata": meta_obj,
        "markets": markets_out,
    }


def evaluate_price_alerts(con: Any, market_id: int | None = None, user_id: int | None = None) -> int:
    sql = "SELECT * FROM price_alerts WHERE status='active'"
    args: list[Any] = []
    if market_id is not None:
        sql += " AND market_id=?"
        args.append(market_id)
    if user_id is not None:
        sql += " AND user_id=?"
        args.append(user_id)
    alerts = con.execute(sql, args).fetchall()
    if not alerts:
        return 0
    latest_by_market: dict[int, int | None] = {}
    now = time.time()
    triggered = 0
    for alert in alerts:
        mid = alert["market_id"]
        if mid not in latest_by_market:
            row = con.execute(
                "SELECT yes_price FROM trades WHERE market_id=? ORDER BY id DESC LIMIT 1",
                (mid,),
            ).fetchone()
            latest_by_market[mid] = row["yes_price"] if row else None
        yes_price = latest_by_market[mid]
        if yes_price is None:
            continue
        current_prob = yes_price if alert["side"] == "yes" else (100 - yes_price)
        hit = (
            current_prob >= alert["target_probability"]
            if alert["direction"] == "above"
            else current_prob <= alert["target_probability"]
        )
        if hit:
            con.execute(
                "UPDATE price_alerts SET status='triggered', triggered_at=?, "
                "triggered_price=?, updated=? WHERE id=? AND status='active'",
                (now, current_prob, now, alert["id"]),
            )
            if alert["push_enabled"]:
                push.enqueue(con, alert["user_id"], "price_alert", alert["id"], now)
            outbox_store.enqueue_event(
                con,
                "PriceAlertTriggered",
                "price_alert",
                alert["id"],
                {
                    "alert_id": int(alert["id"]),
                    "user_id": int(alert["user_id"]),
                    "market_id": int(mid),
                    "side": str(alert["side"]),
                    "direction": str(alert["direction"]),
                    "target_probability": int(alert["target_probability"]),
                    "triggered_price": int(current_prob),
                },
                dedupe_key=f"PriceAlertTriggered:{alert['id']}:{int(now)}",
                now=now,
            )
            triggered += 1
    return triggered


def record_gate_outcome(
    con: Any,
    source_key: str,
    *,
    ok: bool,
    error: str | None = None,
) -> None:
    now = time.time()
    existing = con.execute(
        "SELECT * FROM source_automation_gates WHERE source_key=?",
        (source_key,),
    ).fetchone()
    if not existing:
        con.execute(
            "INSERT INTO source_automation_gates "
            "(source_key,auto_propose_enabled,manual_confirmations_count,required_confirmations,"
            "shadow_parity_days,always_manual,consecutive_errors,last_error,updated) "
            "VALUES (?,0,0,6,0,0,?,?,?)",
            (source_key, 0 if ok else 1, None if ok else (error or "")[:500], now),
        )
        return
    if ok:
        con.execute(
            "UPDATE source_automation_gates SET consecutive_errors=0,last_error=NULL,updated=? "
            "WHERE source_key=?",
            (now, source_key),
        )
    else:
        new_errors = int(existing["consecutive_errors"] or 0) + 1
        disable_flag = 0 if new_errors >= 3 else int(existing["auto_propose_enabled"] or 0)
        con.execute(
            "UPDATE source_automation_gates "
            "SET consecutive_errors=?,last_error=?,auto_propose_enabled=?,updated=? "
            "WHERE source_key=?",
            (new_errors, (error or "")[:500], disable_flag, now, source_key),
        )


def detect_market_source_key(con: Any, market_row: Any) -> str | None:
    market_id = market_row["id"]
    game_row = con.execute(
        "SELECT g.sport FROM market_links ml JOIN games g ON g.id=ml.entity_id "
        "WHERE ml.market_id=? AND ml.entity_type='game' LIMIT 1",
        (market_id,),
    ).fetchone()
    if game_row:
        return "rpl_official" if game_row["sport"] == "football" else "sportscore"
    link_row = con.execute(
        "SELECT series_code FROM market_links WHERE market_id=? AND series_code IS NOT NULL LIMIT 1",
        (market_id,),
    ).fetchone()
    sc = (link_row["series_code"] if link_row else "") or ""
    if sc.startswith("RWA.CPI."):
        return "nisr_cpi"
    if sc.startswith("RWA.FX."):
        return "bnr_fx"
    if sc.startswith("RWA.MACRO.BNR.CBR"):
        return "bnr_cbr"
    if sc.startswith("RWA.WEATHER."):
        return "open_meteo"
    if sc.startswith("RWA.RSE."):
        return "rse"
    if sc.startswith("RWA.RDB."):
        return "rdb"
    if sc.startswith("GLOBAL.CULTURE.") or sc.startswith("RWA.CULTURE."):
        return "culture_feed"
    text = f"{market_row['title']} {market_row['source']}".lower()
    if "nisr" in text or "cpi" in text:
        return "nisr_cpi"
    if "central bank rate" in text or "monetary policy" in text:
        return "bnr_cbr"
    if "bnr" in text and ("usd" in text or "exchange rate" in text):
        return "bnr_fx"
    if "meteo" in text or "rain" in text:
        return "open_meteo"
    if "rse" in text:
        return "rse"
    if (
        market_row["category"] == "Culture"
        or "rotten tomatoes" in text
        or "youtube charts" in text
        or "culture feed" in text
    ):
        return "culture_feed"
    return None


def increment_manual_confirmation(con: Any, market_row: Any) -> None:
    source_key = detect_market_source_key(con, market_row)
    if not source_key:
        return
    now = time.time()
    con.execute(
        "INSERT INTO source_automation_gates "
        "(source_key,auto_propose_enabled,manual_confirmations_count,required_confirmations,"
        "shadow_parity_days,always_manual,consecutive_errors,last_error,updated) "
        "VALUES (?,0,0,6,0,0,0,NULL,?) "
        "ON CONFLICT (source_key) DO NOTHING",
        (source_key, now),
    )
    con.execute(
        "UPDATE source_automation_gates "
        "SET manual_confirmations_count=manual_confirmations_count+1,updated=? "
        "WHERE source_key=?",
        (now, source_key),
    )
