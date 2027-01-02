"""SQL and InMemory repository implementations for the trading bounded context."""
from __future__ import annotations

from typing import Any

from ... import db_core as db
from ... import push
from ...platform.db import dialect
from ...platform.money import PAYOUT
from ...platform.outbox import store as outbox_store
from .domain.matcher import nba_game_window_allows_quote
from .domain.models import (
    BookLevel,
    NettingResult,
    PositionSnapshot,
    RestingOrderSnapshot,
    TradingDomainError,
)


class SqlClearingTxAdapter:
    """Executes netting ledger postings and updates positions atomically inside UnitOfWork."""

    def apply_fill(
        self,
        uow: Any,
        *,
        user_id: int,
        market_id: int,
        side: str,
        price: int,
        qty: int,
        fee: int,
        ref: str,
        netting: NettingResult,
        now: float,
    ) -> None:
        con = uow.con
        pos_cols = db._table_columns(con, "positions")
        if "yes_fee_total" in pos_cols and "no_fee_total" in pos_cols:
            con.execute(
                "INSERT INTO positions (user_id, market_id, yes, no, yes_cost_total, no_cost_total, yes_fee_total, no_fee_total) "
                "VALUES (?,?,?,?,?,?,?,?) "
                "ON CONFLICT(user_id, market_id) DO UPDATE SET "
                "yes=excluded.yes, no=excluded.no, "
                "yes_cost_total=excluded.yes_cost_total, no_cost_total=excluded.no_cost_total, "
                "yes_fee_total=excluded.yes_fee_total, no_fee_total=excluded.no_fee_total",
                (
                    user_id,
                    market_id,
                    netting.rem_yes,
                    netting.rem_no,
                    netting.yes_cost_total,
                    netting.no_cost_total,
                    netting.yes_fee_total,
                    netting.no_fee_total,
                ),
            )
        else:
            con.execute(
                "INSERT INTO positions (user_id, market_id, yes, no, yes_cost_total, no_cost_total) "
                "VALUES (?,?,?,?,?,?) "
                "ON CONFLICT(user_id, market_id) DO UPDATE SET "
                "yes=excluded.yes, no=excluded.no, "
                "yes_cost_total=excluded.yes_cost_total, no_cost_total=excluded.no_cost_total",
                (
                    user_id,
                    market_id,
                    netting.rem_yes,
                    netting.rem_no,
                    netting.yes_cost_total,
                    netting.no_cost_total,
                ),
            )

        db.post(con, netting.cost, "trade", account="collateral", ref=ref)
        db.post(con, -netting.netting_proceeds, "netting", account="collateral", ref=ref)
        db.post(con, netting.fee_charge, "fee", account="fees", ref=ref)
        con.execute(
            "UPDATE users SET balance = balance + ? WHERE id=?",
            (netting.net_balance_delta, user_id),
        )
        for amount, kind in (
            (-netting.cost, "trade"),
            (netting.netting_proceeds, "netting"),
            (-netting.fee_charge, "fee"),
        ):
            if amount:
                con.execute(
                    "INSERT INTO ledger (user_id, account, amount, kind, ref, created) "
                    "VALUES (?,'user',?,?,?,?)",
                    (user_id, amount, kind, ref, now),
                )


class SqlTradingRepository:
    """SQLite/PostgreSQL repository adapter for trading use-cases."""

    def get_market(self, uow: Any, market_id: int) -> dict[str, Any] | None:
        row = uow.con.execute("SELECT * FROM markets WHERE id=?", (market_id,)).fetchone()
        return dict(row) if row else None

    def market_quote_allowed(self, uow: Any, market_id: int, now: float) -> bool:
        game = uow.con.execute(
            "SELECT g.status,g.status_text,g.live_minute,g.last_updated,g.start_time "
            "FROM market_links ml JOIN games g ON g.id=ml.entity_id "
            "WHERE ml.market_id=? AND ml.entity_type='game' LIMIT 1",
            (market_id,),
        ).fetchone()
        if not game:
            return True
        return nba_game_window_allows_quote(
            status=game["status"],
            status_text=game["status_text"],
            live_minute=game["live_minute"],
            last_updated=game["last_updated"],
            start_time=game["start_time"],
            now=now,
        )

    def is_bot_user(self, uow: Any, user_id: int) -> bool:
        row = uow.con.execute("SELECT is_bot FROM users WHERE id=?", (user_id,)).fetchone()
        return bool(row and row["is_bot"])

    def count_open_orders(self, uow: Any, user_id: int) -> int:
        return int(
            uow.con.execute(
                "SELECT COUNT(*) FROM orders WHERE user_id=? AND status='open'",
                (user_id,),
            ).fetchone()[0]
        )

    def count_crossing_orders(
        self, uow: Any, *, market_id: int, side: str, user_id: int, min_price: int
    ) -> int:
        return int(
            uow.con.execute(
                "SELECT COALESCE(SUM(remaining), 0) FROM orders "
                "WHERE market_id=? AND side=? AND status='open' AND user_id<>? AND price >= ?",
                (market_id, side, user_id, min_price),
            ).fetchone()[0]
        )

    def cancel_self_crossing(
        self, uow: Any, *, user_id: int, market_id: int, side: str, min_price: int
    ) -> None:
        uow.con.execute(
            "UPDATE orders SET status='cancelled' "
            "WHERE user_id=? AND market_id=? AND side=? AND status='open' AND price >= ?",
            (user_id, market_id, side, min_price),
        )

    def create_order(
        self,
        uow: Any,
        *,
        user_id: int,
        market_id: int,
        side: str,
        price: int,
        qty: int,
        tif: str,
        post_only: bool,
        now: float,
    ) -> int:
        con = uow.con
        order_cols = db._table_columns(con, "orders")
        if "time_in_force" in order_cols and "post_only" in order_cols:
            return int(
                dialect.insert_returning_id(
                    con,
                    "orders",
                    ("user_id", "market_id", "side", "price", "qty", "remaining", "time_in_force", "post_only", "created"),
                    (user_id, market_id, side, price, qty, qty, tif, 1 if post_only else 0, now),
                )
                or 0
            )
        return int(
            dialect.insert_returning_id(
                con,
                "orders",
                ("user_id", "market_id", "side", "price", "qty", "remaining", "created"),
                (user_id, market_id, side, price, qty, qty, now),
            )
            or 0
        )

    def get_user_balance(self, uow: Any, user_id: int) -> int:
        row = dialect.lock_row_for_update(
            uow.con, "users", "id=?", (user_id,), columns="balance"
        )
        return int(row["balance"])

    def list_open_orders_for_reserve(self, uow: Any, user_id: int) -> list[RestingOrderSnapshot]:
        rows = uow.con.execute(
            "SELECT market_id, side, price, remaining FROM orders "
            "WHERE user_id=? AND status='open' ORDER BY market_id, side, price DESC, id",
            (user_id,),
        ).fetchall()
        return [
            RestingOrderSnapshot(
                market_id=int(r["market_id"]),
                side=r["side"],
                price=int(r["price"]),
                remaining=int(r["remaining"]),
            )
            for r in rows
        ]

    def get_positions_map(self, uow: Any, user_id: int) -> dict[int, PositionSnapshot]:
        rows = uow.con.execute("SELECT * FROM positions WHERE user_id=?", (user_id,)).fetchall()
        result: dict[int, PositionSnapshot] = {}
        for row in rows:
            keys = set(row.keys())
            result[int(row["market_id"])] = PositionSnapshot(
                yes=int(row["yes"]),
                no=int(row["no"]),
                yes_cost_total=row["yes_cost_total"],
                no_cost_total=row["no_cost_total"],
                yes_fee_total=row["yes_fee_total"] if "yes_fee_total" in keys else 0,
                no_fee_total=row["no_fee_total"] if "no_fee_total" in keys else 0,
            )
        return result

    def get_position(self, uow: Any, user_id: int, market_id: int) -> PositionSnapshot:
        row = uow.con.execute(
            "SELECT * FROM positions WHERE user_id=? AND market_id=?",
            (user_id, market_id),
        ).fetchone()
        if not row:
            return PositionSnapshot()
        keys = set(row.keys())
        return PositionSnapshot(
            yes=int(row["yes"]),
            no=int(row["no"]),
            yes_cost_total=row["yes_cost_total"],
            no_cost_total=row["no_cost_total"],
            yes_fee_total=row["yes_fee_total"] if "yes_fee_total" in keys else 0,
            no_fee_total=row["no_fee_total"] if "no_fee_total" in keys else 0,
        )

    def list_matching_makers(
        self, uow: Any, *, market_id: int, side: str, min_price: int
    ) -> list[dict[str, Any]]:
        suffix = " FOR UPDATE" if dialect.is_postgres(uow.con) else ""
        rows = uow.con.execute(
            f"SELECT * FROM orders WHERE market_id=? AND side=? AND status='open' AND price >= ? "
            f"ORDER BY price DESC, id{suffix}",
            (market_id, side, min_price),
        ).fetchall()
        return [dict(r) for r in rows]

    def update_order_fill(self, uow: Any, order_id: int, remaining: int, status: str) -> None:
        uow.con.execute(
            "UPDATE orders SET remaining=?, status=? WHERE id=?",
            (remaining, status, order_id),
        )

    def insert_trade(
        self,
        uow: Any,
        *,
        market_id: int,
        yes_price: int,
        qty: int,
        taker_order_id: int,
        maker_order_id: int,
        now: float,
    ) -> int:
        cur = uow.con.execute(
            "INSERT INTO trades (market_id, yes_price, qty, taker_order, maker_order, created) "
            "VALUES (?,?,?,?,?,?)",
            (market_id, yes_price, qty, taker_order_id, maker_order_id, now),
        )
        return int(cur.lastrowid)

    def emit_fill_events(
        self,
        uow: Any,
        *,
        trade_id: int,
        market_id: int,
        taker_user_id: int,
        maker_user_id: int,
        qty: int,
        price: int,
        side: str,
        now: float,
    ) -> None:
        con = uow.con
        push.enqueue(con, maker_user_id, "order_filled", f"{trade_id}:maker", now)
        push.enqueue(con, taker_user_id, "order_filled", f"{trade_id}:taker", now)
        outbox_store.enqueue_event(
            con,
            "OrderFilled",
            "trade",
            trade_id,
            {
                "trade_id": trade_id,
                "market_id": market_id,
                "taker_user_id": taker_user_id,
                "maker_user_id": maker_user_id,
                "qty": qty,
                "price": price,
                "side": side,
            },
            dedupe_key=f"OrderFilled:{trade_id}",
            now=now,
        )

    def worst_case_loss(self, uow: Any, user_id: int, market_id: int) -> int:
        con = uow.con
        spent, returned = con.execute(
            "SELECT COALESCE(SUM(CASE WHEN l.kind IN ('trade','fee') AND l.amount<0 THEN -l.amount ELSE 0 END),0), "
            "COALESCE(SUM(CASE WHEN l.kind IN ('netting','settlement') AND l.amount>0 THEN l.amount ELSE 0 END),0) "
            "FROM ledger l WHERE l.user_id=? AND l.account='user' AND l.ref IN "
            "(SELECT 'order:' || id FROM orders WHERE market_id=? UNION SELECT 'market:' || ?)",
            (user_id, market_id, market_id),
        ).fetchone()
        pos = self.get_position(uow, user_id, market_id)
        guaranteed = min(pos.yes, pos.no) * PAYOUT
        return max(0, int(spent) - int(returned) - guaranteed)

    def liquidity_risk_reserved(self, uow: Any, user_id: int, market_id: int, fee: int) -> int:
        rows = uow.con.execute(
            "SELECT side, price, remaining FROM orders WHERE user_id=? AND market_id=? AND status='open' "
            "ORDER BY side, price DESC, id",
            (user_id, market_id),
        ).fetchall()
        pos = self.get_position(uow, user_id, market_id)
        cover = {"yes": pos.no, "no": pos.yes}
        risk = 0
        for row in rows:
            closing = min(cover[row["side"]], row["remaining"])
            cover[row["side"]] -= closing
            risk += (row["remaining"] - closing) * (row["price"] + fee)
        return risk

    def enforce_market_maker_risk(
        self, uow: Any, *, user_id: int, market_id: int, fee: int, include_resting: bool
    ) -> None:
        maker = uow.con.execute(
            "SELECT max_loss FROM market_makers WHERE market_id=? AND user_id=?",
            (market_id, user_id),
        ).fetchone()
        if not maker:
            return
        risk = self.worst_case_loss(uow, user_id, market_id)
        extra = self.liquidity_risk_reserved(uow, user_id, market_id, fee) if include_resting else 0
        if risk + extra > maker["max_loss"]:
            raise TradingDomainError("Liquidity bot reached its market loss limit")
        uow.con.execute("UPDATE market_makers SET loss_used=? WHERE market_id=?", (risk, market_id))

    def cancel_order(self, uow: Any, *, user_id: int, order_id: int) -> bool:
        cur = uow.con.execute(
            "UPDATE orders SET status='cancelled' WHERE id=? AND user_id=? AND status='open'",
            (order_id, user_id),
        )
        return cur.rowcount == 1

    def list_contra_bids(
        self, uow: Any, *, market_id: int, contra_side: str, exclude_user_id: int | None
    ) -> list[BookLevel]:
        sql = (
            "SELECT price, SUM(remaining) AS qty FROM orders "
            "WHERE market_id=? AND side=? AND status='open'"
        )
        args: list[Any] = [market_id, contra_side]
        if exclude_user_id is not None:
            sql += " AND user_id<>?"
            args.append(exclude_user_id)
        sql += " GROUP BY price ORDER BY price DESC"
        return [BookLevel(price=int(r["price"]), qty=int(r["qty"])) for r in uow.con.execute(sql, args).fetchall()]

    def list_same_side_bids(
        self, uow: Any, *, market_id: int, side: str, exclude_user_id: int
    ) -> list[BookLevel]:
        rows = uow.con.execute(
            "SELECT price, SUM(remaining) AS qty FROM orders "
            "WHERE market_id=? AND side=? AND status='open' AND user_id<>? "
            "GROUP BY price ORDER BY price DESC",
            (market_id, side, exclude_user_id),
        ).fetchall()
        return [BookLevel(price=int(r["price"]), qty=int(r["qty"])) for r in rows]

    def begin_combo_savepoint(self, uow: Any) -> None:
        uow.con.execute("SAVEPOINT isoko_combo")

    def release_combo_savepoint(self, uow: Any) -> None:
        uow.con.execute("RELEASE SAVEPOINT isoko_combo")

    def rollback_combo_savepoint(self, uow: Any) -> None:
        uow.con.execute("ROLLBACK TO SAVEPOINT isoko_combo")
        uow.con.execute("RELEASE SAVEPOINT isoko_combo")

    def insert_combo(
        self,
        uow: Any,
        *,
        user_id: int,
        leg_count: int,
        total_cost: int,
        total_fee: int,
        now: float,
    ) -> int:
        return int(
            uow.con.execute(
                "INSERT INTO combos (user_id, status, leg_count, total_cost, total_fee, created) "
                "VALUES (?, 'placed', ?, ?, ?, ?)",
                (user_id, leg_count, total_cost, total_fee, now),
            ).lastrowid
        )

    def insert_combo_leg(
        self,
        uow: Any,
        *,
        combo_id: int,
        order_id: int,
        market_id: int,
        side: str,
        price: int,
        qty: int,
        filled: int,
        contract_type: str,
    ) -> None:
        uow.con.execute(
            "INSERT INTO combo_legs (combo_id, order_id, market_id, side, price, qty, filled, contract_type) "
            "VALUES (?,?,?,?,?,?,?,?)",
            (combo_id, order_id, market_id, side, price, qty, filled, contract_type),
        )


from .in_memory import InMemoryTradingRepository

__all__ = [
    "InMemoryTradingRepository",
    "SqlClearingTxAdapter",
    "SqlTradingRepository",
]
