import json
import re
from pathlib import Path


LOCALES = Path(__file__).resolve().parent.parent / "esekoko-brand" / "locales"


def locale_file(locale):
    with (LOCALES / f"{locale}.json").open(encoding="utf-8") as file:
        return json.load(file)


def key_shape(value, path=()):
    if not isinstance(value, dict):
        return {}
    shape = {path: frozenset(value)}
    for key, child in value.items():
        shape.update(key_shape(child, (*path, key)))
    return shape


def test_locale_files_have_matching_keys_and_placeholders():
    translations = {locale: locale_file(locale) for locale in ("rw", "en", "fr")}
    assert key_shape(translations["rw"]) == key_shape(translations["en"])
    assert key_shape(translations["fr"]) == key_shape(translations["en"])

    for key, english in translations["en"].items():
        if not isinstance(english, str):
            continue
        placeholders = set(re.findall(r"\{[^{}]+\}", english))
        for locale in ("rw", "fr"):
            assert set(re.findall(r"\{[^{}]+\}", translations[locale][key])) == placeholders


def test_lifecycle_states_are_translated_and_review_marked():
    states = ("draft", "scheduled", "open", "paused", "closed",
              "determined", "disputed", "settled", "voided")
    translations = {locale: locale_file(locale) for locale in ("rw", "en", "fr")}
    for state in states:
        key = f"market.status.{state}"
        assert all(translations[locale][key] for locale in translations)
        assert key in translations["rw"]["_meta"]["needsReview"]
        assert key in translations["fr"]["_meta"]["needsReview"]


def test_new_user_flow_strings_are_review_marked():
    keys = (
        "nav.notifications", "market.timeline", "market.observedValue", "market.payoutRules",
        "market.expectedPublication", "market.latestDetermination", "market.delayPolicy",
        "market.revisionPolicy", "market.cancellationPolicy", "state.notSpecified",
        "market.disputeDeadline", "market.disputeReason", "market.disputeSubmitted",
        "market.disputeAlreadyFiled", "limits.explainer", "limits.save", "limits.saved",
        "limits.excludedUntil", "limits.breakExplainer", "limits.days", "limits.dayCount",
        "limits.confirmBreak", "limits.breakStarted", "auth.createTitle", "auth.loginTitle",
        "auth.demoNote", "auth.create", "auth.haveAccount", "auth.noAccount",
        "portfolio.title", "portfolio.totalValue", "portfolio.profitLoss",
        "portfolio.openPositions", "portfolio.currentValue", "portfolio.cashoutReceive",
        "portfolio.cashoutConfirm", "portfolio.cashoutUnavailable", "portfolio.noPositions",
        "portfolio.openOrders", "portfolio.cancelOrder", "portfolio.noOrders",
        "portfolio.settledHistory", "portfolio.noSettled", "portfolio.cashoutComplete",
        "wallet.title", "wallet.balance", "wallet.moveFunds", "wallet.demoNotice",
        "wallet.status.success", "wallet.status.pending", "wallet.status.failed",
        "wallet.paymentResult", "wallet.history", "wallet.noHistory", "wallet.checkStatus", "account.title",
        "notifications.title", "notifications.empty", "notifications.type.filled",
        "notifications.type.closing_soon", "notifications.type.settled",
        "live.connected", "live.reconnecting", "error.permission", "error.notFound",
        "error.conflict", "error.invalidRequest", "error.rateLimited", "error.trade",
        "error.server",
    )
    translations = {locale: locale_file(locale) for locale in ("rw", "en", "fr")}
    for locale in translations:
        assert all(translations[locale][key] for key in keys)
    for locale in ("rw", "fr"):
        assert set(keys).issubset(translations[locale]["_meta"]["needsReview"])
