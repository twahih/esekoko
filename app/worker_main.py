"""Standalone & profile-scoped worker entrypoint (`app/worker_main.py`).

Decoupled from `app.main` so future extracted contexts (`discovery`, `ingestion`,
`social`, `core`) can run independently using the same `AppContainer` and
`WorkerRuntime` bootstrap without duplicating wiring logic.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
from typing import Any

from .platform.service_boundaries import (
    VALID_WORKER_PROFILES,
    steps_for_profile,
    validate_service_profile,
)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    default_profile = os.environ.get("ESEKOKO_SERVICE_PROFILE", "all")
    parser = argparse.ArgumentParser(description="Run Esekoko worker runtime")
    parser.add_argument(
        "--profile",
        default=default_profile,
        choices=VALID_WORKER_PROFILES,
        help="Bounded-context worker profile to execute (default: all)",
    )
    parser.add_argument(
        "--once",
        action="store_true",
        help="Run a single tick of the selected profile and exit",
    )
    parser.add_argument(
        "--interval",
        type=float,
        default=1.0,
        help="Polling interval in seconds",
    )
    parser.add_argument(
        "--describe",
        action="store_true",
        help="Print the resolved profile plan as JSON and exit without touching the DB",
    )
    return parser.parse_args(argv)


def build_profile_plan(profile: str) -> dict[str, Any]:
    normalized = validate_service_profile(profile)
    return {
        "profile": normalized,
        "steps": list(steps_for_profile(normalized)),
    }


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    plan = build_profile_plan(args.profile)
    if args.describe:
        print(json.dumps(plan, sort_keys=True))
        return 0

    from . import db
    from .config import Settings
    from .container import AppContainer
    from .worker import WorkerRuntime
    from .worker_callbacks import build_worker_callbacks

    settings = Settings()
    settings.validate()
    db.init_for_settings(settings)
    container = AppContainer(settings)
    sync_nba_games_fn, process_data_sources_fn = build_worker_callbacks(settings)
    runtime = WorkerRuntime(
        settings,
        mode="standalone",
        profile=plan["profile"],
        sync_nba_games_fn=sync_nba_games_fn,
        process_data_sources_fn=process_data_sources_fn,
        outbox_relay=container.outbox_relay,
    )
    if args.once:
        runtime.run_once_sync()
        return 0
    try:
        asyncio.run(runtime.run_forever(poll_seconds=args.interval))
    except KeyboardInterrupt:
        return 0
    return 0


if __name__ == "__main__":
    sys.exit(main())
