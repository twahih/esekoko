"""Reusable exchange-wide liquidity profile seeding and resolution helpers."""
from __future__ import annotations

import time
from typing import Any

DEFAULT_PROFILES: tuple[dict[str, Any], ...] = (
    {
        "profile_key": "standard_sports",
        "name": "Standard Sports Liquidity",
        "description": "Balanced default two-sided quoting for NBA and Rwanda Premier League fixtures.",
        "category_scope": "sports",
        "mode": "automated",
        "default_fair_price": 50,
        "spread": 6,
        "quote_size": 20,
        "max_order_size": 20,
        "inventory_cap": 200,
        "max_loss": 10_000,
        "replenishment_enabled": 1,
        "is_default": 1,
        "status": "active",
    },
    {
        "profile_key": "major_sports",
        "name": "Major Sports Events",
        "description": "Tighter spreads and deeper capacity for marquee playoff and derby fixtures.",
        "category_scope": "sports",
        "mode": "automated",
        "default_fair_price": 50,
        "spread": 4,
        "quote_size": 40,
        "max_order_size": 40,
        "inventory_cap": 400,
        "max_loss": 25_000,
        "replenishment_enabled": 1,
        "is_default": 0,
        "status": "active",
    },
    {
        "profile_key": "weather_markets",
        "name": "Weather Markets",
        "description": "Wider-spread bounded liquidity for rainfall and temperature contracts.",
        "category_scope": "weather",
        "mode": "automated",
        "default_fair_price": 50,
        "spread": 8,
        "quote_size": 15,
        "max_order_size": 15,
        "inventory_cap": 150,
        "max_loss": 8_000,
        "replenishment_enabled": 1,
        "is_default": 1,
        "status": "active",
    },
    {
        "profile_key": "economic_markets",
        "name": "Economic Markets",
        "description": "Measured liquidity for BNR, NISR inflation, FX, and macro indicators.",
        "category_scope": "economy",
        "mode": "automated",
        "default_fair_price": 50,
        "spread": 6,
        "quote_size": 20,
        "max_order_size": 20,
        "inventory_cap": 200,
        "max_loss": 12_000,
        "replenishment_enabled": 1,
        "is_default": 1,
        "status": "active",
    },
    {
        "profile_key": "culture_markets",
        "name": "Culture & Entertainment Markets",
        "description": "Balanced two-sided liquidity for movies, music charts, awards, festivals, gaming, and pop culture.",
        "category_scope": "culture",
        "mode": "automated",
        "default_fair_price": 50,
        "spread": 6,
        "quote_size": 20,
        "max_order_size": 20,
        "inventory_cap": 200,
        "max_loss": 10_000,
        "replenishment_enabled": 1,
        "is_default": 1,
        "status": "active",
    },
    {
        "profile_key": "general_binary",
        "name": "General Binary Default",
        "description": "Exchange-wide fallback profile for custom and newly added market categories.",
        "category_scope": "all",
        "mode": "automated",
        "default_fair_price": 50,
        "spread": 8,
        "quote_size": 15,
        "max_order_size": 15,
        "inventory_cap": 100,
        "max_loss": 6_000,
        "replenishment_enabled": 1,
        "is_default": 1,
        "status": "active",
    },
)


def _table_exists(con, table_name: str) -> bool:
    row = con.execute(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",
        (table_name,),
    ).fetchone()
    return bool(row)


def _mm_columns(con) -> set[str]:
    return {r["name"] for r in con.execute("PRAGMA table_info(market_makers)").fetchall()}


def seed_default_profiles(con, now: float | None = None) -> None:
    if not _table_exists(con, "liquidity_profiles"):
        return
    ts = time.time() if now is None else now
    for p in DEFAULT_PROFILES:
        con.execute(
            "INSERT OR IGNORE INTO liquidity_profiles "
            "(profile_key, name, description, category_scope, mode, default_fair_price, "
            "spread, quote_size, max_order_size, inventory_cap, max_loss, "
            "replenishment_enabled, is_default, status, created_at, updated_at) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
            (
                p["profile_key"],
                p["name"],
                p["description"],
                p["category_scope"],
                p["mode"],
                p["default_fair_price"],
                p["spread"],
                p["quote_size"],
                p["max_order_size"],
                p["inventory_cap"],
                p["max_loss"],
                p["replenishment_enabled"],
                p["is_default"],
                p["status"],
                ts,
                ts,
            ),
        )


def resolve_default_profile(con, category: str | None = None) -> dict[str, Any]:
    """Return the active default profile for a category, falling back to 'all' or static defaults."""
    cat = (category or "").strip().lower()
    if _table_exists(con, "liquidity_profiles"):
        if cat:
            row = con.execute(
                "SELECT * FROM liquidity_profiles "
                "WHERE lower(category_scope)=? AND is_default=1 AND status='active' "
                "ORDER BY id LIMIT 1",
                (cat,),
            ).fetchone()
            if row:
                return dict(row)
        row = con.execute(
            "SELECT * FROM liquidity_profiles "
            "WHERE lower(category_scope)='all' AND is_default=1 AND status='active' "
            "ORDER BY id LIMIT 1",
        ).fetchone()
        if row:
            return dict(row)
        row = con.execute(
            "SELECT * FROM liquidity_profiles WHERE status='active' ORDER BY id LIMIT 1"
        ).fetchone()
        if row:
            return dict(row)
    # Safe in-memory fallback when table is absent (e.g., pre-migration legacy DB)
    for p in DEFAULT_PROFILES:
        if p["category_scope"] == cat and p["is_default"]:
            return {**p, "id": None}
    return {**DEFAULT_PROFILES[0], "id": None}


def mutually_exclusive_default_fair_prices(count: int) -> list[int]:
    """Return balanced default fair prices summing to 100 (e.g. [34, 33, 33] for 3 outcomes)."""
    if count <= 0:
        return []
    if count == 1:
        return [50]
    base, rem = divmod(100, count)
    return [max(2, min(98, base + (1 if idx < rem else 0))) for idx in range(count)]


def _outcome_sort_key(row, cols: set[str]) -> tuple[int, float, int]:
    okey = str(row["outcome_key"] or "").lower() if "outcome_key" in cols else ""
    order_map = {"home": 0, "home_win": 0, "draw": 1, "away": 2, "away_win": 2, "moneyline": 0}
    if okey in order_map:
        return (0, float(order_map[okey]), int(row["id"]))
    thr = row["threshold_value"] if "threshold_value" in cols else None
    if thr is not None:
        return (1, float(thr), int(row["id"]))
    return (2, 0.0, int(row["id"]))


def resolve_default_fair_price(con, market_id: int, fallback: int = 50) -> int:
    """Resolve balanced default fair price for a market (34/33/33 for 3-way mutually exclusive events)."""
    cols = {r["name"] for r in con.execute("PRAGMA table_info(markets)").fetchall()}
    if "event_id" not in cols or not _table_exists(con, "events"):
        return max(2, min(98, int(fallback)))
    row = con.execute(
        "SELECT m.id, m.event_id, e.mutually_exclusive "
        "FROM markets m LEFT JOIN events e ON e.id = m.event_id "
        "WHERE m.id=?",
        (market_id,),
    ).fetchone()
    if not row or not row["event_id"] or not row["mutually_exclusive"]:
        return max(2, min(98, int(fallback)))
    sel_cols = ["id"]
    if "outcome_key" in cols:
        sel_cols.append("outcome_key")
    if "threshold_value" in cols:
        sel_cols.append("threshold_value")
    siblings = con.execute(
        f"SELECT {', '.join(sel_cols)} FROM markets "
        "WHERE event_id=? AND status<>'voided' ORDER BY id",
        (row["event_id"],),
    ).fetchall()
    if len(siblings) < 2:
        return max(2, min(98, int(fallback)))
    siblings = sorted(siblings, key=lambda r: _outcome_sort_key(r, cols))
    prices = mutually_exclusive_default_fair_prices(len(siblings))
    for idx, sib in enumerate(siblings):
        if int(sib["id"]) == int(market_id):
            return prices[idx]
    return max(2, min(98, int(fallback)))


def ensure_maker_bankroll(con, maker_id: int, post_fn) -> None:
    """Ensure the play-mode liquidity bot holds enough cash for configured market_makers."""
    required = con.execute(
        "SELECT COALESCE(SUM(max_loss + inventory_cap * 100), 0) FROM market_makers"
    ).fetchone()[0]
    balance = con.execute("SELECT balance FROM users WHERE id=?", (maker_id,)).fetchone()[0]
    if balance < required:
        post_fn(con, required - balance, "liquidity-funding",
                user_id=maker_id, ref="play-mode-maker-bankroll")
        post_fn(con, -(required - balance), "liquidity-funding",
                account="external", ref="play-mode-maker-bankroll")


def upsert_market_maker(
    con,
    market_id: int,
    maker_id: int,
    *,
    fair_price: int,
    spread: int,
    size: int,
    inventory_cap: int,
    max_loss: int,
    profile_id: int | None = None,
    mode: str = "automated",
    enabled: int = 1,
    paused: int = 0,
    override_profile: int = 0,
    max_order_size: int | None = None,
    replenishment_enabled: int = 1,
    updated_by: int | None = None,
) -> None:
    cols = _mm_columns(con)
    now = time.time()
    if "profile_id" in cols and "mode" in cols:
        con.execute(
            "INSERT INTO market_makers "
            "(market_id, user_id, fair_price, spread, size, inventory_cap, max_loss, "
            "profile_id, mode, enabled, paused, override_profile, max_order_size, "
            "replenishment_enabled, updated_at, updated_by) "
            "VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) "
            "ON CONFLICT(market_id) DO UPDATE SET "
            "user_id=excluded.user_id, fair_price=excluded.fair_price, "
            "spread=excluded.spread, size=excluded.size, "
            "inventory_cap=excluded.inventory_cap, max_loss=excluded.max_loss, "
            "profile_id=excluded.profile_id, mode=excluded.mode, "
            "enabled=excluded.enabled, paused=excluded.paused, "
            "override_profile=excluded.override_profile, "
            "max_order_size=excluded.max_order_size, "
            "replenishment_enabled=excluded.replenishment_enabled, "
            "updated_at=excluded.updated_at, updated_by=excluded.updated_by",
            (
                market_id,
                maker_id,
                fair_price,
                spread,
                size,
                inventory_cap,
                max_loss,
                profile_id,
                mode,
                int(bool(enabled)),
                int(bool(paused)),
                int(bool(override_profile)),
                max_order_size,
                int(bool(replenishment_enabled)),
                now,
                updated_by,
            ),
        )
    else:
        con.execute(
            "INSERT INTO market_makers "
            "(market_id, user_id, fair_price, spread, size, inventory_cap, max_loss) "
            "VALUES (?,?,?,?,?,?,?) "
            "ON CONFLICT(market_id) DO UPDATE SET "
            "user_id=excluded.user_id, fair_price=excluded.fair_price, "
            "spread=excluded.spread, size=excluded.size, "
            "inventory_cap=excluded.inventory_cap, max_loss=excluded.max_loss",
            (market_id, maker_id, fair_price, spread, size, inventory_cap, max_loss),
        )
