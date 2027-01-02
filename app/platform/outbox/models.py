"""Pure domain event and outbox record value objects."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any


@dataclass(frozen=True)
class DomainEvent:
    """In-memory domain event emitted by domain/application state transitions."""

    event_type: str
    aggregate_type: str
    aggregate_id: str
    payload: dict[str, Any] = field(default_factory=dict)
    dedupe_key: str | None = None


@dataclass(frozen=True)
class OutboxRecord:
    """Claimed outbox row handed to the transaction-free relay dispatcher."""

    id: int
    event_id: str
    event_type: str
    aggregate_type: str
    aggregate_id: str
    payload: dict[str, Any]
    status: str
    attempts: int
    max_attempts: int
    created_at: float


OUTBOX_EVENT_TYPES: tuple[str, ...] = (
    "OrderFilled",
    "MarketSettled",
    "MarketVoided",
    "PriceAlertTriggered",
    "WebhookRequested",
    "WebhookDeliveryQueued",
)
