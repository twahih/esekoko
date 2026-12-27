"""Mobile-money providers.

`fake` succeeds locally with no network. `momo` speaks MTN's Open API
(Collections for deposits, Disbursements for withdrawals).
Status values: 'pending', 'success', 'failed'.
"""
import base64
import os

import httpx

from .branding import BRAND


class Fake:
    def start(self, direction, reference, amount, phone):
        return None

    def status(self, direction, reference):
        return "success"


class MoMo:
    PRODUCTS = {"deposit": ("collection", "requesttopay", "payer"),
                "withdrawal": ("disbursement", "transfer", "payee")}

    def __init__(self, settings, config=None):
        self.s = settings
        self.config = config or {}

    def _headers(self, product):
        prefix = f"MOMO_{product.upper()}_"
        key = self.config.get("subscription_key") or os.environ[prefix + "SUBSCRIPTION_KEY"]
        api_user = self.config.get("api_user") or os.environ[prefix + "API_USER"]
        api_key = self.config.get("api_key") or os.environ[prefix + "API_KEY"]
        basic = base64.b64encode(
            f"{api_user}:{api_key}".encode()).decode()
        base_url = self.config.get("base_url") or self.s.momo_base_url
        r = httpx.post(f"{base_url}/{product}/token/", timeout=15,
                       headers={"Authorization": f"Basic {basic}", "Ocp-Apim-Subscription-Key": key})
        r.raise_for_status()
        return {"Authorization": f"Bearer {r.json()['access_token']}",
                "Ocp-Apim-Subscription-Key": key,
                "X-Target-Environment": self.config.get(
                    "target_environment") or self.s.momo_target}

    def start(self, direction, reference, amount, phone):
        product, op, party = self.PRODUCTS[direction]
        base_url = self.config.get("base_url") or self.s.momo_base_url
        r = httpx.post(f"{base_url}/{product}/v1_0/{op}", timeout=20,
                       headers={**self._headers(product), "X-Reference-Id": reference},
                       json={"amount": str(amount),
                             "currency": self.config.get("currency") or self.s.momo_currency,
                             "externalId": reference, party: {"partyIdType": "MSISDN", "partyId": phone},
                             "payerMessage": BRAND["name"], "payeeNote": BRAND["name"]})
        r.raise_for_status()

    def status(self, direction, reference):
        product, op, _ = self.PRODUCTS[direction]
        base_url = self.config.get("base_url") or self.s.momo_base_url
        r = httpx.get(f"{base_url}/{product}/v1_0/{op}/{reference}", timeout=15,
                      headers=self._headers(product))
        r.raise_for_status()
        return {"SUCCESSFUL": "success", "FAILED": "failed"}.get(r.json().get("status"), "pending")


class DynamicProvider:
    def __init__(self, settings):
        self.settings = settings

    def _provider(self):
        from . import connectors, db
        con = db.connect(self.settings.db_path)
        try:
            row = con.execute(
                "SELECT type,config_encrypted FROM connectors "
                "WHERE enabled=1 AND type IN ('payment_fake','payment_momo') "
                "ORDER BY id DESC LIMIT 1").fetchone()
            if row:
                config = connectors.decrypt_config(
                    row["config_encrypted"], self.settings.connector_secret_key)
                return MoMo(self.settings, config) \
                    if row["type"] == "payment_momo" else Fake()
        finally:
            con.close()
        return MoMo(self.settings) if self.settings.payment_provider == "momo" else Fake()

    def start(self, direction, reference, amount, phone):
        return self._provider().start(direction, reference, amount, phone)

    def status(self, direction, reference):
        return self._provider().status(direction, reference)


def provider(settings):
    return DynamicProvider(settings)
