"""Deterministic Clock abstraction for domain/application services and tests."""
from __future__ import annotations

import time
from typing import Protocol


class Clock(Protocol):
    """Port providing UNIX epoch timestamps in seconds."""

    def now(self) -> float: ...


class SystemClock:
    """Production wall-clock provider."""

    def now(self) -> float:
        return time.time()


class FrozenClock:
    """Deterministic controllable clock for unit and application tests."""

    def __init__(self, initial: float = 1_700_000_000.0) -> None:
        self._now = float(initial)

    def now(self) -> float:
        return self._now

    def advance(self, seconds: float) -> float:
        self._now += float(seconds)
        return self._now

    def set(self, timestamp: float) -> float:
        self._now = float(timestamp)
        return self._now
