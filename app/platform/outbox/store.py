"""SQLite/PostgreSQL transactional outbox store (enqueue, lease-claim, ack/retry)."""
from __future__ import annotations

import json
import time
import uuid
from typing import Any

from ...platform.db import dialect
from .models import DomainEvent, OutboxRecord


def _has_outbox_table(con: Any) -> bool:
    return dialect.table_exists(con, "outbox_events")


def enqueue_event(
    con: Any,
    event_type: str,
    aggregate_type: str,
    aggregate_id: Any,
    payload: dict[str, Any] | None = None,
    *,
    dedupe_key: str | None = None,
    now: float | None = None,
    max_attempts: int = 8,
) -> str | None:
    """Atomically record an outbox event inside the active transaction."""
    if not _has_outbox_table(con):
        return None
    ts = time.time() if now is None else float(now)
    agg_id = str(aggregate_id)
    event_id = dedupe_key or f"{event_type}:{agg_id}:{uuid.uuid4().hex}"
    body = json.dumps(payload or {}, separators=(",", ":"), sort_keys=True)
    con.execute(
        "INSERT INTO outbox_events "
        "(event_id, event_type, aggregate_type, aggregate_id, payload_json, "
        "status, attempts, max_attempts, next_attempt_at, created_at) "
        "VALUES (?,?,?,?,?,'pending',0,?,0,?) "
        "ON CONFLICT (event_id) DO NOTHING",
        (event_id, event_type, aggregate_type, agg_id, body, int(max_attempts), ts),
    )
    return event_id


def enqueue_domain_event(
    con: Any,
    event: DomainEvent,
    *,
    now: float | None = None,
    max_attempts: int = 8,
) -> str | None:
    return enqueue_event(
        con,
        event.event_type,
        event.aggregate_type,
        event.aggregate_id,
        event.payload,
        dedupe_key=event.dedupe_key,
        now=now,
        max_attempts=max_attempts,
    )


def claim_due_events(
    con: Any,
    owner: str,
    *,
    limit: int = 100,
    lease_seconds: float = 60.0,
    now: float | None = None,
) -> list[OutboxRecord]:
    """Claim a batch of due pending or lease-expired outbox rows inside a short tx."""
    if not _has_outbox_table(con):
        return []
    ts = time.time() if now is None else float(now)
    lease_until = ts + float(lease_seconds)
    rows = con.execute(
        "SELECT * FROM outbox_events "
        "WHERE (status='pending' AND next_attempt_at<=?) "
        "OR (status='processing' AND (lease_until IS NULL OR lease_until<=?)) "
        "ORDER BY id ASC LIMIT ?",
        (ts, ts, int(limit)),
    ).fetchall()
    claimed: list[OutboxRecord] = []
    for row in rows:
        cur = con.execute(
            "UPDATE outbox_events "
            "SET status='processing', attempts=attempts+1, lease_owner=?, lease_until=? "
            "WHERE id=? AND ((status='pending' AND next_attempt_at<=?) "
            "OR (status='processing' AND (lease_until IS NULL OR lease_until<=?)))",
            (owner, lease_until, row["id"], ts, ts),
        )
        if cur.rowcount != 1:
            continue
        try:
            payload = json.loads(row["payload_json"] or "{}")
            if not isinstance(payload, dict):
                payload = {"value": payload}
        except Exception:
            payload = {}
        claimed.append(
            OutboxRecord(
                id=int(row["id"]),
                event_id=str(row["event_id"]),
                event_type=str(row["event_type"]),
                aggregate_type=str(row["aggregate_type"]),
                aggregate_id=str(row["aggregate_id"]),
                payload=payload,
                status="processing",
                attempts=int(row["attempts"]) + 1,
                max_attempts=int(row["max_attempts"] or 8),
                created_at=float(row["created_at"]),
            )
        )
    return claimed


def mark_dispatched(con: Any, event_id: str, *, now: float | None = None) -> None:
    ts = time.time() if now is None else float(now)
    con.execute(
        "UPDATE outbox_events "
        "SET status='dispatched', lease_owner=NULL, lease_until=NULL, last_error=NULL, dispatched_at=? "
        "WHERE event_id=?",
        (ts, event_id),
    )


def mark_retry_or_failed(
    con: Any,
    event_id: str,
    error: BaseException | str,
    *,
    attempts: int,
    max_attempts: int = 8,
    now: float | None = None,
) -> str:
    ts = time.time() if now is None else float(now)
    msg = (f"{type(error).__name__}: {error}" if isinstance(error, BaseException) else str(error))[:500]
    exhausted = attempts >= max(1, int(max_attempts))
    next_status = "failed" if exhausted else "pending"
    next_attempt_at = ts if exhausted else ts + min(3600, 2 ** min(attempts, 12))
    con.execute(
        "UPDATE outbox_events "
        "SET status=?, lease_owner=NULL, lease_until=NULL, next_attempt_at=?, last_error=? "
        "WHERE event_id=?",
        (next_status, next_attempt_at, msg, event_id),
    )
    return next_status
