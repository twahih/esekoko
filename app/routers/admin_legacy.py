"""Core exchange admin operations: readiness, sources, evidence, KYC, risk, markets, determinations, NBA & liquidity."""
from __future__ import annotations

import base64
import binascii
import csv
import datetime as dt
import json
import re
import secrets
import time
from io import StringIO
from typing import Any
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse, JSONResponse

from .. import (
    branding,
    connectors,
    db_core as db,
    engine,
    evidence,
    lifecycle,
    market_copy,
    pg,
    rbac,
    seed,
    sources,
)
from ..config import Settings
from ..container import AppContainer, audit_admin, get_container, get_db, get_settings, require_admin_roles
from ..market_views import (
    connector_view,
    detect_market_source_key,
    has_position,
    has_traded,
    increment_manual_confirmation,
    market_scope,
    market_view,
    record_gate_outcome,
)
from ..nba_makers import configure_nba_market_maker, ensure_maker_user
from ..nba_sync import ensure_game_market_draft, game_team_names
from ..payment_flows import check_payment
from ..schemas import (
    Adjustment,
    ApiKeyCreate,
    AutomationGateToggle,
    BnrCbrRunRequest,
    BnrFxRunRequest,
    BulkDeterminationApproval,
    BulkGamePublish,
    Clarification,
    CloneMarket,
    ConnectorProposalPromoteRequest,
    ConnectorSave,
    ConnectorUpdate,
    CultureRunRequest,
    DataSourceSave,
    DeterminationProposal,
    DisputeDecision,
    EmergencyStop,
    EvidenceCaptureRequest,
    KycDecision,
    LiquidityMarket,
    LiquiditySwitch,
    LivePositionCap,
    LogoSetting,
    ManualObservationCreate,
    MarketImport,
    MarketWording,
    MpcHaltRequest,
    NewEvent,
    NewMarket,
    NisrCpiRunRequest,
    ObservationPromoteRequest,
    OpenMeteoRunRequest,
    PublishMarketRequest,
    ReviewReason,
    RiskLimit,
    RoleAssignment,
    RplRunRequest,
    RseRunRequest,
    ScheduleMarket,
    SuspendUser,
    UserLimit,
    WORDING_FIELDS,
    WebhookSave,
    WorldBankRunRequest,
    _market_wording_meta,
)
from ..security import sha
from ..sources import (
    api_football,
    bnr_fx,
    crosscheck,
    culture,
    nisr_cpi,
    open_meteo,
    rpl_official,
    rse,
    rss_atom,
    runner,
    sportscore,
    worldbank,
    x_api,
    youtube_api,
)
from ..worker_callbacks import _game_timestamp, _upsert_sportscore_game

router = APIRouter()


def _lifecycle_tick(con: Any, settings: Settings) -> None:
    with db.tx(con):
        lifecycle.process_due(con, settings.dispute_window_seconds)


def _validate_market_publish_ready(
    con: Any,
    market: Any,
    *,
    opens_at: float,
    closes_at: float,
    require_future_open: bool,
) -> None:
    now = time.time()
    if require_future_open and opens_at < now:
        raise HTTPException(400, "Opening must be now or later, and before closing")
    if closes_at <= now:
        raise HTTPException(400, "Closing time must be in the future before publishing")
    if closes_at <= opens_at:
        raise HTTPException(400, "Opening must precede closing")
    if not all(
        (market[f"title_{locale}"] or "").strip() and (market[f"rules_{locale}"] or "").strip()
        for locale in db.LOCALES
    ):
        raise HTTPException(400, "Complete the market title and rules in all three languages")
    w_meta = _market_wording_meta(market)
    if not w_meta["wording_complete"]:
        raise HTTPException(
            400,
            f"Complete outcome labels and win conditions in EN, FR, and RW before publishing: {', '.join(w_meta['wording_missing'])}",
        )
    if market["event_id"] is not None:
        event = con.execute("SELECT * FROM events WHERE id=?", (market["event_id"],)).fetchone()
        if not event or not all((event[f"title_{locale}"] or "").strip() for locale in db.LOCALES):
            raise HTTPException(400, "Complete the event title in all three languages")
        if (event["description_en"] or "").strip() and not all(
            (event[f"description_{locale}"] or "").strip() for locale in db.LOCALES
        ):
            raise HTTPException(400, "Complete the event description in all three languages")
    if (
        market["expected_publication_at"] is not None
        and market["expected_publication_at"] < closes_at
    ):
        raise HTTPException(400, "Market must close before the expected result publication")


def _create_determination_proposal(
    con: Any,
    market_id: int,
    proposer_id: int,
    outcome: str,
    observed_value: str,
    source_url: str,
    evidence_copy: str,
    *,
    raw_payload_id: int | None = None,
    checklist: dict[str, bool] | None = None,
    secondary_source: str | None = None,
    secondary_value: str | None = None,
    mismatch_override_reason: str | None = None,
    void_scope: str = "market",
) -> dict[str, Any]:
    if outcome not in ("yes", "no", "void"):
        raise HTTPException(400, "Outcome must be yes, no or void")
    void_scope = (void_scope or "market").strip().lower()
    if void_scope not in ("market", "event"):
        raise HTTPException(400, "void_scope must be 'market' or 'event'")
    parsed_url = urlparse(source_url)
    if parsed_url.scheme not in ("http", "https") or not parsed_url.netloc:
        raise HTTPException(400, "Evidence source must be an HTTP(S) URL")
    market, event, market_ids = market_scope(con, market_id)
    if market["status"] != "closed":
        raise HTTPException(409, "Only a closed market can be determined")
    if market["void_due"] and outcome != "void":
        raise HTTPException(409, "This market is past its latest determination date; propose Void")
    game = con.execute(
        "SELECT g.*,ml.outcome AS market_outcome FROM market_links ml "
        "JOIN games g ON g.id=ml.entity_id "
        "WHERE ml.market_id=? AND ml.entity_type='game' LIMIT 1",
        (market_id,),
    ).fetchone()
    provider_mismatch = 0
    hostname = (parsed_url.hostname or "").lower()
    # Reject unofficial FX mirror sites unconditionally
    if any(mir in hostname or mir in source_url.lower() for mir in bnr_fx.BLOCKED_MIRROR_DOMAINS):
        raise HTTPException(
            400, f"Unofficial FX mirror URL rejected ({hostname}); use official bnr.rw"
        )
    if "worldbank.org" in hostname:
        try:
            worldbank.assert_not_settling_monthly_cpi(market["source"], market["title"])
        except worldbank.WorldBankSourceError as exc:
            raise HTTPException(400, str(exc))

    if game:
        if game["sport"] == "football":
            try:
                rpl_official.validate_rpl_url(source_url)
            except rpl_official.RplSourceError as exc:
                raise HTTPException(400, str(exc))
            if outcome in ("yes", "no"):
                if raw_payload_id is None:
                    raise HTTPException(
                        400, "RPL football determinations require an archived raw_payload_id"
                    )
                try:
                    checklist = rpl_official.validate_rpl_checklist(checklist)
                except rpl_official.RplSourceError as exc:
                    raise HTTPException(400, str(exc))
                score = re.fullmatch(
                    r"\s*Home:\s*(\d+)\s*[;,]\s*Away:\s*(\d+)\s*",
                    observed_value,
                    re.IGNORECASE,
                )
                if not score:
                    raise HTTPException(
                        400, "Record the official RPL score as 'Home: <score>; Away: <score>'"
                    )
                observed_home, observed_away = map(int, score.groups())
                result_key = rpl_official.evaluate_football_outcome(observed_home, observed_away)
                expected_outcome = "yes" if result_key == game["market_outcome"] else "no"
                if outcome != expected_outcome:
                    raise HTTPException(
                        400,
                        f"The proposed outcome does not match the official 90m+stoppage score ({observed_home}-{observed_away} -> {result_key})",
                    )
                if game["home_score"] is not None and game["away_score"] is not None:
                    try:
                        provider_mismatch = int(
                            observed_home != int(game["home_score"])
                            or observed_away != int(game["away_score"])
                        )
                    except (TypeError, ValueError):
                        provider_mismatch = 1
            else:
                postp = rpl_official.check_postponement_void_due(float(game["start_time"] or 0))
                if not (
                    postp["void_due"]
                    or market["void_due"]
                    or game["status"] in ("cancelled", "postponed")
                ):
                    raise HTTPException(
                        409,
                        "An RPL match can be proposed as Void only after the 7-day postponement window or cancellation",
                    )
        else:
            if parsed_url.scheme != "https" or not (
                hostname == "nba.com" or hostname.endswith(".nba.com")
            ):
                raise HTTPException(400, "NBA game results require an official HTTPS NBA.com source")
            if outcome in ("yes", "no"):
                if (
                    game["status"] not in ("finished", "final")
                    or game["home_score"] is None
                    or game["away_score"] is None
                ):
                    raise HTTPException(
                        409, "Wait for a final provider score before proposing a winner"
                    )
                score = re.fullmatch(
                    r"\s*Home:\s*(\d+)\s*[;,]\s*Away:\s*(\d+)\s*",
                    observed_value,
                    re.IGNORECASE,
                )
                if not score:
                    raise HTTPException(
                        400, "Record the NBA.com score as 'Home: <score>; Away: <score>'"
                    )
                observed_home, observed_away = map(int, score.groups())
                if observed_home == observed_away:
                    raise HTTPException(400, "A final NBA score cannot be tied after overtime")
                winner = "home" if observed_home > observed_away else "away"
                expected_outcome = "yes" if winner == game["market_outcome"] else "no"
                if outcome != expected_outcome:
                    raise HTTPException(
                        400, "The proposed outcome does not match the observed NBA.com score"
                    )
                try:
                    provider_mismatch = int(
                        observed_home != int(game["home_score"])
                        or observed_away != int(game["away_score"])
                    )
                except (TypeError, ValueError):
                    provider_mismatch = 1
            elif not (
                engine.nba_game_halted(game["status"], game["status_text"]) or market["void_due"]
            ):
                raise HTTPException(
                    409,
                    "A game can be proposed as Void only after cancellation or the 48-hour deadline",
                )
            if provider_mismatch:
                lifecycle.audit(
                    con,
                    market_id,
                    "nba-result-mismatch",
                    "closed",
                    "closed",
                    proposer_id,
                    {
                        "sportscore_home": game["home_score"],
                        "sportscore_away": game["away_score"],
                        "nba_com_observed": observed_value,
                        "source_url": source_url,
                    },
                )
    if has_position(con, proposer_id, market_ids) or has_traded(con, proposer_id, market_ids):
        raise HTTPException(
            403, "Admins who hold or have traded this market/event cannot determine it"
        )
    is_cpi_linked = bool(
        con.execute(
            "SELECT 1 FROM market_links WHERE market_id=? AND series_code LIKE 'RWA.CPI.%' LIMIT 1",
            (market_id,),
        ).fetchone()
    )
    is_cpi_text = market["category"] == "Economy" and any(
        kw in f"{market['title']} {market['source']}".lower()
        for kw in ("cpi", "inflation", "nisr")
    )
    if is_cpi_linked or is_cpi_text:
        if raw_payload_id is None:
            raise HTTPException(400, "CPI determinations require an archived raw_payload_id")
        try:
            checklist = nisr_cpi.validate_cpi_checklist(checklist)
        except nisr_cpi.NisrCpiError as exc:
            raise HTTPException(400, str(exc))

    # BNR CBR strict verification (never confuse inflation/reserve ratio with policy rate)
    is_cbr_market = (
        "central bank rate" in f"{market['rules']}".lower()
        or "bnr raise its policy rate" in f"{market['title']}".lower()
    )
    if is_cbr_market and outcome != "void":
        if raw_payload_id is None:
            raise HTTPException(400, "BNR CBR determinations require an archived raw_payload_id")
        try:
            checklist = bnr_fx.validate_bnr_cbr_checklist(checklist)
        except bnr_fx.BnrSourceError as exc:
            raise HTTPException(400, str(exc))

    # Validate family checklists whenever supplied on non-CPI/non-CBR markets
    if checklist is not None and not (
        is_cpi_linked or is_cpi_text or is_cbr_market or (game and game["sport"] == "football")
    ):
        fam_key = detect_market_source_key(con, market)
        try:
            if fam_key == "bnr_fx":
                checklist = bnr_fx.validate_bnr_fx_checklist(checklist)
            elif fam_key == "open_meteo":
                checklist = open_meteo.validate_weather_checklist(checklist)
            elif fam_key in ("rse", "rdb"):
                checklist = rse.validate_companies_checklist(checklist)
            elif fam_key == "culture_feed":
                checklist = culture.validate_culture_checklist(checklist)
        except (
            bnr_fx.BnrSourceError,
            open_meteo.WeatherSourceError,
            rse.CorporateSourceError,
            culture.CultureSourceError,
        ) as exc:
            raise HTTPException(400, str(exc))
    active_market = con.execute(
        "SELECT 1 FROM determinations WHERE market_id=? "
        "AND status IN ('proposed','approved','disputed') LIMIT 1",
        (market_id,),
    ).fetchone()
    if active_market:
        raise HTTPException(409, "This market already has an active determination")
    if event and event["mutually_exclusive"]:
        active = con.execute(
            "SELECT 1 FROM determinations d JOIN markets m ON m.id=d.market_id "
            "WHERE m.event_id=? AND m.id<>? "
            "AND d.status IN ('proposed','approved','disputed') LIMIT 1",
            (event["id"], market_id),
        ).fetchone()
        if active:
            raise HTTPException(409, "Another determination is active for this event")
        should_close_siblings = (outcome == "yes") or (outcome == "void" and void_scope == "event")
        if should_close_siblings:
            siblings = con.execute(
                "SELECT id, status FROM markets WHERE event_id=? AND id<>?",
                (event["id"], market_id),
            ).fetchall()
            for sibling in siblings:
                if sibling["status"] in lifecycle.FINAL_STATES:
                    continue
                if sibling["status"] in ("determined", "disputed"):
                    raise HTTPException(409, "A sibling market already has an active determination")
                if sibling["status"] != "closed":
                    con.execute(
                        "UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
                        (sibling["id"],),
                    )
                    lifecycle.transition(
                        con,
                        sibling["id"],
                        sibling["status"],
                        "closed",
                        "exclusive-event-market-closed",
                        proposer_id,
                    )

    evidence_sha256 = None
    evidence_artifact_path = None
    retrieved_at = None
    if raw_payload_id is not None:
        payload_row = con.execute(
            "SELECT * FROM raw_payloads WHERE id=?", (raw_payload_id,)
        ).fetchone()
        if not payload_row:
            raise HTTPException(404, "Referenced evidence payload not found")
        if not evidence.verify_payload_hash(payload_row):
            raise HTTPException(409, "Evidence payload hash verification failed")
        evidence_sha256 = payload_row["sha256"] or payload_row["hash"]
        evidence_artifact_path = payload_row["artifact_path"]
        retrieved_at = payload_row["fetched"]

    cross_check = crosscheck.evaluate_cross_check(observed_value, secondary_value)
    cross_check_status = cross_check["cross_check_status"]
    if cross_check["mismatch"]:
        if not (mismatch_override_reason or "").strip():
            raise HTTPException(
                409,
                "Primary and secondary values mismatch; provide a mismatch override reason",
            )
        provider_mismatch = 1
        lifecycle.audit(
            con,
            market_id,
            "secondary-source-mismatch-override",
            "closed",
            "closed",
            proposer_id,
            {
                "secondary_source": secondary_source,
                "secondary_value": secondary_value,
                "observed_value": observed_value,
                "override_reason": (mismatch_override_reason or "").strip(),
            },
        )

    checklist_json = (
        json.dumps(checklist, sort_keys=True, separators=(",", ":"))
        if checklist is not None
        else None
    )
    now = time.time()
    determination_id = con.execute(
        "INSERT INTO determinations (market_id,outcome,observed_value,source_url,evidence_copy,"
        "proposer_id,provider_mismatch,status,proposed_at,raw_payload_id,evidence_sha256,"
        "evidence_artifact_path,retrieved_at,cross_check_status,secondary_source,"
        "secondary_value,checklist_json,void_scope) "
        "VALUES (?,?,?,?,?,?,?,'proposed',?,?,?,?,?,?,?,?,?,?)",
        (
            market_id,
            outcome,
            observed_value.strip(),
            source_url,
            evidence_copy.strip(),
            proposer_id,
            provider_mismatch,
            now,
            raw_payload_id,
            evidence_sha256,
            evidence_artifact_path,
            retrieved_at,
            cross_check_status,
            secondary_source,
            secondary_value,
            checklist_json,
            void_scope,
        ),
    ).lastrowid
    lifecycle.audit(
        con,
        market_id,
        "determination-proposed",
        "closed",
        "closed",
        proposer_id,
        {
            "determination_id": determination_id,
            "outcome": outcome,
            "void_scope": void_scope,
            "raw_payload_id": raw_payload_id,
            "evidence_sha256": evidence_sha256,
            "cross_check_status": cross_check_status,
        },
    )
    return {
        "id": determination_id,
        "status": "proposed",
        "void_scope": void_scope,
        "provider_mismatch": bool(provider_mismatch),
        "raw_payload_id": raw_payload_id,
        "evidence_sha256": evidence_sha256,
        "cross_check_status": cross_check_status,
    }


def _set_liquidity_enabled(con: Any, settings: Settings, enabled: bool) -> dict[str, bool]:
    if enabled and settings.mode == "real":
        raise HTTPException(403, "The liquidity bot is disabled in real-money mode")
    with db.tx(con):
        con.execute(
            "UPDATE meta SET value=? WHERE key='liquidity_bot_enabled'",
            ("1" if enabled else "0",),
        )
        bot = con.execute("SELECT id FROM users WHERE is_bot=1 LIMIT 1").fetchone()
        if not enabled and bot:
            con.execute(
                "UPDATE orders SET status='cancelled' WHERE user_id=? AND status='open'",
                (bot["id"],),
            )
        if enabled:
            for row in con.execute("SELECT market_id FROM market_makers").fetchall():
                engine.refresh_liquidity(con, row["market_id"], settings.fee_per_contract)
    return {"enabled": enabled}


@router.get("/api/admin/readiness")
def admin_readiness(
    user: Any = Depends(require_admin_roles("read_only")),
    settings: Settings = Depends(get_settings),
    container: AppContainer = Depends(get_container),
):
    return {
        **settings.readiness(),
        "cache": container.cache.health(),
        "postgres": pg.health(),
    }


@router.get("/api/admin/overview")
def overview(
    user: Any = Depends(require_admin_roles("read_only")),
    con: Any = Depends(get_db),
):
    return {
        "kyc": [
            dict(r)
            for r in con.execute(
                "SELECT id, name, phone, nid_last4 FROM users WHERE kyc_status='pending'"
            )
        ],
        "accounts": dict(con.execute("SELECT name, balance FROM system_accounts").fetchall()),
        "pending_payments": con.execute(
            "SELECT COUNT(*) FROM payments WHERE status='pending'"
        ).fetchone()[0],
    }


@router.get("/api/admin/dashboard")
def dashboard(
    user: Any = Depends(require_admin_roles("read_only")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    now = time.time()
    bot = con.execute("SELECT id,balance FROM users WHERE is_bot=1 LIMIT 1").fetchone()
    funding = 0
    if bot:
        funding = con.execute(
            "SELECT COALESCE(SUM(amount),0) FROM ledger WHERE user_id=? AND kind='liquidity-funding'",
            (bot["id"],),
        ).fetchone()[0]
    ledger_sum = con.execute("SELECT COALESCE(SUM(amount),0) FROM ledger").fetchone()[0]
    user_mismatch = con.execute(
        "SELECT COUNT(*) FROM users u WHERE u.balance<>("
        "SELECT COALESCE(SUM(amount),0) FROM ledger l WHERE l.user_id=u.id AND l.account='user')"
    ).fetchone()[0]
    system_mismatch = con.execute(
        "SELECT COUNT(*) FROM system_accounts s WHERE s.balance<>("
        "SELECT COALESCE(SUM(amount),0) FROM ledger l WHERE l.account=s.name)"
    ).fetchone()[0]
    total_volume = con.execute("SELECT COALESCE(SUM(qty),0) FROM trades").fetchone()[0]
    bot_volume = con.execute(
        "SELECT COALESCE(SUM(t.qty),0) FROM trades t "
        "JOIN orders o1 ON o1.id=t.taker_order "
        "JOIN orders o2 ON o2.id=t.maker_order "
        "JOIN users u1 ON u1.id=o1.user_id "
        "JOIN users u2 ON u2.id=o2.user_id "
        "WHERE u1.is_bot=1 OR u2.is_bot=1"
    ).fetchone()[0]
    human_volume = max(0, total_volume - bot_volume)
    return {
        "active_users": con.execute(
            "SELECT COUNT(*) FROM sessions WHERE expires>?", (now,)
        ).fetchone()[0],
        "volume": total_volume,
        "human_volume": human_volume,
        "bot_volume": bot_volume,
        "open_interest": con.execute(
            "SELECT COALESCE(SUM(yes+no),0) FROM positions"
        ).fetchone()[0],
        "fees": con.execute(
            "SELECT balance FROM system_accounts WHERE name='fees'"
        ).fetchone()[0],
        "bot_profit_loss": (bot["balance"] - funding) if bot else 0,
        "pending_tasks": {
            "kyc": con.execute(
                "SELECT COUNT(*) FROM users WHERE kyc_status='pending'"
            ).fetchone()[0],
            "closed_markets": con.execute(
                "SELECT COUNT(*) FROM markets WHERE status='closed'"
            ).fetchone()[0],
            "open_disputes": con.execute(
                "SELECT COUNT(*) FROM disputes WHERE status='open'"
            ).fetchone()[0],
            "adjustments": con.execute(
                "SELECT COUNT(*) FROM settlement_adjustments WHERE status='proposed'"
            ).fetchone()[0],
        },
        "integrations": {
            "payments": {
                "provider": settings.payment_provider,
                "status": "configured",
            },
        },
        "ledger": {
            "zero_sum": ledger_sum == 0,
            "balances_match": user_mismatch == 0 and system_mismatch == 0,
            "user_mismatches": user_mismatch,
            "system_mismatches": system_mismatch,
        },
    }


@router.get("/api/admin/connectors")
def admin_connectors(
    user: Any = Depends(require_admin_roles("read_only")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    rows = con.execute("SELECT * FROM connectors ORDER BY type,name").fetchall()
    return {
        "registry": connectors.registry(),
        "instances": [connector_view(row, settings.connector_secret_key) for row in rows],
    }


@router.get("/api/admin/data-sources")
def admin_data_sources(
    user: Any = Depends(require_admin_roles("read_only")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    rows = con.execute("SELECT * FROM data_sources ORDER BY name").fetchall()
    instances = []
    for row in rows:
        raw_key = row["source_key"]
        definition = sources.REGISTRY.get(raw_key)
        if definition is None:
            if raw_key.startswith("rss_atom"):
                definition = sources.REGISTRY["rss_atom"]
            elif raw_key.startswith("youtube_data_api"):
                definition = sources.REGISTRY["youtube_data_api"]
            elif raw_key.startswith("x_api"):
                definition = sources.REGISTRY["x_api"]
            else:
                definition = {"secret_fields": []}
        config = connectors.decrypt_config(row["config_encrypted"], settings.connector_secret_key)
        for key in [*definition["secret_fields"], "api_key", "bearer_token"]:
            if key in config:
                config[key] = "********"
        next_row = con.execute(
            "SELECT next_run FROM sync_jobs WHERE source_id=? ORDER BY next_run LIMIT 1",
            (row["id"],),
        ).fetchone()
        instances.append(
            {
                "id": row["id"],
                "source_key": row["source_key"],
                "name": row["name"],
                "enabled": bool(row["enabled"]),
                "config": config,
                "health": row["health"],
                "last_success": row["last_success"],
                "last_error": row["last_error"],
                "requests_used_today": row["requests_used_today"],
                "request_limit": row["request_limit"],
                "next_run": next_row["next_run"] if next_row else None,
            }
        )
    return {"registry": sources.registry(), "instances": instances}


@router.post("/api/admin/data-sources")
def save_data_source(
    body: DataSourceSave,
    user: Any = Depends(require_admin_roles("cap:sources_config")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    try:
        config = sources.normalize_config(body.source_key, body.config)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    now = time.time()
    label = (sources.REGISTRY.get(body.source_key) or {}).get("name") or body.source_key
    try:
        with db.tx(con):
            existing = con.execute(
                "SELECT id FROM data_sources WHERE source_key=? LIMIT 1",
                (body.source_key,),
            ).fetchone()
            if existing:
                raise HTTPException(
                    409,
                    f"Data source '{label}' is already added. Edit the existing source instead.",
                )
            source_id = con.execute(
                "INSERT INTO data_sources "
                "(source_key,name,enabled,config_encrypted,health,request_limit,created,updated) "
                "VALUES (?,?,?,?,?,?,?,?)",
                (
                    body.source_key,
                    body.name.strip(),
                    int(body.enabled),
                    connectors.encrypt_config(config, settings.connector_secret_key),
                    "unknown",
                    body.request_limit,
                    now,
                    now,
                ),
            ).lastrowid
            audit_admin(
                con,
                user["id"],
                "data-source-created",
                "data_source",
                source_id,
                {"source_key": body.source_key, "enabled": body.enabled},
            )
            if body.enabled and body.source_key == "sportscore":
                con.execute(
                    "INSERT INTO sync_jobs "
                    "(source_id,job_type,schedule_seconds,next_run,lease_owner,lease_expiry) "
                    "VALUES (?,?,?,?,NULL,NULL)",
                    (source_id, "live", 900, now),
                )
                con.execute(
                    "INSERT INTO sync_jobs "
                    "(source_id,job_type,schedule_seconds,next_run,lease_owner,lease_expiry) "
                    "VALUES (?,?,?,?,NULL,NULL)",
                    (source_id, "full", 21600, now),
                )
    except HTTPException:
        raise
    except Exception as exc:
        if "unique" in str(exc).lower() or "duplicate" in str(exc).lower():
            raise HTTPException(
                409,
                f"Data source '{label}' is already added. Edit the existing source instead.",
            )
        raise
    return {"id": source_id}


@router.post("/api/admin/data-sources/{source_id}/test")
def test_data_source(
    source_id: int,
    user: Any = Depends(require_admin_roles("cap:sources_config")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    row = con.execute("SELECT * FROM data_sources WHERE id=?", (source_id,)).fetchone()
    if not row:
        raise HTTPException(404, "No such data source")
    config = connectors.decrypt_config(row["config_encrypted"], settings.connector_secret_key)
    started = time.time()

    def _record_test(
        outcome: str, *, http_status: int = 200, error: str | None = None, reqs: int = 0
    ) -> None:
        ended = time.time()
        err_msg = (str(error)[:500] or None) if error else None

        def _write(c: Any) -> None:
            if outcome == "success":
                c.execute(
                    "UPDATE data_sources SET health='healthy', last_success=?, last_error=NULL, updated=? WHERE id=?",
                    (ended, ended, source_id),
                )
            else:
                c.execute(
                    "UPDATE data_sources SET health='error', last_error=?, updated=? WHERE id=?",
                    (err_msg or "Source test failed", ended, source_id),
                )
            c.execute(
                "INSERT INTO sync_runs "
                "(source_id, job_type, started, ended, outcome, http_status, requests_used, records_changed, error) "
                "VALUES (?, 'test', ?, ?, ?, ?, ?, 0, ?)",
                (source_id, started, ended, outcome, http_status, int(reqs), err_msg),
            )

        db.tx_retry(con, _write)

    if row["source_key"] == "nisr_cpi":
        res = nisr_cpi.NisrCpiAdapter().test_connection(config)
        _record_test("success" if res.get("ok") else "error", error=res.get("detail"))
        return res
    if row["source_key"] == "rpl_official":
        res = rpl_official.RplOfficialAdapter().test_connection(config)
        _record_test("success" if res.get("ok") else "error", error=res.get("detail"))
        return res
    if row["source_key"] == "open_meteo":
        res = open_meteo.OpenMeteoAdapter().test_connection(config)
        _record_test("success" if res.get("ok") else "error", error=res.get("detail"))
        return res
    if row["source_key"] == "rse":
        res = rse.RseAdapter().test_connection(config)
        _record_test("success" if res.get("ok") else "error", error=res.get("detail"))
        return res
    if row["source_key"] == "worldbank":
        res = worldbank.WorldBankAdapter().test_connection(config)
        _record_test("success" if res.get("ok") else "error", error=res.get("detail"))
        return res
    if row["source_key"] == "bnr_fx":
        res = {
            "ok": True,
            "feature_enabled": settings.feature_bnr_fx,
            "url": config.get("api_url") or bnr_fx.DEFAULT_FX_API_URL,
            "mode": "remote_or_manual" if settings.feature_bnr_fx else "manual_upload_only",
        }
        _record_test("success")
        return res
    if row["source_key"] == "bnr_cbr":
        res = {
            "ok": True,
            "url": bnr_fx.DEFAULT_MPC_URL,
            "mode": "manual_communique_upload",
        }
        _record_test("success")
        return res
    if row["source_key"] == "sportscore":
        res = {
            "ok": True,
            "competition_slug": config.get("competition_slug") or "national-basketball-association",
            "mode": "live_and_full_sync",
        }
        _record_test("success")
        return res
    if row["source_key"] == "api_football":
        enabled = api_football.is_enabled()
        has_key = api_football.has_api_key()
        ok = enabled and has_key
        res = {
            "ok": ok,
            "enabled": enabled,
            "has_api_key": has_key,
            "mode": "secondary_crosscheck_only",
        }
        _record_test(
            "success" if ok else "error",
            error=None if ok else "API-Football disabled or API key missing",
        )
        return res
    if row["source_key"] == "rdb":
        res = {"ok": True, "mode": "manual_snapshot_parser_only"}
        _record_test("success")
        return res
    if row["source_key"].startswith("youtube_data_api"):
        try:
            res = youtube_api.test_connection(config)
            _record_test(
                "success" if res.get("ok") else "error",
                http_status=200 if res.get("ok") else 503,
                error=None if res.get("ok") else (res.get("detail") or "YouTube connection test failed"),
                reqs=int(res.get("requests_used") or 0),
            )
            return res
        except youtube_api.YouTubeApiError as exc:
            _record_test("error", http_status=exc.status_code, error=str(exc), reqs=exc.requests_used)
            raise HTTPException(exc.status_code, str(exc))
    if row["source_key"].startswith("x_api"):
        try:
            res = x_api.test_connection(config, con=con)
            _record_test(
                "success" if res.get("ok") else "error",
                http_status=200 if res.get("ok") else 503,
                error=None if res.get("ok") else (res.get("detail") or "X API connection test failed"),
                reqs=int(res.get("requests_used") or 0),
            )
            return res
        except x_api.XApiError as exc:
            _record_test("error", http_status=exc.status_code, error=str(exc), reqs=exc.requests_used)
            raise HTTPException(exc.status_code, str(exc))
    if row["source_key"].startswith("rss_atom"):
        try:
            feed_url = str(config.get("feed_url") or "")
            rss_atom.check_robots_allowed(feed_url)
            _record_test("success")
            return {"ok": True, "feed_url": feed_url, "robots_allowed": True}
        except rss_atom.RssAtomError as exc:
            _record_test("error", http_status=400, error=str(exc))
            raise HTTPException(400, str(exc))
    if row["source_key"] != "dummy":
        raise HTTPException(501, "Provider is not implemented")
    now = time.time()
    today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    used = row["requests_used_today"] if row["request_day"] == today else 0
    if used >= row["request_limit"]:
        raise HTTPException(429, "Source request budget exhausted")
    with db.tx(con):
        con.execute(
            "UPDATE data_sources SET health='healthy',last_success=?,last_error=NULL,"
            "requests_used_today=?,request_day=?,updated=? WHERE id=?",
            (now, used + 1, today, now, source_id),
        )
        con.execute(
            "INSERT INTO sync_runs "
            "(source_id,job_type,started,ended,outcome,http_status,requests_used,records_changed) "
            "VALUES (?,?,?,?,?,?,?,?)",
            (source_id, "test", now, time.time(), "success", 200, 1, 0),
        )
    return {"ok": True, "status": "Dummy source is ready"}


@router.put("/api/admin/data-sources/{source_id}")
def update_data_source(
    source_id: int,
    body: DataSourceSave,
    user: Any = Depends(require_admin_roles("cap:sources_config")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    row = con.execute("SELECT * FROM data_sources WHERE id=?", (source_id,)).fetchone()
    if not row:
        raise HTTPException(404, "No such data source")
    old_config = connectors.decrypt_config(row["config_encrypted"], settings.connector_secret_key)
    definition = sources.REGISTRY.get(body.source_key) or sources.REGISTRY.get(row["source_key"])
    merged_config = dict(body.config or {})
    if definition:
        for key in definition["secret_fields"]:
            if merged_config.get(key) == "********":
                merged_config[key] = old_config.get(key, "")
    try:
        config = sources.normalize_config(body.source_key, merged_config)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    with db.tx(con):
        con.execute(
            "UPDATE data_sources SET name=?,enabled=?,config_encrypted=?,"
            "request_limit=?,updated=? WHERE id=?",
            (
                body.name.strip(),
                int(body.enabled),
                connectors.encrypt_config(config, settings.connector_secret_key),
                body.request_limit,
                time.time(),
                source_id,
            ),
        )
        audit_admin(
            con,
            user["id"],
            "data-source-updated",
            "data_source",
            source_id,
            {
                "source_key": body.source_key,
                "enabled": body.enabled,
                "request_limit": body.request_limit,
            },
        )
    return {"ok": True}


@router.post("/api/admin/data-sources/{source_id}/sync")
def sync_data_source(
    source_id: int,
    user: Any = Depends(require_admin_roles("cap:sources_config")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
    container: AppContainer = Depends(get_container),
):
    row = con.execute("SELECT * FROM data_sources WHERE id=?", (source_id,)).fetchone()
    if not row:
        raise HTTPException(404, "No such data source")
    if row["source_key"] == "sportscore":
        config = connectors.decrypt_config(row["config_encrypted"], settings.connector_secret_key)
        competition_slug = config.get("competition_slug") or "national-basketball-association"
        now = time.time()
        today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
        used = row["requests_used_today"] if row["request_day"] == today else 0
        if used + 11 > row["request_limit"]:
            raise HTTPException(429, "SportScore sync would exceed the daily request cap")
        records_changed = 0
        requests_used = 0
        all_records = []
        close_or_pause_game_market = container.worker_helpers["close_or_pause_game_market"]
        try:
            for offset in range(-1, 8):
                day_dt = dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=offset)
                day = day_dt.strftime("%Y-%m-%d")
                day_epoch = day_dt.replace(hour=0, minute=0, second=0, microsecond=0).timestamp()
                payload = sportscore.fixtures(day, competition_slug)
                requests_used += 1
                for rec in sportscore.normalize_matches(payload):
                    if rec.get("start_time") is None:
                        rec["start_time"] = day_epoch
                    all_records.append(rec)
            live_payload = sportscore.live()
            requests_used += 1
            live_by_ref = {
                str(r["provider_ref"]): r
                for r in sportscore.normalize_matches(live_payload)
                if r.get("competition_slug") == competition_slug
            }
            merged_by_ref = {str(r["provider_ref"]): r for r in all_records}
            merged_by_ref.update(live_by_ref)
            standings_payload = sportscore.standings(competition_slug)
            requests_used += 1
            with db.tx(con):
                for record in merged_by_ref.values():
                    game_id, row_changed, _ = _upsert_sportscore_game(
                        con,
                        competition_slug=competition_slug,
                        record=record,
                        now=now,
                    )
                    if row_changed:
                        records_changed += 1
                    if competition_slug == "national-basketball-association":
                        if record["status"] in ("finished", "final", "ft"):
                            close_or_pause_game_market(con, game_id, now)
                con.execute(
                    "INSERT INTO standings (sport,league,payload,updated) VALUES (?,?,?,?)",
                    (
                        "basketball",
                        competition_slug,
                        json.dumps(standings_payload, separators=(",", ":")),
                        now,
                    ),
                )
        except HTTPException:
            raise
        except Exception as exc:
            err_text = str(exc)[:500]
            with db.tx(con):
                con.execute(
                    "UPDATE data_sources SET health='error',last_error=?,updated=? WHERE id=?",
                    (err_text, now, source_id),
                )
                con.execute(
                    "INSERT INTO sync_runs "
                    "(source_id,job_type,started,ended,outcome,http_status,requests_used,records_changed,error) "
                    "VALUES (?,?,?,?,?,?,?,?,?)",
                    (source_id, "manual", now, time.time(), "error", None, requests_used, 0, err_text),
                )
            raise HTTPException(502, "SportScore synchronization failed")
        today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
        used = row["requests_used_today"] if row["request_day"] == today else 0
        with db.tx(con):
            con.execute(
                "UPDATE data_sources SET health='healthy',last_success=?,last_error=NULL,"
                "requests_used_today=?,request_day=?,updated=? WHERE id=?",
                (now, used + requests_used, today, now, source_id),
            )
            con.execute(
                "INSERT INTO sync_runs "
                "(source_id,job_type,started,ended,outcome,http_status,requests_used,records_changed) "
                "VALUES (?,?,?,?,?,?,?,?)",
                (source_id, "manual", now, time.time(), "success", 200, requests_used, records_changed),
            )
        return {
            "ok": True,
            "status": "SportScore sync completed",
            "requests_used": requests_used,
            "records_changed": records_changed,
        }
    operator_runners = {
        "nisr_cpi": "/api/admin/sources/nisr_cpi/run",
        "rpl_official": "/api/admin/sources/rpl/run",
        "bnr_fx": "/api/admin/sources/bnr_fx/run",
        "bnr_cbr": "/api/admin/sources/bnr_cbr/run",
        "open_meteo": "/api/admin/sources/open_meteo/run",
        "rse": "/api/admin/sources/rse/run",
        "worldbank": "/api/admin/sources/worldbank/run",
        "culture_feed": "/api/admin/sources/culture/run",
    }
    if row["source_key"] in operator_runners:
        raise HTTPException(
            409,
            f"Scheduled or generic sync for {row['source_key']} is disabled; use operator-triggered {operator_runners[row['source_key']]} (Rwanda supply tab)",
        )
    if row["source_key"] == "rdb":
        raise HTTPException(501, "rdb has a manual snapshot parser only and no remote sync endpoint yet")
    if row["source_key"] == "api_football":
        raise HTTPException(
            501,
            "api_football is an optional secondary cross-check behind FEATURE_API_FOOTBALL=1; no generic registry sync is wired",
        )
    if row["source_key"] != "dummy":
        raise HTTPException(501, "Provider is not implemented")
    now = time.time()
    today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    used = row["requests_used_today"] if row["request_day"] == today else 0
    if used >= row["request_limit"]:
        raise HTTPException(429, "Source request budget exhausted")
    with db.tx(con):
        con.execute(
            "UPDATE data_sources SET health='healthy',last_success=?,last_error=NULL,"
            "requests_used_today=?,request_day=?,updated=? WHERE id=?",
            (now, used + 1, today, now, source_id),
        )
        con.execute(
            "INSERT INTO sync_runs "
            "(source_id,job_type,started,ended,outcome,http_status,requests_used,records_changed) "
            "VALUES (?,?,?,?,?,?,?,?)",
            (source_id, "manual", now, time.time(), "success", 200, 1, 0),
        )
    return {"ok": True, "status": "Dummy sync completed"}


@router.post("/api/admin/data-sources/{source_id}/sync/live")
def sync_sportscore_live(
    source_id: int,
    user: Any = Depends(require_admin_roles("cap:sources_config")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
    container: AppContainer = Depends(get_container),
):
    row = con.execute("SELECT * FROM data_sources WHERE id=?", (source_id,)).fetchone()
    if not row:
        raise HTTPException(404, "No such data source")
    if row["source_key"] != "sportscore":
        raise HTTPException(400, "Live sync is only available for SportScore")
    today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
    used = row["requests_used_today"] if row["request_day"] == today else 0
    if used >= row["request_limit"]:
        now = time.time()
        with db.tx(con):
            con.execute(
                "UPDATE data_sources SET health='paused',last_error=?,updated=? WHERE id=?",
                ("Request budget exhausted; live sync stopped", now, source_id),
            )
            con.execute(
                "INSERT INTO sync_runs "
                "(source_id,job_type,started,ended,outcome,http_status,requests_used,error) "
                "VALUES (?,?,?,?,?,?,?,?)",
                (source_id, "live", now, now, "budget_exhausted", 429, 0, "Request budget exhausted"),
            )
        raise HTTPException(429, "Source request budget exhausted; live sync stopped")
    now = time.time()
    started = now
    close_or_pause_game_market = container.worker_helpers["close_or_pause_game_market"]
    try:
        payload = sportscore.live()
        actual_requests = max(1, sportscore.LAST_REQUEST_ATTEMPTS)
        if used + actual_requests > row["request_limit"]:
            raise HTTPException(429, "SportScore live request would exceed the daily request cap")
        records = [
            record
            for record in sportscore.normalize_matches(payload)
            if record.get("competition_slug") == "national-basketball-association"
        ]
        records_changed = 0
        with db.tx(con):
            for record in records:
                game_id, row_changed, score_changed = _upsert_sportscore_game(
                    con,
                    competition_slug="national-basketball-association",
                    record=record,
                    now=now,
                )
                if row_changed:
                    records_changed += 1
                linked_m = con.execute(
                    "SELECT market_id FROM market_links WHERE entity_type='game' AND entity_id=? ORDER BY id LIMIT 1",
                    (game_id,),
                ).fetchone()
                market_id = linked_m["market_id"] if linked_m else None
                if record["status"] in ("finished", "final", "ft"):
                    close_or_pause_game_market(con, game_id, now)
                elif market_id and score_changed:
                    engine.refresh_liquidity(con, market_id, settings.fee_per_contract)
    except Exception as exc:
        with db.tx(con):
            con.execute(
                "UPDATE data_sources SET health='error',last_error=?,updated=? WHERE id=?",
                (str(exc)[:500], now, source_id),
            )
            con.execute(
                "INSERT INTO sync_runs "
                "(source_id,job_type,started,ended,outcome,http_status,requests_used,error) "
                "VALUES (?,?,?,?,?,?,?,?)",
                (source_id, "live", started, time.time(), "error", None, 1, str(exc)[:500]),
            )
        raise HTTPException(502, "SportScore live sync failed")
    with db.tx(con):
        con.execute(
            "UPDATE data_sources SET health='healthy',last_success=?,last_error=NULL,"
            "requests_used_today=?,request_day=?,updated=? WHERE id=?",
            (now, used + actual_requests, today, now, source_id),
        )
        con.execute(
            "INSERT INTO sync_runs "
            "(source_id,job_type,started,ended,outcome,http_status,requests_used,records_changed) "
            "VALUES (?,?,?,?,?,?,?,?)",
            (source_id, "live", started, time.time(), "success", 200, actual_requests, records_changed),
        )
    return {"ok": True, "requests_used": actual_requests, "records_changed": records_changed}


@router.get("/api/admin/data-sources/{source_id}/runs")
def data_source_runs(
    source_id: int,
    user: Any = Depends(require_admin_roles("read_only")),
    con: Any = Depends(get_db),
):
    rows = con.execute(
        "SELECT * FROM sync_runs WHERE source_id=? ORDER BY id DESC LIMIT 20",
        (source_id,),
    ).fetchall()
    return [dict(row) for row in rows]


@router.post("/api/admin/connectors")
def save_connector(
    body: ConnectorSave,
    user: Any = Depends(require_admin_roles("cap:sources_config")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    try:
        connectors.validate_config(body.type, body.config)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    now = time.time()
    with db.tx(con):
        connector_id = con.execute(
            "INSERT INTO connectors (type,name,enabled,config_encrypted,next_run_at,created,updated) "
            "VALUES (?,?,?,?,?,?,?)",
            (
                body.type,
                body.name.strip(),
                int(body.enabled),
                connectors.encrypt_config(body.config, settings.connector_secret_key),
                now,
                now,
                now,
            ),
        ).lastrowid
        audit_admin(
            con,
            user["id"],
            "connector-created",
            "connector",
            connector_id,
            {"type": body.type, "enabled": body.enabled},
        )
    return {"id": connector_id}


@router.put("/api/admin/connectors/{connector_id}")
def update_connector(
    connector_id: int,
    body: ConnectorUpdate,
    user: Any = Depends(require_admin_roles("cap:sources_config")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    row = con.execute("SELECT * FROM connectors WHERE id=?", (connector_id,)).fetchone()
    if not row:
        raise HTTPException(404, "No such connector")
    old_config = connectors.decrypt_config(row["config_encrypted"], settings.connector_secret_key)
    secret_fields = connectors.REGISTRY[row["type"]]["secret_fields"]
    for key in secret_fields:
        if body.config.get(key) == "********":
            body.config[key] = old_config.get(key, "")
    try:
        connectors.validate_config(row["type"], body.config)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    with db.tx(con):
        con.execute(
            "UPDATE connectors SET name=?,enabled=?,config_encrypted=?,updated=? WHERE id=?",
            (
                body.name.strip(),
                int(body.enabled),
                connectors.encrypt_config(body.config, settings.connector_secret_key),
                time.time(),
                connector_id,
            ),
        )
        audit_admin(
            con, user["id"], "connector-updated", "connector", connector_id, {"enabled": body.enabled}
        )
    return {"ok": True}


@router.post("/api/admin/connectors/{connector_id}/test")
def test_connector(
    connector_id: int,
    user: Any = Depends(require_admin_roles("cap:sources_config")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    try:
        row, config = connectors.connector_config(con, connector_id, settings.connector_secret_key)
        return connectors.test_connector(row["type"], config)
    except ValueError as exc:
        raise HTTPException(400, str(exc))


@router.post("/api/admin/connectors/{connector_id}/run")
def run_connector(
    connector_id: int,
    user: Any = Depends(require_admin_roles("cap:sources_config")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    try:
        return connectors.run_connector(con, connector_id, settings.connector_secret_key)
    except ValueError as exc:
        raise HTTPException(400, str(exc))


@router.get("/api/admin/connectors/{connector_id}/runs")
def connector_runs(
    connector_id: int,
    user: Any = Depends(require_admin_roles("read_only")),
    con: Any = Depends(get_db),
):
    rows = con.execute(
        "SELECT * FROM connector_runs WHERE connector_id=? ORDER BY id DESC LIMIT 100",
        (connector_id,),
    ).fetchall()
    return [dict(row) for row in rows]


@router.get("/api/admin/connectors/proposals")
def connector_proposals(
    user: Any = Depends(require_admin_roles("resolver", "read_only")),
    con: Any = Depends(get_db),
):
    rows = con.execute(
        "SELECT p.*,c.type,c.name FROM connector_proposals p "
        "JOIN connectors c ON c.id=p.connector_id ORDER BY p.id DESC LIMIT 200"
    ).fetchall()
    return [dict(row) for row in rows]


@router.post("/api/admin/connectors/proposals/{proposal_id}/promote")
def promote_connector_proposal(
    proposal_id: int,
    body: ConnectorProposalPromoteRequest | None = None,
    user: Any = Depends(require_admin_roles("cap:determination_propose")),
    con: Any = Depends(get_db),
):
    with db.tx(con):
        proposal = con.execute(
            "SELECT * FROM connector_proposals WHERE id=?", (proposal_id,)
        ).fetchone()
        if not proposal:
            raise HTTPException(404, "Connector proposal not found")
        if proposal["status"] != "proposed":
            raise HTTPException(409, "Connector proposal has already been processed")
        evidence_copy = (
            (body.evidence_copy if body and body.evidence_copy else None)
            or f"Connector proposal #{proposal_id} observed {proposal['observed_value']}\n"
            f"Raw snippet: {str(proposal['raw_response'])[:500]}"
        )
        result = _create_determination_proposal(
            con,
            proposal["market_id"],
            user["id"],
            proposal["proposed_outcome"],
            proposal["observed_value"],
            proposal["source_url"],
            evidence_copy,
            raw_payload_id=proposal["raw_payload_id"],
            checklist=body.checklist if body else None,
        )
        con.execute(
            "UPDATE connector_proposals SET status='promoted', promoted_determination_id=? WHERE id=?",
            (result["id"], proposal_id),
        )
        audit_admin(
            con,
            user["id"],
            "connector-proposal-promoted",
            "connector_proposal",
            proposal_id,
            {"determination_id": result["id"], "market_id": proposal["market_id"]},
        )
    return result


@router.post("/api/admin/evidence/capture")
def capture_evidence(
    body: EvidenceCaptureRequest,
    user: Any = Depends(require_admin_roles("resolver", "market_creator", "owner")),
    con: Any = Depends(get_db),
):
    if not body.url and not body.content_base64:
        raise HTTPException(400, "Provide a URL to snapshot or an uploaded artifact")
    if body.url and body.content_base64:
        raise HTTPException(400, "Provide either a URL snapshot or an uploaded file, not both")
    if body.url:
        try:
            payload = evidence.capture_url_snapshot(con, body.url.strip())
            with db.tx(con):
                audit_admin(
                    con,
                    user["id"],
                    "evidence-captured",
                    "raw_payload",
                    payload["id"],
                    {"mode": "url", "sha256": payload["sha256"]},
                )
            return payload
        except ValueError as exc:
            raise HTTPException(400, str(exc))
        except Exception as exc:
            raise HTTPException(502, f"Evidence URL capture failed: {str(exc)[:200]}")

    try:
        raw_bytes = base64.b64decode(body.content_base64 or "", validate=True)
    except (binascii.Error, ValueError):
        raise HTTPException(400, "Invalid base64 artifact payload")
    source_url = (body.source_url or "upload://admin").strip()
    if source_url != "upload://admin":
        parsed = urlparse(source_url)
        if parsed.scheme not in ("http", "https", "upload") or not parsed.netloc:
            raise HTTPException(400, "Invalid evidence source URL")
    try:
        artifact_path, _digest, saved_mime = evidence.save_evidence_artifact(
            raw_bytes,
            content_type=body.content_type or "application/pdf",
        )
        with db.tx(con):
            payload = evidence.store_raw_payload(
                con,
                None,
                source_url,
                raw_bytes,
                artifact_path=artifact_path,
                http_status=200,
                content_type=saved_mime,
                save_artifact=False,
            )
            audit_admin(
                con,
                user["id"],
                "evidence-captured",
                "raw_payload",
                payload["id"],
                {"mode": "upload", "sha256": payload["sha256"]},
            )
        return payload
    except ValueError as exc:
        raise HTTPException(400, str(exc))


@router.get("/api/admin/evidence/{payload_id}")
def download_evidence(
    payload_id: int,
    user: Any = Depends(require_admin_roles("resolver", "read_only")),
    con: Any = Depends(get_db),
):
    row = con.execute("SELECT * FROM raw_payloads WHERE id=?", (payload_id,)).fetchone()
    if not row:
        raise HTTPException(404, "Evidence payload not found")
    if not evidence.verify_payload_hash(row):
        raise HTTPException(409, "Stored evidence hash mismatch; integrity verification failed")
    if row["artifact_path"]:
        try:
            target = evidence.resolve_artifact_path(row["artifact_path"])
        except ValueError:
            raise HTTPException(404, "Evidence artifact unavailable")
        if not target.is_file():
            raise HTTPException(404, "Evidence artifact missing on disk")
        return FileResponse(
            target,
            media_type=row["content_type"] or "application/octet-stream",
            headers={
                "Content-Disposition": f'attachment; filename="evidence-{payload_id}{target.suffix}"',
                "X-Content-Type-Options": "nosniff",
                "X-Evidence-SHA256": row["sha256"] or row["hash"],
            },
        )
    return JSONResponse(
        {
            "id": row["id"],
            "url": row["url"],
            "sha256": row["sha256"] or row["hash"],
            "fetched": row["fetched"],
            "content_type": row["content_type"] or "text/plain",
            "body": row["body"],
        },
        headers={
            "Content-Disposition": f'attachment; filename="evidence-{payload_id}.json"',
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get("/api/admin/observations")
def admin_observations(
    source: str = "",
    series_code: str = "",
    user: Any = Depends(require_admin_roles("resolver", "read_only")),
    con: Any = Depends(get_db),
):
    clauses = ["1=1"]
    args: list[Any] = []
    if source.strip():
        clauses.append("source=?")
        args.append(source.strip())
    if series_code.strip():
        clauses.append("series_code=?")
        args.append(series_code.strip())
    rows = con.execute(
        f"SELECT * FROM observations WHERE {' AND '.join(clauses)} ORDER BY id DESC LIMIT 100",
        args,
    ).fetchall()
    items = []
    for row in rows:
        item = dict(row)
        linked = con.execute(
            "SELECT ml.market_id, ml.comparison, ml.threshold_value, ml.upper_threshold_value, "
            "ml.period, ml.release_type, m.title, m.status "
            "FROM market_links ml JOIN markets m ON m.id=ml.market_id "
            "WHERE ml.series_code=?",
            (row["series_code"],),
        ).fetchall()
        item["linked_markets"] = [dict(link) for link in linked]
        items.append(item)
    return items


@router.post("/api/admin/observations")
def create_manual_observation(
    body: ManualObservationCreate,
    user: Any = Depends(require_admin_roles("cap:sources_run")),
    con: Any = Depends(get_db),
):
    source_url = body.source_url.strip()
    parsed_url = urlparse(source_url)
    if parsed_url.scheme not in ("http", "https") or not parsed_url.netloc:
        raise HTTPException(400, "Source URL must be HTTP(S)")
    source_key = body.source.strip()
    series_code = body.series_code.strip()
    period = body.period.strip()
    if source_key == "nisr_cpi" or series_code.startswith("RWA.CPI."):
        try:
            nisr_cpi.validate_nisr_url(source_url)
            nisr_cpi.parse_period(period)
            nisr_cpi._check_sanity_bounds(
                str(body.value),
                str(body.mom_value) if body.mom_value is not None else None,
            )
        except nisr_cpi.NisrCpiError as exc:
            raise HTTPException(400, str(exc))

    with db.tx(con):
        payload_row = con.execute(
            "SELECT * FROM raw_payloads WHERE id=?", (body.raw_payload_id,)
        ).fetchone()
        if not payload_row:
            raise HTTPException(404, "Referenced evidence payload not found")
        if not evidence.verify_payload_hash(payload_row):
            raise HTTPException(409, "Evidence payload hash verification failed")
        obs = runner.record_observation(
            con,
            source=source_key,
            series_code=series_code,
            period=period,
            value=body.value,
            unit=(body.unit or "").strip() or None,
            raw_payload_id=body.raw_payload_id,
            source_url=source_url,
            actor_id=user["id"],
        )
        audit_admin(
            con,
            user["id"],
            "manual-observation-recorded",
            "observation",
            obs["id"],
            {
                "source": source_key,
                "series_code": series_code,
                "period": period,
                "raw_payload_id": body.raw_payload_id,
            },
        )
    return obs


@router.post("/api/admin/sources/nisr_cpi/run")
def run_nisr_cpi_source(
    body: NisrCpiRunRequest,
    user: Any = Depends(require_admin_roles("cap:sources_run")),
    con: Any = Depends(get_db),
):
    html_bytes = None
    pdf_bytes = None
    if body.html_base64:
        try:
            html_bytes = base64.b64decode(body.html_base64, validate=True)
        except (binascii.Error, ValueError):
            raise HTTPException(400, "Invalid base64 HTML payload")
    if body.pdf_base64:
        try:
            pdf_bytes = base64.b64decode(body.pdf_base64, validate=True)
        except (binascii.Error, ValueError):
            raise HTTPException(400, "Invalid base64 PDF payload")

    if body.dry_run:
        try:
            return nisr_cpi.run_nisr_cpi(
                None,
                period=body.period,
                url=body.url,
                html_bytes=html_bytes,
                pdf_bytes=pdf_bytes,
                fetch_remote=body.fetch_remote,
                actor_id=user["id"],
                dry_run=True,
            )
        except nisr_cpi.NisrCpiError as exc:
            raise HTTPException(400, str(exc))

    run_started = time.time()
    try:
        result = nisr_cpi.run_nisr_cpi(
            con,
            period=body.period,
            url=body.url,
            html_bytes=html_bytes,
            pdf_bytes=pdf_bytes,
            fetch_remote=body.fetch_remote,
            actor_id=user["id"],
            dry_run=False,
        )
        with db.tx(con):
            obs_yoy_id = (
                result["observation_yoy"]["id"] if result.get("observation_yoy") else None
            )
            runner.record_operator_sync_run(
                con,
                source_key="nisr_cpi",
                job_type="operator-run",
                started=run_started,
                outcome="success",
                records_changed=1 if result.get("observation_yoy") else 0,
                http_status=200,
            )
            record_gate_outcome(con, "nisr_cpi", ok=True)
            audit_admin(
                con,
                user["id"],
                "nisr-cpi-operator-run",
                "observation",
                obs_yoy_id,
                {
                    "period": body.period,
                    "urban_yoy": result["urban_yoy"],
                    "proposal_blocked": result["proposal_blocked"],
                    "cross_check_status": result["cross_check"]["cross_check_status"],
                },
            )
    except nisr_cpi.NisrCpiError as exc:
        def _nisr_err(c: Any) -> None:
            runner.record_operator_sync_run(
                c,
                source_key="nisr_cpi",
                job_type="operator-run",
                started=run_started,
                outcome="error",
                error=str(exc),
            )
            record_gate_outcome(c, "nisr_cpi", ok=False, error=str(exc))

        db.tx_retry(con, _nisr_err)
        raise HTTPException(400, str(exc))

    proposed_determinations = []
    if body.auto_propose:
        if result["proposal_blocked"]:
            raise HTTPException(
                409,
                f"Determination proposal blocked by HTML/PDF cross-check mismatch: {result['cross_check']['detail']}",
            )
        obs_row = con.execute(
            "SELECT * FROM observations WHERE id=?", (result["observation_yoy"]["id"],)
        ).fetchone()
        if body.market_ids:
            target_ids = list(dict.fromkeys(int(mid) for mid in body.market_ids))
        else:
            linked_rows = con.execute(
                "SELECT m.id FROM market_links ml JOIN markets m ON m.id=ml.market_id "
                "WHERE ml.series_code=? AND (ml.period IS NULL OR ml.period=?) "
                "AND m.status='closed' ORDER BY m.id",
                (nisr_cpi.SERIES_URBAN_YOY, body.period),
            ).fetchall()
            target_ids = [row["id"] for row in linked_rows]
        raw_payload_id = result["raw_payload"]["id"] if result.get("raw_payload") else None
        src_url = (
            result["raw_payload"]["url"] if result.get("raw_payload") else None
        ) or nisr_cpi.canonical_cpi_url(body.period)
        html_headline = (
            result["html_parsed"].get("headline_urban_yoy") if result.get("html_parsed") else None
        )
        with db.tx(con):
            for mid in target_ids:
                try:
                    eval_result = crosscheck.evaluate_observation_market(con, mid, obs_row)
                except ValueError as exc:
                    raise HTTPException(400, str(exc))
                evidence_copy = (
                    f"NISR CPI {body.period}: Urban CPI YoY = {result['urban_yoy']}% "
                    f"(MoM = {result.get('urban_mom') or 'n/a'}%), "
                    f"rule {eval_result['comparison']} {eval_result['threshold_value']}"
                    + (
                        f"..{eval_result['upper_threshold_value']}"
                        if eval_result.get("upper_threshold_value") is not None
                        else ""
                    )
                )
                det = _create_determination_proposal(
                    con,
                    mid,
                    user["id"],
                    eval_result["proposed_outcome"],
                    str(result["urban_yoy"]),
                    src_url,
                    evidence_copy,
                    raw_payload_id=raw_payload_id,
                    checklist=body.checklist,
                    secondary_source="nisr_html" if html_headline is not None else None,
                    secondary_value=str(html_headline) if html_headline is not None else None,
                )
                proposed_determinations.append({"market_id": mid, **det})

    return {**result, "proposed_determinations": proposed_determinations}


@router.post("/api/admin/sources/rpl/run")
def run_rpl_source(
    body: RplRunRequest,
    user: Any = Depends(require_admin_roles("cap:sources_run")),
    con: Any = Depends(get_db),
):
    html_bytes = body.html_text.encode("utf-8") if body.html_text else None
    standings_bytes = (
        body.standings_html_text.encode("utf-8") if body.standings_html_text else None
    )
    run_started = time.time()
    try:
        if body.dry_run:
            return rpl_official.run_rpl_official(
                None,
                target=body.target,
                url=body.url,
                html_bytes=html_bytes,
                standings_html_bytes=standings_bytes,
                fetch_remote=body.fetch_remote,
                sync_kickoffs=False,
                actor_id=user["id"],
                dry_run=True,
            )
        result = rpl_official.run_rpl_official(
            con,
            target=body.target,
            url=body.url,
            html_bytes=html_bytes,
            standings_html_bytes=standings_bytes,
            fetch_remote=body.fetch_remote,
            sync_kickoffs=body.sync_kickoffs,
            actor_id=user["id"],
            dry_run=False,
        )
        with db.tx(con):
            upserted = result.get("fixtures_upserted") or {}
            changed = int(upserted.get("total", result["parsed"]["count"]))
            runner.record_operator_sync_run(
                con,
                source_key="rpl_official",
                job_type=f"operator-{body.target}",
                started=run_started,
                outcome="success",
                records_changed=changed,
                http_status=200,
            )
            record_gate_outcome(con, "rpl_official", ok=True)
            audit_admin(
                con,
                user["id"],
                "rpl-operator-run",
                "source",
                None,
                {
                    "target": body.target,
                    "count": result["parsed"]["count"],
                    "fixtures_upserted": upserted,
                },
            )
        return result
    except rpl_official.RplSourceError as exc:
        def _rpl_err(c: Any) -> None:
            runner.record_operator_sync_run(
                c,
                source_key="rpl_official",
                job_type=f"operator-{body.target}",
                started=run_started,
                outcome="error",
                error=str(exc),
            )
            record_gate_outcome(c, "rpl_official", ok=False, error=str(exc))

        db.tx_retry(con, _rpl_err)
        raise HTTPException(400, str(exc))


@router.post("/api/admin/sources/bnr_fx/run")
def run_bnr_fx_source(
    body: BnrFxRunRequest,
    user: Any = Depends(require_admin_roles("cap:sources_run")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    raw_bytes = body.raw_text.encode("utf-8") if body.raw_text else None
    if body.fetch_remote and not settings.feature_bnr_fx:
        raise HTTPException(403, "Remote BNR FX polling is disabled (FEATURE_BNR_FX=0)")
    run_started = time.time()
    try:
        if body.dry_run:
            return bnr_fx.run_bnr_fx(
                None,
                period=body.period,
                url=body.url,
                raw_bytes=raw_bytes,
                currency=body.currency,
                fetch_remote=body.fetch_remote,
                bypass_feature_flag=bool(settings.feature_bnr_fx),
                actor_id=user["id"],
                dry_run=True,
            )
        result = bnr_fx.run_bnr_fx(
            con,
            period=body.period,
            url=body.url,
            raw_bytes=raw_bytes,
            currency=body.currency,
            fetch_remote=body.fetch_remote,
            bypass_feature_flag=bool(settings.feature_bnr_fx),
            actor_id=user["id"],
            dry_run=False,
        )
        with db.tx(con):
            runner.record_operator_sync_run(
                con,
                source_key="bnr_fx",
                job_type="operator-run",
                started=run_started,
                outcome="success",
                records_changed=1,
                http_status=200,
            )
            record_gate_outcome(con, "bnr_fx", ok=True)
            audit_admin(
                con,
                user["id"],
                "bnr-fx-operator-run",
                "source",
                None,
                {"period": result["period"], "average_rate": result["parsed"].get("average_rate")},
            )
        return result
    except bnr_fx.BnrBlockedError as exc:
        def _bnr_fx_blocked(c: Any) -> None:
            runner.record_operator_sync_run(
                c, source_key="bnr_fx", job_type="operator-run", started=run_started, outcome="error", error=str(exc)
            )
            record_gate_outcome(c, "bnr_fx", ok=False, error=str(exc))

        db.tx_retry(con, _bnr_fx_blocked)
        raise HTTPException(403, str(exc))
    except bnr_fx.BnrOutlierError as exc:
        def _bnr_fx_outlier(c: Any) -> None:
            runner.record_operator_sync_run(
                c, source_key="bnr_fx", job_type="operator-run", started=run_started, outcome="error", error=str(exc)
            )
            record_gate_outcome(c, "bnr_fx", ok=False, error=str(exc))

        db.tx_retry(con, _bnr_fx_outlier)
        raise HTTPException(422, str(exc))
    except bnr_fx.BnrSourceError as exc:
        def _bnr_fx_err(c: Any) -> None:
            runner.record_operator_sync_run(
                c, source_key="bnr_fx", job_type="operator-run", started=run_started, outcome="error", error=str(exc)
            )
            record_gate_outcome(c, "bnr_fx", ok=False, error=str(exc))

        db.tx_retry(con, _bnr_fx_err)
        raise HTTPException(400, str(exc))


@router.post("/api/admin/sources/bnr_cbr/run")
def run_bnr_cbr_source(
    body: BnrCbrRunRequest,
    user: Any = Depends(require_admin_roles("cap:sources_run")),
    con: Any = Depends(get_db),
):
    raw_bytes = body.html_text.encode("utf-8")
    run_started = time.time()
    try:
        if body.dry_run:
            return bnr_fx.run_bnr_cbr(
                None,
                period=body.period,
                url=body.url,
                raw_bytes=raw_bytes,
                anchor_pct=body.anchor_pct,
                actor_id=user["id"],
                dry_run=True,
            )
        result = bnr_fx.run_bnr_cbr(
            con,
            period=body.period,
            url=body.url,
            raw_bytes=raw_bytes,
            anchor_pct=body.anchor_pct,
            actor_id=user["id"],
            dry_run=False,
        )
        with db.tx(con):
            runner.record_operator_sync_run(
                con,
                source_key="bnr_cbr",
                job_type="operator-run",
                started=run_started,
                outcome="success",
                records_changed=1,
                http_status=200,
            )
            record_gate_outcome(con, "bnr_cbr", ok=True)
            audit_admin(
                con,
                user["id"],
                "bnr-cbr-operator-run",
                "source",
                None,
                {"period": body.period, "cbr_rate_pct": result["parsed"]["cbr_rate_pct"]},
            )
        return result
    except bnr_fx.BnrSourceError as exc:
        def _bnr_cbr_err(c: Any) -> None:
            runner.record_operator_sync_run(
                c, source_key="bnr_cbr", job_type="operator-run", started=run_started, outcome="error", error=str(exc)
            )
            record_gate_outcome(c, "bnr_cbr", ok=False, error=str(exc))

        db.tx_retry(con, _bnr_cbr_err)
        raise HTTPException(400, str(exc))


@router.post("/api/admin/sources/open_meteo/run")
def run_open_meteo_source(
    body: OpenMeteoRunRequest,
    user: Any = Depends(require_admin_roles("cap:sources_run")),
    con: Any = Depends(get_db),
):
    raw_bytes = body.raw_text.encode("utf-8") if body.raw_text else None
    run_started = time.time()
    try:
        if body.dry_run:
            return open_meteo.run_open_meteo(
                None,
                period=body.period,
                url=body.url,
                raw_bytes=raw_bytes,
                fetch_remote=body.fetch_remote,
                actor_id=user["id"],
                dry_run=True,
            )
        result = open_meteo.run_open_meteo(
            con,
            period=body.period,
            url=body.url,
            raw_bytes=raw_bytes,
            fetch_remote=body.fetch_remote,
            actor_id=user["id"],
            dry_run=False,
        )
        with db.tx(con):
            runner.record_operator_sync_run(
                con,
                source_key="open_meteo",
                job_type="operator-run",
                started=run_started,
                outcome="success",
                records_changed=1,
                http_status=200,
            )
            record_gate_outcome(con, "open_meteo", ok=True)
        return result
    except open_meteo.WeatherSourceError as exc:
        def _om_err(c: Any) -> None:
            runner.record_operator_sync_run(
                c, source_key="open_meteo", job_type="operator-run", started=run_started, outcome="error", error=str(exc)
            )
            record_gate_outcome(c, "open_meteo", ok=False, error=str(exc))

        db.tx_retry(con, _om_err)
        raise HTTPException(400, str(exc))


@router.post("/api/admin/sources/rse/run")
def run_rse_source(
    body: RseRunRequest,
    user: Any = Depends(require_admin_roles("cap:sources_run")),
    con: Any = Depends(get_db),
):
    html_bytes = body.html_text.encode("utf-8") if body.html_text else None
    run_started = time.time()
    try:
        if body.dry_run:
            return rse.run_rse(
                None,
                period=body.period,
                url=body.url,
                html_bytes=html_bytes,
                fetch_remote=body.fetch_remote,
                actor_id=user["id"],
                dry_run=True,
            )
        result = rse.run_rse(
            con,
            period=body.period,
            url=body.url,
            html_bytes=html_bytes,
            fetch_remote=body.fetch_remote,
            actor_id=user["id"],
            dry_run=False,
        )
        with db.tx(con):
            runner.record_operator_sync_run(
                con,
                source_key="rse",
                job_type="operator-run",
                started=run_started,
                outcome="success",
                records_changed=1,
                http_status=200,
            )
            record_gate_outcome(con, "rse", ok=True)
        return result
    except rse.CorporateSourceError as exc:
        def _rse_err(c: Any) -> None:
            runner.record_operator_sync_run(
                c, source_key="rse", job_type="operator-run", started=run_started, outcome="error", error=str(exc)
            )
            record_gate_outcome(c, "rse", ok=False, error=str(exc))

        db.tx_retry(con, _rse_err)
        raise HTTPException(400, str(exc))


@router.post("/api/admin/sources/worldbank/run")
def run_worldbank_source(
    body: WorldBankRunRequest,
    user: Any = Depends(require_admin_roles("cap:sources_run")),
    con: Any = Depends(get_db),
):
    raw_bytes = body.raw_text.encode("utf-8") if body.raw_text else None
    run_started = time.time()
    try:
        if body.dry_run:
            return worldbank.run_worldbank(
                None,
                url=body.url,
                raw_bytes=raw_bytes,
                fetch_remote=body.fetch_remote,
                actor_id=user["id"],
                dry_run=True,
            )
        result = worldbank.run_worldbank(
            con,
            url=body.url,
            raw_bytes=raw_bytes,
            fetch_remote=body.fetch_remote,
            actor_id=user["id"],
            dry_run=False,
        )
        with db.tx(con):
            runner.record_operator_sync_run(
                con,
                source_key="worldbank",
                job_type="operator-run",
                started=run_started,
                outcome="success",
                records_changed=1,
                http_status=200,
            )
            record_gate_outcome(con, "worldbank", ok=True)
        return result
    except worldbank.WorldBankSourceError as exc:
        def _wb_err(c: Any) -> None:
            runner.record_operator_sync_run(
                c, source_key="worldbank", job_type="operator-run", started=run_started, outcome="error", error=str(exc)
            )
            record_gate_outcome(c, "worldbank", ok=False, error=str(exc))

        db.tx_retry(con, _wb_err)
        raise HTTPException(400, str(exc))


@router.post("/api/admin/sources/culture/run")
def run_culture_source(
    body: CultureRunRequest,
    user: Any = Depends(require_admin_roles("cap:sources_run")),
    con: Any = Depends(get_db),
):
    raw_bytes = body.raw_text.encode("utf-8") if body.raw_text else None
    run_started = time.time()
    try:
        if body.dry_run:
            return culture.run_culture(
                None,
                series_code=body.series_code,
                period=body.period,
                url=body.url,
                raw_bytes=raw_bytes,
                fetch_remote=body.fetch_remote,
                use_test_snapshot=body.use_test_snapshot,
                test_value=body.test_value,
                subject=body.subject,
                actor_id=user["id"],
                dry_run=True,
            )
        result = culture.run_culture(
            con,
            series_code=body.series_code,
            period=body.period,
            url=body.url,
            raw_bytes=raw_bytes,
            fetch_remote=body.fetch_remote,
            use_test_snapshot=body.use_test_snapshot,
            test_value=body.test_value,
            subject=body.subject,
            actor_id=user["id"],
            dry_run=False,
        )
        with db.tx(con):
            runner.record_operator_sync_run(
                con,
                source_key="culture_feed",
                job_type="operator-run",
                started=run_started,
                outcome="success",
                records_changed=1,
                http_status=200,
            )
            record_gate_outcome(con, "culture_feed", ok=True)
        return result
    except culture.CultureSourceError as exc:
        def _culture_err(c: Any) -> None:
            runner.record_operator_sync_run(
                c, source_key="culture_feed", job_type="operator-run", started=run_started, outcome="error", error=str(exc)
            )
            record_gate_outcome(c, "culture_feed", ok=False, error=str(exc))

        db.tx_retry(con, _culture_err)
        raise HTTPException(400, str(exc))


@router.post("/api/admin/bnr/mpc-halt")
def bnr_mpc_trading_halt(
    body: MpcHaltRequest,
    user: Any = Depends(require_admin_roles("resolver", "owner")),
    con: Any = Depends(get_db),
):
    halted = []
    with db.tx(con):
        if body.market_id is not None:
            rows = con.execute("SELECT * FROM markets WHERE id=?", (body.market_id,)).fetchall()
        else:
            rows = con.execute(
                "SELECT m.* FROM markets m "
                "WHERE LOWER(m.title) LIKE '%bnr raise its policy rate%' "
                "OR LOWER(m.rules) LIKE '%central bank rate%'"
            ).fetchall()
        if not rows:
            raise HTTPException(404, "No matching BNR MPC market found")
        for m in rows:
            cancelled = con.execute(
                "UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
                (m["id"],),
            ).rowcount
            prev_status = m["status"]
            if prev_status == "open":
                lifecycle.transition(
                    con,
                    m["id"],
                    "open",
                    "paused",
                    "mpc-trading-halt",
                    user["id"],
                    {"reason": body.reason, "orders_cancelled": cancelled},
                )
                new_status = "paused"
            else:
                lifecycle.audit(
                    con,
                    m["id"],
                    "mpc-trading-halt",
                    prev_status,
                    prev_status,
                    user["id"],
                    {"reason": body.reason, "orders_cancelled": cancelled},
                )
                new_status = prev_status
            halted.append(
                {
                    "market_id": m["id"],
                    "previous_status": prev_status,
                    "status": new_status,
                    "orders_cancelled": cancelled,
                }
            )
            audit_admin(
                con,
                user["id"],
                "mpc-trading-halt",
                "market",
                m["id"],
                {"orders_cancelled": cancelled, "reason": body.reason},
                reason=body.reason,
                before={"status": prev_status},
                after={"status": new_status},
            )
    return {"halted": halted}


@router.get("/api/admin/automation-gates")
def list_automation_gates(
    user: Any = Depends(require_admin_roles("resolver", "owner", "read_only")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    rows = con.execute("SELECT * FROM source_automation_gates ORDER BY source_key").fetchall()
    items = []
    for r in rows:
        item = dict(r)
        item["auto_propose_enabled"] = bool(r["auto_propose_enabled"])
        item["always_manual"] = bool(r["always_manual"])
        item["eligible_for_auto"] = (
            not item["always_manual"]
            and int(r["manual_confirmations_count"] or 0) >= int(r["required_confirmations"] or 1)
            and int(r["consecutive_errors"] or 0) < 3
        )
        items.append(item)
    return {
        "gates": items,
        "mode": settings.mode,
        "stages": [
            {
                "stage": "scheduled_sync",
                "label": "Scheduled feed sync",
                "status": "active",
                "implemented": True,
                "manual_only": False,
                "description": "Runs automatically only for sources with a scheduled connector (SportScore, Dummy) when enabled.",
            },
            {
                "stage": "event_import",
                "label": "Event & fixture import",
                "status": "active",
                "implemented": True,
                "manual_only": False,
                "description": "SportScore imports automatically. Rwanda Premier League fixtures upsert into Events when an operator runs the import.",
            },
            {
                "stage": "draft_creation",
                "label": "Draft market creation",
                "status": "manual",
                "implemented": True,
                "manual_only": True,
                "description": "Explicit operator action required from Event Catalogue templates. Syncing data sources never creates markets.",
            },
            {
                "stage": "publication",
                "label": "Market publication",
                "status": "manual",
                "implemented": True,
                "manual_only": True,
                "description": "Manual operator action required before any market opens or appears on the public platform.",
            },
            {
                "stage": "resolution_proposal",
                "label": "Auto-propose resolution",
                "status": "manual_only",
                "implemented": False,
                "manual_only": True,
                "description": "Confirmation gates below track readiness, but no background worker automatically creates determination proposals yet. Use Imported Data -> Propose resolution.",
            },
            {
                "stage": "final_settlement",
                "label": "Final settlement",
                "status": "two_admin_required",
                "implemented": True,
                "manual_only": True,
                "description": "Always requires independent second-admin approval and completion of the dispute window.",
            },
        ],
        "feature_flags": {
            "bnr_fx": bool(settings.feature_bnr_fx),
            "bnr_cbr": bool(settings.feature_bnr_cbr),
            "api_football": bool(settings.feature_api_football),
        },
    }


@router.post("/api/admin/automation-gates/{source_key}")
def toggle_automation_gate(
    source_key: str,
    body: AutomationGateToggle,
    user: Any = Depends(require_admin_roles("cap:automation_gates_write")),
    con: Any = Depends(get_db),
    container: AppContainer = Depends(get_container),
):
    if body.enabled:
        container.require_step_up(user)
    with db.tx(con):
        row = con.execute(
            "SELECT * FROM source_automation_gates WHERE source_key=?", (source_key,)
        ).fetchone()
        if not row:
            raise HTTPException(404, f"Unknown automation gate '{source_key}'")
        if body.enabled:
            if row["always_manual"]:
                raise HTTPException(
                    403,
                    f"Source '{source_key}' is policy-locked to manual confirmation and cannot enable auto-propose",
                )
            if int(row["manual_confirmations_count"] or 0) < int(row["required_confirmations"] or 1):
                raise HTTPException(
                    409,
                    f"Source '{source_key}' requires {row['required_confirmations']} manual confirmations "
                    f"before enabling auto-propose (currently {row['manual_confirmations_count']})",
                )
            if int(row["consecutive_errors"] or 0) >= 3:
                raise HTTPException(
                    409,
                    f"Source '{source_key}' is paused by circuit breaker after {row['consecutive_errors']} consecutive errors",
                )
        con.execute(
            "UPDATE source_automation_gates SET auto_propose_enabled=?,updated=? WHERE source_key=?",
            (int(body.enabled), time.time(), source_key),
        )
        audit_admin(
            con,
            user["id"],
            "automation-gate-toggled",
            "automation_gate",
            None,
            {"source_key": source_key, "enabled": body.enabled},
        )
    return {"source_key": source_key, "auto_propose_enabled": body.enabled}


@router.post("/api/admin/observations/{obs_id}/promote")
def promote_observation(
    obs_id: int,
    body: ObservationPromoteRequest,
    user: Any = Depends(require_admin_roles("cap:determination_propose")),
    con: Any = Depends(get_db),
):
    with db.tx(con):
        obs = con.execute("SELECT * FROM observations WHERE id=?", (obs_id,)).fetchone()
        if not obs:
            raise HTTPException(404, "Observation not found")
        try:
            eval_result = crosscheck.evaluate_observation_market(con, body.market_id, obs)
        except ValueError as exc:
            raise HTTPException(400, str(exc))
        source_url = obs["source_url"] or f"https://esekoko.local/observation/{obs_id}"
        evidence_copy = (
            (body.evidence_copy if body.evidence_copy else None)
            or f"Observation #{obs_id} ({obs['source']}/{obs['series_code']} {obs['period']} "
            f"[{obs['release_type']}]) = {obs['value']} {obs['unit'] or ''}".strip()
        )
        result = _create_determination_proposal(
            con,
            body.market_id,
            user["id"],
            eval_result["proposed_outcome"],
            str(obs["value"]),
            source_url,
            evidence_copy,
            raw_payload_id=obs["raw_payload_id"],
            checklist=body.checklist,
        )
        audit_admin(
            con,
            user["id"],
            "observation-promoted",
            "observation",
            obs_id,
            {
                "determination_id": result["id"],
                "market_id": body.market_id,
                "outcome": eval_result["proposed_outcome"],
            },
        )
    return result


@router.get("/api/admin/publication-calendar")
def admin_publication_calendar(
    user: Any = Depends(require_admin_roles("resolver", "market_creator", "read_only")),
    con: Any = Depends(get_db),
):
    now = time.time()
    market_rows = con.execute(
        "SELECT id, category, title, source, status, closes_at, expected_publication_at, "
        "latest_determination_at, void_due, real_money_eligible "
        "FROM markets WHERE status NOT IN ('settled', 'voided', 'draft') "
        "ORDER BY COALESCE(expected_publication_at, closes_at), id"
    ).fetchall()
    calendar = []
    for row in market_rows:
        item = dict(row)
        item["real_money_eligible"] = bool(row["real_money_eligible"])
        item["overdue_publication"] = bool(
            row["expected_publication_at"] is not None and row["expected_publication_at"] < now
        )
        calendar.append(item)

    frozen_rows = con.execute(
        "SELECT d.id AS determination_id, d.market_id, d.outcome, d.dispute_until, "
        "d.cross_check_status, d.evidence_sha256, m.title AS market_title, "
        "(SELECT COUNT(*) FROM disputes sp WHERE sp.determination_id=d.id AND sp.status='open') AS open_disputes "
        "FROM determinations d JOIN markets m ON m.id=d.market_id "
        "WHERE m.status='disputed' AND d.status='disputed' AND d.dispute_until<=? "
        "ORDER BY d.dispute_until",
        (now,),
    ).fetchall()
    return {
        "calendar": calendar,
        "frozen_disputes": [dict(r) for r in frozen_rows],
    }


@router.get("/api/admin/webhooks")
def admin_webhooks(
    user: Any = Depends(require_admin_roles("read_only")),
    con: Any = Depends(get_db),
):
    rows = con.execute(
        "SELECT id,url,event_types,enabled,created FROM webhooks ORDER BY id DESC"
    ).fetchall()
    return [dict(row) for row in rows]


@router.post("/api/admin/webhooks")
def save_webhook(
    body: WebhookSave,
    user: Any = Depends(require_admin_roles("cap:webhooks_write")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    try:
        connectors.safe_url(body.url)
    except ValueError as exc:
        raise HTTPException(400, str(exc))
    if not body.event_types:
        raise HTTPException(400, "Choose at least one event")
    now = time.time()
    with db.tx(con):
        webhook_id = con.execute(
            "INSERT INTO webhooks (url,secret_encrypted,event_types,enabled,created) VALUES (?,?,?,?,?)",
            (
                body.url,
                connectors.encrypt_config({"secret": body.secret}, settings.connector_secret_key),
                json.dumps(body.event_types),
                1,
                now,
            ),
        ).lastrowid
        audit_admin(
            con,
            user["id"],
            "webhook-created",
            "webhook",
            webhook_id,
            {"event_types": body.event_types},
        )
    return {"id": webhook_id}


@router.post("/api/admin/webhooks/{webhook_id}/test")
def test_webhook(
    webhook_id: int,
    user: Any = Depends(require_admin_roles("cap:webhooks_write")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    row = con.execute("SELECT id FROM webhooks WHERE id=?", (webhook_id,)).fetchone()
    if not row:
        raise HTTPException(404, "No such webhook")
    with db.tx(con):
        connectors.create_webhook_delivery(
            con, webhook_id, "test", {"ok": True, "brand": branding.BRAND["name"]}
        )
    connectors.process_webhook_deliveries(con, settings.connector_secret_key)
    delivery = con.execute(
        "SELECT * FROM webhook_deliveries WHERE webhook_id=? ORDER BY id DESC LIMIT 1",
        (webhook_id,),
    ).fetchone()
    return dict(delivery)


@router.get("/api/admin/api-keys")
def admin_api_keys(
    user: Any = Depends(require_admin_roles("cap:api_keys_manage")),
    con: Any = Depends(get_db),
):
    rows = con.execute(
        "SELECT id,name,prefix,scopes,rate_limit,enabled,created,last_used_at "
        "FROM api_keys ORDER BY id DESC"
    ).fetchall()
    return [dict(row) for row in rows]


@router.post("/api/admin/api-keys")
def create_api_key(
    body: ApiKeyCreate,
    user: Any = Depends(require_admin_roles("cap:api_keys_manage")),
    con: Any = Depends(get_db),
    container: AppContainer = Depends(get_container),
):
    container.require_step_up(user)
    if body.scopes != ["markets:read"]:
        raise HTTPException(400, "The demo API key only supports markets:read")
    token = "esekoko_" + secrets.token_urlsafe(32)
    now = time.time()
    with db.tx(con):
        key_id = con.execute(
            "INSERT INTO api_keys (name,key_hash,prefix,scopes,rate_limit,enabled,created) "
            "VALUES (?,?,?,?,?,?,?)",
            (
                body.name.strip(),
                sha(token),
                token[:12],
                json.dumps(body.scopes),
                body.rate_limit,
                1,
                now,
            ),
        ).lastrowid
        audit_admin(
            con,
            user["id"],
            "api-key-created",
            "api_key",
            key_id,
            {"scopes": body.scopes, "rate_limit": body.rate_limit},
        )
    return {"id": key_id, "key": token}


@router.delete("/api/admin/api-keys/{key_id}")
def revoke_api_key(
    key_id: int,
    user: Any = Depends(require_admin_roles("cap:api_keys_manage")),
    con: Any = Depends(get_db),
):
    with db.tx(con):
        result = con.execute(
            "UPDATE api_keys SET enabled=0 WHERE id=? AND enabled=1", (key_id,)
        )
        if result.rowcount == 0:
            raise HTTPException(404, "No active API key")
        audit_admin(con, user["id"], "api-key-revoked", "api_key", key_id, {})
    return {"ok": True}


@router.get("/api/admin/roles")
def admin_roles_list(user: Any = Depends(require_admin_roles("read_only"))):
    return rbac.role_definitions_payload()


@router.post("/api/admin/users/{user_id}/role")
def assign_admin_role(
    user_id: int,
    body: RoleAssignment,
    user: Any = Depends(require_admin_roles("owner")),
    con: Any = Depends(get_db),
    container: AppContainer = Depends(get_container),
):
    container.require_step_up(user)
    if body.role not in rbac.ALL_ADMIN_ROLES_SET:
        raise HTTPException(400, "Unknown admin role")
    with db.tx(con):
        target = con.execute(
            "SELECT id,is_admin,admin_role FROM users WHERE id=?", (user_id,)
        ).fetchone()
        if not target or not target["is_admin"]:
            raise HTTPException(404, "No such admin account")
        previous_role = target["admin_role"]
        if previous_role == "owner" and body.role != "owner":
            owners = con.execute(
                "SELECT COUNT(*) FROM users WHERE is_admin=1 AND admin_role='owner'"
            ).fetchone()[0]
            if owners <= 1:
                raise HTTPException(409, "At least one owner is required")
        con.execute("UPDATE users SET admin_role=? WHERE id=?", (body.role, user_id))
        audit_admin(
            con,
            user["id"],
            "role-assigned",
            "admin",
            user_id,
            {"role": body.role, "previous_role": previous_role, "reason": body.reason.strip()},
            reason=body.reason.strip(),
            before={"admin_role": previous_role},
            after={"admin_role": body.role},
        )
    return {"role": body.role}


@router.get("/api/admin/users")
def admin_users(
    q: str = "",
    user: Any = Depends(require_admin_roles("cap:users_read")),
    con: Any = Depends(get_db),
):
    query = "%" + q.strip() + "%"
    rows = con.execute(
        "SELECT id,phone,name,is_admin,admin_role,kyc_status,balance,"
        "deposit_limit,excluded_until,created FROM users "
        "WHERE is_bot=0 AND (phone LIKE ? OR name LIKE ?) "
        "ORDER BY created DESC LIMIT 200",
        (query, query),
    ).fetchall()
    return [dict(row) for row in rows]


@router.get("/api/admin/users/{user_id}")
def admin_user(
    user_id: int,
    user: Any = Depends(require_admin_roles("cap:users_read")),
    con: Any = Depends(get_db),
):
    target = con.execute(
        "SELECT id,phone,name,is_admin,admin_role,kyc_status,balance,"
        "deposit_limit,excluded_until,created FROM users WHERE id=? AND is_bot=0",
        (user_id,),
    ).fetchone()
    if not target:
        raise HTTPException(404, "No such user")
    positions = con.execute(
        "SELECT p.*,m.title,m.title_rw,m.title_en,m.title_fr,m.status "
        "FROM positions p JOIN markets m ON m.id=p.market_id WHERE p.user_id=? ORDER BY p.market_id",
        (user_id,),
    ).fetchall()
    ledger = con.execute(
        "SELECT id,amount,kind,ref,created FROM ledger "
        "WHERE user_id=? AND account='user' ORDER BY id DESC LIMIT 200",
        (user_id,),
    ).fetchall()
    orders = con.execute(
        "SELECT o.id,o.market_id,o.side,o.price,o.remaining,o.status,m.title "
        "FROM orders o JOIN markets m ON m.id=o.market_id WHERE o.user_id=? ORDER BY o.id DESC LIMIT 100",
        (user_id,),
    ).fetchall()
    return {
        "user": dict(target),
        "positions": [dict(row) for row in positions],
        "ledger": [dict(row) for row in ledger],
        "orders": [dict(row) for row in orders],
    }


@router.post("/api/admin/users/{user_id}/limits")
def change_user_limit(
    user_id: int,
    body: UserLimit,
    user: Any = Depends(require_admin_roles("support")),
    con: Any = Depends(get_db),
):
    with db.tx(con):
        target = con.execute(
            "SELECT id FROM users WHERE id=? AND is_bot=0", (user_id,)
        ).fetchone()
        if not target:
            raise HTTPException(404, "No such user")
        con.execute("UPDATE users SET deposit_limit=? WHERE id=?", (body.deposit_limit, user_id))
        audit_admin(
            con,
            user["id"],
            "deposit-limit-changed",
            "user",
            user_id,
            {"deposit_limit": body.deposit_limit, "reason": body.reason.strip()},
        )
    return {"deposit_limit": body.deposit_limit}


@router.post("/api/admin/users/{user_id}/suspend")
def suspend_user(
    user_id: int,
    body: SuspendUser,
    user: Any = Depends(require_admin_roles("support")),
    con: Any = Depends(get_db),
):
    with db.tx(con):
        target = con.execute(
            "SELECT id FROM users WHERE id=? AND is_bot=0", (user_id,)
        ).fetchone()
        if not target:
            raise HTTPException(404, "No such user")
        excluded_until = time.time() + body.days * 86400 if body.days else 0
        con.execute("UPDATE users SET excluded_until=? WHERE id=?", (excluded_until, user_id))
        if body.days:
            con.execute("DELETE FROM sessions WHERE user_id=?", (user_id,))
            engine.cancel_all(con, user_id)
        audit_admin(
            con,
            user["id"],
            "user-suspended" if body.days else "user-unsuspended",
            "user",
            user_id,
            {"days": body.days, "reason": body.reason.strip()},
        )
    return {"excluded_until": excluded_until}


@router.get("/api/admin/finance")
def admin_finance(
    user: Any = Depends(require_admin_roles("cap:finance_read")),
    con: Any = Depends(get_db),
):
    ledger = con.execute(
        "SELECT l.id,l.user_id,l.account,l.amount,l.kind,l.ref,l.created,"
        "u.name AS user_name FROM ledger l LEFT JOIN users u ON u.id=l.user_id "
        "ORDER BY l.id DESC LIMIT 500"
    ).fetchall()
    payments_rows = con.execute(
        "SELECT p.*,u.name AS user_name FROM payments p "
        "JOIN users u ON u.id=p.user_id ORDER BY p.id DESC LIMIT 200"
    ).fetchall()
    accounts = con.execute("SELECT name,balance FROM system_accounts ORDER BY name").fetchall()
    return {
        "accounts": [dict(row) for row in accounts],
        "ledger": [dict(row) for row in ledger],
        "payments": [dict(row) for row in payments_rows],
    }


@router.get("/api/admin/risk")
def admin_risk(
    user: Any = Depends(require_admin_roles("read_only")),
    con: Any = Depends(get_db),
):
    trades = con.execute(
        "WITH ranked AS ("
        "SELECT t.*, LAG(t.yes_price) OVER (PARTITION BY t.market_id ORDER BY t.id) AS previous_price "
        "FROM trades t)"
        "SELECT r.*,m.title,m.closes_at,"
        "o1.user_id AS taker_user,o2.user_id AS maker_user,"
        "u1.name AS taker_name,u2.name AS maker_name "
        "FROM ranked r JOIN markets m ON m.id=r.market_id "
        "JOIN orders o1 ON o1.id=r.taker_order "
        "JOIN orders o2 ON o2.id=r.maker_order "
        "JOIN users u1 ON u1.id=o1.user_id JOIN users u2 ON u2.id=o2.user_id "
        "ORDER BY r.id DESC LIMIT 300"
    ).fetchall()
    limits = con.execute(
        "SELECT r.*,u.name AS user_name,m.title AS market_title "
        "FROM risk_limits r JOIN users u ON u.id=r.user_id "
        "JOIN markets m ON m.id=r.market_id ORDER BY r.created DESC"
    ).fetchall()
    positions = con.execute(
        "SELECT p.*,u.name AS user_name,m.title AS market_title "
        "FROM positions p JOIN users u ON u.id=p.user_id "
        "JOIN markets m ON m.id=p.market_id "
        "WHERE p.yes>0 OR p.no>0 ORDER BY (p.yes+p.no) DESC LIMIT 100"
    ).fetchall()
    emergency = con.execute("SELECT value FROM meta WHERE key='trading_emergency_stop'").fetchone()
    return {
        "trades": [dict(row) for row in trades],
        "limits": [dict(row) for row in limits],
        "positions": [dict(row) for row in positions],
        "emergency_stop": emergency["value"] == "1" if emergency else False,
    }


@router.post("/api/admin/risk/limits")
def set_risk_limit(
    body: RiskLimit,
    user: Any = Depends(require_admin_roles("cap:risk_write")),
    con: Any = Depends(get_db),
):
    with db.tx(con):
        target = con.execute(
            "SELECT id FROM users WHERE id=? AND is_bot=0", (body.user_id,)
        ).fetchone()
        market = con.execute("SELECT id FROM markets WHERE id=?", (body.market_id,)).fetchone()
        if not target or not market:
            raise HTTPException(404, "No such user or market")
        con.execute(
            "INSERT INTO risk_limits (user_id,market_id,position_limit,reason,actor_id,created) "
            "VALUES (?,?,?,?,?,?) ON CONFLICT(user_id,market_id) DO UPDATE SET "
            "position_limit=excluded.position_limit,reason=excluded.reason,"
            "actor_id=excluded.actor_id,created=excluded.created",
            (body.user_id, body.market_id, body.position_limit, body.reason.strip(), user["id"], time.time()),
        )
        audit_admin(
            con,
            user["id"],
            "risk-limit-set",
            "risk_limit",
            body.user_id,
            {
                "market_id": body.market_id,
                "position_limit": body.position_limit,
                "reason": body.reason.strip(),
            },
        )
    return {"ok": True}


@router.post("/api/admin/risk/emergency-stop")
def emergency_stop(
    body: EmergencyStop,
    user: Any = Depends(require_admin_roles("cap:emergency_stop")),
    con: Any = Depends(get_db),
    container: AppContainer = Depends(get_container),
):
    container.require_step_up(user)
    with db.tx(con):
        con.execute(
            "UPDATE meta SET value=? WHERE key='trading_emergency_stop'",
            ("1" if body.enabled else "0",),
        )
        audit_admin(
            con,
            user["id"],
            "emergency-stop-changed",
            "settings",
            None,
            {"enabled": body.enabled, "reason": body.reason.strip()},
            reason=body.reason.strip(),
            after={"emergency_stop": body.enabled},
        )
    return {"enabled": body.enabled}


@router.get("/api/admin/settings")
def admin_settings(
    user: Any = Depends(require_admin_roles("read_only")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    emergency = con.execute("SELECT value FROM meta WHERE key='trading_emergency_stop'").fetchone()
    liquidity = con.execute("SELECT value FROM meta WHERE key='liquidity_bot_enabled'").fetchone()
    logos = con.execute("SELECT value FROM meta WHERE key='logos_enabled'").fetchone()
    live_position_limit = con.execute(
        "SELECT value FROM meta WHERE key='nba_live_position_limit'"
    ).fetchone()
    return {
        "mode": settings.mode,
        "fee": settings.fee_per_contract,
        "dispute_window_seconds": settings.dispute_window_seconds,
        "payment_provider": settings.payment_provider,
        "emergency_stop": emergency["value"] == "1" if emergency else False,
        "liquidity_enabled": liquidity["value"] == "1" if liquidity else False,
        "logos_enabled": logos["value"] == "1" if logos else True,
        "nba_live_position_limit": int(live_position_limit["value"]) if live_position_limit else 100,
    }


@router.post("/api/admin/settings/logos")
def admin_logos_setting(
    body: LogoSetting,
    user: Any = Depends(require_admin_roles("owner")),
    con: Any = Depends(get_db),
):
    with db.tx(con):
        con.execute(
            "UPDATE meta SET value=? WHERE key='logos_enabled'",
            ("1" if body.enabled else "0",),
        )
        audit_admin(
            con, user["id"], "logo-setting-changed", "settings", None, {"enabled": body.enabled}
        )
    return {"enabled": body.enabled}


@router.get("/api/admin/audit")
def admin_audit(
    user: Any = Depends(require_admin_roles("read_only")),
    con: Any = Depends(get_db),
):
    admin_rows = con.execute(
        "SELECT a.*,u.name AS actor_name FROM admin_audit a "
        "LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 300"
    ).fetchall()
    market_rows = con.execute(
        "SELECT a.*,u.name AS actor_name FROM market_audit a "
        "LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 300"
    ).fetchall()
    return {
        "admin": [dict(row) for row in admin_rows],
        "market": [dict(row) for row in market_rows],
    }


@router.post("/api/admin/kyc/{user_id}/{decision}")
def decide_kyc(
    user_id: int,
    decision: str,
    body: KycDecision | None = None,
    user: Any = Depends(require_admin_roles("support")),
    con: Any = Depends(get_db),
):
    if decision not in ("approve", "reject"):
        raise HTTPException(400, "approve or reject")
    reason = (body.reason if body else "").strip()
    with db.tx(con):
        target = con.execute("SELECT id, kyc_status FROM users WHERE id=?", (user_id,)).fetchone()
        if not target:
            raise HTTPException(404, "User not found")
        if target["kyc_status"] != "pending":
            raise HTTPException(409, "KYC submission is not pending review")
        if decision == "approve":
            con.execute(
                "UPDATE users SET kyc_status='verified' WHERE id=? AND kyc_status='pending'",
                (user_id,),
            )
        else:
            con.execute(
                "UPDATE users SET kyc_status='none', nid_hash=NULL, nid_last4=NULL "
                "WHERE id=? AND kyc_status='pending'",
                (user_id,),
            )
        audit_admin(
            con,
            user["id"],
            f"kyc-{decision}",
            "user",
            user_id,
            {"reason": reason} if reason else {},
        )
    return {"ok": True, "status": "verified" if decision == "approve" else "none"}


@router.post("/api/admin/reconcile")
def reconcile(
    user: Any = Depends(require_admin_roles("finance")),
    con: Any = Depends(get_db),
    container: AppContainer = Depends(get_container),
):
    rows = con.execute("SELECT * FROM payments WHERE status='pending'").fetchall()
    results = [check_payment(con, container.pay, p) for p in rows]
    with db.tx(con):
        audit_admin(
            con,
            user["id"],
            "reconcile-run",
            "finance",
            None,
            {"checked_pending_payments": len(rows), "updated_count": len(results)},
        )
    return {"results": results}


@router.post("/api/admin/markets")
def new_market(
    body: NewMarket,
    user: Any = Depends(require_admin_roles("market_creator")),
    con: Any = Depends(get_db),
):
    if (
        body.category not in seed.CATEGORIES
        or body.closes_at <= time.time()
        or body.closes_at <= body.opens_at
        or (body.expected_publication_at is not None and body.expected_publication_at < body.closes_at)
        or (body.latest_determination_at is not None and body.latest_determination_at < body.closes_at)
    ):
        raise HTTPException(400, "Pick a valid category and ordered future market times")
    canonical_title = body.title_en.strip() or body.title.strip()
    canonical_source = body.source.strip()
    with db.tx(con):
        if body.event_id is not None:
            event = con.execute("SELECT category FROM events WHERE id=?", (body.event_id,)).fetchone()
            if not event:
                raise HTTPException(400, "No such event")
            if event["category"] != body.category:
                raise HTTPException(400, "Market and event categories must match")
            if con.execute(
                "SELECT 1 FROM markets WHERE event_id=? AND status IN ('settled','voided') LIMIT 1",
                (body.event_id,),
            ).fetchone():
                raise HTTPException(400, "Cannot add a market to a settled event")
            dup_in_ev = con.execute(
                "SELECT id, title, status FROM markets WHERE event_id=? AND status != 'voided' "
                "AND LOWER(TRIM(COALESCE(title_en, title)))=? LIMIT 1",
                (body.event_id, canonical_title.lower()),
            ).fetchone()
            if dup_in_ev:
                raise HTTPException(
                    409,
                    f"A matching market already exists in Event #{body.event_id} (Market #{dup_in_ev['id']}: {dup_in_ev['title']}).",
                )
        else:
            dup_mkt = con.execute(
                "SELECT id, title, status FROM markets WHERE status != 'voided' "
                "AND category=? AND LOWER(TRIM(COALESCE(title_en, title)))=? "
                "AND LOWER(TRIM(source))=? AND ABS(closes_at - ?) < 86400 LIMIT 1",
                (body.category, canonical_title.lower(), canonical_source.lower(), body.closes_at),
            ).fetchone()
            if dup_mkt:
                raise HTTPException(
                    409,
                    f"A matching market already exists (Market #{dup_mkt['id']}, {dup_mkt['status']}: {dup_mkt['title']}). Edit the existing record instead of creating a duplicate.",
                )
        market_id = seed.insert(
            con,
            body.category,
            canonical_title,
            body.rules_en.strip() or body.rules.strip(),
            canonical_source,
            body.closes_at,
            body.event_id,
            status="draft",
            open_at=body.opens_at,
            expected_publication_at=body.expected_publication_at,
            latest_determination_at=body.latest_determination_at,
            delay_policy=body.delay_policy.strip(),
            revision_policy=body.revision_policy.strip(),
            cancellation_policy=body.cancellation_policy.strip(),
            title_translations={
                "rw": body.title_rw.strip(),
                "en": body.title_en.strip() or body.title.strip(),
                "fr": body.title_fr.strip(),
            },
            rule_translations={
                "rw": body.rules_rw.strip(),
                "en": body.rules_en.strip() or body.rules.strip(),
                "fr": body.rules_fr.strip(),
            },
            real_money_eligible=int(bool(body.real_money_eligible)),
            auto_wording=False,
        )
        return {"id": market_id, "status": "draft"}


@router.put("/api/admin/markets/{market_id}")
def edit_market(
    market_id: int,
    body: NewMarket,
    user: Any = Depends(require_admin_roles("market_creator")),
    con: Any = Depends(get_db),
):
    if (
        body.category not in seed.CATEGORIES
        or body.closes_at <= time.time()
        or body.closes_at <= body.opens_at
    ):
        raise HTTPException(400, "Pick a valid category and ordered future market times")
    with db.tx(con):
        market = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
        if not market:
            raise HTTPException(404, "No such market")
        if market["status"] not in ("draft", "scheduled"):
            raise HTTPException(409, "Only draft or scheduled markets can be edited")
        if con.execute("SELECT 1 FROM trades WHERE market_id=? LIMIT 1", (market_id,)).fetchone():
            raise HTTPException(409, "Market rules are locked after trading starts")
        if body.event_id is not None:
            event = con.execute("SELECT category FROM events WHERE id=?", (body.event_id,)).fetchone()
            if not event or event["category"] != body.category:
                raise HTTPException(400, "Market and event categories must match")
        con.execute(
            "UPDATE markets SET event_id=?,category=?,title=?,title_rw=?,title_en=?,"
            "title_fr=?,rules=?,rules_rw=?,rules_en=?,rules_fr=?,source=?,"
            "closes_at=?,open_at=?,expected_publication_at=?,"
            "latest_determination_at=?,delay_policy=?,revision_policy=?,"
            "cancellation_policy=? WHERE id=?",
            (
                body.event_id,
                body.category,
                body.title_en.strip() or body.title.strip(),
                body.title_rw.strip(),
                body.title_en.strip() or body.title.strip(),
                body.title_fr.strip(),
                body.rules_en.strip() or body.rules.strip(),
                body.rules_rw.strip(),
                body.rules_en.strip() or body.rules.strip(),
                body.rules_fr.strip(),
                body.source.strip(),
                body.closes_at,
                body.opens_at,
                body.expected_publication_at,
                body.latest_determination_at,
                body.delay_policy.strip(),
                body.revision_policy.strip(),
                body.cancellation_policy.strip(),
                market_id,
            ),
        )
        lifecycle.audit(
            con, market_id, "market-edited", market["status"], market["status"], user["id"], {"edited": True}
        )
        audit_admin(con, user["id"], "market-edited", "market", market_id, {"status": market["status"]})
    return {"status": market["status"]}


@router.post("/api/admin/markets/{market_id}/clone")
def clone_market(
    market_id: int,
    body: CloneMarket,
    user: Any = Depends(require_admin_roles("market_creator")),
    con: Any = Depends(get_db),
):
    if body.closes_at <= time.time() or body.closes_at <= body.opens_at:
        raise HTTPException(400, "Opening must precede closing")
    with db.tx(con):
        market = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
        if not market:
            raise HTTPException(404, "No such market")
        clone_id = seed.insert(
            con,
            market["category"],
            market["title"],
            market["rules"],
            market["source"],
            body.closes_at,
            market["event_id"],
            status="draft",
            open_at=body.opens_at,
            expected_publication_at=market["expected_publication_at"],
            latest_determination_at=max(market["latest_determination_at"] or body.closes_at, body.closes_at),
            delay_policy=market["delay_policy"],
            revision_policy=market["revision_policy"],
            cancellation_policy=market["cancellation_policy"],
            title_translations={
                "rw": market["title_rw"],
                "en": market["title_en"],
                "fr": market["title_fr"],
            },
            rule_translations={
                "rw": market["rules_rw"],
                "en": market["rules_en"],
                "fr": market["rules_fr"],
            },
        )
        lifecycle.audit(
            con, clone_id, "market-cloned", None, "draft", user["id"], {"source_market_id": market_id}
        )
        audit_admin(
            con, user["id"], "market-cloned", "market", clone_id, {"source_market_id": market_id}
        )
    return {"id": clone_id, "status": "draft"}


@router.post("/api/admin/markets/import")
def import_markets(
    body: MarketImport,
    user: Any = Depends(require_admin_roles("market_creator")),
    con: Any = Depends(get_db),
):
    reader = csv.DictReader(StringIO(body.csv_text))
    required = {"category", "title", "rules", "source", "closes_at"}
    if not reader.fieldnames or not required.issubset(set(reader.fieldnames)):
        raise HTTPException(400, "CSV must contain category,title,rules,source,closes_at")
    created = []
    with db.tx(con):
        for row in reader:
            category = row["category"].strip()
            if category not in seed.CATEGORIES:
                raise HTTPException(400, f"Unknown category: {category}")
            try:
                closes_at = float(row["closes_at"])
            except ValueError:
                parsed = dt.datetime.fromisoformat(row["closes_at"].strip().replace("Z", "+00:00"))
                closes_at = parsed.timestamp()
            open_at = float(row.get("opens_at") or 0)
            if closes_at <= time.time() or closes_at <= open_at:
                raise HTTPException(400, "CSV market times must be in the future and ordered")
            title = row["title"].strip()
            rules = row["rules"].strip()
            if len(title) < 10 or len(rules) < 20:
                raise HTTPException(400, "CSV titles and rules are too short")
            market_id = seed.insert(
                con,
                category,
                title,
                rules,
                row["source"].strip(),
                closes_at,
                None,
                status="draft",
                open_at=open_at,
                title_translations={
                    "rw": row.get("title_rw", "").strip(),
                    "en": row.get("title_en", "").strip() or title,
                    "fr": row.get("title_fr", "").strip(),
                },
                rule_translations={
                    "rw": row.get("rules_rw", "").strip(),
                    "en": row.get("rules_en", "").strip() or rules,
                    "fr": row.get("rules_fr", "").strip(),
                },
            )
            created.append(market_id)
            lifecycle.audit(con, market_id, "market-imported", None, "draft", user["id"], {"source": "csv"})
        audit_admin(con, user["id"], "markets-imported", "market", None, {"count": len(created)})
    return {"ids": created}


@router.post("/api/admin/events")
def new_event(
    body: NewEvent,
    user: Any = Depends(require_admin_roles("market_creator")),
    con: Any = Depends(get_db),
):
    if body.category not in seed.CATEGORIES:
        raise HTTPException(400, "Pick a valid category")
    with db.tx(con):
        event_id = con.execute(
            "INSERT INTO events (category,title,title_rw,title_en,title_fr,description,"
            "description_rw,description_en,description_fr,mutually_exclusive,created) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (
                body.category,
                body.title_en.strip() or body.title.strip(),
                body.title_rw.strip(),
                body.title_en.strip() or body.title.strip(),
                body.title_fr.strip(),
                body.description_en.strip() or body.description.strip(),
                body.description_rw.strip(),
                body.description_en.strip() or body.description.strip(),
                body.description_fr.strip(),
                int(body.mutually_exclusive),
                time.time(),
            ),
        ).lastrowid
        for content_type in ("title", "description"):
            for locale in db.LOCALES:
                con.execute(
                    "INSERT INTO translation_reviews (locale,content_key,reviewed,updated) VALUES (?,?,?,?)",
                    (locale, f"event.{event_id}.{content_type}", int(locale == "en"), time.time()),
                )
    return {"id": event_id}


@router.get("/api/admin/markets")
def admin_markets(
    user: Any = Depends(require_admin_roles("read_only")),
    con: Any = Depends(get_db),
):
    return [
        market_view(con, row)
        for row in con.execute("SELECT * FROM markets ORDER BY status, closes_at").fetchall()
    ]


@router.get("/api/admin/determinations/pending")
def admin_pending_determinations(
    user: Any = Depends(require_admin_roles("resolver", "read_only")),
    con: Any = Depends(get_db),
):
    rows = con.execute(
        "SELECT d.*,m.title AS market_title,m.status AS market_status,"
        "u.name AS proposer_name,g.provider_ref,g.home_team_name,g.away_team_name,"
        "g.home_score,g.away_score,g.status AS game_status "
        "FROM determinations d "
        "JOIN markets m ON m.id=d.market_id "
        "JOIN users u ON u.id=d.proposer_id "
        "LEFT JOIN market_links ml ON ml.market_id=m.id AND ml.entity_type='game' "
        "LEFT JOIN games g ON g.id=ml.entity_id "
        "WHERE d.status='proposed' ORDER BY d.proposed_at,d.id"
    ).fetchall()
    pending = []
    for row in rows:
        item = dict(row)
        if row["provider_ref"]:
            home, away = game_team_names(row)
            item.update({"home_team_name": home, "away_team_name": away})
        pending.append(item)
    return pending


@router.post("/api/admin/markets/{market_id}/wording")
def update_market_wording(
    market_id: int,
    body: MarketWording,
    user: Any = Depends(require_admin_roles("market_creator")),
    con: Any = Depends(get_db),
):
    cleaned = {k: getattr(body, k).strip() for k in WORDING_FIELDS}
    missing = [k for k, v in cleaned.items() if not v]
    if missing:
        raise HTTPException(
            400,
            f"Complete all outcome labels and win conditions in EN, FR, and RW: {', '.join(missing)}",
        )
    with db.tx(con):
        market = con.execute("SELECT id, status FROM markets WHERE id=?", (market_id,)).fetchone()
        if not market:
            raise HTTPException(404, "No such market")
        con.execute(
            "UPDATE markets SET "
            "yes_label_en=?, yes_label_fr=?, yes_label_rw=?, "
            "no_label_en=?, no_label_fr=?, no_label_rw=?, "
            "yes_condition_en=?, yes_condition_fr=?, yes_condition_rw=?, "
            "no_condition_en=?, no_condition_fr=?, no_condition_rw=?, "
            "wording_reviewed=1 WHERE id=?",
            (*[cleaned[k] for k in WORDING_FIELDS], market_id),
        )
        lifecycle.audit(
            con,
            market_id,
            "wording-updated",
            market["status"],
            market["status"],
            user["id"],
            {"wording_reviewed": True},
        )
    return {"status": "ok", "wording_complete": True, "wording_reviewed": True}


@router.get("/api/admin/markets/{market_id}/wording-suggestion")
def suggest_market_wording(
    market_id: int,
    user: Any = Depends(require_admin_roles("market_creator")),
    con: Any = Depends(get_db),
):
    market = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
    if not market:
        raise HTTPException(404, "No such market")
    suggested = market_copy.backfill_market_wording_dict(dict(market), con=con)
    return {"market_id": market_id, "suggestion": suggested}


@router.post("/api/admin/markets/{market_id}/schedule")
def schedule_market(
    market_id: int,
    body: ScheduleMarket,
    user: Any = Depends(require_admin_roles("market_creator")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    with db.tx(con):
        lifecycle.process_due(con, settings.dispute_window_seconds)
        market = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
        if not market:
            raise HTTPException(404, "No such market")
        if market["status"] != "draft":
            raise HTTPException(409, "Only a draft market can be scheduled")
        _validate_market_publish_ready(
            con, market, opens_at=body.opens_at, closes_at=body.closes_at, require_future_open=True
        )
        con.execute(
            "UPDATE markets SET open_at=?, closes_at=?, latest_determination_at=MAX("
            "COALESCE(latest_determination_at,0),?,COALESCE(expected_publication_at,0)) WHERE id=?",
            (body.opens_at, body.closes_at, body.closes_at, market_id),
        )
        lifecycle.transition(
            con,
            market_id,
            "draft",
            "scheduled",
            "market-scheduled",
            user["id"],
            {"opens_at": body.opens_at, "closes_at": body.closes_at},
        )
    return {"status": "scheduled"}


@router.post("/api/admin/markets/{market_id}/open")
def open_market(
    market_id: int,
    user: Any = Depends(require_admin_roles("market_creator")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    with db.tx(con):
        lifecycle.process_due(con, settings.dispute_window_seconds)
        market = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
        if not market:
            raise HTTPException(404, "No such market")
        if market["status"] != "scheduled" or market["closes_at"] <= time.time():
            raise HTTPException(409, "Market is not ready to open")
        w_meta = _market_wording_meta(market)
        if not w_meta["wording_complete"]:
            raise HTTPException(
                400,
                f"Complete outcome labels and win conditions in EN, FR, and RW before publishing: {', '.join(w_meta['wording_missing'])}",
            )
        game = con.execute(
            "SELECT ml.market_id,g.status,g.status_text FROM market_links ml "
            "JOIN games g ON g.id=ml.entity_id WHERE ml.market_id=? AND ml.entity_type='game' LIMIT 1",
            (market_id,),
        ).fetchone()
        if game and (
            engine.nba_game_halted(game["status"], game["status_text"])
            or not engine.nba_game_quote_allowed(con, market_id)
        ):
            raise HTTPException(409, "This NBA game is not in a safe trading window")
        lifecycle.transition(
            con, market_id, "scheduled", "open", "market-opened", user["id"], {"opened_at": time.time()}
        )
    return {"status": "open"}


@router.post("/api/admin/markets/{market_id}/publish")
def publish_market(
    market_id: int,
    body: PublishMarketRequest,
    user: Any = Depends(require_admin_roles("market_creator")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    with db.tx(con):
        lifecycle.process_due(con, settings.dispute_window_seconds)
        market = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
        if not market:
            raise HTTPException(404, "No such market")
        cur_status = str(market["status"])
        if cur_status == "open":
            return {
                "status": "open",
                "open_at": market["open_at"],
                "closes_at": market["closes_at"],
            }
        if cur_status not in ("draft", "scheduled"):
            raise HTTPException(409, f"Cannot publish market from '{cur_status}' status")

        now = time.time()
        target_closes = float(body.closes_at) if body.closes_at is not None else float(market["closes_at"])
        raw_expected_pub = market["expected_publication_at"]
        effective_expected_pub = raw_expected_pub
        if (
            body.closes_at is not None
            and raw_expected_pub is not None
            and float(raw_expected_pub) < now
            and float(raw_expected_pub) < target_closes
        ):
            effective_expected_pub = target_closes + 3600

        if body.publish_mode == "schedule":
            target_opens = (
                float(body.opens_at) if body.opens_at is not None else float(market["open_at"] or (now + 300))
            )
            if target_opens < now:
                target_opens = now + 60
            _validate_market_publish_ready(
                con,
                {**dict(market), "expected_publication_at": effective_expected_pub},
                opens_at=target_opens,
                closes_at=target_closes,
                require_future_open=True,
            )
        else:
            target_opens = float(body.opens_at) if body.opens_at is not None else now
            if target_opens > now:
                target_opens = now
            _validate_market_publish_ready(
                con,
                {**dict(market), "expected_publication_at": effective_expected_pub},
                opens_at=target_opens,
                closes_at=target_closes,
                require_future_open=False,
            )

        game = con.execute(
            "SELECT ml.market_id,g.status,g.status_text FROM market_links ml "
            "JOIN games g ON g.id=ml.entity_id WHERE ml.market_id=? AND ml.entity_type='game' LIMIT 1",
            (market_id,),
        ).fetchone()
        if body.publish_mode == "open_now" and game and (
            engine.nba_game_halted(game["status"], game["status_text"])
            or not engine.nba_game_quote_allowed(con, market_id)
        ):
            raise HTTPException(409, "This linked sports fixture is not in a safe trading window")

        con.execute(
            "UPDATE markets SET open_at=?, closes_at=?, expected_publication_at=?, "
            "latest_determination_at=MAX(COALESCE(latest_determination_at,0),?,COALESCE(?,0)), "
            "wording_reviewed=CASE WHEN ? THEN 1 ELSE wording_reviewed END WHERE id=?",
            (
                target_opens,
                target_closes,
                effective_expected_pub,
                target_closes,
                effective_expected_pub,
                1 if body.review_wording else 0,
                market_id,
            ),
        )

        next_status = "scheduled" if body.publish_mode == "schedule" else "open"
        action_name = "market-scheduled" if next_status == "scheduled" else "market-published"
        if cur_status == next_status:
            lifecycle.audit(
                con,
                market_id,
                action_name,
                cur_status,
                next_status,
                user["id"],
                {"opens_at": target_opens, "closes_at": target_closes},
            )
        else:
            lifecycle.transition(
                con,
                market_id,
                cur_status,
                next_status,
                action_name,
                user["id"],
                {"opens_at": target_opens, "closes_at": target_closes},
            )
        audit_admin(
            con,
            user["id"],
            action_name,
            "market",
            market_id,
            {"publish_mode": body.publish_mode, "opens_at": target_opens, "closes_at": target_closes},
            before={"status": cur_status},
            after={"status": next_status},
        )
        if next_status == "open" and game and settings.mode == "play":
            bot_flag = con.execute("SELECT value FROM meta WHERE key='liquidity_bot_enabled'").fetchone()
            if bot_flag and bot_flag["value"] == "1":
                try:
                    engine.refresh_liquidity(con, market_id, settings.fee_per_contract)
                except Exception:
                    pass
        return {"status": next_status, "open_at": target_opens, "closes_at": target_closes}


@router.post("/api/admin/markets/{market_id}/pause")
def pause_market(
    market_id: int,
    user: Any = Depends(require_admin_roles("market_creator")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    with db.tx(con):
        lifecycle.process_due(con, settings.dispute_window_seconds)
        market = con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()
        if not market:
            raise HTTPException(404, "No such market")
        if market["status"] != "open":
            raise HTTPException(409, "Only an open market can be paused")
        cancelled = con.execute(
            "UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
            (market_id,),
        ).rowcount
        lifecycle.transition(
            con, market_id, "open", "paused", "market-paused", user["id"], {"orders_cancelled": cancelled}
        )
        audit_admin(
            con,
            user["id"],
            "market-paused",
            "market",
            market_id,
            {"orders_cancelled": cancelled},
            before={"status": "open"},
            after={"status": "paused"},
        )
    return {"status": "paused"}


@router.post("/api/admin/markets/{market_id}/resume")
def resume_market(
    market_id: int,
    user: Any = Depends(require_admin_roles("market_creator")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    with db.tx(con):
        lifecycle.process_due(con, settings.dispute_window_seconds)
        market = con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()
        if not market:
            raise HTTPException(404, "No such market")
        if market["status"] != "paused":
            raise HTTPException(409, "Only a paused market can resume")
        game = con.execute(
            "SELECT g.id,g.status,g.status_text FROM market_links ml "
            "JOIN games g ON g.id=ml.entity_id WHERE ml.market_id=? AND ml.entity_type='game' LIMIT 1",
            (market_id,),
        ).fetchone()
        if game:
            if engine.nba_game_halted(game["status"], game["status_text"]):
                raise HTTPException(409, "The provider still marks this game postponed or cancelled")
            if not engine.nba_game_quote_allowed(con, market_id):
                raise HTTPException(409, "The game is not currently inside a safe, fresh trading window")
        lifecycle.transition(con, market_id, "paused", "open", "market-resumed", user["id"])
        if game:
            lifecycle.audit(
                con, market_id, "nba-game-reopened", "paused", "open", user["id"], {"game_id": game["id"]}
            )
            engine.refresh_liquidity(con, market_id, settings.fee_per_contract)
    return {"status": "open"}


@router.post("/api/admin/markets/{market_id}/close")
def close_market(
    market_id: int,
    user: Any = Depends(require_admin_roles("market_creator")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    with db.tx(con):
        lifecycle.process_due(con, settings.dispute_window_seconds)
        market = con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()
        if not market:
            raise HTTPException(404, "No such market")
        if market["status"] == "closed":
            return {"status": "closed"}
        if market["status"] not in ("draft", "scheduled", "open", "paused"):
            raise HTTPException(409, "Market cannot be closed from its current state")
        cancelled = con.execute(
            "UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
            (market_id,),
        ).rowcount
        lifecycle.transition(
            con,
            market_id,
            market["status"],
            "closed",
            "market-closed",
            user["id"],
            {"closed_at": time.time(), "orders_cancelled": cancelled},
        )
        audit_admin(
            con,
            user["id"],
            "market-closed",
            "market",
            market_id,
            {"orders_cancelled": cancelled},
            before={"status": market["status"]},
            after={"status": "closed"},
        )
    return {"status": "closed"}


@router.post("/api/admin/markets/{market_id}/clarifications")
def add_clarification(
    market_id: int,
    body: Clarification,
    user: Any = Depends(require_admin_roles("market_creator")),
    con: Any = Depends(get_db),
):
    with db.tx(con):
        market = con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()
        if not market:
            raise HTTPException(404, "No such market")
        if market["status"] in lifecycle.FINAL_STATES:
            raise HTTPException(409, "Settled market rules cannot be changed")
        if not all((body.text_rw.strip(), body.text_en.strip() or body.text.strip(), body.text_fr.strip())):
            raise HTTPException(400, "Complete the clarification in all three languages")
        now = time.time()
        clarification_id = con.execute(
            "INSERT INTO market_clarifications (market_id,author_id,text,text_rw,text_en,text_fr,created) "
            "VALUES (?,?,?,?,?,?,?)",
            (
                market_id,
                user["id"],
                body.text_en.strip() or body.text.strip(),
                body.text_rw.strip(),
                body.text_en.strip() or body.text.strip(),
                body.text_fr.strip(),
                now,
            ),
        ).lastrowid
        lifecycle.audit(
            con,
            market_id,
            "clarification-added",
            market["status"],
            market["status"],
            user["id"],
            {"clarification_id": clarification_id},
        )
    return {"id": clarification_id}


@router.post("/api/admin/markets/{market_id}/determine")
def propose_determination(
    market_id: int,
    body: DeterminationProposal,
    user: Any = Depends(require_admin_roles("cap:determination_propose")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    _lifecycle_tick(con, settings)
    with db.tx(con):
        return _create_determination_proposal(
            con,
            market_id,
            user["id"],
            body.outcome,
            body.observed_value,
            body.source_url,
            body.evidence_copy,
            raw_payload_id=body.raw_payload_id,
            checklist=body.checklist,
            secondary_source=body.secondary_source,
            secondary_value=body.secondary_value,
            mismatch_override_reason=body.mismatch_override_reason,
            void_scope=body.void_scope,
        )


@router.post("/api/admin/markets/{market_id}/determinations/{determination_id}/reject")
def reject_determination(
    market_id: int,
    determination_id: int,
    body: ReviewReason,
    user: Any = Depends(require_admin_roles("cap:determination_approve")),
    con: Any = Depends(get_db),
):
    with db.tx(con):
        market, _, market_ids = market_scope(con, market_id)
        determination = con.execute(
            "SELECT * FROM determinations WHERE id=? AND market_id=? AND status='proposed'",
            (determination_id, market_id),
        ).fetchone()
        if not determination:
            raise HTTPException(409, "No proposed determination to reject")
        if determination["proposer_id"] == user["id"]:
            raise HTTPException(403, "A different admin must review this determination")
        if (
            has_position(con, user["id"], market_ids)
            or has_traded(con, user["id"], market_ids)
            or has_position(con, determination["proposer_id"], market_ids)
            or has_traded(con, determination["proposer_id"], market_ids)
        ):
            raise HTTPException(403, "Neither admin may hold or have traded this market/event")
        con.execute("UPDATE determinations SET status='rejected' WHERE id=?", (determination_id,))
        lifecycle.audit(
            con,
            market_id,
            "determination-rejected",
            market["status"],
            market["status"],
            user["id"],
            {"determination_id": determination_id, "reason": body.reason.strip()},
        )
    return {"status": "rejected"}


@router.post("/api/admin/markets/{market_id}/determinations/{determination_id}/approve")
def approve_determination(
    market_id: int,
    determination_id: int,
    user: Any = Depends(require_admin_roles("cap:determination_approve")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    _lifecycle_tick(con, settings)
    with db.tx(con):
        market, event, market_ids = market_scope(con, market_id)
        determination = con.execute(
            "SELECT * FROM determinations WHERE id=? AND market_id=?",
            (determination_id, market_id),
        ).fetchone()
        if not determination or determination["status"] != "proposed":
            raise HTTPException(409, "No proposed determination to approve")
        if determination["proposer_id"] == user["id"]:
            raise HTTPException(403, "A different admin must approve this determination")
        if market["status"] != "closed":
            raise HTTPException(409, "Market must be closed before approval")
        if market["void_due"] and determination["outcome"] != "void":
            raise HTTPException(409, "This market is past its latest determination date; approve Void only")
        if (
            has_position(con, user["id"], market_ids)
            or has_traded(con, user["id"], market_ids)
            or has_position(con, determination["proposer_id"], market_ids)
            or has_traded(con, determination["proposer_id"], market_ids)
        ):
            raise HTTPException(403, "Neither admin may hold or have traded this market/event")
        if event and event["mutually_exclusive"] and determination["outcome"] == "yes":
            winner = con.execute(
                "SELECT 1 FROM markets m WHERE m.event_id=? AND m.id<>? AND ("
                "(m.status IN ('determined','disputed','settled','voided') AND m.outcome='yes') "
                "OR EXISTS (SELECT 1 FROM determinations d WHERE d.market_id=m.id AND d.status IN ('approved','disputed','settled') AND d.outcome='yes')"
                ") LIMIT 1",
                (event["id"], market_id),
            ).fetchone()
            if winner:
                raise HTTPException(409, "A sibling event outcome is already Yes")
        now = time.time()
        dispute_until = now + settings.dispute_window_seconds
        con.execute(
            "UPDATE determinations SET approver_id=?, approved_at=?, dispute_until=?, status='approved' WHERE id=?",
            (user["id"], now, dispute_until, determination_id),
        )
        lifecycle.transition(
            con,
            market_id,
            "closed",
            "determined",
            "determination-approved",
            user["id"],
            {"determination_id": determination_id, "dispute_until": dispute_until},
        )
        increment_manual_confirmation(con, market)
    return {"status": "determined", "dispute_until": dispute_until}


@router.post("/api/admin/determinations/approve-bulk")
def approve_determinations_bulk(
    body: BulkDeterminationApproval,
    user: Any = Depends(require_admin_roles("cap:determination_approve")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    _lifecycle_tick(con, settings)
    seen = set()
    approved = []
    with db.tx(con):
        for item in body.items:
            market_id = item.market_id
            determination_id = item.determination_id
            if market_id in seen:
                raise HTTPException(422, "A market can appear only once in a bulk approval")
            seen.add(market_id)
            market, event, market_ids = market_scope(con, market_id)
            determination = con.execute(
                "SELECT * FROM determinations WHERE id=? AND market_id=?",
                (determination_id, market_id),
            ).fetchone()
            if not determination or determination["status"] != "proposed":
                raise HTTPException(409, "Every item must have a proposed determination")
            if determination["proposer_id"] == user["id"]:
                raise HTTPException(403, "A different admin must approve each determination")
            if market["status"] != "closed":
                raise HTTPException(409, "Every market must be closed before approval")
            if market["void_due"] and determination["outcome"] != "void":
                raise HTTPException(409, "Past-deadline markets can only be approved as Void")
            if (
                has_position(con, user["id"], market_ids)
                or has_traded(con, user["id"], market_ids)
                or has_position(con, determination["proposer_id"], market_ids)
                or has_traded(con, determination["proposer_id"], market_ids)
            ):
                raise HTTPException(403, "Neither admin may hold or have traded any market in the batch")
            if event and event["mutually_exclusive"] and determination["outcome"] == "yes":
                winner = con.execute(
                    "SELECT 1 FROM markets m WHERE m.event_id=? AND m.id<>? AND ("
                    "(m.status IN ('determined','disputed','settled','voided') AND m.outcome='yes') "
                    "OR EXISTS (SELECT 1 FROM determinations d WHERE d.market_id=m.id AND d.status IN ('approved','disputed','settled') AND d.outcome='yes')"
                    ") LIMIT 1",
                    (event["id"], market_id),
                ).fetchone()
                if winner:
                    raise HTTPException(409, "A sibling event outcome is already Yes")
            now = time.time()
            dispute_until = now + settings.dispute_window_seconds
            con.execute(
                "UPDATE determinations SET approver_id=?,approved_at=?,dispute_until=?,status='approved' WHERE id=?",
                (user["id"], now, dispute_until, determination_id),
            )
            lifecycle.transition(
                con,
                market_id,
                "closed",
                "determined",
                "determination-approved",
                user["id"],
                {"determination_id": determination_id, "dispute_until": dispute_until, "bulk": True},
            )
            increment_manual_confirmation(con, market)
            approved.append(
                {
                    "market_id": market_id,
                    "determination_id": determination_id,
                    "dispute_until": dispute_until,
                }
            )
    return {"approved": approved}


@router.post("/api/admin/markets/{market_id}/disputes/{dispute_id}")
def decide_dispute(
    market_id: int,
    dispute_id: int,
    body: DisputeDecision,
    user: Any = Depends(require_admin_roles("cap:dispute_resolve")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    if body.action not in ("dismiss", "uphold"):
        raise HTTPException(400, "Action must be dismiss or uphold")
    _lifecycle_tick(con, settings)
    with db.tx(con):
        dispute = con.execute(
            "SELECT * FROM disputes WHERE id=? AND market_id=? AND status='open'",
            (dispute_id, market_id),
        ).fetchone()
        market = con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()
        if not dispute or not market or market["status"] != "disputed":
            raise HTTPException(409, "No open dispute for this market")
        determination = con.execute(
            "SELECT * FROM determinations WHERE id=?", (dispute["determination_id"],)
        ).fetchone()
        now = time.time()
        if body.action == "uphold":
            con.execute(
                "UPDATE disputes SET status='upheld', resolved_by=?, resolved_at=? "
                "WHERE determination_id=? AND status='open'",
                (user["id"], now, determination["id"]),
            )
            con.execute(
                "UPDATE determinations SET status='rejected' WHERE id=?", (determination["id"],)
            )
            lifecycle.transition(
                con,
                market_id,
                "disputed",
                "closed",
                "dispute-upheld",
                user["id"],
                {"reason": body.reason.strip(), "determination_id": determination["id"]},
            )
        else:
            con.execute(
                "UPDATE disputes SET status='dismissed', resolved_by=?, resolved_at=? WHERE id=?",
                (user["id"], now, dispute_id),
            )
            remaining = con.execute(
                "SELECT 1 FROM disputes WHERE determination_id=? AND status='open' LIMIT 1",
                (determination["id"],),
            ).fetchone()
            if not remaining:
                con.execute(
                    "UPDATE determinations SET status='approved' WHERE id=?", (determination["id"],)
                )
                lifecycle.transition(
                    con,
                    market_id,
                    "disputed",
                    "determined",
                    "dispute-dismissed",
                    user["id"],
                    {"reason": body.reason.strip(), "dispute_until": determination["dispute_until"]},
                )
            else:
                lifecycle.audit(
                    con,
                    market_id,
                    "dispute-dismissed",
                    "disputed",
                    "disputed",
                    user["id"],
                    {"reason": body.reason.strip(), "dispute_id": dispute_id},
                )
    return {"status": "resolved"}


@router.post("/api/admin/markets/{market_id}/adjustments")
def propose_adjustment(
    market_id: int,
    body: Adjustment,
    user: Any = Depends(require_admin_roles("cap:adjustment_propose")),
    con: Any = Depends(get_db),
):
    if body.amount == 0:
        raise HTTPException(400, "Adjustment amount cannot be zero")
    with db.tx(con):
        market = con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()
        if not market or market["status"] not in lifecycle.FINAL_STATES:
            raise HTTPException(409, "Adjustments are only available after settlement")
        if not con.execute("SELECT 1 FROM users WHERE id=?", (body.user_id,)).fetchone():
            raise HTTPException(404, "No such user")
        adjustment_id = con.execute(
            "INSERT INTO settlement_adjustments (market_id,user_id,amount,reason,proposer_id,created) "
            "VALUES (?,?,?,?,?,?)",
            (market_id, body.user_id, body.amount, body.reason.strip(), user["id"], time.time()),
        ).lastrowid
        lifecycle.audit(
            con,
            market_id,
            "ledger-adjustment-proposed",
            market["status"],
            market["status"],
            user["id"],
            {
                "adjustment_id": adjustment_id,
                "user_id": body.user_id,
                "amount": body.amount,
                "reason": body.reason.strip(),
            },
        )
        audit_admin(
            con,
            user["id"],
            "ledger-adjustment-proposed",
            "settlement_adjustment",
            adjustment_id,
            {
                "market_id": market_id,
                "user_id": body.user_id,
                "amount": body.amount,
                "reason": body.reason.strip(),
            },
            reason=body.reason.strip(),
            after={"status": "proposed"},
        )
    return {"id": adjustment_id, "status": "proposed"}


@router.post("/api/admin/markets/{market_id}/adjustments/{adjustment_id}/approve")
def approve_adjustment(
    market_id: int,
    adjustment_id: int,
    user: Any = Depends(require_admin_roles("cap:adjustment_approve")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
    container: AppContainer = Depends(get_container),
):
    container.require_step_up(user)
    with db.tx(con):
        adjustment = con.execute(
            "SELECT * FROM settlement_adjustments WHERE id=? AND market_id=? AND status='proposed'",
            (adjustment_id, market_id),
        ).fetchone()
        if not adjustment:
            raise HTTPException(409, "No proposed adjustment to approve")
        if adjustment["proposer_id"] == user["id"]:
            raise HTTPException(403, "A different admin must approve the adjustment")
        fresh = con.execute("SELECT balance FROM users WHERE id=?", (adjustment["user_id"],)).fetchone()
        if adjustment["amount"] < 0 and (
            fresh["balance"] + adjustment["amount"]
            < engine.reserved(con, adjustment["user_id"], settings.fee_per_contract)
        ):
            raise HTTPException(400, "Adjustment would make funds backing open orders unavailable")
        ref = f"adjustment:{adjustment_id}"
        db.post(con, adjustment["amount"], "settlement-adjustment", user_id=adjustment["user_id"], ref=ref)
        db.post(con, -adjustment["amount"], "settlement-adjustment", account="external", ref=ref)
        now = time.time()
        con.execute(
            "UPDATE settlement_adjustments SET status='approved', approver_id=?, approved_at=? WHERE id=?",
            (user["id"], now, adjustment_id),
        )
        market = con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()
        lifecycle.audit(
            con,
            market_id,
            "ledger-adjustment-approved",
            market["status"],
            market["status"],
            user["id"],
            {"adjustment_id": adjustment_id, "amount": adjustment["amount"]},
        )
        audit_admin(
            con,
            user["id"],
            "ledger-adjustment-approved",
            "settlement_adjustment",
            adjustment_id,
            {
                "market_id": market_id,
                "user_id": adjustment["user_id"],
                "amount": adjustment["amount"],
                "ref": ref,
            },
            reason=adjustment["reason"],
            before={"status": "proposed"},
            after={"status": "approved"},
        )
    return {"status": "approved"}


@router.get("/api/admin/nba/markets")
def admin_nba_markets(
    user: Any = Depends(require_admin_roles("owner", "market_creator", "resolver", "read_only")),
    con: Any = Depends(get_db),
):
    rows = con.execute(
        "SELECT g.*,m.id AS market_id,m.status AS market_status,m.title AS market_title,"
        "m.void_due,mm.fair_price "
        "FROM games g LEFT JOIN market_links ml ON ml.entity_type='game' "
        "AND ml.entity_id=g.id LEFT JOIN markets m ON m.id=ml.market_id "
        "LEFT JOIN market_makers mm ON mm.market_id=m.id "
        "WHERE g.sport='basketball' AND g.league='national-basketball-association' "
        "ORDER BY g.start_time,g.id"
    ).fetchall()
    games = []
    for row in rows:
        home, away = game_team_names(row)
        start = _game_timestamp(row["start_time"])
        determination = (
            con.execute(
                "SELECT id,outcome,status,provider_mismatch FROM determinations WHERE market_id=? ORDER BY id DESC LIMIT 1",
                (row["market_id"],),
            ).fetchone()
            if row["market_id"]
            else None
        )
        if not home or not away:
            reason = "Team names are not available from SportScore."
        elif start is None:
            reason = "Scheduled date and time are not available."
        elif row["status"] in ("finished", "final"):
            reason = (
                "Result ready to check." if row["market_status"] == "closed" else "The game has finished."
            )
        elif (
            row["status"] == "live"
            and row["market_id"]
            and not engine.nba_game_quote_allowed(con, row["market_id"])
        ):
            reason = "Live trading is blocked: the data is stale, overtime has started, or the Q4 clock is unavailable/under two minutes."
        elif row["market_status"] in ("open", "paused"):
            reason = "Published; the fair price can be changed."
        elif row["market_status"] == "draft":
            reason = "Draft is ready to publish."
        else:
            reason = "No market draft could be created."
        if engine.nba_game_halted(row["status"], row["status_text"]):
            reason = "Trading halted for a postponed or cancelled game; an exchange operator must reopen it."
        rules_locked = False
        if row["market_id"]:
            has_activity = con.execute(
                "SELECT 1 FROM trades WHERE market_id=? "
                "UNION ALL SELECT 1 FROM positions WHERE market_id=? AND (yes>0 OR no>0) "
                "UNION ALL SELECT 1 FROM orders WHERE market_id=? AND status='open' "
                "AND remaining>0 LIMIT 1",
                (row["market_id"], row["market_id"], row["market_id"]),
            ).fetchone()
            if has_activity:
                expected_copy = market_copy.nba_market_copy(home, away)
                current_market = con.execute(
                    "SELECT title,rules FROM markets WHERE id=?", (row["market_id"],)
                ).fetchone()
                rules_locked = bool(
                    current_market
                    and (
                        current_market["title"] != expected_copy["title_en"]
                        or current_market["rules"] != expected_copy["rules_en"]
                    )
                )
        if rules_locked:
            reason = "Rules are locked after trading; review the original terms before changing anything."
        if row["void_due"]:
            reason = "The 48-hour determination deadline passed; only a Void proposal is allowed."
        result_status = None
        if row["market_status"] in ("settled", "voided"):
            result_status = row["market_status"]
        elif row["market_status"] in ("determined", "disputed"):
            result_status = "awaiting-result"
        elif row["status"] in ("finished", "final") and row["market_status"] == "closed":
            result_status = "result-ready"
        games.append(
            {
                "game_id": row["id"],
                "provider_ref": row["provider_ref"],
                "home_team_name": home,
                "away_team_name": away,
                "home_score": row["home_score"],
                "away_score": row["away_score"],
                "status": row["status"],
                "status_text": row["status_text"],
                "live_minute": row["live_minute"],
                "start_time": row["start_time"],
                "last_updated": row["last_updated"],
                "market_id": row["market_id"],
                "market_status": row["market_status"],
                "market_title": row["market_title"],
                "fair_price": row["fair_price"],
                "publish_reason": reason,
                "result_status": result_status,
                "result_mismatch": bool(determination and determination["provider_mismatch"]),
                "rules_locked_for_review": rules_locked,
                "void_due": bool(row["void_due"]),
            }
        )
    return games


@router.post("/api/admin/nba/markets/publish")
def publish_nba_markets(
    body: BulkGamePublish,
    user: Any = Depends(require_admin_roles("owner", "market_creator")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    if settings.mode == "real":
        raise HTTPException(403, "The NBA liquidity maker is disabled in real-money mode")
    yes_bid = body.fair_price - body.spread // 2
    no_bid = 100 - body.fair_price - (body.spread - body.spread // 2)
    if yes_bid < 1 or no_bid < 1 or yes_bid + no_bid >= 100:
        raise HTTPException(400, "Prices must leave a positive spread")
    if len(set(body.game_ids)) != len(body.game_ids):
        raise HTTPException(422, "A game can appear only once in a publish batch")
    published = []
    updated = []
    with db.tx(con):
        for game_id in body.game_ids:
            game = con.execute(
                "SELECT * FROM games WHERE id=? AND sport='basketball' "
                "AND league='national-basketball-association'",
                (game_id,),
            ).fetchone()
            if not game or game["status"] not in ("upcoming", "scheduled", "live"):
                raise HTTPException(409, "Every selected game must be upcoming or live")
            if engine.nba_game_halted(game["status"], game["status_text"]):
                raise HTTPException(409, "A postponed or cancelled game cannot be published")
            market_id = ensure_game_market_draft(con, game_id, settings)
            market = (
                con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
                if market_id
                else None
            )
            if not market or market["status"] not in ("draft", "open", "paused"):
                raise HTTPException(409, "Every selected game needs a draft or an editable published market")
            start = _game_timestamp(game["start_time"])
            if (
                market["status"] == "draft"
                and game["status"] != "live"
                and (start is None or start <= time.time())
            ):
                raise HTTPException(409, "The game's scheduled start has passed; wait for live confirmation")
            if game["status"] == "live" and not engine.nba_game_quote_allowed(con, market_id):
                raise HTTPException(
                    409,
                    "Live data is stale, overtime has started, or the Q4 clock is unavailable/under two minutes",
                )
            previous = con.execute(
                "SELECT fair_price FROM market_makers WHERE market_id=?", (market_id,)
            ).fetchone()
            configure_nba_market_maker(
                con,
                market_id,
                body.fair_price,
                spread=body.spread if market["status"] == "draft" else None,
                size=body.size if market["status"] == "draft" else None,
                inventory_cap=(body.inventory_cap if market["status"] == "draft" else None),
                max_loss=body.max_loss if market["status"] == "draft" else None,
            )
            if market["status"] == "draft":
                con.execute(
                    "UPDATE markets SET status='open', "
                    "open_at=CASE WHEN open_at IS NULL OR open_at<=0 THEN ? ELSE open_at END "
                    "WHERE id=? AND status='draft'",
                    (time.time(), market_id),
                )
                lifecycle.audit(
                    con,
                    market_id,
                    "nba-game-market-published",
                    "draft",
                    "open",
                    user["id"],
                    {"game_id": game_id, "fair_price": body.fair_price},
                )
                published.append({"game_id": game_id, "market_id": market_id})
            else:
                lifecycle.audit(
                    con,
                    market_id,
                    "nba-game-market-price-updated",
                    market["status"],
                    market["status"],
                    user["id"],
                    {
                        "game_id": game_id,
                        "previous_fair_price": previous["fair_price"] if previous else None,
                        "fair_price": body.fair_price,
                    },
                )
                updated.append({"game_id": game_id, "market_id": market_id})
        enabled = con.execute("SELECT value FROM meta WHERE key='liquidity_bot_enabled'").fetchone()
        if enabled and enabled["value"] == "1":
            for item in published + updated:
                engine.refresh_liquidity(con, item["market_id"], settings.fee_per_contract)
    return {"published": published, "updated": updated}


@router.post("/api/admin/nba/live-risk")
def set_nba_live_position_limit(
    body: LivePositionCap,
    user: Any = Depends(require_admin_roles("cap:risk_write")),
    con: Any = Depends(get_db),
):
    with db.tx(con):
        con.execute(
            "INSERT INTO meta (key,value) VALUES ('nba_live_position_limit',?) "
            "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
            (str(body.position_limit),),
        )
        audit_admin(
            con,
            user["id"],
            "nba-live-position-limit-set",
            "settings",
            None,
            {"position_limit": body.position_limit},
        )
    return {"position_limit": body.position_limit}


@router.get("/api/admin/liquidity")
def liquidity_status(
    user: Any = Depends(require_admin_roles("cap:liquidity_write")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    bot = con.execute("SELECT id, balance FROM users WHERE is_bot=1 LIMIT 1").fetchone()
    enabled = con.execute("SELECT value FROM meta WHERE key='liquidity_bot_enabled'").fetchone()[0]
    configs = con.execute(
        "SELECT mm.*, m.title FROM market_makers mm JOIN markets m ON m.id=mm.market_id "
        "ORDER BY mm.market_id"
    ).fetchall()
    markets = []
    for row in configs:
        item = dict(row)
        item["loss_used"] = engine.worst_case_loss(con, row["user_id"], row["market_id"])
        reserved_risk = engine.liquidity_risk_reserved(
            con, row["user_id"], row["market_id"], settings.fee_per_contract
        )
        item["remaining_headroom"] = max(0, row["max_loss"] - item["loss_used"] - reserved_risk)
        markets.append(item)
    return {"enabled": enabled == "1", "balance": bot["balance"] if bot else 0, "markets": markets}


@router.post("/api/admin/liquidity/markets")
def configure_liquidity(
    body: LiquidityMarket,
    user: Any = Depends(require_admin_roles("cap:liquidity_write")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    if settings.mode == "real":
        raise HTTPException(403, "The liquidity bot is disabled in real-money mode")
    yes_bid = body.fair_price - body.spread // 2
    no_bid = 100 - body.fair_price - (body.spread - body.spread // 2)
    if not 1 <= yes_bid <= 99 or not 1 <= no_bid <= 99 or yes_bid + no_bid >= 100:
        raise HTTPException(400, "Prices must leave a positive spread")
    with db.tx(con):
        market = con.execute("SELECT status FROM markets WHERE id=?", (body.market_id,)).fetchone()
        if not market or market["status"] != "open":
            raise HTTPException(400, "Choose an open market")
        maker_id = ensure_maker_user(con)
        con.execute(
            "INSERT INTO market_makers (market_id, user_id, fair_price, spread, size, inventory_cap, max_loss) "
            "VALUES (?,?,?,?,?,?,?) ON CONFLICT(market_id) DO UPDATE SET "
            "user_id=excluded.user_id, fair_price=excluded.fair_price, spread=excluded.spread, "
            "size=excluded.size, inventory_cap=excluded.inventory_cap, max_loss=excluded.max_loss",
            (
                body.market_id,
                maker_id,
                body.fair_price,
                body.spread,
                body.size,
                body.inventory_cap,
                body.max_loss,
            ),
        )
        required = con.execute(
            "SELECT COALESCE(SUM(max_loss + inventory_cap * 100),0) FROM market_makers"
        ).fetchone()[0]
        balance = con.execute("SELECT balance FROM users WHERE id=?", (maker_id,)).fetchone()[0]
        if balance < required:
            db.post(
                con, required - balance, "liquidity-funding", user_id=maker_id, ref="play-mode-maker-bankroll"
            )
            db.post(
                con, -(required - balance), "liquidity-funding", account="external", ref="play-mode-maker-bankroll"
            )
        if con.execute("SELECT value FROM meta WHERE key='liquidity_bot_enabled'").fetchone()[0] == "1":
            engine.refresh_liquidity(con, body.market_id, settings.fee_per_contract)
    return {"ok": True}


@router.post("/api/admin/liquidity/enabled")
def set_liquidity_enabled(
    body: LiquiditySwitch,
    user: Any = Depends(require_admin_roles("cap:liquidity_write")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    return _set_liquidity_enabled(con, settings, body.enabled)


@router.post("/api/admin/liquidity/kill")
def liquidity_kill(
    body: LiquiditySwitch,
    user: Any = Depends(require_admin_roles("cap:liquidity_write")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    return _set_liquidity_enabled(con, settings, body.enabled)


@router.get("/api/admin/metrics")
def admin_metrics(
    user: Any = Depends(require_admin_roles("owner", "read_only")),
    con: Any = Depends(get_db),
    settings: Settings = Depends(get_settings),
):
    now = time.time()
    since_24h = now - 86400
    health_info = db.health(con)
    return {
        "health": health_info,
        "users_total": con.execute("SELECT COUNT(*) FROM users WHERE is_bot=0").fetchone()[0],
        "active_sessions": con.execute(
            "SELECT COUNT(*) FROM sessions WHERE expires>?", (now,)
        ).fetchone()[0],
        "open_markets": con.execute(
            "SELECT COUNT(*) FROM markets WHERE status='open'"
        ).fetchone()[0],
        "open_orders": con.execute(
            "SELECT COUNT(*) FROM orders WHERE status='open'"
        ).fetchone()[0],
        "trades_24h": con.execute(
            "SELECT COUNT(*) FROM trades WHERE created>=?", (since_24h,)
        ).fetchone()[0],
        "pending_payments": con.execute(
            "SELECT COUNT(*) FROM payments WHERE status='pending'"
        ).fetchone()[0],
        "open_disputes": con.execute(
            "SELECT COUNT(*) FROM disputes WHERE status='open'"
        ).fetchone()[0],
        "frozen_disputes": con.execute(
            "SELECT COUNT(*) FROM determinations d JOIN markets m ON m.id=d.market_id "
            "WHERE m.status='disputed' AND d.status='disputed' AND d.dispute_until<=?",
            (now,),
        ).fetchone()[0],
        "overdue_publications": con.execute(
            "SELECT COUNT(*) FROM markets "
            "WHERE expected_publication_at IS NOT NULL AND expected_publication_at<? "
            "AND status NOT IN ('settled','voided','draft')",
            (now,),
        ).fetchone()[0],
        "data_sources_healthy": con.execute(
            "SELECT COUNT(*) FROM data_sources WHERE health='healthy'"
        ).fetchone()[0],
        "data_sources_error": con.execute(
            "SELECT COUNT(*) FROM data_sources WHERE health='error'"
        ).fetchone()[0],
        "open_suggestions": con.execute(
            "SELECT COUNT(*) FROM suggestions WHERE status IN ('submitted','under_review','needs_clarification')"
        ).fetchone()[0],
        "automation_gates": [
            dict(r)
            for r in con.execute(
                "SELECT source_key,auto_propose_enabled,manual_confirmations_count,"
                "required_confirmations,always_manual,consecutive_errors "
                "FROM source_automation_gates ORDER BY source_key"
            ).fetchall()
        ],
        "feature_flags": {
            "bnr_fx": bool(settings.feature_bnr_fx),
            "bnr_cbr": bool(settings.feature_bnr_cbr),
            "api_football": bool(settings.feature_api_football),
        },
    }
