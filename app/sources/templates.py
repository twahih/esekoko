"""Canonical market templates and honest source capability metadata."""
from __future__ import annotations

import json
import time
from typing import Any


DEFAULT_MARKET_TEMPLATES: list[dict[str, Any]] = [
    {
        "template_key": "nba_moneyline_2way",
        "name": "NBA Moneyline (2-Way)",
        "category": "Sports",
        "event_kind": "fixture",
        "outcome_mode": "binary_moneyline",
        "resolution_source": "NBA.com official final score",
        "title_pattern": "Who will win the NBA game: {away_team} vs {home_team}?",
        "rules_pattern": (
            "YES if {home_team} wins this game, including overtime. "
            "NO if {away_team} wins. NBA.com is the official source for the final score. "
            "If the game is not played within 48 hours of its scheduled start, this market is void."
        ),
        "required_inputs": ["home_team", "away_team", "start_time"],
        "default_open_offset_seconds": -24 * 3600,
        "default_close_offset_seconds": 0,
        "default_real_money_eligible": False,
        "description": "Single YES/NO binary contract for a basketball matchup including overtime.",
    },
    {
        "template_key": "football_3way_90m",
        "name": "Football Match Result (3-Way, 90 min)",
        "category": "Sports",
        "event_kind": "fixture",
        "outcome_mode": "three_way_90m",
        "resolution_source": "Rwanda Premier League Official (rwandapremierleague.rw)",
        "title_pattern": "{home_team} vs {away_team} — {outcome_label} (90 min)",
        "rules_pattern": (
            "YES if the match ends with {outcome_condition} at the end of 90 minutes "
            "plus stoppage time. Extra time and penalty shootouts do not count. "
            "Official source: rwandapremierleague.rw."
        ),
        "required_inputs": ["home_team", "away_team", "start_time"],
        "default_open_offset_seconds": -7 * 24 * 3600,
        "default_close_offset_seconds": 0,
        "default_real_money_eligible": False,
        "description": "Creates three linked draft binary markets (Home win, Draw, Away win) for one football fixture.",
    },
    {
        "template_key": "cpi_threshold_binary",
        "name": "NISR Urban CPI Threshold",
        "category": "Economy",
        "event_kind": "group",
        "outcome_mode": "numeric_threshold",
        "resolution_source": "NISR Consumer Price Index (Urban YoY)",
        "title_pattern": "Will Rwanda Urban CPI YoY for {period} be {comparison_label} {threshold}%?",
        "rules_pattern": (
            "YES if the first-published NISR Urban CPI year-on-year figure for {period} "
            "satisfies {comparison_label} {threshold}%. Subsequent revisions do not change settlement."
        ),
        "required_inputs": ["period", "comparison", "threshold_value"],
        "default_open_offset_seconds": 0,
        "default_close_offset_seconds": 0,
        "default_real_money_eligible": False,
        "description": "Binary inflation threshold resolved from NISR first-published Urban CPI YoY reading.",
    },
    {
        "template_key": "cpi_bucket_group",
        "name": "NISR Urban CPI Bucket Group",
        "category": "Economy",
        "event_kind": "group",
        "outcome_mode": "mutually_exclusive_group",
        "resolution_source": "NISR Consumer Price Index (Urban YoY)",
        "title_pattern": "Rwanda Urban CPI YoY — {period}",
        "rules_pattern": (
            "Mutually exclusive bucket group resolved from the first-published NISR Urban CPI "
            "year-on-year reading for {period}."
        ),
        "required_inputs": ["period", "buckets"],
        "default_open_offset_seconds": 0,
        "default_close_offset_seconds": 0,
        "default_real_money_eligible": False,
        "description": "Container event holding mutually exclusive inflation range markets.",
    },
    {
        "template_key": "fx_threshold_binary",
        "name": "BNR USD/RWF Exchange Rate Threshold",
        "category": "Finance",
        "event_kind": "group",
        "outcome_mode": "numeric_threshold",
        "resolution_source": "BNR Official Exchange Rate (Average USD/RWF)",
        "title_pattern": "Will BNR official average USD/RWF for {period} be {comparison_label} {threshold}?",
        "rules_pattern": (
            "YES if the first-published BNR official average USD/RWF rate for {period} "
            "satisfies {comparison_label} {threshold} RWF."
        ),
        "required_inputs": ["period", "comparison", "threshold_value"],
        "default_open_offset_seconds": 0,
        "default_close_offset_seconds": 0,
        "default_real_money_eligible": False,
        "description": "Foreign exchange threshold contract anchored to BNR official rates.",
    },
    {
        "template_key": "weather_rain_threshold",
        "name": "Kigali Rainfall Threshold (Open-Meteo)",
        "category": "Weather & farming",
        "event_kind": "group",
        "outcome_mode": "numeric_threshold",
        "resolution_source": "Open-Meteo Kigali / Meteo Rwanda",
        "title_pattern": "Will Kigali total rainfall for {period} be {comparison_label} {threshold} mm?",
        "rules_pattern": (
            "YES if total Kigali precipitation recorded by Open-Meteo / Meteo Rwanda for {period} "
            "satisfies {comparison_label} {threshold} mm."
        ),
        "required_inputs": ["period", "comparison", "threshold_value"],
        "default_open_offset_seconds": 0,
        "default_close_offset_seconds": 0,
        "default_real_money_eligible": False,
        "description": "Binary rainfall threshold market linked directly to RWA.WEATHER.KIGALI.RAIN.MM readings.",
    },
    {
        "template_key": "weather_rain_bucket_group",
        "name": "Kigali Rainfall Event Group (Kalshi-style)",
        "category": "Weather & farming",
        "event_kind": "group",
        "outcome_mode": "mutually_exclusive_group",
        "resolution_source": "Open-Meteo Kigali / Meteo Rwanda",
        "title_pattern": "Kigali Rainfall — {period}",
        "rules_pattern": (
            "Group of related rainfall threshold markets settled from Open-Meteo Kigali / "
            "Meteo Rwanda precipitation totals for {period}."
        ),
        "required_inputs": ["period", "thresholds"],
        "default_open_offset_seconds": 0,
        "default_close_offset_seconds": 0,
        "default_real_money_eligible": False,
        "description": "Kalshi-style weather event grouping multiple precipitation threshold contracts under one card.",
    },
    {
        "template_key": "manual_binary",
        "name": "Custom Manual Binary Market",
        "category": "Economy",
        "event_kind": "group",
        "outcome_mode": "manual_binary",
        "resolution_source": "Operator-specified official source",
        "title_pattern": "{title}",
        "rules_pattern": "{rules}",
        "required_inputs": ["title", "rules", "source", "closes_at"],
        "default_open_offset_seconds": 0,
        "default_close_offset_seconds": 0,
        "default_real_money_eligible": False,
        "description": "Flexible YES/NO market created and resolved manually with two-admin review.",
    },
    {
        "template_key": "culture_threshold_binary",
        "name": "Culture Chart / Review Score Threshold",
        "category": "Culture",
        "event_kind": "group",
        "outcome_mode": "numeric_threshold",
        "resolution_source": "Culture & Entertainment Feed (Charts, Reviews, Awards & Festivals)",
        "title_pattern": "Will {subject} for {period} be {comparison_label} {threshold}?",
        "rules_pattern": (
            "YES if the official verified figure (or clearly tagged test snapshot in play mode) "
            "for {subject} in {period} satisfies {comparison_label} {threshold}."
        ),
        "required_inputs": ["period", "comparison", "threshold_value"],
        "default_open_offset_seconds": 0,
        "default_close_offset_seconds": 0,
        "default_real_money_eligible": False,
        "description": "Binary Culture milestone linked to GLOBAL.CULTURE.* or RWA.CULTURE.* series.",
    },
    {
        "template_key": "culture_multi_outcome",
        "name": "Culture Awards / Nominees Event Group",
        "category": "Culture",
        "event_kind": "group",
        "outcome_mode": "mutually_exclusive_group",
        "resolution_source": "Official Awards / Festival Announcement (Culture Feed)",
        "title_pattern": "{title} — {period}",
        "rules_pattern": (
            "Mutually exclusive Culture event resolved from the official ceremony, chart, "
            "or verified announcement for {period}."
        ),
        "required_inputs": ["period", "outcomes"],
        "default_open_offset_seconds": 0,
        "default_close_offset_seconds": 0,
        "default_real_money_eligible": False,
        "description": "Multi-outcome Culture card (e.g. Best Picture, Album of the Year, Festival Winner).",
    },
]


SOURCE_CAPABILITIES: dict[str, dict[str, Any]] = {
    "sportscore": {
        "ingestion_mode": "scheduled",
        "ingestion_label": "Scheduled feed",
        "supports_scheduled_sync": True,
        "supports_manual_run": True,
        "supports_auto_draft": True,
        "supports_auto_publish": False,  # True only when ISOKO_MODE=play via Events tab Auto-create
        "supports_auto_propose": False,
        "supports_auto_settle": False,
        "runner_endpoint": "/api/admin/data-sources/{id}/sync",
        "output_type": "fixtures",
        "notes": "Imports fixtures, schedules, and scores into Events. Markets are created explicitly from Markets → Events (Draft or Auto-create).",
    },
    "dummy": {
        "ingestion_mode": "scheduled",
        "ingestion_label": "Test feed",
        "supports_scheduled_sync": True,
        "supports_manual_run": True,
        "supports_auto_draft": False,
        "supports_auto_publish": False,
        "supports_auto_propose": False,
        "supports_auto_settle": False,
        "runner_endpoint": "/api/admin/data-sources/{id}/sync",
        "output_type": "observations",
        "notes": "Synthetic test feed for verifying scheduler and run history plumbing.",
    },
    "rpl_official": {
        "ingestion_mode": "operator_manual",
        "ingestion_label": "Operator import",
        "supports_scheduled_sync": False,
        "supports_manual_run": True,
        "supports_auto_draft": False,
        "supports_auto_publish": False,
        "supports_auto_propose": False,
        "supports_auto_settle": False,
        "runner_endpoint": "/api/admin/sources/rpl/run",
        "output_type": "fixtures",
        "notes": "Imports fixtures directly into the Event Catalogue (distinct rpl:{id} keys). Markets are created as drafts via template.",
    },
    "nisr_cpi": {
        "ingestion_mode": "operator_manual",
        "ingestion_label": "Operator import",
        "supports_scheduled_sync": False,
        "supports_manual_run": True,
        "supports_auto_draft": False,
        "supports_auto_publish": False,
        "supports_auto_propose": False,
        "supports_auto_settle": False,
        "runner_endpoint": "/api/admin/sources/nisr_cpi/run",
        "output_type": "observations",
        "notes": "Uploads or fetches NISR Urban CPI releases with HTML/PDF cross-checking before proposing resolutions.",
    },
    "bnr_fx": {
        "ingestion_mode": "operator_manual",
        "ingestion_label": "Operator import",
        "supports_scheduled_sync": False,
        "supports_manual_run": True,
        "supports_auto_draft": False,
        "supports_auto_publish": False,
        "supports_auto_propose": False,
        "supports_auto_settle": False,
        "runner_endpoint": "/api/admin/sources/bnr_fx/run",
        "output_type": "observations",
        "notes": "Records official USD/RWF average rates. Remote polling requires FEATURE_BNR_FX=1.",
    },
    "bnr_cbr": {
        "ingestion_mode": "operator_manual",
        "ingestion_label": "Operator import",
        "supports_scheduled_sync": False,
        "supports_manual_run": True,
        "supports_auto_draft": False,
        "supports_auto_publish": False,
        "supports_auto_propose": False,
        "supports_auto_settle": False,
        "runner_endpoint": "/api/admin/sources/bnr_cbr/run",
        "output_type": "observations",
        "notes": "Parses BNR Monetary Policy Committee policy rate releases for resolution review.",
    },
    "open_meteo": {
        "ingestion_mode": "operator_manual",
        "ingestion_label": "Operator import",
        "supports_scheduled_sync": False,
        "supports_manual_run": True,
        "supports_auto_draft": False,
        "supports_auto_publish": False,
        "supports_auto_propose": False,
        "supports_auto_settle": False,
        "runner_endpoint": "/api/admin/sources/open_meteo/run",
        "output_type": "observations",
        "notes": "Fetches rainfall readings. Resolution only enables when observation period matches a linked closed market.",
    },
    "rse": {
        "ingestion_mode": "operator_manual",
        "ingestion_label": "Operator import",
        "supports_scheduled_sync": False,
        "supports_manual_run": True,
        "supports_auto_draft": False,
        "supports_auto_publish": False,
        "supports_auto_propose": False,
        "supports_auto_settle": False,
        "runner_endpoint": "/api/admin/sources/rse/run",
        "output_type": "observations",
        "notes": "Parses Rwanda Stock Exchange bulletin disclosures.",
    },
    "worldbank": {
        "ingestion_mode": "operator_manual",
        "ingestion_label": "Operator import",
        "supports_scheduled_sync": False,
        "supports_manual_run": True,
        "supports_auto_draft": False,
        "supports_auto_publish": False,
        "supports_auto_propose": False,
        "supports_auto_settle": False,
        "runner_endpoint": "/api/admin/sources/worldbank/run",
        "output_type": "observations",
        "notes": "Imports Rwanda annual macro indicators from World Bank Open Data.",
    },
    "rdb": {
        "ingestion_mode": "manual_only",
        "ingestion_label": "Manual evidence only",
        "supports_scheduled_sync": False,
        "supports_manual_run": False,
        "supports_auto_draft": False,
        "supports_auto_publish": False,
        "supports_auto_propose": False,
        "supports_auto_settle": False,
        "runner_endpoint": None,
        "output_type": "observations",
        "notes": "Automated connector is not implemented. Upload evidence under Evidence Archive and record a manual reading.",
    },
    "culture_feed": {
        "ingestion_mode": "operator_manual",
        "ingestion_label": "Operator snapshot / test data",
        "supports_scheduled_sync": False,
        "supports_manual_run": True,
        "supports_auto_draft": False,
        "supports_auto_publish": False,
        "supports_auto_propose": False,
        "supports_auto_settle": False,
        "runner_endpoint": "/api/admin/sources/culture/run",
        "output_type": "observations",
        "notes": (
            "Ingests verified JSON snapshots, allowlisted HTTPS cultural feeds, or clearly tagged "
            "test snapshots for Movies, Rotten Tomatoes, Music Charts, Awards, TV, Gaming, and Kigali Festivals."
        ),
    },
    "api_football": {
        "ingestion_mode": "feature_flagged",
        "ingestion_label": "Feature flagged (off)",
        "supports_scheduled_sync": False,
        "supports_manual_run": False,
        "supports_auto_draft": False,
        "supports_auto_publish": False,
        "supports_auto_propose": False,
        "supports_auto_settle": False,
        "runner_endpoint": None,
        "output_type": "fixtures",
        "notes": "Secondary cross-check feed is gated behind FEATURE_API_FOOTBALL and not yet active for scheduled sync.",
    },
}


def get_source_capability(source_key: str, *, mode: str = "play") -> dict[str, Any]:
    base = SOURCE_CAPABILITIES.get(source_key, {
        "ingestion_mode": "manual_only",
        "ingestion_label": "Manual only",
        "supports_scheduled_sync": False,
        "supports_manual_run": False,
        "supports_auto_draft": False,
        "supports_auto_publish": False,
        "supports_auto_propose": False,
        "supports_auto_settle": False,
        "runner_endpoint": None,
        "output_type": "observations",
        "notes": "No automated runner registered for this source.",
    })
    cap = dict(base)
    if source_key == "sportscore" and mode == "play":
        cap["supports_auto_publish"] = True
        cap["notes"] = (
            "Automatically polls NBA fixtures into the Event Catalogue only. "
            "Syncing never creates or publishes markets; create markets explicitly from Markets → Events."
        )
    return cap


def ensure_default_templates(con) -> None:
    """Idempotently ensure canonical market templates exist in `market_templates`."""
    now = time.time()
    for tpl in DEFAULT_MARKET_TEMPLATES:
        con.execute(
            "INSERT INTO market_templates "
            "(template_key,name,category,event_kind,outcome_mode,resolution_source,"
            "title_pattern,rules_pattern,required_inputs_json,"
            "default_open_offset_seconds,default_close_offset_seconds,"
            "default_real_money_eligible,enabled,description,updated) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,1,?,?) "
            "ON CONFLICT (template_key) DO NOTHING",
            (
                tpl["template_key"],
                tpl["name"],
                tpl["category"],
                tpl["event_kind"],
                tpl["outcome_mode"],
                tpl["resolution_source"],
                tpl["title_pattern"],
                tpl["rules_pattern"],
                json.dumps(tpl["required_inputs"]),
                int(tpl["default_open_offset_seconds"]),
                int(tpl["default_close_offset_seconds"]),
                int(bool(tpl["default_real_money_eligible"])),
                tpl["description"],
                now,
            ),
        )
