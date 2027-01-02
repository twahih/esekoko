"""Transaction-free outbox event relay (`claim -> release -> dispatch -> ack`)."""
from __future__ import annotations

import json
import logging
import time
from typing import Callable

from ... import db_core as db
from ...config import Settings
from .models import OutboxRecord
from .store import claim_due_events, mark_dispatched, mark_retry_or_failed

log = logging.getLogger("esekoko.outbox")

OutboxHandler = Callable[[OutboxRecord], None]


class OutboxRelay:
    """Claims due `outbox_events`, releases the DB tx before dispatch, then acks results."""

    def __init__(self, settings: Settings, *, owner: str = "outbox-relay") -> None:
        self.settings = settings
        self.owner = owner
        self._handlers: dict[str, list[OutboxHandler]] = {}

    def subscribe(self, event_type: str, handler: OutboxHandler) -> None:
        self._handlers.setdefault(event_type, []).append(handler)

    def _dispatch_default_webhook(self, record: OutboxRecord) -> None:
        con = db.open_connection(self.settings)
        try:
            db.assert_not_in_transaction(con, "OutboxRelay.webhook_fanout")
            now = time.time()
            with db.tx(con):
                rows = con.execute(
                    "SELECT id, event_types FROM webhooks WHERE enabled=1"
                ).fetchall()
                for row in rows:
                    event_name = str(record.payload.get("webhook_event") or record.event_type)
                    allowed = str(row["event_types"] or "")
                    if event_name in allowed or "*" in allowed:
                        body = json.dumps(record.payload.get("data", record.payload))
                        con.execute(
                            "INSERT INTO webhook_deliveries "
                            "(webhook_id,event,payload,status,attempts,created,next_attempt_at) "
                            "VALUES (?,?,?,?,?,?,?)",
                            (row["id"], event_name, body, "pending", 0, now, now),
                        )
        finally:
            con.close()

    def dispatch_record(self, record: OutboxRecord) -> None:
        handlers = list(self._handlers.get(record.event_type, ())) + list(
            self._handlers.get("*", ())
        )
        if handlers:
            for handler in handlers:
                handler(record)
            return
        if record.event_type == "WebhookRequested":
            self._dispatch_default_webhook(record)
            return
        if record.event_type in (
            "OrderFilled",
            "MarketSettled",
            "MarketVoided",
            "PriceAlertTriggered",
            "WebhookDeliveryQueued",
        ):
            # Already persisted to push_outbox / webhook_deliveries in the originating tx;
            # acknowledged here unless a custom subscriber is registered.
            log.debug("Outbox event acknowledged with no extra subscriber: %s (%s)", record.event_type, record.event_id)
            return
        log.warning("Unhandled outbox event type '%s' for %s", record.event_type, record.event_id)

    def relay_once(
        self,
        *,
        limit: int = 100,
        lease_seconds: float = 60.0,
        now: float | None = None,
    ) -> dict[str, int]:
        ts = time.time() if now is None else float(now)
        con_claim = db.open_connection(self.settings)
        try:
            claimed = db.tx_retry(
                con_claim,
                lambda c: claim_due_events(
                    c, self.owner, limit=limit, lease_seconds=lease_seconds, now=ts
                ),
            )
        finally:
            con_claim.close()

        if not claimed:
            return {"claimed": 0, "dispatched": 0, "retried": 0, "failed": 0}

        dispatched = 0
        retried = 0
        failed = 0
        for record in claimed:
            err: BaseException | None = None
            try:
                self.dispatch_record(record)
            except Exception as exc:
                err = exc
                log.warning(
                    "Outbox dispatch failed for %s (%s): %s",
                    record.event_id,
                    record.event_type,
                    exc,
                )

            ack_ts = time.time() if now is None else float(now)
            con_ack = db.open_connection(self.settings)
            try:
                if err is None:
                    db.tx_retry(
                        con_ack, lambda c: mark_dispatched(c, record.event_id, now=ack_ts)
                    )
                    dispatched += 1
                else:
                    outcome = db.tx_retry(
                        con_ack,
                        lambda c: mark_retry_or_failed(
                            c,
                            record.event_id,
                            err,
                            attempts=record.attempts,
                            max_attempts=record.max_attempts,
                            now=ack_ts,
                        ),
                    )
                    if outcome == "failed":
                        failed += 1
                    else:
                        retried += 1
            finally:
                con_ack.close()

        return {
            "claimed": len(claimed),
            "dispatched": dispatched,
            "retried": retried,
            "failed": failed,
        }
