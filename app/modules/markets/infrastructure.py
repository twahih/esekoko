"""SQL and InMemory repository adapters for market lifecycle and audit persistence."""
from __future__ import annotations

import json
from typing import Any

from ..trading.domain.matcher import nba_game_is_halted
from .domain import MarketEntity, StateTransitionError


class SqlMarketRepository:
    def get_market_row(self, uow: Any, market_id: int) -> dict[str, Any] | None:
        row = uow.con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
        return dict(row) if row else None

    def get_market_entity(self, uow: Any, market_id: int) -> MarketEntity | None:
        row = self.get_market_row(uow, market_id)
        if not row:
            return None
        return MarketEntity(
            id=int(row["id"]),
            status=str(row["status"]),
            closes_at=float(row["closes_at"]),
            open_at=float(row["open_at"]) if row.get("open_at") is not None else None,
            event_id=int(row["event_id"]) if row.get("event_id") is not None else None,
            outcome=row.get("outcome"),
            void_due=bool(row.get("void_due")),
            latest_determination_at=(
                float(row["latest_determination_at"])
                if row.get("latest_determination_at") is not None
                else None
            ),
        )

    def append_audit(
        self,
        uow: Any,
        *,
        market_id: int,
        action: str,
        from_status: str,
        to_status: str,
        actor_id: int | None,
        details: dict[str, Any] | None,
        now: float,
    ) -> None:
        uow.con.execute(
            "INSERT INTO market_audit "
            "(market_id, actor_id, action, from_status, to_status, details, created) "
            "VALUES (?,?,?,?,?,?,?)",
            (
                market_id,
                actor_id,
                action,
                from_status,
                to_status,
                json.dumps(details or {}, separators=(",", ":"), sort_keys=True),
                now,
            ),
        )

    def save_transition(
        self,
        uow: Any,
        *,
        market_id: int,
        from_status: str,
        to_status: str,
        action: str,
        actor_id: int | None,
        details: dict[str, Any] | None,
        now: float,
    ) -> None:
        if to_status == "open":
            uow.con.execute(
                "UPDATE markets SET status=?, open_at=CASE WHEN open_at IS NULL OR open_at<=0 THEN ? ELSE open_at END WHERE id=?",
                (to_status, now, market_id),
            )
        else:
            uow.con.execute("UPDATE markets SET status=? WHERE id=?", (to_status, market_id))
        self.append_audit(
            uow,
            market_id=market_id,
            action=action,
            from_status=from_status,
            to_status=to_status,
            actor_id=actor_id,
            details=details,
            now=now,
        )

    def cancel_market_orders(self, uow: Any, market_id: int) -> None:
        uow.con.execute(
            "UPDATE orders SET status='cancelled' WHERE market_id=? AND status='open'",
            (market_id,),
        )

    def count_open_disputes(self, uow: Any, determination_id: int) -> int:
        return int(
            uow.con.execute(
                "SELECT COUNT(*) FROM disputes WHERE determination_id=? AND status='open'",
                (determination_id,),
            ).fetchone()[0]
        )

    def list_exclusive_siblings_for_settlement(
        self,
        uow: Any,
        *,
        market_id: int,
        event_id: int | None,
        outcome: str,
        void_scope: str,
    ) -> list[dict[str, Any]]:
        if event_id is None:
            return []
        event = uow.con.execute(
            "SELECT mutually_exclusive FROM events WHERE id=?",
            (event_id,),
        ).fetchone()
        if not event or not event["mutually_exclusive"]:
            return []
        if outcome == "yes":
            settled_yes = uow.con.execute(
                "SELECT 1 FROM markets WHERE event_id=? AND id<>? AND outcome='yes' "
                "AND status IN ('determined','disputed','settled','voided') LIMIT 1",
                (event_id, market_id),
            ).fetchone()
            if settled_yes:
                raise StateTransitionError("A mutually exclusive event already has a Yes result")
            return [
                dict(r)
                for r in uow.con.execute(
                    "SELECT * FROM markets WHERE event_id=? AND id<>? AND status='closed'",
                    (event_id, market_id),
                ).fetchall()
            ]
        if outcome == "void" and void_scope == "event":
            return [
                dict(r)
                for r in uow.con.execute(
                    "SELECT * FROM markets WHERE event_id=? AND id<>? "
                    "AND status NOT IN ('settled','voided')",
                    (event_id, market_id),
                ).fetchall()
            ]
        return []

    def mark_determination_settled(self, uow: Any, determination_id: int) -> None:
        uow.con.execute("UPDATE determinations SET status='settled' WHERE id=?", (determination_id,))

    def list_scheduled_due(self, uow: Any, now: float) -> list[dict[str, Any]]:
        return [
            dict(r)
            for r in uow.con.execute(
                "SELECT * FROM markets WHERE status='scheduled' AND open_at<=?",
                (now,),
            ).fetchall()
        ]

    def list_closing_due(self, uow: Any, now: float) -> list[dict[str, Any]]:
        return [
            dict(r)
            for r in uow.con.execute(
                "SELECT * FROM markets WHERE status IN ('open','paused','scheduled') AND closes_at<=?",
                (now,),
            ).fetchall()
        ]

    def is_market_game_halted(self, uow: Any, market_id: int) -> bool:
        game = uow.con.execute(
            "SELECT g.status,g.status_text FROM market_links ml "
            "JOIN games g ON g.id=ml.entity_id "
            "WHERE ml.market_id=? AND ml.entity_type='game' LIMIT 1",
            (market_id,),
        ).fetchone()
        if game and nba_game_is_halted(game["status"], game["status_text"]):
            return True
        halt = uow.con.execute(
            "SELECT action FROM market_audit WHERE market_id=? "
            "AND action IN ('nba-game-halted','nba-game-reopened') "
            "ORDER BY id DESC LIMIT 1",
            (market_id,),
        ).fetchone()
        return bool(halt and halt["action"] == "nba-game-halted")

    def list_void_due(self, uow: Any, now: float) -> list[dict[str, Any]]:
        return [
            dict(r)
            for r in uow.con.execute(
                "SELECT id, status FROM markets WHERE void_due=0 AND latest_determination_at IS NOT NULL "
                "AND latest_determination_at<=? AND status NOT IN ('settled','voided')",
                (now,),
            ).fetchall()
        ]

    def mark_void_due(self, uow: Any, market_id: int) -> None:
        uow.con.execute("UPDATE markets SET void_due=1 WHERE id=?", (market_id,))

    def list_due_determinations(self, uow: Any, now: float) -> list[dict[str, Any]]:
        return [
            dict(r)
            for r in uow.con.execute(
                "SELECT d.id, d.market_id, d.outcome, d.void_scope, d.source_url, d.observed_value, "
                "d.evidence_copy, d.evidence_sha256, d.status AS determination_status, "
                "m.status AS market_status "
                "FROM determinations d JOIN markets m ON m.id=d.market_id "
                "WHERE d.status IN ('approved','disputed') "
                "AND m.status IN ('determined','disputed') AND d.dispute_until<=?",
                (now,),
            ).fetchall()
        ]

    def has_dispute_freeze_audit(self, uow: Any, market_id: int, determination_id: int) -> bool:
        return bool(
            uow.con.execute(
                "SELECT 1 FROM market_audit WHERE market_id=? AND action='dispute-settlement-frozen' "
                "AND details LIKE ? LIMIT 1",
                (market_id, f'%"determination_id":{determination_id}%'),
            ).fetchone()
        )
