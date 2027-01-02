"""Stage 5 tests — Service boundaries, versioned event envelopes, and profile-scoped workers."""
from __future__ import annotations

import json
import unittest

from app import worker_main
from app.platform.db import schema_parity
from app.platform.outbox import (
    EVENT_ENVELOPE_SCHEMA_VERSION,
    EventEnvelope,
    OutboxRecord,
    missing_event_producers,
)
from app.platform.service_boundaries import (
    CONTEXT_BOUNDARIES,
    PROFILE_WORKER_STEPS,
    context_for_table,
    is_co_transactional,
    list_extractable_contexts,
    steps_for_profile,
    validate_service_profile,
    validate_table_ownership,
)


class Stage5ExtractionReadinessTests(unittest.TestCase):
    def test_acid_core_is_locked_together_and_extractables_ordered(self) -> None:
        self.assertTrue(is_co_transactional("trading", "clearing"))
        self.assertFalse(CONTEXT_BOUNDARIES["trading"].extractable)
        self.assertFalse(CONTEXT_BOUNDARIES["clearing"].extractable)

        extractable = list_extractable_contexts()
        self.assertEqual([c.name for c in extractable], ["discovery", "ingestion", "social"])
        self.assertEqual(context_for_table("orders"), "trading")
        self.assertEqual(context_for_table("ledger"), "clearing")
        self.assertEqual(context_for_table("story_clusters"), "discovery")
        self.assertEqual(context_for_table("observations"), "ingestion")
        self.assertEqual(context_for_table("push_outbox"), "social")
        self.assertEqual(context_for_table("outbox_events"), "platform")

    def test_all_schema_tables_have_single_valid_owner(self) -> None:
        sqlite_schema = schema_parity.inspect_sqlite_schema()
        ownership = validate_table_ownership(sqlite_schema["tables"].keys())
        self.assertEqual(ownership["overlaps"], [])
        self.assertEqual(ownership["unowned"], [])
        self.assertEqual(ownership["phantoms"], [])

    def test_event_envelope_round_trip_and_version_validation(self) -> None:
        self.assertEqual(missing_event_producers(), [])
        record = OutboxRecord(
            id=1,
            event_id="OrderFilled:42:abc",
            event_type="OrderFilled",
            aggregate_type="trade",
            aggregate_id="42",
            payload={"trade_id": 42, "qty": 10, "price": 55},
            status="processing",
            attempts=1,
            max_attempts=5,
            created_at=1700000000.0,
        )
        env = EventEnvelope.from_outbox_record(record, correlation_id="req-123")
        self.assertEqual(env.schema_version, EVENT_ENVELOPE_SCHEMA_VERSION)
        self.assertEqual(env.producer_context, "trading")

        wire = env.to_json()
        decoded = EventEnvelope.from_json(wire)
        self.assertEqual(decoded, env)

        bad_version = json.loads(wire)
        bad_version["schema_version"] = 99
        with self.assertRaises(ValueError):
            EventEnvelope.from_dict(bad_version)

        created = EventEnvelope.create("ObservationRecorded", "observation", 7, {"value": "1.2%"})
        self.assertEqual(created.producer_context, "ingestion")

    def test_worker_profiles_and_worker_main_plan(self) -> None:
        self.assertEqual(validate_service_profile("Discovery"), "discovery")
        self.assertEqual(steps_for_profile("discovery"), ("ai_pipeline",))
        self.assertEqual(steps_for_profile("ingestion"), ("connectors", "sources"))
        self.assertEqual(steps_for_profile("social"), ("push", "outbox"))
        self.assertEqual(steps_for_profile("core"), ("lifecycle", "outbox", "backup"))
        self.assertEqual(set(steps_for_profile("all")), set(PROFILE_WORKER_STEPS["all"]))

        with self.assertRaises(ValueError):
            validate_service_profile("unknown_service")

        plan = worker_main.build_profile_plan("ingestion")
        self.assertEqual(plan, {"profile": "ingestion", "steps": ["connectors", "sources"]})
        rc = worker_main.main(["--profile", "discovery", "--describe"])
        self.assertEqual(rc, 0)


if __name__ == "__main__":
    unittest.main()
