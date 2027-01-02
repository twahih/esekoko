"""Stage 5 bounded-context ownership manifest and future service extraction rules.

Pure metadata module (zero DB, FastAPI, or network imports).
Encodes the architecture decisions in `/docs/architecture-and-design/07_EVOLUTION_ROADMAP.md`:
- `trading` + `clearing` stay locked together in the ACID core.
- `discovery`, `ingestion`, and `social` are the designated extraction candidates
  when their concrete scale/cadence triggers fire.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Iterable

ACID_CORE_CONTEXTS: frozenset[str] = frozenset({"trading", "clearing"})

VALID_WORKER_PROFILES: tuple[str, ...] = (
    "all",
    "core",
    "discovery",
    "ingestion",
    "social",
)

PROFILE_WORKER_STEPS: dict[str, tuple[str, ...]] = {
    "all": ("lifecycle", "connectors", "sources", "ai_pipeline", "outbox", "push", "backup"),
    "core": ("lifecycle", "outbox", "backup"),
    "discovery": ("ai_pipeline",),
    "ingestion": ("connectors", "sources"),
    "social": ("push", "outbox"),
}


@dataclass(frozen=True)
class ContextBoundary:
    name: str
    extractable: bool
    extraction_order: int | None
    co_transactional_with: tuple[str, ...]
    worker_profile: str | None
    owned_tables: frozenset[str]
    published_events: tuple[str, ...]
    subscribed_events: tuple[str, ...]
    extraction_trigger: str
    rationale: str


PLATFORM_TABLES: frozenset[str] = frozenset(
    {
        "meta",
        "outbox_events",
        "schema_migrations",
        "worker_leases",
    }
)

CONTEXT_BOUNDARIES: dict[str, ContextBoundary] = {
    "identity": ContextBoundary(
        name="identity",
        extractable=False,
        extraction_order=None,
        co_transactional_with=(),
        worker_profile=None,
        owned_tables=frozenset({"users", "sessions", "api_keys", "api_key_usage"}),
        published_events=(),
        subscribed_events=(),
        extraction_trigger="Keep co-located with core API until multi-tenant SSO/IAM warrants extraction.",
        rationale="Referenced synchronously by auth, RBAC, KYC, and trading risk guards.",
    ),
    "markets": ContextBoundary(
        name="markets",
        extractable=False,
        extraction_order=None,
        co_transactional_with=("trading", "clearing"),
        worker_profile="core",
        owned_tables=frozenset(
            {
                "events",
                "markets",
                "market_audit",
                "market_clarifications",
                "market_links",
                "market_templates",
                "determinations",
                "disputes",
                "suggestions",
                "suggestion_history",
                "suggestion_interests",
                "suggestion_notes",
                "watchlist",
            }
        ),
        published_events=("MarketSettled", "MarketVoided"),
        subscribed_events=("ObservationRecorded", "GameUpdated"),
        extraction_trigger="Keep co-located with lifecycle and settlement coordination.",
        rationale="Market status transitions coordinate tightly with order cancellation and settlement.",
    ),
    "trading": ContextBoundary(
        name="trading",
        extractable=False,
        extraction_order=None,
        co_transactional_with=("clearing",),
        worker_profile="core",
        owned_tables=frozenset(
            {
                "orders",
                "trades",
                "positions",
                "combos",
                "combo_legs",
                "liquidity_profiles",
                "market_makers",
                "risk_limits",
            }
        ),
        published_events=("OrderFilled",),
        subscribed_events=("MarketSettled", "MarketVoided"),
        extraction_trigger="Do NOT extract separately from clearing; offload read projections only.",
        rationale="Order matching, balance reservation, and netting require single-transaction ACID atomicity.",
    ),
    "clearing": ContextBoundary(
        name="clearing",
        extractable=False,
        extraction_order=None,
        co_transactional_with=("trading",),
        worker_profile="core",
        owned_tables=frozenset(
            {
                "ledger",
                "payments",
                "settlement_adjustments",
                "system_accounts",
            }
        ),
        published_events=(),
        subscribed_events=("OrderFilled", "MarketSettled", "MarketVoided"),
        extraction_trigger="Do NOT extract separately from trading; only isolate external payment gateway proxies.",
        rationale="Double-entry ledger invariant (sum == 0, balance >= 0) requires co-transaction with trading.",
    ),
    "discovery": ContextBoundary(
        name="discovery",
        extractable=True,
        extraction_order=1,
        co_transactional_with=(),
        worker_profile="discovery",
        owned_tables=frozenset(
            {
                "agent_jobs",
                "ai_usage_ledger",
                "content_items",
                "content_links",
                "content_revisions",
                "story_clusters",
                "translation_reviews",
                "watch_queue_items",
                "user_watch_progress",
                "world_events",
            }
        ),
        published_events=("ClusterPublished",),
        subscribed_events=("ObservationRecorded",),
        extraction_trigger="High LLM/clustering CPU load or independent editorial ML release cadence.",
        rationale="Communicates via soft links and outbox events with zero synchronous trade coupling.",
    ),
    "ingestion": ContextBoundary(
        name="ingestion",
        extractable=True,
        extraction_order=2,
        co_transactional_with=(),
        worker_profile="ingestion",
        owned_tables=frozenset(
            {
                "connectors",
                "connector_proposals",
                "connector_runs",
                "data_sources",
                "source_automation_gates",
                "observations",
                "raw_payloads",
                "sync_jobs",
                "sync_runs",
                "entities",
                "entity_aliases",
                "external_ids",
                "teams",
                "games",
                "standings",
            }
        ),
        published_events=("ObservationRecorded", "GameUpdated"),
        subscribed_events=(),
        extraction_trigger="High-frequency sports/social polling feeds or dedicated egress IP allowlisting.",
        rationale="Pure async polling producing observation and fixture events outside trading locks.",
    ),
    "social": ContextBoundary(
        name="social",
        extractable=True,
        extraction_order=3,
        co_transactional_with=(),
        worker_profile="social",
        owned_tables=frozenset(
            {
                "notification_reads",
                "price_alerts",
                "push_deliveries",
                "push_outbox",
                "push_subscriptions",
                "social_blocks",
                "social_chat_members",
                "social_chat_messages",
                "social_chat_rooms",
                "social_follows",
                "social_likes",
                "social_posts",
                "social_profile_settings",
                "social_reports",
                "social_saves",
                "social_story_likes",
                "social_story_saves",
                "support_messages",
                "user_follows",
            }
        ),
        published_events=("PriceAlertTriggered",),
        subscribed_events=("OrderFilled", "MarketSettled", "MarketVoided", "ClusterPublished"),
        extraction_trigger="High SSE/chat fanout exceeding monolith connection capacity.",
        rationale="Downstream event consumer for alerts, notifications, push, and community feeds.",
    ),
    "control": ContextBoundary(
        name="control",
        extractable=False,
        extraction_order=None,
        co_transactional_with=(),
        worker_profile=None,
        owned_tables=frozenset(
            {
                "admin_audit",
                "webhooks",
                "webhook_deliveries",
            }
        ),
        published_events=("WebhookRequested", "WebhookDeliveryQueued"),
        subscribed_events=("OrderFilled", "MarketSettled", "MarketVoided"),
        extraction_trigger="Stays as an RBAC-gated BFF/audit facade over internal module ports.",
        rationale="Aggregates read models and maker/checker admin actions across contexts.",
    ),
}


def validate_service_profile(profile: str | None) -> str:
    """Validate and normalize a worker service profile name."""
    raw = (profile or "all").strip().lower()
    if raw not in PROFILE_WORKER_STEPS:
        allowed = ", ".join(VALID_WORKER_PROFILES)
        raise ValueError(f"Unknown service profile {raw!r}; expected one of: {allowed}")
    return raw


def steps_for_profile(profile: str) -> tuple[str, ...]:
    return PROFILE_WORKER_STEPS[validate_service_profile(profile)]


def list_extractable_contexts() -> list[ContextBoundary]:
    candidates = [ctx for ctx in CONTEXT_BOUNDARIES.values() if ctx.extractable]
    return sorted(candidates, key=lambda c: c.extraction_order or 999)


def is_co_transactional(context_a: str, context_b: str) -> bool:
    if context_a == context_b:
        return True
    ctx_a = CONTEXT_BOUNDARIES.get(context_a)
    ctx_b = CONTEXT_BOUNDARIES.get(context_b)
    if not ctx_a or not ctx_b:
        return False
    return context_b in ctx_a.co_transactional_with or context_a in ctx_b.co_transactional_with


def context_for_table(table_name: str) -> str | None:
    if table_name in PLATFORM_TABLES:
        return "platform"
    for name, ctx in CONTEXT_BOUNDARIES.items():
        if table_name in ctx.owned_tables:
            return name
    return None


def validate_table_ownership(schema_tables: Iterable[str]) -> dict[str, list[str]]:
    """Verify every schema table has exactly one owner and no phantom tables exist."""
    live_tables = set(schema_tables)
    seen: dict[str, list[str]] = {}
    for table in PLATFORM_TABLES:
        seen.setdefault(table, []).append("platform")
    for name, ctx in CONTEXT_BOUNDARIES.items():
        for table in ctx.owned_tables:
            seen.setdefault(table, []).append(name)

    overlaps = sorted(
        f"{table}: {','.join(sorted(owners))}"
        for table, owners in seen.items()
        if len(owners) > 1
    )
    unowned = sorted(live_tables - set(seen.keys()))
    phantoms = sorted(set(seen.keys()) - live_tables)
    return {
        "overlaps": overlaps,
        "unowned": unowned,
        "phantoms": phantoms,
    }
