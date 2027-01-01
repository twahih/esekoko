"""Canonical Event -> Market -> Outcome helpers shared across migrations, ingestion, Control Centre, and public APIs."""
from __future__ import annotations

import datetime as dt
import json
import time
from typing import Any


SERIES_UNITS: dict[str, str] = {
    "RWA.WEATHER.KIGALI.RAIN.MM": "mm",
    "RWA.WEATHER.KIGALI.TMAX.C": "°C",
    "RWA.WEATHER.KIGALI.TMIN.C": "°C",
    "RWA.WEATHER.KIGALI.WIND.KMH": "km/h",
    "RWA.CPI.URBAN.YOY": "%",
    "RWA.CPI.URBAN.MOM": "%",
    "RWA.WB.CPI.YOY": "%",
    "RWA.MACRO.BNR.CBR": "%",
    "RWA.FX.USD.RWF.AVG": "RWF",
}


def unit_for_series(series_code: str | None, explicit_unit: str | None = None) -> str:
    if explicit_unit and explicit_unit.strip():
        return explicit_unit.strip()
    sc = (series_code or "").upper()
    if sc in SERIES_UNITS:
        return SERIES_UNITS[sc]
    if ".RAIN." in sc:
        return "mm"
    if ".TMAX." in sc or ".TMIN." in sc or ".TEMP." in sc:
        return "°C"
    if ".WIND." in sc:
        return "km/h"
    if ".FX." in sc:
        return "RWF"
    if ".CPI." in sc or ".CBR" in sc:
        return "%"
    return ""


def normalize_epoch(raw: Any) -> float | None:
    if raw is None or raw == "":
        return None
    if isinstance(raw, (int, float)):
        val = float(raw)
        return val / 1000.0 if val > 1e12 else val
    txt = str(raw).strip()
    if not txt:
        return None
    try:
        val = float(txt)
        return val / 1000.0 if val > 1e12 else val
    except ValueError:
        pass
    try:
        norm = txt.replace("Z", "+00:00")
        parsed = dt.datetime.fromisoformat(norm)
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=dt.timezone.utc)
        return parsed.timestamp()
    except ValueError:
        return None


def _fmt_num(val: float | int | None) -> str:
    if val is None:
        return ""
    f = float(val)
    if f.is_integer():
        return f"{int(f)}"
    return f"{f:g}"


def _with_unit(num_str: str, unit: str) -> str:
    if not unit:
        return num_str
    if unit in ("%", "°C"):
        return f"{num_str}{unit}"
    return f"{num_str} {unit}"


def format_threshold_short_labels(
    comparison: str | None,
    threshold_value: float | None,
    upper_threshold_value: float | None = None,
    series_code: str | None = None,
    explicit_unit: str | None = None,
) -> dict[str, str] | None:
    comp = (comparison or "").strip().lower()
    if threshold_value is None and not comp:
        return None
    unit = unit_for_series(series_code, explicit_unit)
    lo = _fmt_num(threshold_value)
    hi = _fmt_num(upper_threshold_value)

    if (comp.startswith("between") or comp == "range") and threshold_value is not None and upper_threshold_value is not None:
        lo_num = float(threshold_value)
        if comp == "between_oc" and abs(lo_num - round(lo_num, 1)) < 1e-6 and unit == "%":
            lo_disp = f"{lo_num + 0.1:.1f}"
        else:
            lo_disp = lo
        label = f"{_with_unit(lo_disp, unit)} – {_with_unit(hi, unit)}"
        return {"en": label, "rw": label, "fr": label}

    if threshold_value is None:
        return None

    val_label = _with_unit(lo, unit)
    if comp in ("gt", "above", ">"):
        return {
            "en": f"> {val_label}",
            "rw": f"Hejuru ya {val_label}",
            "fr": f"> {val_label}",
        }
    if comp in ("gte", "at_least", ">="):
        return {
            "en": f"{val_label}+" if unit in ("mm", "°C", "km/h") else f"≥ {val_label}",
            "rw": f"≥ {val_label}",
            "fr": f"≥ {val_label}",
        }
    if comp in ("lt", "below", "<"):
        return {
            "en": f"< {val_label}",
            "rw": f"Munsi ya {val_label}",
            "fr": f"< {val_label}",
        }
    if comp in ("lte", "at_most", "<="):
        return {
            "en": f"≤ {val_label}",
            "rw": f"≤ {val_label}",
            "fr": f"≤ {val_label}",
        }
    if comp in ("eq", "equals", "="):
        return {
            "en": f"Hold {val_label}",
            "rw": f"Igumaho {val_label}",
            "fr": f"Maintien {val_label}",
        }
    return {"en": val_label, "rw": val_label, "fr": val_label}


def fixture_short_labels(
    outcome_key: str | None,
    home_team: str | None,
    away_team: str | None,
) -> dict[str, str]:
    key = (outcome_key or "moneyline").strip().lower()
    home = (home_team or "Home").strip() or "Home"
    away = (away_team or "Away").strip() or "Away"
    if key in ("home", "home_win", "moneyline"):
        return {"en": home, "rw": home, "fr": home}
    if key in ("away", "away_win"):
        return {"en": away, "rw": away, "fr": away}
    if key == "draw":
        return {"en": "Draw", "rw": "Kunganya", "fr": "Match nul"}
    return {"en": key.replace("_", " ").title(), "rw": key, "fr": key}


def ensure_fixture_event(con, game_id: int) -> int | None:
    """Idempotently ensure a canonical parent `events` row exists for a sports fixture."""
    game = con.execute("SELECT * FROM games WHERE id=?", (int(game_id),)).fetchone()
    if not game:
        return None
    home = (game["home_team_name"] or "").strip() or "Home"
    away = (game["away_team_name"] or "").strip() or "Away"
    league = (game["league"] or "").strip()
    sport = (game["sport"] or "").strip()
    comp = (
        "Rwanda Premier League"
        if league == "rwanda-premier-league"
        else "NBA"
        if league == "national-basketball-association"
        else (league or sport or "Sports").replace("-", " ").title()
    )
    title_en = f"{home} vs {away}"
    title_rw = f"{home} na {away}"
    title_fr = f"{home} vs {away}"
    starts_at = normalize_epoch(game["start_time"])
    mw = game["matchweek"] if "matchweek" in game.keys() else None
    season = game["season"] if "season" in game.keys() else None
    source_key = (
        (game["source_key"] if "source_key" in game.keys() else None)
        or ("sportscore" if sport == "basketball" else "rpl_official" if league == "rwanda-premier-league" else "sports")
    )
    mutually_excl = 1 if sport == "football" else 0
    desc_en = f"{comp}" + (f" · Matchweek {mw}" if mw is not None else "") + (f" ({season})" if season else "")
    ext_ref = f"game:{int(game_id)}"
    meta_obj = {
        "game_id": int(game_id),
        "sport": sport,
        "league": league,
        "competition": comp,
        "home_team": home,
        "away_team": away,
        "matchweek": mw,
        "season": season,
        "provider_ref": game["provider_ref"],
    }
    meta_json = json.dumps(meta_obj, separators=(",", ":"))

    # Check if any linked market already points to an event that can serve as canonical parent
    existing = con.execute("SELECT id FROM events WHERE external_ref=?", (ext_ref,)).fetchone()
    if existing:
        ev_id = int(existing["id"])
        con.execute(
            "UPDATE events SET title=?,title_en=?,title_rw=?,title_fr=?,"
            "description=?,description_en=?,event_kind='fixture',starts_at=?,source_key=?,metadata_json=? "
            "WHERE id=?",
            (title_en, title_en, title_rw, title_fr, desc_en, desc_en, starts_at, source_key, meta_json, ev_id),
        )
        return ev_id

    linked_ev = con.execute(
        "SELECT m.event_id FROM markets m "
        "LEFT JOIN market_links ml ON ml.market_id=m.id AND ml.entity_type='game' "
        "WHERE (m.game_id=? OR ml.entity_id=?) AND m.event_id IS NOT NULL "
        "ORDER BY m.id ASC LIMIT 1",
        (int(game_id), int(game_id)),
    ).fetchone()
    if linked_ev and linked_ev["event_id"] is not None:
        ev_id = int(linked_ev["event_id"])
        con.execute(
            "UPDATE events SET event_kind='fixture',external_ref=COALESCE(external_ref, ?),"
            "starts_at=COALESCE(starts_at, ?),source_key=COALESCE(source_key, ?),metadata_json=? "
            "WHERE id=?",
            (ext_ref, starts_at, source_key, meta_json, ev_id),
        )
        return ev_id

    cols = {r["name"] for r in con.execute("PRAGMA table_info(events)").fetchall()}
    now = time.time()
    if "event_kind" in cols:
        ev_id = int(
            con.execute(
                "INSERT INTO events "
                "(category,title,description,title_rw,title_en,title_fr,"
                "description_rw,description_en,description_fr,mutually_exclusive,"
                "source_key,event_kind,external_ref,starts_at,metadata_json,created) "
                "VALUES ('Sports',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (
                    title_en, desc_en, title_rw, title_en, title_fr,
                    desc_en, desc_en, desc_en, mutually_excl,
                    source_key, "fixture", ext_ref, starts_at, meta_json, now,
                ),
            ).lastrowid
        )
    else:
        ev_id = int(
            con.execute(
                "INSERT INTO events "
                "(category,title,description,title_rw,title_en,title_fr,"
                "description_rw,description_en,description_fr,mutually_exclusive,source_key,created) "
                "VALUES ('Sports',?,?,?,?,?,?,?,?,?,?,?)",
                (
                    title_en, desc_en, title_rw, title_en, title_fr,
                    desc_en, desc_en, desc_en, mutually_excl, source_key, now,
                ),
            ).lastrowid
        )
    return ev_id


def ensure_series_event(
    con,
    *,
    external_ref: str,
    category: str,
    title: str,
    description: str,
    source_key: str,
    mutually_exclusive: bool = False,
    starts_at: float | None = None,
    metadata: dict[str, Any] | None = None,
    event_kind: str = "indicator",
    title_rw: str | None = None,
    title_fr: str | None = None,
) -> int:
    """Idempotently find or create a canonical indicator/group `events` row by `external_ref`."""
    meta_json = json.dumps(metadata or {}, separators=(",", ":"))
    existing = con.execute("SELECT id FROM events WHERE external_ref=?", (external_ref,)).fetchone()
    if existing:
        ev_id = int(existing["id"])
        con.execute(
            "UPDATE events SET description=COALESCE(NULLIF(description,''), ?),"
            "starts_at=COALESCE(?, starts_at),metadata_json=? WHERE id=?",
            (description, starts_at, meta_json, ev_id),
        )
        return ev_id

    now = time.time()
    return int(
        con.execute(
            "INSERT INTO events "
            "(category,title,description,title_rw,title_en,title_fr,"
            "description_rw,description_en,description_fr,mutually_exclusive,"
            "source_key,event_kind,external_ref,starts_at,metadata_json,created) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                category,
                title,
                description,
                title_rw or title,
                title,
                title_fr or title,
                description,
                description,
                description,
                int(bool(mutually_exclusive)),
                source_key,
                event_kind,
                external_ref,
                starts_at,
                meta_json,
                now,
            ),
        ).lastrowid
    )


def backfill_canonical_events_and_labels(con) -> None:
    """Idempotently link orphaned fixture markets to parent events & populate outcome short_labels."""
    # 1. Link all game-backed markets with missing event_id to canonical fixture events.
    game_rows = con.execute(
        "SELECT DISTINCT g.id AS game_id FROM games g "
        "WHERE EXISTS (SELECT 1 FROM market_links ml WHERE ml.entity_type='game' AND ml.entity_id=g.id) "
        "OR EXISTS (SELECT 1 FROM markets m WHERE m.game_id=g.id)"
    ).fetchall()

    for grow in game_rows:
        gid = int(grow["game_id"])
        ev_id = ensure_fixture_event(con, gid)
        if ev_id is None:
            continue
        con.execute(
            "UPDATE markets SET event_id=?, game_id=COALESCE(game_id, ?) "
            "WHERE event_id IS NULL AND (game_id=? OR id IN ("
            "  SELECT market_id FROM market_links WHERE entity_type='game' AND entity_id=?"
            "))",
            (ev_id, gid, gid, gid),
        )

    # 2. Populate outcome_key and short_label_* on game-linked markets missing labels.
    game_market_rows = con.execute(
        "SELECT m.id, m.outcome_key, m.short_label_en, m.contract_type, "
        "COALESCE(ml.outcome, m.contract_type, 'moneyline') AS link_outcome, "
        "g.home_team_name, g.away_team_name "
        "FROM markets m "
        "LEFT JOIN market_links ml ON ml.market_id=m.id AND ml.entity_type='game' "
        "LEFT JOIN games g ON g.id=COALESCE(ml.entity_id, m.game_id) "
        "WHERE g.id IS NOT NULL AND (m.short_label_en IS NULL OR m.short_label_en='' OR m.outcome_key IS NULL OR m.outcome_key='')"
    ).fetchall()
    for mr in game_market_rows:
        okey = (mr["outcome_key"] or mr["link_outcome"] or "moneyline").strip().lower()
        labels = fixture_short_labels(okey, mr["home_team_name"], mr["away_team_name"])
        con.execute(
            "UPDATE markets SET outcome_key=COALESCE(NULLIF(outcome_key,''), ?), "
            "short_label_en=COALESCE(NULLIF(short_label_en,''), ?), "
            "short_label_rw=COALESCE(NULLIF(short_label_rw,''), ?), "
            "short_label_fr=COALESCE(NULLIF(short_label_fr,''), ?) "
            "WHERE id=?",
            (okey, labels["en"], labels["rw"], labels["fr"], mr["id"]),
        )

    # 3. Populate outcome_key and short_label_* on observation-linked threshold/bucket markets.
    obs_market_rows = con.execute(
        "SELECT m.id, m.outcome_key, m.short_label_en, ml.comparison, ml.threshold_value, "
        "ml.upper_threshold_value, ml.series_code, ml.unit "
        "FROM markets m "
        "JOIN market_links ml ON ml.market_id=m.id AND ml.entity_type='observation' "
        "WHERE m.short_label_en IS NULL OR m.short_label_en='' OR m.outcome_key IS NULL OR m.outcome_key=''"
    ).fetchall()
    for mr in obs_market_rows:
        labels = format_threshold_short_labels(
            mr["comparison"],
            mr["threshold_value"],
            mr["upper_threshold_value"],
            mr["series_code"],
            mr["unit"],
        )
        comp_l = (mr["comparison"] or "").lower()
        okey = "bucket" if (comp_l.startswith("between") or comp_l == "range") else "threshold"
        if labels:
            con.execute(
                "UPDATE markets SET outcome_key=COALESCE(NULLIF(outcome_key,''), ?), "
                "short_label_en=COALESCE(NULLIF(short_label_en,''), ?), "
                "short_label_rw=COALESCE(NULLIF(short_label_rw,''), ?), "
                "short_label_fr=COALESCE(NULLIF(short_label_fr,''), ?) "
                "WHERE id=?",
                (okey, labels["en"], labels["rw"], labels["fr"], mr["id"]),
            )

    # 4. Tag weather/economic event groups as event_kind='indicator' when appropriate.
    con.execute(
        "UPDATE events SET event_kind='indicator' "
        "WHERE event_kind='group' AND source_key IN ('open_meteo','nisr_cpi','bnr_fx','bnr_cbr','worldbank','rse')"
    )
