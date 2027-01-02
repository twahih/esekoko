"""Shared deposit/withdrawal orchestration and provider reconciliation helpers."""
from __future__ import annotations

import logging
import time
import uuid
from typing import Any

from fastapi import HTTPException

from . import db_core as db, engine, payments
from .config import Settings
from .market_views import may_play
from .modules.clearing.application import ReconcilePaymentHandler
from .modules.clearing.domain import validate_deposit_limit, validate_withdrawal_available
from .modules.clearing.infrastructure import SqlClearingRepository
from .platform.db import dialect
from .platform.errors import DomainError
from .schemas import Amount

log = logging.getLogger("isoko")

_CLEARING_REPO = SqlClearingRepository()
_RECONCILE_PAYMENT = ReconcilePaymentHandler(_CLEARING_REPO)


class _BorrowedTxUoW:
    """Thin UnitOfWork wrapper when payment_flows owns the `db.tx(con)` block."""

    def __init__(self, con: Any) -> None:
        self.con = con


def settle_payment(con: Any, payment_id: int, status: str) -> None:
    """Apply a final provider status exactly once via the clearing module."""
    if status == "pending":
        return
    with db.tx(con):
        _RECONCILE_PAYMENT.execute_in_uow(
            _BorrowedTxUoW(con), payment_id=payment_id, status=status
        )


def check_payment(con: Any, pay: Any, p: Any) -> str:
    db.assert_not_in_transaction(con, "payment_flows.check_payment")
    try:
        p_rail = p["rail"] if "rail" in p.keys() else None
        settle_payment(con, p["id"], pay.status(p["direction"], p["reference"], rail=p_rail))
    except Exception:
        log.exception("status check failed for payment %s", p["id"])
    return con.execute("SELECT status FROM payments WHERE id=?", (p["id"],)).fetchone()[0]


def begin_payment(
    con: Any,
    user: Any,
    direction: str,
    amount: int,
    *,
    settings: Settings,
    pay: Any,
    rail: str = "momo",
    account_hint: str = "",
) -> dict[str, Any]:
    reference = str(uuid.uuid4())
    with db.tx(con):
        fresh = dialect.lock_row_for_update(con, "users", "id=?", (user["id"],))
        if direction == "deposit":
            may_play(fresh, con, settings=settings)
            used = con.execute(
                "SELECT COALESCE(SUM(amount),0) FROM payments WHERE user_id=? AND direction='deposit' "
                "AND status<>'failed' AND created>?",
                (user["id"], time.time() - 86400),
            ).fetchone()[0]
            try:
                validate_deposit_limit(
                    used_24h=int(used),
                    amount=int(amount),
                    daily_limit=int(fresh["deposit_limit"]),
                )
            except DomainError as exc:
                raise HTTPException(400, str(exc)) from exc
        else:
            if settings.mode == "real" and fresh["kyc_status"] != "verified":
                raise HTTPException(403, "Verify your national ID first")
            reserved_amt = engine.reserved(con, user["id"], settings.fee_per_contract)
            try:
                validate_withdrawal_available(
                    balance=int(fresh["balance"]),
                    reserved=int(reserved_amt),
                    amount=int(amount),
                )
            except DomainError as exc:
                raise HTTPException(400, str(exc)) from exc
            # Hold the money before calling the provider.
            db.post(con, -amount, "withdrawal", user_id=user["id"], ref=reference)
            db.post(con, amount, "withdrawal", account="external", ref=reference)
        pay_cols = dialect.table_columns(con, "payments")
        if "rail" in pay_cols and "account_hint" in pay_cols:
            pid = dialect.insert_returning_id(
                con,
                "payments",
                ("user_id", "direction", "amount", "reference", "rail", "account_hint", "created"),
                (user["id"], direction, amount, reference, rail, account_hint, time.time()),
            )
        else:
            pid = dialect.insert_returning_id(
                con,
                "payments",
                ("user_id", "direction", "amount", "reference", "created"),
                (user["id"], direction, amount, reference, time.time()),
            )
    db.assert_not_in_transaction(con, "payment_flows.begin_payment")
    try:
        pay.start(
            direction,
            reference,
            amount,
            user["phone"],
            rail=rail,
            account_hint=account_hint,
        )
    except Exception:
        # The provider may still have received it, so stay pending; reconciliation decides.
        log.exception("could not confirm start of payment %s", pid)
        return {"id": pid, "status": "pending", "rail": rail}
    p = con.execute("SELECT * FROM payments WHERE id=?", (pid,)).fetchone()
    return {"id": pid, "status": check_payment(con, pay, p), "rail": rail}


def validate_supported_rail(body: Amount) -> str:
    rail = (body.rail or body.method or "momo").strip().lower()
    if rail not in payments.SUPPORTED_RAILS:
        raise HTTPException(400, f"Unsupported payment method '{rail}'")
    return rail
