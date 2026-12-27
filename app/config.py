"""Settings, read from environment variables once at startup."""
import os
from dataclasses import dataclass, field


def _env(name, default):
    return field(default_factory=lambda: type(default)(os.getenv(name, default)))


@dataclass
class Settings:
    mode: str = _env("ISOKO_MODE", "play")              # play | real
    db_path: str = _env("ISOKO_DB", "isoko.db")
    licence_reference: str = _env("LICENCE_REFERENCE", "")
    payment_provider: str = _env("PAYMENT_PROVIDER", "fake")  # fake | momo
    kyc_auto_approve: int = _env("KYC_AUTO_APPROVE", 1)
    cookie_secure: int = _env("COOKIE_SECURE", 0)
    id_pepper: str = _env("ID_PEPPER", "dev-only-pepper")
    fee_per_contract: int = _env("FEE_PER_CONTRACT", 1)  # RWF, per side
    signup_bonus: int = _env("SIGNUP_BONUS", 50_000)     # play money only
    daily_deposit_limit: int = _env("DAILY_DEPOSIT_LIMIT", 100_000)
    dispute_window_seconds: int = _env("DISPUTE_WINDOW_SECONDS", 86400)
    connector_secret_key: str = _env("CONNECTOR_SECRET_KEY", "dev-only-connector-key")
    csrf_required: int = _env("CSRF_REQUIRED", 1)
    backup_directory: str = _env("BACKUP_DIRECTORY", "backups")
    backup_interval_seconds: int = _env("BACKUP_INTERVAL_SECONDS", 86400)
    expose_demo_codes: int = _env("EXPOSE_DEMO_CODES", 0)

    momo_base_url: str = _env("MOMO_BASE_URL", "https://sandbox.momodeveloper.mtn.com")
    momo_target: str = _env("MOMO_TARGET_ENVIRONMENT", "sandbox")
    momo_currency: str = _env("MOMO_CURRENCY", "EUR")    # the MTN sandbox only takes EUR

    def validate(self):
        if self.mode not in ("play", "real"):
            raise RuntimeError("ISOKO_MODE must be 'play' or 'real'")
        if self.fee_per_contract not in (0, 1):
            # A higher fee would break the collateral guarantee in engine.py
            raise RuntimeError("FEE_PER_CONTRACT must be 0 or 1")
        if self.dispute_window_seconds < 1:
            raise RuntimeError("DISPUTE_WINDOW_SECONDS must be positive")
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
