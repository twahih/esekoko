"""HTTP API and React web app."""
import asyncio
import base64
import binascii
import csv
import datetime as dt
import hashlib
import hmac
import ipaddress
import json
import logging
import os
import re
import secrets
import time
import uuid
from io import StringIO
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import branding, cache as cache_mod, connectors, control_centre, db, discovery_public, engine, evidence, lifecycle, liquidity as liquidity_profiles, market_copy, market_events, payments, pg, push, rbac, seed, sms, social, sources, worker
from .sources import (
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
    templates,
    worldbank,
    x_api,
    youtube_api,
)
from .config import Settings
from .logging import configure_logging

_ROOT_DIR = Path(__file__).resolve().parent.parent
FRONTEND_DIST = (
    _ROOT_DIR / "frontend" / "dist"
    if (_ROOT_DIR / "frontend" / "dist" / "index.html").is_file()
    or not (_ROOT_DIR / "dist").exists()
    else _ROOT_DIR / "dist"
)
log = logging.getLogger("isoko")


class Register(BaseModel):
    phone: str
    name: str = Field(min_length=2, max_length=60)
    password: str = Field(min_length=8, max_length=100)
    adult: bool


class Login(BaseModel):
    phone: str
    password: str = Field(max_length=100)


class PhoneVerification(BaseModel):
    code: str = Field(min_length=6, max_length=6)


class PasswordResetRequest(BaseModel):
    phone: str


class PasswordResetConfirm(BaseModel):
    token: str = Field(min_length=20, max_length=200)
    password: str = Field(min_length=8, max_length=100)


class AdminLogin(BaseModel):
    phone: str
    password: str = Field(max_length=100)
    totp_code: str | None = Field(default=None, max_length=6)


class TotpEnable(BaseModel):
    code: str = Field(min_length=6, max_length=6)
    replace: bool = False


class TotpStepUp(BaseModel):
    code: str = Field(min_length=6, max_length=6)


class RoleAssignment(BaseModel):
    role: str
    reason: str = Field(min_length=5, max_length=1000)


class UserLimit(BaseModel):
    deposit_limit: int = Field(ge=100, le=100_000_000)
    reason: str = Field(min_length=5, max_length=1000)


class SuspendUser(BaseModel):
    days: int = Field(ge=0, le=3650)
    reason: str = Field(min_length=5, max_length=1000)


class RiskLimit(BaseModel):
    user_id: int
    market_id: int
    position_limit: int = Field(ge=1, le=100_000)
    reason: str = Field(min_length=5, max_length=1000)


class EmergencyStop(BaseModel):
    enabled: bool
    reason: str = Field(min_length=5, max_length=1000)


class LogoSetting(BaseModel):
    enabled: bool


class ConnectorSave(BaseModel):
    type: str
    name: str = Field(min_length=2, max_length=100)
    enabled: bool = False
    config: dict


class ConnectorUpdate(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    enabled: bool
    config: dict


class DataSourceSave(BaseModel):
    source_key: str
    name: str = Field(min_length=2, max_length=100)
    enabled: bool = False
    config: dict
    request_limit: int = Field(default=3000, ge=1)


class WebhookSave(BaseModel):
    url: str
    secret: str = Field(min_length=16, max_length=1000)
    event_types: list[str]


class ApiKeyCreate(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    scopes: list[str] = ["markets:read"]
    rate_limit: int = Field(default=60, ge=1, le=10_000)


class Kyc(BaseModel):
    national_id: str
    birth_date: dt.date


class KycDecision(BaseModel):
    reason: str = Field(default="", max_length=280)


class Order(BaseModel):
    market_id: int
    side: str
    price: int
    qty: int
    tif: str = "gtc"
    time_in_force: str | None = None
    post_only: bool = False
    contract_type: str = "moneyline"
    legs: list[dict] | None = None


class Quote(BaseModel):
    market_id: int
    side: str
    amount: int = Field(ge=100, le=5_000_000)
    max_price: int = Field(ge=1, le=99)
    tif: str = "ioc"
    time_in_force: str | None = None
    post_only: bool = False
    contract_type: str = "moneyline"
    legs: list[dict] | None = None


class QuickBet(Quote):
    pass


class Cashout(BaseModel):
    market_id: int
    side: str
    qty: int = Field(ge=1, le=engine.MAX_QTY)


class ComboLeg(BaseModel):
    market_id: int
    side: str
    price: int = Field(ge=1, le=99)
    qty: int = Field(ge=1, le=engine.MAX_QTY)
    tif: str = "gtc"
    time_in_force: str | None = None
    post_only: bool = False
    contract_type: str = "moneyline"


class ComboRequest(BaseModel):
    legs: list[ComboLeg] = Field(min_length=2, max_length=8)


class Amount(BaseModel):
    amount: int = Field(ge=100, le=5_000_000)
    method: str = "momo"
    rail: str | None = None
    account_hint: str = Field(default="", max_length=120)


class Exclude(BaseModel):
    days: int = Field(ge=1, le=3650)


class SuggestionCreate(BaseModel):
    question: str = Field(min_length=8, max_length=200)
    description: str = Field(min_length=10, max_length=2000)
    category: str = Field(min_length=2, max_length=60)
    determination_criteria: str = Field(min_length=10, max_length=2000)
    resolution_source: str = Field(min_length=3, max_length=500)
    target_close_at: float = Field(gt=0)


class SuggestionUpdate(BaseModel):
    status: str | None = None
    admin_note: str | None = Field(default=None, max_length=1000)
    clarification_response: str | None = Field(default=None, max_length=2000)
    note_visibility: str = "internal"
    published_market_id: int | None = None


class PriceAlertCreate(BaseModel):
    market_id: int
    side: str
    direction: str
    target_probability: int = Field(ge=1, le=99)
    push_enabled: bool = False


class PushSubscriptionKeys(BaseModel):
    p256dh: str = Field(min_length=8, max_length=512)
    auth: str = Field(min_length=8, max_length=256)


class PushSubscriptionInput(BaseModel):
    endpoint: str = Field(min_length=16, max_length=2048)
    keys: PushSubscriptionKeys
    expiration_time: float | None = None
    locale: str = "en"


class PushUnsubscribe(BaseModel):
    endpoint: str = Field(min_length=16, max_length=2048)


class PriceAlertUpdate(BaseModel):
    status: str | None = None
    direction: str | None = None
    target_probability: int | None = Field(default=None, ge=1, le=99)


class NewMarket(BaseModel):
    category: str
    title: str = Field(min_length=10, max_length=160)
    rules: str = Field(min_length=20, max_length=2000)
    title_rw: str = Field(default="", max_length=160)
    title_en: str = Field(default="", max_length=160)
    title_fr: str = Field(default="", max_length=160)
    rules_rw: str = Field(default="", max_length=2000)
    rules_en: str = Field(default="", max_length=2000)
    rules_fr: str = Field(default="", max_length=2000)
    source: str = Field(min_length=3, max_length=200)
    closes_at: float
    event_id: int | None = None
    opens_at: float = 0
    expected_publication_at: float | None = None
    latest_determination_at: float | None = None
    delay_policy: str = Field(default="Follow the published market rules.", max_length=1000)
    revision_policy: str = Field(
        default="Use the first official publication unless the rules say otherwise.", max_length=1000)
    cancellation_policy: str = Field(
        default="Void if cancelled unless the rules define another outcome.", max_length=1000)
    real_money_eligible: bool = False


class CloneMarket(BaseModel):
    opens_at: float
    closes_at: float


class MarketImport(BaseModel):
    csv_text: str = Field(min_length=20, max_length=1_000_000)


class ScheduleMarket(BaseModel):
    opens_at: float
    closes_at: float


class MarketWording(BaseModel):
    yes_label_en: str = Field(min_length=1, max_length=120)
    yes_label_fr: str = Field(min_length=1, max_length=120)
    yes_label_rw: str = Field(min_length=1, max_length=120)
    no_label_en: str = Field(min_length=1, max_length=120)
    no_label_fr: str = Field(min_length=1, max_length=120)
    no_label_rw: str = Field(min_length=1, max_length=120)
    yes_condition_en: str = Field(min_length=1, max_length=240)
    yes_condition_fr: str = Field(min_length=1, max_length=240)
    yes_condition_rw: str = Field(min_length=1, max_length=240)
    no_condition_en: str = Field(min_length=1, max_length=240)
    no_condition_fr: str = Field(min_length=1, max_length=240)
    no_condition_rw: str = Field(min_length=1, max_length=240)


WORDING_FIELDS = (
    "yes_label_en", "yes_label_fr", "yes_label_rw",
    "no_label_en", "no_label_fr", "no_label_rw",
    "yes_condition_en", "yes_condition_fr", "yes_condition_rw",
    "no_condition_en", "no_condition_fr", "no_condition_rw",
)


def _market_wording_meta(m):
    keys = set(m.keys())
    def val(k):
        raw = m[k] if k in keys else None
        return raw.strip() if isinstance(raw, str) else ""
    missing = [k for k in WORDING_FIELDS if not val(k)]
    reviewed = bool(m["wording_reviewed"]) if "wording_reviewed" in keys and m["wording_reviewed"] else False
    return {
        "yes_label": {loc: val(f"yes_label_{loc}") for loc in ("en", "fr", "rw")},
        "no_label": {loc: val(f"no_label_{loc}") for loc in ("en", "fr", "rw")},
        "yes_condition": {loc: val(f"yes_condition_{loc}") for loc in ("en", "fr", "rw")},
        "no_condition": {loc: val(f"no_condition_{loc}") for loc in ("en", "fr", "rw")},
        "wording_missing": missing,
        "wording_complete": len(missing) == 0,
        "wording_reviewed": reviewed,
    }


class DeterminationProposal(BaseModel):
    outcome: str
    observed_value: str = Field(min_length=1, max_length=1000)
    source_url: str = Field(min_length=8, max_length=2000)
    evidence_copy: str = Field(min_length=10, max_length=20_000)
    raw_payload_id: int | None = None
    checklist: dict[str, bool] | None = None
    secondary_source: str | None = Field(default=None, max_length=200)
    secondary_value: str | None = Field(default=None, max_length=500)
    mismatch_override_reason: str | None = Field(default=None, max_length=1000)
    void_scope: str = Field(default="market", max_length=16)


class EvidenceCaptureRequest(BaseModel):
    url: str | None = Field(default=None, max_length=2000)
    content_base64: str | None = Field(default=None, max_length=15_000_000)
    content_type: str | None = Field(default=None, max_length=120)
    source_url: str | None = Field(default=None, max_length=2000)


class ObservationPromoteRequest(BaseModel):
    market_id: int
    evidence_copy: str | None = Field(default=None, max_length=20_000)
    checklist: dict[str, bool] | None = None


class ManualObservationCreate(BaseModel):
    source: str = Field(default="nisr_cpi", min_length=2, max_length=80)
    series_code: str = Field(min_length=2, max_length=120)
    period: str = Field(min_length=4, max_length=40)
    value: float
    unit: str = Field(default="pct_yoy", max_length=40)
    source_url: str = Field(min_length=8, max_length=2000)
    raw_payload_id: int
    mom_value: float | None = None


class NisrCpiRunRequest(BaseModel):
    period: str = Field(min_length=7, max_length=10)
    url: str | None = Field(default=None, max_length=2000)
    html_base64: str | None = Field(default=None, max_length=15_000_000)
    pdf_base64: str | None = Field(default=None, max_length=15_000_000)
    fetch_remote: bool = False
    auto_propose: bool = False
    market_ids: list[int] | None = None
    checklist: dict[str, bool] | None = None
    dry_run: bool = False


class RplRunRequest(BaseModel):
    target: str = Field(default="fixtures", pattern="^(fixtures|standings)$")
    url: str | None = Field(default=None, max_length=2000)
    html_text: str | None = Field(default=None, max_length=10_000_000)
    standings_html_text: str | None = Field(default=None, max_length=10_000_000)
    fetch_remote: bool = False
    sync_kickoffs: bool = True
    dry_run: bool = False


class BnrFxRunRequest(BaseModel):
    period: str | None = Field(default=None, max_length=20)
    url: str | None = Field(default=None, max_length=2000)
    raw_text: str | None = Field(default=None, max_length=5_000_000)
    currency: str = Field(default="USD", max_length=8)
    fetch_remote: bool = False
    dry_run: bool = False


class BnrCbrRunRequest(BaseModel):
    period: str = Field(min_length=4, max_length=20)
    url: str | None = Field(default=None, max_length=2000)
    html_text: str = Field(min_length=10, max_length=5_000_000)
    anchor_pct: str = Field(default="9.50", max_length=12)
    dry_run: bool = False


class OpenMeteoRunRequest(BaseModel):
    period: str | None = Field(default=None, max_length=40)
    url: str | None = Field(default=None, max_length=2000)
    raw_text: str | None = Field(default=None, max_length=5_000_000)
    fetch_remote: bool = False
    dry_run: bool = False


class RseRunRequest(BaseModel):
    period: str | None = Field(default=None, max_length=20)
    url: str | None = Field(default=None, max_length=2000)
    html_text: str | None = Field(default=None, max_length=10_000_000)
    fetch_remote: bool = False
    dry_run: bool = False


class WorldBankRunRequest(BaseModel):
    url: str | None = Field(default=None, max_length=2000)
    raw_text: str | None = Field(default=None, max_length=5_000_000)
    fetch_remote: bool = False
    dry_run: bool = False


class CultureRunRequest(BaseModel):
    series_code: str = Field(default="GLOBAL.CULTURE.MUSIC_VIEWS", max_length=60)
    period: str | None = Field(default=None, max_length=40)
    url: str | None = Field(default=None, max_length=2000)
    raw_text: str | None = Field(default=None, max_length=5_000_000)
    fetch_remote: bool = False
    use_test_snapshot: bool = False
    test_value: float | str | None = None
    subject: str | None = Field(default=None, max_length=200)
    dry_run: bool = False


class AutomationGateToggle(BaseModel):
    enabled: bool


class MpcHaltRequest(BaseModel):
    market_id: int | None = None
    reason: str = Field(default="Scheduled pre-MPC communiqué trading halt (08:00 CAT)", min_length=5, max_length=500)


class ConnectorProposalPromoteRequest(BaseModel):
    evidence_copy: str | None = Field(default=None, max_length=20_000)
    checklist: dict[str, bool] | None = None


class Clarification(BaseModel):
    text: str = Field(min_length=5, max_length=2000)
    text_rw: str = Field(default="", max_length=2000)
    text_en: str = Field(default="", max_length=2000)
    text_fr: str = Field(default="", max_length=2000)


class Dispute(BaseModel):
    reason: str = Field(min_length=10, max_length=2000)


class DisputeDecision(BaseModel):
    action: str
    reason: str = Field(min_length=5, max_length=1000)


class ReviewReason(BaseModel):
    reason: str = Field(min_length=5, max_length=1000)


class Adjustment(BaseModel):
    user_id: int
    amount: int = Field(ge=-5_000_000, le=5_000_000)
    reason: str = Field(min_length=10, max_length=1000)


class NewEvent(BaseModel):
    category: str
    title: str = Field(min_length=5, max_length=160)
    title_rw: str = Field(default="", max_length=160)
    title_en: str = Field(default="", max_length=160)
    title_fr: str = Field(default="", max_length=160)
    description: str = Field(default="", max_length=1000)
    description_rw: str = Field(default="", max_length=1000)
    description_en: str = Field(default="", max_length=1000)
    description_fr: str = Field(default="", max_length=1000)
    mutually_exclusive: bool = False


class LiquidityMarket(BaseModel):
    market_id: int
    fair_price: int = Field(ge=2, le=98)
    spread: int = Field(ge=2, le=98)
    size: int = Field(ge=1, le=10_000)
    inventory_cap: int = Field(ge=1, le=100_000)
    max_loss: int = Field(ge=1, le=100_000_000)


class LiquiditySwitch(BaseModel):
    enabled: bool


class BulkGamePublish(BaseModel):
    game_ids: list[int] = Field(min_length=1, max_length=100)
    fair_price: int = Field(ge=2, le=98)
    spread: int = Field(ge=2, le=98)
    size: int = Field(ge=1, le=10_000)
    inventory_cap: int = Field(ge=1, le=100_000)
    max_loss: int = Field(ge=1, le=100_000_000)


class DeterminationApprovalItem(BaseModel):
    market_id: int
    determination_id: int


class BulkDeterminationApproval(BaseModel):
    items: list[DeterminationApprovalItem] = Field(min_length=1, max_length=100)


class LivePositionCap(BaseModel):
    position_limit: int = Field(ge=1, le=100_000)


def normalise_phone(raw):
    digits = re.sub(r"\D", "", raw)
    if digits.startswith("0"):
        digits = "25" + digits
    if not re.fullmatch(r"2507[2389]\d{7}", digits):
        raise HTTPException(400, "Enter a Rwandan mobile number, like 078 123 4567")
    return digits


def hash_password(password, salt=None):
    salt = salt or secrets.token_bytes(16)
    key = hashlib.scrypt(password.encode(), salt=salt, n=2**14, r=8, p=1)
    return f"{salt.hex()}${key.hex()}"


def check_password(password, stored):
    salt = bytes.fromhex(stored.split("$")[0])
    return hmac.compare_digest(hash_password(password, salt), stored)


def sha(text):
    return hashlib.sha256(text.encode()).hexdigest()


def totp_secret():
    return base64.b32encode(secrets.token_bytes(20)).decode().rstrip("=")


def totp_code(secret, timestamp=None):
    padded = secret + "=" * (-len(secret) % 8)
    key = base64.b32decode(padded)
    counter = int((timestamp or time.time()) // 30)
    digest = hmac.new(key, counter.to_bytes(8, "big"), hashlib.sha1).digest()
    offset = digest[-1] & 15
    value = int.from_bytes(digest[offset:offset + 4], "big") & 0x7fffffff
    return f"{value % 1_000_000:06d}"


def verify_totp(secret, code, timestamp=None):
    now = timestamp or time.time()
    return any(
        hmac.compare_digest(totp_code(secret, now + step * 30), code)
        for step in (-1, 0, 1)
    )


def _game_timestamp(raw):
    if raw is None:
        return None
    try:
        return float(raw)
    except (TypeError, ValueError):
        try:
            parsed = dt.datetime.fromisoformat(str(raw).replace("Z", "+00:00"))
        except ValueError:
            return None
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=dt.timezone.utc)
        return parsed.timestamp()


def _build_worker_helpers(s: Settings) -> dict:
    """Build lifecycle/NBA/data-source worker callbacks shared by embedded and standalone workers."""

    def _close_or_pause_single_game_market(con, pair, game_id, now):
        if pair["void_due"]:
            con.execute(
                "UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
                (pair["id"],))
            lifecycle.transition(
                con, pair["id"], pair["status"], "closed",
                "nba-market-void-deadline-reached",
                details={"game_id": game_id, "closed_at": now})
            return
        if pair["status"] == "draft":
            return
        latest_halt = con.execute(
            "SELECT action FROM market_audit WHERE market_id=? "
            "AND action IN ('nba-game-halted','nba-game-reopened') "
            "ORDER BY id DESC LIMIT 1", (pair["id"],)).fetchone()
        provider_halted = engine.nba_game_halted(
            pair["game_status"], pair["status_text"])
        if provider_halted and (not latest_halt or latest_halt["action"] != "nba-game-halted"):
            lifecycle.audit(
                con, pair["id"], "nba-game-halted", pair["status"], pair["status"],
                details={"game_id": game_id, "status": pair["game_status"],
                         "status_text": pair["status_text"], "at": now})
            latest_halt = {"action": "nba-game-halted"}
        admin_reopen_required = bool(
            latest_halt and latest_halt["action"] == "nba-game-halted")
        if pair["closes_at"] <= now and not provider_halted and not admin_reopen_required:
            con.execute(
                "UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
                (pair["id"],))
            lifecycle.transition(
                con, pair["id"], pair["status"], "closed", "nba-market-expired",
                details={"game_id": game_id, "closed_at": now})
            return
        game_allowed = engine.nba_game_quote_allowed(con, pair["id"], now)
        desired = "open" if game_allowed and not admin_reopen_required else "paused"
        if pair["status"] != desired:
            if desired == "paused":
                con.execute(
                    "UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
                    (pair["id"],))
            lifecycle.transition(
                con, pair["id"], pair["status"], desired,
                "nba-live-trading-resumed" if desired == "open"
                else "nba-live-trading-paused",
                details={"game_id": game_id, "status_text": pair["status_text"],
                         "live_minute": pair["live_minute"], "at": now})
            if desired == "open":
                engine.refresh_liquidity(con, pair["id"], s.fee_per_contract)

    def close_or_pause_game_market(con, game_id, now=None):
        now = time.time() if now is None else now
        pairs = con.execute(
            "SELECT m.*,g.status AS game_status,g.status_text,g.live_minute,g.last_updated "
            "FROM market_links ml JOIN markets m ON m.id=ml.market_id "
            "JOIN games g ON g.id=ml.entity_id "
            "WHERE ml.entity_type='game' AND ml.entity_id=? ORDER BY ml.id",
            (game_id,)).fetchall()
        for pair in pairs:
            if pair["status"] not in ("open", "paused", "scheduled"):
                continue
            if pair["game_status"] in ("finished", "final", "ft"):
                con.execute(
                    "UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
                    (pair["id"],))
                lifecycle.transition(
                    con, pair["id"], pair["status"], "closed",
                    "nba-game-final",
                    details={"game_id": game_id, "closed_at": now})
                continue
            _close_or_pause_single_game_market(con, pair, game_id, now)

    def sync_nba_games(con):
        for game in con.execute(
                "SELECT id FROM games WHERE sport='basketball' "
                "AND league='national-basketball-association'").fetchall():
            close_or_pause_game_market(con, game["id"])

    def process_data_source_jobs_with_connection(con):
        now = time.time()
        if x_api.has_bearer_token():
            del_interval = max(
                300,
                int(getattr(s, "x_delete_sync_interval_seconds", x_api.DEFAULT_DELETE_SYNC_INTERVAL_SECONDS)),
            )
            last_del = con.execute(
                "SELECT updated_at FROM agent_jobs WHERE job_type='x_sync_deletes' "
                "ORDER BY id DESC LIMIT 1"
            ).fetchone()
            if not last_del or (now - float(last_del["updated_at"] or 0.0)) >= del_interval:
                lease_owner = f"worker-{os.getpid()}"
                try:
                    acquired = db.tx_retry(
                        con,
                        lambda c: runner.acquire_job_lease(
                            c, "x_sync_deletes", lease_owner, ttl_seconds=120.0, now=now
                        ),
                    )
                    if acquired:
                        try:
                            # Network call runs strictly outside any DB write transaction
                            x_api.sync_deletions(
                                con,
                                budget_usd=float(getattr(s, "x_monthly_budget_usd", x_api.get_monthly_budget_usd())),
                                now=now,
                            )
                        finally:
                            db.tx_retry(
                                con,
                                lambda c: runner.release_job_lease(c, "x_sync_deletes", lease_owner),
                            )
                except Exception as exc:
                    logging.getLogger("esekoko.sources").warning("X delete sync skipped: %s", exc)
        for source in con.execute(
                "SELECT * FROM data_sources WHERE enabled=1 AND COALESCE(archived, 0)=0").fetchall():
            skey = str(source["source_key"] or "")
            if skey.startswith("x_api"):
                try:
                    cfg = connectors.decrypt_config(
                        source["config_encrypted"], s.connector_secret_key)
                except Exception:
                    cfg = {}
                raw_poll = cfg.get("poll_interval_seconds")
                if raw_poll is None:
                    poll_secs = int(getattr(s, "x_poll_interval_seconds", x_api.DEFAULT_POLL_INTERVAL_SECONDS))
                else:
                    poll_secs = x_api._normalize_poll_interval(raw_poll)
                if poll_secs > 0:
                    job = con.execute(
                        "SELECT * FROM sync_jobs WHERE source_id=? AND job_type='discovery_poll' "
                        "ORDER BY next_run LIMIT 1",
                        (source["id"],),
                    ).fetchone()
                    if not job:
                        with db.tx(con):
                            con.execute(
                                "INSERT INTO sync_jobs "
                                "(source_id,job_type,schedule_seconds,next_run,lease_owner,lease_expiry) "
                                "VALUES (?,?,?,?,NULL,NULL)",
                                (source["id"], "discovery_poll", poll_secs, now),
                            )
                        job = con.execute(
                            "SELECT * FROM sync_jobs WHERE source_id=? AND job_type='discovery_poll' "
                            "ORDER BY next_run LIMIT 1",
                            (source["id"],),
                        ).fetchone()
                    if job:
                        runner.run_source_job(
                            con,
                            source,
                            job,
                            handler=lambda c, sr, jr, cf: x_api.run_scheduled_poll(
                                c,
                                sr,
                                jr,
                                cf,
                                secret_key=s.connector_secret_key,
                                bearer_token=str(cf.get("bearer_token") or "").strip(),
                                budget_usd=float(getattr(s, "x_monthly_budget_usd", x_api.get_monthly_budget_usd())),
                            ),
                            secret_key=s.connector_secret_key,
                            owner=f"worker-{os.getpid()}",
                            now=now,
                        )
                continue
            if skey.startswith("youtube_data_api") or skey.startswith("rss_atom"):
                try:
                    cfg = connectors.decrypt_config(
                        source["config_encrypted"], s.connector_secret_key)
                except Exception:
                    cfg = {}
                feed_kind = str(cfg.get("feed_kind") or "")
                is_yt_api = skey.startswith("youtube_data_api") or feed_kind == "youtube_api"
                raw_poll = cfg.get("poll_interval_seconds")
                if is_yt_api:
                    poll_secs = youtube_api._normalize_poll_interval(
                        raw_poll, youtube_api.DEFAULT_POLL_INTERVAL_SECONDS
                    )
                else:
                    poll_secs = rss_atom._normalize_poll_interval(
                        raw_poll, rss_atom.DEFAULT_POLL_INTERVAL_SECONDS
                    )
                if poll_secs > 0:
                    job = con.execute(
                        "SELECT * FROM sync_jobs WHERE source_id=? AND job_type='discovery_poll' "
                        "ORDER BY next_run LIMIT 1",
                        (source["id"],),
                    ).fetchone()
                    if not job:
                        with db.tx(con):
                            con.execute(
                                "INSERT INTO sync_jobs "
                                "(source_id,job_type,schedule_seconds,next_run,lease_owner,lease_expiry) "
                                "VALUES (?,?,?,?,NULL,NULL)",
                                (source["id"], "discovery_poll", poll_secs, now),
                            )
                        job = con.execute(
                            "SELECT * FROM sync_jobs WHERE source_id=? AND job_type='discovery_poll' "
                            "ORDER BY next_run LIMIT 1",
                            (source["id"],),
                        ).fetchone()
                    if job:
                        if is_yt_api:
                            runner.run_source_job(
                                con,
                                source,
                                job,
                                handler=lambda c, sr, jr, cf: youtube_api.run_scheduled_poll(
                                    c,
                                    sr,
                                    jr,
                                    cf,
                                    secret_key=s.connector_secret_key,
                                    api_key=(str(cf.get("api_key") or "").strip() or None),
                                ),
                                secret_key=s.connector_secret_key,
                                owner=f"worker-{os.getpid()}",
                                now=now,
                            )
                        else:
                            runner.run_source_job(
                                con,
                                source,
                                job,
                                handler=lambda c, sr, jr, cf: rss_atom.run_scheduled_poll(
                                    c,
                                    sr,
                                    jr,
                                    cf,
                                    secret_key=s.connector_secret_key,
                                ),
                                secret_key=s.connector_secret_key,
                                owner=f"worker-{os.getpid()}",
                                now=now,
                            )
                continue
            if skey != "sportscore":
                continue
            for job_type, schedule_seconds in (("live", 900), ("full", 21600)):
                exists = con.execute(
                    "SELECT 1 FROM sync_jobs WHERE source_id=? AND job_type=? LIMIT 1",
                    (source["id"], job_type)).fetchone()
                if not exists:
                    with db.tx(con):
                        con.execute(
                            "INSERT INTO sync_jobs "
                            "(source_id,job_type,schedule_seconds,next_run,lease_owner,lease_expiry) "
                            "VALUES (?,?,?,?,NULL,NULL)",
                            (source["id"], job_type, schedule_seconds, now))
            owner = f"worker-{os.getpid()}"
            job = con.execute(
                "SELECT * FROM sync_jobs WHERE source_id=? AND job_type='live' "
                "ORDER BY next_run LIMIT 1", (source["id"],)).fetchone()
            live_backoff_ok = job and (job["backoff_until"] is None or job["backoff_until"] <= now)
            if job and live_backoff_ok and job["next_run"] <= now and not (job["lease_owner"] and (job["lease_expiry"] or 0) > now):
                def _claim_live(c):
                    cur = c.execute(
                        "UPDATE sync_jobs SET lease_owner=?,lease_expiry=? "
                        "WHERE id=? AND (lease_owner IS NULL OR lease_expiry IS NULL OR lease_expiry<=? OR lease_owner=?)",
                        (owner, now + 120, job["id"], now, owner),
                    )
                    return cur.rowcount == 1
                if db.tx_retry(con, _claim_live):
                    started = time.time()
                    actual_requests = 0
                    try:
                        today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
                        used = source["requests_used_today"] if source["request_day"] == today else 0
                        if used + 1 > source["request_limit"]:
                            def _live_budget(c):
                                c.execute(
                                    "UPDATE data_sources SET health='paused',last_error=?,updated=? WHERE id=?",
                                    ("Request budget exhausted", time.time(), source["id"]))
                                c.execute(
                                    "UPDATE sync_jobs SET schedule_seconds=?,next_run=?,"
                                    "lease_owner=NULL,lease_expiry=NULL WHERE id=?",
                                    (900, time.time() + 900, job["id"]))
                                c.execute(
                                    "INSERT INTO sync_runs "
                                    "(source_id,job_type,started,ended,outcome,http_status,"
                                    "requests_used,error) "
                                    "VALUES (?,?,?,?,?,?,?,?)",
                                    (source["id"], "scheduled-live", started, time.time(),
                                     "budget_exhausted", 429, 0, "Request budget exhausted"))
                            db.tx_retry(con, _live_budget)
                        else:
                            sportscore.LAST_REQUEST_ATTEMPTS = 0
                            payload = sportscore.live()
                            actual_requests = max(
                                1, int(getattr(sportscore, "LAST_REQUEST_ATTEMPTS", 1)))
                            records = [
                                r for r in sportscore.normalize_matches(payload)
                                if r.get("competition_slug") == "national-basketball-association"
                            ]
                            stale_cutoff = now - 6 * 3600
                            has_active_live = any(
                                r["status"] == "live"
                                and ((_game_timestamp(r.get("start_time")) is None)
                                     or (_game_timestamp(r.get("start_time")) >= stale_cutoff))
                                for r in records
                            )
                            interval = 20 if has_active_live else 900
                            with db.tx(con):
                                con.execute(
                                    "UPDATE data_sources SET health='healthy',last_success=?,last_error=NULL,"
                                    "requests_used_today=?,request_day=?,updated=? WHERE id=?",
                                    (time.time(), used + actual_requests, today, time.time(), source["id"]))
                                records_changed = 0
                                for r in records:
                                    provider_ref = str(r["provider_ref"])
                                    existing = con.execute(
                                        "SELECT * FROM games WHERE sport='basketball' "
                                        "AND league='national-basketball-association' AND provider_ref=?",
                                        (provider_ref,)).fetchone()
                                    updated_at = time.time()
                                    score_changed = False
                                    periods_json = (json.dumps(r["periods"], separators=(",", ":"))
                                                    if r.get("periods") is not None else None)
                                    if existing:
                                        score_changed = (
                                            str(existing["home_score"]) != str(r["home_score"])
                                            or str(existing["away_score"]) != str(r["away_score"])
                                        )
                                        if any((
                                            score_changed,
                                            existing["status"] != r["status"],
                                            existing["status_text"] != r["status_text"],
                                            existing["live_minute"] != (
                                                str(r["live_minute"]) if r.get("live_minute") is not None else None),
                                        )):
                                            records_changed += 1
                                        con.execute(
                                            "UPDATE games SET status=?,status_text=?,home_score=?,away_score=?,"
                                            "start_time=COALESCE(?,start_time),home_team_name=?,away_team_name=?,live_minute=?,"
                                            "periods_json=COALESCE(?,periods_json),"
                                            "source_key='sportscore',last_updated=?,freshness=?,updated=? WHERE id=?",
                                            (r["status"], r["status_text"], r["home_score"], r["away_score"],
                                             r["start_time"], r["home"], r["away"],
                                             str(r["live_minute"]) if r.get("live_minute") is not None else None,
                                             periods_json, updated_at,
                                             "final" if r["status"] == "finished" else "fresh",
                                             updated_at, existing["id"]))
                                        game_id = existing["id"]
                                        if r["status"] == "finished":
                                            con.execute(
                                                "UPDATE games SET freshness='final' WHERE id=?", (game_id,))
                                    else:
                                        con.execute(
                                            "INSERT INTO games "
                                            "(sport,league,provider_ref,status,status_text,home_score,away_score,"
                                            "start_time,home_team_name,away_team_name,live_minute,periods_json,"
                                            "source_key,last_updated,freshness,updated) "
                                            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                                            ("basketball", "national-basketball-association", provider_ref,
                                             r["status"], r["status_text"], r["home_score"], r["away_score"],
                                             r["start_time"], r["home"], r["away"],
                                             str(r["live_minute"]) if r.get("live_minute") is not None else None,
                                             periods_json, "sportscore", updated_at,
                                             "final" if r["status"] == "finished" else "fresh",
                                             updated_at))
                                        game_id = con.execute("SELECT last_insert_rowid()").fetchone()[0]
                                        records_changed += 1
                                    linked_m = con.execute(
                                        "SELECT market_id FROM market_links WHERE entity_type='game' AND entity_id=? ORDER BY id LIMIT 1",
                                        (game_id,),
                                    ).fetchone()
                                    market_id = linked_m["market_id"] if linked_m else None
                                    if r["status"] in ("finished", "final", "ft"):
                                        close_or_pause_game_market(con, game_id, updated_at)
                                    elif market_id and score_changed:
                                        engine.refresh_liquidity(con, market_id, s.fee_per_contract)
                                con.execute(
                                    "UPDATE sync_jobs SET schedule_seconds=?,next_run=?,backoff_until=NULL,"
                                    "lease_owner=NULL,lease_expiry=NULL WHERE id=?",
                                    (interval, time.time() + interval, job["id"]))
                                con.execute(
                                    "INSERT INTO sync_runs "
                                    "(source_id,job_type,started,ended,outcome,http_status,"
                                    "requests_used,records_changed) "
                                    "VALUES (?,?,?,?,?,?,?,?)",
                                    (source["id"], "scheduled-live", started, time.time(),
                                     "success", 200, actual_requests, records_changed))
                    except Exception as exc:
                        actual_requests = max(
                            actual_requests,
                            int(getattr(sportscore, "LAST_REQUEST_ATTEMPTS", 0)))
                        err_ts = time.time()
                        today_err = dt.datetime.fromtimestamp(err_ts, tz=dt.timezone.utc).strftime("%Y-%m-%d")
                        used_err = source["requests_used_today"] if source["request_day"] == today_err else 0
                        try:
                            prior_live_errs = con.execute(
                                "SELECT COUNT(*) FROM sync_runs WHERE source_id=? AND job_type='scheduled-live' "
                                "AND outcome='error' AND ended>=?",
                                (source["id"], err_ts - 3600),
                            ).fetchone()[0]
                        except Exception:
                            prior_live_errs = 0
                        backoff_secs = runner.compute_backoff_seconds(900, int(prior_live_errs or 0) + 1)
                        backoff_until = err_ts + backoff_secs
                        def _live_err(c):
                            c.execute(
                                "UPDATE data_sources SET health='error',last_error=?,"
                                "requests_used_today=?,request_day=?,updated=? WHERE id=?",
                                (str(exc)[:500], used_err + actual_requests, today_err, err_ts, source["id"]))
                            c.execute(
                                "UPDATE sync_jobs SET next_run=?,backoff_until=?,lease_owner=NULL,"
                                "lease_expiry=NULL,schedule_seconds=? WHERE id=?",
                                (backoff_until, backoff_until, 900, job["id"]))
                            c.execute(
                                "INSERT INTO sync_runs "
                                "(source_id,job_type,started,ended,outcome,http_status,"
                                "requests_used,error) "
                                "VALUES (?,?,?,?,?,?,?,?)",
                                (source["id"], "scheduled-live", started, err_ts,
                                 "error", None, actual_requests, str(exc)[:500]))
                        db.tx_retry(con, _live_err)

            full_job = con.execute(
                "SELECT * FROM sync_jobs WHERE source_id=? AND job_type='full' "
                "ORDER BY next_run LIMIT 1", (source["id"],)).fetchone()
            full_backoff_ok = full_job and (full_job["backoff_until"] is None or full_job["backoff_until"] <= now)
            if full_job and full_backoff_ok and full_job["next_run"] <= now:
                if not (full_job["lease_owner"] and (full_job["lease_expiry"] or 0) > now):
                    today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
                    source_budget = con.execute(
                        "SELECT requests_used_today,request_day,request_limit "
                        "FROM data_sources WHERE id=?", (source["id"],)).fetchone()
                    used = (source_budget["requests_used_today"]
                            if source_budget["request_day"] == today else 0)
                    if used + 10 > source_budget["request_limit"]:
                        def _full_budget(c):
                            c.execute(
                                "UPDATE data_sources SET health='paused',last_error=?,updated=? "
                                "WHERE id=?",
                                ("Request budget cannot cover the full NBA sync",
                                 time.time(), source["id"]))
                            c.execute(
                                "UPDATE sync_jobs SET schedule_seconds=900,next_run=?,"
                                "lease_owner=NULL,lease_expiry=NULL WHERE id=?",
                                (time.time() + 900, full_job["id"]))
                            c.execute(
                                "INSERT INTO sync_runs "
                                "(source_id,job_type,started,ended,outcome,http_status,"
                                "requests_used,error) VALUES (?,?,?,?,?,?,?,?)",
                                (source["id"], "scheduled-full", now, time.time(),
                                 "budget_exhausted", 429, 0,
                                 "Request budget cannot cover the full NBA sync"))
                        db.tx_retry(con, _full_budget)
                        continue
                    def _claim_full(c):
                        cur = c.execute(
                            "UPDATE sync_jobs SET lease_owner=?,lease_expiry=? "
                            "WHERE id=? AND (lease_owner IS NULL OR lease_expiry IS NULL OR lease_expiry<=? OR lease_owner=?)",
                            (owner, now + 120, full_job["id"], now, owner),
                        )
                        return cur.rowcount == 1
                    if not db.tx_retry(con, _claim_full):
                        continue
                    started = time.time()
                    requests_used = 0
                    records_changed = 0
                    try:
                        fixture_records = []
                        for offset in range(-1, 8):
                            day_dt = dt.datetime.now(dt.timezone.utc) + dt.timedelta(days=offset)
                            day = day_dt.strftime("%Y-%m-%d")
                            day_epoch = day_dt.replace(hour=0, minute=0, second=0, microsecond=0).timestamp()
                            sportscore.LAST_REQUEST_ATTEMPTS = 0
                            try:
                                payload = sportscore.fixtures(
                                    day, "national-basketball-association", retries=1)
                            finally:
                                requests_used += max(
                                    1, sportscore.LAST_REQUEST_ATTEMPTS)
                            for rec in sportscore.normalize_matches(payload):
                                if rec.get("start_time") is None:
                                    rec["start_time"] = day_epoch
                                fixture_records.append(rec)
                        sportscore.LAST_REQUEST_ATTEMPTS = 0
                        try:
                            standings_payload = sportscore.standings(
                                "national-basketball-association", retries=1)
                        finally:
                            requests_used += max(1, sportscore.LAST_REQUEST_ATTEMPTS)
                        with db.tx(con):
                            for record in fixture_records:
                                provider_ref = str(record["provider_ref"])
                                existing = con.execute(
                                    "SELECT * FROM games WHERE sport='basketball' "
                                    "AND league='national-basketball-association' "
                                    "AND provider_ref=?", (provider_ref,)).fetchone()
                                periods_json = (
                                    json.dumps(record["periods"], separators=(",", ":"))
                                    if record.get("periods") is not None else None
                                )
                                live_min = (
                                    str(record["live_minute"])
                                    if record.get("live_minute") is not None else None
                                )
                                if existing and existing["status"] == "live" and record["status"] in ("upcoming", "scheduled"):
                                    game_id = existing["id"]
                                elif existing:
                                    changed = any((
                                        existing["status"] != record["status"],
                                        existing["status_text"] != record["status_text"],
                                        str(existing["home_score"]) != str(record["home_score"]),
                                        str(existing["away_score"]) != str(record["away_score"]),
                                    ))
                                    records_changed += int(changed)
                                    con.execute(
                                        "UPDATE games SET status=?,status_text=?,home_score=?,"
                                        "away_score=?,start_time=COALESCE(?,start_time),home_team_name=?,away_team_name=?,"
                                        "live_minute=COALESCE(?,live_minute),"
                                        "periods_json=COALESCE(?,periods_json),"
                                        "source_key='sportscore',last_updated=?,freshness=?,updated=? WHERE id=?",
                                        (record["status"], record["status_text"],
                                         record["home_score"], record["away_score"],
                                         record["start_time"], record["home"], record["away"],
                                         live_min, periods_json,
                                         time.time(),
                                         "final" if record["status"] == "finished" else "fresh",
                                         time.time(), existing["id"]))
                                    game_id = existing["id"]
                                else:
                                    game_id = con.execute(
                                        "INSERT INTO games "
                                        "(sport,league,provider_ref,status,status_text,home_score,"
                                        "away_score,start_time,home_team_name,away_team_name,"
                                        "live_minute,periods_json,source_key,last_updated,freshness,updated) "
                                        "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                                        ("basketball", "national-basketball-association",
                                         provider_ref, record["status"], record["status_text"],
                                         record["home_score"], record["away_score"],
                                         record["start_time"], record["home"], record["away"],
                                         live_min, periods_json, "sportscore", time.time(),
                                         "final" if record["status"] == "finished" else "fresh",
                                         time.time())).lastrowid
                                    records_changed += 1
                                if record["status"] in ("finished", "final", "ft"):
                                    close_or_pause_game_market(con, game_id)
                            con.execute(
                                "INSERT INTO standings (sport,league,payload,updated) "
                                "VALUES (?,?,?,?)",
                                ("basketball", "national-basketball-association",
                                 json.dumps(standings_payload, separators=(",", ":")),
                                 time.time()))
                            now_ts = time.time()
                            has_stale_in_flight = any(
                                r["status"] in ("upcoming", "scheduled", "live")
                                and (_game_timestamp(r["start_time"]) or now_ts + 1) <= now_ts - 1800
                                for r in fixture_records
                            )
                            full_interval = 900 if has_stale_in_flight else 21600
                            con.execute(
                                "UPDATE data_sources SET health='healthy',last_success=?,"
                                "last_error=NULL,requests_used_today=?,request_day=?,updated=? "
                                "WHERE id=?",
                                (now_ts, used + requests_used, today, now_ts,
                                 source["id"]))
                            con.execute(
                                "UPDATE sync_jobs SET next_run=?,schedule_seconds=?,backoff_until=NULL,"
                                "lease_owner=NULL,lease_expiry=NULL WHERE id=?",
                                (now_ts + full_interval, full_interval, full_job["id"]))
                            con.execute(
                                "INSERT INTO sync_runs "
                                "(source_id,job_type,started,ended,outcome,http_status,"
                                "requests_used,records_changed) VALUES (?,?,?,?,?,?,?,?)",
                                (source["id"], "scheduled-full", started, time.time(),
                                 "success", 200, requests_used, records_changed))
                    except Exception as exc:
                        requests_used = max(
                            requests_used,
                            int(getattr(sportscore, "LAST_REQUEST_ATTEMPTS", 0)))
                        err_ts = time.time()
                        try:
                            prior_full_errs = con.execute(
                                "SELECT COUNT(*) FROM sync_runs WHERE source_id=? AND job_type='scheduled-full' "
                                "AND outcome='error' AND ended>=?",
                                (source["id"], err_ts - 3600),
                            ).fetchone()[0]
                        except Exception:
                            prior_full_errs = 0
                        full_backoff = runner.compute_backoff_seconds(
                            int(full_job["schedule_seconds"] or 900), int(prior_full_errs or 0) + 1
                        )
                        full_backoff_until = err_ts + full_backoff
                        def _full_err(c):
                            c.execute(
                                "UPDATE data_sources SET health='error',last_error=?,"
                                "requests_used_today=?,request_day=?,updated=? WHERE id=?",
                                (str(exc)[:500], used + requests_used, today,
                                 err_ts, source["id"]))
                            c.execute(
                                "UPDATE sync_jobs SET next_run=?,backoff_until=?,lease_owner=NULL,"
                                "lease_expiry=NULL WHERE id=?",
                                (full_backoff_until, full_backoff_until, full_job["id"]))
                            c.execute(
                                "INSERT INTO sync_runs "
                                "(source_id,job_type,started,ended,outcome,http_status,"
                                "requests_used,error) "
                                "VALUES (?,?,?,?,?,?,?,?)",
                                (source["id"], "scheduled-full", started, err_ts,
                                 "error", None, requests_used, str(exc)[:500]))
                        db.tx_retry(con, _full_err)

        try:
            prune_meta = con.execute(
                "SELECT value FROM meta WHERE key='last_sync_run_prune'"
            ).fetchone()
            last_prune = float(prune_meta["value"]) if prune_meta else 0.0
        except Exception:
            last_prune = 0.0
        if now - last_prune >= 3600:
            def _do_prune(c):
                runner.prune_sync_runs(c, now=now)
                c.execute(
                    "INSERT INTO meta (key, value) VALUES ('last_sync_run_prune', ?) "
                    "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                    (str(int(now)),),
                )
            try:
                db.tx_retry(con, _do_prune)
            except Exception:
                pass

    def process_data_source_jobs(db_path):
        con = db.connect(db_path)
        try:
            process_data_source_jobs_with_connection(con)
        finally:
            con.close()

    return {
        "close_or_pause_game_market": close_or_pause_game_market,
        "sync_nba_games": sync_nba_games,
        "process_data_source_jobs_with_connection": process_data_source_jobs_with_connection,
        "process_data_source_jobs": process_data_source_jobs,
    }


def build_worker_callbacks(settings: Settings):
    """Return `(sync_nba_games_fn, process_data_sources_fn)` for standalone `python -m app.worker`."""
    helpers = _build_worker_helpers(settings)
    return helpers["sync_nba_games"], helpers["process_data_source_jobs"]


def create_app(settings=None):
    s = settings or Settings()
    s.validate()
    configure_logging()
    db.init_for_settings(s)
    if s.db_backend == "sqlite":
        con_boot = db.open_connection(s)
        try:
            with db.tx(con_boot):
                seed._ensure_automation_gates(con_boot)
                templates.ensure_default_templates(con_boot)
        finally:
            con_boot.close()
        if s.seed_demo:
            seed.markets(s.db_path)
    pay = payments.provider(s)
    cache = cache_mod.get_cache(s.redis_url)

    worker_helpers = _build_worker_helpers(s)
    close_or_pause_game_market = worker_helpers["close_or_pause_game_market"]
    sync_nba_games = worker_helpers["sync_nba_games"]
    process_data_source_jobs_with_connection = worker_helpers["process_data_source_jobs_with_connection"]
    process_data_source_jobs = worker_helpers["process_data_source_jobs"]

    def reset_data_source_jobs_for_startup():
        if not worker.embedded_enabled():
            return
        con = db.open_connection(s)
        try:
            now = time.time()
            def _reset_expired(c):
                c.execute(
                    "UPDATE sync_jobs SET lease_owner=NULL,lease_expiry=NULL "
                    "WHERE job_type='live' AND (lease_expiry IS NULL OR lease_expiry<=?)",
                    (now,),
                )
            db.tx_retry(con, _reset_expired)
        finally:
            con.close()

    @asynccontextmanager
    async def lifespan(app):
        reset_data_source_jobs_for_startup()
        if worker.embedded_enabled():
            runtime = worker.WorkerRuntime(
                s,
                mode="embedded",
                sync_nba_games_fn=sync_nba_games,
                process_data_sources_fn=process_data_source_jobs,
            )
            task = asyncio.create_task(runtime.run_forever(poll_seconds=1.0))
        else:
            task = None
        app.state.lifecycle_task = task
        try:
            yield
        finally:
            if task is not None:
                task.cancel()
                try:
                    await task
                except asyncio.CancelledError:
                    pass

    app = FastAPI(title=branding.BRAND["name"], docs_url=None if s.mode == "real" else "/docs",
                  redoc_url=None, lifespan=lifespan)
    attempts = defaultdict(deque)

    trusted_proxy_hosts = set()
    trusted_proxy_nets = []
    for raw_entry in (s.trusted_proxies or "").split(","):
        entry = raw_entry.strip()
        if not entry:
            continue
        try:
            trusted_proxy_nets.append(ipaddress.ip_network(entry, strict=False))
        except ValueError:
            trusted_proxy_hosts.add(entry)

    def _is_trusted_proxy(host: str) -> bool:
        if not host:
            return False
        if host in trusted_proxy_hosts:
            return True
        try:
            addr = ipaddress.ip_address(host)
        except ValueError:
            return False
        return any(addr in net for net in trusted_proxy_nets)

    def client_ip(request: Request) -> str:
        peer = request.client.host if request.client and request.client.host else ""
        if not _is_trusted_proxy(peer):
            return peer
        forwarded = request.headers.get("x-forwarded-for", "")
        if forwarded:
            hops = [part.strip() for part in forwarded.split(",") if part.strip()]
            for hop in reversed(hops):
                if not _is_trusted_proxy(hop):
                    return hop
            if hops:
                return hops[0]
        real_ip = request.headers.get("x-real-ip", "").strip()
        return real_ip or peer

    def error_code(status_code):
        return {
            401: "auth_required",
            403: "permission_denied",
            404: "not_found",
            409: "conflict",
            422: "invalid_request",
            429: "rate_limited",
        }.get(status_code, "server_error" if status_code >= 500 else "request_failed")

    @app.exception_handler(HTTPException)
    def http_error(request, exc):
        return JSONResponse(
            {"detail": exc.detail, "code": error_code(exc.status_code)},
            status_code=exc.status_code,
            headers=exc.headers,
        )

    @app.exception_handler(RequestValidationError)
    def validation_error(request, exc):
        return JSONResponse(
            {"detail": jsonable_encoder(exc.errors()), "code": "invalid_request"},
            status_code=422,
        )

    @app.exception_handler(engine.TradeError)
    def trade_error(request, exc):
        return JSONResponse(
            {"detail": str(exc), "code": "trade_error"},
            status_code=400,
        )

    @app.exception_handler(Exception)
    def unexpected_error(request, exc):
        log.error(
            "Unhandled API error",
            exc_info=(type(exc), exc, exc.__traceback__),
        )
        return JSONResponse(
            {"detail": "Internal server error", "code": "server_error"},
            status_code=500,
        )

    def _extract_bearer_token(request: Request) -> str:
        auth = request.headers.get("Authorization", "").strip()
        if len(auth) > 7 and auth[:7].lower() == "bearer ":
            return auth[7:].strip()
        return ""

    def _extract_session_token(request: Request) -> str:
        bearer = _extract_bearer_token(request)
        if bearer:
            return bearer
        if request.headers.get("X-Session-Transport", "").strip().lower() == "bearer":
            return ""
        return request.cookies.get("session", "")

    def _bearer_csrf_token(session_token: str) -> str:
        if not session_token:
            return ""
        key = f"{s.id_pepper}:{s.connector_secret_key}".encode("utf-8")
        return hmac.new(key, f"csrf:{session_token}".encode("utf-8"), hashlib.sha256).hexdigest()

    @app.middleware("http")
    async def security_headers(request, call_next):
        request_id = request.headers.get("X-Request-ID") or uuid.uuid4().hex
        started = time.perf_counter()
        status = 500
        if (s.csrf_required and request.method in ("POST", "PUT", "PATCH", "DELETE")
                and request.url.path.startswith("/api/")
                and request.url.path != "/api/csrf"):
            cookie = request.cookies.get("csrf", "")
            header = request.headers.get("X-CSRF-Token", "")
            bearer = _extract_bearer_token(request)
            bearer_csrf = _bearer_csrf_token(bearer)
            cookie_ok = bool(cookie and header and hmac.compare_digest(cookie, header))
            bearer_ok = bool(bearer_csrf and header and hmac.compare_digest(bearer_csrf, header))
            if not (bearer_ok or cookie_ok):
                response = JSONResponse(
                    {"detail": "CSRF token required", "code": "permission_denied"},
                    status_code=403,
                )
                response.headers["X-Request-ID"] = request_id
                response.headers["X-Content-Type-Options"] = "nosniff"
                response.headers["X-Frame-Options"] = "DENY"
                response.headers["Referrer-Policy"] = "same-origin"
                response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
                response.headers["Content-Security-Policy"] = (
                    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
                    "img-src 'self' data:; connect-src 'self'; font-src 'self'; "
                    "frame-ancestors 'none'; base-uri 'self'; form-action 'self'")
                log.info(
                    "request_complete",
                    extra={"request_id": request_id, "method": request.method,
                           "path": request.url.path, "status": 403,
                           "duration_ms": round((time.perf_counter() - started) * 1000, 2)},
                )
                return response
        if (request.method in ("POST", "PUT", "PATCH", "DELETE")
                and request.url.path.startswith("/api/")
                and request.url.path != "/api/csrf"):
            try:
                throttle(("api-write-ip", client_ip(request)), limit=120, window=60)
            except HTTPException as exc:
                return JSONResponse(status_code=exc.status_code, content={"detail": exc.detail})
        try:
            response = await call_next(request)
            status = response.status_code
        finally:
            duration_ms = round((time.perf_counter() - started) * 1000, 2)
            log.info(
                "request_complete",
                extra={"request_id": request_id, "method": request.method,
                       "path": request.url.path, "status": status,
                       "duration_ms": duration_ms},
            )
        response.headers["X-Request-ID"] = request_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "same-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        response.headers["Content-Security-Policy"] = (
            "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
            "img-src 'self' data:; connect-src 'self'; font-src 'self'; "
            "frame-ancestors 'none'; base-uri 'self'; form-action 'self'")
        if s.cookie_secure:
            response.headers["Strict-Transport-Security"] = "max-age=31536000; includeSubDomains"
        return response

    def conn():
        con = db.open_connection(s)
        try:
            yield con
        finally:
            con.close()

    def current(request: Request, con=Depends(conn)):
        token = _extract_session_token(request)
        user = con.execute(
            "SELECT u.*,s.admin_2fa_verified,s.admin_2fa_verified_at "
            "FROM sessions s JOIN users u ON u.id=s.user_id "
            "WHERE s.token_hash=? AND s.expires>?",
            (sha(token), time.time())).fetchone()
        if not user:
            raise HTTPException(401, "Please sign in")
        return user

    def _step_up_status(user) -> dict:
        raw_ts = None
        try:
            raw_ts = user["admin_2fa_verified_at"]
        except (KeyError, IndexError):
            raw_ts = None
        verified_at = float(raw_ts) if raw_ts is not None else None
        ttl = int(s.admin_step_up_ttl_seconds)
        expires_at = (verified_at + ttl) if verified_at is not None else None
        valid = bool(verified_at is not None and expires_at is not None and expires_at > time.time())
        return {
            "admin_2fa_verified_at": verified_at,
            "step_up_valid": valid,
            "step_up_expires_at": expires_at,
            "step_up_ttl_seconds": ttl,
        }

    def require_step_up(user):
        status = _step_up_status(user)
        if not status["step_up_valid"]:
            raise HTTPException(
                403,
                {
                    "detail": "Fresh TOTP step-up verification required for this action",
                    "code": "step_up_required",
                    "step_up_ttl_seconds": status["step_up_ttl_seconds"],
                },
            )

    def admin_roles(*roles):
        def dependency(user=Depends(current)):
            if not user["is_admin"]:
                raise HTTPException(403, "Admins only")
            if not user["totp_enabled"] or not user["totp_secret"]:
                raise HTTPException(403, "TOTP setup is required for every admin account")
            if not user["admin_2fa_verified"]:
                raise HTTPException(403, "TOTP verification is required for admin actions")
            if not rbac.role_allows(user["admin_role"], *roles):
                raise HTTPException(403, "Your admin role cannot perform this action")
            return user
        return dependency

    def admin_totp_bootstrap():
        def dependency(user=Depends(current)):
            if not user["is_admin"]:
                raise HTTPException(403, "Admins only")
            return user
        return dependency

    def admin_totp_enrolled():
        def dependency(user=Depends(current)):
            if not user["is_admin"]:
                raise HTTPException(403, "Admins only")
            if not user["totp_enabled"] or not user["totp_secret"]:
                raise HTTPException(403, "TOTP setup is required for step-up verification")
            return user
        return dependency

    def api_key_auth(request: Request, con=Depends(conn)):
        token = request.headers.get("X-API-Key", "")
        if not token:
            raise HTTPException(401, "API key required")
        key = con.execute(
            "SELECT * FROM api_keys WHERE key_hash=? AND enabled=1",
            (sha(token),)).fetchone()
        if not key:
            raise HTTPException(401, "Invalid API key")
        scopes = json.loads(key["scopes"])
        if "markets:read" not in scopes:
            raise HTTPException(403, "API key cannot read markets")
        minute = int(time.time() // 60)
        con.execute(
            "INSERT INTO api_key_usage (key_id,minute,count) VALUES (?,?,1) "
            "ON CONFLICT(key_id,minute) DO UPDATE SET count=count+1",
            (key["id"], minute))
        count = con.execute(
            "SELECT count FROM api_key_usage WHERE key_id=? AND minute=?",
            (key["id"], minute)).fetchone()[0]
        if count > key["rate_limit"]:
            raise HTTPException(429, "API key rate limit exceeded")
        con.execute("UPDATE api_keys SET last_used_at=? WHERE id=?",
                    (time.time(), key["id"]))
        return key

    def connector_view(row):
        definition = connectors.REGISTRY[row["type"]]
        config = connectors.decrypt_config(row["config_encrypted"], s.connector_secret_key)
        return {
            "id": row["id"], "type": row["type"], "name": row["name"],
            "enabled": bool(row["enabled"]), "config": connectors.redact_config(
                config, definition["secret_fields"]),
            "last_run_at": row["last_run_at"], "last_error": row["last_error"],
            "next_run_at": row["next_run_at"], "created": row["created"],
            "updated": row["updated"],
        }

    def audit_admin(
        con,
        actor_id,
        action,
        target_type,
        target_id,
        details,
        *,
        reason=None,
        outcome="success",
        before=None,
        after=None,
        request_id=None,
    ):
        derived_reason = reason if reason is not None else (
            details.get("reason") if isinstance(details, dict) else None
        )
        con.execute(
            "INSERT INTO admin_audit "
            "(actor_id,action,target_type,target_id,details,created,"
            "reason,outcome,before_json,after_json,request_id) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
            (
                actor_id,
                action,
                target_type,
                target_id,
                json.dumps(details),
                time.time(),
                derived_reason,
                outcome,
                json.dumps(before) if before is not None else None,
                json.dumps(after) if after is not None else None,
                request_id,
            ),
        )

    game_timestamp = _game_timestamp

    def game_team_names(game):
        home = (game["home_team_name"] or "").strip()
        away = (game["away_team_name"] or "").strip()
        return home or None, away or None

    def nba_market_copy(home, away):
        return market_copy.nba_market_copy(home, away)

    def sync_game_market_copy(con, game, market_id, start):
        market = con.execute(
            "SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
        if not market or market["status"] in lifecycle.FINAL_STATES:
            return
        copy = nba_market_copy(*game_team_names(game))
        title = copy["title_en"]
        rules = copy["rules_en"]
        latest = start + 48 * 60 * 60
        closes = start + 5 * 60 * 60
        expected = start + 6 * 60 * 60
        has_activity = bool(
            con.execute("SELECT 1 FROM trades WHERE market_id=? LIMIT 1", (market_id,)).fetchone()
            or con.execute(
                "SELECT 1 FROM positions WHERE market_id=? AND (yes>0 OR no>0) LIMIT 1",
                (market_id,)).fetchone()
            or con.execute(
                "SELECT 1 FROM orders WHERE market_id=? AND status='open' AND remaining>0 LIMIT 1",
                (market_id,)).fetchone()
        )
        values = (
            title, copy["title_rw"], title, copy["title_fr"],
            rules, copy["rules_rw"], rules, copy["rules_fr"],
            "NBA.com official final score", closes, start, expected, latest,
            "Trading pauses for postponement; an exchange operator must reopen after the provider confirms a new start. "
            "Void if the game is not played within 48 hours of its scheduled start.",
            "Use the final score shown by NBA.com; a later correction requires a new two-operator review.",
            "A cancelled game is halted and can only be reopened by an exchange operator; otherwise void under the 48-hour rule.",
        )
        current = tuple(market[key] for key in (
            "title", "title_rw", "title_en", "title_fr", "rules", "rules_rw",
            "rules_en", "rules_fr", "source", "closes_at", "open_at",
            "expected_publication_at", "latest_determination_at", "delay_policy",
            "revision_policy", "cancellation_policy"))
        desired = (*values[:9], closes, start, expected, latest, *values[13:])
        missing_wording = any(not (market[f] or "").strip() for f in WORDING_FIELDS)
        if (not has_activity and current != desired) or missing_wording:
            if not has_activity and current != desired:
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
                    (*desired,
                     copy["yes_label_en"], copy["yes_label_fr"], copy["yes_label_rw"],
                     copy["no_label_en"], copy["no_label_fr"], copy["no_label_rw"],
                     copy["yes_condition_en"], copy["yes_condition_fr"], copy["yes_condition_rw"],
                     copy["no_condition_en"], copy["no_condition_fr"], copy["no_condition_rw"],
                     market_id))
                now = time.time()
                for locale in db.LOCALES:
                    reviewed = int(locale != "rw")
                    for content in ("title", "rules"):
                        con.execute(
                            "INSERT INTO translation_reviews (locale,content_key,reviewed,updated) "
                            "VALUES (?,?,?,?) ON CONFLICT(locale,content_key) DO UPDATE SET "
                            "reviewed=excluded.reviewed,updated=excluded.updated",
                            (locale, f"market.{market_id}.{content}", reviewed, now))
                lifecycle.audit(con, market_id, "nba-game-market-rules-localized",
                                market["status"], market["status"],
                                details={"source": "NBA.com", "kinyarwanda_needs_review": True})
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
                    (copy["yes_label_en"], copy["yes_label_fr"], copy["yes_label_rw"],
                     copy["no_label_en"], copy["no_label_fr"], copy["no_label_rw"],
                     copy["yes_condition_en"], copy["yes_condition_fr"], copy["yes_condition_rw"],
                     copy["no_condition_en"], copy["no_condition_fr"], copy["no_condition_rw"],
                     market_id))
        elif has_activity and start + 5 * 60 * 60 > market["closes_at"]:
            con.execute("UPDATE markets SET closes_at=? WHERE id=?",
                        (closes, market_id))
            lifecycle.audit(con, market_id, "nba-game-rescheduled",
                            market["status"], market["status"],
                            details={"closes_at": closes})

    def ensure_game_market_draft(con, game_id):
        game = con.execute(
            "SELECT * FROM games WHERE id=? AND sport='basketball' "
            "AND league='national-basketball-association'", (game_id,)).fetchone()
        if not game or game["status"] not in (
                "upcoming", "scheduled", "live", "finished", "final"):
            return None
        home, away = game_team_names(game)
        if not home or not away:
            return None
        parent_event_id = market_events.ensure_fixture_event(con, int(game_id))
        linked = con.execute(
            "SELECT market_id, outcome FROM market_links WHERE entity_type='game' AND entity_id=? "
            "ORDER BY id LIMIT 1", (game_id,)).fetchone()
        if linked:
            market_id = linked["market_id"]
            start = game_timestamp(game["start_time"])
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
                (parent_event_id, int(game_id), labels["en"], labels["rw"], labels["fr"], market_id))
            auto_publish_nba_market(con, game, market_id)
            return market_id
        start = game_timestamp(game["start_time"])
        if start is None:
            return None
        copy = nba_market_copy(home, away)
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
            (parent_event_id, title, copy["title_rw"], title, copy["title_fr"], rules,
             copy["rules_rw"], rules, copy["rules_fr"], closes_at, time.time(), start,
             start + 6 * 60 * 60, start + 48 * 60 * 60,
             "Trading pauses for postponement; an exchange operator must reopen after the provider confirms a new start. "
             "Void if the game is not played within 48 hours of its scheduled start.",
             "Use the final score shown by NBA.com; a later correction requires a new two-operator review.",
             "A cancelled game is halted and can only be reopened by an exchange operator; otherwise void under the 48-hour rule.",
             int(game_id), labels["en"], labels["rw"], labels["fr"],
             copy["yes_label_en"], copy["yes_label_fr"], copy["yes_label_rw"],
             copy["no_label_en"], copy["no_label_fr"], copy["no_label_rw"],
             copy["yes_condition_en"], copy["yes_condition_fr"], copy["yes_condition_rw"],
             copy["no_condition_en"], copy["no_condition_fr"], copy["no_condition_rw"])
        ).lastrowid
        now = time.time()
        for locale in db.LOCALES:
            reviewed = int(locale != "rw")
            for content in ("title", "rules"):
                con.execute(
                    "INSERT INTO translation_reviews (locale,content_key,reviewed,updated) "
                    "VALUES (?,?,?,?)",
                    (locale, f"market.{market_id}.{content}", reviewed, now))
        con.execute(
            "INSERT INTO market_links (market_id,entity_type,entity_id,outcome) "
            "VALUES (?,'game',?,'home')", (market_id, game_id))
        lifecycle.audit(con, market_id, "nba-game-market-drafted", None, "draft",
                        details={"game_id": game_id, "event_id": parent_event_id, "provider_ref": game["provider_ref"]})
        auto_publish_nba_market(con, game, market_id)
        return market_id

    def auto_publish_nba_market(con, game, market_id, now=None):
        now = time.time() if now is None else now
        start = game_timestamp(game["start_time"])
        if s.mode != "play" or game["status"] not in ("upcoming", "scheduled") \
                or start is None or start <= now \
                or engine.nba_game_halted(game["status"], game["status_text"]):
            return False
        market = con.execute(
            "SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
        if not market or market["status"] != "draft":
            return False
        if any(not (market[f] or "").strip() for f in WORDING_FIELDS):
            home, away = game_team_names(game)
            if not home or not away:
                return False
            copy = nba_market_copy(home, away)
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
                (copy["yes_label_en"], copy["yes_label_fr"], copy["yes_label_rw"],
                 copy["no_label_en"], copy["no_label_fr"], copy["no_label_rw"],
                 copy["yes_condition_en"], copy["yes_condition_fr"], copy["yes_condition_rw"],
                 copy["no_condition_en"], copy["no_condition_fr"], copy["no_condition_rw"],
                 market_id),
            )
        configure_nba_market_maker(con, market_id, 50)
        con.execute(
            "UPDATE markets SET status='open', "
            "open_at=CASE WHEN open_at IS NULL OR open_at<=0 THEN ? ELSE open_at END "
            "WHERE id=? AND status='draft'",
            (now, market_id),
        )
        lifecycle.audit(
            con, market_id, "nba-game-market-auto-published", "draft", "open",
            details={"game_id": game["id"], "fair_price": 50,
                     "start_time": game["start_time"]})
        enabled = con.execute(
            "SELECT value FROM meta WHERE key='liquidity_bot_enabled'").fetchone()
        if enabled and enabled["value"] == "1":
            engine.refresh_liquidity(con, market_id, s.fee_per_contract)
        return True

    def lifecycle_tick(con):
        with db.tx(con):
            lifecycle.process_due(con, s.dispute_window_seconds)

    def market_scope(con, market_id):
        market = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
        if not market:
            raise HTTPException(404, "No such market")
        event = con.execute("SELECT * FROM events WHERE id=?", (market["event_id"],)).fetchone() \
            if market["event_id"] is not None else None
        if event and event["mutually_exclusive"]:
            ids = [row["id"] for row in con.execute(
                "SELECT id FROM markets WHERE event_id=?", (event["id"],)).fetchall()]
        else:
            ids = [market_id]
        return market, event, ids

    def has_traded(con, user_id, market_ids):
        placeholders = ",".join("?" for _ in market_ids)
        return bool(con.execute(
            f"SELECT 1 FROM trades t JOIN orders o ON o.id=t.taker_order OR o.id=t.maker_order "
            f"WHERE o.user_id=? AND o.market_id IN ({placeholders}) LIMIT 1",
            [user_id, *market_ids]).fetchone())

    def has_position(con, user_id, market_ids):
        placeholders = ",".join("?" for _ in market_ids)
        return bool(con.execute(
            f"SELECT 1 FROM positions WHERE user_id=? AND market_id IN ({placeholders}) "
            "AND (yes>0 OR no>0) LIMIT 1", [user_id, *market_ids]).fetchone())

    def process_connectors_and_webhooks(db_path):
        con = db.connect(db_path)
        try:
            connectors.process_due(con, s.connector_secret_key)
            connectors.process_webhook_deliveries(con, s.connector_secret_key)
        finally:
            con.close()

    def throttle(key, limit=8, window=300):
        if cache.backend_name == "redis":
            if not cache.check_rate_limit(key, limit=limit, window_seconds=window):
                raise HTTPException(429, "Too many attempts. Try again in a few minutes.")
            return
        q = attempts[key]
        while q and q[0] < time.time() - window:
            q.popleft()
        if len(q) >= limit:
            raise HTTPException(429, "Too many attempts. Try again in a few minutes.")
        q.append(time.time())

    def may_play(user, con, market_id=None):
        """Gate for anything that puts more money at risk."""
        emergency = con.execute(
            "SELECT value FROM meta WHERE key='trading_emergency_stop'").fetchone()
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
                (market_id,)).fetchone()
            if link:
                if link["void_due"] or (link["latest_determination_at"] is not None
                                        and link["latest_determination_at"] <= time.time()):
                    raise HTTPException(
                        403, "Trading is closed at the 48-hour game-result deadline")
                if link["market_status"] != "open":
                    raise HTTPException(403, "This game market is not open for trading")
                if engine.nba_game_halted(link["status"], link["status_text"]):
                    raise HTTPException(
                        403, "Trading is halted for a postponed or cancelled game; an exchange operator must reopen it")
                if link["status"] == "live":
                    if not engine.nba_game_quote_allowed(con, market_id):
                        if not link["last_updated"] or time.time() - link["last_updated"] > 45:
                            raise HTTPException(403, "Live data is stale; trading is paused")
                        if re.search(r"\b(?:overtime|ot)\b",
                                     (link["status_text"] or "") + " " +
                                     (link["live_minute"] or ""), re.IGNORECASE):
                            raise HTTPException(403, "Trading is closed during overtime")
                        raise HTTPException(
                            403, "Trading is paused in the final two minutes or while the fourth-quarter clock is unavailable")
                elif link["status"] in ("upcoming", "scheduled"):
                    tipoff = game_timestamp(link["start_time"])
                    if tipoff is None or tipoff <= time.time():
                        raise HTTPException(
                            403, "Trading is paused until the source confirms the game is live")
                else:
                    raise HTTPException(403, "Trading is closed for this game")
        if market_id is not None and s.mode == "real":
            eligible_row = con.execute(
                "SELECT real_money_eligible FROM markets WHERE id=?", (market_id,)
            ).fetchone()
            if eligible_row and not eligible_row["real_money_eligible"]:
                raise HTTPException(
                    403, "This market is currently restricted to play-money mode pending legal approval")
        if s.mode == "real" and user["kyc_status"] != "verified":
            raise HTTPException(403, "Verify your national ID first")

    def enforce_position_limit(con, user_id, market_id, qty, side=None):
        limit = con.execute(
            "SELECT position_limit FROM risk_limits "
            "WHERE user_id=? AND market_id=?", (user_id, market_id)).fetchone()
        game = con.execute(
            "SELECT g.status FROM market_links ml JOIN games g ON g.id=ml.entity_id "
            "WHERE ml.market_id=? AND ml.entity_type='game'",
            (market_id,)).fetchone()
        max_position = limit["position_limit"] if limit else None
        live_game = bool(game and game["status"] == "live")
        if live_game:
            configured = con.execute(
                "SELECT value FROM meta WHERE key='nba_live_position_limit'").fetchone()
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
                    (user_id, market_id, side)).fetchone()[0]
            # Never block reducing/closing an opposite-side holding, even above the cap.
            if held_same + resting_same + qty <= held_opp:
                return
            projected = held_same + resting_same + qty - held_opp
        else:
            current = pos["yes"] + pos["no"]
            resting = 0
            if live_game:
                resting = con.execute(
                    "SELECT COALESCE(SUM(remaining),0) FROM orders "
                    "WHERE user_id=? AND market_id=? AND status='open'",
                    (user_id, market_id)).fetchone()[0]
            projected = current + resting + qty
        if projected > max_position:
            message = ("This trade exceeds the live-game position limit"
                       if live_game
                       else "This trade exceeds your per-market position limit")
            raise HTTPException(403, message)

    def start_session(con, response, user_id, admin_2fa=False, request=None) -> str:
        token = secrets.token_urlsafe(32)
        now = time.time()
        ua = ""
        ip = ""
        if request is not None:
            ua = (request.headers.get("user-agent") or "")[:256]
            ip = client_ip(request)[:64]
        con.execute(
            "INSERT INTO sessions "
            "(token_hash,user_id,expires,admin_2fa_verified,admin_2fa_verified_at,created,user_agent,ip) "
            "VALUES (?,?,?,?,?,?,?,?)",
            (sha(token), user_id, now + 7 * 86400, int(admin_2fa), now if admin_2fa else None, now, ua, ip))
        _set_app_cookie(response, request, "session", token, httponly=True, max_age=7 * 86400)
        return token

    def _request_is_https(request: Request | None) -> bool:
        if s.cookie_secure:
            return True
        if request is None:
            return False
        if request.url.scheme == "https":
            return True
        proto = request.headers.get("x-forwarded-proto", "").split(",")[0].strip().lower()
        if proto == "https":
            return True
        origin = request.headers.get("origin", "").strip().lower()
        if origin.startswith("https://"):
            return True
        referer = request.headers.get("referer", "").strip().lower()
        return referer.startswith("https://")

    def _set_app_cookie(
        response: Response,
        request: Request | None,
        name: str,
        value: str,
        *,
        httponly: bool,
        max_age: int,
    ):
        is_https = _request_is_https(request)
        response.set_cookie(
            name,
            value,
            httponly=httponly,
            samesite="none" if is_https else "lax",
            secure=is_https,
            max_age=max_age,
        )
        if is_https:
            prefix = f"{name}=".encode("latin-1")
            updated = []
            for k, v in response.raw_headers:
                if (
                    k.lower() == b"set-cookie"
                    and v.startswith(prefix)
                    and b"partitioned" not in v.lower()
                ):
                    v = v + b"; Partitioned"
                updated.append((k, v))
            response.raw_headers[:] = updated

    # ---------- public ----------
    @app.get("/api/csrf")
    def csrf(request: Request, response: Response):
        bearer = _extract_bearer_token(request)
        if bearer:
            return {"token": _bearer_csrf_token(bearer)}
        token = secrets.token_urlsafe(32)
        _set_app_cookie(response, request, "csrf", token, httponly=False, max_age=7 * 86400)
        return {"token": token}

    @app.get("/api/config")
    def config(con=Depends(conn)):
        logos = con.execute(
            "SELECT value FROM meta WHERE key='logos_enabled'").fetchone()
        return {
            "mode": s.mode,
            "fee": s.fee_per_contract,
            "licence": s.licence_reference,
            "brand": {
                "name": branding.BRAND["name"],
                "default_locale": branding.BRAND["defaultLocale"],
                "locales": branding.BRAND["locales"],
                "logo": {
                    "light": "/brand-logo/lockup-light.svg",
                    "dark": "/brand-logo/lockup-dark.svg",
                },
            },
            "logos_enabled": logos["value"] == "1" if logos else True,
        }

    @app.get("/api/nba/games")
    def nba_games(date: str = "", user=Depends(current), con=Depends(conn)):
        rows = con.execute(
            "SELECT * FROM games WHERE sport='basketball' "
            "AND league='national-basketball-association' ORDER BY start_time,id").fetchall()
        games = []
        published_updated = []
        now = time.time()
        for row in rows:
            start = row["start_time"]
            if date:
                ts = game_timestamp(start)
                if ts is not None and ts > 1e12:
                    ts = ts / 1000.0
                if (ts is None or
                        dt.datetime.fromtimestamp(ts, tz=dt.timezone.utc).date().isoformat() != date):
                    continue
            linked = con.execute(
                "SELECT m.* FROM market_links ml JOIN markets m ON m.id=ml.market_id "
                "WHERE ml.entity_type='game' AND ml.entity_id=? AND m.status<>'draft' "
                "ORDER BY ml.id LIMIT 1", (row["id"],)).fetchone()
            if not linked:
                continue
            age = now - (row["last_updated"] or 0)
            freshness = row["freshness"] if row["freshness"] == "final" else (
                "unavailable" if not row["last_updated"] else (
                "stale" if age > (45 if row["status"] == "live" else 900) else "fresh")
            )
            maker = con.execute(
                "SELECT fair_price FROM market_makers WHERE market_id=?",
                (linked["id"],)).fetchone()
            published_updated.append(row["last_updated"] or 0)
            games.append({
                "id": row["id"], "provider_id": row["provider_id"],
                "provider_ref": row["provider_ref"], "status": row["status"],
                "status_text": row["status_text"], "start_time": start,
                "home_score": row["home_score"], "away_score": row["away_score"],
                "live_minute": row["live_minute"],
                "periods": json.loads(row["periods_json"]) if row["periods_json"] else None,
                "home_team_name": row["home_team_name"], "away_team_name": row["away_team_name"],
                "venue": row["venue"], "last_updated": row["last_updated"],
                "freshness": freshness,
                "market": market_view(con, linked),
                "market_draft": False,
                "market_fair_price": maker["fair_price"] if maker else None,
            })
        return {"games": games,
                "last_updated": max(published_updated or [0]),
                "attribution": sportscore.ATTRIBUTION}

    @app.get("/api/nba/games/{game_id}")
    def nba_game(game_id: int, user=Depends(current), con=Depends(conn)):
        row = con.execute(
            "SELECT * FROM games WHERE id=? AND sport='basketball' "
            "AND league='national-basketball-association'", (game_id,)).fetchone()
        if not row:
            raise HTTPException(404, "No such NBA game")
        linked = con.execute(
            "SELECT m.* FROM market_links ml JOIN markets m ON m.id=ml.market_id "
            "WHERE ml.entity_type='game' AND ml.entity_id=? AND m.status<>'draft' "
            "ORDER BY ml.id LIMIT 1", (row["id"],)).fetchone()
        if not linked:
            raise HTTPException(404, "No published market for this NBA game")
        age = time.time() - (row["last_updated"] or 0)
        freshness = row["freshness"] if row["freshness"] == "final" else (
            "unavailable" if not row["last_updated"] else (
                "stale" if age > (45 if row["status"] == "live" else 900) else "fresh"))
        maker = con.execute(
            "SELECT fair_price FROM market_makers WHERE market_id=?",
            (linked["id"],)).fetchone()
        return {
            "id": row["id"], "provider_id": row["provider_id"],
            "provider_ref": row["provider_ref"], "status": row["status"],
            "status_text": row["status_text"], "start_time": row["start_time"],
            "home_score": row["home_score"], "away_score": row["away_score"],
            "live_minute": row["live_minute"],
            "home_team_name": row["home_team_name"], "away_team_name": row["away_team_name"],
            "venue": row["venue"],
            "periods": json.loads(row["periods_json"]) if row["periods_json"] else None,
            "box_score": json.loads(row["box_score_json"]) if row["box_score_json"] else None,
            "last_updated": row["last_updated"], "freshness": freshness,
            "market": market_view(con, linked),
            "market_draft": False,
            "market_fair_price": maker["fair_price"] if maker else None,
            "attribution": sportscore.ATTRIBUTION,
        }

    @app.get("/api/nba/standings")
    def nba_standings(user=Depends(current), con=Depends(conn)):
        row = con.execute(
            "SELECT * FROM standings WHERE sport='basketball' "
            "ORDER BY updated DESC LIMIT 1").fetchone()
        if not row:
            return {"tables": [], "last_updated": None, "freshness": "unavailable",
                    "attribution": sportscore.ATTRIBUTION}
        age = time.time() - row["updated"]
        return {"tables": json.loads(row["payload"]), "last_updated": row["updated"],
                "freshness": "stale" if age > 86400 else "fresh",
                "attribution": sportscore.ATTRIBUTION}

    @app.get("/api/rpl/matches")
    def rpl_matches(user=Depends(current), con=Depends(conn)):
        rows = con.execute(
            "SELECT * FROM games WHERE sport='football' "
            "AND league='rwanda-premier-league' ORDER BY start_time,id"
        ).fetchall()
        matches = []
        published_updated = []
        for row in rows:
            linked_rows = con.execute(
                "SELECT ml.outcome AS outcome_key, m.* FROM market_links ml "
                "JOIN markets m ON m.id=ml.market_id "
                "WHERE ml.entity_type='game' AND ml.entity_id=? AND m.status<>'draft' "
                "ORDER BY ml.id",
                (row["id"],),
            ).fetchall()
            if not linked_rows:
                continue
            markets_out = []
            for lr in linked_rows:
                mv = market_view(con, lr)
                mv["outcome_key"] = lr["outcome_key"]
                markets_out.append(mv)
            published_updated.append(row["last_updated"] or 0)
            matches.append({
                "id": row["id"],
                "provider_ref": row["provider_ref"],
                "season": row["season"],
                "matchweek": row["matchweek"],
                "status": row["status"],
                "status_text": row["status_text"],
                "start_time": row["start_time"],
                "home_team_name": row["home_team_name"],
                "away_team_name": row["away_team_name"],
                "home_score": row["home_score"],
                "away_score": row["away_score"],
                "regulation_only": bool(row["regulation_only"]),
                "last_updated": row["last_updated"],
                "markets": markets_out,
            })
        return {
            "matches": matches,
            "last_updated": max(published_updated or [0]),
            "attribution": sportscore.ATTRIBUTION,
            "official_source": rpl_official.FIXTURES_URL,
        }

    @app.get("/api/health")
    def health(response: Response, con=Depends(conn)):
        result = db.health(con)
        cache_health = cache.health()
        pg_health = pg.health() if pg.is_configured() else {"backend": "postgres", "configured": False, "ok": False}
        sources_rows = con.execute(
            "SELECT health, COUNT(*) AS cnt FROM data_sources GROUP BY health"
        ).fetchall()
        source_counts = {row["health"]: row["cnt"] for row in sources_rows}
        if not result["ok"]:
            response.status_code = 503
        worker_health = worker.get_worker_health(con)
        overall_ok = bool(result["ok"]) and worker_health["worker_status"] != "degraded"
        return {"status": "healthy" if overall_ok else "degraded",
                "database": result,
                "cache": cache_health,
                "postgres": pg_health,
                "worker_embedded": worker_health["embedded_worker_enabled"],
                "worker": worker_health,
                "data_sources": {
                    "total": sum(source_counts.values()),
                    "healthy": source_counts.get("healthy", 0),
                    "error": source_counts.get("error", 0),
                },
                "capabilities": sms.delivery_capabilities(
                    s.sms_provider, s.mode, s.expose_demo_codes
                )}

    def market_view(con, m):
        b = engine.book(con, m["id"])
        now = time.time()
        since_24h = now - 86400
        last = con.execute("SELECT yes_price FROM trades WHERE market_id=? ORDER BY id DESC LIMIT 1",
                           (m["id"],)).fetchone()
        volume = con.execute("SELECT COALESCE(SUM(qty),0) FROM trades WHERE market_id=?",
                             (m["id"],)).fetchone()[0]
        bot_volume = con.execute(
            "SELECT COALESCE(SUM(t.qty),0) FROM trades t "
            "JOIN orders o1 ON o1.id=t.taker_order "
            "JOIN orders o2 ON o2.id=t.maker_order "
            "JOIN users u1 ON u1.id=o1.user_id "
            "JOIN users u2 ON u2.id=o2.user_id "
            "WHERE t.market_id=? AND (u1.is_bot=1 OR u2.is_bot=1)",
            (m["id"],)).fetchone()[0]
        human_volume = max(0, volume - bot_volume)
        volume_24h = con.execute(
            "SELECT COALESCE(SUM(qty),0) FROM trades WHERE market_id=? AND created>=?",
            (m["id"], since_24h)).fetchone()[0]
        ref_24h = con.execute(
            "SELECT yes_price FROM trades WHERE market_id=? AND created>=? ORDER BY id ASC LIMIT 1",
            (m["id"], since_24h)).fetchone()
        price_change_24h = (
            (last[0] - ref_24h[0]) if (last is not None and ref_24h is not None) else 0
        )
        status = "closed" if m["status"] == "open" and m["closes_at"] <= now else m["status"]
        m_keys = set(m.keys())
        event = con.execute(
            "SELECT * FROM events WHERE id=?", (m["event_id"],)
        ).fetchone() if m["event_id"] is not None else None
        link = con.execute(
            "SELECT * FROM market_links WHERE market_id=? ORDER BY id LIMIT 1",
            (m["id"],),
        ).fetchone()
        linked_game_id = (
            m["game_id"] if "game_id" in m_keys and m["game_id"] is not None
            else (link["entity_id"] if link and link["entity_type"] == "game" else None)
        )
        game_row = con.execute(
            "SELECT id,sport,league,status,status_text,start_time,venue,home_team_name,away_team_name,"
            "home_score,away_score,live_minute,matchweek,season,provider_ref FROM games WHERE id=?",
            (linked_game_id,),
        ).fetchone() if linked_game_id is not None else None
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
                    outcome_key, game_row["home_team_name"], game_row["away_team_name"]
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
        unit_val = market_events.unit_for_series(
            series_code, link["unit"] if link and "unit" in link_keys else None
        ) or None
        period_val = link["period"] if link and "period" in link_keys else None
        release_type_val = link["release_type"] if link and "release_type" in link_keys else None

        has_yes_bid = bool(b["yes"])
        has_no_bid = bool(b["no"])
        book_state = (
            "two_sided" if (has_yes_bid and has_no_bid)
            else "one_sided" if (has_yes_bid or has_no_bid)
            else "empty"
        )
        raw_open_at = m["open_at"] if "open_at" in m_keys else None
        normalized_open_at = raw_open_at if (raw_open_at is not None and raw_open_at > 0) else None
        created_at = m["created"] if "created" in m_keys else None
        history_rows = con.execute(
            "SELECT yes_price, created FROM trades WHERE market_id=? ORDER BY id DESC LIMIT 120",
            (m["id"],),
        ).fetchall()

        return {**{k: m[k] for k in (
                    "id", "event_id", "category", "title", "title_rw", "title_en", "title_fr",
                    "rules", "rules_rw", "rules_en", "rules_fr", "source", "closes_at",
                    "expected_publication_at", "latest_determination_at",
                    "delay_policy", "revision_policy", "cancellation_policy", "void_due",
                    "outcome", "evidence")},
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
                "game": ({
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
                } if game_row else None),
                "status": status,
                "max_order_size": (int(m["max_order_size"]) if "max_order_size" in m_keys and m["max_order_size"] else None),
                "volume": volume,
                "human_volume": human_volume,
                "bot_volume": bot_volume,
                "volume_24h": volume_24h,
                "price_change_24h": price_change_24h,
                "last": last[0] if last else None,
                "history": [[r["created"], r["yes_price"]] for r in reversed(history_rows)],
                "book_state": book_state,
                **_market_wording_meta(m),
                # cheapest price available right now = 100 - best bid on the other side
                "best_yes_bid": b["yes"][0][0] if b["yes"] else None,
                "best_no_bid": b["no"][0][0] if b["no"] else None,
                "ask_yes": 100 - b["no"][0][0] if b["no"] else None,
                "ask_no": 100 - b["yes"][0][0] if b["yes"] else None,
                "midpoint_yes": (
                    round((b["yes"][0][0] + (100 - b["no"][0][0])) / 2)
                    if b["yes"] and b["no"] else None
                )}

    @app.get("/api/markets")
    def list_markets(
        q: str = "",
        category: str = "",
        status: str = "",
        sort: str = "",
        limit: int | None = None,
        offset: int = 0,
        user=Depends(current),
        con=Depends(conn),
    ):
        clauses = ["status<>'draft'"]
        args = []
        if category and category.lower() != "all":
            clauses.append("LOWER(category)=LOWER(?)")
            args.append(category.strip())
        if status and status.lower() != "all":
            clauses.append("status=?")
            args.append(status.strip().lower())
        if q.strip():
            like = f"%{q.strip()}%"
            clauses.append(
                "(title LIKE ? OR title_rw LIKE ? OR title_en LIKE ? OR title_fr LIKE ? "
                "OR rules LIKE ? OR source LIKE ?)"
            )
            args.extend([like, like, like, like, like, like])
        where_sql = " AND ".join(clauses)
        order_sql = "ORDER BY status, closes_at"
        if sort == "newest":
            order_sql = "ORDER BY created DESC, id DESC"
        elif sort == "closing":
            order_sql = "ORDER BY closes_at ASC, id ASC"
        rows = con.execute(
            f"SELECT * FROM markets WHERE {where_sql} {order_sql}", args
        ).fetchall()
        items = [market_view(con, m) for m in rows]
        if sort == "volume":
            items.sort(key=lambda m: m["volume"], reverse=True)
        elif sort == "trending":
            items.sort(key=lambda m: (m["volume_24h"], m["volume"]), reverse=True)
        offset = max(0, offset)
        if limit is not None:
            limit = max(1, min(200, limit))
            items = items[offset:offset + limit]
        elif offset:
            items = items[offset:]
        return items

    _BROWSE_VALID_STATUS = {"all", "open", "closed"}
    _BROWSE_VALID_SORT = {"trending", "volatile", "new", "closing", "volume", "fifty"}
    _BROWSE_VALID_FREQ = {"all", "15m", "hourly", "daily", "weekly", "monthly", "quarterly", "annual"}

    def _infer_frequency(meta_json: str | None, ev_meta_json: str | None, title_en: str | None, period: str | None) -> str:
        for raw in (meta_json, ev_meta_json):
            if not raw:
                continue
            try:
                parsed = json.loads(raw)
                freq = str(parsed.get("frequency") or "").strip().lower()
                if freq in _BROWSE_VALID_FREQ and freq != "all":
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

    @app.get("/api/markets/browse")
    def browse_markets(
        q: str = "",
        category: str = "",
        status: str = "open",
        sort: str = "trending",
        reverse: bool = False,
        hide_sports: bool = False,
        frequency: str = "all",
        limit: int = 12,
        offset: int = 0,
        user=Depends(current),
        con=Depends(conn),
    ):
        status_norm = (status or "open").strip().lower()
        if status_norm not in _BROWSE_VALID_STATUS:
            raise HTTPException(400, "Invalid status filter")
        sort_norm = (sort or "trending").strip().lower()
        if sort_norm not in _BROWSE_VALID_SORT:
            raise HTTPException(400, "Invalid sort option")
        freq_norm = (frequency or "all").strip().lower()
        if freq_norm not in _BROWSE_VALID_FREQ:
            raise HTTPException(400, "Invalid frequency filter")

        limit_clamped = max(1, min(60, int(limit)))
        offset_clamped = max(0, int(offset))
        now = time.time()
        since_24h = now - 86400

        clauses = ["m.status<>'draft'"]
        args: list[Any] = [since_24h]
        if category and category.strip().lower() != "all":
            clauses.append("LOWER(m.category)=LOWER(?)")
            args.append(category.strip())
        if hide_sports:
            clauses.append("LOWER(m.category)<>'sports'")
        if status_norm == "open":
            clauses.append("m.status='open' AND m.closes_at>?")
            args.append(now)
        elif status_norm == "closed":
            clauses.append("(m.status<>'open' OR m.closes_at<=?)")
            args.append(now)
        if q.strip():
            like = f"%{q.strip()}%"
            clauses.append(
                "(m.title LIKE ? OR m.title_rw LIKE ? OR m.title_en LIKE ? OR m.title_fr LIKE ? "
                "OR m.rules LIKE ? OR m.source LIKE ? OR COALESCE(e.title_en,'') LIKE ? "
                "OR COALESCE(e.title,'') LIKE ?)"
            )
            args.extend([like, like, like, like, like, like, like, like])

        where_sql = " AND ".join(clauses)
        # Lightweight aggregate query so we only hydrate market_view() for the requested page
        summary_rows = con.execute(
            f"""
            SELECT
                m.id,
                m.event_id,
                m.category,
                m.title_en,
                m.closes_at,
                m.created,
                m.metadata_json,
                e.metadata_json AS ev_metadata_json,
                (SELECT ml.period FROM market_links ml WHERE ml.market_id=m.id ORDER BY ml.id LIMIT 1) AS period,
                COALESCE(t.total_vol, 0) AS total_vol,
                COALESCE(t.vol_24h, 0) AS vol_24h,
                COALESCE(t.max_p - t.min_p, 0) AS price_range,
                (SELECT tr.yes_price FROM trades tr WHERE tr.market_id=m.id ORDER BY tr.id DESC LIMIT 1) AS last_price
            FROM markets m
            LEFT JOIN events e ON e.id = m.event_id
            LEFT JOIN (
                SELECT
                    market_id,
                    SUM(qty) AS total_vol,
                    SUM(CASE WHEN created>=? THEN qty ELSE 0 END) AS vol_24h,
                    MAX(yes_price) AS max_p,
                    MIN(yes_price) AS min_p
                FROM trades
                GROUP BY market_id
            ) t ON t.market_id = m.id
            WHERE {where_sql}
            """,
            args,
        ).fetchall()

        groups: dict[str, dict[str, Any]] = {}
        for row in summary_rows:
            if freq_norm != "all":
                inferred = _infer_frequency(
                    row["metadata_json"],
                    row["ev_metadata_json"],
                    row["title_en"],
                    row["period"],
                )
                if inferred != freq_norm:
                    continue
            ev_id = row["event_id"]
            gkey = f"ev:{ev_id}" if ev_id is not None else f"m:{row['id']}"
            last_p = row["last_price"] if row["last_price"] is not None else 50
            g = groups.get(gkey)
            if g is None:
                groups[gkey] = {
                    "group_key": gkey,
                    "event_id": ev_id,
                    "market_ids": [int(row["id"])],
                    "total_vol": int(row["total_vol"] or 0),
                    "vol_24h": int(row["vol_24h"] or 0),
                    "max_range": int(row["price_range"] or 0),
                    "max_created": float(row["created"] or 0),
                    "min_closes": float(row["closes_at"] or 0),
                    "best_fifty_dist": abs(int(last_p) - 50),
                }
            else:
                g["market_ids"].append(int(row["id"]))
                g["total_vol"] += int(row["total_vol"] or 0)
                g["vol_24h"] += int(row["vol_24h"] or 0)
                g["max_range"] = max(g["max_range"], int(row["price_range"] or 0))
                g["max_created"] = max(g["max_created"], float(row["created"] or 0))
                g["min_closes"] = min(g["min_closes"], float(row["closes_at"] or 0))
                g["best_fifty_dist"] = min(g["best_fifty_dist"], abs(int(last_p) - 50))

        ordered = list(groups.values())
        if sort_norm == "volume":
            ordered.sort(key=lambda g: (g["total_vol"], g["vol_24h"]), reverse=True)
        elif sort_norm == "volatile":
            ordered.sort(key=lambda g: (g["max_range"], g["vol_24h"], g["total_vol"]), reverse=True)
        elif sort_norm == "new":
            ordered.sort(key=lambda g: (g["max_created"], g["market_ids"][0]), reverse=True)
        elif sort_norm == "closing":
            ordered.sort(key=lambda g: (g["min_closes"], g["market_ids"][0]))
        elif sort_norm == "fifty":
            ordered.sort(key=lambda g: (g["best_fifty_dist"], -g["total_vol"]))
        else:  # trending
            ordered.sort(key=lambda g: (g["vol_24h"], g["total_vol"], g["max_created"]), reverse=True)

        if reverse:
            ordered.reverse()

        total = len(ordered)
        page_groups = ordered[offset_clamped:offset_clamped + limit_clamped]
        has_more = (offset_clamped + len(page_groups)) < total

        items_out: list[dict[str, Any]] = []
        for g in page_groups:
            ids = g["market_ids"]
            placeholders = ",".join("?" for _ in ids)
            m_rows = con.execute(
                f"SELECT * FROM markets WHERE id IN ({placeholders}) ORDER BY id",
                ids,
            ).fetchall()
            m_views = [market_view(con, mr) for mr in m_rows]
            m_views.sort(key=_event_sort_key)
            ev_obj = None
            if g["event_id"] is not None:
                ev_row = con.execute("SELECT * FROM events WHERE id=?", (g["event_id"],)).fetchone()
                if ev_row:
                    ev_keys = set(ev_row.keys())
                    meta_raw = ev_row["metadata_json"] if "metadata_json" in ev_keys else None
                    try:
                        meta_obj = json.loads(meta_raw) if meta_raw else {}
                    except Exception:
                        meta_obj = {}
                    ev_obj = {
                        **{k: ev_row[k] for k in (
                            "id", "category", "title", "title_rw", "title_en", "title_fr",
                            "description", "description_rw", "description_en", "description_fr")},
                        "mutually_exclusive": bool(ev_row["mutually_exclusive"]),
                        "source_key": ev_row["source_key"] if "source_key" in ev_keys else None,
                        "event_kind": ev_row["event_kind"] if "event_kind" in ev_keys else "group",
                        "external_ref": ev_row["external_ref"] if "external_ref" in ev_keys else None,
                        "starts_at": ev_row["starts_at"] if "starts_at" in ev_keys else None,
                        "metadata": meta_obj,
                        "markets": [],
                    }
            if m_views:
                items_out.append({
                    "group_key": g["group_key"],
                    "event": ev_obj,
                    "markets": m_views,
                    "primary_market_id": m_views[0]["id"],
                    "total_volume": sum(int(x.get("volume") or 0) for x in m_views),
                })

        return {
            "items": items_out,
            "total": total,
            "limit": limit_clamped,
            "offset": offset_clamped,
            "has_more": has_more,
        }

    @app.get("/api/v1/markets")
    def partner_markets(key=Depends(api_key_auth), con=Depends(conn)):
        rows = con.execute(
            "SELECT * FROM markets WHERE status<>'draft' ORDER BY status, closes_at"
        ).fetchall()
        return [market_view(con, row) for row in rows]

    @app.get("/api/v1/markets/{market_id}")
    def partner_market(market_id: int, key=Depends(api_key_auth), con=Depends(conn)):
        row = con.execute(
            "SELECT * FROM markets WHERE id=? AND status<>'draft'", (market_id,)
        ).fetchone()
        if not row:
            raise HTTPException(404, "No such market")
        return market_view(con, row)

    def _event_sort_key(mv: dict[str, Any]) -> tuple[int, float, int]:
        okey = str(mv.get("outcome_key") or "").lower()
        order_map = {"home": 0, "home_win": 0, "draw": 1, "away": 2, "away_win": 2, "moneyline": 0}
        if okey in order_map:
            return (0, float(order_map[okey]), int(mv["id"]))
        thr = mv.get("threshold_value")
        if thr is not None:
            return (1, float(thr), int(mv["id"]))
        return (2, 0.0, int(mv["id"]))

    def _serialize_event(con, event_row) -> dict[str, Any]:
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
        markets_out.sort(key=_event_sort_key)
        return {
            **{k: event_row[k] for k in (
                "id", "category", "title", "title_rw", "title_en", "title_fr",
                "description", "description_rw", "description_en", "description_fr")},
            "mutually_exclusive": bool(event_row["mutually_exclusive"]),
            "source_key": event_row["source_key"] if "source_key" in ev_keys else None,
            "event_kind": event_row["event_kind"] if "event_kind" in ev_keys else "group",
            "external_ref": event_row["external_ref"] if "external_ref" in ev_keys else None,
            "starts_at": event_row["starts_at"] if "starts_at" in ev_keys else None,
            "metadata": meta_obj,
            "markets": markets_out,
        }

    @app.get("/api/events")
    def list_events(user=Depends(current), con=Depends(conn)):
        events = con.execute("SELECT * FROM events ORDER BY id DESC").fetchall()
        return [_serialize_event(con, event) for event in events]

    @app.get("/api/events/{event_id}")
    def get_event_detail(event_id: int, user=Depends(current), con=Depends(conn)):
        row = con.execute("SELECT * FROM events WHERE id=?", (event_id,)).fetchone()
        if not row:
            raise HTTPException(404, "No such event")
        return _serialize_event(con, row)

    def _require_stream_user(request: Request) -> int:
        token = _extract_session_token(request)
        if not token:
            raise HTTPException(401, "Please sign in")
        con = db.open_connection(s)
        try:
            row = con.execute(
                "SELECT u.id FROM sessions s JOIN users u ON u.id=s.user_id "
                "WHERE s.token_hash=? AND s.expires>?",
                (sha(token), time.time()),
            ).fetchone()
            if not row:
                raise HTTPException(401, "Please sign in")
            return int(row["id"])
        finally:
            con.close()

    @app.get("/api/markets/stream")
    async def market_stream(request: Request):
        _require_stream_user(request)

        async def snapshots():
            while True:
                connection = db.open_connection(s)
                try:
                    rows = connection.execute(
                        "SELECT * FROM markets WHERE status<>'draft' ORDER BY id").fetchall()
                    payload = json.dumps([market_view(connection, row) for row in rows])
                finally:
                    connection.close()
                yield f"event: markets\ndata: {payload}\n\n"
                await asyncio.sleep(5)

        return StreamingResponse(
            snapshots(),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    @app.get("/api/markets/{market_id}")
    def get_market(market_id: int, user=Depends(current), con=Depends(conn)):
        m = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
        if not m:
            raise HTTPException(404, "No such market")
        viewer = user
        is_admin = bool(viewer["is_admin"])
        history = con.execute("SELECT yes_price, created FROM trades WHERE market_id=? "
                              "ORDER BY id DESC LIMIT 200", (market_id,)).fetchall()
        recent_trades = con.execute(
            "SELECT t.id, t.yes_price, t.qty, o.side AS taker_side, t.created "
            "FROM trades t JOIN orders o ON o.id=t.taker_order "
            "WHERE t.market_id=? ORDER BY t.id DESC LIMIT 50",
            (market_id,),
        ).fetchall()
        determination = con.execute(
            "SELECT d.*, p.name AS proposer_name, a.name AS approver_name "
            "FROM determinations d JOIN users p ON p.id=d.proposer_id "
            "LEFT JOIN users a ON a.id=d.approver_id "
            "WHERE d.market_id=? ORDER BY d.id DESC LIMIT 1",
            (market_id,)).fetchone()
        det_out = dict(determination) if determination else None
        if det_out and not is_admin:
            for priv_k in ("proposer_id", "approver_id", "proposer_name", "approver_name"):
                det_out.pop(priv_k, None)
        _, _, market_ids = market_scope(con, market_id)
        viewer_has_traded = bool(
            not is_admin and has_traded(con, viewer["id"], market_ids)
        )
        viewer_disputed = bool(
            not is_admin and con.execute(
                "SELECT 1 FROM disputes WHERE market_id=? AND user_id=? LIMIT 1",
                (market_id, viewer["id"]),
            ).fetchone()
        )
        can_dispute = bool(
            viewer_has_traded
            and not viewer_disputed
            and determination
            and determination["status"] in ("approved", "disputed")
            and determination["dispute_until"] is not None
            and determination["dispute_until"] > time.time()
            and m["status"] in ("determined", "disputed")
        )
        disputes_sql = (
            "SELECT d.*, u.name AS user_name FROM disputes d JOIN users u ON u.id=d.user_id "
            "WHERE d.market_id=?"
        )
        disputes_args = [market_id]
        if not is_admin:
            disputes_sql += " AND d.user_id=?"
            disputes_args.append(viewer["id"])
        disputes_sql += " ORDER BY d.id DESC"
        adjustments_sql = "SELECT * FROM settlement_adjustments WHERE market_id=?"
        adjustments_args = [market_id]
        if not is_admin:
            adjustments_sql += " AND user_id=?"
            adjustments_args.append(viewer["id"])
        adjustments_sql += " ORDER BY id DESC"
        audit = [dict(r) for r in con.execute(
            "SELECT a.*, u.name AS actor_name FROM market_audit a "
            "LEFT JOIN users u ON u.id=a.actor_id WHERE a.market_id=? "
            "ORDER BY a.id DESC LIMIT 50", (market_id,)).fetchall()]
        if not is_admin:
            audit = [{k: row[k] for k in ("id", "action", "from_status", "to_status", "created")}
                     for row in audit]
        clarifications_out = [dict(r) for r in con.execute(
            "SELECT c.*, u.name AS author_name FROM market_clarifications c "
            "JOIN users u ON u.id=c.author_id WHERE c.market_id=? ORDER BY c.id",
            (market_id,)).fetchall()]
        if not is_admin:
            for c_row in clarifications_out:
                c_row.pop("author_id", None)
                c_row["author_name"] = "Exchange Operator"
        open_interest = con.execute(
            "SELECT COALESCE(SUM(yes), 0) FROM positions WHERE market_id=?",
            (market_id,),
        ).fetchone()[0]
        return {**market_view(con, m), "book": engine.book(con, market_id),
                "full_book": engine.book(con, market_id, limit=99),
                "open_interest": int(open_interest or 0),
                "history": [[r["created"], r["yes_price"]] for r in reversed(history)],
                "recent_trades": [dict(r) for r in recent_trades],
                "determination": det_out,
                "viewer_has_traded": viewer_has_traded,
                "viewer_disputed": viewer_disputed,
                "can_dispute": can_dispute,
                "disputes": [dict(r) for r in con.execute(disputes_sql, disputes_args).fetchall()],
                "adjustments": [dict(r) for r in con.execute(
                    adjustments_sql, adjustments_args).fetchall()],
                "clarifications": clarifications_out,
                "audit": audit}

    # ---------- account ----------
    @app.post("/api/register")
    def register(body: Register, request: Request, response: Response, con=Depends(conn)):
        throttle(("register", client_ip(request)), limit=10, window=3600)
        if not body.adult:
            raise HTTPException(400, "You must be 18 or older")
        phone = normalise_phone(body.phone)
        pw = hash_password(body.password)
        with db.tx(con):
            if con.execute("SELECT 1 FROM users WHERE phone=?", (phone,)).fetchone():
                raise HTTPException(400, "That number already has an account")
            uid = con.execute(
                "INSERT INTO users (phone, name, pw_hash, deposit_limit, created) VALUES (?,?,?,?,?)",
                (phone, body.name.strip(), pw, s.daily_deposit_limit, time.time())).lastrowid
            if s.signup_bonus:
                db.post(con, s.signup_bonus, "signup", user_id=uid)
                db.post(con, -s.signup_bonus, "signup", account="external")
            session_token = start_session(con, response, uid, request=request)
        return {"ok": True, "session_token": session_token, "csrf_token": _bearer_csrf_token(session_token)}

    @app.post("/api/login")
    def login(body: Login, request: Request, response: Response, con=Depends(conn)):
        phone = normalise_phone(body.phone)
        throttle(("login", phone))
        throttle(("login-ip", client_ip(request)), limit=30)
        user = con.execute("SELECT * FROM users WHERE phone=?", (phone,)).fetchone()
        if not user or not check_password(body.password, user["pw_hash"]):
            raise HTTPException(401, "Wrong number or password")
        if user["is_admin"]:
            raise HTTPException(403, "Admin accounts must use the admin login")
        session_token = start_session(con, response, user["id"], request=request)
        return {"ok": True, "session_token": session_token, "csrf_token": _bearer_csrf_token(session_token)}

    @app.post("/api/phone-verification/start")
    def start_phone_verification(user=Depends(current), con=Depends(conn)):
        if user["is_admin"]:
            raise HTTPException(403, "Admin accounts cannot use phone verification")
        throttle(("phone-verify", user["phone"]), limit=5, window=3600)
        try:
            sms_adapter = sms.provider(s.sms_provider)
        except sms.SmsNotConfiguredError as exc:
            raise HTTPException(503, f"SMS provider is not configured: {exc}")
        is_fake = isinstance(sms_adapter, sms.FakeSms)
        if is_fake and s.mode != "play":
            raise HTTPException(503, "Real SMS provider is required outside play mode")
        if is_fake and not s.expose_demo_codes:
            raise HTTPException(
                503,
                "Phone verification by SMS is not configured (set SMS_PROVIDER=pindo or africastalking, or EXPOSE_DEMO_CODES=1 in play mode)",
            )
        code = f"{secrets.randbelow(1_000_000):06d}"
        message = f"Your Esekoko verification code is {code}. It expires in 10 minutes."
        try:
            delivery = sms_adapter.send(user["phone"], message)
        except sms.SmsNotConfiguredError as exc:
            raise HTTPException(503, f"SMS provider is not configured: {exc}")
        except Exception as exc:
            raise HTTPException(502, f"Failed to send verification SMS: {exc}")
        with db.tx(con):
            con.execute(
                "UPDATE users SET verification_code_hash=?,verification_expires=? "
                "WHERE id=?",
                (sha(code), time.time() + 600, user["id"]))
        result = {
            "ok": True,
            "provider": delivery.get("provider", s.sms_provider),
            "simulated": bool(delivery.get("simulated", is_fake)),
        }
        if is_fake and s.mode == "play" and s.expose_demo_codes:
            result["code"] = code
        return result

    @app.post("/api/phone-verification/verify")
    def verify_phone(body: PhoneVerification, user=Depends(current), con=Depends(conn)):
        if user["is_admin"]:
            raise HTTPException(403, "Admin accounts cannot use phone verification")
        fresh = con.execute(
            "SELECT verification_code_hash,verification_expires FROM users WHERE id=?",
            (user["id"],)).fetchone()
        if (not fresh["verification_code_hash"]
                or fresh["verification_expires"] <= time.time()
                or not hmac.compare_digest(fresh["verification_code_hash"], sha(body.code))):
            raise HTTPException(409, "Verification code is missing or expired")
        with db.tx(con):
            con.execute(
                "UPDATE users SET phone_verified=1,verification_code_hash=NULL,"
                "verification_expires=NULL WHERE id=?", (user["id"],))
        return {"ok": True}

    @app.post("/api/password-reset/request")
    def password_reset_request(body: PasswordResetRequest, request: Request,
                              con=Depends(conn)):
        phone = normalise_phone(body.phone)
        throttle(("password-reset", phone), limit=5, window=3600)
        try:
            sms_adapter = sms.provider(s.sms_provider)
        except sms.SmsNotConfiguredError as exc:
            raise HTTPException(503, f"SMS provider is not configured: {exc}")
        is_fake = isinstance(sms_adapter, sms.FakeSms)
        if is_fake and s.mode != "play":
            raise HTTPException(503, "Real SMS provider is required outside play mode")
        if is_fake and not s.expose_demo_codes:
            raise HTTPException(
                503,
                "Password reset by SMS is not configured (set SMS_PROVIDER=pindo or africastalking, or EXPOSE_DEMO_CODES=1 in play mode)",
            )
        user = con.execute("SELECT id,is_admin FROM users WHERE phone=?", (phone,)).fetchone()
        if not user or user["is_admin"]:
            return {"ok": True, "provider": s.sms_provider, "simulated": is_fake}
        token = secrets.token_urlsafe(24)
        message = f"Your Esekoko password reset code is {token}. It expires in 15 minutes."
        try:
            delivery = sms_adapter.send(phone, message)
        except sms.SmsNotConfiguredError as exc:
            raise HTTPException(503, f"SMS provider is not configured: {exc}")
        except Exception as exc:
            raise HTTPException(502, f"Failed to send password reset SMS: {exc}")
        with db.tx(con):
            con.execute(
                "UPDATE users SET password_reset_token_hash=?,password_reset_expires=? "
                "WHERE id=?", (sha(token), time.time() + 900, user["id"]))
        result = {
            "ok": True,
            "provider": delivery.get("provider", s.sms_provider),
            "simulated": bool(delivery.get("simulated", is_fake)),
        }
        if is_fake and s.mode == "play" and s.expose_demo_codes:
            result["token"] = token
        return result

    @app.post("/api/password-reset/confirm")
    def password_reset_confirm(body: PasswordResetConfirm, con=Depends(conn)):
        user = con.execute(
            "SELECT id,is_admin,password_reset_token_hash,password_reset_expires "
            "FROM users WHERE password_reset_token_hash=?",
            (sha(body.token.strip()),)).fetchone()
        if user and user["is_admin"]:
            raise HTTPException(403, "Admin accounts cannot use password reset")
        if (not user or not user["password_reset_expires"]
                or user["password_reset_expires"] <= time.time()):
            raise HTTPException(409, "Reset token is missing or expired")
        pw_hash = hash_password(body.password)
        with db.tx(con):
            con.execute(
                "UPDATE users SET pw_hash=?,password_reset_token_hash=NULL,"
                "password_reset_expires=NULL WHERE id=?", (pw_hash, user["id"]))
            con.execute("DELETE FROM sessions WHERE user_id=?", (user["id"],))
        return {"ok": True}

    @app.post("/api/admin/login")
    def admin_login(body: AdminLogin, request: Request, response: Response,
                    con=Depends(conn)):
        phone = normalise_phone(body.phone)
        throttle(("admin-login", phone))
        throttle(("admin-login-ip", client_ip(request)), limit=20)
        user = con.execute("SELECT * FROM users WHERE phone=?", (phone,)).fetchone()
        if (not user or not user["is_admin"]
                or not check_password(body.password, user["pw_hash"])):
            raise HTTPException(401, "Wrong number or password")
        if not user["totp_enabled"] or not user["totp_secret"]:
            session_token = start_session(con, response, user["id"], admin_2fa=False, request=request)
            return {
                "ok": True,
                "role": user["admin_role"],
                "totp_setup_required": True,
                "session_token": session_token,
                "csrf_token": _bearer_csrf_token(session_token),
            }
        if not body.totp_code:
            raise HTTPException(401, "TOTP code required")
        if not verify_totp(user["totp_secret"], body.totp_code):
            raise HTTPException(401, "Wrong TOTP code")
        session_token = start_session(con, response, user["id"], admin_2fa=True, request=request)
        return {
            "ok": True,
            "role": user["admin_role"],
            "session_token": session_token,
            "csrf_token": _bearer_csrf_token(session_token),
        }

    @app.get("/api/admin/me")
    def admin_me(user=Depends(current)):
        if not user["is_admin"]:
            raise HTTPException(403, "Admins only")
        if user["totp_enabled"] and not user["admin_2fa_verified"]:
            raise HTTPException(403, "TOTP verification is required for admin actions")
        return {
            "id": user["id"], "name": user["name"], "phone": user["phone"],
            "role": user["admin_role"], "totp_enabled": bool(user["totp_enabled"]),
            "permissions": rbac.role_capabilities(user["admin_role"]),
            **_step_up_status(user),
        }

    @app.post("/api/admin/totp/setup")
    def totp_setup(user=Depends(admin_totp_bootstrap()), con=Depends(conn)):
        if user["totp_enabled"]:
            raise HTTPException(409, "TOTP is already enabled")
        secret = totp_secret()
        with db.tx(con):
            con.execute("UPDATE users SET totp_secret=? WHERE id=?", (secret, user["id"]))
        uri = ("otpauth://totp/Esekoko:"
               f"{user['phone']}?secret={secret}&issuer=Esekoko")
        return {"secret": secret, "uri": uri}

    @app.post("/api/admin/totp/enable")
    def totp_enable(body: TotpEnable, user=Depends(admin_totp_bootstrap()),
                    con=Depends(conn)):
        if user["totp_enabled"]:
            if not body.replace:
                return {"ok": True, "already_enabled": True}
            if not user["totp_secret"] or not verify_totp(user["totp_secret"], body.code):
                raise HTTPException(401, "Current TOTP code required to replace secret")
            secret = totp_secret()
            with db.tx(con):
                con.execute("UPDATE users SET totp_secret=? WHERE id=?", (secret, user["id"]))
            uri = ("otpauth://totp/Esekoko:"
                   f"{user['phone']}?secret={secret}&issuer=Esekoko")
            return {"ok": True, "replacement_required": True,
                    "secret": secret, "uri": uri}
        if not user["totp_secret"] or not verify_totp(user["totp_secret"], body.code):
            raise HTTPException(401, "Wrong TOTP code")
        with db.tx(con):
            now = time.time()
            con.execute("UPDATE users SET totp_enabled=1 WHERE id=?", (user["id"],))
            con.execute(
                "UPDATE sessions SET admin_2fa_verified=1, admin_2fa_verified_at=? "
                "WHERE user_id=? AND expires>?",
                (now, user["id"], now))
            audit_admin(con, user["id"], "totp-enabled", "admin", user["id"],
                        {"role": user["admin_role"]})
        return {"ok": True}

    @app.post("/api/admin/totp/step-up")
    def totp_step_up(body: TotpStepUp, request: Request,
                     user=Depends(admin_totp_enrolled()), con=Depends(conn)):
        throttle(("admin-step-up", user["id"]), limit=10)
        if not verify_totp(user["totp_secret"], body.code):
            raise HTTPException(401, "Wrong TOTP code")
        token_hash = sha(_extract_session_token(request))
        now = time.time()
        with db.tx(con):
            con.execute(
                "UPDATE sessions SET admin_2fa_verified=1, admin_2fa_verified_at=? "
                "WHERE token_hash=? AND user_id=?",
                (now, token_hash, user["id"]),
            )
            audit_admin(
                con,
                user["id"],
                "totp-step-up-verified",
                "admin",
                user["id"],
                {"role": user["admin_role"]},
            )
        ttl = int(s.admin_step_up_ttl_seconds)
        return {
            "ok": True,
            "admin_2fa_verified_at": now,
            "step_up_valid": True,
            "step_up_expires_at": now + ttl,
            "step_up_ttl_seconds": ttl,
        }

    @app.post("/api/logout")
    def logout(request: Request, response: Response, body: PushUnsubscribe | None = None,
               con=Depends(conn)):
        raw_token = _extract_session_token(request)
        token_hash = sha(raw_token)
        with db.tx(con):
            session = con.execute(
                "SELECT user_id FROM sessions WHERE token_hash=?", (token_hash,)
            ).fetchone()
            if body is not None and session:
                con.execute(
                    "DELETE FROM push_subscriptions WHERE user_id=? AND endpoint=?",
                    (session["user_id"], body.endpoint),
                )
            con.execute("DELETE FROM sessions WHERE token_hash=?", (token_hash,))
        if not raw_token or raw_token == request.cookies.get("session", ""):
            response.delete_cookie("session")
        return {"ok": True}

    @app.get("/api/me")
    def me(user=Depends(current), con=Depends(conn)):
        uid = user["id"]
        if user["is_admin"]:
            return {
                "id": user["id"], "name": user["name"], "phone": user["phone"],
                "balance": 0, "available": 0, "kyc_status": "not_applicable",
                "deposit_limit": 0, "excluded_until": 0, "is_admin": 1,
                "admin_role": user["admin_role"], "phone_verified": 1,
                "positions": [], "orders": [], "history": [], "payments": [],
            }
        positions_raw = con.execute(
            "SELECT p.*, m.title,m.title_rw,m.title_en,m.title_fr,m.status,m.outcome,m.evidence,"
            "m.yes_label_en,m.yes_label_fr,m.yes_label_rw,m.no_label_en,m.no_label_fr,m.no_label_rw,"
            "m.yes_condition_en,m.yes_condition_fr,m.yes_condition_rw,"
            "m.no_condition_en,m.no_condition_fr,m.no_condition_rw,"
            "m.short_label_en,m.short_label_fr,m.short_label_rw "
            "FROM positions p JOIN markets m ON m.id=p.market_id "
            "WHERE p.user_id=? AND (p.yes>0 OR p.no>0)", (uid,)).fetchall()
        positions = []
        for r in positions_raw:
            pd = dict(r)
            yf = pd.get("yes_fee_total")
            nf = pd.get("no_fee_total")
            yc = pd.get("yes_cost_total")
            nc = pd.get("no_cost_total")
            pd["yes_cost_incl_fee"] = (yc + yf) if (yc is not None and yf is not None) else yc
            pd["no_cost_incl_fee"] = (nc + nf) if (nc is not None and nf is not None) else nc
            positions.append(pd)
        orders = con.execute(
            "SELECT o.id,o.market_id,o.side,o.price,o.remaining,o.created,"
            "m.title,m.title_rw,m.title_en,m.title_fr,"
            "m.yes_label_en,m.yes_label_fr,m.yes_label_rw,m.no_label_en,m.no_label_fr,m.no_label_rw,"
            "m.short_label_en,m.short_label_fr,m.short_label_rw "
            "FROM orders o "
            "JOIN markets m ON m.id=o.market_id WHERE o.user_id=? AND o.status='open' ORDER BY o.id DESC",
            (uid,)).fetchall()
        history = con.execute("SELECT amount, kind, created FROM ledger WHERE user_id=? AND account='user' "
                              "ORDER BY id DESC LIMIT 40", (uid,)).fetchall()
        pay_cols = {r["name"] for r in con.execute("PRAGMA table_info(payments)").fetchall()}
        pay_select = (
            "id, direction, amount, status, rail, account_hint, created"
            if "rail" in pay_cols and "account_hint" in pay_cols
            else "id, direction, amount, status, created"
        )
        pending = con.execute(
            f"SELECT {pay_select} FROM payments WHERE user_id=? ORDER BY id DESC LIMIT 20",
            (uid,),
        ).fetchall()
        deposited_today = con.execute(
            "SELECT COALESCE(SUM(amount),0) FROM payments "
            "WHERE user_id=? AND direction='deposit' AND status<>'failed' AND created>?",
            (uid, time.time() - 86400),
        ).fetchone()[0]
        return {**{k: user[k] for k in ("id", "name", "phone", "balance", "kyc_status", "deposit_limit",
                                        "excluded_until", "is_admin", "admin_role", "phone_verified")},
                "available": user["balance"] - engine.reserved(con, uid, s.fee_per_contract),
                "deposited_today": int(deposited_today or 0),
                "positions": positions, "orders": [dict(r) for r in orders],
                "history": [dict(r) for r in history], "payments": [dict(r) for r in pending]}

    def _build_unified_activity(con, uid: int) -> list[dict[str, Any]]:
        """Reconstruct human-readable buy / cashout / cash-flow events without altering ledger rows."""
        fills = con.execute(
            "SELECT t.id, t.market_id, t.yes_price, t.qty, t.created,"
            "CASE WHEN o_t.user_id=? THEN 'taker' ELSE 'maker' END AS role,"
            "CASE WHEN o_t.user_id=? THEN o_t.side ELSE o_m.side END AS side,"
            "CASE WHEN o_t.user_id=? THEN o_t.id ELSE o_m.id END AS order_id,"
            "CASE WHEN (CASE WHEN o_t.user_id=? THEN o_t.side ELSE o_m.side END)='yes' "
            "  THEN t.yes_price ELSE (100 - t.yes_price) END AS exec_price,"
            "m.title,m.title_rw,m.title_en,m.title_fr,"
            "m.yes_label_en,m.yes_label_fr,m.yes_label_rw,"
            "m.no_label_en,m.no_label_fr,m.no_label_rw,"
            "m.short_label_en,m.short_label_fr,m.short_label_rw "
            "FROM trades t "
            "JOIN orders o_t ON o_t.id=t.taker_order "
            "JOIN orders o_m ON o_m.id=t.maker_order "
            "JOIN markets m ON m.id=t.market_id "
            "WHERE o_t.user_id=? OR o_m.user_id=? "
            "ORDER BY t.id ASC",
            (uid, uid, uid, uid, uid, uid),
        ).fetchall()

        inv: dict[int, dict[str, int]] = {}
        trade_events: list[dict[str, Any]] = []
        grouped: dict[tuple[int, int, str, str], dict[str, Any]] = {}

        def _lbl(row, s_name: str, loc: str) -> str:
            val = (row[f"{s_name}_label_{loc}"] or "").strip() if f"{s_name}_label_{loc}" in row.keys() else ""
            if val:
                return val
            return "Yes" if s_name == "yes" else "No"

        for f in fills:
            mid = int(f["market_id"])
            oid = int(f["order_id"])
            side = str(f["side"])
            opp = engine.other(side)
            qty = int(f["qty"])
            price = int(f["exec_price"])
            fee_amt = qty * s.fee_per_contract
            st = inv.setdefault(mid, {
                "yes": 0, "no": 0, "yes_cost": 0, "yes_fee": 0, "no_cost": 0, "no_fee": 0,
            })

            closed = min(st[opp], qty)
            opened = qty - closed

            if closed > 0:
                opp_qty_before = st[opp]
                closed_ex_cost = round(st[f"{opp}_cost"] * closed / opp_qty_before)
                closed_orig_fee = round(st[f"{opp}_fee"] * closed / opp_qty_before)
                cost_paid = closed_ex_cost + closed_orig_fee
                st[opp] -= closed
                if st[opp] == 0:
                    st[f"{opp}_cost"] = 0
                    st[f"{opp}_fee"] = 0
                else:
                    st[f"{opp}_cost"] = max(0, st[f"{opp}_cost"] - closed_ex_cost)
                    st[f"{opp}_fee"] = max(0, st[f"{opp}_fee"] - closed_orig_fee)

                sell_price = engine.PAYOUT - price
                gross = closed * sell_price
                close_fee = closed * s.fee_per_contract
                net_receive = gross - close_fee
                pnl = net_receive - cost_paid

                gkey = (mid, oid, "cashout", opp)
                if gkey not in grouped:
                    out_en = _lbl(f, opp, "en")
                    out_fr = _lbl(f, opp, "fr")
                    out_rw = _lbl(f, opp, "rw")
                    grouped[gkey] = {
                        "id": f"cashout:{mid}:{oid}",
                        "kind": "cashout",
                        "market_id": mid,
                        "order_id": oid,
                        "side": opp,
                        "closed_side": opp,
                        "role": f["role"],
                        "contracts": 0,
                        "gross_proceeds": 0,
                        "fee": 0,
                        "net_receive": 0,
                        "cost_paid": 0,
                        "pnl": 0,
                        "created": f["created"],
                        "title": f["title"],
                        "title_en": f["title_en"] or f["title"],
                        "title_fr": f["title_fr"] or f["title"],
                        "title_rw": f["title_rw"] or f["title"],
                        "outcome_label_en": out_en,
                        "outcome_label_fr": out_fr,
                        "outcome_label_rw": out_rw,
                    }
                    trade_events.append(grouped[gkey])
                ev = grouped[gkey]
                ev["contracts"] += closed
                ev["gross_proceeds"] += gross
                ev["fee"] += close_fee
                ev["net_receive"] += net_receive
                ev["cost_paid"] += cost_paid
                ev["pnl"] += pnl
                ev["created"] = max(ev["created"], f["created"])

            if opened > 0:
                open_cost = opened * price
                open_fee = opened * s.fee_per_contract
                st[side] += opened
                st[f"{side}_cost"] += open_cost
                st[f"{side}_fee"] += open_fee

                gkey = (mid, oid, "buy", side)
                if gkey not in grouped:
                    out_en = _lbl(f, side, "en")
                    out_fr = _lbl(f, side, "fr")
                    out_rw = _lbl(f, side, "rw")
                    grouped[gkey] = {
                        "id": f"buy:{mid}:{oid}",
                        "kind": "buy",
                        "market_id": mid,
                        "order_id": oid,
                        "side": side,
                        "role": f["role"],
                        "contracts": 0,
                        "cost": 0,
                        "fee": 0,
                        "total_paid": 0,
                        "created": f["created"],
                        "title": f["title"],
                        "title_en": f["title_en"] or f["title"],
                        "title_fr": f["title_fr"] or f["title"],
                        "title_rw": f["title_rw"] or f["title"],
                        "outcome_label_en": out_en,
                        "outcome_label_fr": out_fr,
                        "outcome_label_rw": out_rw,
                    }
                    trade_events.append(grouped[gkey])
                ev = grouped[gkey]
                ev["contracts"] += opened
                ev["cost"] += open_cost
                ev["fee"] += open_fee
                ev["total_paid"] += open_cost + open_fee
                ev["created"] = max(ev["created"], f["created"])

        for ev in trade_events:
            c = ev["contracts"]
            t_en = ev.get("title_en") or ev.get("title") or "Market"
            t_fr = ev.get("title_fr") or t_en
            t_rw = ev.get("title_rw") or t_en
            if ev["kind"] == "cashout":
                ev["avg_price"] = round(ev["gross_proceeds"] / c, 2) if c else 0
                net = ev["net_receive"]
                fee_v = ev["fee"]
                pnl_v = ev["pnl"]
                pnl_sign = "+" if pnl_v >= 0 else ""
                ev["amount"] = net
                ev["text_en"] = (
                    f"Cashed out {c} {ev['outcome_label_en']} on {t_en} · "
                    f"{net:,} RWF (after {fee_v:,} RWF fee, P/L {pnl_sign}{pnl_v:,} RWF)"
                )
                ev["text_fr"] = (
                    f"Encaissé {c} {ev['outcome_label_fr']} sur {t_fr} · "
                    f"{net:,} RWF (après {fee_v:,} RWF de frais, G/P {pnl_sign}{pnl_v:,} RWF)"
                )
                ev["text_rw"] = (
                    f"Kwishyuza {c} {ev['outcome_label_rw']} kuri {t_rw} · "
                    f"{net:,} RWF (nyuma y'ikiguzi {fee_v:,} RWF, inyungu/igihombo {pnl_sign}{pnl_v:,} RWF)"
                )
            else:
                ev["avg_price"] = round(ev["cost"] / c, 2) if c else 0
                tot = ev["total_paid"]
                fee_v = ev["fee"]
                ev["amount"] = -tot
                ev["text_en"] = (
                    f"Bought {c} {ev['outcome_label_en']} on {t_en} @ {ev['avg_price']:g} RWF · "
                    f"{tot:,} RWF incl. {fee_v:,} RWF fee"
                )
                ev["text_fr"] = (
                    f"Acheté {c} {ev['outcome_label_fr']} sur {t_fr} à {ev['avg_price']:g} RWF · "
                    f"{tot:,} RWF incl. {fee_v:,} RWF de frais"
                )
                ev["text_rw"] = (
                    f"Waguze {c} {ev['outcome_label_rw']} kuri {t_rw} kuri {ev['avg_price']:g} RWF · "
                    f"{tot:,} RWF harimo ikiguzi {fee_v:,} RWF"
                )

        non_trade_rows = con.execute(
            "SELECT l.id, l.amount, l.kind, l.ref, l.created "
            "FROM ledger l WHERE l.user_id=? AND l.account='user' "
            "AND l.kind NOT IN ('trade', 'netting', 'fee') "
            "ORDER BY l.id DESC",
            (uid,),
        ).fetchall()
        market_cache: dict[int, Any] = {}
        cash_events: list[dict[str, Any]] = []
        for lr in non_trade_rows:
            kind = str(lr["kind"])
            amt = int(lr["amount"])
            ref = str(lr["ref"] or "")
            mid = None
            if ref.startswith("market:"):
                try:
                    mid = int(ref.split(":", 1)[1])
                except ValueError:
                    mid = None
            elif ref.startswith("adjustment:"):
                try:
                    aid = int(ref.split(":", 1)[1])
                    sa = con.execute("SELECT market_id FROM settlement_adjustments WHERE id=?", (aid,)).fetchone()
                    mid = int(sa["market_id"]) if sa else None
                except Exception:
                    mid = None
            m_row = None
            if mid is not None:
                if mid not in market_cache:
                    market_cache[mid] = con.execute(
                        "SELECT title,title_en,title_fr,title_rw FROM markets WHERE id=?", (mid,)
                    ).fetchone()
                m_row = market_cache[mid]

            t_en = m_row["title_en"] or m_row["title"] if m_row else kind.replace("-", " ").title()
            t_fr = m_row["title_fr"] or m_row["title"] if m_row else kind.replace("-", " ").title()
            t_rw = m_row["title_rw"] or m_row["title"] if m_row else kind.replace("-", " ").title()
            if kind == "deposit":
                txt_en, txt_fr, txt_rw = f"Deposit · +{amt:,} RWF", f"Dépôt · +{amt:,} RWF", f"Kubitsa · +{amt:,} RWF"
            elif kind in ("withdraw", "withdrawal"):
                txt_en, txt_fr, txt_rw = f"Withdrawal · {amt:,} RWF", f"Retrait · {amt:,} RWF", f"Kubikuza · {amt:,} RWF"
            elif kind == "signup":
                txt_en, txt_fr, txt_rw = f"Play-money credit · +{amt:,} RWF", f"Crédit d'essai · +{amt:,} RWF", f"Amafaranga y'igerageza · +{amt:,} RWF"
            elif kind == "settlement":
                if m_row:
                    txt_en = f"Settlement payout on {t_en} · {amt:+,} RWF"
                    txt_fr = f"Paiement de règlement sur {t_fr} · {amt:+,} RWF"
                    txt_rw = f"Ubwishyu bw'isoko kuri {t_rw} · {amt:+,} RWF"
                else:
                    txt_en, txt_fr, txt_rw = f"Settlement payout · {amt:+,} RWF", f"Paiement de règlement · {amt:+,} RWF", f"Ubwishyu bw'isoko · {amt:+,} RWF"
            elif kind == "settlement-adjustment":
                if m_row:
                    txt_en = f"Settlement adjustment on {t_en} · {amt:+,} RWF"
                    txt_fr = f"Ajustement de règlement sur {t_fr} · {amt:+,} RWF"
                    txt_rw = f"Ihinduka ry'ubwishyu kuri {t_rw} · {amt:+,} RWF"
                else:
                    txt_en, txt_fr, txt_rw = f"Settlement adjustment · {amt:+,} RWF", f"Ajustement de règlement · {amt:+,} RWF", f"Ihinduka ry'ubwishyu · {amt:+,} RWF"
            elif kind == "refund":
                if m_row:
                    txt_en = f"Refund on {t_en} · +{amt:,} RWF"
                    txt_fr = f"Remboursement sur {t_fr} · +{amt:,} RWF"
                    txt_rw = f"Gusubizwa kuri {t_rw} · +{amt:,} RWF"
                else:
                    txt_en, txt_fr, txt_rw = f"Refund · +{amt:,} RWF", f"Remboursement · +{amt:,} RWF", f"Gusubizwa · +{amt:,} RWF"
            else:
                txt_en, txt_fr, txt_rw = f"{kind} · {amt:+,} RWF", f"{kind} · {amt:+,} RWF", f"{kind} · {amt:+,} RWF"
            cash_events.append({
                "id": f"ledger:{lr['id']}",
                "kind": kind,
                "market_id": mid,
                "amount": amt,
                "created": lr["created"],
                "title": t_en,
                "title_en": t_en,
                "title_fr": t_fr,
                "title_rw": t_rw,
                "text_en": txt_en,
                "text_fr": txt_fr,
                "text_rw": txt_rw,
            })

        activity = trade_events + cash_events
        activity.sort(key=lambda item: (float(item["created"]), str(item["id"])), reverse=True)
        return activity

    @app.get("/api/portfolio")
    def portfolio(user=Depends(current), con=Depends(conn)):
        uid = user["id"]
        if user["is_admin"]:
            return {
                "balance": 0, "available": 0, "value": 0, "marked_value": 0, "equity": 0, "profit_loss": 0,
                "cashout_value": 0, "cost_paid_total": 0, "cashout_pnl": 0,
                "counts": {"open_positions": 0, "open_position_sides": 0, "open_orders": 0,
                           "orders_total": 0, "trades_total": 0, "ledger_total": 0,
                           "settled_total": 0, "activity_total": 0},
                "positions": [], "orders": [], "settled": [], "history": [], "activity": [],
            }
        orders = con.execute(
            "SELECT o.id,o.market_id,o.side,o.price,o.qty,o.remaining,o.status,"
            "o.time_in_force,o.post_only,o.created,"
            "m.title,m.title_rw,m.title_en,m.title_fr,m.status AS market_status,"
            "m.yes_label_en,m.yes_label_fr,m.yes_label_rw,m.no_label_en,m.no_label_fr,m.no_label_rw,"
            "m.short_label_en,m.short_label_fr,m.short_label_rw "
            "FROM orders o JOIN markets m ON m.id=o.market_id "
            "WHERE o.user_id=? AND o.status='open' ORDER BY o.id DESC",
            (uid,),
        ).fetchall()
        reserved_sell_map: dict[tuple[int, str], int] = {}
        enriched_orders = []
        for row in orders:
            od = dict(row)
            od["filled"] = int(row["qty"]) - int(row["remaining"])
            od["post_only"] = bool(row["post_only"])
            od["reserved_estimate"] = int(row["remaining"]) * (int(row["price"]) + s.fee_per_contract)
            enriched_orders.append(od)
            contra = engine.other(row["side"])
            key = (row["market_id"], contra)
            reserved_sell_map[key] = reserved_sell_map.get(key, 0) + int(row["remaining"])

        position_rows = con.execute(
            "SELECT p.*,m.* FROM positions p JOIN markets m ON m.id=p.market_id "
            "WHERE p.user_id=? AND (p.yes>0 OR p.no>0) ORDER BY m.closes_at",
            (uid,),
        ).fetchall()
        positions = []
        marked_value = 0
        now_ts = time.time()
        for row in position_rows:
            row_keys = set(row.keys())
            market = market_view(con, row)
            if market["midpoint_yes"] is not None:
                chance = market["midpoint_yes"]
            elif market["last"] is not None:
                chance = market["last"]
            elif market["ask_yes"] is not None:
                chance = market["ask_yes"]
            elif market["ask_no"] is not None:
                chance = 100 - market["ask_no"]
            else:
                chance = None
            mark_value = (
                row["yes"] * chance + row["no"] * (100 - chance)
                if chance is not None else None
            )
            if mark_value is not None:
                marked_value += mark_value
            reserved_yes = min(row["yes"], reserved_sell_map.get((row["market_id"], "yes"), 0))
            reserved_no = min(row["no"], reserved_sell_map.get((row["market_id"], "no"), 0))
            avail_yes = max(0, row["yes"] - reserved_yes)
            avail_no = max(0, row["no"] - reserved_no)

            cashout = None
            held_qty = row["yes"] + row["no"]
            if row["status"] == "open" and row["closes_at"] > now_ts:
                side = "yes" if row["yes"] else "no"
                quantity = row[side]
                cashout = engine.quote_cashout(
                    con, uid, row["market_id"], side, quantity, s.fee_per_contract
                )
            yes_cost_total = row["yes_cost_total"]
            no_cost_total = row["no_cost_total"]
            yes_fee_total = row["yes_fee_total"] if "yes_fee_total" in row_keys else None
            no_fee_total = row["no_fee_total"] if "no_fee_total" in row_keys else None
            yes_cost_incl_fee = (
                0 if row["yes"] == 0
                else (yes_cost_total + yes_fee_total) if (yes_cost_total is not None and yes_fee_total is not None)
                else yes_cost_total
            )
            no_cost_incl_fee = (
                0 if row["no"] == 0
                else (no_cost_total + no_fee_total) if (no_cost_total is not None and no_fee_total is not None)
                else no_cost_total
            )
            cost_available = True
            cost_total = 0
            cost_paid_total = 0
            if row["yes"] > 0:
                if yes_cost_total is None or yes_cost_incl_fee is None:
                    cost_available = False
                else:
                    cost_total += yes_cost_total
                    cost_paid_total += yes_cost_incl_fee
            if row["no"] > 0:
                if no_cost_total is None or no_cost_incl_fee is None:
                    cost_available = False
                else:
                    cost_total += no_cost_total
                    cost_paid_total += no_cost_incl_fee
            if not cost_available:
                cost_total = None
                cost_paid_total = None
            unrealized_pnl = (
                mark_value - cost_total
                if (cost_total is not None and mark_value is not None) else None
            )

            cashout_contracts = cashout["contracts"] if cashout else 0
            cashout_value = cashout["receive"] if (cashout and cashout_contracts > 0) else None
            cashout_partial = bool(cashout and 0 < cashout_contracts < held_qty)
            if cashout_value is not None and cost_paid_total is not None:
                if cashout_contracts < held_qty and held_qty > 0:
                    basis_for_cashout = round(cost_paid_total * cashout_contracts / held_qty)
                    cashout_pnl = cashout_value - basis_for_cashout
                else:
                    cashout_pnl = cashout_value - cost_paid_total
            else:
                cashout_pnl = None

            positions.append({
                **market,
                "yes": row["yes"],
                "no": row["no"],
                "yes_cost_total": yes_cost_total,
                "no_cost_total": no_cost_total,
                "yes_fee_total": yes_fee_total,
                "no_fee_total": no_fee_total,
                "yes_cost_incl_fee": yes_cost_incl_fee,
                "no_cost_incl_fee": no_cost_incl_fee,
                "cost_total": cost_total,
                "cost_paid_total": cost_paid_total,
                "unrealized_pnl": unrealized_pnl,
                "chance": chance,
                "mark_value": mark_value,
                "cashout": cashout,
                "cashout_value": cashout_value,
                "cashout_pnl": cashout_pnl,
                "cashout_partial": cashout_partial,
                "reserved_yes": reserved_yes,
                "reserved_no": reserved_no,
                "available_yes_to_sell": avail_yes,
                "available_no_to_sell": avail_no,
            })

        flow_rows = con.execute(
            "SELECT o.market_id,SUM(l.amount) AS amount FROM ledger l "
            "JOIN orders o ON l.ref='order:' || o.id "
            "WHERE l.user_id=? AND l.account='user' AND l.kind IN ('trade','netting','fee') "
            "GROUP BY o.market_id "
            "UNION ALL "
            "SELECT CAST(substr(l.ref,8) AS INTEGER),SUM(l.amount) FROM ledger l "
            "WHERE l.user_id=? AND l.account='user' AND l.kind='settlement' "
            "AND l.ref LIKE 'market:%' GROUP BY l.ref "
            "UNION ALL "
            "SELECT sa.market_id,SUM(l.amount) AS amount FROM ledger l "
            "JOIN settlement_adjustments sa ON l.ref='adjustment:' || sa.id "
            "WHERE l.user_id=? AND l.account='user' AND l.kind='settlement-adjustment' "
            "GROUP BY sa.market_id",
            (uid, uid, uid),
        ).fetchall()
        market_flows = {}
        for row in flow_rows:
            market_flows[row[0]] = market_flows.get(row[0], 0) + row[1]
        settled_rows = con.execute(
            "SELECT m.* FROM markets m WHERE m.status IN ('settled','voided') AND ("
            "EXISTS ("
            "SELECT 1 FROM trades t JOIN orders o ON o.id=t.taker_order OR o.id=t.maker_order "
            "WHERE o.user_id=? AND o.market_id=m.id) "
            "OR EXISTS ("
            "SELECT 1 FROM settlement_adjustments sa "
            "WHERE sa.user_id=? AND sa.market_id=m.id AND sa.status='approved')) "
            "ORDER BY m.id DESC",
            (uid, uid),
        ).fetchall()
        settled = []
        for row in settled_rows:
            determination = con.execute(
                "SELECT outcome,observed_value,source_url,evidence_copy,approved_at "
                "FROM determinations WHERE market_id=? AND status IN ('approved','disputed','settled') "
                "ORDER BY id DESC LIMIT 1",
                (row["id"],),
            ).fetchone()
            payout = con.execute(
                "SELECT COALESCE(SUM(amount),0) FROM ledger "
                "WHERE user_id=? AND account='user' AND kind='settlement' AND ref=?",
                (uid, f"market:{row['id']}"),
            ).fetchone()[0]
            adjustments_total = con.execute(
                "SELECT COALESCE(SUM(l.amount),0) FROM ledger l "
                "JOIN settlement_adjustments sa ON l.ref='adjustment:' || sa.id "
                "WHERE l.user_id=? AND l.account='user' AND l.kind='settlement-adjustment' "
                "AND sa.market_id=?",
                (uid, row["id"]),
            ).fetchone()[0]
            settled.append({
                **market_view(con, row),
                "profit_loss": market_flows.get(row["id"], 0),
                "payout": payout,
                "adjustments": adjustments_total,
                "determination": dict(determination) if determination else None,
            })
        order_history = con.execute(
            "SELECT o.id,o.market_id,o.side,o.price,o.qty,o.remaining,o.status,"
            "o.time_in_force,o.post_only,o.created,"
            "m.title,m.title_rw,m.title_en,m.title_fr,m.status AS market_status,"
            "m.yes_label_en,m.yes_label_fr,m.yes_label_rw,m.no_label_en,m.no_label_fr,m.no_label_rw,"
            "m.short_label_en,m.short_label_fr,m.short_label_rw "
            "FROM orders o JOIN markets m ON m.id=o.market_id "
            "WHERE o.user_id=? ORDER BY o.id DESC LIMIT 100",
            (uid,),
        ).fetchall()
        order_history_out = [
            {
                **dict(r),
                "filled": int(r["qty"]) - int(r["remaining"]),
                "post_only": bool(r["post_only"]),
            }
            for r in order_history
        ]
        trade_history = con.execute(
            "SELECT t.id,t.market_id,t.yes_price,t.qty,t.created,"
            "CASE WHEN o_t.user_id=? THEN 'taker' ELSE 'maker' END AS role,"
            "CASE WHEN o_t.user_id=? THEN o_t.side ELSE o_m.side END AS side,"
            "CASE WHEN o_t.user_id=? THEN o_t.id ELSE o_m.id END AS order_id,"
            "CASE WHEN (CASE WHEN o_t.user_id=? THEN o_t.side ELSE o_m.side END)='yes' "
            "  THEN t.yes_price ELSE (100 - t.yes_price) END AS exec_price,"
            "m.title,m.title_rw,m.title_en,m.title_fr,m.status AS market_status,"
            "m.yes_label_en,m.yes_label_fr,m.yes_label_rw,m.no_label_en,m.no_label_fr,m.no_label_rw,"
            "m.short_label_en,m.short_label_fr,m.short_label_rw "
            "FROM trades t "
            "JOIN orders o_t ON o_t.id=t.taker_order "
            "JOIN orders o_m ON o_m.id=t.maker_order "
            "JOIN markets m ON m.id=t.market_id "
            "WHERE o_t.user_id=? OR o_m.user_id=? "
            "ORDER BY t.id DESC LIMIT 100",
            (uid, uid, uid, uid, uid, uid),
        ).fetchall()
        history = con.execute(
            "SELECT id,amount,kind,ref,created FROM ledger "
            "WHERE user_id=? AND account='user' ORDER BY id DESC LIMIT 60",
            (uid,),
        ).fetchall()
        activity = _build_unified_activity(con, uid)
        reserved_cash = engine.reserved(con, uid, s.fee_per_contract)
        cost_basis_complete = all(p["cost_total"] is not None for p in positions)
        total_deposits = con.execute(
            "SELECT COALESCE(SUM(amount),0) FROM ledger "
            "WHERE user_id=? AND account='user' AND kind IN ('signup','deposit','withdraw','withdrawal')",
            (uid,),
        ).fetchone()[0]
        fees_paid = con.execute(
            "SELECT COALESCE(SUM(-amount),0) FROM ledger "
            "WHERE user_id=? AND account='user' AND kind='fee'",
            (uid,),
        ).fetchone()[0]
        flow_excl_fees_rows = con.execute(
            "SELECT o.market_id,SUM(l.amount) AS amount FROM ledger l "
            "JOIN orders o ON l.ref='order:' || o.id "
            "WHERE l.user_id=? AND l.account='user' AND l.kind IN ('trade','netting') "
            "GROUP BY o.market_id "
            "UNION ALL "
            "SELECT CAST(substr(l.ref,8) AS INTEGER),SUM(l.amount) FROM ledger l "
            "WHERE l.user_id=? AND l.account='user' AND l.kind='settlement' "
            "AND l.ref LIKE 'market:%' GROUP BY l.ref "
            "UNION ALL "
            "SELECT sa.market_id,SUM(l.amount) AS amount FROM ledger l "
            "JOIN settlement_adjustments sa ON l.ref='adjustment:' || sa.id "
            "WHERE l.user_id=? AND l.account='user' AND l.kind='settlement-adjustment' "
            "GROUP BY sa.market_id",
            (uid, uid, uid),
        ).fetchall()
        market_flows_excl_fees = {}
        for row in flow_excl_fees_rows:
            market_flows_excl_fees[row[0]] = market_flows_excl_fees.get(row[0], 0) + row[1]
        settled_ids = {item["id"] for item in settled}
        settled_realized_pnl = sum(
            market_flows_excl_fees.get(mid, 0) for mid in settled_ids
        )
        open_flows_excl_fees = sum(
            amt for mid, amt in market_flows_excl_fees.items() if mid not in settled_ids
        )
        if cost_basis_complete:
            total_open_cost = sum(p["cost_total"] for p in positions)
            netting_realized_pnl = open_flows_excl_fees + total_open_cost
            unrealized_pnl = (
                sum(p["unrealized_pnl"] for p in positions)
                if all(p["unrealized_pnl"] is not None for p in positions)
                else None
            )
            realized_pnl = settled_realized_pnl + netting_realized_pnl
        else:
            netting_realized_pnl = None
            unrealized_pnl = None
            realized_pnl = settled_realized_pnl

        total_cost_paid = (
            sum(p["cost_paid_total"] for p in positions)
            if all(p["cost_paid_total"] is not None for p in positions)
            else None
        )
        if not positions:
            total_cashout_value = 0
            total_cashout_pnl = 0
        else:
            cashable = [p["cashout_value"] for p in positions if p["cashout_value"] is not None]
            total_cashout_value = sum(cashable) if cashable else None
            total_cashout_pnl = (
                sum(p["cashout_pnl"] for p in positions)
                if all(p["cashout_pnl"] is not None for p in positions)
                else None
            )

        equity = user["balance"] + marked_value
        equity_change = equity - total_deposits
        profit_loss = sum(market_flows.values()) + marked_value

        orders_total = con.execute(
            "SELECT COUNT(*) FROM orders WHERE user_id=?", (uid,)
        ).fetchone()[0]
        trades_total = con.execute(
            "SELECT COUNT(*) FROM trades t "
            "JOIN orders o_t ON o_t.id=t.taker_order "
            "JOIN orders o_m ON o_m.id=t.maker_order "
            "WHERE o_t.user_id=? OR o_m.user_id=?",
            (uid, uid),
        ).fetchone()[0]
        ledger_total = con.execute(
            "SELECT COUNT(*) FROM ledger WHERE user_id=? AND account='user'", (uid,)
        ).fetchone()[0]
        open_position_sides = sum(
            (1 if p["yes"] > 0 else 0) + (1 if p["no"] > 0 else 0) for p in positions
        )
        counts = {
            "open_positions": len(positions),
            "open_position_sides": open_position_sides,
            "open_orders": len(enriched_orders),
            "orders_total": orders_total,
            "trades_total": trades_total,
            "ledger_total": ledger_total,
            "settled_total": len(settled),
            "activity_total": len(activity),
        }

        return {
            "balance": user["balance"],
            "reserved": reserved_cash,
            "available": user["balance"] - reserved_cash,
            "marked_value": marked_value,
            "value": equity,
            "equity": equity,
            "total_deposits": total_deposits,
            "equity_change": equity_change,
            "fees_paid": fees_paid,
            "profit_loss": profit_loss,
            "cashout_value": total_cashout_value,
            "cost_paid_total": total_cost_paid,
            "cashout_pnl": total_cashout_pnl,
            "settled_realized_pnl": settled_realized_pnl,
            "netting_realized_pnl": netting_realized_pnl,
            "realized_pnl": realized_pnl,
            "unrealized_pnl": unrealized_pnl,
            "cost_basis_complete": cost_basis_complete,
            "counts": counts,
            "positions": positions,
            "orders": enriched_orders,
            "order_history": order_history_out,
            "trade_history": [dict(row) for row in trade_history],
            "settled": settled,
            "history": [dict(row) for row in history],
            "activity": activity,
        }

    @app.get("/api/positions/{market_id}")
    def position_detail(market_id: int, user=Depends(current), con=Depends(conn)):
        uid = user["id"]
        market_row = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
        if not market_row:
            raise HTTPException(404, "Market not found")
        market = market_view(con, market_row)
        pos_row = con.execute(
            "SELECT * FROM positions WHERE user_id=? AND market_id=?",
            (uid, market_id),
        ).fetchone()
        yes_qty = int(pos_row["yes"]) if pos_row else 0
        no_qty = int(pos_row["no"]) if pos_row else 0
        yes_cost = pos_row["yes_cost_total"] if pos_row else None
        no_cost = pos_row["no_cost_total"] if pos_row else None
        pos_keys = set(pos_row.keys()) if pos_row else set()
        yes_fee = pos_row["yes_fee_total"] if (pos_row and "yes_fee_total" in pos_keys) else None
        no_fee = pos_row["no_fee_total"] if (pos_row and "no_fee_total" in pos_keys) else None
        yes_cost_incl_fee = (
            0 if yes_qty == 0 else (yes_cost + yes_fee) if (yes_cost is not None and yes_fee is not None) else yes_cost
        )
        no_cost_incl_fee = (
            0 if no_qty == 0 else (no_cost + no_fee) if (no_cost is not None and no_fee is not None) else no_cost
        )
        cashout = None
        if (yes_qty > 0 or no_qty > 0) and market_row["status"] == "open" and market_row["closes_at"] > time.time():
            side = "yes" if yes_qty else "no"
            cashout = engine.quote_cashout(con, uid, market_id, side, yes_qty if side == "yes" else no_qty, s.fee_per_contract)
        orders = con.execute(
            "SELECT id,side,price,qty,remaining,status,time_in_force,post_only,created "
            "FROM orders WHERE user_id=? AND market_id=? ORDER BY id DESC LIMIT 100",
            (uid, market_id),
        ).fetchall()
        trades = con.execute(
            "SELECT t.id,t.yes_price,t.qty,t.created,"
            "CASE WHEN o_t.user_id=? THEN 'taker' ELSE 'maker' END AS role,"
            "CASE WHEN o_t.user_id=? THEN o_t.side ELSE o_m.side END AS side,"
            "CASE WHEN o_t.user_id=? THEN o_t.id ELSE o_m.id END AS order_id,"
            "CASE WHEN (CASE WHEN o_t.user_id=? THEN o_t.side ELSE o_m.side END)='yes' "
            "  THEN t.yes_price ELSE (100 - t.yes_price) END AS exec_price "
            "FROM trades t "
            "JOIN orders o_t ON o_t.id=t.taker_order "
            "JOIN orders o_m ON o_m.id=t.maker_order "
            "WHERE t.market_id=? AND (o_t.user_id=? OR o_m.user_id=?) "
            "ORDER BY t.id DESC LIMIT 100",
            (uid, uid, uid, uid, market_id, uid, uid),
        ).fetchall()
        ledger_rows = con.execute(
            "SELECT id,amount,kind,ref,created FROM ledger "
            "WHERE user_id=? AND account='user' AND ("
            "  ref=? OR ref IN (SELECT 'order:' || id FROM orders WHERE user_id=? AND market_id=?)"
            ") ORDER BY id DESC LIMIT 100",
            (uid, f"market:{market_id}", uid, market_id),
        ).fetchall()
        return {
            "market": market,
            "yes": yes_qty,
            "no": no_qty,
            "yes_cost_total": yes_cost,
            "no_cost_total": no_cost,
            "yes_fee_total": yes_fee,
            "no_fee_total": no_fee,
            "yes_cost_incl_fee": yes_cost_incl_fee,
            "no_cost_incl_fee": no_cost_incl_fee,
            "avg_yes_cost": round(yes_cost / yes_qty, 2) if (yes_qty > 0 and yes_cost is not None) else None,
            "avg_no_cost": round(no_cost / no_qty, 2) if (no_qty > 0 and no_cost is not None) else None,
            "cashout": cashout,
            "orders": [
                {**dict(r), "filled": int(r["qty"]) - int(r["remaining"]), "post_only": bool(r["post_only"])}
                for r in orders
            ],
            "trades": [dict(r) for r in trades],
            "ledger": [dict(r) for r in ledger_rows],
        }

    @app.get("/api/push/config")
    def push_config():
        config = push.vapid_config()
        return {
            "enabled": bool(config),
            "public_key": config["public_key"] if config else None,
        }

    @app.post("/api/push/subscriptions")
    def register_push_subscription(body: PushSubscriptionInput,
                                   user=Depends(current), con=Depends(conn)):
        if not push.vapid_config():
            raise HTTPException(503, "Web Push is not configured")
        parsed_endpoint = urlparse(body.endpoint)
        allowed_push_hosts = {
            "fcm.googleapis.com",
            "updates.push.services.mozilla.com",
            "web.push.apple.com",
        }
        if (
            parsed_endpoint.scheme != "https"
            or parsed_endpoint.hostname not in allowed_push_hosts
            or parsed_endpoint.username is not None
            or parsed_endpoint.password is not None
            or parsed_endpoint.port not in (None, 443)
        ):
            raise HTTPException(400, "Push endpoint must use a supported HTTPS push service")
        if body.locale not in ("rw", "en", "fr"):
            raise HTTPException(400, "Unsupported notification language")
        expiration = body.expiration_time / 1000 if body.expiration_time else None
        now = time.time()
        with db.tx(con):
            con.execute(
                "INSERT INTO push_subscriptions "
                "(user_id,endpoint,p256dh,auth,locale,expires,active,created,updated) "
                "VALUES (?,?,?,?,?,?,1,?,?) "
                "ON CONFLICT(endpoint) DO UPDATE SET user_id=excluded.user_id,"
                "p256dh=excluded.p256dh,auth=excluded.auth,locale=excluded.locale,"
                "expires=excluded.expires,active=1,updated=excluded.updated",
                (user["id"], body.endpoint, body.keys.p256dh, body.keys.auth,
                 body.locale, expiration, now, now),
            )
        return {"ok": True}

    @app.delete("/api/push/subscriptions")
    def remove_push_subscription(endpoint: str = Query(min_length=16, max_length=2048),
                                 user=Depends(current), con=Depends(conn)):
        with db.tx(con):
            con.execute(
                "DELETE FROM push_subscriptions WHERE user_id=? AND endpoint=?",
                (user["id"], endpoint),
            )
        return {"ok": True}

    @app.get("/api/notifications")
    def notifications(user=Depends(current), con=Depends(conn)):
        uid = user["id"]
        fills = con.execute(
            "SELECT t.id,t.market_id,t.qty,t.yes_price,t.created,m.title,m.title_rw,m.title_en,m.title_fr "
            "FROM trades t JOIN orders o ON o.id=t.taker_order OR o.id=t.maker_order "
            "JOIN markets m ON m.id=t.market_id WHERE o.user_id=? "
            "GROUP BY t.id ORDER BY t.id DESC LIMIT 20",
            (uid,),
        ).fetchall()
        items = [{
            "id": f"fill:{row['id']}",
            "type": "filled",
            "market_id": row["market_id"],
            "title": row["title"],
            "title_rw": row["title_rw"],
            "title_en": row["title_en"],
            "title_fr": row["title_fr"],
            "quantity": row["qty"],
            "price": row["yes_price"],
            "created": row["created"],
        } for row in fills]
        now = time.time()
        closing = con.execute(
            "SELECT m.id,m.title,m.title_rw,m.title_en,m.title_fr,m.closes_at FROM markets m "
            "WHERE m.status='open' AND m.closes_at>? AND m.closes_at<=? AND EXISTS ("
            "SELECT 1 FROM trades t JOIN orders o ON o.id=t.taker_order OR o.id=t.maker_order "
            "WHERE o.user_id=? AND o.market_id=m.id) ORDER BY m.closes_at",
            (now, now + 86400, uid),
        ).fetchall()
        items.extend({
            "id": f"closing:{row['id']}",
            "type": "closing_soon",
            "market_id": row["id"],
            "title": row["title"],
            "title_rw": row["title_rw"],
            "title_en": row["title_en"],
            "title_fr": row["title_fr"],
            "created": row["closes_at"],
        } for row in closing)
        settled = con.execute(
            "SELECT m.id,m.title,m.title_rw,m.title_en,m.title_fr,m.outcome,m.evidence,m.status,m.closes_at "
            "FROM markets m WHERE m.status IN ('settled','voided') AND EXISTS ("
            "SELECT 1 FROM trades t JOIN orders o ON o.id=t.taker_order OR o.id=t.maker_order "
            "WHERE o.user_id=? AND o.market_id=m.id) ORDER BY m.id DESC LIMIT 20",
            (uid,),
        ).fetchall()
        items.extend({
            "id": f"settled:{row['id']}",
            "type": "settled",
            "market_id": row["id"],
            "title": row["title"],
            "title_rw": row["title_rw"],
            "title_en": row["title_en"],
            "title_fr": row["title_fr"],
            "outcome": row["outcome"],
            "evidence": row["evidence"],
            "status": row["status"],
            "created": row["closes_at"],
        } for row in settled)
        with db.tx(con):
            evaluate_price_alerts(con, user_id=uid)
        triggered_alerts = con.execute(
            "SELECT a.id,a.market_id,a.side,a.direction,a.target_probability,a.triggered_price,"
            "a.triggered_at,m.title,m.title_rw,m.title_en,m.title_fr "
            "FROM price_alerts a JOIN markets m ON m.id=a.market_id "
            "WHERE a.user_id=? AND a.status='triggered' ORDER BY a.triggered_at DESC LIMIT 20",
            (uid,),
        ).fetchall()
        items.extend({
            "id": f"alert:{row['id']}",
            "type": "price_alert",
            "market_id": row["market_id"],
            "title": row["title"],
            "title_rw": row["title_rw"],
            "title_en": row["title_en"],
            "title_fr": row["title_fr"],
            "side": row["side"],
            "direction": row["direction"],
            "target_probability": row["target_probability"],
            "price": row["triggered_price"],
            "created": row["triggered_at"] or 0,
        } for row in triggered_alerts)

        # Social replies to comments authored by the current user
        reply_rows = con.execute(
            "SELECT c.id, c.target_type, c.target_id, c.body, c.created, c.author_id, u.name AS author_name "
            "FROM social_posts c JOIN social_posts p ON p.id=c.parent_id JOIN users u ON u.id=c.author_id "
            "WHERE p.author_id=? AND c.author_id!=? AND c.status='active' "
            "ORDER BY c.id DESC LIMIT 15",
            (uid, uid),
        ).fetchall()
        cluster_ids_for_replies = sorted({
            int(r["target_id"])
            for r in reply_rows
            if r["target_type"] == "cluster" and str(r["target_id"]).isdigit()
        })
        reply_clusters: dict[int, Any] = {}
        if cluster_ids_for_replies:
            ph = ",".join("?" for _ in cluster_ids_for_replies)
            for cr in con.execute(
                f"SELECT id, title_en, title_fr, title_rw FROM story_clusters WHERE id IN ({ph})",
                tuple(cluster_ids_for_replies),
            ).fetchall():
                reply_clusters[int(cr["id"])] = cr
        for r in reply_rows:
            cid = int(r["target_id"]) if r["target_type"] == "cluster" and str(r["target_id"]).isdigit() else None
            sc = reply_clusters.get(cid) if cid else None
            items.append({
                "id": f"reply:{r['id']}",
                "type": "comment_reply",
                "target_type": r["target_type"],
                "target_id": r["target_id"],
                "cluster_id": cid,
                "market_id": int(r["target_id"]) if r["target_type"] == "market" and str(r["target_id"]).isdigit() else None,
                "title": (sc["title_en"] if sc else r["body"])[:140],
                "title_en": (sc["title_en"] if sc else r["body"])[:140],
                "title_fr": ((sc["title_fr"] or sc["title_en"]) if sc else r["body"])[:140],
                "title_rw": ((sc["title_rw"] or sc["title_en"]) if sc else r["body"])[:140],
                "reply_body": str(r["body"] or "")[:160],
                "author_handle": r["author_name"] or f"trader.{r['author_id']}",
                "created": float(r["created"] or 0),
            })

        # Outcomes on reports filed by this user
        report_rows = con.execute(
            "SELECT id, target_type, cluster_id, post_id, reason, status, note, resolved_at, created "
            "FROM social_reports WHERE reporter_id=? AND status IN ('resolved','dismissed') "
            "ORDER BY COALESCE(resolved_at, created) DESC LIMIT 10",
            (uid,),
        ).fetchall()
        for rr in report_rows:
            items.append({
                "id": f"report:{rr['id']}",
                "type": "report_resolved",
                "target_type": rr["target_type"] or "post",
                "cluster_id": int(rr["cluster_id"]) if rr["cluster_id"] is not None else None,
                "post_id": int(rr["post_id"]) if rr["post_id"] is not None else None,
                "status": rr["status"],
                "title": str(rr["note"] or rr["reason"] or "")[:140],
                "created": float(rr["resolved_at"] or rr["created"] or 0),
            })

        # Newly published stories matching topics, entities, or world events this user follows
        follow_rows = con.execute(
            "SELECT target_type, target_id FROM user_follows WHERE user_id=?",
            (uid,),
        ).fetchall()
        f_cats = [r["target_id"] for r in follow_rows if r["target_type"] == "category"]
        f_ents = [int(r["target_id"]) for r in follow_rows if r["target_type"] == "entity" and str(r["target_id"]).isdigit()]
        f_wes = [int(r["target_id"]) for r in follow_rows if r["target_type"] == "world_event" and str(r["target_id"]).isdigit()]
        if f_cats or f_ents or f_wes:
            match_clauses: list[str] = []
            match_params: list[Any] = [now - 7 * 86400]
            if f_cats:
                ph = ",".join("?" for _ in f_cats)
                match_clauses.append(f"sc.category IN ({ph})")
                match_params.extend(f_cats)
            if f_wes:
                ph = ",".join("?" for _ in f_wes)
                match_clauses.append(f"sc.world_event_id IN ({ph})")
                match_params.extend(f_wes)
            if f_ents:
                ph = ",".join("?" for _ in f_ents)
                match_clauses.append(
                    f"EXISTS (SELECT 1 FROM content_links cl WHERE cl.source_type='cluster' "
                    f"AND cl.source_id=sc.id AND cl.target_type='entity' AND cl.status='approved' AND cl.target_id IN ({ph}))"
                )
                match_params.extend(f_ents)
            f_stories = con.execute(
                "SELECT sc.id, sc.category, sc.title_en, sc.title_fr, sc.title_rw, sc.published_at, sc.last_updated_at "
                "FROM story_clusters sc "
                "WHERE sc.status='published' AND sc.merged_into_cluster_id IS NULL "
                f"AND COALESCE(sc.published_at, sc.last_updated_at) >= ? AND ({' OR '.join(match_clauses)}) "
                "ORDER BY COALESCE(sc.published_at, sc.last_updated_at) DESC, sc.id DESC LIMIT 5",
                tuple(match_params),
            ).fetchall()
            for fs in f_stories:
                items.append({
                    "id": f"story:{fs['id']}",
                    "type": "followed_story",
                    "cluster_id": int(fs["id"]),
                    "category": fs["category"],
                    "title": fs["title_en"],
                    "title_en": fs["title_en"],
                    "title_fr": fs["title_fr"] or fs["title_en"],
                    "title_rw": fs["title_rw"] or fs["title_en"],
                    "created": float(fs["published_at"] or fs["last_updated_at"] or 0),
                })

        items.sort(key=lambda item: item["created"], reverse=True)
        read_ids = {
            row[0]
            for row in con.execute(
                "SELECT notification_id FROM notification_reads WHERE user_id=?",
                (uid,),
            ).fetchall()
        }
        for item in items:
            item["read"] = item["id"] in read_ids
        return items

    class MarkNotificationsRead(BaseModel):
        notification_ids: list[str] | None = None
        all: bool = False

    @app.post("/api/notifications/read")
    def mark_notifications_read(
        body: MarkNotificationsRead,
        user=Depends(current),
        con=Depends(conn),
    ):
        uid = user["id"]
        now = time.time()
        raw_ids = body.notification_ids
        mark_all = bool(body.all) or not raw_ids
        if mark_all:
            # Compute this user's current notification IDs and mark them all read.
            target_ids = []
            for row in con.execute(
                "SELECT t.id FROM trades t JOIN orders o ON o.id=t.taker_order OR o.id=t.maker_order "
                "WHERE o.user_id=? GROUP BY t.id ORDER BY t.id DESC LIMIT 100",
                (uid,),
            ).fetchall():
                target_ids.append(f"fill:{row[0]}")
            for row in con.execute(
                "SELECT m.id FROM markets m WHERE m.status='open' AND m.closes_at>? AND m.closes_at<=? "
                "AND EXISTS (SELECT 1 FROM trades t JOIN orders o ON o.id=t.taker_order OR o.id=t.maker_order "
                "WHERE o.user_id=? AND o.market_id=m.id)",
                (now, now + 86400, uid),
            ).fetchall():
                target_ids.append(f"closing:{row[0]}")
            for row in con.execute(
                "SELECT m.id FROM markets m WHERE m.status IN ('settled','voided') "
                "AND EXISTS (SELECT 1 FROM trades t JOIN orders o ON o.id=t.taker_order OR o.id=t.maker_order "
                "WHERE o.user_id=? AND o.market_id=m.id) ORDER BY m.id DESC LIMIT 100",
                (uid,),
            ).fetchall():
                target_ids.append(f"settled:{row[0]}")
            for row in con.execute(
                "SELECT id FROM price_alerts WHERE user_id=? AND status='triggered' "
                "ORDER BY triggered_at DESC LIMIT 100",
                (uid,),
            ).fetchall():
                target_ids.append(f"alert:{row[0]}")
            for row in con.execute(
                "SELECT c.id FROM social_posts c JOIN social_posts p ON p.id=c.parent_id "
                "WHERE p.author_id=? AND c.author_id!=? AND c.status='active' ORDER BY c.id DESC LIMIT 100",
                (uid, uid),
            ).fetchall():
                target_ids.append(f"reply:{row[0]}")
            for row in con.execute(
                "SELECT id FROM social_reports WHERE reporter_id=? AND status IN ('resolved','dismissed') "
                "ORDER BY id DESC LIMIT 50",
                (uid,),
            ).fetchall():
                target_ids.append(f"report:{row[0]}")
            for row in con.execute(
                "SELECT sc.id FROM story_clusters sc WHERE sc.status='published' "
                "AND sc.merged_into_cluster_id IS NULL AND COALESCE(sc.published_at, sc.last_updated_at) >= ? "
                "ORDER BY COALESCE(sc.published_at, sc.last_updated_at) DESC LIMIT 20",
                (now - 7 * 86400,),
            ).fetchall():
                target_ids.append(f"story:{row[0]}")
        else:
            target_ids = [
                nid.strip()[:120]
                for nid in raw_ids[:200]
                if isinstance(nid, str) and nid.strip()
            ]
        marked = 0
        with db.tx(con):
            for nid in set(target_ids):
                cur = con.execute(
                    "INSERT INTO notification_reads (user_id, notification_id, read_at) "
                    "VALUES (?,?,?) ON CONFLICT(user_id, notification_id) DO NOTHING",
                    (uid, nid, now),
                )
                marked += max(0, cur.rowcount or 0)
        return {"ok": True, "marked": marked}

    @app.post("/api/kyc")
    def kyc(body: Kyc, user=Depends(current), con=Depends(conn)):
        nid = re.sub(r"\s", "", body.national_id)
        # A Rwandan ID is 16 digits; digits 2-5 are the birth year.
        if not re.fullmatch(r"\d{16}", nid) or int(nid[1:5]) != body.birth_date.year:
            raise HTTPException(400, "ID number and birth date do not match")
        today, b = dt.date.today(), body.birth_date
        if today.year - b.year - ((today.month, today.day) < (b.month, b.day)) < 18:
            raise HTTPException(400, "You must be 18 or older")
        if user["kyc_status"] == "verified":
            raise HTTPException(400, "Already verified")
        digest = hmac.new(s.id_pepper.encode(), nid.encode(), "sha256").hexdigest()
        status = "verified" if s.kyc_auto_approve else "pending"
        with db.tx(con):
            if con.execute("SELECT 1 FROM users WHERE nid_hash=? AND id<>?", (digest, user["id"])).fetchone():
                raise HTTPException(400, "That ID is already linked to an account")
            con.execute("UPDATE users SET kyc_status=?, nid_hash=?, nid_last4=? WHERE id=?",
                        (status, digest, nid[-4:], user["id"]))
        return {"status": status}

    @app.post("/api/limits/deposit")
    def set_limit(body: Amount, user=Depends(current), con=Depends(conn)):
        # Lowering is immediate; raising is not allowed past the current limit.
        with db.tx(con):
            now = con.execute("SELECT deposit_limit FROM users WHERE id=?", (user["id"],)).fetchone()[0]
            if body.amount > now:
                raise HTTPException(400, "You can lower your limit here. Ask support to raise it.")
            con.execute("UPDATE users SET deposit_limit=? WHERE id=?", (body.amount, user["id"]))
        return {"ok": True}

    @app.post("/api/limits/exclude")
    def exclude(body: Exclude, user=Depends(current), con=Depends(conn)):
        with db.tx(con):
            con.execute("UPDATE users SET excluded_until=MAX(excluded_until, ?) WHERE id=?",
                        (time.time() + body.days * 86400, user["id"]))
            engine.cancel_all(con, user["id"])
        return {"ok": True}

    # ---------- trading ----------
    def validate_supported_trade_features(body, *, allow_gtc: bool = True):
        ctype = (getattr(body, "contract_type", None) or "moneyline").strip().lower()
        if ctype not in engine.SUPPORTED_CONTRACT_TYPES:
            raise HTTPException(400, f"Unsupported contract type '{ctype}'")
        post_only = bool(getattr(body, "post_only", False))
        raw_tif = (getattr(body, "time_in_force", None) or getattr(body, "tif", None) or "gtc").strip().lower()
        allowed_tifs = ("gtc", "ioc", "fok")
        if raw_tif not in allowed_tifs:
            raise HTTPException(400, "Time in force must be gtc, ioc, or fok")
        if post_only and raw_tif != "gtc":
            raise HTTPException(400, "Post-only orders must use good-til-cancelled (gtc)")
        return raw_tif, post_only, ctype

    @app.get("/api/markets/{market_id}/constraints")
    def market_order_constraints(
        market_id: int,
        side: str = "yes",
        price: int = 50,
        user=Depends(current),
        con=Depends(conn),
    ):
        return engine.order_constraints(con, market_id, side, price, user_id=user["id"])

    @app.post("/api/quote")
    def quote(body: Quote, user=Depends(current), con=Depends(conn)):
        validate_supported_trade_features(body)
        may_play(user, con, body.market_id)
        result = engine.quote_buy(con, body.market_id, body.side, body.amount,
                                  body.max_price, s.fee_per_contract, user["id"])
        constraints = engine.order_constraints(
            con, body.market_id, body.side, body.max_price, user_id=user["id"]
        )
        enforce_position_limit(con, user["id"], body.market_id, result["contracts"], side=body.side)
        return {
            **result,
            "max_order_size": constraints["max_order_size"],
            "available_liquidity": constraints["available_liquidity"],
            "maker_quote_size": constraints["maker_quote_size"],
            "trader_liquidity": constraints["trader_liquidity"],
            "mm_configured_size": constraints["mm_configured_size"],
        }

    @app.post("/api/quote/cashout")
    def cashout_quote(body: Cashout, user=Depends(current), con=Depends(conn)):
        may_play(user, con, body.market_id)
        return engine.quote_cashout(con, user["id"], body.market_id, body.side,
                                    body.qty, s.fee_per_contract)

    @app.post("/api/orders")
    def order(body: Order, user=Depends(current), con=Depends(conn)):
        tif, post_only, _ = validate_supported_trade_features(body)
        legs = getattr(body, "legs", None)
        if legs:
            with db.tx(con):
                lifecycle.process_due(con, s.dispute_window_seconds)
                fresh = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
                for leg in legs:
                    mid = int(leg["market_id"])
                    may_play(fresh, con, mid)
                    enforce_position_limit(con, user["id"], mid, int(leg["qty"]), side=str(leg["side"]))
                result = engine.place_combo(con, user["id"], legs, s.fee_per_contract)
                for leg in legs:
                    mid = int(leg["market_id"])
                    engine.refresh_liquidity(con, mid, s.fee_per_contract)
                    evaluate_price_alerts(con, market_id=mid)
                return result
        with db.tx(con):
            lifecycle.process_due(con, s.dispute_window_seconds)
            fresh = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
            may_play(fresh, con, body.market_id)
            enforce_position_limit(con, user["id"], body.market_id, body.qty, side=body.side)
            result = engine.place_order(con, user["id"], body.market_id, body.side, body.price,
                                        body.qty, s.fee_per_contract, tif, post_only=post_only)
            engine.refresh_liquidity(con, body.market_id, s.fee_per_contract)
            if result.get("filled"):
                evaluate_price_alerts(con, market_id=body.market_id)
            return result

    @app.post("/api/quick-bets")
    def quick_bet(body: QuickBet, user=Depends(current), con=Depends(conn)):
        raw_tif, post_only, _ = validate_supported_trade_features(body, allow_gtc=False)
        exec_tif = "fok" if raw_tif == "fok" else "ioc"
        with db.tx(con):
            lifecycle.process_due(con, s.dispute_window_seconds)
            fresh = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
            may_play(fresh, con, body.market_id)
            quote = engine.quote_buy(con, body.market_id, body.side, body.amount,
                                     body.max_price, s.fee_per_contract, user["id"])
            constraints = engine.order_constraints(
                con, body.market_id, body.side, body.max_price, user_id=user["id"]
            )
            if not quote["contracts"]:
                raise engine.TradeError("No contracts are available at or below your maximum price")
            enforce_position_limit(con, user["id"], body.market_id, quote["contracts"], side=body.side)
            result = engine.place_order(con, user["id"], body.market_id, body.side,
                                        body.max_price, quote["contracts"], s.fee_per_contract,
                                        exec_tif, post_only=post_only)
            engine.refresh_liquidity(con, body.market_id, s.fee_per_contract)
            if result.get("filled"):
                evaluate_price_alerts(con, market_id=body.market_id)
            filled = result["filled"]
            cost = sum(fill["qty"] * fill["price"] for fill in result["fills"])
            fee = filled * s.fee_per_contract
            payout = filled * engine.PAYOUT
            return {**result, "contracts": filled,
                    "average_price": round(cost / filled, 2) if filled else None,
                    "cost": cost + fee, "fee": fee, "payout": payout,
                    "profit": payout - cost - fee,
                    "max_order_size": constraints["max_order_size"],
                    "available_liquidity": constraints["available_liquidity"],
                    "maker_quote_size": constraints["maker_quote_size"]}

    @app.post("/api/combos")
    @app.post("/api/combo")
    @app.post("/api/sports/nba/orders")
    def create_combo_order(body: ComboRequest, user=Depends(current), con=Depends(conn)):
        raw_legs = [leg.model_dump() for leg in body.legs]
        with db.tx(con):
            lifecycle.process_due(con, s.dispute_window_seconds)
            fresh = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
            for leg in raw_legs:
                mid = int(leg["market_id"])
                may_play(fresh, con, mid)
                enforce_position_limit(con, user["id"], mid, int(leg["qty"]), side=leg["side"])
            result = engine.place_combo(con, user["id"], raw_legs, s.fee_per_contract)
            for leg in raw_legs:
                mid = int(leg["market_id"])
                engine.refresh_liquidity(con, mid, s.fee_per_contract)
                evaluate_price_alerts(con, market_id=mid)
            return result

    @app.post("/api/sports/nba/combo/quote")
    def quote_combo_order(body: ComboRequest, user=Depends(current), con=Depends(conn)):
        legs_out = []
        total_cost = 0
        total_fee = 0
        for leg in body.legs:
            may_play(user, con, leg.market_id)
            est_cost = leg.price * leg.qty
            est_fee = leg.qty * s.fee_per_contract
            total_cost += est_cost
            total_fee += est_fee
            legs_out.append({
                "market_id": leg.market_id,
                "side": leg.side,
                "price": leg.price,
                "qty": leg.qty,
                "contract_type": leg.contract_type,
                "estimated_cost": est_cost,
                "fee": est_fee,
            })
        return {
            "leg_count": len(legs_out),
            "total_cost": total_cost,
            "total_fee": total_fee,
            "max_payout": sum(l["qty"] * engine.PAYOUT for l in legs_out),
            "legs": legs_out,
        }

    @app.get("/api/combos")
    def list_combos(user=Depends(current), con=Depends(conn)):
        rows = con.execute(
            "SELECT * FROM combos WHERE user_id=? ORDER BY id DESC LIMIT 50",
            (user["id"],)).fetchall()
        out = []
        for row in rows:
            legs = [dict(l) for l in con.execute(
                "SELECT * FROM combo_legs WHERE combo_id=? ORDER BY id",
                (row["id"],)).fetchall()]
            out.append({**dict(row), "legs": legs})
        return out

    @app.post("/api/positions/cashout")
    def cashout(body: Cashout, user=Depends(current), con=Depends(conn)):
        with db.tx(con):
            lifecycle.process_due(con, s.dispute_window_seconds)
            fresh = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
            may_play(fresh, con, body.market_id)
            engine.quote_cashout(con, user["id"], body.market_id, body.side,
                                 body.qty, s.fee_per_contract)
            result = engine.place_order(con, user["id"], body.market_id, engine.other(body.side),
                                        99, body.qty, s.fee_per_contract, "ioc")
            filled = result["filled"]
            received = sum(fill["qty"] * (engine.PAYOUT - fill["price"] -
                                          s.fee_per_contract) for fill in result["fills"])
            engine.refresh_liquidity(con, body.market_id, s.fee_per_contract)
            return {**result, "side": body.side, "contracts": filled, "receive": received,
                    "unfilled": body.qty - filled}

    @app.delete("/api/orders/{order_id}")
    def cancel(order_id: int, user=Depends(current), con=Depends(conn)):
        with db.tx(con):
            engine.cancel_order(con, user["id"], order_id)
        return {"ok": True}

    # ---------- money ----------
    def settle_payment(con, payment_id, status):
        """Apply a final provider status exactly once."""
        if status == "pending":
            return
        with db.tx(con):
            p = con.execute("SELECT * FROM payments WHERE id=? AND status='pending'", (payment_id,)).fetchone()
            if not p:
                return
            con.execute("UPDATE payments SET status=? WHERE id=?", (status, payment_id))
            deposit_ok = p["direction"] == "deposit" and status == "success"
            refund = p["direction"] == "withdrawal" and status == "failed"
            if deposit_ok or refund:
                kind = "deposit" if deposit_ok else "refund"
                db.post(con, p["amount"], kind, user_id=p["user_id"], ref=p["reference"])
                db.post(con, -p["amount"], kind, account="external", ref=p["reference"])

    def check_payment(con, p):
        try:
            p_rail = p["rail"] if "rail" in p.keys() else None
            settle_payment(con, p["id"], pay.status(p["direction"], p["reference"], rail=p_rail))
        except Exception:
            log.exception("status check failed for payment %s", p["id"])
        return con.execute("SELECT status FROM payments WHERE id=?", (p["id"],)).fetchone()[0]

    def begin_payment(con, user, direction, amount, rail="momo", account_hint=""):
        reference = str(uuid.uuid4())
        with db.tx(con):
            fresh = con.execute("SELECT * FROM users WHERE id=?", (user["id"],)).fetchone()
            if direction == "deposit":
                may_play(fresh, con)
                used = con.execute(
                    "SELECT COALESCE(SUM(amount),0) FROM payments WHERE user_id=? AND direction='deposit' "
                    "AND status<>'failed' AND created>?", (user["id"], time.time() - 86400)).fetchone()[0]
                if used + amount > fresh["deposit_limit"]:
                    raise HTTPException(400, f"Over your 24-hour deposit limit of {fresh['deposit_limit']:,} RWF")
            else:
                if s.mode == "real" and fresh["kyc_status"] != "verified":
                    raise HTTPException(403, "Verify your national ID first")
                if amount > fresh["balance"] - engine.reserved(con, user["id"], s.fee_per_contract):
                    raise HTTPException(400, "Not enough available balance")
                # Hold the money before calling the provider.
                db.post(con, -amount, "withdrawal", user_id=user["id"], ref=reference)
                db.post(con, amount, "withdrawal", account="external", ref=reference)
            pay_cols = {r["name"] for r in con.execute("PRAGMA table_info(payments)").fetchall()}
            if "rail" in pay_cols and "account_hint" in pay_cols:
                pid = con.execute(
                    "INSERT INTO payments (user_id, direction, amount, reference, rail, account_hint, created) "
                    "VALUES (?,?,?,?,?,?,?)",
                    (user["id"], direction, amount, reference, rail, account_hint, time.time())).lastrowid
            else:
                pid = con.execute(
                    "INSERT INTO payments (user_id, direction, amount, reference, created) VALUES (?,?,?,?,?)",
                    (user["id"], direction, amount, reference, time.time())).lastrowid
        try:
            pay.start(direction, reference, amount, user["phone"], rail=rail, account_hint=account_hint)
        except Exception:
            # The provider may still have received it, so stay pending; reconciliation decides.
            log.exception("could not confirm start of payment %s", pid)
            return {"id": pid, "status": "pending", "rail": rail}
        p = con.execute("SELECT * FROM payments WHERE id=?", (pid,)).fetchone()
        return {"id": pid, "status": check_payment(con, p), "rail": rail}

    def validate_supported_rail(body: Amount):
        rail = (body.rail or body.method or "momo").strip().lower()
        if rail not in payments.SUPPORTED_RAILS:
            raise HTTPException(400, f"Unsupported payment method '{rail}'")
        return rail

    @app.post("/api/deposit")
    def deposit(body: Amount, user=Depends(current), con=Depends(conn)):
        rail = validate_supported_rail(body)
        if user["is_admin"]:
            raise HTTPException(403, "Admin accounts cannot hold or deposit funds")
        return begin_payment(con, user, "deposit", body.amount, rail=rail, account_hint=body.account_hint.strip())

    @app.post("/api/withdraw")
    def withdraw(body: Amount, user=Depends(current), con=Depends(conn)):
        rail = validate_supported_rail(body)
        if user["is_admin"]:
            raise HTTPException(403, "Admin accounts cannot hold or withdraw funds")
        return begin_payment(con, user, "withdrawal", body.amount, rail=rail, account_hint=body.account_hint.strip())

    @app.post("/api/payments/webhook/{provider_name}")
    async def payment_webhook(provider_name: str, request: Request, con=Depends(conn)):
        rail = provider_name.strip().lower()
        if rail not in payments.SUPPORTED_RAILS:
            raise HTTPException(404, "Unknown payment provider")
        raw = await request.body()
        sig = request.headers.get("X-Esekoko-Signature") or request.headers.get("X-Signature") or ""
        if not s.payment_webhook_secret or not payments.verify_webhook_signature(raw, sig, s.payment_webhook_secret):
            raise HTTPException(401, "Invalid webhook signature")
        try:
            payload = json.loads(raw.decode("utf-8"))
        except Exception:
            raise HTTPException(400, "Invalid JSON payload")
        reference = str(payload.get("reference") or payload.get("tx_ref") or payload.get("externalId") or "").strip()
        raw_status = str(payload.get("status") or "").strip().lower()
        mapped = {
            "success": "success",
            "successful": "success",
            "completed": "success",
            "settled": "success",
            "ts": "success",
            "failed": "failed",
            "rejected": "failed",
            "tf": "failed",
        }.get(raw_status)
        if not reference or not mapped:
            raise HTTPException(400, "Missing reference or final status")
        p = con.execute("SELECT id FROM payments WHERE reference=?", (reference,)).fetchone()
        if not p:
            raise HTTPException(404, "Payment reference not found")
        settle_payment(con, p["id"], mapped)
        return {"ok": True, "reference": reference, "status": mapped}

    @app.post("/api/payments/{payment_id}/refresh")
    def refresh(payment_id: int, user=Depends(current), con=Depends(conn)):
        p = con.execute("SELECT * FROM payments WHERE id=? AND user_id=?",
                        (payment_id, user["id"])).fetchone()
        if not p:
            raise HTTPException(404, "No such payment")
        return {"status": check_payment(con, p) if p["status"] == "pending" else p["status"]}

    # ---------- admin ----------
    @app.get("/api/admin/readiness")
    def admin_readiness(user=Depends(admin_roles("read_only"))):
        return {
            **s.readiness(),
            "cache": cache.health(),
            "postgres": pg.health(),
        }

    @app.get("/api/admin/overview")
    def overview(user=Depends(admin_roles("read_only")), con=Depends(conn)):
        return {"kyc": [dict(r) for r in con.execute(
                    "SELECT id, name, phone, nid_last4 FROM users WHERE kyc_status='pending'")],
                "accounts": dict(con.execute("SELECT name, balance FROM system_accounts").fetchall()),
                "pending_payments": con.execute(
                    "SELECT COUNT(*) FROM payments WHERE status='pending'").fetchone()[0]}

    @app.get("/api/admin/dashboard")
    def dashboard(user=Depends(admin_roles("read_only")), con=Depends(conn)):
        now = time.time()
        bot = con.execute(
            "SELECT id,balance FROM users WHERE is_bot=1 LIMIT 1").fetchone()
        funding = 0
        if bot:
            funding = con.execute(
                "SELECT COALESCE(SUM(amount),0) FROM ledger "
                "WHERE user_id=? AND kind='liquidity-funding'",
                (bot["id"],)).fetchone()[0]
        ledger_sum = con.execute("SELECT COALESCE(SUM(amount),0) FROM ledger").fetchone()[0]
        user_mismatch = con.execute(
            "SELECT COUNT(*) FROM users u WHERE u.balance<>("
            "SELECT COALESCE(SUM(amount),0) FROM ledger l "
            "WHERE l.user_id=u.id AND l.account='user')").fetchone()[0]
        system_mismatch = con.execute(
            "SELECT COUNT(*) FROM system_accounts s WHERE s.balance<>("
            "SELECT COALESCE(SUM(amount),0) FROM ledger l "
            "WHERE l.account=s.name)").fetchone()[0]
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
                "SELECT COUNT(*) FROM sessions WHERE expires>?", (now,)).fetchone()[0],
            "volume": total_volume,
            "human_volume": human_volume,
            "bot_volume": bot_volume,
            "open_interest": con.execute(
                "SELECT COALESCE(SUM(yes+no),0) FROM positions").fetchone()[0],
            "fees": con.execute(
                "SELECT balance FROM system_accounts WHERE name='fees'").fetchone()[0],
            "bot_profit_loss": (bot["balance"] - funding) if bot else 0,
            "pending_tasks": {
                "kyc": con.execute(
                    "SELECT COUNT(*) FROM users WHERE kyc_status='pending'").fetchone()[0],
                "closed_markets": con.execute(
                    "SELECT COUNT(*) FROM markets WHERE status='closed'").fetchone()[0],
                "open_disputes": con.execute(
                    "SELECT COUNT(*) FROM disputes WHERE status='open'").fetchone()[0],
                "adjustments": con.execute(
                    "SELECT COUNT(*) FROM settlement_adjustments WHERE status='proposed'"
                ).fetchone()[0],
            },
            "integrations": {
                "payments": {
                    "provider": s.payment_provider,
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

    @app.get("/api/admin/connectors")
    def admin_connectors(user=Depends(admin_roles("read_only")), con=Depends(conn)):
        rows = con.execute(
            "SELECT * FROM connectors ORDER BY type,name").fetchall()
        return {
            "registry": connectors.registry(),
            "instances": [connector_view(row) for row in rows],
        }

    @app.get("/api/admin/data-sources")
    def admin_data_sources(user=Depends(admin_roles("read_only")), con=Depends(conn)):
        rows = con.execute(
            "SELECT * FROM data_sources ORDER BY name").fetchall()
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
            config = connectors.decrypt_config(
                row["config_encrypted"], s.connector_secret_key)
            for key in [*definition["secret_fields"], "api_key", "bearer_token"]:
                if key in config:
                    config[key] = "********"
            instances.append({
                "id": row["id"], "source_key": row["source_key"], "name": row["name"],
                "enabled": bool(row["enabled"]), "config": config,
                "health": row["health"], "last_success": row["last_success"],
                "last_error": row["last_error"],
                "requests_used_today": row["requests_used_today"],
                "request_limit": row["request_limit"],
                "next_run": (lambda next_row: next_row["next_run"] if next_row else None)(
                    con.execute(
                        "SELECT next_run FROM sync_jobs WHERE source_id=? "
                        "ORDER BY next_run LIMIT 1", (row["id"],)).fetchone()),
            })
        return {"registry": sources.registry(), "instances": instances}

    @app.post("/api/admin/data-sources")
    def save_data_source(body: DataSourceSave,
                         user=Depends(admin_roles("cap:sources_config")), con=Depends(conn)):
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
                    (body.source_key, body.name.strip(), int(body.enabled),
                     connectors.encrypt_config(config, s.connector_secret_key),
                     "unknown", body.request_limit, now, now)).lastrowid
                audit_admin(con, user["id"], "data-source-created", "data_source",
                            source_id, {"source_key": body.source_key,
                                        "enabled": body.enabled})
                if body.enabled and body.source_key == "sportscore":
                    con.execute(
                        "INSERT INTO sync_jobs "
                        "(source_id,job_type,schedule_seconds,next_run,lease_owner,lease_expiry) "
                        "VALUES (?,?,?,?,NULL,NULL)",
                        (source_id, "live", 900, now))
                    con.execute(
                        "INSERT INTO sync_jobs "
                        "(source_id,job_type,schedule_seconds,next_run,lease_owner,lease_expiry) "
                        "VALUES (?,?,?,?,NULL,NULL)",
                        (source_id, "full", 21600, now))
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

    @app.post("/api/admin/data-sources/{source_id}/test")
    def test_data_source(source_id: int,
                         user=Depends(admin_roles("cap:sources_config")), con=Depends(conn)):
        row = con.execute("SELECT * FROM data_sources WHERE id=?", (source_id,)).fetchone()
        if not row:
            raise HTTPException(404, "No such data source")
        config = connectors.decrypt_config(row["config_encrypted"], s.connector_secret_key)
        started = time.time()

        def _record_test(outcome: str, *, http_status: int = 200, error: str | None = None, reqs: int = 0):
            ended = time.time()
            err_msg = (str(error)[:500] or None) if error else None
            def _write(c):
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
                "feature_enabled": s.feature_bnr_fx,
                "url": config.get("api_url") or bnr_fx.DEFAULT_FX_API_URL,
                "mode": "remote_or_manual" if s.feature_bnr_fx else "manual_upload_only",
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
            _record_test("success" if ok else "error", error=None if ok else "API-Football disabled or API key missing")
            return res
        if row["source_key"] == "rdb":
            res = {
                "ok": True,
                "mode": "manual_snapshot_parser_only",
            }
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
                (now, used + 1, today, now, source_id))
            con.execute(
                "INSERT INTO sync_runs "
                "(source_id,job_type,started,ended,outcome,http_status,requests_used,records_changed) "
                "VALUES (?,?,?,?,?,?,?,?)",
                (source_id, "test", now, time.time(), "success", 200, 1, 0))
        return {"ok": True, "status": "Dummy source is ready"}

    @app.put("/api/admin/data-sources/{source_id}")
    def update_data_source(source_id: int, body: DataSourceSave,
                           user=Depends(admin_roles("cap:sources_config")), con=Depends(conn)):
        row = con.execute("SELECT * FROM data_sources WHERE id=?", (source_id,)).fetchone()
        if not row:
            raise HTTPException(404, "No such data source")
        old_config = connectors.decrypt_config(
            row["config_encrypted"], s.connector_secret_key)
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
                (body.name.strip(), int(body.enabled),
                 connectors.encrypt_config(config, s.connector_secret_key),
                 body.request_limit, time.time(), source_id))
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

    @app.post("/api/admin/data-sources/{source_id}/sync")
    def sync_data_source(source_id: int,
                         user=Depends(admin_roles("cap:sources_config")), con=Depends(conn)):
        row = con.execute("SELECT * FROM data_sources WHERE id=?", (source_id,)).fetchone()
        if not row:
            raise HTTPException(404, "No such data source")
        if row["source_key"] == "sportscore":
            config = connectors.decrypt_config(row["config_encrypted"], s.connector_secret_key)
            competition_slug = config.get("competition_slug") or "national-basketball-association"
            now = time.time()
            today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
            used = row["requests_used_today"] if row["request_day"] == today else 0
            if used + 11 > row["request_limit"]:
                raise HTTPException(429, "SportScore sync would exceed the daily request cap")
            records_changed = 0
            requests_used = 0
            all_records = []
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
                    for provider_ref, record in merged_by_ref.items():
                        existing = con.execute(
                            "SELECT id FROM games WHERE sport='basketball' AND league=? AND provider_ref=?",
                            (competition_slug, provider_ref)).fetchone()
                        periods_json = (
                            json.dumps(record["periods"], separators=(",", ":"))
                            if record.get("periods") is not None else None
                        )
                        live_min = (
                            str(record["live_minute"])
                            if record.get("live_minute") is not None else None
                        )
                        if existing:
                            con.execute(
                                "UPDATE games SET status=?,status_text=?,home_score=?,away_score=?,"
                                "start_time=COALESCE(?,start_time),home_team_name=?,away_team_name=?,live_minute=?,"
                                "periods_json=COALESCE(?,periods_json),"
                                "source_key='sportscore',last_updated=?,freshness=?,updated=? WHERE id=?",
                                (record["status"], record["status_text"], record["home_score"],
                                 record["away_score"], record["start_time"], record["home"], record["away"],
                                 live_min, periods_json,
                                 now, "final" if record["status"] == "finished" else "fresh",
                                 now, existing["id"]))
                            game_id = existing["id"]
                        else:
                            game_id = con.execute(
                                "INSERT INTO games "
                                "(sport,league,provider_ref,status,status_text,home_score,away_score,"
                                "start_time,home_team_name,away_team_name,live_minute,periods_json,"
                                "source_key,last_updated,freshness,updated) "
                                "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                                ("basketball", competition_slug, provider_ref, record["status"],
                                 record["status_text"], record["home_score"], record["away_score"],
                                 record["start_time"], record["home"], record["away"],
                                 live_min, periods_json, "sportscore", now,
                                 "final" if record["status"] == "finished" else "fresh", now)).lastrowid
                        records_changed += 1
                        if competition_slug == "national-basketball-association":
                            if record["status"] in ("finished", "final"):
                                close_or_pause_game_market(con, game_id, now)
                    con.execute(
                        "INSERT INTO standings (sport,league,payload,updated) VALUES (?,?,?,?)",
                        ("basketball", competition_slug,
                         json.dumps(standings_payload, separators=(",", ":")), now))
            except HTTPException:
                raise
            except Exception as exc:
                err_text = str(exc)[:500]
                with db.tx(con):
                    con.execute(
                        "UPDATE data_sources SET health='error',last_error=?,updated=? WHERE id=?",
                        (err_text, now, source_id))
                    con.execute(
                        "INSERT INTO sync_runs "
                        "(source_id,job_type,started,ended,outcome,http_status,requests_used,records_changed,error) "
                        "VALUES (?,?,?,?,?,?,?,?,?)",
                        (source_id, "manual", now, time.time(), "error", None, requests_used, 0, err_text))
                raise HTTPException(502, "SportScore synchronization failed")
            today = dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")
            used = row["requests_used_today"] if row["request_day"] == today else 0
            with db.tx(con):
                con.execute(
                    "UPDATE data_sources SET health='healthy',last_success=?,last_error=NULL,"
                    "requests_used_today=?,request_day=?,updated=? WHERE id=?",
                    (now, used + requests_used, today, now, source_id))
                con.execute(
                    "INSERT INTO sync_runs "
                    "(source_id,job_type,started,ended,outcome,http_status,requests_used,records_changed) "
                    "VALUES (?,?,?,?,?,?,?,?)",
                    (source_id, "manual", now, time.time(), "success", 200,
                     requests_used, records_changed))
            return {"ok": True, "status": "SportScore sync completed",
                    "requests_used": requests_used, "records_changed": records_changed}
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
            raise HTTPException(
                501,
                "rdb has a manual snapshot parser only and no remote sync endpoint yet",
            )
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
                (now, used + 1, today, now, source_id))
            con.execute(
                "INSERT INTO sync_runs "
                "(source_id,job_type,started,ended,outcome,http_status,requests_used,records_changed) "
                "VALUES (?,?,?,?,?,?,?,?)",
                (source_id, "manual", now, time.time(), "success", 200, 1, 0))
        return {"ok": True, "status": "Dummy sync completed"}

    @app.post("/api/admin/data-sources/{source_id}/sync/live")
    def sync_sportscore_live(source_id: int,
                             user=Depends(admin_roles("cap:sources_config")), con=Depends(conn)):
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
                    ("Request budget exhausted; live sync stopped", now, source_id))
                con.execute(
                    "INSERT INTO sync_runs "
                    "(source_id,job_type,started,ended,outcome,http_status,requests_used,error) "
                    "VALUES (?,?,?,?,?,?,?,?)",
                    (source_id, "live", now, now, "budget_exhausted", 429, 0,
                     "Request budget exhausted"))
            raise HTTPException(429, "Source request budget exhausted; live sync stopped")
        now = time.time()
        started = now
        try:
            payload = sportscore.live()
            actual_requests = max(1, sportscore.LAST_REQUEST_ATTEMPTS)
            if used + actual_requests > row["request_limit"]:
                raise HTTPException(429, "SportScore live request would exceed the daily request cap")
            records = [
                record for record in sportscore.normalize_matches(payload)
                if record.get("competition_slug") == "national-basketball-association"
            ]
            with db.tx(con):
                for record in records:
                    provider_ref = str(record["provider_ref"])
                    existing = con.execute(
                        "SELECT id,home_score,away_score FROM games WHERE sport='basketball' "
                        "AND league='national-basketball-association' AND provider_ref=?",
                        (provider_ref,),).fetchone()
                    periods_json = (
                        json.dumps(record["periods"], separators=(",", ":"))
                        if record.get("periods") is not None else None
                    )
                    live_min = (
                        str(record["live_minute"])
                        if record.get("live_minute") is not None else None
                    )
                    score_changed = False
                    if existing:
                        score_changed = (
                            str(existing["home_score"]) != str(record["home_score"])
                            or str(existing["away_score"]) != str(record["away_score"])
                        )
                        con.execute(
                            "UPDATE games SET status=?,status_text=?,home_score=?,away_score=?,"
                            "start_time=COALESCE(?,start_time),home_team_name=?,away_team_name=?,live_minute=?,"
                            "periods_json=COALESCE(?,periods_json),"
                            "source_key='sportscore',last_updated=?,freshness=?,updated=? WHERE id=?",
                            (record["status"], record["status_text"], record["home_score"],
                             record["away_score"], record["start_time"], record["home"], record["away"],
                             live_min, periods_json, now,
                             "final" if record["status"] == "finished" else "fresh",
                             now, existing["id"]))
                        game_id = existing["id"]
                    else:
                        game_id = con.execute(
                            "INSERT INTO games "
                            "(sport,league,provider_ref,status,status_text,home_score,away_score,"
                            "start_time,home_team_name,away_team_name,live_minute,periods_json,"
                            "source_key,last_updated,freshness,updated) "
                            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                            ("basketball", "national-basketball-association", provider_ref,
                             record["status"], record["status_text"], record["home_score"],
                             record["away_score"], record["start_time"], record["home"], record["away"],
                             live_min, periods_json, "sportscore", now,
                             "final" if record["status"] == "finished" else "fresh", now)).lastrowid
                    linked_m = con.execute(
                        "SELECT market_id FROM market_links WHERE entity_type='game' AND entity_id=? ORDER BY id LIMIT 1",
                        (game_id,),
                    ).fetchone()
                    market_id = linked_m["market_id"] if linked_m else None
                    if record["status"] in ("finished", "final"):
                        close_or_pause_game_market(con, game_id, now)
                    elif market_id and score_changed:
                        engine.refresh_liquidity(con, market_id, s.fee_per_contract)
        except Exception as exc:
            with db.tx(con):
                con.execute(
                    "UPDATE data_sources SET health='error',last_error=?,updated=? WHERE id=?",
                    (str(exc)[:500], now, source_id))
                con.execute(
                    "INSERT INTO sync_runs "
                    "(source_id,job_type,started,ended,outcome,http_status,requests_used,error) "
                    "VALUES (?,?,?,?,?,?,?,?)",
                    (source_id, "live", started, time.time(), "error", None, 1, str(exc)[:500]))
            raise HTTPException(502, "SportScore live sync failed")
        with db.tx(con):
            con.execute(
                "UPDATE data_sources SET health='healthy',last_success=?,last_error=NULL,"
                "requests_used_today=?,request_day=?,updated=? WHERE id=?",
                (now, used + actual_requests, today, now, source_id))
            con.execute(
                "INSERT INTO sync_runs "
                "(source_id,job_type,started,ended,outcome,http_status,requests_used,records_changed) "
                "VALUES (?,?,?,?,?,?,?,?)",
                (source_id, "live", started, time.time(), "success", 200,
                 actual_requests, len(records)))
        return {"ok": True, "requests_used": actual_requests, "records_changed": len(records)}

    @app.get("/api/admin/data-sources/{source_id}/runs")
    def data_source_runs(source_id: int,
                         user=Depends(admin_roles("read_only")), con=Depends(conn)):
        rows = con.execute(
            "SELECT * FROM sync_runs WHERE source_id=? ORDER BY id DESC LIMIT 20",
            (source_id,)).fetchall()
        return [dict(row) for row in rows]

    @app.post("/api/admin/connectors")
    def save_connector(body: ConnectorSave,
                       user=Depends(admin_roles("cap:sources_config")), con=Depends(conn)):
        try:
            connectors.validate_config(body.type, body.config)
        except ValueError as exc:
            raise HTTPException(400, str(exc))
        now = time.time()
        with db.tx(con):
            connector_id = con.execute(
                "INSERT INTO connectors "
                "(type,name,enabled,config_encrypted,next_run_at,created,updated) "
                "VALUES (?,?,?,?,?,?,?)",
                (body.type, body.name.strip(), int(body.enabled),
                 connectors.encrypt_config(body.config, s.connector_secret_key),
                 now, now, now)).lastrowid
            audit_admin(con, user["id"], "connector-created", "connector",
                        connector_id, {"type": body.type, "enabled": body.enabled})
        return {"id": connector_id}

    @app.put("/api/admin/connectors/{connector_id}")
    def update_connector(connector_id: int, body: ConnectorUpdate,
                         user=Depends(admin_roles("cap:sources_config")), con=Depends(conn)):
        row = con.execute(
            "SELECT * FROM connectors WHERE id=?", (connector_id,)).fetchone()
        if not row:
            raise HTTPException(404, "No such connector")
        old_config = connectors.decrypt_config(
            row["config_encrypted"], s.connector_secret_key)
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
                "UPDATE connectors SET name=?,enabled=?,config_encrypted=?,updated=? "
                "WHERE id=?",
                (body.name.strip(), int(body.enabled),
                 connectors.encrypt_config(body.config, s.connector_secret_key),
                 time.time(), connector_id))
            audit_admin(con, user["id"], "connector-updated", "connector",
                        connector_id, {"enabled": body.enabled})
        return {"ok": True}

    @app.post("/api/admin/connectors/{connector_id}/test")
    def test_connector(connector_id: int,
                       user=Depends(admin_roles("cap:sources_config")), con=Depends(conn)):
        try:
            row, config = connectors.connector_config(
                con, connector_id, s.connector_secret_key)
            return connectors.test_connector(row["type"], config)
        except ValueError as exc:
            raise HTTPException(400, str(exc))

    @app.post("/api/admin/connectors/{connector_id}/run")
    def run_connector(connector_id: int,
                      user=Depends(admin_roles("cap:sources_config")), con=Depends(conn)):
        try:
            result = connectors.run_connector(
                con, connector_id, s.connector_secret_key)
        except ValueError as exc:
            raise HTTPException(400, str(exc))
        return result

    @app.get("/api/admin/connectors/{connector_id}/runs")
    def connector_runs(connector_id: int,
                       user=Depends(admin_roles("read_only")), con=Depends(conn)):
        rows = con.execute(
            "SELECT * FROM connector_runs WHERE connector_id=? ORDER BY id DESC LIMIT 100",
            (connector_id,)).fetchall()
        return [dict(row) for row in rows]

    @app.get("/api/admin/connectors/proposals")
    def connector_proposals(user=Depends(admin_roles("resolver", "read_only")),
                            con=Depends(conn)):
        rows = con.execute(
            "SELECT p.*,c.type,c.name FROM connector_proposals p "
            "JOIN connectors c ON c.id=p.connector_id ORDER BY p.id DESC LIMIT 200"
        ).fetchall()
        return [dict(row) for row in rows]

    @app.post("/api/admin/connectors/proposals/{proposal_id}/promote")
    def promote_connector_proposal(
        proposal_id: int,
        body: ConnectorProposalPromoteRequest | None = None,
        user=Depends(admin_roles("cap:determination_propose")),
        con=Depends(conn),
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
            audit_admin(con, user["id"], "connector-proposal-promoted", "connector_proposal",
                        proposal_id, {"determination_id": result["id"], "market_id": proposal["market_id"]})
        return result

    @app.post("/api/admin/evidence/capture")
    def capture_evidence(
        body: EvidenceCaptureRequest,
        user=Depends(admin_roles("resolver", "market_creator", "owner")),
        con=Depends(conn),
    ):
        if not body.url and not body.content_base64:
            raise HTTPException(400, "Provide a URL to snapshot or an uploaded artifact")
        if body.url and body.content_base64:
            raise HTTPException(400, "Provide either a URL snapshot or an uploaded file, not both")
        if body.url:
            try:
                # HTTP fetch and disk archive write run strictly outside any DB write transaction
                payload = evidence.capture_url_snapshot(con, body.url.strip())
                with db.tx(con):
                    audit_admin(con, user["id"], "evidence-captured", "raw_payload",
                                payload["id"], {"mode": "url", "sha256": payload["sha256"]})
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
            # Write artifact file to disk strictly outside any DB write transaction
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
                audit_admin(con, user["id"], "evidence-captured", "raw_payload",
                            payload["id"], {"mode": "upload", "sha256": payload["sha256"]})
            return payload
        except ValueError as exc:
            raise HTTPException(400, str(exc))

    @app.get("/api/admin/evidence/{payload_id}")
    def download_evidence(
        payload_id: int,
        user=Depends(admin_roles("resolver", "read_only")),
        con=Depends(conn),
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

    @app.get("/api/admin/observations")
    def admin_observations(
        source: str = "",
        series_code: str = "",
        user=Depends(admin_roles("resolver", "read_only")),
        con=Depends(conn),
    ):
        clauses = ["1=1"]
        args = []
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

    @app.post("/api/admin/observations")
    def create_manual_observation(
        body: ManualObservationCreate,
        user=Depends(admin_roles("cap:sources_run")),
        con=Depends(conn),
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

    @app.post("/api/admin/sources/nisr_cpi/run")
    def run_nisr_cpi_source(
        body: NisrCpiRunRequest,
        user=Depends(admin_roles("cap:sources_run")),
        con=Depends(conn),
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
                    result["observation_yoy"]["id"]
                    if result.get("observation_yoy")
                    else None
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
                _record_gate_outcome(con, "nisr_cpi", ok=True)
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
            def _nisr_err(c):
                runner.record_operator_sync_run(
                    c,
                    source_key="nisr_cpi",
                    job_type="operator-run",
                    started=run_started,
                    outcome="error",
                    error=str(exc),
                )
                _record_gate_outcome(c, "nisr_cpi", ok=False, error=str(exc))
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
                "SELECT * FROM observations WHERE id=?",
                (result["observation_yoy"]["id"],),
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
                (result["raw_payload"]["url"] if result.get("raw_payload") else None)
                or nisr_cpi.canonical_cpi_url(body.period)
            )
            html_headline = (
                result["html_parsed"].get("headline_urban_yoy")
                if result.get("html_parsed")
                else None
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

    def _record_gate_outcome(con, source_key: str, *, ok: bool, error: str | None = None):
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

    def _detect_market_source_key(con, market_row) -> str | None:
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
        if market_row["category"] == "Culture" or "rotten tomatoes" in text or "youtube charts" in text or "culture feed" in text:
            return "culture_feed"
        return None

    def _increment_manual_confirmation(con, market_row):
        source_key = _detect_market_source_key(con, market_row)
        if not source_key:
            return
        now = time.time()
        con.execute(
            "INSERT OR IGNORE INTO source_automation_gates "
            "(source_key,auto_propose_enabled,manual_confirmations_count,required_confirmations,"
            "shadow_parity_days,always_manual,consecutive_errors,last_error,updated) "
            "VALUES (?,0,0,6,0,0,0,NULL,?)",
            (source_key, now),
        )
        con.execute(
            "UPDATE source_automation_gates "
            "SET manual_confirmations_count=manual_confirmations_count+1,updated=? "
            "WHERE source_key=?",
            (now, source_key),
        )

    @app.post("/api/admin/sources/rpl/run")
    def run_rpl_source(
        body: RplRunRequest,
        user=Depends(admin_roles("cap:sources_run")),
        con=Depends(conn),
    ):
        html_bytes = body.html_text.encode("utf-8") if body.html_text else None
        standings_bytes = body.standings_html_text.encode("utf-8") if body.standings_html_text else None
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
                _record_gate_outcome(con, "rpl_official", ok=True)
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
            def _rpl_err(c):
                runner.record_operator_sync_run(
                    c,
                    source_key="rpl_official",
                    job_type=f"operator-{body.target}",
                    started=run_started,
                    outcome="error",
                    error=str(exc),
                )
                _record_gate_outcome(c, "rpl_official", ok=False, error=str(exc))
            db.tx_retry(con, _rpl_err)
            raise HTTPException(400, str(exc))

    @app.post("/api/admin/sources/bnr_fx/run")
    def run_bnr_fx_source(
        body: BnrFxRunRequest,
        user=Depends(admin_roles("cap:sources_run")),
        con=Depends(conn),
    ):
        raw_bytes = body.raw_text.encode("utf-8") if body.raw_text else None
        if body.fetch_remote and not s.feature_bnr_fx:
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
                    bypass_feature_flag=bool(s.feature_bnr_fx),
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
                bypass_feature_flag=bool(s.feature_bnr_fx),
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
                _record_gate_outcome(con, "bnr_fx", ok=True)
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
            def _bnr_fx_blocked(c):
                runner.record_operator_sync_run(c, source_key="bnr_fx", job_type="operator-run", started=run_started, outcome="error", error=str(exc))
                _record_gate_outcome(c, "bnr_fx", ok=False, error=str(exc))
            db.tx_retry(con, _bnr_fx_blocked)
            raise HTTPException(403, str(exc))
        except bnr_fx.BnrOutlierError as exc:
            def _bnr_fx_outlier(c):
                runner.record_operator_sync_run(c, source_key="bnr_fx", job_type="operator-run", started=run_started, outcome="error", error=str(exc))
                _record_gate_outcome(c, "bnr_fx", ok=False, error=str(exc))
            db.tx_retry(con, _bnr_fx_outlier)
            raise HTTPException(422, str(exc))
        except bnr_fx.BnrSourceError as exc:
            def _bnr_fx_err(c):
                runner.record_operator_sync_run(c, source_key="bnr_fx", job_type="operator-run", started=run_started, outcome="error", error=str(exc))
                _record_gate_outcome(c, "bnr_fx", ok=False, error=str(exc))
            db.tx_retry(con, _bnr_fx_err)
            raise HTTPException(400, str(exc))

    @app.post("/api/admin/sources/bnr_cbr/run")
    def run_bnr_cbr_source(
        body: BnrCbrRunRequest,
        user=Depends(admin_roles("cap:sources_run")),
        con=Depends(conn),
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
                runner.record_operator_sync_run(con, source_key="bnr_cbr", job_type="operator-run", started=run_started, outcome="success", records_changed=1, http_status=200)
                _record_gate_outcome(con, "bnr_cbr", ok=True)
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
            def _bnr_cbr_err(c):
                runner.record_operator_sync_run(c, source_key="bnr_cbr", job_type="operator-run", started=run_started, outcome="error", error=str(exc))
                _record_gate_outcome(c, "bnr_cbr", ok=False, error=str(exc))
            db.tx_retry(con, _bnr_cbr_err)
            raise HTTPException(400, str(exc))

    @app.post("/api/admin/sources/open_meteo/run")
    def run_open_meteo_source(
        body: OpenMeteoRunRequest,
        user=Depends(admin_roles("cap:sources_run")),
        con=Depends(conn),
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
                runner.record_operator_sync_run(con, source_key="open_meteo", job_type="operator-run", started=run_started, outcome="success", records_changed=1, http_status=200)
                _record_gate_outcome(con, "open_meteo", ok=True)
            return result
        except open_meteo.WeatherSourceError as exc:
            def _om_err(c):
                runner.record_operator_sync_run(c, source_key="open_meteo", job_type="operator-run", started=run_started, outcome="error", error=str(exc))
                _record_gate_outcome(c, "open_meteo", ok=False, error=str(exc))
            db.tx_retry(con, _om_err)
            raise HTTPException(400, str(exc))

    @app.post("/api/admin/sources/rse/run")
    def run_rse_source(
        body: RseRunRequest,
        user=Depends(admin_roles("cap:sources_run")),
        con=Depends(conn),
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
                runner.record_operator_sync_run(con, source_key="rse", job_type="operator-run", started=run_started, outcome="success", records_changed=1, http_status=200)
                _record_gate_outcome(con, "rse", ok=True)
            return result
        except rse.CorporateSourceError as exc:
            def _rse_err(c):
                runner.record_operator_sync_run(c, source_key="rse", job_type="operator-run", started=run_started, outcome="error", error=str(exc))
                _record_gate_outcome(c, "rse", ok=False, error=str(exc))
            db.tx_retry(con, _rse_err)
            raise HTTPException(400, str(exc))

    @app.post("/api/admin/sources/worldbank/run")
    def run_worldbank_source(
        body: WorldBankRunRequest,
        user=Depends(admin_roles("cap:sources_run")),
        con=Depends(conn),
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
                runner.record_operator_sync_run(con, source_key="worldbank", job_type="operator-run", started=run_started, outcome="success", records_changed=1, http_status=200)
                _record_gate_outcome(con, "worldbank", ok=True)
            return result
        except worldbank.WorldBankSourceError as exc:
            def _wb_err(c):
                runner.record_operator_sync_run(c, source_key="worldbank", job_type="operator-run", started=run_started, outcome="error", error=str(exc))
                _record_gate_outcome(c, "worldbank", ok=False, error=str(exc))
            db.tx_retry(con, _wb_err)
            raise HTTPException(400, str(exc))

    @app.post("/api/admin/sources/culture/run")
    def run_culture_source(
        body: CultureRunRequest,
        user=Depends(admin_roles("cap:sources_run")),
        con=Depends(conn),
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
                _record_gate_outcome(con, "culture_feed", ok=True)
            return result
        except culture.CultureSourceError as exc:
            def _culture_err(c):
                runner.record_operator_sync_run(
                    c,
                    source_key="culture_feed",
                    job_type="operator-run",
                    started=run_started,
                    outcome="error",
                    error=str(exc),
                )
                _record_gate_outcome(c, "culture_feed", ok=False, error=str(exc))
            db.tx_retry(con, _culture_err)
            raise HTTPException(400, str(exc))

    @app.post("/api/admin/bnr/mpc-halt")
    def bnr_mpc_trading_halt(
        body: MpcHaltRequest,
        user=Depends(admin_roles("resolver", "owner")),
        con=Depends(conn),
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
                halted.append({
                    "market_id": m["id"],
                    "previous_status": prev_status,
                    "status": new_status,
                    "orders_cancelled": cancelled,
                })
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

    @app.get("/api/admin/automation-gates")
    def list_automation_gates(
        user=Depends(admin_roles("resolver", "owner", "read_only")),
        con=Depends(conn),
    ):
        rows = con.execute(
            "SELECT * FROM source_automation_gates ORDER BY source_key"
        ).fetchall()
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
            "mode": s.mode,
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
                "bnr_fx": bool(s.feature_bnr_fx),
                "bnr_cbr": bool(s.feature_bnr_cbr),
                "api_football": bool(s.feature_api_football),
            },
        }

    @app.post("/api/admin/automation-gates/{source_key}")
    def toggle_automation_gate(
        source_key: str,
        body: AutomationGateToggle,
        user=Depends(admin_roles("cap:automation_gates_write")),
        con=Depends(conn),
    ):
        if body.enabled:
            require_step_up(user)
        with db.tx(con):
            row = con.execute(
                "SELECT * FROM source_automation_gates WHERE source_key=?",
                (source_key,),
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

    @app.post("/api/admin/observations/{obs_id}/promote")
    def promote_observation(
        obs_id: int,
        body: ObservationPromoteRequest,
        user=Depends(admin_roles("cap:determination_propose")),
        con=Depends(conn),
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
            audit_admin(con, user["id"], "observation-promoted", "observation", obs_id,
                        {"determination_id": result["id"], "market_id": body.market_id,
                         "outcome": eval_result["proposed_outcome"]})
        return result

    @app.get("/api/admin/publication-calendar")
    def admin_publication_calendar(
        user=Depends(admin_roles("resolver", "market_creator", "read_only")),
        con=Depends(conn),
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
                row["expected_publication_at"] is not None
                and row["expected_publication_at"] < now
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

    @app.get("/api/admin/webhooks")
    def admin_webhooks(user=Depends(admin_roles("read_only")), con=Depends(conn)):
        rows = con.execute(
            "SELECT id,url,event_types,enabled,created FROM webhooks ORDER BY id DESC"
        ).fetchall()
        return [dict(row) for row in rows]

    @app.post("/api/admin/webhooks")
    def save_webhook(body: WebhookSave,
                     user=Depends(admin_roles("cap:webhooks_write")), con=Depends(conn)):
        try:
            connectors.safe_url(body.url)
        except ValueError as exc:
            raise HTTPException(400, str(exc))
        if not body.event_types:
            raise HTTPException(400, "Choose at least one event")
        now = time.time()
        with db.tx(con):
            webhook_id = con.execute(
                "INSERT INTO webhooks (url,secret_encrypted,event_types,enabled,created)"
                " VALUES (?,?,?,?,?)",
                (body.url, connectors.encrypt_config(
                    {"secret": body.secret}, s.connector_secret_key),
                 json.dumps(body.event_types), 1, now)).lastrowid
            audit_admin(con, user["id"], "webhook-created", "webhook",
                        webhook_id, {"event_types": body.event_types})
        return {"id": webhook_id}

    @app.post("/api/admin/webhooks/{webhook_id}/test")
    def test_webhook(webhook_id: int,
                     user=Depends(admin_roles("cap:webhooks_write")), con=Depends(conn)):
        row = con.execute(
            "SELECT id FROM webhooks WHERE id=?", (webhook_id,)).fetchone()
        if not row:
            raise HTTPException(404, "No such webhook")
        with db.tx(con):
            connectors.create_webhook_delivery(
                con, webhook_id, "test", {"ok": True, "brand": branding.BRAND["name"]})
        connectors.process_webhook_deliveries(con, s.connector_secret_key)
        delivery = con.execute(
            "SELECT * FROM webhook_deliveries WHERE webhook_id=? ORDER BY id DESC LIMIT 1",
            (webhook_id,)).fetchone()
        return dict(delivery)

    @app.get("/api/admin/api-keys")
    def admin_api_keys(user=Depends(admin_roles("cap:api_keys_manage")), con=Depends(conn)):
        rows = con.execute(
            "SELECT id,name,prefix,scopes,rate_limit,enabled,created,last_used_at "
            "FROM api_keys ORDER BY id DESC").fetchall()
        return [dict(row) for row in rows]

    @app.post("/api/admin/api-keys")
    def create_api_key(body: ApiKeyCreate,
                       user=Depends(admin_roles("cap:api_keys_manage")), con=Depends(conn)):
        require_step_up(user)
        if body.scopes != ["markets:read"]:
            raise HTTPException(400, "The demo API key only supports markets:read")
        token = "esekoko_" + secrets.token_urlsafe(32)
        now = time.time()
        with db.tx(con):
            key_id = con.execute(
                "INSERT INTO api_keys "
                "(name,key_hash,prefix,scopes,rate_limit,enabled,created)"
                " VALUES (?,?,?,?,?,?,?)",
                (body.name.strip(), sha(token), token[:12], json.dumps(body.scopes),
                 body.rate_limit, 1, now)).lastrowid
            audit_admin(con, user["id"], "api-key-created", "api_key",
                        key_id, {"scopes": body.scopes, "rate_limit": body.rate_limit})
        return {"id": key_id, "key": token}

    @app.delete("/api/admin/api-keys/{key_id}")
    def revoke_api_key(key_id: int,
                       user=Depends(admin_roles("cap:api_keys_manage")), con=Depends(conn)):
        with db.tx(con):
            result = con.execute(
                "UPDATE api_keys SET enabled=0 WHERE id=? AND enabled=1",
                (key_id,))
            if result.rowcount == 0:
                raise HTTPException(404, "No active API key")
            audit_admin(con, user["id"], "api-key-revoked", "api_key",
                        key_id, {})
        return {"ok": True}

    @app.get("/api/admin/roles")
    def admin_roles_list(user=Depends(admin_roles("read_only"))):
        return rbac.role_definitions_payload()

    @app.post("/api/admin/users/{user_id}/role")
    def assign_admin_role(user_id: int, body: RoleAssignment,
                          user=Depends(admin_roles("owner")), con=Depends(conn)):
        require_step_up(user)
        if body.role not in rbac.ALL_ADMIN_ROLES_SET:
            raise HTTPException(400, "Unknown admin role")
        with db.tx(con):
            target = con.execute(
                "SELECT id,is_admin,admin_role FROM users WHERE id=?", (user_id,)).fetchone()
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

    @app.get("/api/admin/users")
    def admin_users(q: str = "", user=Depends(admin_roles("cap:users_read")),
                    con=Depends(conn)):
        query = "%"+q.strip()+"%"
        rows = con.execute(
            "SELECT id,phone,name,is_admin,admin_role,kyc_status,balance,"
            "deposit_limit,excluded_until,created FROM users "
            "WHERE is_bot=0 AND (phone LIKE ? OR name LIKE ?) "
            "ORDER BY created DESC LIMIT 200", (query, query)).fetchall()
        return [dict(row) for row in rows]

    @app.get("/api/admin/users/{user_id}")
    def admin_user(user_id: int, user=Depends(admin_roles("cap:users_read")),
                   con=Depends(conn)):
        target = con.execute(
            "SELECT id,phone,name,is_admin,admin_role,kyc_status,balance,"
            "deposit_limit,excluded_until,created FROM users "
            "WHERE id=? AND is_bot=0", (user_id,)).fetchone()
        if not target:
            raise HTTPException(404, "No such user")
        positions = con.execute(
            "SELECT p.*,m.title,m.title_rw,m.title_en,m.title_fr,m.status "
            "FROM positions p JOIN markets m ON m.id=p.market_id "
            "WHERE p.user_id=? ORDER BY p.market_id", (user_id,)).fetchall()
        ledger = con.execute(
            "SELECT id,amount,kind,ref,created FROM ledger "
            "WHERE user_id=? AND account='user' ORDER BY id DESC LIMIT 200",
            (user_id,)).fetchall()
        orders = con.execute(
            "SELECT o.id,o.market_id,o.side,o.price,o.remaining,o.status,m.title "
            "FROM orders o JOIN markets m ON m.id=o.market_id "
            "WHERE o.user_id=? ORDER BY o.id DESC LIMIT 100", (user_id,)).fetchall()
        return {
            "user": dict(target),
            "positions": [dict(row) for row in positions],
            "ledger": [dict(row) for row in ledger],
            "orders": [dict(row) for row in orders],
        }

    @app.post("/api/admin/users/{user_id}/limits")
    def change_user_limit(user_id: int, body: UserLimit,
                          user=Depends(admin_roles("support")), con=Depends(conn)):
        with db.tx(con):
            target = con.execute(
                "SELECT id FROM users WHERE id=? AND is_bot=0", (user_id,)).fetchone()
            if not target:
                raise HTTPException(404, "No such user")
            con.execute("UPDATE users SET deposit_limit=? WHERE id=?",
                        (body.deposit_limit, user_id))
            audit_admin(con, user["id"], "deposit-limit-changed", "user", user_id,
                        {"deposit_limit": body.deposit_limit, "reason": body.reason.strip()})
        return {"deposit_limit": body.deposit_limit}

    @app.post("/api/admin/users/{user_id}/suspend")
    def suspend_user(user_id: int, body: SuspendUser,
                     user=Depends(admin_roles("support")), con=Depends(conn)):
        with db.tx(con):
            target = con.execute(
                "SELECT id FROM users WHERE id=? AND is_bot=0", (user_id,)).fetchone()
            if not target:
                raise HTTPException(404, "No such user")
            excluded_until = time.time() + body.days * 86400 if body.days else 0
            con.execute("UPDATE users SET excluded_until=? WHERE id=?",
                        (excluded_until, user_id))
            if body.days:
                con.execute("DELETE FROM sessions WHERE user_id=?", (user_id,))
                engine.cancel_all(con, user_id)
            audit_admin(con, user["id"], "user-suspended" if body.days else "user-unsuspended",
                        "user", user_id,
                        {"days": body.days, "reason": body.reason.strip()})
        return {"excluded_until": excluded_until}

    @app.get("/api/admin/finance")
    def admin_finance(user=Depends(admin_roles("cap:finance_read")),
                      con=Depends(conn)):
        ledger = con.execute(
            "SELECT l.id,l.user_id,l.account,l.amount,l.kind,l.ref,l.created,"
            "u.name AS user_name FROM ledger l LEFT JOIN users u ON u.id=l.user_id "
            "ORDER BY l.id DESC LIMIT 500").fetchall()
        payments = con.execute(
            "SELECT p.*,u.name AS user_name FROM payments p "
            "JOIN users u ON u.id=p.user_id ORDER BY p.id DESC LIMIT 200").fetchall()
        accounts = con.execute(
            "SELECT name,balance FROM system_accounts ORDER BY name").fetchall()
        return {
            "accounts": [dict(row) for row in accounts],
            "ledger": [dict(row) for row in ledger],
            "payments": [dict(row) for row in payments],
        }

    @app.get("/api/admin/risk")
    def admin_risk(user=Depends(admin_roles("read_only")), con=Depends(conn)):
        trades = con.execute(
            "WITH ranked AS ("
            "SELECT t.*, LAG(t.yes_price) OVER "
            "(PARTITION BY t.market_id ORDER BY t.id) AS previous_price "
            "FROM trades t)"
            "SELECT r.*,m.title,m.closes_at,"
            "o1.user_id AS taker_user,o2.user_id AS maker_user,"
            "u1.name AS taker_name,u2.name AS maker_name "
            "FROM ranked r JOIN markets m ON m.id=r.market_id "
            "JOIN orders o1 ON o1.id=r.taker_order "
            "JOIN orders o2 ON o2.id=r.maker_order "
            "JOIN users u1 ON u1.id=o1.user_id JOIN users u2 ON u2.id=o2.user_id "
            "ORDER BY r.id DESC LIMIT 300").fetchall()
        limits = con.execute(
            "SELECT r.*,u.name AS user_name,m.title AS market_title "
            "FROM risk_limits r JOIN users u ON u.id=r.user_id "
            "JOIN markets m ON m.id=r.market_id ORDER BY r.created DESC").fetchall()
        positions = con.execute(
            "SELECT p.*,u.name AS user_name,m.title AS market_title "
            "FROM positions p JOIN users u ON u.id=p.user_id "
            "JOIN markets m ON m.id=p.market_id "
            "WHERE p.yes>0 OR p.no>0 ORDER BY (p.yes+p.no) DESC LIMIT 100").fetchall()
        emergency = con.execute(
            "SELECT value FROM meta WHERE key='trading_emergency_stop'").fetchone()
        return {
            "trades": [dict(row) for row in trades],
            "limits": [dict(row) for row in limits],
            "positions": [dict(row) for row in positions],
            "emergency_stop": emergency["value"] == "1" if emergency else False,
        }

    @app.post("/api/admin/risk/limits")
    def set_risk_limit(body: RiskLimit, user=Depends(admin_roles("cap:risk_write")),
                       con=Depends(conn)):
        with db.tx(con):
            target = con.execute(
                "SELECT id FROM users WHERE id=? AND is_bot=0", (body.user_id,)).fetchone()
            market = con.execute(
                "SELECT id FROM markets WHERE id=?", (body.market_id,)).fetchone()
            if not target or not market:
                raise HTTPException(404, "No such user or market")
            con.execute(
                "INSERT INTO risk_limits (user_id,market_id,position_limit,reason,"
                "actor_id,created) VALUES (?,?,?,?,?,?) "
                "ON CONFLICT(user_id,market_id) DO UPDATE SET "
                "position_limit=excluded.position_limit,reason=excluded.reason,"
                "actor_id=excluded.actor_id,created=excluded.created",
                (body.user_id, body.market_id, body.position_limit,
                 body.reason.strip(), user["id"], time.time()))
            audit_admin(con, user["id"], "risk-limit-set", "risk_limit",
                        body.user_id, {"market_id": body.market_id,
                                       "position_limit": body.position_limit,
                                       "reason": body.reason.strip()})
        return {"ok": True}

    @app.post("/api/admin/risk/emergency-stop")
    def emergency_stop(body: EmergencyStop, user=Depends(admin_roles("cap:emergency_stop")),
                       con=Depends(conn)):
        require_step_up(user)
        with db.tx(con):
            con.execute(
                "UPDATE meta SET value=? WHERE key='trading_emergency_stop'",
                ("1" if body.enabled else "0",))
            audit_admin(con, user["id"], "emergency-stop-changed", "settings", None,
                        {"enabled": body.enabled, "reason": body.reason.strip()},
                        reason=body.reason.strip(),
                        after={"emergency_stop": body.enabled})
        return {"enabled": body.enabled}

    @app.get("/api/admin/settings")
    def admin_settings(user=Depends(admin_roles("read_only")), con=Depends(conn)):
        emergency = con.execute(
            "SELECT value FROM meta WHERE key='trading_emergency_stop'").fetchone()
        liquidity = con.execute(
            "SELECT value FROM meta WHERE key='liquidity_bot_enabled'").fetchone()
        logos = con.execute(
            "SELECT value FROM meta WHERE key='logos_enabled'").fetchone()
        live_position_limit = con.execute(
            "SELECT value FROM meta WHERE key='nba_live_position_limit'").fetchone()
        return {
            "mode": s.mode,
            "fee": s.fee_per_contract,
            "dispute_window_seconds": s.dispute_window_seconds,
            "payment_provider": s.payment_provider,
            "emergency_stop": emergency["value"] == "1" if emergency else False,
            "liquidity_enabled": liquidity["value"] == "1" if liquidity else False,
            "logos_enabled": logos["value"] == "1" if logos else True,
            "nba_live_position_limit": int(live_position_limit["value"])
            if live_position_limit else 100,
        }

    @app.post("/api/admin/settings/logos")
    def admin_logos_setting(body: LogoSetting,
                            user=Depends(admin_roles("owner")), con=Depends(conn)):
        with db.tx(con):
            con.execute(
                "UPDATE meta SET value=? WHERE key='logos_enabled'",
                ("1" if body.enabled else "0",))
            audit_admin(con, user["id"], "logo-setting-changed", "settings", None,
                        {"enabled": body.enabled})
        return {"enabled": body.enabled}

    @app.get("/api/admin/audit")
    def admin_audit(user=Depends(admin_roles("read_only")), con=Depends(conn)):
        admin_rows = con.execute(
            "SELECT a.*,u.name AS actor_name FROM admin_audit a "
            "LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 300").fetchall()
        market_rows = con.execute(
            "SELECT a.*,u.name AS actor_name FROM market_audit a "
            "LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.id DESC LIMIT 300").fetchall()
        return {
            "admin": [dict(row) for row in admin_rows],
            "market": [dict(row) for row in market_rows],
        }

    @app.post("/api/admin/kyc/{user_id}/{decision}")
    def decide_kyc(user_id: int, decision: str,
                   body: KycDecision | None = None,
                   user=Depends(admin_roles("support")), con=Depends(conn)):
        if decision not in ("approve", "reject"):
            raise HTTPException(400, "approve or reject")
        reason = (body.reason if body else "").strip()
        with db.tx(con):
            target = con.execute(
                "SELECT id, kyc_status FROM users WHERE id=?", (user_id,)).fetchone()
            if not target:
                raise HTTPException(404, "User not found")
            if target["kyc_status"] != "pending":
                raise HTTPException(409, "KYC submission is not pending review")
            if decision == "approve":
                con.execute("UPDATE users SET kyc_status='verified' WHERE id=? AND kyc_status='pending'", (user_id,))
            else:
                con.execute("UPDATE users SET kyc_status='none', nid_hash=NULL, nid_last4=NULL "
                            "WHERE id=? AND kyc_status='pending'", (user_id,))
            audit_admin(
                con,
                user["id"],
                f"kyc-{decision}",
                "user",
                user_id,
                {"reason": reason} if reason else {},
            )
        return {"ok": True, "status": "verified" if decision == "approve" else "none"}

    @app.post("/api/admin/reconcile")
    def reconcile(user=Depends(admin_roles("finance")), con=Depends(conn)):
        rows = con.execute("SELECT * FROM payments WHERE status='pending'").fetchall()
        results = [check_payment(con, p) for p in rows]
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

    @app.post("/api/admin/markets")
    def new_market(body: NewMarket, user=Depends(admin_roles("market_creator")),
                   con=Depends(conn)):
        if (body.category not in seed.CATEGORIES or body.closes_at <= time.time()
                or body.closes_at <= body.opens_at
                or (body.expected_publication_at is not None
                    and body.expected_publication_at < body.closes_at)
                or (body.latest_determination_at is not None
                    and body.latest_determination_at < body.closes_at)):
            raise HTTPException(400, "Pick a valid category and ordered future market times")
        canonical_title = (body.title_en.strip() or body.title.strip())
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
                    (body.event_id,)).fetchone():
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
                con, body.category, canonical_title,
                body.rules_en.strip() or body.rules.strip(), canonical_source,
                body.closes_at, body.event_id, status="draft", open_at=body.opens_at,
                expected_publication_at=body.expected_publication_at,
                latest_determination_at=body.latest_determination_at,
                delay_policy=body.delay_policy.strip(), revision_policy=body.revision_policy.strip(),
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
                auto_wording=False)
            return {"id": market_id, "status": "draft"}

    @app.put("/api/admin/markets/{market_id}")
    def edit_market(market_id: int, body: NewMarket,
                    user=Depends(admin_roles("market_creator")), con=Depends(conn)):
        if (body.category not in seed.CATEGORIES or body.closes_at <= time.time()
                or body.closes_at <= body.opens_at):
            raise HTTPException(400, "Pick a valid category and ordered future market times")
        with db.tx(con):
            market = con.execute(
                "SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
            if not market:
                raise HTTPException(404, "No such market")
            if market["status"] not in ("draft", "scheduled"):
                raise HTTPException(409, "Only draft or scheduled markets can be edited")
            if con.execute(
                    "SELECT 1 FROM trades WHERE market_id=? LIMIT 1",
                    (market_id,)).fetchone():
                raise HTTPException(409, "Market rules are locked after trading starts")
            if body.event_id is not None:
                event = con.execute(
                    "SELECT category FROM events WHERE id=?", (body.event_id,)).fetchone()
                if not event or event["category"] != body.category:
                    raise HTTPException(400, "Market and event categories must match")
            con.execute(
                "UPDATE markets SET event_id=?,category=?,title=?,title_rw=?,title_en=?,"
                "title_fr=?,rules=?,rules_rw=?,rules_en=?,rules_fr=?,source=?,"
                "closes_at=?,open_at=?,expected_publication_at=?,"
                "latest_determination_at=?,delay_policy=?,revision_policy=?,"
                "cancellation_policy=? WHERE id=?",
                (body.event_id, body.category,
                 body.title_en.strip() or body.title.strip(),
                 body.title_rw.strip(), body.title_en.strip() or body.title.strip(),
                 body.title_fr.strip(), body.rules_en.strip() or body.rules.strip(),
                 body.rules_rw.strip(), body.rules_en.strip() or body.rules.strip(),
                 body.rules_fr.strip(), body.source.strip(), body.closes_at,
                 body.opens_at, body.expected_publication_at,
                 body.latest_determination_at, body.delay_policy.strip(),
                 body.revision_policy.strip(), body.cancellation_policy.strip(),
                 market_id))
            lifecycle.audit(con, market_id, "market-edited", market["status"],
                            market["status"], user["id"], {"edited": True})
            audit_admin(con, user["id"], "market-edited", "market", market_id,
                        {"status": market["status"]})
        return {"status": market["status"]}

    @app.post("/api/admin/markets/{market_id}/clone")
    def clone_market(market_id: int, body: CloneMarket,
                     user=Depends(admin_roles("market_creator")), con=Depends(conn)):
        if body.closes_at <= time.time() or body.closes_at <= body.opens_at:
            raise HTTPException(400, "Opening must precede closing")
        with db.tx(con):
            market = con.execute(
                "SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
            if not market:
                raise HTTPException(404, "No such market")
            clone_id = seed.insert(
                con, market["category"], market["title"], market["rules"],
                market["source"], body.closes_at, market["event_id"], status="draft",
                open_at=body.opens_at,
                expected_publication_at=market["expected_publication_at"],
                latest_determination_at=max(
                    market["latest_determination_at"] or body.closes_at, body.closes_at),
                delay_policy=market["delay_policy"],
                revision_policy=market["revision_policy"],
                cancellation_policy=market["cancellation_policy"],
                title_translations={
                    "rw": market["title_rw"], "en": market["title_en"],
                    "fr": market["title_fr"],
                },
                rule_translations={
                    "rw": market["rules_rw"], "en": market["rules_en"],
                    "fr": market["rules_fr"],
                })
            lifecycle.audit(con, clone_id, "market-cloned", None, "draft",
                            user["id"], {"source_market_id": market_id})
            audit_admin(con, user["id"], "market-cloned", "market", clone_id,
                        {"source_market_id": market_id})
        return {"id": clone_id, "status": "draft"}

    @app.post("/api/admin/markets/import")
    def import_markets(body: MarketImport,
                       user=Depends(admin_roles("market_creator")), con=Depends(conn)):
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
                    parsed = dt.datetime.fromisoformat(
                        row["closes_at"].strip().replace("Z", "+00:00"))
                    closes_at = parsed.timestamp()
                open_at = float(row.get("opens_at") or 0)
                if closes_at <= time.time() or closes_at <= open_at:
                    raise HTTPException(400, "CSV market times must be in the future and ordered")
                title = row["title"].strip()
                rules = row["rules"].strip()
                if len(title) < 10 or len(rules) < 20:
                    raise HTTPException(400, "CSV titles and rules are too short")
                market_id = seed.insert(
                    con, category, title, rules, row["source"].strip(), closes_at,
                    None, status="draft", open_at=open_at,
                    title_translations={
                        "rw": row.get("title_rw", "").strip(),
                        "en": row.get("title_en", "").strip() or title,
                        "fr": row.get("title_fr", "").strip(),
                    },
                    rule_translations={
                        "rw": row.get("rules_rw", "").strip(),
                        "en": row.get("rules_en", "").strip() or rules,
                        "fr": row.get("rules_fr", "").strip(),
                    })
                created.append(market_id)
                lifecycle.audit(con, market_id, "market-imported", None, "draft",
                                user["id"], {"source": "csv"})
            audit_admin(con, user["id"], "markets-imported", "market", None,
                        {"count": len(created)})
        return {"ids": created}

    @app.post("/api/admin/events")
    def new_event(body: NewEvent, user=Depends(admin_roles("market_creator")),
                  con=Depends(conn)):
        if body.category not in seed.CATEGORIES:
            raise HTTPException(400, "Pick a valid category")
        with db.tx(con):
            event_id = con.execute(
                "INSERT INTO events (category,title,title_rw,title_en,title_fr,description,"
                "description_rw,description_en,description_fr,mutually_exclusive,created) "
                "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                (body.category, body.title_en.strip() or body.title.strip(),
                 body.title_rw.strip(), body.title_en.strip() or body.title.strip(),
                 body.title_fr.strip(), body.description_en.strip() or body.description.strip(),
                 body.description_rw.strip(), body.description_en.strip() or body.description.strip(),
                 body.description_fr.strip(), int(body.mutually_exclusive), time.time())).lastrowid
            for content_type in ("title", "description"):
                for locale in db.LOCALES:
                    con.execute(
                        "INSERT INTO translation_reviews (locale,content_key,reviewed,updated) "
                        "VALUES (?,?,?,?)",
                        (locale, f"event.{event_id}.{content_type}", int(locale == "en"), time.time()),
                    )
        return {"id": event_id}

    @app.get("/api/admin/markets")
    def admin_markets(user=Depends(admin_roles("read_only")), con=Depends(conn)):
        return [market_view(con, row) for row in con.execute(
            "SELECT * FROM markets ORDER BY status, closes_at").fetchall()]

    @app.get("/api/admin/determinations/pending")
    def admin_pending_determinations(user=Depends(admin_roles("resolver", "read_only")),
                                     con=Depends(conn)):
        rows = con.execute(
            "SELECT d.*,m.title AS market_title,m.status AS market_status,"
            "u.name AS proposer_name,g.provider_ref,g.home_team_name,g.away_team_name,"
            "g.home_score,g.away_score,g.status AS game_status "
            "FROM determinations d "
            "JOIN markets m ON m.id=d.market_id "
            "JOIN users u ON u.id=d.proposer_id "
            "LEFT JOIN market_links ml ON ml.market_id=m.id AND ml.entity_type='game' "
            "LEFT JOIN games g ON g.id=ml.entity_id "
            "WHERE d.status='proposed' ORDER BY d.proposed_at,d.id").fetchall()
        pending = []
        for row in rows:
            item = dict(row)
            if row["provider_ref"]:
                home, away = game_team_names(row)
                item.update({"home_team_name": home, "away_team_name": away})
            pending.append(item)
        return pending

    @app.post("/api/admin/markets/{market_id}/wording")
    def update_market_wording(market_id: int, body: MarketWording,
                              user=Depends(admin_roles("market_creator")), con=Depends(conn)):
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
            lifecycle.audit(con, market_id, "wording-updated", market["status"], market["status"],
                            user["id"], {"wording_reviewed": True})
        return {"status": "ok", "wording_complete": True, "wording_reviewed": True}

    @app.post("/api/admin/markets/{market_id}/schedule")
    def schedule_market(market_id: int, body: ScheduleMarket,
                        user=Depends(admin_roles("market_creator")), con=Depends(conn)):
        now = time.time()
        if body.opens_at < now or body.closes_at <= body.opens_at:
            raise HTTPException(400, "Opening must be now or later, and before closing")
        with db.tx(con):
            lifecycle.process_due(con, s.dispute_window_seconds)
            market = con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
            if not market:
                raise HTTPException(404, "No such market")
            if market["status"] != "draft":
                raise HTTPException(409, "Only a draft market can be scheduled")
            if not all(market[f"title_{locale}"].strip()
                       and market[f"rules_{locale}"].strip() for locale in db.LOCALES):
                raise HTTPException(400, "Complete the market title and rules in all three languages")
            w_meta = _market_wording_meta(market)
            if not w_meta["wording_complete"]:
                raise HTTPException(
                    400,
                    f"Complete outcome labels and win conditions in EN, FR, and RW before publishing: {', '.join(w_meta['wording_missing'])}",
                )
            if market["event_id"] is not None:
                event = con.execute("SELECT * FROM events WHERE id=?", (market["event_id"],)).fetchone()
                if not event or not all(event[f"title_{locale}"].strip() for locale in db.LOCALES):
                    raise HTTPException(400, "Complete the event title in all three languages")
                if event["description_en"].strip() and not all(
                    event[f"description_{locale}"].strip() for locale in db.LOCALES
                ):
                    raise HTTPException(400, "Complete the event description in all three languages")
            if (market["expected_publication_at"] is not None
                    and market["expected_publication_at"] < body.closes_at):
                raise HTTPException(400, "Market must close before the expected result publication")
            con.execute(
                "UPDATE markets SET open_at=?, closes_at=?, latest_determination_at=MAX("
                "COALESCE(latest_determination_at,0),?,COALESCE(expected_publication_at,0)) WHERE id=?",
                (body.opens_at, body.closes_at, body.closes_at, market_id))
            lifecycle.transition(con, market_id, "draft", "scheduled", "market-scheduled",
                                 user["id"], {"opens_at": body.opens_at, "closes_at": body.closes_at})
        return {"status": "scheduled"}

    @app.post("/api/admin/markets/{market_id}/open")
    def open_market(market_id: int, user=Depends(admin_roles("market_creator")),
                    con=Depends(conn)):
        with db.tx(con):
            lifecycle.process_due(con, s.dispute_window_seconds)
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
                "JOIN games g ON g.id=ml.entity_id "
                "WHERE ml.market_id=? AND ml.entity_type='game' LIMIT 1",
                (market_id,)).fetchone()
            if game and (engine.nba_game_halted(game["status"], game["status_text"])
                         or not engine.nba_game_quote_allowed(con, market_id)):
                raise HTTPException(409, "This NBA game is not in a safe trading window")
            lifecycle.transition(con, market_id, "scheduled", "open", "market-opened",
                                 user["id"], {"opened_at": time.time()})
        return {"status": "open"}

    @app.post("/api/admin/markets/{market_id}/pause")
    def pause_market(market_id: int, user=Depends(admin_roles("market_creator")),
                     con=Depends(conn)):
        with db.tx(con):
            lifecycle.process_due(con, s.dispute_window_seconds)
            market = con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()
            if not market:
                raise HTTPException(404, "No such market")
            if market["status"] != "open":
                raise HTTPException(409, "Only an open market can be paused")
            cancelled = con.execute("UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
                        (market_id,)).rowcount
            lifecycle.transition(con, market_id, "open", "paused", "market-paused", user["id"],
                                 {"orders_cancelled": cancelled})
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

    @app.post("/api/admin/markets/{market_id}/resume")
    def resume_market(market_id: int, user=Depends(admin_roles("market_creator")),
                      con=Depends(conn)):
        with db.tx(con):
            lifecycle.process_due(con, s.dispute_window_seconds)
            market = con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()
            if not market:
                raise HTTPException(404, "No such market")
            if market["status"] != "paused":
                raise HTTPException(409, "Only a paused market can resume")
            game = con.execute(
                "SELECT g.id,g.status,g.status_text FROM market_links ml "
                "JOIN games g ON g.id=ml.entity_id "
                "WHERE ml.market_id=? AND ml.entity_type='game' LIMIT 1",
                (market_id,)).fetchone()
            if game:
                if engine.nba_game_halted(game["status"], game["status_text"]):
                    raise HTTPException(
                        409, "The provider still marks this game postponed or cancelled")
                if not engine.nba_game_quote_allowed(con, market_id):
                    raise HTTPException(
                        409, "The game is not currently inside a safe, fresh trading window")
            lifecycle.transition(con, market_id, "paused", "open", "market-resumed", user["id"])
            if game:
                lifecycle.audit(
                    con, market_id, "nba-game-reopened", "paused", "open", user["id"],
                    {"game_id": game["id"]})
                engine.refresh_liquidity(con, market_id, s.fee_per_contract)
        return {"status": "open"}

    @app.post("/api/admin/markets/{market_id}/close")
    def close_market(market_id: int, user=Depends(admin_roles("market_creator")),
                     con=Depends(conn)):
        with db.tx(con):
            lifecycle.process_due(con, s.dispute_window_seconds)
            market = con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()
            if not market:
                raise HTTPException(404, "No such market")
            if market["status"] == "closed":
                return {"status": "closed"}
            if market["status"] not in ("draft", "scheduled", "open", "paused"):
                raise HTTPException(409, "Market cannot be closed from its current state")
            cancelled = con.execute("UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
                        (market_id,)).rowcount
            lifecycle.transition(con, market_id, market["status"], "closed", "market-closed",
                                 user["id"], {"closed_at": time.time(), "orders_cancelled": cancelled})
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

    @app.post("/api/admin/markets/{market_id}/clarifications")
    def add_clarification(market_id: int, body: Clarification,
                          user=Depends(admin_roles("market_creator")), con=Depends(conn)):
        with db.tx(con):
            market = con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()
            if not market:
                raise HTTPException(404, "No such market")
            if market["status"] in lifecycle.FINAL_STATES:
                raise HTTPException(409, "Settled market rules cannot be changed")
            if not all((body.text_rw.strip(), body.text_en.strip() or body.text.strip(),
                        body.text_fr.strip())):
                raise HTTPException(400, "Complete the clarification in all three languages")
            now = time.time()
            clarification_id = con.execute(
                "INSERT INTO market_clarifications (market_id,author_id,text,text_rw,text_en,text_fr,created) "
                "VALUES (?,?,?,?,?,?,?)",
                (market_id, user["id"], body.text_en.strip() or body.text.strip(),
                 body.text_rw.strip(), body.text_en.strip() or body.text.strip(),
                 body.text_fr.strip(), now)).lastrowid
            lifecycle.audit(con, market_id, "clarification-added", market["status"],
                            market["status"], user["id"], {"clarification_id": clarification_id})
        return {"id": clarification_id}

    def _create_determination_proposal(
        con,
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
    ):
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
            (market_id,)).fetchone()
        provider_mismatch = 0
        hostname = (parsed_url.hostname or "").lower()
        # Reject unofficial FX mirror sites unconditionally
        if any(mir in hostname or mir in source_url.lower() for mir in bnr_fx.BLOCKED_MIRROR_DOMAINS):
            raise HTTPException(400, f"Unofficial FX mirror URL rejected ({hostname}); use official bnr.rw")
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
                        raise HTTPException(400, "RPL football determinations require an archived raw_payload_id")
                    try:
                        checklist = rpl_official.validate_rpl_checklist(checklist)
                    except rpl_official.RplSourceError as exc:
                        raise HTTPException(400, str(exc))
                    score = re.fullmatch(
                        r"\s*Home:\s*(\d+)\s*[;,]\s*Away:\s*(\d+)\s*",
                        observed_value, re.IGNORECASE)
                    if not score:
                        raise HTTPException(
                            400, "Record the official RPL score as 'Home: <score>; Away: <score>'")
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
                                or observed_away != int(game["away_score"]))
                        except (TypeError, ValueError):
                            provider_mismatch = 1
                else:
                    postp = rpl_official.check_postponement_void_due(
                        float(game["start_time"] or 0),
                    )
                    if not (postp["void_due"] or market["void_due"] or game["status"] in ("cancelled", "postponed")):
                        raise HTTPException(
                            409, "An RPL match can be proposed as Void only after the 7-day postponement window or cancellation")
            else:
                if parsed_url.scheme != "https" or not (
                        hostname == "nba.com" or hostname.endswith(".nba.com")):
                    raise HTTPException(400, "NBA game results require an official HTTPS NBA.com source")
                if outcome in ("yes", "no"):
                    if game["status"] not in ("finished", "final") \
                            or game["home_score"] is None or game["away_score"] is None:
                        raise HTTPException(409, "Wait for a final provider score before proposing a winner")
                    score = re.fullmatch(
                        r"\s*Home:\s*(\d+)\s*[;,]\s*Away:\s*(\d+)\s*",
                        observed_value, re.IGNORECASE)
                    if not score:
                        raise HTTPException(
                            400, "Record the NBA.com score as 'Home: <score>; Away: <score>'")
                    observed_home, observed_away = map(int, score.groups())
                    if observed_home == observed_away:
                        raise HTTPException(400, "A final NBA score cannot be tied after overtime")
                    winner = "home" if observed_home > observed_away else "away"
                    expected_outcome = "yes" if winner == game["market_outcome"] else "no"
                    if outcome != expected_outcome:
                        raise HTTPException(400, "The proposed outcome does not match the observed NBA.com score")
                    try:
                        provider_mismatch = int(
                            observed_home != int(game["home_score"])
                            or observed_away != int(game["away_score"]))
                    except (TypeError, ValueError):
                        provider_mismatch = 1
                elif not (engine.nba_game_halted(game["status"], game["status_text"])
                          or market["void_due"]):
                    raise HTTPException(
                        409, "A game can be proposed as Void only after cancellation or the 48-hour deadline")
                if provider_mismatch:
                    lifecycle.audit(
                        con, market_id, "nba-result-mismatch", "closed", "closed", proposer_id,
                        {"sportscore_home": game["home_score"],
                         "sportscore_away": game["away_score"],
                         "nba_com_observed": observed_value,
                         "source_url": source_url})
        if has_position(con, proposer_id, market_ids) or has_traded(con, proposer_id, market_ids):
            raise HTTPException(403, "Admins who hold or have traded this market/event cannot determine it")
        is_cpi_linked = bool(con.execute(
            "SELECT 1 FROM market_links WHERE market_id=? AND series_code LIKE 'RWA.CPI.%' LIMIT 1",
            (market_id,),
        ).fetchone())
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
        if checklist is not None and not (is_cpi_linked or is_cpi_text or is_cbr_market or (game and game["sport"] == "football")):
            fam_key = _detect_market_source_key(con, market)
            try:
                if fam_key == "bnr_fx":
                    checklist = bnr_fx.validate_bnr_fx_checklist(checklist)
                elif fam_key == "open_meteo":
                    checklist = open_meteo.validate_weather_checklist(checklist)
                elif fam_key in ("rse", "rdb"):
                    checklist = rse.validate_companies_checklist(checklist)
                elif fam_key == "culture_feed":
                    checklist = culture.validate_culture_checklist(checklist)
            except (bnr_fx.BnrSourceError, open_meteo.WeatherSourceError, rse.CorporateSourceError, culture.CultureSourceError) as exc:
                raise HTTPException(400, str(exc))
        active_market = con.execute(
            "SELECT 1 FROM determinations WHERE market_id=? "
            "AND status IN ('proposed','approved','disputed') LIMIT 1", (market_id,)).fetchone()
        if active_market:
            raise HTTPException(409, "This market already has an active determination")
        if event and event["mutually_exclusive"]:
            active = con.execute(
                "SELECT 1 FROM determinations d JOIN markets m ON m.id=d.market_id "
                "WHERE m.event_id=? AND m.id<>? "
                "AND d.status IN ('proposed','approved','disputed') LIMIT 1",
                (event["id"], market_id)).fetchone()
            if active:
                raise HTTPException(409, "Another determination is active for this event")
            should_close_siblings = (outcome == "yes") or (outcome == "void" and void_scope == "event")
            if should_close_siblings:
                siblings = con.execute(
                    "SELECT id, status FROM markets WHERE event_id=? AND id<>?",
                    (event["id"], market_id)).fetchall()
                for sibling in siblings:
                    if sibling["status"] in lifecycle.FINAL_STATES:
                        continue
                    if sibling["status"] in ("determined", "disputed"):
                        raise HTTPException(409, "A sibling market already has an active determination")
                    if sibling["status"] != "closed":
                        con.execute(
                            "UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
                            (sibling["id"],))
                        lifecycle.transition(con, sibling["id"], sibling["status"], "closed",
                                             "exclusive-event-market-closed", proposer_id)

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
                con, market_id, "secondary-source-mismatch-override", "closed", "closed",
                proposer_id, {
                    "secondary_source": secondary_source,
                    "secondary_value": secondary_value,
                    "observed_value": observed_value,
                    "override_reason": (mismatch_override_reason or "").strip(),
                },
            )

        checklist_json = (
            json.dumps(checklist, sort_keys=True, separators=(",", ":"))
            if checklist is not None else None
        )
        now = time.time()
        determination_id = con.execute(
            "INSERT INTO determinations (market_id,outcome,observed_value,source_url,evidence_copy,"
            "proposer_id,provider_mismatch,status,proposed_at,raw_payload_id,evidence_sha256,"
            "evidence_artifact_path,retrieved_at,cross_check_status,secondary_source,"
            "secondary_value,checklist_json,void_scope) "
            "VALUES (?,?,?,?,?,?,?,'proposed',?,?,?,?,?,?,?,?,?,?)",
            (market_id, outcome, observed_value.strip(), source_url,
             evidence_copy.strip(), proposer_id, provider_mismatch, now,
             raw_payload_id, evidence_sha256, evidence_artifact_path, retrieved_at,
             cross_check_status, secondary_source, secondary_value, checklist_json,
             void_scope)).lastrowid
        lifecycle.audit(con, market_id, "determination-proposed", "closed", "closed",
                        proposer_id, {"determination_id": determination_id,
                                      "outcome": outcome,
                                      "void_scope": void_scope,
                                      "raw_payload_id": raw_payload_id,
                                      "evidence_sha256": evidence_sha256,
                                      "cross_check_status": cross_check_status})
        return {
            "id": determination_id,
            "status": "proposed",
            "void_scope": void_scope,
            "provider_mismatch": bool(provider_mismatch),
            "raw_payload_id": raw_payload_id,
            "evidence_sha256": evidence_sha256,
            "cross_check_status": cross_check_status,
        }

    @app.post("/api/admin/markets/{market_id}/determine")
    def propose_determination(market_id: int, body: DeterminationProposal,
                              user=Depends(admin_roles("cap:determination_propose")), con=Depends(conn)):
        lifecycle_tick(con)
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

    @app.post("/api/admin/markets/{market_id}/determinations/{determination_id}/reject")
    def reject_determination(market_id: int, determination_id: int, body: ReviewReason,
                             user=Depends(admin_roles("cap:determination_approve")), con=Depends(conn)):
        with db.tx(con):
            market, event, market_ids = market_scope(con, market_id)
            determination = con.execute(
                "SELECT * FROM determinations WHERE id=? AND market_id=? AND status='proposed'",
                (determination_id, market_id)).fetchone()
            if not determination:
                raise HTTPException(409, "No proposed determination to reject")
            if determination["proposer_id"] == user["id"]:
                raise HTTPException(403, "A different admin must review this determination")
            if (has_position(con, user["id"], market_ids)
                    or has_traded(con, user["id"], market_ids)
                    or has_position(con, determination["proposer_id"], market_ids)
                    or has_traded(con, determination["proposer_id"], market_ids)):
                raise HTTPException(403, "Neither admin may hold or have traded this market/event")
            con.execute("UPDATE determinations SET status='rejected' WHERE id=?",
                        (determination_id,))
            lifecycle.audit(con, market_id, "determination-rejected", market["status"],
                            market["status"], user["id"],
                            {"determination_id": determination_id, "reason": body.reason.strip()})
        return {"status": "rejected"}

    @app.post("/api/admin/markets/{market_id}/determinations/{determination_id}/approve")
    def approve_determination(market_id: int, determination_id: int,
                              user=Depends(admin_roles("cap:determination_approve")), con=Depends(conn)):
        lifecycle_tick(con)
        with db.tx(con):
            market, event, market_ids = market_scope(con, market_id)
            determination = con.execute(
                "SELECT * FROM determinations WHERE id=? AND market_id=?",
                (determination_id, market_id)).fetchone()
            if not determination or determination["status"] != "proposed":
                raise HTTPException(409, "No proposed determination to approve")
            if determination["proposer_id"] == user["id"]:
                raise HTTPException(403, "A different admin must approve this determination")
            if market["status"] != "closed":
                raise HTTPException(409, "Market must be closed before approval")
            if market["void_due"] and determination["outcome"] != "void":
                raise HTTPException(409, "This market is past its latest determination date; approve Void only")
            if (has_position(con, user["id"], market_ids) or has_traded(con, user["id"], market_ids)
                    or has_position(con, determination["proposer_id"], market_ids)
                    or has_traded(con, determination["proposer_id"], market_ids)):
                raise HTTPException(403, "Neither admin may hold or have traded this market/event")
            if event and event["mutually_exclusive"] and determination["outcome"] == "yes":
                winner = con.execute(
                    "SELECT 1 FROM markets m WHERE m.event_id=? AND m.id<>? AND ("
                    "(m.status IN ('determined','disputed','settled','voided') AND m.outcome='yes') "
                    "OR EXISTS (SELECT 1 FROM determinations d WHERE d.market_id=m.id AND d.status IN ('approved','disputed','settled') AND d.outcome='yes')"
                    ") LIMIT 1", (event["id"], market_id)).fetchone()
                if winner:
                    raise HTTPException(409, "A sibling event outcome is already Yes")
            now = time.time()
            dispute_until = now + s.dispute_window_seconds
            con.execute(
                "UPDATE determinations SET approver_id=?, approved_at=?, dispute_until=?, status='approved' "
                "WHERE id=?", (user["id"], now, dispute_until, determination_id))
            lifecycle.transition(con, market_id, "closed", "determined", "determination-approved",
                                 user["id"], {"determination_id": determination_id,
                                              "dispute_until": dispute_until})
            _increment_manual_confirmation(con, market)
        return {"status": "determined", "dispute_until": dispute_until}

    @app.post("/api/admin/determinations/approve-bulk")
    def approve_determinations_bulk(body: BulkDeterminationApproval,
                                    user=Depends(admin_roles("cap:determination_approve")), con=Depends(conn)):
        lifecycle_tick(con)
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
                    (determination_id, market_id)).fetchone()
                if not determination or determination["status"] != "proposed":
                    raise HTTPException(409, "Every item must have a proposed determination")
                if determination["proposer_id"] == user["id"]:
                    raise HTTPException(403, "A different admin must approve each determination")
                if market["status"] != "closed":
                    raise HTTPException(409, "Every market must be closed before approval")
                if market["void_due"] and determination["outcome"] != "void":
                    raise HTTPException(409, "Past-deadline markets can only be approved as Void")
                if (has_position(con, user["id"], market_ids)
                        or has_traded(con, user["id"], market_ids)
                        or has_position(con, determination["proposer_id"], market_ids)
                        or has_traded(con, determination["proposer_id"], market_ids)):
                    raise HTTPException(
                        403, "Neither admin may hold or have traded any market in the batch")
                if event and event["mutually_exclusive"] and determination["outcome"] == "yes":
                    winner = con.execute(
                        "SELECT 1 FROM markets m WHERE m.event_id=? AND m.id<>? AND ("
                        "(m.status IN ('determined','disputed','settled','voided') AND m.outcome='yes') "
                        "OR EXISTS (SELECT 1 FROM determinations d WHERE d.market_id=m.id AND d.status IN ('approved','disputed','settled') AND d.outcome='yes')"
                        ") LIMIT 1",
                        (event["id"], market_id)).fetchone()
                    if winner:
                        raise HTTPException(409, "A sibling event outcome is already Yes")
                now = time.time()
                dispute_until = now + s.dispute_window_seconds
                con.execute(
                    "UPDATE determinations SET approver_id=?,approved_at=?,"
                    "dispute_until=?,status='approved' WHERE id=?",
                    (user["id"], now, dispute_until, determination_id))
                lifecycle.transition(
                    con, market_id, "closed", "determined", "determination-approved",
                    user["id"], {"determination_id": determination_id,
                                 "dispute_until": dispute_until, "bulk": True})
                _increment_manual_confirmation(con, market)
                approved.append({"market_id": market_id,
                                 "determination_id": determination_id,
                                 "dispute_until": dispute_until})
        return {"approved": approved}

    @app.post("/api/markets/{market_id}/disputes")
    def file_dispute(market_id: int, body: Dispute,
                     user=Depends(current), con=Depends(conn)):
        lifecycle_tick(con)
        with db.tx(con):
            market, event, market_ids = market_scope(con, market_id)
            if market["status"] not in ("determined", "disputed"):
                raise HTTPException(409, "There is no determination open for dispute")
            determination = con.execute(
                "SELECT * FROM determinations WHERE market_id=? AND status IN ('approved','disputed') "
                "ORDER BY id DESC LIMIT 1", (market_id,)).fetchone()
            if not determination or determination["dispute_until"] <= time.time():
                raise HTTPException(409, "The dispute window has closed")
            traded = has_traded(con, user["id"], market_ids if event and event["mutually_exclusive"]
                                else [market_id])
            if not traded:
                raise HTTPException(403, "Only users who traded this market/event can dispute")
            if con.execute(
                    "SELECT 1 FROM disputes WHERE market_id=? AND user_id=? LIMIT 1",
                    (market_id, user["id"])).fetchone():
                raise HTTPException(409, "You have already disputed this market")
            dispute_id = con.execute(
                "INSERT INTO disputes (market_id,determination_id,user_id,reason,created) "
                "VALUES (?,?,?,?,?)",
                (market_id, determination["id"], user["id"], body.reason.strip(), time.time())).lastrowid
            con.execute("UPDATE determinations SET status='disputed' WHERE id=?",
                        (determination["id"],))
            if market["status"] == "determined":
                lifecycle.transition(con, market_id, "determined", "disputed",
                                     "determination-disputed", user["id"],
                                     {"dispute_id": dispute_id})
            else:
                lifecycle.audit(con, market_id, "additional-dispute-filed",
                                "disputed", "disputed", user["id"],
                                {"dispute_id": dispute_id})
        return {"id": dispute_id, "status": "disputed"}

    @app.post("/api/admin/markets/{market_id}/disputes/{dispute_id}")
    def decide_dispute(market_id: int, dispute_id: int, body: DisputeDecision,
                       user=Depends(admin_roles("cap:dispute_resolve")), con=Depends(conn)):
        if body.action not in ("dismiss", "uphold"):
            raise HTTPException(400, "Action must be dismiss or uphold")
        lifecycle_tick(con)
        with db.tx(con):
            dispute = con.execute(
                "SELECT * FROM disputes WHERE id=? AND market_id=? AND status='open'",
                (dispute_id, market_id)).fetchone()
            market = con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()
            if not dispute or not market or market["status"] != "disputed":
                raise HTTPException(409, "No open dispute for this market")
            determination = con.execute(
                "SELECT * FROM determinations WHERE id=?", (dispute["determination_id"],)).fetchone()
            now = time.time()
            if body.action == "uphold":
                con.execute(
                    "UPDATE disputes SET status='upheld', resolved_by=?, resolved_at=? "
                    "WHERE determination_id=? AND status='open'",
                    (user["id"], now, determination["id"]))
                con.execute("UPDATE determinations SET status='rejected' WHERE id=?",
                            (determination["id"],))
                lifecycle.transition(con, market_id, "disputed", "closed", "dispute-upheld",
                                     user["id"], {"reason": body.reason.strip(),
                                                  "determination_id": determination["id"]})
            else:
                con.execute(
                    "UPDATE disputes SET status='dismissed', resolved_by=?, resolved_at=? WHERE id=?",
                    (user["id"], now, dispute_id))
                remaining = con.execute(
                    "SELECT 1 FROM disputes WHERE determination_id=? AND status='open' LIMIT 1",
                    (determination["id"],)).fetchone()
                if not remaining:
                    con.execute(
                        "UPDATE determinations SET status='approved' WHERE id=?",
                        (determination["id"],))
                    lifecycle.transition(con, market_id, "disputed", "determined",
                                         "dispute-dismissed", user["id"],
                                         {"reason": body.reason.strip(),
                                          "dispute_until": determination["dispute_until"]})
                else:
                    lifecycle.audit(con, market_id, "dispute-dismissed", "disputed", "disputed",
                                    user["id"], {"reason": body.reason.strip(),
                                                 "dispute_id": dispute_id})
        return {"status": "resolved"}

    @app.post("/api/admin/markets/{market_id}/adjustments")
    def propose_adjustment(market_id: int, body: Adjustment,
                           user=Depends(admin_roles("cap:adjustment_propose")), con=Depends(conn)):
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
                (market_id, body.user_id, body.amount, body.reason.strip(), user["id"], time.time())
            ).lastrowid
            lifecycle.audit(con, market_id, "ledger-adjustment-proposed",
                            market["status"], market["status"], user["id"],
                            {"adjustment_id": adjustment_id, "user_id": body.user_id,
                             "amount": body.amount, "reason": body.reason.strip()})
            audit_admin(
                con,
                user["id"],
                "ledger-adjustment-proposed",
                "settlement_adjustment",
                adjustment_id,
                {"market_id": market_id, "user_id": body.user_id,
                 "amount": body.amount, "reason": body.reason.strip()},
                reason=body.reason.strip(),
                after={"status": "proposed"},
            )
        return {"id": adjustment_id, "status": "proposed"}

    @app.post("/api/admin/markets/{market_id}/adjustments/{adjustment_id}/approve")
    def approve_adjustment(market_id: int, adjustment_id: int,
                           user=Depends(admin_roles("cap:adjustment_approve")), con=Depends(conn)):
        require_step_up(user)
        with db.tx(con):
            adjustment = con.execute(
                "SELECT * FROM settlement_adjustments WHERE id=? AND market_id=? AND status='proposed'",
                (adjustment_id, market_id)).fetchone()
            if not adjustment:
                raise HTTPException(409, "No proposed adjustment to approve")
            if adjustment["proposer_id"] == user["id"]:
                raise HTTPException(403, "A different admin must approve the adjustment")
            fresh = con.execute("SELECT balance FROM users WHERE id=?",
                                (adjustment["user_id"],)).fetchone()
            if adjustment["amount"] < 0 and (
                    fresh["balance"] + adjustment["amount"] <
                    engine.reserved(con, adjustment["user_id"], s.fee_per_contract)):
                raise HTTPException(400, "Adjustment would make funds backing open orders unavailable")
            ref = f"adjustment:{adjustment_id}"
            db.post(con, adjustment["amount"], "settlement-adjustment",
                    user_id=adjustment["user_id"], ref=ref)
            db.post(con, -adjustment["amount"], "settlement-adjustment",
                    account="external", ref=ref)
            now = time.time()
            con.execute(
                "UPDATE settlement_adjustments SET status='approved', approver_id=?, approved_at=? "
                "WHERE id=?", (user["id"], now, adjustment_id))
            market = con.execute("SELECT status FROM markets WHERE id=?", (market_id,)).fetchone()
            lifecycle.audit(con, market_id, "ledger-adjustment-approved",
                            market["status"], market["status"], user["id"],
                            {"adjustment_id": adjustment_id, "amount": adjustment["amount"]})
            audit_admin(
                con,
                user["id"],
                "ledger-adjustment-approved",
                "settlement_adjustment",
                adjustment_id,
                {"market_id": market_id, "user_id": adjustment["user_id"],
                 "amount": adjustment["amount"], "ref": ref},
                reason=adjustment["reason"],
                before={"status": "proposed"},
                after={"status": "approved"},
            )
        return {"status": "approved"}

    def ensure_maker_user(con):
        row = con.execute("SELECT id FROM users WHERE is_bot=1 LIMIT 1").fetchone()
        if row:
            return row["id"]
        while True:
            phone = "bot-" + secrets.token_hex(12)
            if not con.execute("SELECT 1 FROM users WHERE phone=?", (phone,)).fetchone():
                break
        return con.execute(
            "INSERT INTO users (phone, name, pw_hash, deposit_limit, created, is_bot) "
            "VALUES (?,?,?,?,?,1)",
            (phone, f"{branding.BRAND['name']} Liquidity Bot",
             hash_password(secrets.token_urlsafe(32)), 0, time.time())
        ).lastrowid

    def configure_nba_market_maker(
            con, market_id, fair_price, spread=None, size=None,
            inventory_cap=None, max_loss=None):
        maker = con.execute(
            "SELECT * FROM market_makers WHERE market_id=?", (market_id,)).fetchone()
        profile = liquidity_profiles.resolve_default_profile(con, "sports")
        if maker:
            spread = maker["spread"] if spread is None else spread
            size = maker["size"] if size is None else size
            inventory_cap = maker["inventory_cap"] if inventory_cap is None else inventory_cap
            max_loss = maker["max_loss"] if max_loss is None else max_loss
            profile_id = maker["profile_id"] if "profile_id" in maker.keys() else profile.get("id")
        else:
            spread = int(profile["spread"]) if spread is None else spread
            size = int(profile["quote_size"]) if size is None else size
            inventory_cap = int(profile["inventory_cap"]) if inventory_cap is None else inventory_cap
            max_loss = int(profile["max_loss"]) if max_loss is None else max_loss
            profile_id = profile.get("id")
        maker_id = ensure_maker_user(con)
        liquidity_profiles.upsert_market_maker(
            con,
            market_id,
            maker_id,
            fair_price=fair_price,
            spread=spread,
            size=size,
            inventory_cap=inventory_cap,
            max_loss=max_loss,
            profile_id=profile_id,
            mode=profile.get("mode", "automated"),
            enabled=1,
            paused=0,
            override_profile=0 if not maker else int(maker["override_profile"]) if "override_profile" in maker.keys() else 0,
            max_order_size=profile.get("max_order_size"),
            replenishment_enabled=int(profile.get("replenishment_enabled", 1)),
        )
        liquidity_profiles.ensure_maker_bankroll(con, maker_id, db.post)
        return maker_id

    @app.get("/api/admin/nba/markets")
    def admin_nba_markets(user=Depends(admin_roles(
            "owner", "market_creator", "resolver", "read_only")), con=Depends(conn)):
        rows = con.execute(
            "SELECT g.*,m.id AS market_id,m.status AS market_status,m.title AS market_title,"
            "m.void_due,mm.fair_price "
            "FROM games g LEFT JOIN market_links ml ON ml.entity_type='game' "
            "AND ml.entity_id=g.id LEFT JOIN markets m ON m.id=ml.market_id "
            "LEFT JOIN market_makers mm ON mm.market_id=m.id "
            "WHERE g.sport='basketball' AND g.league='national-basketball-association' "
            "ORDER BY g.start_time,g.id").fetchall()
        games = []
        for row in rows:
            home, away = game_team_names(row)
            start = game_timestamp(row["start_time"])
            determination = con.execute(
                "SELECT id,outcome,status,provider_mismatch FROM determinations "
                "WHERE market_id=? ORDER BY id DESC LIMIT 1", (row["market_id"],)
            ).fetchone() if row["market_id"] else None
            if not home or not away:
                reason = "Team names are not available from SportScore."
            elif start is None:
                reason = "Scheduled date and time are not available."
            elif row["status"] in ("finished", "final"):
                reason = ("Result ready to check." if row["market_status"] == "closed"
                          else "The game has finished.")
            elif row["status"] == "live" and row["market_id"] \
                    and not engine.nba_game_quote_allowed(con, row["market_id"]):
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
                    expected_copy = nba_market_copy(home, away)
                    current_market = con.execute(
                        "SELECT title,rules FROM markets WHERE id=?", (row["market_id"],)
                    ).fetchone()
                    rules_locked = bool(
                        current_market and (current_market["title"] != expected_copy["title_en"]
                                            or current_market["rules"] != expected_copy["rules_en"]))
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
            games.append({
                "game_id": row["id"], "provider_ref": row["provider_ref"],
                "home_team_name": home, "away_team_name": away,
                "home_score": row["home_score"], "away_score": row["away_score"],
                "status": row["status"], "status_text": row["status_text"],
                "live_minute": row["live_minute"], "start_time": row["start_time"],
                "last_updated": row["last_updated"],
                "market_id": row["market_id"], "market_status": row["market_status"],
                "market_title": row["market_title"], "fair_price": row["fair_price"],
                "publish_reason": reason, "result_status": result_status,
                "result_mismatch": bool(
                    determination and determination["provider_mismatch"]),
                "rules_locked_for_review": rules_locked,
                "void_due": bool(row["void_due"]),
            })
        return games

    @app.post("/api/admin/nba/markets/publish")
    def publish_nba_markets(body: BulkGamePublish,
                            user=Depends(admin_roles("owner", "market_creator")),
                            con=Depends(conn)):
        if s.mode == "real":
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
                    "AND league='national-basketball-association'", (game_id,)).fetchone()
                if not game or game["status"] not in ("upcoming", "scheduled", "live"):
                    raise HTTPException(409, "Every selected game must be upcoming or live")
                if engine.nba_game_halted(game["status"], game["status_text"]):
                    raise HTTPException(409, "A postponed or cancelled game cannot be published")
                market_id = ensure_game_market_draft(con, game_id)
                market = con.execute(
                    "SELECT * FROM markets WHERE id=?", (market_id,)).fetchone() \
                    if market_id else None
                if not market or market["status"] not in ("draft", "open", "paused"):
                    raise HTTPException(
                        409, "Every selected game needs a draft or an editable published market")
                start = game_timestamp(game["start_time"])
                if market["status"] == "draft" and game["status"] != "live" \
                        and (start is None or start <= time.time()):
                    raise HTTPException(
                        409, "The game's scheduled start has passed; wait for live confirmation")
                if game["status"] == "live" and not engine.nba_game_quote_allowed(con, market_id):
                    raise HTTPException(
                        409, "Live data is stale, overtime has started, or the Q4 clock is unavailable/under two minutes")
                previous = con.execute(
                    "SELECT fair_price FROM market_makers WHERE market_id=?",
                    (market_id,)).fetchone()
                configure_nba_market_maker(
                    con, market_id, body.fair_price,
                    spread=body.spread if market["status"] == "draft" else None,
                    size=body.size if market["status"] == "draft" else None,
                    inventory_cap=(body.inventory_cap if market["status"] == "draft" else None),
                    max_loss=body.max_loss if market["status"] == "draft" else None)
                if market["status"] == "draft":
                    con.execute(
                        "UPDATE markets SET status='open', "
                        "open_at=CASE WHEN open_at IS NULL OR open_at<=0 THEN ? ELSE open_at END "
                        "WHERE id=? AND status='draft'",
                        (time.time(), market_id),
                    )
                    lifecycle.audit(con, market_id, "nba-game-market-published",
                                    "draft", "open", user["id"],
                                    {"game_id": game_id, "fair_price": body.fair_price})
                    published.append({"game_id": game_id, "market_id": market_id})
                else:
                    lifecycle.audit(con, market_id, "nba-game-market-price-updated",
                                    market["status"], market["status"], user["id"],
                                    {"game_id": game_id,
                                     "previous_fair_price": previous["fair_price"]
                                     if previous else None,
                                     "fair_price": body.fair_price})
                    updated.append({"game_id": game_id, "market_id": market_id})
            enabled = con.execute(
                "SELECT value FROM meta WHERE key='liquidity_bot_enabled'").fetchone()
            if enabled and enabled["value"] == "1":
                for item in published + updated:
                    engine.refresh_liquidity(con, item["market_id"], s.fee_per_contract)
        return {"published": published, "updated": updated}

    @app.post("/api/admin/nba/live-risk")
    def set_nba_live_position_limit(body: LivePositionCap,
                                    user=Depends(admin_roles("cap:risk_write")), con=Depends(conn)):
        with db.tx(con):
            con.execute(
                "INSERT INTO meta (key,value) VALUES ('nba_live_position_limit',?) "
                "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                (str(body.position_limit),))
            audit_admin(con, user["id"], "nba-live-position-limit-set", "settings", None,
                        {"position_limit": body.position_limit})
        return {"position_limit": body.position_limit}

    @app.get("/api/admin/liquidity")
    def liquidity_status(user=Depends(admin_roles("cap:liquidity_write")), con=Depends(conn)):
        bot = con.execute("SELECT id, balance FROM users WHERE is_bot=1 LIMIT 1").fetchone()
        enabled = con.execute("SELECT value FROM meta WHERE key='liquidity_bot_enabled'").fetchone()[0]
        configs = con.execute(
            "SELECT mm.*, m.title FROM market_makers mm JOIN markets m ON m.id=mm.market_id "
            "ORDER BY mm.market_id").fetchall()
        markets = []
        for row in configs:
            item = dict(row)
            item["loss_used"] = engine.worst_case_loss(con, row["user_id"], row["market_id"])
            reserved_risk = engine.liquidity_risk_reserved(
                con, row["user_id"], row["market_id"], s.fee_per_contract)
            item["remaining_headroom"] = max(
                0, row["max_loss"] - item["loss_used"] - reserved_risk)
            markets.append(item)
        return {"enabled": enabled == "1", "balance": bot["balance"] if bot else 0,
                "markets": markets}

    @app.post("/api/admin/liquidity/markets")
    def configure_liquidity(body: LiquidityMarket,
                            user=Depends(admin_roles("cap:liquidity_write")), con=Depends(conn)):
        if s.mode == "real":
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
                (body.market_id, maker_id, body.fair_price, body.spread, body.size,
                 body.inventory_cap, body.max_loss))
            required = con.execute(
                "SELECT COALESCE(SUM(max_loss + inventory_cap * 100),0) FROM market_makers"
            ).fetchone()[0]
            balance = con.execute("SELECT balance FROM users WHERE id=?", (maker_id,)).fetchone()[0]
            if balance < required:
                db.post(con, required - balance, "liquidity-funding", user_id=maker_id,
                        ref="play-mode-maker-bankroll")
                db.post(con, -(required - balance), "liquidity-funding", account="external",
                        ref="play-mode-maker-bankroll")
            if con.execute("SELECT value FROM meta WHERE key='liquidity_bot_enabled'").fetchone()[0] == "1":
                engine.refresh_liquidity(con, body.market_id, s.fee_per_contract)
        return {"ok": True}

    def _set_liquidity_enabled(con, enabled: bool):
        if enabled and s.mode == "real":
            raise HTTPException(403, "The liquidity bot is disabled in real-money mode")
        with db.tx(con):
            con.execute("UPDATE meta SET value=? WHERE key='liquidity_bot_enabled'",
                        ("1" if enabled else "0",))
            bot = con.execute("SELECT id FROM users WHERE is_bot=1 LIMIT 1").fetchone()
            if not enabled and bot:
                con.execute("UPDATE orders SET status='cancelled' WHERE user_id=? AND status='open'",
                            (bot["id"],))
            if enabled:
                for row in con.execute("SELECT market_id FROM market_makers").fetchall():
                    engine.refresh_liquidity(con, row["market_id"], s.fee_per_contract)
        return {"enabled": enabled}

    @app.post("/api/admin/liquidity/enabled")
    def set_liquidity_enabled(body: LiquiditySwitch,
                              user=Depends(admin_roles("cap:liquidity_write")), con=Depends(conn)):
        return _set_liquidity_enabled(con, body.enabled)

    @app.post("/api/admin/liquidity/kill")
    def liquidity_kill(body: LiquiditySwitch,
                       user=Depends(admin_roles("cap:liquidity_write")), con=Depends(conn)):
        return _set_liquidity_enabled(con, body.enabled)

    # ---------- suggestions & price alerts ----------
    ALLOWED_SUGGESTION_STATUSES = {
        "submitted", "under_review", "needs_clarification",
        "approved", "rejected", "published", "withdrawn",
    }
    ALLOWED_SUGGESTION_TRANSITIONS = {
        "submitted": {"under_review", "needs_clarification", "approved", "rejected", "withdrawn"},
        "under_review": {"needs_clarification", "approved", "rejected", "withdrawn"},
        "needs_clarification": {"under_review", "approved", "rejected", "withdrawn"},
        "approved": {"published", "rejected"},
        "rejected": set(),
        "published": set(),
        "withdrawn": set(),
    }

    def evaluate_price_alerts(con, market_id=None, user_id=None):
        sql = "SELECT * FROM price_alerts WHERE status='active'"
        args = []
        if market_id is not None:
            sql += " AND market_id=?"
            args.append(market_id)
        if user_id is not None:
            sql += " AND user_id=?"
            args.append(user_id)
        alerts = con.execute(sql, args).fetchall()
        if not alerts:
            return 0
        latest_by_market = {}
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
                triggered += 1
        return triggered

    def suggestion_view(con, row, viewer_id=None, is_admin=False):
        interest_count = con.execute(
            "SELECT COUNT(*) FROM suggestion_interests WHERE suggestion_id=?",
            (row["id"],),
        ).fetchone()[0]
        interested_by_me = bool(
            viewer_id and con.execute(
                "SELECT 1 FROM suggestion_interests WHERE suggestion_id=? AND user_id=?",
                (row["id"], viewer_id),
            ).fetchone()
        )
        history = [dict(h) for h in con.execute(
            "SELECT id, actor_id, from_status, to_status, note, created "
            "FROM suggestion_history WHERE suggestion_id=? ORDER BY id",
            (row["id"],),
        ).fetchall()]
        if not is_admin:
            for entry in history:
                if (
                    entry["actor_id"] != viewer_id
                    and entry["to_status"] not in ("needs_clarification", "rejected")
                ):
                    entry["note"] = ""
                if entry["actor_id"] != viewer_id:
                    entry["actor_id"] = None
        if is_admin:
            notes = [dict(n) for n in con.execute(
                "SELECT n.id, n.author_id, u.name AS author_name, n.body, n.visibility, n.created "
                "FROM suggestion_notes n LEFT JOIN users u ON u.id=n.author_id "
                "WHERE n.suggestion_id=? ORDER BY n.id",
                (row["id"],),
            ).fetchall()]
        else:
            notes = [dict(n) for n in con.execute(
                "SELECT n.id, n.author_id, u.name AS author_name, n.body, n.visibility, n.created "
                "FROM suggestion_notes n LEFT JOIN users u ON u.id=n.author_id "
                "WHERE n.suggestion_id=? AND n.visibility='public' ORDER BY n.id",
                (row["id"],),
            ).fetchall()]
            for n in notes:
                orig_author_id = n["author_id"]
                if orig_author_id != viewer_id:
                    n["author_id"] = None
                    if orig_author_id != row["user_id"]:
                        n["author_name"] = "Admin"
        is_owner = viewer_id is not None and viewer_id == row["user_id"]
        return {
            "id": row["id"],
            "user_id": row["user_id"] if (is_admin or is_owner) else None,
            "author_name": (
                row["author_name"] if "author_name" in row.keys() else ""
            ) if (is_admin or is_owner) else "Community",
            "question": row["question"],
            "description": row["description"],
            "category": row["category"],
            "determination_criteria": row["determination_criteria"],
            "resolution_source": row["resolution_source"],
            "target_close_at": row["target_close_at"],
            "status": row["status"],
            "admin_note": row["admin_note"] if (
                is_admin or (
                    is_owner
                    and row["status"] in ("needs_clarification", "rejected")
                )
            ) else None,
            "clarification_response": row["clarification_response"],
            "published_market_id": row["published_market_id"],
            "interest_count": interest_count,
            "interested_by_me": interested_by_me,
            "history": history,
            "notes": notes,
            "created": row["created"],
            "updated": row["updated"],
        }

    @app.get("/api/suggestions")
    def list_suggestions(
        category: str = "",
        status: str = "",
        q: str = "",
        page: int = 1,
        page_size: int = 25,
        user=Depends(current),
        con=Depends(conn),
    ):
        viewer_id = user["id"]
        is_admin = bool(user["is_admin"])
        page = max(1, page)
        page_size = max(1, min(100, page_size))
        clauses = ["1=1"]
        args = []
        if category and category.lower() != "all":
            clauses.append("s.category=?")
            args.append(category)
        if status and status.lower() != "all":
            clauses.append("s.status=?")
            args.append(status)
        if q.strip():
            like = f"%{q.strip()}%"
            clauses.append("(s.question LIKE ? OR s.description LIKE ? OR s.category LIKE ?)")
            args.extend([like, like, like])
        where_sql = " AND ".join(clauses)
        total = con.execute(
            f"SELECT COUNT(*) FROM suggestions s WHERE {where_sql}", args
        ).fetchone()[0]
        rows = con.execute(
            f"SELECT s.*, u.name AS author_name FROM suggestions s "
            f"JOIN users u ON u.id=s.user_id WHERE {where_sql} "
            f"ORDER BY s.id DESC LIMIT ? OFFSET ?",
            [*args, page_size, (page - 1) * page_size],
        ).fetchall()
        return {
            "items": [suggestion_view(con, r, viewer_id, is_admin) for r in rows],
            "total": total,
            "page": page,
            "page_size": page_size,
        }

    @app.post("/api/suggestions")
    def create_suggestion(body: SuggestionCreate, user=Depends(current), con=Depends(conn)):
        if user["is_admin"]:
            raise HTTPException(403, "Use trader accounts to submit market suggestions")
        if len(body.resolution_source.strip()) < 3:
            raise HTTPException(400, "Settlement source is required")
        if body.target_close_at <= 0:
            raise HTTPException(400, "Close date is required")
        now = time.time()
        with db.tx(con):
            sid = con.execute(
                "INSERT INTO suggestions "
                "(user_id,question,description,category,determination_criteria,"
                "resolution_source,target_close_at,status,created,updated) "
                "VALUES (?,?,?,?,?,?,?,'submitted',?,?)",
                (
                    user["id"],
                    body.question.strip(),
                    body.description.strip(),
                    body.category.strip(),
                    body.determination_criteria.strip(),
                    body.resolution_source.strip(),
                    body.target_close_at,
                    now,
                    now,
                ),
            ).lastrowid
            con.execute(
                "INSERT INTO suggestion_history "
                "(suggestion_id,actor_id,from_status,to_status,note,created) "
                "VALUES (?,?,NULL,'submitted',?,?)",
                (sid, user["id"], "Submitted", now),
            )
            row = con.execute(
                "SELECT s.*, u.name AS author_name FROM suggestions s "
                "JOIN users u ON u.id=s.user_id WHERE s.id=?",
                (sid,),
            ).fetchone()
            return suggestion_view(con, row, viewer_id=user["id"], is_admin=False)

    @app.post("/api/suggestions/{suggestion_id}/interest")
    def toggle_suggestion_interest(suggestion_id: int, user=Depends(current), con=Depends(conn)):
        with db.tx(con):
            exists = con.execute(
                "SELECT id FROM suggestions WHERE id=?", (suggestion_id,)
            ).fetchone()
            if not exists:
                raise HTTPException(404, "Suggestion not found")
            existing = con.execute(
                "SELECT 1 FROM suggestion_interests WHERE suggestion_id=? AND user_id=?",
                (suggestion_id, user["id"]),
            ).fetchone()
            if existing:
                con.execute(
                    "DELETE FROM suggestion_interests WHERE suggestion_id=? AND user_id=?",
                    (suggestion_id, user["id"]),
                )
                interested = False
            else:
                con.execute(
                    "INSERT INTO suggestion_interests (suggestion_id,user_id,created) VALUES (?,?,?)",
                    (suggestion_id, user["id"], time.time()),
                )
                interested = True
            count = con.execute(
                "SELECT COUNT(*) FROM suggestion_interests WHERE suggestion_id=?",
                (suggestion_id,),
            ).fetchone()[0]
            return {"ok": True, "interested_by_me": interested, "interest_count": count}

    @app.patch("/api/suggestions/{suggestion_id}")
    def update_suggestion(
        suggestion_id: int,
        body: SuggestionUpdate,
        user=Depends(current),
        con=Depends(conn),
    ):
        is_admin = bool(user["is_admin"])
        if is_admin and (not user["totp_enabled"] or not user["admin_2fa_verified"]):
            raise HTTPException(403, "TOTP verification is required for admin actions")
        now = time.time()
        with db.tx(con):
            row = con.execute(
                "SELECT * FROM suggestions WHERE id=?", (suggestion_id,)
            ).fetchone()
            if not row:
                raise HTTPException(404, "Suggestion not found")
            is_owner = row["user_id"] == user["id"]
            if not is_admin and not is_owner:
                raise HTTPException(403, "You can only update your own suggestions")

            new_status = row["status"]
            if body.status is not None:
                if body.status not in ALLOWED_SUGGESTION_STATUSES:
                    raise HTTPException(400, "Invalid suggestion status")
                if not is_admin:
                    if body.status == "withdrawn":
                        if body.status not in ALLOWED_SUGGESTION_TRANSITIONS[row["status"]]:
                            raise HTTPException(409, "Suggestion can no longer be withdrawn")
                        new_status = "withdrawn"
                    elif (
                        body.status == "submitted"
                        and row["status"] == "needs_clarification"
                        and body.clarification_response is not None
                    ):
                        if len(body.clarification_response.strip()) < 10:
                            raise HTTPException(400, "Clarification response must be at least 10 characters")
                        new_status = "submitted"
                    else:
                        raise HTTPException(403, "Only admins can set that suggestion status")
                else:
                    if (
                        body.status != row["status"]
                        and body.status not in ALLOWED_SUGGESTION_TRANSITIONS[row["status"]]
                    ):
                        raise HTTPException(409, "Invalid suggestion status transition")
                    new_status = body.status

            if not is_admin and body.clarification_response is not None:
                if row["status"] != "needs_clarification" or new_status != "submitted":
                    raise HTTPException(403, "Clarification responses are only allowed when requested")

            clarification = row["clarification_response"]
            if body.clarification_response is not None:
                clarification = body.clarification_response.strip()

            admin_note = row["admin_note"]
            published_market_id = row["published_market_id"]
            if is_admin:
                if body.admin_note is not None:
                    admin_note = body.admin_note.strip()
                if body.published_market_id is not None:
                    published_market_id = body.published_market_id
                if body.admin_note and body.note_visibility not in ("internal", "public"):
                    raise HTTPException(400, "Note visibility must be internal or public")
                if new_status == "published":
                    if published_market_id is None:
                        raise HTTPException(400, "Link an existing market before publishing a suggestion")
                    if not con.execute(
                        "SELECT 1 FROM markets WHERE id=?", (published_market_id,)
                    ).fetchone():
                        raise HTTPException(404, "Published market not found")
                elif body.published_market_id is not None:
                    raise HTTPException(400, "A market can only be linked when publishing a suggestion")

            con.execute(
                "UPDATE suggestions SET status=?, admin_note=?, clarification_response=?, "
                "published_market_id=?, updated=? WHERE id=?",
                (new_status, admin_note, clarification, published_market_id, now, suggestion_id),
            )
            if new_status != row["status"] or (is_admin and body.admin_note):
                con.execute(
                    "INSERT INTO suggestion_history "
                    "(suggestion_id,actor_id,from_status,to_status,note,created) "
                    "VALUES (?,?,?,?,?,?)",
                    (
                        suggestion_id,
                        user["id"],
                        row["status"],
                        new_status,
                        (body.admin_note or body.clarification_response or "").strip(),
                        now,
                    ),
                )
            if is_admin and body.admin_note and body.admin_note.strip():
                vis = body.note_visibility if body.note_visibility in ("internal", "public") else "internal"
                con.execute(
                    "INSERT INTO suggestion_notes "
                    "(suggestion_id,author_id,body,visibility,created) VALUES (?,?,?,?,?)",
                    (suggestion_id, user["id"], body.admin_note.strip(), vis, now),
                )
            updated = con.execute(
                "SELECT s.*, u.name AS author_name FROM suggestions s "
                "JOIN users u ON u.id=s.user_id WHERE s.id=?",
                (suggestion_id,),
            ).fetchone()
            return suggestion_view(con, updated, viewer_id=user["id"], is_admin=is_admin)

    def alert_view(row):
        return {
            "id": row["id"],
            "user_id": row["user_id"],
            "market_id": row["market_id"],
            "market_title": row["title"],
            "side": row["side"],
            "direction": row["direction"],
            "target_probability": row["target_probability"],
            "status": row["status"],
            "triggered_at": row["triggered_at"],
            "triggered_price": row["triggered_price"],
            "push_enabled": bool(row["push_enabled"]),
            "created": row["created"],
        }

    @app.get("/api/alerts")
    def list_alerts(user=Depends(current), con=Depends(conn)):
        with db.tx(con):
            evaluate_price_alerts(con, user_id=user["id"])
        rows = con.execute(
            "SELECT a.*, m.title FROM price_alerts a JOIN markets m ON m.id=a.market_id "
            "WHERE a.user_id=? ORDER BY a.id DESC",
            (user["id"],),
        ).fetchall()
        return [alert_view(r) for r in rows]

    @app.post("/api/alerts")
    def create_alert(body: PriceAlertCreate, user=Depends(current), con=Depends(conn)):
        if body.side not in ("yes", "no"):
            raise HTTPException(400, "Side must be yes or no")
        if body.direction not in ("above", "below"):
            raise HTTPException(400, "Direction must be above or below")
        now = time.time()
        with db.tx(con):
            market = con.execute(
                "SELECT id, title FROM markets WHERE id=?", (body.market_id,)
            ).fetchone()
            if not market:
                raise HTTPException(404, "No such market")
            aid = con.execute(
                "INSERT INTO price_alerts "
                "(user_id,market_id,side,direction,target_probability,status,push_enabled,created,updated) "
                "VALUES (?,?,?,?,?,'active',?,?,?)",
                (user["id"], body.market_id, body.side, body.direction,
                 body.target_probability, int(body.push_enabled), now, now),
            ).lastrowid
            row = con.execute(
                "SELECT a.*, m.title FROM price_alerts a JOIN markets m ON m.id=a.market_id "
                "WHERE a.id=?",
                (aid,),
            ).fetchone()
            return alert_view(row)

    @app.patch("/api/alerts/{alert_id}")
    def update_alert(
        alert_id: int,
        body: PriceAlertUpdate,
        user=Depends(current),
        con=Depends(conn),
    ):
        with db.tx(con):
            row = con.execute(
                "SELECT * FROM price_alerts WHERE id=? AND user_id=?",
                (alert_id, user["id"]),
            ).fetchone()
            if not row:
                raise HTTPException(404, "Alert not found")
            new_status = row["status"]
            if body.status is not None:
                if body.status not in ("active", "paused"):
                    raise HTTPException(400, "Alert status must be active or paused")
                new_status = body.status
            new_direction = row["direction"]
            if body.direction is not None:
                if body.direction not in ("above", "below"):
                    raise HTTPException(400, "Direction must be above or below")
                new_direction = body.direction
            new_target = row["target_probability"] if body.target_probability is None else body.target_probability
            con.execute(
                "UPDATE price_alerts SET status=?, direction=?, target_probability=?, updated=? "
                "WHERE id=? AND user_id=?",
                (new_status, new_direction, new_target, time.time(), alert_id, user["id"]),
            )
            updated = con.execute(
                "SELECT a.*, m.title FROM price_alerts a JOIN markets m ON m.id=a.market_id "
                "WHERE a.id=?",
                (alert_id,),
            ).fetchone()
            return alert_view(updated)

    @app.delete("/api/alerts/{alert_id}")
    def delete_alert(alert_id: int, user=Depends(current), con=Depends(conn)):
        with db.tx(con):
            cur = con.execute(
                "DELETE FROM price_alerts WHERE id=? AND user_id=?",
                (alert_id, user["id"]),
            )
            if cur.rowcount != 1:
                raise HTTPException(404, "Alert not found")
        return {"ok": True}

    # ---------- active sessions & watchlist ----------
    @app.get("/api/sessions")
    def list_sessions(request: Request, user=Depends(current), con=Depends(conn)):
        current_hash = sha(_extract_session_token(request))
        now = time.time()
        rows = con.execute(
            "SELECT rowid AS id, token_hash, created, expires, user_agent, ip, admin_2fa_verified "
            "FROM sessions WHERE user_id=? AND expires>? ORDER BY COALESCE(created, expires) DESC",
            (user["id"], now),
        ).fetchall()
        return [{
            "id": r["id"],
            "created": r["created"],
            "expires": r["expires"],
            "user_agent": r["user_agent"] or "",
            "ip": r["ip"] or "",
            "admin_2fa_verified": bool(r["admin_2fa_verified"]),
            "current": hmac.compare_digest(r["token_hash"], current_hash),
        } for r in rows]

    @app.delete("/api/sessions/{session_id}")
    def revoke_session(session_id: int, user=Depends(current), con=Depends(conn)):
        with db.tx(con):
            cur = con.execute(
                "DELETE FROM sessions WHERE rowid=? AND user_id=?",
                (session_id, user["id"]),
            )
            if cur.rowcount != 1:
                raise HTTPException(404, "Session not found")
        return {"ok": True}

    @app.delete("/api/sessions")
    def revoke_all_sessions(
        request: Request,
        response: Response,
        keep_current: int = 0,
        user=Depends(current),
        con=Depends(conn),
    ):
        raw_token = _extract_session_token(request)
        current_hash = sha(raw_token)
        with db.tx(con):
            if keep_current:
                cur = con.execute(
                    "DELETE FROM sessions WHERE user_id=? AND token_hash<>?",
                    (user["id"], current_hash),
                )
            else:
                cur = con.execute(
                    "DELETE FROM sessions WHERE user_id=?",
                    (user["id"],),
                )
                if not raw_token or raw_token == request.cookies.get("session", ""):
                    response.delete_cookie("session")
        return {"ok": True, "revoked": cur.rowcount}

    @app.get("/api/watchlist")
    def get_watchlist(user=Depends(current), con=Depends(conn)):
        rows = con.execute(
            "SELECT market_id FROM watchlist WHERE user_id=? ORDER BY created DESC",
            (user["id"],),
        ).fetchall()
        return [r["market_id"] for r in rows]

    @app.post("/api/watchlist/{market_id}")
    def add_watchlist(market_id: int, user=Depends(current), con=Depends(conn)):
        with db.tx(con):
            exists = con.execute(
                "SELECT 1 FROM markets WHERE id=? AND status<>'draft'",
                (market_id,),
            ).fetchone()
            if not exists:
                raise HTTPException(404, "No such market")
            con.execute(
                "INSERT OR IGNORE INTO watchlist (user_id, market_id, created) VALUES (?,?,?)",
                (user["id"], market_id, time.time()),
            )
        return {"ok": True, "market_id": market_id}

    @app.delete("/api/watchlist/{market_id}")
    def remove_watchlist(market_id: int, user=Depends(current), con=Depends(conn)):
        with db.tx(con):
            con.execute(
                "DELETE FROM watchlist WHERE user_id=? AND market_id=?",
                (user["id"], market_id),
            )
        return {"ok": True, "market_id": market_id}

    @app.get("/api/admin/metrics")
    def admin_metrics(user=Depends(admin_roles("owner", "read_only")), con=Depends(conn)):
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
                dict(r) for r in con.execute(
                    "SELECT source_key,auto_propose_enabled,manual_confirmations_count,"
                    "required_confirmations,always_manual,consecutive_errors "
                    "FROM source_automation_gates ORDER BY source_key"
                ).fetchall()
            ],
            "feature_flags": {
                "bnr_fx": bool(s.feature_bnr_fx),
                "bnr_cbr": bool(s.feature_bnr_cbr),
                "api_football": bool(s.feature_api_football),
            },
        }

    app.state.db_path = s.db_path
    app.state.ensure_game_market_draft = ensure_game_market_draft
    app.state.close_or_pause_game_market = close_or_pause_game_market
    social.register_social_routes(app, conn, current, admin_roles, sha)
    discovery_public.register_discovery_public_routes(app, conn, current, s)
    control_centre.register_control_routes(app, conn, admin_roles, s)

    app.mount("/brand-logo", StaticFiles(directory=branding.BRAND_LOGO_DIRECTORY),
              name="brand-logo")
    @app.get("/brand-assets/tokens.css")
    def brand_tokens():
        return FileResponse(branding.BRAND_DIRECTORY / "tokens.css", media_type="text/css")

    @app.get("/")
    def index():
        index_file = FRONTEND_DIST / "index.html"
        if not index_file.is_file():
            raise HTTPException(503, "The Esekoko web client has not been built")
        return FileResponse(index_file)

    @app.get("/{path:path}", include_in_schema=False)
    def frontend_client(path: str):
        if (path == "api" or path.startswith("api/")
                or path == "legacy" or path.startswith("legacy/")
                or path == "static" or path.startswith("static/")):
            raise HTTPException(404, "Not found")
        dist_root = FRONTEND_DIST.resolve()
        candidate = (dist_root / path).resolve()
        if dist_root not in candidate.parents and candidate != dist_root:
            raise HTTPException(404, "Not found")
        if candidate.is_file():
            return FileResponse(candidate)
        if path == "control" or path.startswith("control/"):
            control_file = dist_root / "control.html"
            if not control_file.is_file():
                raise HTTPException(503, "The Esekoko Control Centre client has not been built")
            return FileResponse(control_file)
        index_file = dist_root / "index.html"
        if not index_file.is_file():
            raise HTTPException(503, "The Esekoko web client has not been built")
        return FileResponse(index_file)

    return app
