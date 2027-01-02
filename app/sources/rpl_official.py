"""Rwanda Premier League (RPL) official source adapter, parsers, and cross-checks.

Operational rules (Slice 3):
- Official primary source: https://rwandapremierleague.rw/info/fixtures & /stats-table.php
- Also recognizes https://ferwafa.rw regulatory/forfeit/discipline rulings.
- Respects robots.txt, sends descriptive User-Agent, and archives raw HTML with SHA-256.
- Regulation 90m + stoppage time (draws are legal outcomes in 3-way match markets).
- 7-day postponement void window unless an official league forfeit outcome is published.
- Canonical club alias registry handles discrepancies vs SportScore / third-party feeds
  (e.g. `BUGESERA FC` <-> `Bugesera`, `Al Hilal SC`, `Al Merrikh SC`, etc.).
- Operator-triggered / manual confirmation required until N=20 clean match cycles.
"""

from __future__ import annotations

import datetime as dt
import json
import re
import time
from html import unescape
from typing import Any
from urllib.parse import urlparse
from urllib.robotparser import RobotFileParser

import httpx

from .. import connectors, db_core as db, evidence, lifecycle, market_events
from . import runner

SOURCE_KEY = "rpl_official"
CANONICAL_HOST = "rwandapremierleague.rw"
ALLOWED_HOSTS = {"rwandapremierleague.rw", "www.rwandapremierleague.rw", "ferwafa.rw", "www.ferwafa.rw"}
FIXTURES_URL = "https://rwandapremierleague.rw/info/fixtures"
STANDINGS_URL = "https://rwandapremierleague.rw/stats-table.php"
ROBOTS_URL = "https://rwandapremierleague.rw/robots.txt"
USER_AGENT = "EsekokoMarkets/1.0 (+https://esekoko.rw)"
SERIES_FIXTURES = "RWA.SPORTS.RPL.FIXTURES"
SERIES_STANDINGS = "RWA.SPORTS.RPL.STANDINGS"
SERIES_MATCH_RESULT = "RWA.SPORTS.RPL.RESULT"
POSTPONEMENT_WINDOW_SECONDS = 7 * 24 * 60 * 60
KIGALI_TZ = dt.timezone(dt.timedelta(hours=2))

RPL_CHECKLIST_KEYS = (
    "official_90m_stoppage_confirmed",
    "team_names_canonical_confirmed",
    "schedule_kickoff_verified",
    "postponement_forfeit_checked",
)

MONTH_MAP = {
    "january": 1, "february": 2, "march": 3, "april": 4, "may": 5, "june": 6,
    "july": 7, "august": 8, "september": 9, "october": 10, "november": 11, "december": 12,
}

# Canonical club names paired with short codes, official aliases, and SportScore slugs
CANONICAL_RPL_CLUBS: tuple[dict[str, Any], ...] = (
    {"canonical": "RAYON SPORTS", "short": "RAY", "sportscore_slug": "rayon-sports", "aliases": ("Rayon Sports", "Rayon Sports FC")},
    {"canonical": "APR FC", "short": "APR", "sportscore_slug": "apr-fc", "aliases": ("APR", "APR Football Club")},
    {"canonical": "GORILLA FC", "short": "GOR", "sportscore_slug": "gorilla-fc", "aliases": ("Gorilla", "Gorilla FC")},
    {"canonical": "KIYOVU SPORTS", "short": "KIY", "sportscore_slug": "kiyovu-sports", "aliases": ("SC Kiyovu", "Kiyovu Sports", "Kiyovu")},
    {"canonical": "AL MERRIKH SC", "short": "MER", "sportscore_slug": "al-merrikh-sc", "aliases": ("Al Merrikh SC", "Al-Merrikh SC", "Al Merrikh")},
    {"canonical": "MARINE FC", "short": "MAR", "sportscore_slug": "marines-fc", "aliases": ("Marine FC", "Marines FC", "Marines")},
    {"canonical": "AL HILAL SC", "short": "HIL", "sportscore_slug": "al-hilal-sc", "aliases": ("Al Hilal SC", "Al-Hilal SC", "Al Hilal Omdurman")},
    {"canonical": "GICUMBI FC", "short": "GIC", "sportscore_slug": "gicumbi-fc", "aliases": ("Gicumbi", "Gicumbi FC")},
    {"canonical": "MUKURA VS", "short": "MUK", "sportscore_slug": "mukura-victory-sports", "aliases": ("Mukura Victory Sports", "Mukura VS", "Mukura")},
    {"canonical": "SUNRISE FC", "short": "SUN", "sportscore_slug": "sunrise-fc", "aliases": ("Sunrise", "Sunrise FC")},
    {"canonical": "BUGESERA FC", "short": "BUG", "sportscore_slug": "bugesera", "aliases": ("Bugesera", "Bugesera FC")},
    {"canonical": "KIGALI FC", "short": "ASK", "sportscore_slug": "as-kigali", "aliases": ("AS Kigali", "Kigali FC")},
    {"canonical": "ETINCELLES FC", "short": "ETI", "sportscore_slug": "etincelles-fc", "aliases": ("Etincelles", "Etincelles FC")},
    {"canonical": "POLICE FC", "short": "POL", "sportscore_slug": "police-fc", "aliases": ("Police FC", "Police FC Rwanda")},
    {"canonical": "MUSANZE FC", "short": "MUS", "sportscore_slug": "musanze-fc", "aliases": ("Musanze", "Musanze FC")},
    {"canonical": "GASOGI UNITED", "short": "GAS", "sportscore_slug": "gasogi-united", "aliases": ("Gasogi United", "Gasogi")},
    {"canonical": "AMAGAJU FC", "short": "AMA", "sportscore_slug": "amagaju-fc", "aliases": ("Amagaju", "Amagaju FC")},
    {"canonical": "ETOILE DE L'EST", "short": "ETO", "sportscore_slug": "etoile-de-lest", "aliases": ("Etoile de l'Est", "Etoile de lEst")},
    {"canonical": "RUTSIRO FC", "short": "RUT", "sportscore_slug": "rutsiro-fc", "aliases": ("Rutsiro", "Rutsiro FC")},
    {"canonical": "AS MUHANGA", "short": "MUH", "sportscore_slug": "as-muhanga", "aliases": ("AS Muhanga", "Muhanga")},
)

_ALIAS_TO_CLUB: dict[str, dict[str, Any]] = {}
for _club in CANONICAL_RPL_CLUBS:
    for _raw_alias in (_club["canonical"], _club["sportscore_slug"], *_club["aliases"]):
        _key = re.sub(r"[^a-z0-9]+", " ", _raw_alias.lower()).strip()
        _ALIAS_TO_CLUB[_key] = _club


class RplSourceError(ValueError):
    """Raised when RPL source validation, parsing, or safety checks fail."""


def canonicalize_rpl_team(name: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", " ", unescape(str(name or "")).lower()).strip()
    if cleaned in _ALIAS_TO_CLUB:
        return _ALIAS_TO_CLUB[cleaned]["canonical"]
    # Try stripping trailing fc/sc tokens
    stripped = re.sub(r"\b(fc|sc|vs|as)\b", "", cleaned).strip()
    if stripped in _ALIAS_TO_CLUB:
        return _ALIAS_TO_CLUB[stripped]["canonical"]
    return re.sub(r"\s+", " ", unescape(str(name or ""))).strip().upper()


def club_short_code(name: str) -> str:
    cleaned = re.sub(r"[^a-z0-9]+", " ", unescape(str(name or "")).lower()).strip()
    if cleaned in _ALIAS_TO_CLUB:
        return _ALIAS_TO_CLUB[cleaned]["short"]
    canonical = canonicalize_rpl_team(name)
    return re.sub(r"[^A-Z0-9]", "", canonical)[:3] or "RPL"


def validate_rpl_url(url: str) -> str:
    raw = str(url or "").strip()
    parsed = urlparse(raw)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https":
        raise RplSourceError("Official RPL/FERWAFA source URL must use HTTPS")
    if host not in ALLOWED_HOSTS:
        raise RplSourceError(f"RPL resolution requires official rwandapremierleague.rw or ferwafa.rw host, got '{host}'")
    return raw


def _fetch_url_resilient(url: str, *, fetcher=None, retries: int = 3):
    if fetcher is not None:
        return fetcher(url)
    last_exc: Exception | None = None
    for attempt in range(retries):
        try:
            return connectors.fetch_safe(url, headers={"User-Agent": USER_AGENT}, timeout=15.0)
        except httpx.HTTPStatusError as exc:
            last_exc = exc
            code = int(exc.response.status_code) if exc.response is not None else 0
            if code in (429, 502, 503, 504, 507) and attempt < retries - 1:
                time.sleep(0.5 * (attempt + 1))
                continue
            raise RplSourceError(f"RPL official source returned HTTP {code} for {url}") from exc
        except (httpx.HTTPError, ValueError, RuntimeError) as exc:
            last_exc = exc
            if attempt < retries - 1 and isinstance(exc, (httpx.TimeoutException, httpx.TransportError)):
                time.sleep(0.5 * (attempt + 1))
                continue
            raise RplSourceError(f"Failed to fetch RPL official source {url}: {exc}") from exc
    raise RplSourceError(f"Failed to fetch RPL official source {url}: {last_exc}")


def check_robots_allowed(url: str, *, robots_text: str | None = None, fetcher=None) -> bool:
    validate_rpl_url(url)
    if robots_text is None:
        resp = _fetch_url_resilient(ROBOTS_URL, fetcher=fetcher)
        status = int(getattr(resp, "status_code", 200) or 200)
        if status >= 400:
            raise RplSourceError(f"Failed to verify robots.txt (HTTP {status})")
        body = getattr(resp, "text", None)
        if body is None:
            body = (getattr(resp, "content", b"") or b"").decode("utf-8", errors="replace")
        robots_text = str(body)
    rp = RobotFileParser()
    rp.parse(robots_text.splitlines())
    if not rp.can_fetch(USER_AGENT, url):
        raise RplSourceError(f"robots.txt disallows fetching {url} for {USER_AGENT}")
    return True


def validate_rpl_checklist(checklist: dict[str, Any] | None) -> dict[str, bool]:
    if not isinstance(checklist, dict):
        raise RplSourceError("RPL football determinations require the 4-item RPL verification checklist")
    normalized: dict[str, bool] = {}
    missing = []
    for key in RPL_CHECKLIST_KEYS:
        val = bool(checklist.get(key))
        normalized[key] = val
        if not val:
            missing.append(key)
    if missing:
        raise RplSourceError("Complete all RPL verification checklist items before proposing: " + ", ".join(missing))
    return normalized


def evaluate_football_outcome(home_score: int, away_score: int) -> str:
    """Resolve official 90m+stoppage score into 3-way outcome key."""
    if home_score > away_score:
        return "home_win"
    if away_score > home_score:
        return "away_win"
    return "draw"


def check_postponement_void_due(
    scheduled_start: float,
    *,
    now: float | None = None,
    official_forfeit_winner: str | None = None,
) -> dict[str, Any]:
    """Check 7-day postponement window or official FERWAFA/RPL forfeit outcome."""
    if official_forfeit_winner in ("home_win", "draw", "away_win"):
        return {
            "void_due": False,
            "forfeit_resolved": True,
            "outcome_key": official_forfeit_winner,
            "reason": "Official league forfeit ruling supersedes 7-day void horizon.",
        }
    ref_now = time.time() if now is None else float(now)
    elapsed = ref_now - float(scheduled_start)
    is_void = elapsed >= POSTPONEMENT_WINDOW_SECONDS
    return {
        "void_due": is_void,
        "forfeit_resolved": False,
        "outcome_key": "void" if is_void else None,
        "deadline": float(scheduled_start) + POSTPONEMENT_WINDOW_SECONDS,
        "reason": "Match postponed past 7-day window without replay" if is_void else "Within 7-day postponement window",
    }


def _parse_rpl_day_date(day_label: str, *, reference_year: int, prev_month: int | None) -> tuple[str | None, int | None]:
    # e.g. "WEDNESDAY 30 DECEMBER", "FRIDAY 8 JANUARY"
    m = re.search(r"(\d{1,2})\s+([A-Za-z]+)", day_label or "")
    if not m:
        return None, prev_month
    day_num = int(m.group(1))
    mon_name = m.group(2).strip().lower()
    month_num = MONTH_MAP.get(mon_name)
    if not month_num:
        return None, prev_month
    year = reference_year
    if prev_month is not None and month_num < prev_month and (prev_month - month_num) >= 6:
        year = reference_year + 1
    try:
        d = dt.date(year, month_num, day_num)
        return d.isoformat(), month_num
    except ValueError:
        return None, prev_month


def parse_rpl_fixtures_html(
    html_text: str,
    *,
    reference_year: int = 2026,
) -> dict[str, Any]:
    """Parse posters, rescheduled tags, dates, kickoff times, and scores from rwandapremierleague.rw/info/fixtures."""
    text = str(html_text or "")
    if "rp-poster" not in text and "rp-row" not in text:
        raise RplSourceError("RPL fixtures HTML missing expected .rp-poster / .rp-row markup")

    fixtures: list[dict[str, Any]] = []
    # Walk posters in document order
    poster_splits = re.split(r'<section\b[^>]*class="rp-poster[^"]*"[^>]*>', text, flags=re.IGNORECASE)
    cur_year = reference_year
    prev_month: int | None = None

    for chunk in poster_splits[1:]:
        chip_m = re.search(r'<span class="rp-chip[^"]*">\s*([^<]+?)\s*</span>', chunk, re.IGNORECASE)
        band_m = re.search(r'<span class="rp-band-title[^"]*">\s*([^<]+?)\s*</span>', chunk, re.IGNORECASE)
        chip_label = unescape(chip_m.group(1)).strip().upper() if chip_m else "FIXTURES"
        band_title = unescape(band_m.group(1)).strip() if band_m else ""
        mw_m = re.search(r"MATCHWEEK\s+(\d+)", band_title, re.IGNORECASE)
        poster_mw = int(mw_m.group(1)) if mw_m else None

        # Tokenize .rp-day headings and .rp-row blocks sequentially
        token_re = re.compile(
            r'<div class="rp-day">\s*([^<]+?)\s*</div>|'
            r'<div class="rp-row[^"]*"[^>]*onclick=\'openModal\((\{.*?\})\)\'[^>]*>([\s\S]*?)</a>?</div>\s*(?=<div class="rp-|<div class="rp-legend|</div>\s*</section>)',
            re.IGNORECASE,
        )
        # Fallback simpler matching: iterate over rp-day and openModal occurrences by index
        day_positions = [(m.start(), unescape(m.group(1)).strip()) for m in re.finditer(r'<div class="rp-day">\s*([^<]+?)\s*</div>', chunk, re.IGNORECASE)]
        row_matches = list(re.finditer(r'openModal\((\{[^\)]*\})\)', chunk))

        current_day_label = ""
        current_date_iso: str | None = None
        day_idx = 0

        parsed_rows: list[tuple[re.Match[str], dict[str, Any], str]] = []
        for rm in row_matches:
            try:
                modal_data = json.loads(unescape(rm.group(1)))
            except json.JSONDecodeError:
                continue
            home_raw = unescape(str(modal_data.get("home_team") or "")).strip()
            away_raw = unescape(str(modal_data.get("away_team") or "")).strip()
            home_canon = canonicalize_rpl_team(home_raw)
            away_canon = canonicalize_rpl_team(away_raw)
            ext_id = str(modal_data.get("id") or f"rpl-{poster_mw}-{home_canon}-{away_canon}")
            parsed_rows.append((rm, modal_data, ext_id))

        poster_fixtures: dict[str, dict[str, Any]] = {}
        poster_order: list[str] = []

        for idx, (rm, modal_data, ext_id) in enumerate(parsed_rows):
            pos = rm.start()
            while day_idx < len(day_positions) and day_positions[day_idx][0] < pos:
                current_day_label = day_positions[day_idx][1]
                parsed_iso, new_mon = _parse_rpl_day_date(
                    current_day_label, reference_year=cur_year, prev_month=prev_month
                )
                if prev_month is not None and new_mon is not None and new_mon < prev_month and (prev_month - new_mon) >= 6:
                    cur_year += 1
                prev_month = new_mon
                current_date_iso = parsed_iso
                day_idx += 1

            # Slice up to the next distinct fixture row (or next day header) so duplicate
            # openModal() attributes on the same row do not truncate .rp-tag / .rp-pill.
            next_pos = len(chunk)
            for j in range(idx + 1, len(parsed_rows)):
                if parsed_rows[j][2] != ext_id:
                    next_pos = parsed_rows[j][0].start()
                    break
            next_day_pos = day_positions[day_idx][0] if day_idx < len(day_positions) else len(chunk)
            row_slice = chunk[rm.end():min(next_pos, next_day_pos)]

            resch_m = re.search(r'<span class="rp-tag">\s*<b>\s*([^<]+?)\s*</b>\s*([^<]*?)</span>', row_slice, re.IGNORECASE)
            rescheduled_note = None
            if resch_m:
                rescheduled_note = f"{unescape(resch_m.group(1)).strip()} {unescape(resch_m.group(2)).strip()}".strip()

            pill_m = re.search(r'<span class="rp-pill[^"]*">\s*([^<]+?)\s*</span>', row_slice, re.IGNORECASE)
            pill_text = re.sub(r"\s+", " ", unescape(pill_m.group(1))).strip() if pill_m else ""

            home_raw = unescape(str(modal_data.get("home_team") or "")).strip()
            away_raw = unescape(str(modal_data.get("away_team") or "")).strip()
            home_canon = canonicalize_rpl_team(home_raw)
            away_canon = canonicalize_rpl_team(away_raw)

            home_score = None
            away_score = None
            kickoff_time = None
            status = "upcoming"
            time_m = re.fullmatch(r"(\d{1,2}):(\d{2})", pill_text)
            score_m = re.fullmatch(r"(\d{1,2})\s*-\s*(\d{1,2})", pill_text)
            score_colon_m = re.fullmatch(r"(\d{1,2})\s*:\s*(\d{1,2})", pill_text)
            if "POSTP" in pill_text.upper() or "PPD" in pill_text.upper():
                status = "postponed"
            elif score_m:
                home_score = int(score_m.group(1))
                away_score = int(score_m.group(2))
                status = "finished"
            elif chip_label == "RESULTS" and score_colon_m:
                home_score = int(score_colon_m.group(1))
                away_score = int(score_colon_m.group(2))
                status = "finished"
            elif time_m:
                hh, mm = int(time_m.group(1)), int(time_m.group(2))
                if 0 <= hh <= 23 and 0 <= mm <= 59:
                    kickoff_time = f"{hh:02d}:{mm:02d}"
            elif chip_label == "RESULTS":
                status = "finished"

            kickoff_cat_iso = None
            kickoff_ts = None
            if current_date_iso and kickoff_time:
                hh, mm = map(int, kickoff_time.split(":"))
                y, mo, da = map(int, current_date_iso.split("-"))
                kdt = dt.datetime(y, mo, da, hh, mm, tzinfo=KIGALI_TZ)
                kickoff_cat_iso = kdt.isoformat()
                kickoff_ts = kdt.timestamp()
            elif current_date_iso:
                y, mo, da = map(int, current_date_iso.split("-"))
                kdt = dt.datetime(y, mo, da, 15, 0, tzinfo=KIGALI_TZ)
                kickoff_cat_iso = kdt.isoformat()
                kickoff_ts = kdt.timestamp()

            entry = {
                "external_id": ext_id,
                "matchweek": poster_mw,
                "band_title": band_title,
                "chip": chip_label,
                "rescheduled_from": rescheduled_note,
                "day_label": current_day_label,
                "match_date": current_date_iso,
                "kickoff_time": kickoff_time,
                "kickoff_cat_iso": kickoff_cat_iso,
                "kickoff_ts": kickoff_ts,
                "pill": pill_text,
                "home_team": home_raw,
                "away_team": away_raw,
                "home_canonical": home_canon,
                "away_canonical": away_canon,
                "home_score": home_score,
                "away_score": away_score,
                "status": status,
            }

            prev = poster_fixtures.get(ext_id)
            if prev is None:
                poster_fixtures[ext_id] = entry
                poster_order.append(ext_id)
            else:
                # Keep the richer record when duplicate openModal() attributes exist
                prev_score = int(bool(prev["pill"])) + int(bool(prev["rescheduled_from"])) + int(prev["kickoff_time"] is not None) + int(prev["home_score"] is not None)
                curr_score = int(bool(entry["pill"])) + int(bool(entry["rescheduled_from"])) + int(entry["kickoff_time"] is not None) + int(entry["home_score"] is not None)
                if curr_score > prev_score:
                    poster_fixtures[ext_id] = entry

        for ext_id in poster_order:
            fixtures.append(poster_fixtures[ext_id])

    if not fixtures:
        raise RplSourceError("Parsed 0 fixtures from RPL fixtures HTML")

    return {
        "source": SOURCE_KEY,
        "count": len(fixtures),
        "fixtures": fixtures,
        "dates": sorted({f["match_date"] for f in fixtures if f.get("match_date")}),
    }


def parse_rpl_standings_html(html_text: str) -> dict[str, Any]:
    """Parse club standings rows from rwandapremierleague.rw/stats-table.php."""
    text = str(html_text or "")
    if "tvt-board" not in text or "tvt-row" not in text:
        raise RplSourceError("RPL standings HTML missing expected .tvt-board / .tvt-row table")

    mw_m = re.search(r'<span class="tvt-mw">\s*([^<]+?)\s*</span>', text, re.IGNORECASE)
    matchweek_label = unescape(mw_m.group(1)).strip() if mw_m else "Unknown"

    row_blocks = re.split(r'<div class="tvt-row(?![^"]*tvt-head)[^"]*">', text, flags=re.IGNORECASE)[1:]
    standings: list[dict[str, Any]] = []
    for block in row_blocks:
        pos_m = re.search(r'<span class="tvt-pos">\s*(\d+)\s*</span>', block, re.IGNORECASE)
        name_m = re.search(r'<b class="tvt-nm">\s*([^<]+?)\s*</b>', block, re.IGNORECASE)
        if not pos_m or not name_m:
            continue
        # Extract the numeric spans after tvt-seam
        seam_idx = block.find('<span class="tvt-seam">')
        stats_slice = block[seam_idx:] if seam_idx != -1 else block
        pts_m = re.search(r'<span class="tvt-pts">\s*(-?\d+)\s*</span>', stats_slice, re.IGNORECASE)
        raw_spans = re.findall(r'<span>\s*([+-]?\d+)\s*</span>', stats_slice)
        if len(raw_spans) < 7 or not pts_m:
            continue
        team_raw = unescape(name_m.group(1)).strip()
        standings.append({
            "rank": int(pos_m.group(1)),
            "team": team_raw,
            "team_canonical": canonicalize_rpl_team(team_raw),
            "played": int(raw_spans[0]),
            "won": int(raw_spans[1]),
            "drawn": int(raw_spans[2]),
            "lost": int(raw_spans[3]),
            "gf": int(raw_spans[4]),
            "ga": int(raw_spans[5]),
            "gd": int(raw_spans[6]),
            "points": int(pts_m.group(1)),
        })

    if not standings:
        raise RplSourceError("Parsed 0 standings rows from RPL standings HTML")

    return {
        "source": SOURCE_KEY,
        "matchweek": matchweek_label,
        "leader": standings[0]["team_canonical"],
        "count": len(standings),
        "standings": standings,
    }


def detect_fixture_drift(
    rpl_fixtures: list[dict[str, Any]],
    sportscore_matches: list[dict[str, Any]] | None,
    *,
    target_date: str | None = None,
) -> dict[str, Any]:
    """Alert when official RPL lists fixtures for a date that SportScore reports missing (`count: 0`)."""
    expected = [
        f for f in rpl_fixtures
        if (target_date is None or f.get("match_date") == target_date)
    ]
    ss_pairs = {
        (canonicalize_rpl_team(m.get("home", "")), canonicalize_rpl_team(m.get("away", "")))
        for m in (sportscore_matches or [])
    }
    missing = [
        {
            "external_id": f.get("external_id"),
            "match_date": f.get("match_date"),
            "home": f.get("home_canonical"),
            "away": f.get("away_canonical"),
            "rescheduled_from": f.get("rescheduled_from"),
        }
        for f in expected
        if (f.get("home_canonical"), f.get("away_canonical")) not in ss_pairs
    ]
    return {
        "drift_detected": len(missing) > 0,
        "official_count": len(expected),
        "sportscore_count": len(sportscore_matches or []),
        "missing_in_sportscore": missing,
    }


def cross_check_match_scores(
    primary_home: int,
    primary_away: int,
    secondary_home: int | None,
    secondary_away: int | None,
) -> dict[str, Any]:
    if secondary_home is None or secondary_away is None:
        return {
            "cross_check_status": "single_source",
            "mismatch": False,
            "detail": "Official RPL score only; secondary feed had no matching result",
        }
    p_str = f"{primary_home}-{primary_away}"
    s_str = f"{secondary_home}-{secondary_away}"
    if primary_home != secondary_home or primary_away != secondary_away:
        return {
            "cross_check_status": "mismatch",
            "mismatch": True,
            "detail": f"RPL official score ({p_str}) disagrees with secondary source ({s_str}); auto-proposal blocked",
        }
    return {
        "cross_check_status": "matched",
        "mismatch": False,
        "detail": f"Primary and secondary sources agree on {p_str}",
    }


def seed_rpl_teams(con) -> dict[str, int]:
    """Ensure canonical RPL football teams & external_ids exist cleanly."""
    now = time.time()
    team_ids: dict[str, int] = {}
    for club in CANONICAL_RPL_CLUBS:
        canon = club["canonical"]
        existing = con.execute(
            "SELECT id FROM teams WHERE sport='football' AND name=?",
            (canon,),
        ).fetchone()
        if existing:
            tid = int(existing["id"])
        else:
            tid = con.execute(
                "INSERT INTO teams (sport,league,name,abbreviation,provider_ref,updated) "
                "VALUES ('football','rwanda-premier-league',?,?,?,?)",
                (canon, club["short"], f"rpl:{club['short'].lower()}", now),
            ).lastrowid
        team_ids[canon] = tid
        con.execute(
            "INSERT INTO external_ids (source,entity_type,provider_id,entity_id) "
            "VALUES ('rpl_official','team',?,?) "
            "ON CONFLICT (source, entity_type, provider_id) DO NOTHING",
            (canon, tid),
        )
        con.execute(
            "INSERT INTO external_ids (source,entity_type,provider_id,entity_id) "
            "VALUES ('sportscore','team',?,?) "
            "ON CONFLICT (source, entity_type, provider_id) DO NOTHING",
            (club["sportscore_slug"], tid),
        )
    return team_ids


def sync_kickoff_closes(con, fixtures: list[dict[str, Any]], *, actor_id: int | None = None) -> list[dict[str, Any]]:
    """Sync rescheduled kickoff times onto linked open/scheduled football markets with audit logging."""
    updates: list[dict[str, Any]] = []
    now = time.time()
    for fx in fixtures:
        kickoff_ts = fx.get("kickoff_ts")
        if kickoff_ts is None:
            continue
        provider_ref = f"rpl:{fx['external_id']}"
        game = con.execute(
            "SELECT * FROM games WHERE sport='football' AND provider_ref=?",
            (provider_ref,),
        ).fetchone()
        if not game:
            continue
        prev_start = game["start_time"]
        if abs(float(prev_start or 0) - float(kickoff_ts)) < 60:
            continue
        con.execute(
            "UPDATE games SET start_time=?,last_updated=?,updated=? WHERE id=?",
            (kickoff_ts, now, now, game["id"]),
        )
        linked = con.execute(
            "SELECT m.id, m.closes_at, m.status FROM market_links ml "
            "JOIN markets m ON m.id=ml.market_id WHERE ml.entity_type='game' AND ml.entity_id=?",
            (game["id"],),
        ).fetchall()
        for m in linked:
            if m["status"] not in ("draft", "scheduled", "open"):
                continue
            old_close = m["closes_at"]
            new_latest = float(kickoff_ts) + POSTPONEMENT_WINDOW_SECONDS
            con.execute(
                "UPDATE markets SET closes_at=?,expected_publication_at=?,latest_determination_at=? WHERE id=?",
                (kickoff_ts, float(kickoff_ts) + 3 * 3600, new_latest, m["id"]),
            )
            lifecycle.audit(
                con,
                m["id"],
                "rpl-kickoff-synced",
                m["status"],
                m["status"],
                actor_id,
                {
                    "game_id": game["id"],
                    "provider_ref": provider_ref,
                    "old_closes_at": old_close,
                    "new_closes_at": kickoff_ts,
                    "rescheduled_from": fx.get("rescheduled_from"),
                },
            )
            updates.append({
                "market_id": m["id"],
                "game_id": game["id"],
                "old_closes_at": old_close,
                "new_closes_at": kickoff_ts,
            })
    return updates


def _normalize_rpl_status(raw_status: Any) -> str:
    val = str(raw_status or "").strip().lower()
    if val in ("finished", "final", "ft", "result", "completed"):
        return "finished"
    if val in ("live", "in_progress", "halftime", "ht"):
        return "live"
    if val in ("postponed", "delayed"):
        return "postponed"
    if val in ("cancelled", "canceled", "abandoned"):
        return "cancelled"
    return "upcoming"


def upsert_rpl_fixtures(
    con,
    fixtures: list[dict[str, Any]],
    *,
    team_ids: dict[str, int] | None = None,
    season: str = "2026-27",
) -> dict[str, Any]:
    """Upsert parsed RPL fixtures into `games` keyed by stable `rpl:{external_id}`.

    First-leg and return fixtures carry distinct external IDs and matchweeks, so
    they are stored as separate rows in `games` and re-imports remain idempotent.
    """
    now = time.time()
    canonical_map = team_ids if team_ids is not None else seed_rpl_teams(con)
    inserted = 0
    updated = 0
    skipped = 0
    game_ids: list[int] = []
    seen_refs: set[str] = set()

    for fx in fixtures:
        ext_id = str(fx.get("external_id") or "").strip()
        if not ext_id:
            skipped += 1
            continue
        provider_ref = f"rpl:{ext_id}"
        if provider_ref in seen_refs:
            continue
        seen_refs.add(provider_ref)

        home_canon = str(fx.get("home_canonical") or fx.get("home_team") or "").strip().upper()
        away_canon = str(fx.get("away_canonical") or fx.get("away_team") or "").strip().upper()
        home_name = str(fx.get("home_team") or home_canon).strip()
        away_name = str(fx.get("away_team") or away_canon).strip()
        home_tid = canonical_map.get(home_canon)
        away_tid = canonical_map.get(away_canon)
        kickoff_ts = fx.get("kickoff_ts")
        matchweek = fx.get("matchweek")
        try:
            mw_int = int(matchweek) if matchweek is not None else None
        except (TypeError, ValueError):
            mw_int = None
        status = _normalize_rpl_status(fx.get("status"))
        rescheduled = str(fx.get("rescheduled_from") or "").strip() or None
        status_text = rescheduled or (str(fx.get("pill") or "").strip() or None)
        home_score = None if fx.get("home_score") is None else str(fx.get("home_score"))
        away_score = None if fx.get("away_score") is None else str(fx.get("away_score"))

        existing = con.execute(
            "SELECT id, start_time, postponed_from FROM games "
            "WHERE sport='football' AND league='rwanda-premier-league' AND provider_ref=?",
            (provider_ref,),
        ).fetchone()
        if existing:
            prev_start = existing["start_time"]
            postponed_from = existing["postponed_from"]
            if (
                kickoff_ts is not None
                and prev_start is not None
                and abs(float(prev_start) - float(kickoff_ts)) >= 60
            ):
                postponed_from = float(prev_start)
            con.execute(
                "UPDATE games SET home_team_id=COALESCE(?,home_team_id),"
                "away_team_id=COALESCE(?,away_team_id),"
                "home_team_name=?,away_team_name=?,"
                "status=?,status_text=COALESCE(?,status_text),"
                "start_time=COALESCE(?,start_time),"
                "home_score=COALESCE(?,home_score),"
                "away_score=COALESCE(?,away_score),"
                "matchweek=COALESCE(?,matchweek),"
                "season=COALESCE(?,season),"
                "postponed_from=?,"
                "source_key='rpl_official',"
                "regulation_only=1,"
                "freshness='operator',"
                "last_updated=?,updated=? "
                "WHERE id=?",
                (
                    home_tid, away_tid, home_name, away_name,
                    status, status_text, kickoff_ts,
                    home_score, away_score, mw_int, season,
                    postponed_from, now, now, existing["id"],
                ),
            )
            updated += 1
            gid = int(existing["id"])
            game_ids.append(gid)
            has_ev = con.execute(
                "SELECT 1 FROM market_links WHERE entity_type='game' AND entity_id=? LIMIT 1",
                (gid,),
            ).fetchone()
            if has_ev:
                market_events.ensure_fixture_event(con, gid)
        else:
            gid = con.execute(
                "INSERT INTO games "
                "(sport,league,provider_ref,provider_id,home_team_id,away_team_id,"
                "home_team_name,away_team_name,status,status_text,start_time,"
                "home_score,away_score,matchweek,season,postponed_from,"
                "regulation_only,source_key,freshness,last_updated,updated) "
                "VALUES ('football','rwanda-premier-league',?,?,?,?,?,?,?,?,?,?,?,?,?,?,1,'rpl_official','operator',?,?)",
                (
                    provider_ref, ext_id, home_tid, away_tid,
                    home_name, away_name, status, status_text, kickoff_ts,
                    home_score, away_score, mw_int, season, None,
                    now, now,
                ),
            ).lastrowid
            inserted += 1
            game_ids.append(int(gid))

    return {
        "inserted": inserted,
        "updated": updated,
        "skipped": skipped,
        "total": inserted + updated,
        "game_ids": game_ids,
    }


def run_rpl_official(
    con,
    *,
    target: str = "fixtures",
    url: str | None = None,
    html_bytes: bytes | None = None,
    standings_html_bytes: bytes | None = None,
    fetch_remote: bool = False,
    fetcher=None,
    robots_text: str | None = None,
    sportscore_matches: list[dict[str, Any]] | None = None,
    sync_kickoffs: bool = True,
    archive_dir: str | None = None,
    actor_id: int | None = None,
    dry_run: bool = False,
) -> dict[str, Any]:
    """Operator-triggered RPL fixtures/standings ingest, fixture upsert, archival, and drift detection."""
    if not dry_run:
        db.assert_not_in_transaction(con, "rpl_official.run_rpl_official")
    if target not in ("fixtures", "standings"):
        raise RplSourceError("target must be 'fixtures' or 'standings'")
    target_url = validate_rpl_url(url or (FIXTURES_URL if target == "fixtures" else STANDINGS_URL))

    raw_bytes = html_bytes if target == "fixtures" else (standings_html_bytes or html_bytes)
    if raw_bytes is None and not fetch_remote:
        raise RplSourceError("Provide uploaded RPL HTML bytes or set fetch_remote=True")

    http_status = 200
    http_meta: dict[str, Any] = {"upload": raw_bytes is not None}

    if raw_bytes is None and fetch_remote:
        check_robots_allowed(target_url, robots_text=robots_text, fetcher=fetcher)
        resp = _fetch_url_resilient(target_url, fetcher=fetcher)
        http_status = int(getattr(resp, "status_code", 200) or 200)
        if http_status >= 400:
            raise RplSourceError(f"RPL official source returned HTTP {http_status} for {target_url}")
        raw_bytes = getattr(resp, "content", None)
        if raw_bytes is None:
            raw_bytes = str(getattr(resp, "text", "")).encode("utf-8")
        headers = getattr(resp, "headers", {}) or {}
        http_meta = {
            "status_code": http_status,
            "etag": headers.get("ETag") or headers.get("etag"),
            "last_modified": headers.get("Last-Modified") or headers.get("last-modified"),
            "content_type": headers.get("Content-Type") or "text/html",
        }

    html_text = (raw_bytes or b"").decode("utf-8", errors="replace")
    parsed = parse_rpl_fixtures_html(html_text) if target == "fixtures" else parse_rpl_standings_html(html_text)

    raw_payload = None
    obs = None
    fixture_upsert = None
    kickoff_updates: list[dict[str, Any]] = []
    drift = None

    if not dry_run:
        team_ids = seed_rpl_teams(con)
        raw_payload = evidence.store_raw_payload(
            con,
            None,
            target_url,
            raw_bytes or b"",
            http_status=http_status,
            content_type="text/html",
            http_meta=http_meta,
            archive_dir=archive_dir,
            save_artifact=True,
        )
        period_str = (
            parsed["dates"][0] if target == "fixtures" and parsed.get("dates")
            else dt.datetime.now(KIGALI_TZ).date().isoformat()
        )
        series = SERIES_FIXTURES if target == "fixtures" else SERIES_STANDINGS
        obs_val = str(parsed["count"])
        obs = runner.record_observation(
            con,
            source=SOURCE_KEY,
            series_code=series,
            period=period_str,
            value=obs_val,
            unit="count",
            raw_payload_id=raw_payload["id"],
            source_url=target_url,
            actor_id=actor_id,
        )
        if target == "fixtures":
            # Sync kickoff changes onto existing linked markets BEFORE updating games.start_time.
            if sync_kickoffs:
                kickoff_updates = sync_kickoff_closes(con, parsed["fixtures"], actor_id=actor_id)
            fixture_upsert = upsert_rpl_fixtures(con, parsed["fixtures"], team_ids=team_ids)

    if target == "fixtures" and sportscore_matches is not None:
        check_date = parsed["dates"][0] if parsed.get("dates") else None
        drift = detect_fixture_drift(parsed["fixtures"], sportscore_matches, target_date=check_date)

    return {
        "ok": True,
        "dry_run": dry_run,
        "source": SOURCE_KEY,
        "target": target,
        "url": target_url,
        "parsed": parsed,
        "raw_payload": raw_payload,
        "observation": obs,
        "fixtures_upserted": fixture_upsert,
        "kickoff_updates": kickoff_updates,
        "fixture_drift": drift,
    }


class RplOfficialAdapter:
    key = SOURCE_KEY

    def test_connection(self, config: dict[str, Any]) -> dict[str, Any]:
        return {
            "ok": True,
            "host": CANONICAL_HOST,
            "fixtures_url": FIXTURES_URL,
            "standings_url": STANDINGS_URL,
            "mode": "operator_until_20_confirmed",
        }

    def sync(self, con, source_row, config: dict[str, Any]):
        raise RplSourceError(
            "Scheduled polling for rpl_official stays gated until 20 manual-confirmed matches pass; use operator run."
        )
