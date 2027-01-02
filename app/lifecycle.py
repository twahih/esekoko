"""Market lifecycle facade delegating state transitions & settlement to `app.modules.markets`."""
from __future__ import annotations

import time
from typing import Any

from .modules.clearing.application import SettleMarketPositionsHandler
from .modules.clearing.infrastructure import SqlClearingRepository
from .modules.markets.application import (
    ProcessDueLifecycleCommand,
    SettleMarketCommand,
    TransitionMarketCommand,
)
from .modules.markets.domain import FINAL_STATES  # noqa: F401 - re-exported constant
from .modules.markets.infrastructure import SqlMarketRepository

_MARKET_REPO = SqlMarketRepository()
_CLEARING_REPO = SqlClearingRepository()
_CLEARING_SETTLE = SettleMarketPositionsHandler(_CLEARING_REPO)
_TRANSITION_CMD = TransitionMarketCommand(_MARKET_REPO)
_SETTLE_CMD = SettleMarketCommand(_MARKET_REPO, _CLEARING_SETTLE)
_PROCESS_DUE_CMD = ProcessDueLifecycleCommand(_MARKET_REPO, _TRANSITION_CMD, _SETTLE_CMD)


class _BorrowedUoW:
    def __init__(self, con: Any) -> None:
        self.con = con
        self.committed = False


def audit(
    con: Any,
    market_id: int,
    action: str,
    from_status: str,
    to_status: str,
    actor_id: int | None = None,
    details: dict[str, Any] | None = None,
) -> None:
    _MARKET_REPO.append_audit(
        _BorrowedUoW(con),
        market_id=market_id,
        action=action,
        from_status=from_status,
        to_status=to_status,
        actor_id=actor_id,
        details=details,
        now=time.time(),
    )


def transition(
    con: Any,
    market_id: int,
    expected: str,
    new_status: str,
    action: str,
    actor_id: int | None = None,
    details: dict[str, Any] | None = None,
) -> None:
    _TRANSITION_CMD.execute_in_uow(
        _BorrowedUoW(con),
        market_id=market_id,
        expected=expected,
        new_status=new_status,
        action=action,
        actor_id=actor_id,
        details=details,
    )


def _close(con: Any, market: Any, action: str, now: float) -> None:
    _PROCESS_DUE_CMD._close_market(_BorrowedUoW(con), dict(market), action, now)


def settle(
    con: Any,
    market_id: int,
    outcome: str,
    determination_id: int,
    evidence: str,
    void_scope: str = "market",
) -> bool:
    return _SETTLE_CMD.execute_in_uow(
        _BorrowedUoW(con),
        market_id=market_id,
        outcome=outcome,
        determination_id=determination_id,
        evidence=evidence,
        void_scope=void_scope,
    )


def process_due(con: Any, dispute_window_seconds: int, now: float | None = None) -> None:
    _PROCESS_DUE_CMD.execute_in_uow(_BorrowedUoW(con), now=now)
