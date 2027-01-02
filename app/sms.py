"""SMS provider adapters for OTP verification, password reset, and alerts.

Supports:
  - `fake`           : Local test/dev adapter (never sends a real SMS; returns simulated=True)
  - `pindo`          : Pindo SMS API (Rwanda) via PINDO_API_KEY
  - `africastalking` : Africa's Talking SMS API via AT_USERNAME + AT_API_KEY

Standing rule: selecting a real provider without credentials raises
SmsNotConfiguredError instead of silently falling back to FakeSms.
"""
import os


class SmsNotConfiguredError(RuntimeError):
    """Raised when an SMS provider is selected without required credentials."""


class SmsProvider:
    def send(self, phone, message):
        raise NotImplementedError


class FakeSms(SmsProvider):
    def send(self, phone, message):
        return {
            "status": "sent",
            "provider": "fake",
            "simulated": True,
            "phone": phone,
            "message": message,
        }


class PindoSms(SmsProvider):
    def __init__(self, config=None):
        self.config = config or {}

    def is_configured(self):
        return bool(self.config.get("api_key") or os.getenv("PINDO_API_KEY"))

    def send(self, phone, message):
        if not self.is_configured():
            raise SmsNotConfiguredError("Pindo SMS requires PINDO_API_KEY")
        from . import http_safe

        token = self.config.get("api_key") or os.environ["PINDO_API_KEY"]
        sender = self.config.get("sender") or os.getenv("PINDO_SENDER", "eSokoko")
        url = self.config.get("base_url") or "https://api.pindo.io/v1/sms/"
        r = http_safe.pooled_request(
            "POST",
            url,
            timeout=15,
            headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
            json={"to": phone, "text": message, "sender": sender},
        )
        r.raise_for_status()
        return {
            "status": "sent",
            "provider": "pindo",
            "simulated": False,
            "phone": phone,
            "response": r.json(),
        }


class AfricasTalkingSms(SmsProvider):
    def __init__(self, config=None):
        self.config = config or {}

    def is_configured(self):
        return bool(
            (self.config.get("username") or os.getenv("AT_USERNAME"))
            and (self.config.get("api_key") or os.getenv("AT_API_KEY"))
        )

    def send(self, phone, message):
        if not self.is_configured():
            raise SmsNotConfiguredError("Africa's Talking SMS requires AT_USERNAME and AT_API_KEY")
        from . import http_safe

        username = self.config.get("username") or os.environ["AT_USERNAME"]
        api_key = self.config.get("api_key") or os.environ["AT_API_KEY"]
        sender = self.config.get("sender_id") or os.getenv("AT_SENDER_ID", "")
        url = (
            "https://api.sandbox.africastalking.com/version1/messaging"
            if username.lower() == "sandbox"
            else "https://api.africastalking.com/version1/messaging"
        )
        data = {"username": username, "to": phone, "message": message}
        if sender:
            data["from"] = sender
        r = http_safe.pooled_request(
            "POST",
            url,
            timeout=15,
            headers={"apiKey": api_key, "Accept": "application/json"},
            data=data,
        )
        r.raise_for_status()
        return {
            "status": "sent",
            "provider": "africastalking",
            "simulated": False,
            "phone": phone,
            "response": r.json(),
        }


def provider(connector_type, config=None):
    cfg = config or {}
    name = (connector_type or os.getenv("SMS_PROVIDER", "fake")).strip().lower()
    if name in ("", "fake", "test"):
        return FakeSms()
    if name in ("pindo", "sms_pindo"):
        inst = PindoSms(cfg)
        if not inst.is_configured():
            raise SmsNotConfiguredError("Pindo SMS provider selected but PINDO_API_KEY is not set")
        return inst
    if name in ("africastalking", "at", "sms_africastalking"):
        inst = AfricasTalkingSms(cfg)
        if not inst.is_configured():
            raise SmsNotConfiguredError(
                "Africa's Talking SMS provider selected but AT_USERNAME or AT_API_KEY is not set"
            )
        return inst
    raise SmsNotConfiguredError(f"Unknown SMS provider: {name}")


def delivery_capabilities(provider_name: str, mode: str, expose_demo_codes: int | bool, env=None) -> dict:
    """Return non-secret SMS / password-reset / phone-verification capability metadata."""
    src = env if env is not None else os.environ
    raw = (provider_name or src.get("SMS_PROVIDER", "fake") or "fake").strip().lower()
    if raw in ("", "fake", "test"):
        normalized = "fake"
        demo_exposed = bool(mode == "play" and expose_demo_codes)
        sms_mode = "demo_on_screen" if demo_exposed else "unconfigured"
    elif raw in ("pindo", "sms_pindo"):
        normalized = "pindo"
        sms_mode = "real" if PindoSms().is_configured() and (env is None or bool((src.get("PINDO_API_KEY") or "").strip())) else "unconfigured"
        if env is not None:
            sms_mode = "real" if bool((src.get("PINDO_API_KEY") or "").strip()) else "unconfigured"
    elif raw in ("africastalking", "at", "sms_africastalking"):
        normalized = "africastalking"
        configured = bool((src.get("AT_USERNAME") or "").strip() and (src.get("AT_API_KEY") or "").strip())
        sms_mode = "real" if configured else "unconfigured"
    else:
        normalized = raw
        sms_mode = "unconfigured"

    enabled = sms_mode in ("real", "demo_on_screen")
    return {
        "sms_provider": normalized,
        "sms_mode": sms_mode,
        "password_reset_enabled": enabled,
        "phone_verification_enabled": enabled,
        "demo_codes_exposed": sms_mode == "demo_on_screen",
    }

