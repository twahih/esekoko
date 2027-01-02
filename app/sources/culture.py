"""Culture & Entertainment source adapter (movies, charts, reviews, music, awards, festivals).

Provides structured ingestion for Culture prediction markets with honest source tagging:
- Live remote JSON polling is SSRF-safe and strictly host-allowlisted.
- Because third-party commercial entertainment APIs (e.g. Rotten Tomatoes, YouTube Charts,
  Billboard, Oscars, Box Office Mojo) require external API keys/licensing that are not yet
  provisioned in this environment, operators can ingest verified manual JSON snapshots OR
  generate clearly flagged test snapshots (`is_test_data=True`, `data_kind='test_snapshot'`)
  to exercise the complete end-to-end Culture creation, linking, observation, trading, and
  two-admin determination workflow.
"""

from __future__ import annotations

import datetime as dt
import json
from decimal import Decimal, InvalidOperation
from typing import Any
from urllib.parse import urlparse

from .. import connectors, db_core as db, evidence
from . import runner

SOURCE_KEY = "culture_feed"
USER_AGENT = "EsekokoMarkets/1.0 (+https://esekoko.rw)"
KIGALI_TZ = dt.timezone(dt.timedelta(hours=2))

ALLOWED_HOSTS = {
    "data.esekoko.rw",
    "charts.youtube.com",
    "www.boxofficemojo.com",
    "kworb.net",
    "api.themoviedb.org",
}

SERIES_CATALOG: dict[str, dict[str, Any]] = {
    "GLOBAL.CULTURE.MOVIE_CHARTS": {
        "series_code": "GLOBAL.CULTURE.MOVIE_CHARTS",
        "topic": "movies",
        "subtopic": "movie-charts",
        "label_en": "Weekly streaming movie views",
        "label_rw": "Indebwa z'amafilime mu cyumweru",
        "label_fr": "Vues hebdomadaires du film #1",
        "unit": "M views",
        "frequency": "weekly",
        "source_label": "Streaming Charts / Box Office (Culture Feed)",
        "default_thresholds": [15.0, 18.0, 22.0],
    },
    "GLOBAL.CULTURE.ROTTEN_TOMATOES": {
        "series_code": "GLOBAL.CULTURE.ROTTEN_TOMATOES",
        "topic": "movies",
        "subtopic": "rotten-tomatoes",
        "label_en": "Film Tomatometer critic score",
        "label_rw": "Amanota y'abanyamakuru ba filime",
        "label_fr": "Score critique Tomatometer",
        "unit": "%",
        "frequency": "weekly",
        "source_label": "Rotten Tomatoes Tomatometer (Culture Feed)",
        "default_thresholds": [65.0, 70.0, 80.0],
    },
    "GLOBAL.CULTURE.MUSIC_VIEWS": {
        "series_code": "GLOBAL.CULTURE.MUSIC_VIEWS",
        "topic": "music",
        "subtopic": "music-charts",
        "label_en": "Artist highest daily YouTube views",
        "label_rw": "Indebwa nyinshi za muzika ku munsi",
        "label_fr": "Vues quotidiennes maximales YouTube",
        "unit": "M views",
        "frequency": "daily",
        "source_label": "YouTube Global Music Charts (Culture Feed)",
        "default_thresholds": [10.0, 14.0, 14.5],
    },
    "GLOBAL.CULTURE.AWARDS": {
        "series_code": "GLOBAL.CULTURE.AWARDS",
        "topic": "awards",
        "subtopic": "oscars",
        "label_en": "Major awards winner announcement",
        "label_rw": "Utsinze ibihembo bikomeye",
        "label_fr": "Lauréat des grands prix",
        "unit": "winner",
        "frequency": "annual",
        "source_label": "Official Awards Ceremony (Culture Feed)",
        "default_thresholds": [1.0],
    },
    "RWA.CULTURE.FESTIVAL": {
        "series_code": "RWA.CULTURE.FESTIVAL",
        "topic": "art",
        "subtopic": "festivals",
        "label_en": "Kigali Arts & Film Festival attendance",
        "label_rw": "Abitabiriye iserukiramuco i Kigali",
        "label_fr": "Affluence du Festival de Kigali",
        "unit": "attendees",
        "frequency": "annual",
        "source_label": "Kigali Cultural Calendar (Culture Feed)",
        "default_thresholds": [20000.0, 25000.0, 30000.0],
    },
    "GLOBAL.CULTURE.TELEVISION": {
        "series_code": "GLOBAL.CULTURE.TELEVISION",
        "topic": "television",
        "subtopic": "tv-charts",
        "label_en": "Global TV series weekly hours watched",
        "label_rw": "Amasaha ya televiziyo mu cyumweru",
        "label_fr": "Heures de visionnage TV hebdomadaires",
        "unit": "M hours",
        "frequency": "weekly",
        "source_label": "TV Streaming Charts (Culture Feed)",
        "default_thresholds": [25.0, 40.0, 55.0],
    },
    "GLOBAL.CULTURE.GAMING": {
        "series_code": "GLOBAL.CULTURE.GAMING",
        "topic": "video-games",
        "subtopic": "releases",
        "label_en": "Video game launch milestone",
        "label_rw": "Isohoka ry'imikino ya elegitoroniki",
        "label_fr": "Sortie majeure de jeu vidéo",
        "unit": "M copies",
        "frequency": "annual",
        "source_label": "Publisher Release Disclosures (Culture Feed)",
        "default_thresholds": [10.0, 15.0, 20.0],
    },
}

CULTURE_CHECKLIST_KEYS = (
    "official_source_confirmed",
    "measurement_window_verified",
    "methodology_and_region_confirmed",
)

TEST_SNAPSHOT_DEFAULTS: dict[str, dict[str, Any]] = {
    "GLOBAL.CULTURE.MOVIE_CHARTS": {"value": 16.4, "title": "Weekly #1 Streaming Movie (Test Snapshot)"},
    "GLOBAL.CULTURE.ROTTEN_TOMATOES": {"value": 72, "title": "Remain Tomatometer Score (Test Snapshot)"},
    "GLOBAL.CULTURE.MUSIC_VIEWS": {"value": 14.8, "title": "Burna Boy Peak Daily YouTube Views (Test Snapshot)"},
    "RWA.CULTURE.FESTIVAL": {"value": 26450, "title": "Kigali Film & Arts Festival Attendance (Test Snapshot)"},
    "GLOBAL.CULTURE.TELEVISION": {"value": 43.2, "title": "Top Global Series Weekly Hours (Test Snapshot)"},
    "GLOBAL.CULTURE.GAMING": {"value": 18.5, "title": "Major Release Week-1 Sales (Test Snapshot)"},
    "GLOBAL.CULTURE.AWARDS": {"value": 1, "title": "Official Awards Ceremony Result (Test Snapshot)"},
}


class CultureSourceError(ValueError):
    """Raised when Culture source validation or parsing fails."""


def validate_culture_url(url: str) -> str:
    raw = str(url or "").strip()
    parsed = urlparse(raw)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "https":
        raise CultureSourceError("Culture source URL must use HTTPS")
    if host not in ALLOWED_HOSTS:
        allowed_str = ", ".join(sorted(ALLOWED_HOSTS))
        raise CultureSourceError(f"Culture source host must be one of ({allowed_str}), got '{host}'")
    return raw


def validate_culture_checklist(checklist: dict[str, Any] | None) -> dict[str, bool]:
    if not isinstance(checklist, dict):
        raise CultureSourceError("Culture determinations require the Culture verification checklist")
    normalized: dict[str, bool] = {}
    missing = []
    for key in CULTURE_CHECKLIST_KEYS:
        val = bool(checklist.get(key))
        normalized[key] = val
        if not val:
            missing.append(key)
    if missing:
        raise CultureSourceError(
            "Complete all Culture verification checklist items: " + ", ".join(missing)
        )
    return normalized


def normalize_series_code(series_code: str | None) -> str:
    code = (series_code or "GLOBAL.CULTURE.MUSIC_VIEWS").strip().upper()
    if code not in SERIES_CATALOG:
        allowed = ", ".join(sorted(SERIES_CATALOG.keys()))
        raise CultureSourceError(f"Unsupported Culture series_code '{code}'. Choose one of: {allowed}")
    return code


def build_test_snapshot_bytes(
    *,
    series_code: str,
    period: str,
    value: float | str | None = None,
    subject: str | None = None,
) -> bytes:
    code = normalize_series_code(series_code)
    meta = SERIES_CATALOG[code]
    default = TEST_SNAPSHOT_DEFAULTS[code]
    resolved_value = default["value"] if value is None else value
    payload = {
        "source": SOURCE_KEY,
        "series_code": code,
        "topic": meta["topic"],
        "subtopic": meta["subtopic"],
        "period": period,
        "value": resolved_value,
        "unit": meta["unit"],
        "subject": (subject or default["title"]).strip(),
        "data_kind": "test_snapshot",
        "is_test_data": True,
        "disclaimer": (
            "TEST DATA — simulated Culture reading generated in-app because "
            "no live commercial entertainment API credentials are configured."
        ),
        "retrieved_at": dt.datetime.now(KIGALI_TZ).isoformat(),
    }
    return json.dumps(payload, indent=2, sort_keys=True).encode("utf-8")


def parse_culture_json(raw_bytes: bytes) -> dict[str, Any]:
    if not raw_bytes:
        raise CultureSourceError("Empty Culture feed payload")
    try:
        data = json.loads(raw_bytes.decode("utf-8", errors="replace"))
    except json.JSONDecodeError as exc:
        raise CultureSourceError(f"Malformed Culture JSON payload: {exc}") from exc

    if not isinstance(data, dict):
        raise CultureSourceError("Culture JSON payload must be an object")

    series_code = normalize_series_code(data.get("series_code"))
    meta = SERIES_CATALOG[series_code]
    raw_val = data.get("value")
    if raw_val is None or str(raw_val).strip() == "":
        raise CultureSourceError("Culture payload missing required 'value' field")

    if meta["unit"] != "winner":
        try:
            num = Decimal(str(raw_val).strip())
            if num < 0:
                raise CultureSourceError("Culture metric value cannot be negative")
            clean_val = format(num.normalize(), "f")
        except InvalidOperation as exc:
            raise CultureSourceError(f"Culture numeric value invalid: '{raw_val}'") from exc
    else:
        clean_val = str(raw_val).strip()

    period = str(data.get("period") or dt.datetime.now(KIGALI_TZ).strftime("%Y-%m")).strip()
    if len(period) < 4 or len(period) > 40:
        raise CultureSourceError("Culture payload 'period' must be 4–40 characters (e.g. 2027-01 or 2027-W02)")

    data_kind = str(data.get("data_kind") or "operator_verified").strip().lower()
    if data_kind not in ("test_snapshot", "operator_verified", "remote_feed"):
        data_kind = "operator_verified"
    is_test_data = bool(data.get("is_test_data") or data_kind == "test_snapshot")

    return {
        "source": SOURCE_KEY,
        "series_code": series_code,
        "topic": str(data.get("topic") or meta["topic"]),
        "subtopic": str(data.get("subtopic") or meta["subtopic"]),
        "period": period,
        "value": clean_val,
        "unit": str(data.get("unit") or meta["unit"]),
        "subject": str(data.get("subject") or meta["label_en"]),
        "data_kind": data_kind,
        "is_test_data": is_test_data,
        "disclaimer": str(data.get("disclaimer") or ""),
    }


def run_culture(
    con,
    *,
    series_code: str = "GLOBAL.CULTURE.MUSIC_VIEWS",
    period: str | None = None,
    url: str | None = None,
    raw_bytes: bytes | None = None,
    fetch_remote: bool = False,
    use_test_snapshot: bool = False,
    test_value: float | str | None = None,
    subject: str | None = None,
    fetcher=None,
    archive_dir: str | None = None,
    actor_id: int | None = None,
    dry_run: bool = False,
) -> dict[str, Any]:
    if not dry_run:
        db.assert_not_in_transaction(con, "culture.run_culture")
    obs_period = (period or dt.datetime.now(KIGALI_TZ).strftime("%Y-%m")).strip()
    norm_code = normalize_series_code(series_code)

    if use_test_snapshot:
        target_url = f"https://data.esekoko.rw/test-snapshots/culture/{norm_code.lower()}/{obs_period}.json"
        payload_bytes = build_test_snapshot_bytes(
            series_code=norm_code,
            period=obs_period,
            value=test_value,
            subject=subject,
        )
        http_status = 200
        http_meta: dict[str, Any] = {"upload": True, "is_test_data": True, "data_kind": "test_snapshot"}
    elif raw_bytes is not None:
        target_url = validate_culture_url(url) if url else f"https://data.esekoko.rw/manual/culture/{norm_code.lower()}/{obs_period}.json"
        payload_bytes = raw_bytes
        http_status = 200
        http_meta = {"upload": True, "is_test_data": False, "data_kind": "operator_verified"}
    elif fetch_remote:
        if not url:
            raise CultureSourceError(
                "No live commercial Culture API endpoint is configured. Provide an allowlisted HTTPS URL, "
                "upload a JSON snapshot, or enable 'Use clearly tagged test snapshot'."
            )
        target_url = validate_culture_url(url)
        call = fetcher or (lambda u: connectors.fetch_safe(u, headers={"User-Agent": USER_AGENT}, timeout=15.0))
        resp = call(target_url)
        http_status = int(getattr(resp, "status_code", 200) or 200)
        if http_status >= 400:
            raise CultureSourceError(f"Culture remote feed returned HTTP {http_status}")
        payload_bytes = getattr(resp, "content", None)
        if payload_bytes is None:
            payload_bytes = str(getattr(resp, "text", "")).encode("utf-8")
        http_meta = {"status_code": http_status, "content_type": "application/json", "data_kind": "remote_feed"}
    else:
        raise CultureSourceError(
            "Provide Culture JSON snapshot bytes, an allowlisted HTTPS URL with fetch_remote=True, "
            "or set use_test_snapshot=True."
        )

    parsed = parse_culture_json(payload_bytes)
    raw_payload = None
    obs = None
    if not dry_run:
        raw_payload = evidence.store_raw_payload(
            con,
            None,
            target_url,
            payload_bytes,
            http_status=http_status,
            content_type="application/json",
            http_meta=http_meta,
            archive_dir=archive_dir,
            save_artifact=True,
        )
        obs = runner.record_observation(
            con,
            source=SOURCE_KEY,
            series_code=parsed["series_code"],
            period=parsed["period"],
            value=parsed["value"],
            unit=parsed["unit"],
            raw_payload_id=raw_payload["id"],
            source_url=target_url,
            actor_id=actor_id,
        )
    return {
        "ok": True,
        "dry_run": dry_run,
        "source": SOURCE_KEY,
        "series_code": parsed["series_code"],
        "period": parsed["period"],
        "is_test_data": parsed["is_test_data"],
        "data_kind": parsed["data_kind"],
        "parsed": parsed,
        "raw_payload": raw_payload,
        "observation": obs,
    }


class CultureAdapter:
    key = SOURCE_KEY

    def test_connection(self, config: dict[str, Any]) -> dict[str, Any]:
        return {
            "ok": True,
            "mode": "operator_snapshot_and_test_data",
            "live_api_configured": False,
            "series": list(SERIES_CATALOG.keys()),
            "allowed_hosts": sorted(ALLOWED_HOSTS),
            "note": (
                "Supports manual verified JSON snapshots and clearly tagged test snapshots; "
                "external commercial entertainment feeds require provider credentials."
            ),
        }

    def sync(self, con, source_row, config: dict[str, Any]):
        cfg = config or {}
        url = str(cfg.get("feed_url") or "").strip() or None
        series_code = str(cfg.get("series_code") or "GLOBAL.CULTURE.MUSIC_VIEWS").strip()
        if url:
            return run_culture(con, series_code=series_code, url=url, fetch_remote=True)
        return run_culture(con, series_code=series_code, use_test_snapshot=True)
