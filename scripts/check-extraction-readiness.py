#!/usr/bin/env python3
"""Verify Stage 5 service extraction readiness invariants against the live codebase & schema."""
from __future__ import annotations

import ast
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.platform.db import schema_parity
from app.platform.outbox import (
    EVENT_CONSUMERS,
    EVENT_PRODUCERS,
    missing_event_producers,
)
from app.platform.service_boundaries import (
    ACID_CORE_CONTEXTS,
    CONTEXT_BOUNDARIES,
    PROFILE_WORKER_STEPS,
    is_co_transactional,
    list_extractable_contexts,
    validate_table_ownership,
)


def _imports_in_file(path: Path) -> set[str]:
    tree = ast.parse(path.read_text(encoding="utf-8"), filename=str(path))
    found: set[str] = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            for alias in node.names:
                found.add(alias.name)
        elif isinstance(node, ast.ImportFrom):
            mod = node.module or ""
            found.add(mod)
    return found


def main() -> int:
    errors: list[str] = []

    # 1. ACID core lock: trading + clearing must stay co-transactional and non-extractable
    for core_ctx in ACID_CORE_CONTEXTS:
        ctx = CONTEXT_BOUNDARIES.get(core_ctx)
        if ctx is None:
            errors.append(f"Missing ACID core context {core_ctx!r}")
        elif ctx.extractable:
            errors.append(f"ACID core context {core_ctx!r} must NOT be marked extractable")
    if not is_co_transactional("trading", "clearing"):
        errors.append("trading and clearing must remain marked co-transactional")

    # 2. Extractable candidates must appear in expected order with non-empty triggers & tables
    extractable = list_extractable_contexts()
    if [c.name for c in extractable] != ["discovery", "ingestion", "social"]:
        errors.append(
            f"Unexpected extractable context order: {[c.name for c in extractable]}"
        )
    for ctx in extractable:
        if not ctx.extraction_trigger.strip():
            errors.append(f"Extractable context {ctx.name!r} is missing an extraction trigger")
        if not ctx.owned_tables:
            errors.append(f"Extractable context {ctx.name!r} owns zero tables")
        if not ctx.worker_profile or ctx.worker_profile not in PROFILE_WORKER_STEPS:
            errors.append(f"Extractable context {ctx.name!r} has invalid worker_profile={ctx.worker_profile!r}")

    # 3. Every live schema table must have exactly one owner (zero overlaps, unowned, or phantoms)
    sqlite_schema = schema_parity.inspect_sqlite_schema()
    ownership = validate_table_ownership(sqlite_schema["tables"].keys())
    if ownership["overlaps"]:
        errors.append(f"Overlapping table ownership: {ownership['overlaps']}")
    if ownership["unowned"]:
        errors.append(f"Unowned schema tables: {ownership['unowned']}")
    if ownership["phantoms"]:
        errors.append(f"Phantom tables in service_boundaries: {ownership['phantoms']}")

    # 4. Every outbox event must declare a valid producer context and consumers must exist
    missing_producers = missing_event_producers()
    if missing_producers:
        errors.append(f"Outbox event types missing producer mapping: {missing_producers}")
    for event_type, producer in EVENT_PRODUCERS.items():
        if producer not in CONTEXT_BOUNDARIES:
            errors.append(f"Event {event_type!r} references unknown producer {producer!r}")
    for event_type, consumers in EVENT_CONSUMERS.items():
        for consumer in consumers:
            if consumer not in CONTEXT_BOUNDARIES:
                errors.append(f"Event {event_type!r} references unknown consumer {consumer!r}")

    # 5. Standalone worker_main.py must not import app.main
    worker_main = ROOT / "app" / "worker_main.py"
    if not worker_main.exists():
        errors.append("Missing app/worker_main.py")
    else:
        wm_imports = _imports_in_file(worker_main)
        if any(imp == "app.main" or imp == "main" or imp.startswith("app.main.") for imp in wm_imports):
            errors.append(f"app/worker_main.py must not import app.main: {sorted(wm_imports)}")

    # 6. Profile union must cover all 'all' steps
    all_steps = set(PROFILE_WORKER_STEPS["all"])
    union_steps = set()
    for profile, steps in PROFILE_WORKER_STEPS.items():
        if profile != "all":
            union_steps.update(steps)
    if union_steps != all_steps:
        errors.append(f"Worker profile union mismatch: missing={sorted(all_steps - union_steps)} extra={sorted(union_steps - all_steps)}")

    print(
        f"Extraction readiness check ({len(CONTEXT_BOUNDARIES)} contexts, "
        f"{len(sqlite_schema['tables'])} schema tables, "
        f"{len(extractable)} extractable candidates):"
    )
    print(f"  ACID core locked   : {sorted(ACID_CORE_CONTEXTS)}")
    print(f"  Extraction order   : {[c.name for c in extractable]}")
    print(f"  Table overlaps     : {ownership['overlaps']}")
    print(f"  Unowned tables     : {ownership['unowned']}")
    print(f"  Phantom tables     : {ownership['phantoms']}")
    print(f"  Missing producers  : {missing_producers}")
    print(f"  Errors             : {len(errors)}")
    if errors:
        for err in errors:
            print(f"  [ERROR] {err}")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
