"""SQL and InMemory repositories for clearing, market settlement, and payment ledger entries."""
from __future__ import annotations

from typing import Any

from ... import db_core as db
from ... import push
from ...platform.db import dialect
from ...platform.outbox import store as outbox_store


class SqlClearingRepository:
    def cancel_market_open_orders(self, uow: Any, market_id: int) -> None:
        uow.con.execute(
            "UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
            (market_id,),
        )

    def list_market_positions(self, uow: Any, market_id: int) -> list[dict[str, Any]]:
        rows = uow.con.execute("SELECT * FROM positions WHERE market_id=?", (market_id,)).fetchall()
        return [dict(r) for r in rows]

    def post_settlement(
        self,
        uow: Any,
        *,
        market_id: int,
        user_id: int,
        due_amount: int,
        outcome: str,
        event_type: str,
        now: float,
    ) -> None:
        con = uow.con
        push.enqueue(con, user_id, event_type, market_id, now)
        outbox_event = "MarketVoided" if outcome == "void" else "MarketSettled"
        outbox_store.enqueue_event(
            con,
            outbox_event,
            "market_user_settlement",
            f"{market_id}:{user_id}",
            {
                "market_id": market_id,
                "user_id": user_id,
                "outcome": outcome,
                "due_amount": due_amount,
            },
            dedupe_key=f"{outbox_event}:{market_id}:{user_id}",
            now=now,
        )
        db.post(con, -due_amount, "settlement", account="collateral", ref=f"market:{market_id}")
        db.post(con, due_amount, "settlement", user_id=user_id, ref=f"market:{market_id}")

    def finalize_market_settlement(
        self,
        uow: Any,
        *,
        market_id: int,
        status: str,
        outcome: str,
        evidence: str,
        now: float,
    ) -> None:
        con = uow.con
        con.execute("DELETE FROM positions WHERE market_id=?", (market_id,))
        con.execute(
            "UPDATE markets SET status=?, outcome=?, evidence=? WHERE id=?",
            (status, outcome, evidence, market_id),
        )
        outbox_event = "MarketVoided" if outcome == "void" else "MarketSettled"
        outbox_store.enqueue_event(
            con,
            outbox_event,
            "market",
            market_id,
            {"market_id": market_id, "status": status, "outcome": outcome},
            dedupe_key=f"{outbox_event}:market:{market_id}",
            now=now,
        )

    def get_pending_payment(self, uow: Any, payment_id: int) -> dict[str, Any] | None:
        row = dialect.lock_row_for_update(
            uow.con, "payments", "id=? AND status='pending'", (payment_id,)
        )
        return dict(row) if row else None

    def mark_payment_status(self, uow: Any, payment_id: int, status: str) -> None:
        uow.con.execute("UPDATE payments SET status=? WHERE id=?", (status, payment_id))

    def post_payment_settlement(
        self, uow: Any, *, user_id: int, amount: int, kind: str, ref: str
    ) -> None:
        con = uow.con
        db.post(con, amount, kind, user_id=user_id, ref=ref)
        db.post(con, -amount, kind, account="external", ref=ref)


class InMemoryClearingRepository:
    """Zero-DB repository keeping double-entry ledger invariant sum == 0 in unit tests."""

    def __init__(self) -> None:
        self.markets: dict[int, dict[str, Any]] = {}
        self.positions: list[dict[str, Any]] = []
        self.ledger: list[dict[str, Any]] = []
        self.payments: dict[int, dict[str, Any]] = {}

    def cancel_market_open_orders(self, uow: Any, market_id: int) -> None:
        return None

    def list_market_positions(self, uow: Any, market_id: int) -> list[dict[str, Any]]:
        return [dict(p) for p in self.positions if p["market_id"] == market_id]

    def post_settlement(
        self,
        uow: Any,
        *,
        market_id: int,
        user_id: int,
        due_amount: int,
        outcome: str,
        event_type: str,
        now: float,
    ) -> None:
        self.ledger.append({"account": "collateral", "user_id": None, "amount": -due_amount, "kind": "settlement", "ref": f"market:{market_id}"})
        self.ledger.append({"account": "user", "user_id": user_id, "amount": due_amount, "kind": "settlement", "ref": f"market:{market_id}"})
        outbox_event = "MarketVoided" if outcome == "void" else "MarketSettled"
        if hasattr(uow, "enqueue_outbox"):
            uow.enqueue_outbox(
                outbox_event,
                "market_user_settlement",
                f"{market_id}:{user_id}",
                {"market_id": market_id, "user_id": user_id, "outcome": outcome, "due_amount": due_amount},
            )

    def finalize_market_settlement(
        self,
        uow: Any,
        *,
        market_id: int,
        status: str,
        outcome: str,
        evidence: str,
        now: float,
    ) -> None:
        self.positions = [p for p in self.positions if p["market_id"] != market_id]
        if market_id in self.markets:
            self.markets[market_id].update({"status": status, "outcome": outcome, "evidence": evidence})
        outbox_event = "MarketVoided" if outcome == "void" else "MarketSettled"
        if hasattr(uow, "enqueue_outbox"):
            uow.enqueue_outbox(
                outbox_event,
                "market",
                str(market_id),
                {"market_id": market_id, "status": status, "outcome": outcome},
            )

    def get_pending_payment(self, uow: Any, payment_id: int) -> dict[str, Any] | None:
        p = self.payments.get(payment_id)
        if not p or p["status"] != "pending":
            return None
        return dict(p)

    def mark_payment_status(self, uow: Any, payment_id: int, status: str) -> None:
        if payment_id in self.payments:
            self.payments[payment_id]["status"] = status

    def post_payment_settlement(
        self, uow: Any, *, user_id: int, amount: int, kind: str, ref: str
    ) -> None:
        self.ledger.append({"account": "user", "user_id": user_id, "amount": amount, "kind": kind, "ref": ref})
        self.ledger.append({"account": "external", "user_id": None, "amount": -amount, "kind": kind, "ref": ref})
