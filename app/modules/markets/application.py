"""Application handlers for market transitions, due lifecycle ticks, and settlement."""
from __future__ import annotations

from typing import Any

from ...platform.clock import Clock, SystemClock
from ...platform.errors import StateTransitionError
from ..clearing.application import SettleMarketPositionsHandler
from .ports import MarketRepositoryPort


class TransitionMarketCommand:
    def __init__(self, repo: MarketRepositoryPort, clock: Clock | None = None) -> None:
        self.repo = repo
        self.clock = clock or SystemClock()

    def execute_in_uow(
        self,
        uow: Any,
        *,
        market_id: int,
        expected: str,
        new_status: str,
        action: str,
        actor_id: int | None = None,
        details: dict[str, Any] | None = None,
    ) -> None:
        entity = self.repo.get_market_entity(uow, market_id)
        if not entity or entity.status != expected:
            current = entity.status if entity else "missing"
            raise StateTransitionError(f"Cannot transition market from {current} to {new_status}")
        now = self.clock.now()
        next_entity = entity.transition_to(new_status, expected=expected, now=now)
        self.repo.save_transition(
            uow,
            market_id=market_id,
            from_status=expected,
            to_status=next_entity.status,
            action=action,
            actor_id=actor_id,
            details=details,
            now=now,
        )


class SettleMarketCommand:
    def __init__(
        self,
        market_repo: MarketRepositoryPort,
        clearing_settlement: SettleMarketPositionsHandler,
        clock: Clock | None = None,
    ) -> None:
        self.market_repo = market_repo
        self.clearing_settlement = clearing_settlement
        self.clock = clock or SystemClock()

    def execute_in_uow(
        self,
        uow: Any,
        *,
        market_id: int,
        outcome: str,
        determination_id: int,
        evidence: str,
        void_scope: str = "market",
    ) -> bool:
        market = self.market_repo.get_market_entity(uow, market_id)
        if not market:
            return False
        if market.status == "disputed":
            raise StateTransitionError("Cannot settle market while in disputed status")
        if market.status != "determined":
            return False
        if self.market_repo.count_open_disputes(uow, determination_id) > 0:
            raise StateTransitionError("Cannot settle market while open disputes exist")

        siblings = self.market_repo.list_exclusive_siblings_for_settlement(
            uow,
            market_id=market_id,
            event_id=market.event_id,
            outcome=outcome,
            void_scope=void_scope,
        )
        now = self.clock.now()
        settled_entity = market.settle(outcome)
        self.clearing_settlement.execute_in_uow(
            uow, market_id=market_id, outcome=outcome, evidence=evidence
        )
        self.market_repo.append_audit(
            uow,
            market_id=market_id,
            action="settled",
            from_status=market.status,
            to_status=settled_entity.status,
            actor_id=None,
            details={"determination_id": determination_id, "outcome": outcome},
            now=now,
        )
        for sibling in siblings:
            sib_id = int(sibling["id"])
            self.market_repo.cancel_market_orders(uow, sib_id)
            sib_outcome = "void" if outcome == "void" else "no"
            sib_after = "voided" if outcome == "void" else "settled"
            sib_action = "exclusive-event-void" if outcome == "void" else "exclusive-event-settlement"
            self.clearing_settlement.execute_in_uow(
                uow, market_id=sib_id, outcome=sib_outcome, evidence=evidence
            )
            self.market_repo.append_audit(
                uow,
                market_id=sib_id,
                action=sib_action,
                from_status=str(sibling["status"]),
                to_status=sib_after,
                actor_id=None,
                details={"determination_id": determination_id, "outcome": sib_outcome},
                now=now,
            )
        self.market_repo.mark_determination_settled(uow, determination_id)
        return True


class ProcessDueLifecycleCommand:
    def __init__(
        self,
        market_repo: MarketRepositoryPort,
        transition_cmd: TransitionMarketCommand,
        settle_cmd: SettleMarketCommand,
        clock: Clock | None = None,
    ) -> None:
        self.market_repo = market_repo
        self.transition_cmd = transition_cmd
        self.settle_cmd = settle_cmd
        self.clock = clock or SystemClock()

    def _close_market(self, uow: Any, market: dict[str, Any], action: str, now: float) -> None:
        status = str(market["status"])
        if status not in ("open", "paused", "scheduled", "draft"):
            return
        mid = int(market["id"])
        self.market_repo.cancel_market_orders(uow, mid)
        self.transition_cmd.execute_in_uow(
            uow,
            market_id=mid,
            expected=status,
            new_status="closed",
            action=action,
            details={"closed_at": now},
        )

    def execute_in_uow(self, uow: Any, *, now: float | None = None) -> None:
        ts = self.clock.now() if now is None else float(now)
        for row in self.market_repo.list_scheduled_due(uow, ts):
            fresh = self.market_repo.get_market_row(uow, int(row["id"]))
            if not fresh:
                continue
            if float(fresh["closes_at"]) <= ts:
                self._close_market(uow, fresh, "scheduled-market-expired", ts)
            else:
                self.transition_cmd.execute_in_uow(
                    uow,
                    market_id=int(fresh["id"]),
                    expected="scheduled",
                    new_status="open",
                    action="scheduled-market-opened",
                    details={"opened_at": ts},
                )

        for market in self.market_repo.list_closing_due(uow, ts):
            if self.market_repo.is_market_game_halted(uow, int(market["id"])):
                continue
            self._close_market(uow, market, "market-close-time-reached", ts)

        for market in self.market_repo.list_void_due(uow, ts):
            mid = int(market["id"])
            self.market_repo.mark_void_due(uow, mid)
            self.market_repo.append_audit(
                uow,
                market_id=mid,
                action="latest-determination-date-missed",
                from_status=str(market["status"]),
                to_status=str(market["status"]),
                actor_id=None,
                details={"flagged_at": ts},
                now=ts,
            )

        for det in self.market_repo.list_due_determinations(uow, ts):
            det_id = int(det["id"])
            mid = int(det["market_id"])
            open_count = self.market_repo.count_open_disputes(uow, det_id)
            if det["market_status"] == "disputed" or open_count > 0:
                if not self.market_repo.has_dispute_freeze_audit(uow, mid, det_id):
                    self.market_repo.append_audit(
                        uow,
                        market_id=mid,
                        action="dispute-settlement-frozen",
                        from_status=str(det["market_status"]),
                        to_status=str(det["market_status"]),
                        actor_id=None,
                        details={
                            "determination_id": det_id,
                            "frozen_at": ts,
                            "open_disputes": open_count,
                        },
                        now=ts,
                    )
                continue
            if det["determination_status"] != "approved":
                continue
            evidence = (
                f"Observed: {det['observed_value']}\n"
                f"Source: {det['source_url']}\n"
                f"Evidence copy: {det['evidence_copy']}"
            )
            if det["evidence_sha256"]:
                evidence += f"\nSHA-256: {det['evidence_sha256']}"
            self.settle_cmd.execute_in_uow(
                uow,
                market_id=mid,
                outcome=str(det["outcome"]),
                determination_id=det_id,
                evidence=evidence,
                void_scope=(det.get("void_scope") or "market"),
            )
