"""Shared NBA / sports market-maker helpers used across trading, control, and NBA publishing."""
from __future__ import annotations

import secrets
import time
from typing import Any

from . import branding, db_core as db, liquidity as liquidity_profiles, security


def ensure_maker_user(con: Any) -> int:
    row = con.execute("SELECT id FROM users WHERE is_bot=1 LIMIT 1").fetchone()
    if row:
        return int(row["id"])
    while True:
        phone = "bot-" + secrets.token_hex(12)
        if not con.execute("SELECT 1 FROM users WHERE phone=?", (phone,)).fetchone():
            break
    return int(
        con.execute(
            "INSERT INTO users (phone, name, pw_hash, deposit_limit, created, is_bot) "
            "VALUES (?,?,?,?,?,1)",
            (
                phone,
                f"{branding.BRAND['name']} Liquidity Bot",
                security.hash_password(secrets.token_urlsafe(32)),
                0,
                time.time(),
            ),
        ).lastrowid
    )


def configure_nba_market_maker(
    con: Any,
    market_id: int,
    fair_price: int,
    spread: int | None = None,
    size: int | None = None,
    inventory_cap: int | None = None,
    max_loss: int | None = None,
) -> int:
    maker = con.execute(
        "SELECT * FROM market_makers WHERE market_id=?",
        (market_id,),
    ).fetchone()
    profile = liquidity_profiles.resolve_default_profile(con, "sports")
    if maker:
        spread = maker["spread"] if spread is None else spread
        size = maker["size"] if size is None else size
        inventory_cap = maker["inventory_cap"] if inventory_cap is None else inventory_cap
        max_loss = maker["max_loss"] if max_loss is None else max_loss
        profile_id = maker["profile_id"] if "profile_id" in maker.keys() else profile.get("id")
    else:
        spread = int(profile["spread"]) if spread is None else spread
        size = int(profile["quote_size"]) if size is None else size
        inventory_cap = int(profile["inventory_cap"]) if inventory_cap is None else inventory_cap
        max_loss = int(profile["max_loss"]) if max_loss is None else max_loss
        profile_id = profile.get("id")
    maker_id = ensure_maker_user(con)
    liquidity_profiles.upsert_market_maker(
        con,
        market_id,
        maker_id,
        fair_price=fair_price,
        spread=spread,
        size=size,
        inventory_cap=inventory_cap,
        max_loss=max_loss,
        profile_id=profile_id,
        mode=profile.get("mode", "automated"),
        enabled=1,
        paused=0,
        override_profile=(
            0
            if not maker
            else int(maker["override_profile"])
            if "override_profile" in maker.keys()
            else 0
        ),
        max_order_size=profile.get("max_order_size"),
        replenishment_enabled=int(profile.get("replenishment_enabled", 1)),
    )
    liquidity_profiles.ensure_maker_bankroll(con, maker_id, db.post)
    return maker_id
