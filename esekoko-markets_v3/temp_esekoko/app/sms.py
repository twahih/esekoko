"""SMS provider interfaces.

The fake provider is used by demo mode. The real interface is intentionally
unverified because no provider documentation or endpoint behavior was checked.
"""


class SmsProvider:
    def send(self, phone, message):
        raise NotImplementedError


class FakeSms(SmsProvider):
    def send(self, phone, message):
        return {"status": "sent", "phone": phone, "message": message}


class UnverifiedSms(SmsProvider):
    def __init__(self, config):
        self.config = config

    def send(self, phone, message):
        raise RuntimeError(
            "The real SMS provider interface is unverified; no provider request was sent")


def provider(connector_type, config=None):
    return FakeSms() if connector_type == "sms_fake" else UnverifiedSms(config or {})
