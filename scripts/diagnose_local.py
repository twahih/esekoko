#!/usr/bin/env python3
"""Read-only diagnostic exporter for local Esekoko installations.

Reads the SQLite database in strictly read-only mode (URI ?mode=ro), excludes
all names, phone numbers, sessions, passwords, secrets, and message text, and
replaces user IDs with random ephemeral labels (user_001, user_002, ...).

Usage (Windows):
    python scripts\\diagnose_local.py --db isoko.db --out diagnostic.json
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import random
import sqlite3
import sys
import time
from pathlib import Path
from typing import Any

KEY_FILES = [
    "app/main.py",
    "app/engine.py",
    "app/lifecycle.py",
    "app/liquidity.py",
    "app/migrations.py",
    "app/pg.py",
    "app/social.py",
    "frontend/src/utils/marketPricing.ts",
    "frontend/src/sports/nbaBackendBridge.ts",
    "frontend/src/components/nba/LiveNbaCard.tsx",
    "frontend/src/components/nba/NbaTradeTicket.tsx",
    "frontend/src/components/BetTicket.tsx",
    "frontend/src/components/ComboBuilderModal.tsx",
    "frontend/src/components/social/PositionEmbedCard.tsx",
]


def _sha256_file(path: Path) -> str | None:
    if not path.is_file():
        return None
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def _connect_ro(db_path: Path) -> sqlite3.Connection:
    resolved = db_path.resolve()
    if not resolved.exists():
        raise FileNotFoundError(f"Database file not found: {resolved}")
    uri = f"file:{resolved.as_posix()}?mode=ro"
    con = sqlite3.connect(uri, uri=True)
    con.row_factory = sqlite3.Row
    return con


def _table_exists(con: sqlite3.Connection, name: str) -> bool:
    row = con.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=? LIMIT 1",
        (name,),
    ).fetchone()
    return row is not None


class _AnonIds:
    """Maps real integer user IDs to shuffled random labels for privacy."""

    def __init__(self, seed: int | None = None) -> None:
        self._rng = random.SystemRandom() if seed is None else random.Random(seed)
        self._map: dict[int, str] = {}
        self._counter = 0

    def label(self, user_id: Any) -> str | None:
        if user_id is None:
            return None
        try:
            uid = int(user_id)
        except (TypeError, ValueError):
            return None
        if uid not in self._map:
            self._counter += 1
            tag = f"{self._rng.getrandbits(24):06x}"
            self._map[uid] = f"u_{self._counter:03d}_{tag}"
        return self._map[uid]


def _compute_book(con: sqlite3.Connection, market_id: int) -> dict[str, Any]:
    rows = con.execute(
        "SELECT side, price, SUM(remaining) AS qty "
        "FROM orders WHERE market_id=? AND status='open' AND remaining>0 "
        "GROUP BY side, price",
        (market_id,),
    ).fetchall()
    yes_levels = sorted(
        [(int(r["price"]), int(r["qty"])) for r in rows if r["side"] == "yes"],
        key=lambda x: -x[0],
    )
    no_levels = sorted(
        [(int(r["price"]), int(r["qty"])) for r in rows if r["side"] == "no"],
        key=lambda x: -x[0],
    )
    best_yes_bid = yes_levels[0][0] if yes_levels else None
    best_no_bid = no_levels[0][0] if no_levels else None
    ask_yes = 100 - best_no_bid if best_no_bid is not None else None
    ask_no = 100 - best_yes_bid if best_yes_bid is not None else None
    midpoint_yes = (
        round((best_yes_bid + ask_yes) / 2)
        if best_yes_bid is not None and ask_yes is not None
        else None
    )
    last_row = con.execute(
        "SELECT yes_price FROM trades WHERE market_id=? ORDER BY id DESC LIMIT 1",
        (market_id,),
    ).fetchone()
    return {
        "yes": yes_levels,
        "no": no_levels,
        "best_yes_bid": best_yes_bid,
        "best_no_bid": best_no_bid,
        "ask_yes": ask_yes,
        "ask_no": ask_no,
        "ask_sum": (ask_yes + ask_no) if (ask_yes is not None and ask_no is not None) else None,
        "midpoint_yes": midpoint_yes,
        "last": int(last_row["yes_price"]) if last_row and last_row["yes_price"] is not None else None,
        "book_state": (
            "two_sided"
            if (yes_levels and no_levels)
            else ("one_sided" if (yes_levels or no_levels) else "empty")
        ),
    }


def collect_diagnostic(repo_root: Path, db_path: Path) -> dict[str, Any]:
    con = _connect_ro(db_path)
    anon = _AnonIds()
    try:
        checksums = {rel: _sha256_file(repo_root / rel) for rel in KEY_FILES}
        schema_migrations = []
        if _table_exists(con, "schema_migrations"):
            schema_migrations = [
                {"version": int(r["version"]), "name": r["name"]}
                for r in con.execute(
                    "SELECT version, name FROM schema_migrations ORDER BY version"
                ).fetchall()
            ]
        latest_schema = schema_migrations[-1]["version"] if schema_migrations else None

        nba_games = []
        if _table_exists(con, "games"):
            for g in con.execute(
                "SELECT id, sport, league, status, status_text, home_team_name, away_team_name, "
                "home_score, away_score, start_time, freshness, last_updated "
                "FROM games WHERE LOWER(league) LIKE '%nba%' OR LOWER(league) LIKE '%national-basketball%' "
                "ORDER BY id"
            ).fetchall():
                links = [
                    {"link_id": int(lk["id"]), "market_id": int(lk["market_id"]), "outcome": lk["outcome"]}
                    for lk in con.execute(
                        "SELECT id, market_id, outcome FROM market_links "
                        "WHERE entity_type='game' AND entity_id=? ORDER BY id",
                        (g["id"],),
                    ).fetchall()
                ]
                nba_games.append({
                    "game_id": int(g["id"]),
                    "league": g["league"],
                    "status": g["status"],
                    "status_text": g["status_text"],
                    "home_team": g["home_team_name"],
                    "away_team": g["away_team_name"],
                    "home_score": g["home_score"],
                    "away_score": g["away_score"],
                    "start_time": g["start_time"],
                    "freshness": g["freshness"],
                    "last_updated": g["last_updated"],
                    "links": links,
                })

        duplicate_links = []
        missing_game_links = []
        if _table_exists(con, "market_links"):
            duplicate_links = [
                {
                    "entity_type": r["entity_type"],
                    "entity_id": int(r["entity_id"]) if r["entity_id"] is not None else None,
                    "outcome": r["out"],
                    "count": int(r["c"]),
                }
                for r in con.execute(
                    "SELECT entity_type, entity_id, COALESCE(outcome,'') AS out, COUNT(*) AS c "
                    "FROM market_links GROUP BY entity_type, entity_id, COALESCE(outcome,'') HAVING COUNT(*) > 1"
                ).fetchall()
            ]
            if _table_exists(con, "games"):
                missing_game_links = [
                    {"game_id": int(r["id"]), "status": r["status"]}
                    for r in con.execute(
                        "SELECT g.id, g.status FROM games g "
                        "WHERE NOT EXISTS (SELECT 1 FROM market_links ml WHERE ml.entity_type='game' AND ml.entity_id=g.id)"
                    ).fetchall()
                ]

        linked_markets = {}
        order_books = {}
        api_prices = {}
        market_ids = sorted({
            lk["market_id"] for g in nba_games for lk in g["links"]
        })
        if market_ids and _table_exists(con, "markets"):
            placeholders = ",".join("?" for _ in market_ids)
            for m in con.execute(
                f"SELECT id, event_id, status, outcome, opens_at, closes_at, open_at "
                f"FROM markets WHERE id IN ({placeholders})"
                if False
                else f"SELECT id, event_id, status, outcome, open_at, closes_at, wording_reviewed "
                     f"FROM markets WHERE id IN ({placeholders})",
                market_ids,
            ).fetchall():
                mid = int(m["id"])
                bk = _compute_book(con, mid)
                linked_markets[str(mid)] = {
                    "market_id": mid,
                    "event_id": int(m["event_id"]) if m["event_id"] is not None else None,
                    "status": m["status"],
                    "outcome": m["outcome"],
                    "open_at": m["open_at"],
                    "closes_at": m["closes_at"],
                    "wording_reviewed": bool(m["wording_reviewed"]),
                }
                order_books[str(mid)] = {"yes": bk["yes"], "no": bk["no"]}
                api_prices[str(mid)] = {
                    k: bk[k]
                    for k in ("best_yes_bid", "best_no_bid", "ask_yes", "ask_no", "ask_sum", "midpoint_yes", "last", "book_state")
                }

        maker_quotes = []
        if _table_exists(con, "market_makers"):
            for mm in con.execute(
                "SELECT market_id, user_id, fair_price, spread, size, inventory_cap, max_loss, loss_used, "
                "enabled, paused, last_status, last_reason, last_refreshed_at "
                "FROM market_makers ORDER BY market_id"
            ).fetchall():
                maker_quotes.append({
                    "market_id": int(mm["market_id"]),
                    "maker_label": anon.label(mm["user_id"]),
                    "fair_price": mm["fair_price"],
                    "spread": mm["spread"],
                    "size": mm["size"],
                    "inventory_cap": mm["inventory_cap"],
                    "max_loss": mm["max_loss"],
                    "loss_used": mm["loss_used"],
                    "enabled": bool(mm["enabled"]),
                    "paused": bool(mm["paused"]),
                    "last_status": mm["last_status"],
                    "last_reason": mm["last_reason"],
                    "last_refreshed_at": mm["last_refreshed_at"],
                })

        locked_combo_orders = []
        if _table_exists(con, "combo_legs") and _table_exists(con, "orders"):
            for r in con.execute(
                "SELECT cl.combo_id, cl.order_id, cl.market_id, cl.side, cl.price, cl.qty, cl.filled, "
                "o.user_id, o.status AS order_status, o.remaining "
                "FROM combo_legs cl JOIN orders o ON o.id=cl.order_id "
                "WHERE o.status='open' AND o.remaining>0 "
                "ORDER BY cl.combo_id, cl.order_id"
            ).fetchall():
                locked_combo_orders.append({
                    "combo_id": int(r["combo_id"]),
                    "order_id": int(r["order_id"]),
                    "market_id": int(r["market_id"]),
                    "user_label": anon.label(r["user_id"]),
                    "side": r["side"],
                    "price": int(r["price"]),
                    "qty": int(r["qty"]),
                    "filled": int(r["filled"]),
                    "remaining": int(r["remaining"]),
                    "locked_principal_rwf": int(r["remaining"]) * int(r["price"]),
                })

        affected_orders_on_closed_markets = []
        if _table_exists(con, "orders") and _table_exists(con, "markets"):
            for r in con.execute(
                "SELECT o.id, o.market_id, o.user_id, o.side, o.price, o.remaining, m.status AS market_status "
                "FROM orders o JOIN markets m ON m.id=o.market_id "
                "WHERE o.status='open' AND o.remaining>0 AND m.status IN ('closed','determined','settled','voided') "
                "ORDER BY o.id"
            ).fetchall():
                affected_orders_on_closed_markets.append({
                    "order_id": int(r["id"]),
                    "market_id": int(r["market_id"]),
                    "user_label": anon.label(r["user_id"]),
                    "side": r["side"],
                    "price": int(r["price"]),
                    "remaining": int(r["remaining"]),
                    "market_status": r["market_status"],
                })

        meta = {}
        if _table_exists(con, "meta"):
            for r in con.execute("SELECT key, value FROM meta").fetchall():
                if any(s in str(r["key"]).lower() for s in ("secret", "key", "token", "password")):
                    continue
                meta[r["key"]] = r["value"]

        return {
            "generated_at": time.time(),
            "read_only": True,
            "db_filename": db_path.name,
            "code_checksums_sha256": checksums,
            "schema_version": latest_schema,
            "schema_migrations": schema_migrations,
            "meta": meta,
            "summary": {
                "nba_games_count": len(nba_games),
                "linked_nba_markets_count": len(linked_markets),
                "duplicate_links_count": len(duplicate_links),
                "missing_game_links_count": len(missing_game_links),
                "locked_combo_orders_count": len(locked_combo_orders),
                "open_orders_on_closed_markets_count": len(affected_orders_on_closed_markets),
                "two_sided_ask_sum_gt_100_count": sum(
                    1 for v in api_prices.values() if v["ask_sum"] is not None and v["ask_sum"] > 100
                ),
            },
            "nba_games": nba_games,
            "linked_markets": linked_markets,
            "order_books": order_books,
            "api_prices": api_prices,
            "maker_quotes": maker_quotes,
            "duplicate_links": duplicate_links,
            "missing_game_links": missing_game_links,
            "locked_combo_orders": locked_combo_orders,
            "open_orders_on_closed_markets": affected_orders_on_closed_markets,
        }
    finally:
        con.close()


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Read-only Esekoko local diagnostic tool")
    parser.add_argument("--db", default=os.getenv("ISOKO_DB", "isoko.db"), help="Path to SQLite DB")
    parser.add_argument("--out", default="diagnostic.json", help="Output JSON file path")
    args = parser.parse_args(argv)

    repo_root = Path(__file__).resolve().parent.parent
    db_path = Path(args.db)
    out_path = Path(args.out)

    report = collect_diagnostic(repo_root, db_path)
    out_path.write_text(json.dumps(report, indent=2, sort_keys=True), encoding="utf-8")
    print(f"Wrote anonymized read-only diagnostic to {out_path} ({report['summary']})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
