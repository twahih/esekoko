"""Shared Pydantic request/response schemas and wording constants for HTTP routers."""
from __future__ import annotations

import datetime as dt
from typing import Any, Literal

from pydantic import BaseModel, Field

from . import engine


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
    config: dict[str, Any]


class ConnectorUpdate(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    enabled: bool
    config: dict[str, Any]


class DataSourceSave(BaseModel):
    source_key: str
    name: str = Field(min_length=2, max_length=100)
    enabled: bool = False
    config: dict[str, Any]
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
    legs: list[dict[str, Any]] | None = None


class Quote(BaseModel):
    market_id: int
    side: str
    amount: int = Field(ge=100, le=5_000_000)
    max_price: int = Field(ge=1, le=99)
    tif: str = "ioc"
    time_in_force: str | None = None
    post_only: bool = False
    contract_type: str = "moneyline"
    legs: list[dict[str, Any]] | None = None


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
        default="Use the first official publication unless the rules say otherwise.", max_length=1000
    )
    cancellation_policy: str = Field(
        default="Void if cancelled unless the rules define another outcome.", max_length=1000
    )
    real_money_eligible: bool = False


class CloneMarket(BaseModel):
    opens_at: float
    closes_at: float


class MarketImport(BaseModel):
    csv_text: str = Field(min_length=20, max_length=1_000_000)


class ScheduleMarket(BaseModel):
    opens_at: float
    closes_at: float


class PublishMarketRequest(BaseModel):
    publish_mode: Literal["open_now", "schedule"] = "open_now"
    opens_at: float | None = None
    closes_at: float | None = None
    review_wording: bool = False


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
    "yes_label_en",
    "yes_label_fr",
    "yes_label_rw",
    "no_label_en",
    "no_label_fr",
    "no_label_rw",
    "yes_condition_en",
    "yes_condition_fr",
    "yes_condition_rw",
    "no_condition_en",
    "no_condition_fr",
    "no_condition_rw",
)


def _market_wording_meta(m: Any) -> dict[str, Any]:
    keys = set(m.keys())

    def val(k: str) -> str:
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
    reason: str = Field(
        default="Scheduled pre-MPC communiqué trading halt (08:00 CAT)",
        min_length=5,
        max_length=500,
    )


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


class MarkNotificationsRead(BaseModel):
    notification_ids: list[str] | None = None
    all: bool = False

