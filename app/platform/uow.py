"""Explicit UnitOfWork boundary for SQLite/PostgreSQL and in-memory application tests."""
from __future__ import annotations

from typing import Any, Callable, Protocol, TypeVar

from .. import db_core as db
from ..config import Settings

T = TypeVar("T")


class UnitOfWork(Protocol):
    """Atomic transactional boundary enclosing domain & clearing mutations."""

    con: Any
    committed: bool

    def __enter__(self) -> "UnitOfWork": ...
    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> bool | None: ...
    def commit(self) -> None: ...
    def rollback(self) -> None: ...


class ConnectionUnitOfWork:
    """UnitOfWork over an existing SQLite/PostgreSQL connection using `db_core.tx`."""

    def __init__(self, con: Any) -> None:
        self.con = con
        self._cm: Any = None
        self.committed = False

    def __enter__(self) -> "ConnectionUnitOfWork":
        self.committed = False
        self._cm = db.tx(self.con)
        self._cm.__enter__()
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> bool | None:
        cm = self._cm
        self._cm = None
        if cm is None:
            return None
        res = cm.__exit__(exc_type, exc, tb)
        if exc_type is None:
            self.committed = True
        return res

    def commit(self) -> None:
        if self._cm is not None:
            cm = self._cm
            self._cm = None
            cm.__exit__(None, None, None)
            self.committed = True

    def rollback(self) -> None:
        if self._cm is not None:
            cm = self._cm
            self._cm = None
            cm.__exit__(RuntimeError, RuntimeError("Explicit rollback"), None)


class SettingsUnitOfWork:
    """Opens a short-lived dialect-aware connection and wraps one atomic transaction."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.con: Any = None
        self._inner: ConnectionUnitOfWork | None = None
        self.committed = False

    def __enter__(self) -> "SettingsUnitOfWork":
        self.committed = False
        self.con = db.open_connection(self.settings)
        try:
            self._inner = ConnectionUnitOfWork(self.con)
            self._inner.__enter__()
            return self
        except BaseException:
            self.con.close()
            self.con = None
            raise

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> bool | None:
        try:
            if self._inner is not None:
                res = self._inner.__exit__(exc_type, exc, tb)
                self.committed = self._inner.committed
                return res
            return None
        finally:
            self._inner = None
            if self.con is not None:
                self.con.close()
                self.con = None

    def commit(self) -> None:
        if self._inner is not None:
            self._inner.commit()
            self.committed = self._inner.committed

    def rollback(self) -> None:
        if self._inner is not None:
            self._inner.rollback()


def run_uow_retry(
    settings_or_con: Settings | Any,
    fn: Callable[[Any], T],
    *,
    max_attempts: int = 4,
) -> T:
    """Run an atomic UoW callback, retrying briefly on SQLite writer contention."""
    if isinstance(settings_or_con, Settings):
        con = db.open_connection(settings_or_con)
        try:
            return db.tx_retry(con, fn, max_attempts=max_attempts)
        finally:
            con.close()
    return db.tx_retry(settings_or_con, fn, max_attempts=max_attempts)


class InMemoryUnitOfWork:
    """Zero-DB UnitOfWork for fast application use-case unit tests."""

    def __init__(self) -> None:
        self.con: Any = None
        self.in_tx: bool = False
        self.committed: bool = False
        self.rolled_back: bool = False
        self.outbox: list[dict[str, Any]] = []
        self._pending_outbox: list[dict[str, Any]] = []

    def enqueue_outbox(
        self,
        event_type: str,
        aggregate_type: str,
        aggregate_id: str,
        payload: dict[str, Any],
    ) -> None:
        self._pending_outbox.append(
            {
                "event_type": event_type,
                "aggregate_type": aggregate_type,
                "aggregate_id": str(aggregate_id),
                "payload": dict(payload),
            }
        )

    def __enter__(self) -> "InMemoryUnitOfWork":
        self.in_tx = True
        self.committed = False
        self.rolled_back = False
        self._pending_outbox.clear()
        return self

    def __exit__(self, exc_type: Any, exc: Any, tb: Any) -> bool | None:
        if exc_type is None and not self.rolled_back:
            self.commit()
        else:
            self.rollback()
        self.in_tx = False
        return None

    def commit(self) -> None:
        if not self.committed and not self.rolled_back:
            self.outbox.extend(self._pending_outbox)
            self._pending_outbox.clear()
            self.committed = True
            self.in_tx = False

    def rollback(self) -> None:
        self._pending_outbox.clear()
        self.rolled_back = True
        self.committed = False
        self.in_tx = False
