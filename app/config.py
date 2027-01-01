"""Settings, read from environment variables once at startup."""
import os
from dataclasses import dataclass, field

from . import env_loader

env_loader.load_dotenv()


def _env(name, default):
    return field(default_factory=lambda: type(default)(os.getenv(name, default)))


@dataclass
class Settings:
    mode: str = _env("ISOKO_MODE", "play")              # play | real
    db_backend: str = _env("DB_BACKEND", "sqlite")      # sqlite | postgres
    db_path: str = _env("ISOKO_DB", "isoko.db")
    database_url: str = _env("DATABASE_URL", "")
    redis_url: str = _env("REDIS_URL", "")
    licence_reference: str = _env("LICENCE_REFERENCE", "")
    payment_provider: str = _env("PAYMENT_PROVIDER", "fake")  # fake | momo | airtel | bank | card
    payment_webhook_secret: str = _env("PAYMENT_WEBHOOK_SECRET", "")
    kyc_auto_approve: int = _env("KYC_AUTO_APPROVE", 0)
    cookie_secure: int = _env("COOKIE_SECURE", 0)
    id_pepper: str = _env("ID_PEPPER", "dev-only-pepper")
    fee_per_contract: int = _env("FEE_PER_CONTRACT", 1)  # RWF, per side
    signup_bonus: int = _env("SIGNUP_BONUS", 50_000)     # play money only
    daily_deposit_limit: int = _env("DAILY_DEPOSIT_LIMIT", 100_000)
    dispute_window_seconds: int = _env("DISPUTE_WINDOW_SECONDS", 86400)
    admin_step_up_ttl_seconds: int = _env("ADMIN_STEP_UP_TTL_SECONDS", 300)
    connector_secret_key: str = _env("CONNECTOR_SECRET_KEY", "dev-only-connector-key")
    csrf_required: int = _env("CSRF_REQUIRED", 1)
    backup_directory: str = _env("BACKUP_DIRECTORY", "backups")
    backup_interval_seconds: int = _env("BACKUP_INTERVAL_SECONDS", 86400)
    backup_offsite_provider: str = _env("BACKUP_OFFSITE_PROVIDER", "none")
    expose_demo_codes: int = _env("EXPOSE_DEMO_CODES", 0)
    seed_demo: int = _env("ISOKO_SEED_DEMO", 0)
    trusted_proxies: str = _env("TRUSTED_PROXIES", "")

    # MTN MoMo
    momo_base_url: str = _env("MOMO_BASE_URL", "https://sandbox.momodeveloper.mtn.com")
    momo_target: str = _env("MOMO_TARGET_ENVIRONMENT", "sandbox")
    momo_currency: str = _env("MOMO_CURRENCY", "EUR")    # the MTN sandbox only takes EUR

    # Airtel Money
    airtel_base_url: str = _env("AIRTEL_BASE_URL", "https://openapiuat.airtel.africa")
    airtel_country: str = _env("AIRTEL_COUNTRY", "RW")
    airtel_currency: str = _env("AIRTEL_CURRENCY", "RWF")

    # Bank Transfer
    bank_base_url: str = _env("BANK_TRANSFER_BASE_URL", "")
    bank_currency: str = _env("BANK_TRANSFER_CURRENCY", "RWF")

    # Card processor
    card_provider: str = _env("CARD_PROVIDER", "flutterwave")
    card_base_url: str = _env("CARD_BASE_URL", "https://api.flutterwave.com")
    card_currency: str = _env("CARD_CURRENCY", "RWF")

    # SMS
    sms_provider: str = _env("SMS_PROVIDER", "fake")     # fake | pindo | africastalking

    # Phase 3 Rwanda supply feature flags (disabled by default until verified)
    feature_bnr_fx: int = _env("FEATURE_BNR_FX", 0)
    feature_bnr_cbr: int = _env("FEATURE_BNR_CBR", 0)
    feature_api_football: int = _env("FEATURE_API_FOOTBALL", 0)
    youtube_poll_interval_seconds: int = _env("YOUTUBE_POLL_INTERVAL_SECONDS", 1800)
    x_monthly_budget_usd: float = _env("X_MONTHLY_BUDGET_USD", 12.0)
    x_poll_interval_seconds: int = _env("X_POLL_INTERVAL_SECONDS", 1800)
    x_delete_sync_interval_seconds: int = _env("X_DELETE_SYNC_INTERVAL_SECONDS", 3600)

    def validate(self):
        if self.mode not in ("play", "real"):
            raise RuntimeError("ISOKO_MODE must be 'play' or 'real'")
        if self.db_backend not in ("sqlite", "postgres"):
            raise RuntimeError("DB_BACKEND must be 'sqlite' or 'postgres'")
        if self.db_backend == "postgres":
            if not (self.database_url.strip() or (os.getenv("DATABASE_URL") or "").strip() or (os.getenv("PG_HOST") or "").strip()):
                raise RuntimeError(
                    "DB_BACKEND=postgres requires DATABASE_URL or PG_HOST to be configured"
                )
        if self.fee_per_contract not in (0, 1):
            # A higher fee would break the collateral guarantee in engine.py
            raise RuntimeError("FEE_PER_CONTRACT must be 0 or 1")
        if self.dispute_window_seconds < 1:
            raise RuntimeError("DISPUTE_WINDOW_SECONDS must be positive")
        if self.admin_step_up_ttl_seconds < 30:
            raise RuntimeError("ADMIN_STEP_UP_TTL_SECONDS must be at least 30 seconds")
        if self.backup_interval_seconds < 1:
            raise RuntimeError("BACKUP_INTERVAL_SECONDS must be positive")
        if self.mode == "real":
            problems = []
            if not self.licence_reference:
                problems.append("LICENCE_REFERENCE is empty")
            if self.payment_provider != "momo" or self.momo_target == "sandbox":
                problems.append("a live (non-sandbox) MoMo environment is required")
            if self.momo_currency != "RWF":
                problems.append("MOMO_CURRENCY must be RWF")
            if self.id_pepper == "dev-only-pepper" or len(self.id_pepper) < 32:
                problems.append("ID_PEPPER must be a secret of 32+ characters")
            if not self.cookie_secure:
                problems.append("COOKIE_SECURE=1 (HTTPS) is required")
            if self.connector_secret_key == "dev-only-connector-key" or len(self.connector_secret_key) < 32:
                problems.append("CONNECTOR_SECRET_KEY must be a secret of 32+ characters")
            if not self.csrf_required:
                problems.append("CSRF_REQUIRED=1 is required")
            if problems:
                raise RuntimeError("Real-money mode refused: " + "; ".join(problems))
            self.kyc_auto_approve = 0
            self.signup_bonus = 0

    def readiness(self, env=None) -> dict:
        """Boolean-only configuration readiness report (never returns secret values)."""
        src = env if env is not None else os.environ
        has = lambda *keys: all(bool((src.get(k) or "").strip()) for k in keys)
        return {
            "mode": self.mode,
            "infrastructure": {
                "postgres": bool(self.database_url or has("DATABASE_URL") or has("PG_HOST")),
                "redis": bool(self.redis_url or has("REDIS_URL")),
                "trusted_proxies": bool(self.trusted_proxies or has("TRUSTED_PROXIES")),
                "id_pepper_strong": self.id_pepper != "dev-only-pepper" and len(self.id_pepper) >= 32,
                "connector_secret_strong": (
                    self.connector_secret_key != "dev-only-connector-key"
                    and len(self.connector_secret_key) >= 32
                ),
            },
            "payments": {
                "momo_collection": has(
                    "MOMO_COLLECTION_SUBSCRIPTION_KEY",
                    "MOMO_COLLECTION_API_USER",
                    "MOMO_COLLECTION_API_KEY",
                ),
                "momo_disbursement": has(
                    "MOMO_DISBURSEMENT_SUBSCRIPTION_KEY",
                    "MOMO_DISBURSEMENT_API_USER",
                    "MOMO_DISBURSEMENT_API_KEY",
                ),
                "airtel": has("AIRTEL_CLIENT_ID", "AIRTEL_CLIENT_SECRET"),
                "bank": has("BANK_TRANSFER_BASE_URL", "BANK_TRANSFER_API_KEY"),
                "card": has("CARD_SECRET_KEY"),
                "webhook_secret": bool(self.payment_webhook_secret or has("PAYMENT_WEBHOOK_SECRET")),
            },
            "sms": {
                "pindo": has("PINDO_API_KEY"),
                "africastalking": has("AT_USERNAME", "AT_API_KEY"),
            },
            "data_sources": {
                "sportscore": has("SPORTSCORE_API_KEY"),
                "api_sports": has("API_SPORTS_KEY"),
                "balldontlie": has("BALLDONTLIE_API_KEY"),
                "open_meteo": has("OPEN_METEO_API_KEY"),
                "alphavantage": has("ALPHAVANTAGE_API_KEY"),
                "finnhub": has("FINNHUB_API_KEY"),
                "bnr_fx": has("BNR_FX_API_KEY"),
                "youtube_data_api": has("YOUTUBE_API_KEY") or has("YOUTUBE_DATA_API_KEY"),
                "x_api": has("X_BEARER_TOKEN") or has("TWITTER_BEARER_TOKEN"),
            },
            "features": {
                "bnr_fx": bool(self.feature_bnr_fx),
                "bnr_cbr": bool(self.feature_bnr_cbr),
                "api_football": bool(self.feature_api_football),
            },
        }
