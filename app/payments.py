"""Multi-rail payment providers with pooled HTTP reuse and OAuth token caching.

Supported rails:
  - `momo`   : MTN MoMo Open API (Collections / Disbursements)
  - `airtel` : Airtel Money Africa Open API (RW)
  - `bank`   : Bank transfer API (with webhook reconciliation)
  - `card`   : Card processor API (Flutterwave / compatible)
  - `fake`   : Local play-money adapter (no network)

In `play` mode, rails whose live API keys are unset fall back cleanly to `Fake`
so end-to-end UX works without external credentials. In `real` mode, missing
credentials refuse transactions instead of simulating money.
"""
from __future__ import annotations

import base64
import hashlib
import hmac
import os
import threading
import time
from typing import Any, Protocol

import httpx

from .branding import BRAND

SUPPORTED_RAILS = ("momo", "airtel", "bank", "card", "fake")

_CLIENT_LOCK = threading.Lock()
_CLIENT: Any = None
_ORIG_POST = getattr(httpx, "post", None)
_ORIG_GET = getattr(httpx, "get", None)
_TOKEN_LOCK = threading.Lock()
_TOKEN_CACHE: dict[tuple[str, str, str], tuple[str, float]] = {}


def _get_client():
    global _CLIENT
    client_cls = getattr(httpx, "Client", None)
    if client_cls is None:
        return None
    with _CLIENT_LOCK:
        if _CLIENT is None or getattr(_CLIENT, "is_closed", False):
            limits_cls = getattr(httpx, "Limits", None)
            kwargs: dict[str, Any] = {}
            if limits_cls is not None:
                kwargs["limits"] = limits_cls(max_connections=20, max_keepalive_connections=10)
            _CLIENT = client_cls(**kwargs)
        return _CLIENT


def close_client() -> None:
    """Close and reset the shared payment HTTP client."""
    global _CLIENT
    with _CLIENT_LOCK:
        if _CLIENT is not None:
            try:
                _CLIENT.close()
            finally:
                _CLIENT = None


def clear_token_cache() -> None:
    """Clear cached OAuth tokens across payment rails (useful in tests/key rotation)."""
    with _TOKEN_LOCK:
        _TOKEN_CACHE.clear()


def _http_call(method: str, url: str, **kwargs):
    m_lower = method.lower()
    if m_lower == "post" and getattr(httpx, "post", None) is not _ORIG_POST:
        return httpx.post(url, **kwargs)
    if m_lower == "get" and getattr(httpx, "get", None) is not _ORIG_GET:
        return httpx.get(url, **kwargs)
    client = _get_client()
    if client is not None:
        return client.request(method.upper(), url, **kwargs)
    return getattr(httpx, m_lower)(url, **kwargs)


class PaymentRailPort(Protocol):
    """Port interface satisfied by all payment rail adapters."""

    def start(self, direction: str, reference: str, amount: int, phone: str, account_hint: str = ""): ...

    def status(self, direction: str, reference: str) -> str: ...


def verify_webhook_signature(body: bytes, signature: str, secret: str) -> bool:
    """Verify HMAC-SHA256 webhook signature using constant-time comparison."""
    if not secret or not signature:
        return False
    expected = hmac.new(secret.encode("utf-8"), body, hashlib.sha256).hexdigest()
    provided = signature.strip().removeprefix("sha256=")
    return hmac.compare_digest(expected, provided)


class Fake:
    def __init__(self, rail: str = "fake"):
        self.rail = rail

    def start(self, direction, reference, amount, phone, account_hint=""):
        return None

    def status(self, direction, reference):
        return "success"


class MoMo:
    PRODUCTS = {
        "deposit": ("collection", "requesttopay", "payer"),
        "withdrawal": ("disbursement", "transfer", "payee"),
    }

    def __init__(self, settings, config=None):
        self.s = settings
        self.config = config or {}

    def is_configured(self, direction="deposit"):
        product, _, _ = self.PRODUCTS[direction]
        prefix = f"MOMO_{product.upper()}_"
        return all(
            bool(self.config.get(k) or os.getenv(prefix + env_k))
            for k, env_k in (
                ("subscription_key", "SUBSCRIPTION_KEY"),
                ("api_user", "API_USER"),
                ("api_key", "API_KEY"),
            )
        )

    def _headers(self, product):
        prefix = f"MOMO_{product.upper()}_"
        key = self.config.get("subscription_key") or os.environ[prefix + "SUBSCRIPTION_KEY"]
        api_user = self.config.get("api_user") or os.environ[prefix + "API_USER"]
        api_key = self.config.get("api_key") or os.environ[prefix + "API_KEY"]
        base_url = (self.config.get("base_url") or self.s.momo_base_url).rstrip("/")
        cache_key = ("momo", base_url, f"{product}:{api_user}")
        now = time.time()
        with _TOKEN_LOCK:
            cached = _TOKEN_CACHE.get(cache_key)
        if cached and cached[1] > now:
            token = cached[0]
        else:
            basic = base64.b64encode(f"{api_user}:{api_key}".encode()).decode()
            r = _http_call(
                "POST",
                f"{base_url}/{product}/token/",
                timeout=15,
                headers={"Authorization": f"Basic {basic}", "Ocp-Apim-Subscription-Key": key},
            )
            r.raise_for_status()
            payload = r.json()
            token = payload["access_token"]
            ttl = max(30, int(payload.get("expires_in") or 3600) - 30)
            with _TOKEN_LOCK:
                _TOKEN_CACHE[cache_key] = (token, now + ttl)
        return {
            "Authorization": f"Bearer {token}",
            "Ocp-Apim-Subscription-Key": key,
            "X-Target-Environment": self.config.get("target_environment") or self.s.momo_target,
        }

    def start(self, direction, reference, amount, phone, account_hint=""):
        product, op, party = self.PRODUCTS[direction]
        base_url = (self.config.get("base_url") or self.s.momo_base_url).rstrip("/")
        msisdn = account_hint or phone
        r = _http_call(
            "POST",
            f"{base_url}/{product}/v1_0/{op}",
            timeout=20,
            headers={**self._headers(product), "X-Reference-Id": reference},
            json={
                "amount": str(amount),
                "currency": self.config.get("currency") or self.s.momo_currency,
                "externalId": reference,
                party: {"partyIdType": "MSISDN", "partyId": msisdn},
                "payerMessage": BRAND["name"],
                "payeeNote": BRAND["name"],
            },
        )
        r.raise_for_status()

    def status(self, direction, reference):
        product, op, _ = self.PRODUCTS[direction]
        base_url = (self.config.get("base_url") or self.s.momo_base_url).rstrip("/")
        r = _http_call(
            "GET",
            f"{base_url}/{product}/v1_0/{op}/{reference}",
            timeout=15,
            headers=self._headers(product),
        )
        r.raise_for_status()
        return {"SUCCESSFUL": "success", "FAILED": "failed"}.get(r.json().get("status"), "pending")


class AirtelMoney:
    def __init__(self, settings, config=None):
        self.s = settings
        self.config = config or {}

    def is_configured(self):
        return bool(
            (self.config.get("client_id") or os.getenv("AIRTEL_CLIENT_ID"))
            and (self.config.get("client_secret") or os.getenv("AIRTEL_CLIENT_SECRET"))
        )

    def _base_url(self):
        return (
            self.config.get("base_url")
            or getattr(self.s, "airtel_base_url", None)
            or os.getenv("AIRTEL_BASE_URL", "https://openapiuat.airtel.africa")
        ).rstrip("/")

    def _country(self):
        return self.config.get("country") or getattr(self.s, "airtel_country", None) or os.getenv("AIRTEL_COUNTRY", "RW")

    def _currency(self):
        return self.config.get("currency") or getattr(self.s, "airtel_currency", None) or os.getenv("AIRTEL_CURRENCY", "RWF")

    def _token(self):
        client_id = self.config.get("client_id") or os.environ["AIRTEL_CLIENT_ID"]
        client_secret = self.config.get("client_secret") or os.environ["AIRTEL_CLIENT_SECRET"]
        base_url = self._base_url()
        cache_key = ("airtel", base_url, str(client_id))
        now = time.time()
        with _TOKEN_LOCK:
            cached = _TOKEN_CACHE.get(cache_key)
        if cached and cached[1] > now:
            return cached[0]
        r = _http_call(
            "POST",
            f"{base_url}/auth/oauth2/token",
            timeout=15,
            json={"client_id": client_id, "client_secret": client_secret, "grant_type": "client_credentials"},
        )
        r.raise_for_status()
        payload = r.json()
        token = payload["access_token"]
        ttl = max(30, int(payload.get("expires_in") or 1800) - 30)
        with _TOKEN_LOCK:
            _TOKEN_CACHE[cache_key] = (token, now + ttl)
        return token

    def _headers(self):
        return {
            "Authorization": f"Bearer {self._token()}",
            "X-Country": self._country(),
            "X-Currency": self._currency(),
        }

    def start(self, direction, reference, amount, phone, account_hint=""):
        msisdn = (account_hint or phone).lstrip("+")
        path = "/merchant/v1/payments/" if direction == "deposit" else "/standard/v1/disbursements/"
        payload = {
            "reference": BRAND["name"],
            "transaction": {"amount": amount, "country": self._country(), "currency": self._currency(), "id": reference},
        }
        if direction == "deposit":
            payload["subscriber"] = {"country": self._country(), "currency": self._currency(), "msisdn": msisdn}
        else:
            payload["payee"] = {"msisdn": msisdn}
        r = _http_call("POST", f"{self._base_url()}{path}", timeout=20, headers=self._headers(), json=payload)
        r.raise_for_status()

    def status(self, direction, reference):
        path = f"/standard/v1/payments/{reference}" if direction == "deposit" else f"/standard/v1/disbursements/{reference}"
        r = _http_call("GET", f"{self._base_url()}{path}", timeout=15, headers=self._headers())
        r.raise_for_status()
        tx_status = (r.json().get("data", {}).get("transaction", {}) or {}).get("status", "")
        return {"TS": "success", "SUCCESS": "success", "TF": "failed", "FAILED": "failed"}.get(tx_status, "pending")


class BankTransfer:
    def __init__(self, settings, config=None):
        self.s = settings
        self.config = config or {}

    def is_configured(self):
        return bool(
            (self.config.get("base_url") or getattr(self.s, "bank_base_url", None) or os.getenv("BANK_TRANSFER_BASE_URL"))
            and (self.config.get("api_key") or os.getenv("BANK_TRANSFER_API_KEY"))
        )

    def _base_url(self):
        return (
            self.config.get("base_url")
            or getattr(self.s, "bank_base_url", None)
            or os.getenv("BANK_TRANSFER_BASE_URL", "")
        ).rstrip("/")

    def _headers(self):
        api_key = self.config.get("api_key") or os.environ["BANK_TRANSFER_API_KEY"]
        return {"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"}

    def start(self, direction, reference, amount, phone, account_hint=""):
        currency = self.config.get("currency") or getattr(self.s, "bank_currency", "RWF")
        r = _http_call(
            "POST",
            f"{self._base_url()}/transfers",
            timeout=20,
            headers=self._headers(),
            json={
                "direction": direction,
                "reference": reference,
                "amount": amount,
                "currency": currency,
                "account_hint": account_hint,
                "phone": phone,
                "memo": BRAND["name"],
            },
        )
        r.raise_for_status()

    def status(self, direction, reference):
        r = _http_call("GET", f"{self._base_url()}/transfers/{reference}", timeout=15, headers=self._headers())
        r.raise_for_status()
        raw = str(r.json().get("status", "")).lower()
        return {"success": "success", "completed": "success", "settled": "success", "failed": "failed", "rejected": "failed"}.get(raw, "pending")


class CardPayment:
    def __init__(self, settings, config=None):
        self.s = settings
        self.config = config or {}

    def is_configured(self):
        return bool(self.config.get("secret_key") or os.getenv("CARD_SECRET_KEY"))

    def _base_url(self):
        return (
            self.config.get("base_url")
            or getattr(self.s, "card_base_url", None)
            or os.getenv("CARD_BASE_URL", "https://api.flutterwave.com")
        ).rstrip("/")

    def _headers(self):
        secret = self.config.get("secret_key") or os.environ["CARD_SECRET_KEY"]
        return {"Authorization": f"Bearer {secret}", "Content-Type": "application/json"}

    def start(self, direction, reference, amount, phone, account_hint=""):
        currency = self.config.get("currency") or getattr(self.s, "card_currency", "RWF")
        endpoint = "/v3/payments" if direction == "deposit" else "/v3/transfers"
        r = _http_call(
            "POST",
            f"{self._base_url()}{endpoint}",
            timeout=20,
            headers=self._headers(),
            json={
                "tx_ref": reference,
                "reference": reference,
                "amount": amount,
                "currency": currency,
                "customer": {"phonenumber": phone, "name": BRAND["name"]},
                "meta": {"account_hint": account_hint},
            },
        )
        r.raise_for_status()

    def status(self, direction, reference):
        r = _http_call(
            "GET",
            f"{self._base_url()}/v3/transactions/verify_by_reference",
            params={"tx_ref": reference},
            timeout=15,
            headers=self._headers(),
        )
        r.raise_for_status()
        raw = str((r.json().get("data") or {}).get("status", "")).lower()
        return {"successful": "success", "success": "success", "failed": "failed"}.get(raw, "pending")


class DynamicProvider:
    def __init__(self, settings):
        self.settings = settings

    def _connector_for_rail(self, rail: str):
        mapping = {
            "momo": "payment_momo",
            "airtel": "payment_airtel",
            "bank": "payment_bank",
            "card": "payment_card",
            "fake": "payment_fake",
        }
        conn_type = mapping.get(rail)
        if not conn_type:
            return None
        try:
            from . import connectors, db_core

            con = db_core.open_connection(self.settings)
            try:
                row = con.execute(
                    "SELECT type, config_encrypted FROM connectors "
                    "WHERE enabled=1 AND type=? ORDER BY id DESC LIMIT 1",
                    (conn_type,),
                ).fetchone()
                if row:
                    return connectors.decrypt_config(
                        row["config_encrypted"], self.settings.connector_secret_key
                    )
            finally:
                con.close()
        except Exception:
            return None
        return None

    def for_rail(self, rail: str | None = None, direction: str = "deposit"):
        selected = (rail or self.settings.payment_provider or "fake").strip().lower()
        if selected not in SUPPORTED_RAILS:
            raise ValueError(f"Unsupported payment rail '{selected}'")
        if selected == "fake":
            return Fake("fake")
        cfg = self._connector_for_rail(selected) or {}
        if selected == "momo":
            inst = MoMo(self.settings, cfg)
            configured = inst.is_configured(direction)
        elif selected == "airtel":
            inst = AirtelMoney(self.settings, cfg)
            configured = inst.is_configured()
        elif selected == "bank":
            inst = BankTransfer(self.settings, cfg)
            configured = inst.is_configured()
        else:
            inst = CardPayment(self.settings, cfg)
            configured = inst.is_configured()

        if configured:
            return inst
        if self.settings.mode == "play":
            return Fake(selected)
        raise RuntimeError(f"Live payment rail '{selected}' is missing required API credentials")

    def start(self, direction, reference, amount, phone, rail=None, account_hint=""):
        return self.for_rail(rail, direction).start(
            direction, reference, amount, phone, account_hint=account_hint
        )

    def status(self, direction, reference, rail=None):
        return self.for_rail(rail, direction).status(direction, reference)


def provider(settings):
    return DynamicProvider(settings)
