"""Versioned cross-context event envelope for future remote outbox transport."""
from __future__ import annotations

import json
import time
import uuid
from dataclasses import dataclass, field
from typing import Any

from .models import OUTBOX_EVENT_TYPES, OutboxRecord

EVENT_ENVELOPE_SCHEMA_VERSION = 1

EVENT_PRODUCERS: dict[str, str] = {
    "OrderFilled": "trading",
    "MarketSettled": "markets",
    "MarketVoided": "markets",
    "PriceAlertTriggered": "social",
    "WebhookRequested": "control",
    "WebhookDeliveryQueued": "control",
    "ObservationRecorded": "ingestion",
    "GameUpdated": "ingestion",
    "ClusterPublished": "discovery",
}

EVENT_CONSUMERS: dict[str, tuple[str, ...]] = {
    "OrderFilled": ("clearing", "social", "control"),
    "MarketSettled": ("trading", "clearing", "social", "control"),
    "MarketVoided": ("trading", "clearing", "social", "control"),
    "PriceAlertTriggered": ("social",),
    "WebhookRequested": ("control",),
    "WebhookDeliveryQueued": ("control",),
    "ObservationRecorded": ("markets", "discovery"),
    "GameUpdated": ("markets",),
    "ClusterPublished": ("social",),
}


@dataclass(frozen=True)
class EventEnvelope:
    """Stable wire contract enabling in-process outbox relay to swap to remote brokers later."""

    event_id: str
    event_type: str
    producer_context: str
    aggregate_type: str
    aggregate_id: str
    occurred_at: float
    payload: dict[str, Any] = field(default_factory=dict)
    schema_version: int = EVENT_ENVELOPE_SCHEMA_VERSION
    correlation_id: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "schema_version": int(self.schema_version),
            "event_id": self.event_id,
            "event_type": self.event_type,
            "producer_context": self.producer_context,
            "aggregate_type": self.aggregate_type,
            "aggregate_id": self.aggregate_id,
            "occurred_at": float(self.occurred_at),
            "correlation_id": self.correlation_id,
            "payload": dict(self.payload),
        }

    def to_json(self) -> str:
        return json.dumps(self.to_dict(), sort_keys=True)

    @classmethod
    def from_outbox_record(
        cls,
        record: OutboxRecord,
        *,
        correlation_id: str | None = None,
    ) -> "EventEnvelope":
        producer = EVENT_PRODUCERS.get(record.event_type, "platform")
        return cls(
            event_id=record.event_id,
            event_type=record.event_type,
            producer_context=producer,
            aggregate_type=record.aggregate_type,
            aggregate_id=str(record.aggregate_id),
            occurred_at=float(record.created_at),
            payload=dict(record.payload),
            schema_version=EVENT_ENVELOPE_SCHEMA_VERSION,
            correlation_id=correlation_id,
        )

    @classmethod
    def create(
        cls,
        event_type: str,
        aggregate_type: str,
        aggregate_id: str | int,
        payload: dict[str, Any] | None = None,
        *,
        producer_context: str | None = None,
        correlation_id: str | None = None,
        occurred_at: float | None = None,
        event_id: str | None = None,
    ) -> "EventEnvelope":
        producer = producer_context or EVENT_PRODUCERS.get(event_type, "")
        if not producer:
            raise ValueError(f"Unknown producer context for event type {event_type!r}")
        return cls(
            event_id=event_id or f"{event_type}:{aggregate_id}:{uuid.uuid4().hex}",
            event_type=event_type,
            producer_context=producer,
            aggregate_type=aggregate_type,
            aggregate_id=str(aggregate_id),
            occurred_at=time.time() if occurred_at is None else float(occurred_at),
            payload=dict(payload or {}),
            schema_version=EVENT_ENVELOPE_SCHEMA_VERSION,
            correlation_id=correlation_id,
        )

    @classmethod
    def from_dict(cls, raw: dict[str, Any]) -> "EventEnvelope":
        if not isinstance(raw, dict):
            raise ValueError("EventEnvelope payload must be a JSON object")
        version = int(raw.get("schema_version") or 0)
        if version != EVENT_ENVELOPE_SCHEMA_VERSION:
            raise ValueError(
                f"Unsupported EventEnvelope schema_version={version}; expected {EVENT_ENVELOPE_SCHEMA_VERSION}"
            )
        for req in ("event_id", "event_type", "producer_context", "aggregate_type", "aggregate_id"):
            val = raw.get(req)
            if not isinstance(val, str) or not val.strip():
                raise ValueError(f"EventEnvelope missing required string field {req!r}")
        payload = raw.get("payload", {})
        if not isinstance(payload, dict):
            raise ValueError("EventEnvelope 'payload' must be a JSON object")
        return cls(
            event_id=raw["event_id"],
            event_type=raw["event_type"],
            producer_context=raw["producer_context"],
            aggregate_type=raw["aggregate_type"],
            aggregate_id=raw["aggregate_id"],
            occurred_at=float(raw.get("occurred_at") or 0.0),
            payload=dict(payload),
            schema_version=version,
            correlation_id=raw.get("correlation_id"),
        )

    @classmethod
    def from_json(cls, data: str) -> "EventEnvelope":
        return cls.from_dict(json.loads(data))


def missing_event_producers() -> list[str]:
    return sorted(ev for ev in OUTBOX_EVENT_TYPES if ev not in EVENT_PRODUCERS)
