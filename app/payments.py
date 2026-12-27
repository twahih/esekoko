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

    def __init__(self, settings):
        self.s = settings

    def _headers(self, product):
        prefix = f"MOMO_{product.upper()}_"
        key = os.environ[prefix + "SUBSCRIPTION_KEY"]
        basic = base64.b64encode(
            f"{os.environ[prefix + 'API_USER']}:{os.environ[prefix + 'API_KEY']}".encode()).decode()
        r = httpx.post(f"{self.s.momo_base_url}/{product}/token/", timeout=15,
                       headers={"Authorization": f"Basic {basic}", "Ocp-Apim-Subscription-Key": key})
        r.raise_for_status()
        return {"Authorization": f"Bearer {r.json()['access_token']}",
                "Ocp-Apim-Subscription-Key": key, "X-Target-Environment": self.s.momo_target}

    def start(self, direction, reference, amount, phone):
        product, op, party = self.PRODUCTS[direction]
        r = httpx.post(f"{self.s.momo_base_url}/{product}/v1_0/{op}", timeout=20,
                       headers={**self._headers(product), "X-Reference-Id": reference},
                       json={"amount": str(amount), "currency": self.s.momo_currency,
                             "externalId": reference, party: {"partyIdType": "MSISDN", "partyId": phone},
                             "payerMessage": BRAND["name"], "payeeNote": BRAND["name"]})
        r.raise_for_status()

    def status(self, direction, reference):
        product, op, _ = self.PRODUCTS[direction]
        r = httpx.get(f"{self.s.momo_base_url}/{product}/v1_0/{op}/{reference}", timeout=15,
                      headers=self._headers(product))
        r.raise_for_status()
        return {"SUCCESSFUL": "success", "FAILED": "failed"}.get(r.json().get("status"), "pending")


def provider(settings):
    return MoMo(settings) if settings.payment_provider == "momo" else Fake()
